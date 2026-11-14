/**
 * Cloud Functions do fluxo Studio (Criar) — porta das Edge Functions do
 * Supabase (supabase/functions/*) para Firebase, usando onCall (que já
 * verifica o ID token do Firebase Auth e cuida do CORS sozinho).
 */
import * as admin from 'firebase-admin';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { falRun, falStatus, falSubmit } from './fal';
import { leonardoAguardar, leonardoGenerate, leonardoUploadInitImage } from './leonardo';
import {
  buscarGeracaoDoUsuario,
  consumirCredito,
  devolverCredito,
  imagePrompt,
  persistirNoBucket,
  quantidadeImagens,
  registrarCreditos,
  StudioConfig,
  TipoMidia,
  videoModel,
  videoPrompt
} from './studio';

admin.initializeApp();

function exigirUid(auth: { uid: string } | undefined): string {
  if (!auth?.uid) throw new HttpsError('unauthenticated', 'Não autenticado.');
  return auth.uid;
}

export const criarGeracao = onCall(async request => {
  const uid = exigirUid(request.auth);
  const { tipo, fotos, config } = request.data as { tipo: TipoMidia; fotos: string[]; config: StudioConfig };

  if (!tipo || !Array.isArray(fotos) || fotos.length === 0) {
    return { error: 'Dados inválidos: informe tipo e ao menos uma foto.' };
  }

  const ref = admin.firestore().collection('geracoes_midia').doc();
  await ref.set({
    user_id: uid,
    tipo_midia: tipo,
    status: 'pendente',
    titulo: config?.nomeProduto ?? null,
    foto_original_url: fotos[0] ?? null,
    fotos_originais: fotos,
    preview_url: null,
    midia_final_url: null,
    config: config ?? {},
    erro: null,
    criado_em: admin.firestore.FieldValue.serverTimestamp()
  });

  return { id: ref.id };
});

export const gerarPreviewImagem = onCall({ timeoutSeconds: 300, memory: '512MiB' }, async request => {
  const uid = exigirUid(request.auth);
  const { geracaoId } = request.data as { geracaoId: string };

  const geracao = await buscarGeracaoDoUsuario(geracaoId, uid).catch(() => null);
  if (!geracao) return { error: 'Geração não encontrada.' };

  const cfg = geracao.config ?? ({} as StudioConfig);
  const total = quantidadeImagens(cfg);
  const ref = admin.firestore().collection('geracoes_midia').doc(geracaoId);
  await ref.update({ status: 'processando', erro: null });

  let gastos = 0;
  try {
    // 1) Recorte do produto (fundo removido) para fidelidade total — sempre via fal.ai.
    const fotos = (geracao.fotos_originais ?? []).slice(0, 10);
    const recortes: string[] = [];
    for (const url of fotos) {
      try {
        const out = await falRun<{ image?: { url: string } }>('fal-ai/birefnet', { image_url: url });
        recortes.push(out?.image?.url ?? url);
      } catch {
        recortes.push(url);
      }
    }

    const usarLeonardo = cfg.provedorImagem === 'leonardo';
    const leonardoInitImageId = usarLeonardo && recortes.length ? await leonardoUploadInitImage(recortes[0]) : undefined;

    const urls: string[] = [];

    for (let i = 1; i <= total; i++) {
      const temSaldo = await consumirCredito(uid, 'imagem');
      if (!temSaldo) {
        if (urls.length === 0) {
          await ref.update({ status: 'pendente' });
          return { error: 'Você não tem créditos de imagem disponíveis.' };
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
            initImageId: leonardoInitImageId
          });
          const job = await leonardoAguardar(generationId);
          if (job.status === 'erro') throw new Error(job.message);
          if (job.status === 'concluido') geradaUrl = job.url;
        } else {
          if (recortes.length) {
            const edit = await falRun<{ images?: { url: string }[] }>('fal-ai/nano-banana/edit', {
              prompt,
              image_urls: recortes,
              num_images: 1
            });
            geradaUrl = edit?.images?.[0]?.url;
          }
          if (!geradaUrl) {
            const out = await falRun<{ images?: { url: string }[] }>('fal-ai/flux/schnell', {
              prompt,
              image_size: size,
              num_images: 1
            });
            geradaUrl = out?.images?.[0]?.url;
          }
        }
        if (!geradaUrl) throw new Error('A IA não retornou imagem.');

        const url = await persistirNoBucket({
          externalUrl: geradaUrl,
          userId: uid,
          geracaoId,
          nome: `preview-${i}-${Date.now()}.png`,
          contentType: 'image/png'
        });
        urls.push(url);
        gastos += 1;
      } catch (e) {
        await devolverCredito(uid, 'imagem');
        throw e;
      }
    }

    await registrarCreditos(geracaoId, { imagem: gastos });
    await ref.update({
      preview_url: urls[0] ?? null,
      config: { ...cfg, previewPaths: urls },
      status: 'pendente'
    });

    return { url: urls[0], urls, creditosImagem: gastos };
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Falha ao gerar prévia.';
    if (gastos) await registrarCreditos(geracaoId, { imagem: gastos });
    await ref.update({ status: 'erro', erro: message });
    return { error: message };
  }
});

