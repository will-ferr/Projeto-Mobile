/**
 * Cliente mínimo da Leonardo.ai (uso exclusivo no servidor).
 * Segunda opção de geração de imagem, escolhida pelo usuário na tela Criar
 * (ver StudioConfig.provedorImagem). Mesmo formato de erro do fal.ts: a
 * mensagem crua da API é propagada, pra facilitar diagnosticar em produção.
 */

const BASE = "https://cloud.leonardo.ai/api/rest/v1";

function leonardoKey(): string {
  const key = Deno.env.get("LEONARDO_API_KEY");
  if (!key) throw new Error("LEONARDO_API_KEY não configurada.");
  return key;
}

async function leonardoFetch(path: string, init?: RequestInit) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${leonardoKey()}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Leonardo.ai (${res.status}): ${text.slice(0, 400)}`);
  }
  return text ? JSON.parse(text) : {};
}

/**
 * Baixa a imagem de `imageUrl`, pede uma URL de upload pré-assinada à
 * Leonardo e sobe os bytes nela (fluxo em 3 passos exigido pela API).
 * Devolve o id da init image, usado depois em `leonardoGenerate`.
 */
export async function leonardoUploadInitImage(imageUrl: string): Promise<string> {
  const imgRes = await fetch(imageUrl);
  if (!imgRes.ok) throw new Error(`Falha ao baixar imagem para upload na Leonardo (${imgRes.status}).`);
  const bytes = new Uint8Array(await imgRes.arrayBuffer());

  const init = await leonardoFetch("/init-image", {
    method: "POST",
    body: JSON.stringify({ extension: "png" }),
  });
  const upload = init?.uploadInitImage;
  if (!upload?.id || !upload?.url) throw new Error("Leonardo.ai não retornou URL de upload.");

  const fields = typeof upload.fields === "string" ? JSON.parse(upload.fields) : upload.fields ?? {};
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, String(v));
  form.append("file", new Blob([bytes], { type: "image/png" }), "init-image.png");

  const uploadRes = await fetch(upload.url, { method: "POST", body: form });
  if (!uploadRes.ok) {
    const detalhe = await uploadRes.text();
    throw new Error(`Falha ao enviar imagem para a Leonardo (${uploadRes.status}): ${detalhe.slice(0, 300)}`);
  }

  return upload.id as string;
}

export type LeonardoGerarOpts = {
  prompt: string;
  width: number;
  height: number;
  initImageId?: string;
  /** 0–1: quanto a geração deve se manter fiel à init image (ver README das functions). */
  initStrength?: number;
};

/** Envia o job de geração e devolve o generationId para consultar depois. */
export async function leonardoGenerate(opts: LeonardoGerarOpts): Promise<string> {
  const body: Record<string, unknown> = {
    prompt: opts.prompt,
    width: opts.width,
    height: opts.height,
    num_images: 1,
  };
  if (opts.initImageId) {
    body["init_image_id"] = opts.initImageId;
    body["init_strength"] = opts.initStrength ?? 0.4;
  }
  const json = await leonardoFetch("/generations", {
    method: "POST",
    body: JSON.stringify(body),
  });
  const id = json?.sdGenerationJob?.generationId;
  if (!id) throw new Error("Leonardo.ai não retornou generationId.");
  return id as string;
}

export type LeonardoJob =
  | { status: "processando" }
  | { status: "concluido"; url: string }
  | { status: "erro"; message: string };

export async function leonardoStatus(generationId: string): Promise<LeonardoJob> {
  const json = await leonardoFetch(`/generations/${generationId}`);
  const gen = json?.generations_by_pk;
  if (!gen) return { status: "erro", message: "Leonardo.ai não encontrou a geração." };
  if (gen.status === "FAILED") return { status: "erro", message: "Geração falhou na Leonardo.ai." };
  if (gen.status !== "COMPLETE") return { status: "processando" };
  const url = gen.generated_images?.[0]?.url;
  if (!url) return { status: "erro", message: "Leonardo.ai concluiu sem devolver imagem." };
  return { status: "concluido", url };
}

/** Faz polling até concluir, dar erro, ou estourar o tempo limite. */
export async function leonardoAguardar(
  generationId: string,
  opts: { intervaloMs?: number; tentativasMaximas?: number } = {},
): Promise<LeonardoJob> {
  const intervalo = opts.intervaloMs ?? 2000;
  const maxTentativas = opts.tentativasMaximas ?? 30;
  for (let i = 0; i < maxTentativas; i++) {
    const job = await leonardoStatus(generationId);
    if (job.status === "processando") {
      await new Promise((resolve) => setTimeout(resolve, intervalo));
      continue;
    }
    return job;
  }
  return { status: "erro", message: "Tempo limite ao gerar imagem na Leonardo.ai." };
}
