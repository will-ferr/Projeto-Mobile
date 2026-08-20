/**
 * Cliente mínimo da Fal.ai (uso exclusivo no servidor).
 * Porta 1:1 de smart-sell-ai/src/lib/fal.server.ts para Deno (Supabase Edge Functions).
 */

const FAL_SYNC = "https://fal.run";
const FAL_QUEUE = "https://queue.fal.run";

function falKey(): string {
  const key = Deno.env.get("FAL_KEY");
  if (!key) throw new Error("FAL_KEY não configurada.");
  return key;
}

async function falFetch(url: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Key ${falKey()}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Fal.ai (${res.status}): ${text.slice(0, 400)}`);
  }
  return text ? JSON.parse(text) : {};
}

/** Execução síncrona (modelos rápidos: birefnet, flux/schnell, edição de imagem). */
export async function falRun<T = unknown>(model: string, input: unknown): Promise<T> {
  return falFetch(`${FAL_SYNC}/${model}`, {
    method: "POST",
    body: JSON.stringify(input),
  }) as Promise<T>;
}

/** Envia um job para a fila (vídeo) e devolve o request_id. */
export async function falSubmit(model: string, input: unknown): Promise<string> {
  const json = await falFetch(`${FAL_QUEUE}/${model}`, {
    method: "POST",
    body: JSON.stringify(input),
  });
  if (!json.request_id) throw new Error("Fal.ai não retornou request_id.");
  return json.request_id as string;
}

// deno-lint-ignore no-explicit-any
export type FalJob =
  | { status: "processando" }
  | { status: "concluido"; result: any }
  | { status: "erro"; message: string };

/** Consulta a fila. `model` deve ser o mesmo id usado no submit. */
export async function falStatus(model: string, requestId: string): Promise<FalJob> {
  const base = model.split("/").slice(0, 2).join("/");
  try {
    const status = await falFetch(
      `${FAL_QUEUE}/${base}/requests/${requestId}/status`,
    );
    if (status.status === "COMPLETED") {
      const result = await falFetch(`${FAL_QUEUE}/${base}/requests/${requestId}`);
      return { status: "concluido", result };
    }
    return { status: "processando" };
  } catch (e) {
    return { status: "erro", message: e instanceof Error ? e.message : "Falha na Fal.ai" };
  }
}
