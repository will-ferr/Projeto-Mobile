/**
 * Worker único do fluxo Criar: recebe um prompt já autenticado (ID token do
 * Firebase Auth) e gera a imagem chamando a API REST do Workers AI do
 * Cloudflare (modelo FLUX.2 klein, que aceita a foto do produto como imagem
 * de referência) com um token da conta — guardado só aqui como secret do
 * Worker, nunca no navegador. Cada usuário tem um limite de pedidos por
 * minuto (binding LIMITE, ver wrangler.toml).
 *
 * O Worker também cobra o crédito de imagem (ver creditos.ts): sem saldo não
 * chama a IA, e a imagem só é devolvida depois da cobrança. O resto dos dados
 * (geracoes_midia, posts) o app grava direto no Firestore.
 */
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { comCredito, Conta, ErroCredito } from './creditos';
import { montarFormulario, Pedido, validarPedido } from './pedido';

export interface Env {
  CLOUDFLARE_ACCOUNT_ID: string;
  CLOUDFLARE_API_TOKEN: string;
  FIREBASE_PROJECT_ID: string;
  LIMITE: { limit(opcoes: { key: string }): Promise<{ success: boolean }> };
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
  });
}

const JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

/** Verifica o ID token do Firebase Auth enviado pelo app e devolve a conta do usuário. */
async function exigirUsuario(req: Request, projectId: string): Promise<Conta> {
  const authHeader = req.headers.get('Authorization') ?? '';
  const token = authHeader.replace(/^Bearer\s+/i, '');
  if (!token) throw new Error('Não autenticado.');

  const { payload } = await jwtVerify(token, JWKS, {
    issuer: `https://securetoken.google.com/${projectId}`,
    audience: projectId
  });
  if (!payload.sub) throw new Error('Token sem uid.');
  return { projectId, uid: payload.sub, token };
}

/** Traduz o erro cru do Workers AI numa mensagem que o usuário entende, sem expor JSON técnico. */
function mensagemAmigavel(status: number, textoErro: string): string {
  if (/flagged|content.?polic/i.test(textoErro)) {
    return 'Essa combinação de foto e descrição foi recusada pelo filtro de conteúdo da IA. Tente outra foto (de preferência sem rosto de pessoa) ou outra descrição.';
  }
  if (status === 429) {
    return 'A IA está sobrecarregada no momento. Tente de novo em alguns instantes.';
  }
  return 'Não foi possível gerar a imagem agora. Tente novamente em instantes.';
}

async function gerarImagem(pedido: Pedido, env: Env): Promise<string> {
  const url = `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/run/@cf/black-forest-labs/flux-2-klein-4b`;
  const res = await fetch(url, {
    method: 'POST',
    // Sem Content-Type manual: o fetch define o boundary do multipart sozinho.
    headers: { Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}` },
    body: montarFormulario(pedido)
  });
  const texto = await res.text();
  if (!res.ok) {
    // Detalhe técnico só no log do Worker (`wrangler tail`) — o usuário vê uma mensagem clara.
    console.error(`Cloudflare AI (${res.status}): ${texto.slice(0, 400)}`);
    throw new Error(mensagemAmigavel(res.status, texto));
  }
  const json = JSON.parse(texto) as { result?: { image?: string } };
  if (!json.result?.image) {
    throw new Error('A IA não retornou imagem. Tente de novo.');
  }
  return json.result.image;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }
    if (req.method !== 'POST') {
      return jsonResponse({ error: 'Método não suportado.' }, 405);
    }

    let conta: Conta;
    try {
      conta = await exigirUsuario(req, env.FIREBASE_PROJECT_ID);
    } catch (e) {
      return jsonResponse({ error: e instanceof Error ? e.message : 'Sessão inválida.' }, 401);
    }

    if (!(await env.LIMITE.limit({ key: conta.uid })).success) {
      return jsonResponse({ error: 'Muitos pedidos seguidos. Espere um minuto e tente de novo.' }, 429);
    }

    let pedido: Pedido;
    try {
      pedido = validarPedido(await req.json());
    } catch (e) {
      return jsonResponse({ error: e instanceof SyntaxError ? 'Body inválido.' : (e as Error).message }, 400);
    }

    try {
      // `image` já vem em base64 — o app redimensiona e grava no Firestore.
      return jsonResponse({ imagemBase64: await comCredito(conta, () => gerarImagem(pedido, env)) });
    } catch (e) {
      const status = e instanceof ErroCredito ? e.status : 500;
      return jsonResponse({ error: e instanceof Error ? e.message : 'Falha ao gerar imagem.' }, status);
    }
  }
};
