/**
 * Porta de smart-sell-ai/src/lib/studio.server.ts para Deno (Supabase Edge Functions).
 */
import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export const BUCKET_ORIGINAIS = "produtos-originais";
export const BUCKET_GERADAS = "midias-geradas";

export type TipoMidia = "banner" | "carrossel" | "video_ugc" | "video_3d";

export type StudioConfig = {
  tipo: TipoMidia;
  nomeProduto?: string;
  preco?: string;
  topicos?: string;
  modo?: "varejo" | "atacado";
  proporcao?: string;
  cenario?: string;
  selo?: string;
  slides?: string;
  estiloCarrossel?: string;
  apresentador?: string;
  tom?: string;
  movimento?: string;
  luz?: string;
  previewPaths?: string[];
  /** Qual IA usa pra gerar a imagem; escolhido pelo usuário na tela Criar. */
  provedorImagem?: "fal" | "leonardo";
};

/** Client com service_role — só existe dentro da Edge Function, nunca no app. */
export function adminClient(): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  return createClient(url, serviceKey);
}

/** Assina uma URL temporária de leitura para um arquivo privado. */
export async function signPath(
  admin: SupabaseClient,
  bucket: string,
  path: string,
  seconds = 60 * 60 * 24 * 7,
) {
  const { data, error } = await admin.storage.from(bucket).createSignedUrl(path, seconds);
  if (error || !data) throw new Error(error?.message ?? "Falha ao assinar URL");
  return data.signedUrl;
}

/**
 * Baixa o arquivo gerado pela IA e re-upa no bucket próprio.
 * A tabela sempre aponta para o caminho no Supabase, nunca para a URL externa.
 */
export async function persistirNoBucket(
  admin: SupabaseClient,
  opts: {
    externalUrl: string;
    userId: string;
    geracaoId: string;
    nome: string;
    contentType: string;
  },
): Promise<{ path: string; signedUrl: string }> {
  const res = await fetch(opts.externalUrl);
  if (!res.ok) throw new Error(`Falha ao baixar mídia gerada (${res.status})`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const path = `${opts.userId}/${opts.geracaoId}/${opts.nome}`;
  const { error } = await admin.storage
    .from(BUCKET_GERADAS)
    .upload(path, bytes, { contentType: opts.contentType, upsert: true });
  if (error) throw new Error(error.message);
  return { path, signedUrl: await signPath(admin, BUCKET_GERADAS, path) };
}

/** Debita crédito de forma atômica via RPC (service_role only). Retorna false quando não há saldo. */
export async function consumirCredito(
  admin: SupabaseClient,
  userId: string,
  tipo: "imagem" | "video",
) {
  const { data, error } = await admin.rpc("consumir_credito", {
    _user_id: userId,
    _tipo: tipo,
  });
  if (error) throw new Error(error.message);
  return data === true;
}

/** Devolve 1 crédito quando a geração falha depois de ter sido debitada. */
export async function devolverCredito(admin: SupabaseClient, userId: string, tipo: "imagem" | "video") {
  const { error } = await admin.rpc("devolver_credito", { _user_id: userId, _tipo: tipo });
  if (error) throw new Error(error.message);
}

/** Soma o consumo de créditos registrado na linha da geração. */
export async function registrarCreditos(
  admin: SupabaseClient,
  geracaoId: string,
  delta: { imagem?: number; video?: number },
) {
  const { data } = await admin
    .from("geracoes_midia")
    .select("creditos_imagem_gastos, creditos_video_gastos")
    .eq("id", geracaoId)
    .single();
  const atual = (data ?? {}) as { creditos_imagem_gastos?: number; creditos_video_gastos?: number };
  await admin
    .from("geracoes_midia")
    .update({
      creditos_imagem_gastos: (atual.creditos_imagem_gastos ?? 0) + (delta.imagem ?? 0),
      creditos_video_gastos: (atual.creditos_video_gastos ?? 0) + (delta.video ?? 0),
    })
    .eq("id", geracaoId);
}

/** Quantidade de imagens a gerar: carrossel usa o número de slides escolhido. */
export function quantidadeImagens(cfg: StudioConfig): number {
  if (cfg.tipo !== "carrossel") return 1;
  const n = parseInt(String(cfg.slides ?? "").replace(/\D/g, ""), 10);
  if (!Number.isFinite(n) || n < 1) return 3;
  return Math.min(10, n);
}

/** Roteamento inteligente: UGC → MiniMax/Hailuo, 3D Motion → Kling. */
export function videoModel(tipo: string): string {
  return tipo === "video_ugc"
    ? "fal-ai/minimax/hailuo-02/standard/image-to-video"
    : "fal-ai/kling-video/v2.1/pro/image-to-video";
}

function ratioSize(proporcao?: string): { width: number; height: number } {
  if (!proporcao) return { width: 1080, height: 1920 };
  if (proporcao.startsWith("1:1")) return { width: 1080, height: 1080 };
  if (proporcao.startsWith("4:5")) return { width: 1080, height: 1350 };
  if (proporcao.startsWith("16:9")) return { width: 1920, height: 1080 };
  if (proporcao.startsWith("21:9")) return { width: 1920, height: 824 };
  return { width: 1080, height: 1920 };
}

export function imagePrompt(
  cfg: StudioConfig,
  slide?: { index: number; total: number },
): { prompt: string; size: { width: number; height: number } } {
  const partes = [
    `Anúncio publicitário profissional de e-commerce do produto "${cfg.nomeProduto || "produto"}".`,
    `Cenário: ${cfg.cenario || "estúdio clean"}.`,
    cfg.modo === "varejo" && cfg.preco
      ? `Destaque o preço ${cfg.preco} em tipografia moderna.`
      : "Sem exibir preço (catálogo/atacado).",
    cfg.selo && cfg.selo !== "Sem Selo" ? `Inclua um selo de oferta: ${cfg.selo}.` : "",
    cfg.topicos ? `Diferenciais a comunicar: ${cfg.topicos}.` : "",
    cfg.tipo === "carrossel" && slide
      ? `Slide ${slide.index} de ${slide.total} de um carrossel, estilo ${cfg.estiloCarrossel || "minimalista"}, identidade visual consistente entre os slides.`
      : "",
    "Iluminação de estúdio, alta definição, composição limpa, fidelidade total ao produto enviado.",
  ];
  return { prompt: partes.filter(Boolean).join(" "), size: ratioSize(cfg.proporcao) };
}

export function videoPrompt(cfg: StudioConfig): string {
  if (cfg.tipo === "video_ugc") {
    return [
      `Vídeo UGC realista com ${cfg.apresentador || "modelo"} apresentando/vestindo o produto "${cfg.nomeProduto || "produto"}" para a câmera do celular,`,
      `tom ${cfg.tom || "empolgado"}, expressões faciais e gestos humanos naturais, corpo em movimento suave,`,
      "caimento realista do tecido/peça no corpo, proporções anatômicas corretas, ambiente cotidiano com luz natural.",
      cfg.topicos ? `Destacando: ${cfg.topicos}.` : "",
    ]
      .filter(Boolean)
      .join(" ");
  }
  return [
    `Showcase 3D cinematográfico do produto "${cfg.nomeProduto || "produto"}":`,
    `${cfg.movimento || "giro 360° suave"}, iluminação ${cfg.luz || "de estúdio"},`,
    "câmera estável, geometria e materiais fiéis às fotos de referência de múltiplos ângulos,",
    "sem deformações, sem alterar formato, cores ou logotipos do objeto.",
  ].join(" ");
}
