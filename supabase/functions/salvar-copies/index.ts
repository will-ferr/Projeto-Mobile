/** Porta de studio.functions.ts → salvarCopies. */
import { AuthError, requireUser } from "../_shared/auth.ts";
import { jsonResponse, preflight } from "../_shared/http.ts";
import { adminClient } from "../_shared/studio.ts";

interface Body {
  geracaoId: string;
  copies: Record<string, string>;
}

Deno.serve(async (req: Request) => {
  const pre = preflight(req);
  if (pre) return pre;

  try {
    const { userId } = await requireUser(req);
    const { geracaoId, copies } = (await req.json()) as Body;

    const admin = adminClient();
    await admin.from("geracoes_midia").update({ copies }).eq("id", geracaoId).eq("user_id", userId);

    return jsonResponse({ ok: true });
  } catch (e) {
    if (e instanceof AuthError) return jsonResponse({ error: e.message }, 401);
    return jsonResponse({ error: e instanceof Error ? e.message : "Erro inesperado." }, 500);
  }
});
