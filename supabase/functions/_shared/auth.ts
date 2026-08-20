import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export class AuthError extends Error {}

/**
 * Valida o JWT do usuário chamador (encaminhado automaticamente pelo
 * `supabase.functions.invoke` do client) e devolve o seu userId.
 * Equivalente ao middleware `requireSupabaseAuth` do smart-sell-ai.
 */
export async function requireUser(req: Request): Promise<{ userId: string }> {
  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token) throw new AuthError("Não autenticado.");

  const url = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const client = createClient(url, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });

  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) throw new AuthError("Sessão inválida ou expirada.");
  return { userId: data.user.id };
}
