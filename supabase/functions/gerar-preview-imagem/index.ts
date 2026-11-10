/** Porta de studio.functions.ts → gerarPreviewImagem. */
import { AuthError, requireUser } from "../_shared/auth.ts";
import { jsonResponse, preflight } from "../_shared/http.ts";
import { falRun } from "../_shared/fal.ts";
import { leonardoAguardar, leonardoGenerate, leonardoUploadInitImage } from "../_shared/leonardo.ts";
import {
  adminClient,
  BUCKET_ORIGINAIS,
  consumirCredito,
  devolverCredito,
  imagePrompt,
  persistirNoBucket,
  quantidadeImagens,
  registrarCreditos,
  signPath,
  StudioConfig,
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

  let geracaoId: string;
  try {
    ({ geracaoId } = (await req.json()) as Body);
  } catch {
    return jsonResponse({ error: "Body inválido." }, 400);
  }
  const admin = adminClient();

  const { data: row } = await admin
    .from("geracoes_midia")
    .select("id, user_id, fotos_originais, config")
    .eq("id", geracaoId)
    .eq("user_id", userId)
    .single();
  if (!row) return jsonResponse({ error: "Geração não encontrada." }, 404);

  const cfg = (row.config ?? {}) as StudioConfig;
  const total = quantidadeImagens(cfg);

  await admin.from("geracoes_midia").update({ status: "processando", erro: null }).eq("id", geracaoId);

  let gastos = 0;
  try {
    const fotos = ((row.fotos_originais ?? []) as string[]).slice(0, 10);
    const assinadas = await Promise.all(fotos.map((p) => signPath(admin, BUCKET_ORIGINAIS, p, 3600)));

    // 1) Recorte do produto (fundo removido) para fidelidade total.
    const recortes: string[] = [];
    for (const url of assinadas) {
      try {
        const out = await falRun<{ image?: { url: string } }>("fal-ai/birefnet", {
          image_url: url,
        });
        if (out?.image?.url) recortes.push(out.image.url);
      } catch {
        recortes.push(url);
      }
    }

    const usarLeonardo = cfg.provedorImagem === "leonardo";
    // Upload da init image é feito uma vez só e reaproveitado em todos os slides do carrossel.
    const leonardoInitImageId = usarLeonardo && recortes.length ? await leonardoUploadInitImage(recortes[0]) : undefined;

    const urls: string[] = [];
    const paths: string[] = [];

    for (let i = 1; i <= total; i++) {
      // Régua de créditos: 1 crédito de imagem por imagem gerada.
      const temSaldo = await consumirCredito(admin, userId, "imagem");
      if (!temSaldo) {
        if (urls.length === 0) {
          await admin.from("geracoes_midia").update({ status: "pendente" }).eq("id", geracaoId);
          return jsonResponse({ error: "Você não tem créditos de imagem disponíveis." }, 402);
        }
        break;
      }
      try {
        const { prompt, size } = imagePrompt(cfg, total > 1 ? { index: i, total } : undefined);
        let geradaUrl: string | undefined;

        if (usarLeonardo) {
          const generationId = await leonardoGenerate({
            prompt,
            width: size.width,
            height: size.height,
            initImageId: leonardoInitImageId,
          });
          const job = await leonardoAguardar(generationId);
          if (job.status === "erro") throw new Error(job.message);
          if (job.status === "concluido") geradaUrl = job.url;
        } else {
          if (recortes.length) {
            const edit = await falRun<{ images?: { url: string }[] }>("fal-ai/nano-banana/edit", {
              prompt,
              image_urls: recortes,
              num_images: 1,
            });
            geradaUrl = edit?.images?.[0]?.url;
          }
          if (!geradaUrl) {
            const out = await falRun<{ images?: { url: string }[] }>("fal-ai/flux/schnell", {
              prompt,
              image_size: size,
              num_images: 1,
            });
            geradaUrl = out?.images?.[0]?.url;
          }
        }
        if (!geradaUrl) throw new Error("A IA não retornou imagem.");

        const { path, signedUrl } = await persistirNoBucket(admin, {
          externalUrl: geradaUrl,
          userId,
          geracaoId,
          nome: `preview-${i}-${Date.now()}.png`,
          contentType: "image/png",
        });
        urls.push(signedUrl);
        paths.push(path);
        gastos += 1;
      } catch (e) {
        await devolverCredito(admin, userId, "imagem");
        throw e;
      }
    }

    await registrarCreditos(admin, geracaoId, { imagem: gastos });
    await admin
      .from("geracoes_midia")
      .update({
        preview_url: paths[0] ?? null,
        config: { ...cfg, previewPaths: paths },
        status: "pendente",
      })
      .eq("id", geracaoId);

    return jsonResponse({ url: urls[0], urls, creditosImagem: gastos });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Falha ao gerar prévia.";
    if (gastos) await registrarCreditos(admin, geracaoId, { imagem: gastos });
    await admin.from("geracoes_midia").update({ status: "erro", erro: message }).eq("id", geracaoId);
    return jsonResponse({ error: message }, 500);
  }
});
