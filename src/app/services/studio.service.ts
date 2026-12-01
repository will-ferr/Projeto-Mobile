import { Injectable, inject } from '@angular/core';
import { addDoc, collection, doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { StudioConfig, TipoMidia } from '../models/models';
import { redimensionarImagem } from '../studio/imagem';
import { dimensoes } from '../studio/presets';
import { montarPrompt, quantidadeImagens } from '../studio/prompt';
import { FirebaseService } from './firebase.service';

const WORKER_URL = 'https://insolit-studio-worker.jdopropio.workers.dev';

const LIMITE_DATA_URI = 900_000;

type GerarPreviewResultado = { urls: string[]; aviso: string | null } | { error: string };

/**
 * Client do fluxo de criação de mídia (Studio). A geração de imagem roda no
 * Cloudflare Worker (Workers AI, modelo FLUX.2 klein), que guarda o token da
 * conta Cloudflare e também cobra o crédito de cada imagem. geracoes_midia é
 * gravada direto pelo app no Firestore.
 *
 * Sem Firebase Storage (passou a exigir plano pago também) — cada imagem
 * gerada é guardada como data URI (base64) em um documento próprio de
 * `posts` (pela tela Criar), recomprimida como JPEG para ficar abaixo do
 * limite de 1MB por documento.
 *
 * A foto do produto, quando enviada, vai só no pedido ao Worker (imagem de
 * referência) e não é armazenada. O vídeo é montado no aparelho a partir
 * das imagens geradas (ver studio/video.ts).
 */
@Injectable({
  providedIn: 'root'
})
export class StudioService {
  private firebase = inject(FirebaseService);


  async criarGeracao(tipo: TipoMidia, config: StudioConfig): Promise<string> {
    const user = await this.firebase.getCurrentUser();
    if (!user) {
      throw new Error('Não autenticado.');
    }
    const ref = await addDoc(collection(this.firebase.getFirestore(), 'geracoes_midia'), {
      user_id: user.id,
      tipo_midia: tipo,
      status: 'pendente',
      titulo: config?.nomeProduto ?? null,
      config: config ?? {},
      erro: null,
      criado_em: serverTimestamp()
    });
    return ref.id;
  }

  async gerarPreviewImagem(
    geracaoId: string,
    fotoReferencia: string | null = null,
    aoProgredir?: (atual: number, total: number) => void
  ): Promise<GerarPreviewResultado> {
    const user = await this.firebase.getCurrentUser();
    if (!user) {
      return { error: 'Não autenticado.' };
    }

    const ref = doc(this.firebase.getFirestore(), 'geracoes_midia', geracaoId);
    const snap = await getDoc(ref);
    if (!snap.exists() || snap.data()?.['user_id'] !== user.id) {
      return { error: 'Geração não encontrada.' };
    }

    const cfg = (snap.data()?.['config'] ?? {}) as StudioConfig;
    const total = quantidadeImagens(cfg);
    await updateDoc(ref, { status: 'processando', erro: null });

    const idToken = await this.firebase.getIdToken();
    if (!idToken) {
      return { error: 'Sessão expirada. Faça login novamente.' };
    }

    const urls: string[] = [];
    let falha: string | null = null;
    try {
      for (let i = 1; i <= total; i++) {
        aoProgredir?.(i, total);
        const prompt = montarPrompt(cfg, total > 1 ? { index: i, total } : undefined, !!fotoReferencia);
        urls.push(await this.gerarImagem(idToken, prompt, cfg, fotoReferencia));
      }
    } catch (e) {
      falha = e instanceof Error ? e.message : 'Falha ao gerar prévia.';
    }

    // Imagens já geradas (e cobradas) são entregues mesmo se uma seguinte falhar.
    // Registrar o status é secundário: se falhar, não pode descartar o que já foi cobrado.
    await updateDoc(ref, { status: urls.length ? 'pendente' : 'erro', erro: falha }).catch(e =>
      console.warn('Não foi possível atualizar a geração', e)
    );
    if (urls.length === 0) {
      return { error: falha ?? 'Falha ao gerar prévia.' };
    }
    return { urls, aviso: falha ? `Geradas ${urls.length} de ${total} imagens. ${falha}` : null };
  }

  private async gerarImagem(
    idToken: string,
    prompt: string,
    cfg: StudioConfig,
    fotoReferencia: string | null
  ): Promise<string> {
    const { largura, altura } = dimensoes(cfg.proporcao);
    const res = await fetch(WORKER_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt,
        width: largura,
        height: altura,
        // O Worker recebe só o base64, sem o prefixo "data:image/jpeg;base64,".
        fotoBase64: fotoReferencia?.split(',')[1]
      })
    });
    const texto = await res.text();
    let json: { imagemBase64?: string; error?: string } = {};
    try {
      json = JSON.parse(texto);
    } catch {
      // Resposta não era JSON (ex.: página de erro do Cloudflare) — segue com json vazio,
      // o erro abaixo usa o status HTTP em vez de uma mensagem de parse confusa.
    }
    if (!res.ok || !json.imagemBase64) {
      throw new Error(json.error ?? `Falha ao gerar imagem (HTTP ${res.status}).`);
    }
    return this.prepararParaFirestore(`data:image/jpeg;base64,${json.imagemBase64}`);
  }

  /** Recomprime a imagem; se ainda passar perto do limite de 1MB por documento, reduz mais. */
  private async prepararParaFirestore(original: string): Promise<string> {
    const boa = await redimensionarImagem(original, 1280, 0.8);
    return boa.length < LIMITE_DATA_URI ? boa : redimensionarImagem(original, 960, 0.7);
  }
}
