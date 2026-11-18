/**
 * Worker único do fluxo Criar: recebe um prompt já autenticado (ID token do
 * Firebase Auth) e gera a imagem chamando a API REST do Workers AI do
 * Cloudflare (modelo Flux) com um token da conta — guardado só aqui como
 * secret do Worker, nunca no navegador.
 *
 * Tudo o que é dado (créditos, geracoes_midia, upload no Storage) continua
 * sendo feito pelo app direto no Firestore/Storage — este Worker só faz a
 * parte que exige o segredo (o token da Cloudflare) e roda a IA.
 */
import { createRemoteJWKSet, jwtVerify } from 'jose';

export interface Env {
  CLOUDFLARE_ACCOUNT_ID: string;
  CLOUDFLARE_API_TOKEN: string;
  FIREBASE_PROJECT_ID: string;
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

/** Verifica o ID token do Firebase Auth enviado pelo app e devolve o uid. */
async function exigirUsuario(req: Request, projectId: string): Promise<string> {
  const authHeader = req.headers.get('Authorization') ?? '';
  const token = authHeader.replace(/^Bearer\s+/i, '');
  if (!token) throw new Error('Não autenticado.');

  const { payload } = await jwtVerify(token, JWKS, {
    issuer: `https://securetoken.google.com/${projectId}`,
    audience: projectId
  });
  if (!payload.sub) throw new Error('Token sem uid.');
  return payload.sub;
}

interface Body {
  prompt: string;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }
    if (req.method !== 'POST') {
      return jsonResponse({ error: 'Método não suportado.' }, 405);
    }

    try {
      await exigirUsuario(req, env.FIREBASE_PROJECT_ID);
    } catch (e) {
      return jsonResponse({ error: e instanceof Error ? e.message : 'Sessão inválida.' }, 401);
    }

    let body: Body;
    try {
      body = (await req.json()) as Body;
    } catch {
      return jsonResponse({ error: 'Body inválido.' }, 400);
    }
    if (!body.prompt) {
      return jsonResponse({ error: 'Informe um prompt.' }, 400);
    }

    try {
      const url = `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/run/@cf/black-forest-labs/flux-1-schnell`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ prompt: body.prompt })
      });
      const texto = await res.text();
      if (!res.ok) {
        return jsonResponse({ error: `Cloudflare AI (${res.status}): ${texto.slice(0, 400)}` }, 500);
      }
      const json = JSON.parse(texto) as { result?: { image?: string } };
      if (!json.result?.image) {
        return jsonResponse({ error: 'A IA não retornou imagem.' }, 500);
      }
      // `image` já vem em base64 (JPEG) — o app sobe isso direto no Storage.
      return jsonResponse({ imagemBase64: json.result.image });
    } catch (e) {
      return jsonResponse({ error: e instanceof Error ? e.message : 'Falha ao gerar imagem.' }, 500);
    }
  }
};
