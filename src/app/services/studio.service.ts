import { Injectable } from '@angular/core';
import { addDoc, collection, doc, getDoc, runTransaction, serverTimestamp, updateDoc } from 'firebase/firestore';
import { StudioConfig, TipoMidia } from '../models/models';
import { FirebaseService } from './firebase.service';

const PASTA_ORIGINAIS = 'produtos-originais';
const PASTA_GERADAS = 'midias-geradas';
const WORKER_URL = 'https://insolit-studio-worker.jdopropio.workers.dev';

type GerarPreviewResultado = { url: string; urls: string[]; creditosImagem: number } | { error: string };

/**
 * Client do fluxo de criação de mídia (Studio). A geração de imagem roda no
 * Cloudflare Worker (Workers AI, modelo Flux) — único lugar que guarda um
 * segredo (o token da conta Cloudflare). Créditos, geracoes_midia e o
 * upload da imagem final são feitos direto pelo app no Firestore/Storage.
 *
 * Não há geração de vídeo nesse momento (a fal.ai, que fazia isso, saiu de
 * cena junto com o Supabase; o Workers AI não tem modelo de vídeo).
 */
@Injectable({
  providedIn: 'root'
})
export class StudioService {
  constructor(private firebase: FirebaseService) {}

  /** Envia a foto original do produto pro Storage e devolve a URL de download. */
  async enviarFotoOriginal(userId: string, file: File): Promise<string> {
    const extensao = file.name.split('.').pop() ?? 'jpg';
    const path = `${PASTA_ORIGINAIS}/${userId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${extensao}`;
    return this.firebase.uploadArquivo(path, file);
  }

  async criarGeracao(tipo: TipoMidia, fotos: string[], config: StudioConfig): Promise<string> {
    const user = await this.firebase.getCurrentUser();
    if (!user) {
      throw new Error('Não autenticado.');
    }
    const ref = await addDoc(collection(this.firebase.getFirestore(), 'geracoes_midia'), {
      user_id: user.id,
      tipo_midia: tipo,
      status: 'pendente',
      titulo: config?.nomeProduto ?? null,
      foto_original_url: fotos[0] ?? null,
      fotos_originais: fotos,
      preview_url: null,
      config: config ?? {},
      erro: null,
      criado_em: serverTimestamp()
    });
    return ref.id;
  }

  async gerarPreviewImagem(geracaoId: string): Promise<GerarPreviewResultado> {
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
    const total = this.quantidadeImagens(cfg);
    await updateDoc(ref, { status: 'processando', erro: null });

    const idToken = await this.firebase.getIdToken();
    if (!idToken) {
      return { error: 'Sessão expirada. Faça login novamente.' };
    }

    const urls: string[] = [];
    let gastos = 0;
    try {
      for (let i = 1; i <= total; i++) {
        const temSaldo = await this.consumirCreditoImagem(user.id);
        if (!temSaldo) {
          if (urls.length === 0) {
            await updateDoc(ref, { status: 'pendente' });
            return { error: 'Você não tem créditos de imagem disponíveis.' };
          }
          break;
        }
        try {
          const prompt = this.montarPrompt(cfg, total > 1 ? { index: i, total } : undefined);
          const res = await fetch(WORKER_URL, {
            method: 'POST',
            headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt })
          });
          const json = (await res.json()) as { imagemBase64?: string; error?: string };
          if (!res.ok || !json.imagemBase64) {
            throw new Error(json.error ?? 'A IA não retornou imagem.');
          }

          const blob = this.base64ParaBlob(json.imagemBase64);
          const path = `${PASTA_GERADAS}/${user.id}/${geracaoId}/preview-${i}-${Date.now()}.jpg`;
          const url = await this.firebase.uploadArquivo(path, blob);
          urls.push(url);
          gastos += 1;
        } catch (e) {
          await this.devolverCreditoImagem(user.id);
          throw e;
        }
      }

      await updateDoc(ref, { preview_url: urls[0] ?? null, status: 'pendente' });
      return { url: urls[0], urls, creditosImagem: gastos };
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Falha ao gerar prévia.';
      await updateDoc(ref, { status: 'erro', erro: message });
      return { error: message };
    }
  }

  // ---------- Créditos (transação no Firestore, feita pelo próprio app) ----------

  private async consumirCreditoImagem(userId: string): Promise<boolean> {
    const ref = doc(this.firebase.getFirestore(), 'creditos', userId);
    return runTransaction(this.firebase.getFirestore(), async tx => {
      const snap = await tx.get(ref);
      const atual = (snap.data()?.['imagens_restantes'] as number | undefined) ?? 0;
      if (!snap.exists() || atual <= 0) return false;
      tx.update(ref, { imagens_restantes: atual - 1 });
      return true;
    });
  }

  private async devolverCreditoImagem(userId: string): Promise<void> {
    const ref = doc(this.firebase.getFirestore(), 'creditos', userId);
    await runTransaction(this.firebase.getFirestore(), async tx => {
      const snap = await tx.get(ref);
      const atual = (snap.data()?.['imagens_restantes'] as number | undefined) ?? 0;
      tx.update(ref, { imagens_restantes: atual + 1 });
    });
  }

  // ---------- Prompt (porta de _shared/studio.ts, sem a parte de vídeo) ----------

  private quantidadeImagens(cfg: StudioConfig): number {
    if (cfg.tipo !== 'carrossel') return 1;
    const n = parseInt(String(cfg.slides ?? '').replace(/\D/g, ''), 10);
    if (!Number.isFinite(n) || n < 1) return 3;
    return Math.min(10, n);
  }

  private montarPrompt(cfg: StudioConfig, slide?: { index: number; total: number }): string {
    const partes = [
      `Anúncio publicitário profissional de e-commerce do produto "${cfg.nomeProduto || 'produto'}".`,
      `Cenário: ${cfg.cenario || 'estúdio clean'}.`,
      cfg.modo === 'varejo' && cfg.preco
        ? `Destaque o preço ${cfg.preco} em tipografia moderna.`
        : 'Sem exibir preço (catálogo/atacado).',
      cfg.selo && cfg.selo !== 'Sem Selo' ? `Inclua um selo de oferta: ${cfg.selo}.` : '',
      cfg.topicos ? `Diferenciais a comunicar: ${cfg.topicos}.` : '',
      cfg.tipo === 'carrossel' && slide
        ? `Slide ${slide.index} de ${slide.total} de um carrossel, estilo ${cfg.estiloCarrossel || 'minimalista'}, identidade visual consistente entre os slides.`
        : '',
      'Iluminação de estúdio, alta definição, composição limpa.'
    ];
    return partes.filter(Boolean).join(' ');
  }

  private base64ParaBlob(base64: string, contentType = 'image/jpeg'): Blob {
    const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
    return new Blob([bytes], { type: contentType });
  }
}
