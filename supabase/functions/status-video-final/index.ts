/** Porta de studio.functions.ts → statusVideoFinal. */
import { AuthError, requireUser } from "../_shared/auth.ts";
import { jsonResponse, preflight } from "../_shared/http.ts";
import { falStatus, FalJob } from "../_shared/fal.ts";
import { adminClient, consumirCredito, persistirNoBucket, registrarCreditos, videoModel } from "../_shared/studio.ts";

interface Body {
  geracaoId: string;
  requestId: string;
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

  const { geracaoId, requestId } = (await req.json()) as Body;
  const admin = adminClient();

  const { data: row } = await admin
    .from("geracoes_midia")
    .select("tipo_midia")
    .eq("id", geracaoId)
    .eq("user_id", userId)
    .single();
  if (!row) return jsonResponse({ error: "Geração não encontrada." }, 404);

  let job: FalJob;
  try {
    job = await falStatus(videoModel(row.tipo_midia as string), requestId);
  } catch {
    return jsonResponse({ status: "processando" });
  }
  if (job.status === "processando") return jsonResponse({ status: "processando" });

  if (job.status === "erro") {
    await admin
      .from("geracoes_midia")
      .update({ status: "erro", erro: job.message })
      .eq("id", geracaoId)
      .eq("user_id", userId);
    return jsonResponse({ error: job.message }, 500);
  }

  try {
    const videoUrl: string | undefined = job.result?.video?.url ?? job.result?.video_url;
    if (!videoUrl) throw new Error("A IA não retornou o vídeo.");

    const { path, signedUrl } = await persistirNoBucket(admin, {
      externalUrl: videoUrl,
      userId,
      geracaoId,
      nome: `final-${Date.now()}.mp4`,
      contentType: "video/mp4",
    });

    // Crédito de vídeo só após o arquivo estar salvo no bucket próprio.
    const cobrado = await consumirCredito(admin, userId, "video");
    if (!cobrado) return jsonResponse({ error: "Você não tem créditos de vídeo disponíveis." }, 402);
    await registrarCreditos(admin, geracaoId, { video: 1 });

    await admin
      .from("geracoes_midia")
      .update({ midia_final_url: path, status: "concluido" })
      .eq("id", geracaoId)
      .eq("user_id", userId);

    return jsonResponse({ status: "concluido", url: signedUrl });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Falha ao salvar o vídeo.";
    await admin
      .from("geracoes_midia")
      .update({ status: "erro", erro: message })
      .eq("id", geracaoId)
      .eq("user_id", userId);
    return jsonResponse({ error: message }, 500);
  }
});