export const iniciarVideoFinal = onCall(async request => {
  const uid = exigirUid(request.auth);
  const { geracaoId } = request.data as { geracaoId: string };

  const geracao = await buscarGeracaoDoUsuario(geracaoId, uid).catch(() => null);
  if (!geracao) return { error: 'Geração não encontrada.' };

  const preview = geracao.preview_url;
  if (!preview) return { error: 'Gere e aprove a imagem antes de renderizar o vídeo.' };

  try {
    const tipo = geracao.tipo_midia;
    const cfg = geracao.config ?? ({} as StudioConfig);
    const model = videoModel(tipo);
    const prompt = videoPrompt(cfg);

    let input: Record<string, unknown>;
    if (tipo === 'video_ugc') {
      input = { prompt, image_url: preview, prompt_optimizer: true };
    } else {
      const angulos = (geracao.fotos_originais ?? []).slice(0, 4);
      input = {
        prompt,
        image_url: preview,
        duration: '5',
        negative_prompt: 'deformação, distorção do objeto, morphing, mudança de formato ou de logotipo',
        ...(angulos.length > 1 ? { tail_image_url: angulos[angulos.length - 1] } : {})
      };
    }

    const requestId = await falSubmit(model, input);
    await admin.firestore().collection('geracoes_midia').doc(geracaoId).update({ status: 'processando', erro: null });
    return { requestId };
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Falha ao iniciar renderização.' };
  }
});

export const statusVideoFinal = onCall({ timeoutSeconds: 120 }, async request => {
  const uid = exigirUid(request.auth);
  const { geracaoId, requestId } = request.data as { geracaoId: string; requestId: string };

  const geracao = await buscarGeracaoDoUsuario(geracaoId, uid).catch(() => null);
  if (!geracao) return { error: 'Geração não encontrada.' };

  const ref = admin.firestore().collection('geracoes_midia').doc(geracaoId);

  let job;
  try {
    job = await falStatus(videoModel(geracao.tipo_midia), requestId);
  } catch {
    return { status: 'processando' };
  }
  if (job.status === 'processando') return { status: 'processando' };

  if (job.status === 'erro') {
    await ref.update({ status: 'erro', erro: job.message });
    return { error: job.message };
  }

  try {
    const videoUrl: string | undefined = job.result?.video?.url ?? job.result?.video_url;
    if (!videoUrl) throw new Error('A IA não retornou o vídeo.');

    const url = await persistirNoBucket({
      externalUrl: videoUrl,
      userId: uid,
      geracaoId,
      nome: `final-${Date.now()}.mp4`,
      contentType: 'video/mp4'
    });

    // Crédito de vídeo só após o arquivo estar salvo no Storage.
    const cobrado = await consumirCredito(uid, 'video');
    if (!cobrado) return { error: 'Você não tem créditos de vídeo disponíveis.' };
    await registrarCreditos(geracaoId, { video: 1 });

    await ref.update({ midia_final_url: url, status: 'concluido' });
    return { status: 'concluido', url };
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Falha ao salvar o vídeo.';
    await ref.update({ status: 'erro', erro: message });
    return { error: message };
  }
});
