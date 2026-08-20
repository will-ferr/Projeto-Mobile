/** Porta de studio.functions.ts → iniciarVideoFinal. */
import { AuthError, requireUser } from "../_shared/auth.ts";
import { jsonResponse, preflight } from "../_shared/http.ts";
import { falSubmit } from "../_shared/fal.ts";
import {
  adminClient,
  BUCKET_GERADAS,
  BUCKET_ORIGINAIS,
  signPath,
  StudioConfig,
  videoModel,
  videoPrompt,
} from "../_shared/studio.ts";

interface Body {
  geracaoId: string;
}

Deno.serve(async (req: Request) => {
  const pre = preflight(req);
  if (pre) return pre;

  let userId: string;
  try {
    ({ userId } = await requireUser(req));
  } catch (e) {
    if (e instanceof AuthError) return jsonResponse({ error: e.message }, 401);
    return jsonResponse({ error: "Erro de autenticação." }, 401);
  }

  const { geracaoId } = (await req.json()) as Body;
  const admin = adminClient();

  const { data: row } = await admin
    .from("geracoes_midia")
    .select("id, preview_url, tipo_midia, fotos_originais, config")
    .eq("id", geracaoId)
    .eq("user_id", userId)
    .single();
  if (!row) return jsonResponse({ error: "Geração não encontrada." }, 404);

  const preview = row.preview_url as string | null;
  if (!preview) return jsonResponse({ error: "Gere e aprove a imagem antes de renderizar o vídeo." }, 400);

  try {
    const tipo = row.tipo_midia as string;
    const imageUrl = await signPath(admin, BUCKET_GERADAS, preview, 3600);
    const cfg = (row.config ?? {}) as StudioConfig;
    const model = videoModel(tipo);
    const prompt = videoPrompt(cfg);

    let input: Record<string, unknown>;
    if (tipo === "video_ugc") {
      // MiniMax / Hailuo: naturalidade humana e caimento realista da peça.
      input = { prompt, image_url: imageUrl, prompt_optimizer: true };
    } else {
      // Kling: usa também os ângulos enviados para manter a física do objeto.
      const fotos = ((row.fotos_originais ?? []) as string[]).slice(0, 4);
      const angulos = await Promise.all(fotos.map((p) => signPath(admin, BUCKET_ORIGINAIS, p, 3600)));
      input = {
        prompt,
        image_url: imageUrl,
        duration: "5",
        negative_prompt: "deformação, distorção do objeto, morphing, mudança de formato ou de logotipo",
        ...(angulos.length > 1 ? { tail_image_url: angulos[angulos.length - 1] } : {}),
      };
    }

    const requestId = await falSubmit(model, input);
    await admin.from("geracoes_midia").update({ status: "processando", erro: null }).eq("id", geracaoId);
    return jsonResponse({ requestId });
  } catch (e) {
    return jsonResponse({ error: e instanceof Error ? e.message : "Falha ao iniciar renderização." }, 500);
  }
});
