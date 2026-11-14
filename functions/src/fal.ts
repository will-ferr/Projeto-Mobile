/**
 * Cliente mínimo da Fal.ai (uso exclusivo no servidor).
 * Porta de supabase/functions/_shared/fal.ts (Deno) para Node.js.
 */

const FAL_SYNC = 'https://fal.run';
const FAL_QUEUE = 'https://queue.fal.run';

function falKey(): string {
  const key = process.env.FAL_KEY;
  if (!key) throw new Error('FAL_KEY não configurada.');
  return key;
}

async function falFetch(url: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Key ${falKey()}`,
      'Content-Type': 'application/json',
      ...(init?.headers as Record<string, string> | undefined)
    }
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
    method: 'POST',
    body: JSON.stringify(input)
  }) as Promise<T>;
}

/** Envia um job para a fila (vídeo) e devolve o request_id. */
export async function falSubmit(model: string, input: unknown): Promise<string> {
  const json = await falFetch(`${FAL_QUEUE}/${model}`, {
    method: 'POST',
    body: JSON.stringify(input)
  });
  if (!json.request_id) throw new Error('Fal.ai não retornou request_id.');
  return json.request_id as string;
}

export type FalJob =
  | { status: 'processando' }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  | { status: 'concluido'; result: any }
  | { status: 'erro'; message: string };

/**
 * Consulta a fila. `model` deve ser o mesmo id usado no submit.
 * Erros de rede/HTTP são propagados (transitórios); falha do job vem como
 * status COMPLETED com o campo `error` preenchido.
 */
export async function falStatus(model: string, requestId: string): Promise<FalJob> {
  const base = model.split('/').slice(0, 2).join('/');
  const status = await falFetch(`${FAL_QUEUE}/${base}/requests/${requestId}/status`);
  if (status.status !== 'COMPLETED') return { status: 'processando' };
  if (status.error) return { status: 'erro', message: String(status.error) };
  const result = await falFetch(`${FAL_QUEUE}/${base}/requests/${requestId}`);
  return { status: 'concluido', result };
}
