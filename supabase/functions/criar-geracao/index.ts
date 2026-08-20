/** Porta de studio.functions.ts → criarGeracao. */
import { AuthError, requireUser } from "../_shared/auth.ts";
import { jsonResponse, preflight } from "../_shared/http.ts";
import { adminClient, StudioConfig, TipoMidia } from "../_shared/studio.ts";

interface Body {
  tipo: TipoMidia;
  fotos: string[];
  config: StudioConfig;
}

Deno.serve(async (req: Request) => {
  const pre = preflight(req);
  if (pre) return pre;

  try {
    const { userId } = await requireUser(req);
    const { tipo, fotos, config } = (await req.json()) as Body;

    if (!tipo || !Array.isArray(fotos) || fotos.length === 0) {
      return jsonResponse({ error: "Dados inválidos: informe tipo e ao menos uma foto." }, 400);
    }

    const admin = adminClient();
    const { data: row, error } = await admin
      .from("geracoes_midia")
      .insert({
        user_id: userId,
        tipo_midia: tipo,
        status: "pendente",
        titulo: config?.nomeProduto ?? null,
        foto_original_url: fotos[0] ?? null,
        fotos_originais: fotos,
        config,
      })
      .select("id")
      .single();

    if (error || !row) {
      return jsonResponse({ error: error?.message ?? "Falha ao criar geração." }, 500);
    }
    return jsonResponse({ id: row.id });
  } catch (e) {
    if (e instanceof AuthError) return jsonResponse({ error: e.message }, 401);
    return jsonResponse({ error: e instanceof Error ? e.message : "Erro inesperado." }, 500);
  }
});
