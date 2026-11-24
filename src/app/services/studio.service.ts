import { Injectable } from '@angular/core';
import { addDoc, collection, doc, getDoc, runTransaction, serverTimestamp, updateDoc } from 'firebase/firestore';
import { StudioConfig, TipoMidia } from '../models/models';
import { FirebaseService } from './firebase.service';

const WORKER_URL = 'https://insolit-studio-worker.jdopropio.workers.dev';

type GerarPreviewResultado = { url: string; urls: string[]; creditosImagem: number } | { error: string };

/**
 * Client do fluxo de criação de mídia (Studio). A geração de imagem roda no
 * Cloudflare Worker (Workers AI, modelo Flux) — único lugar que guarda um
 * segredo (o token da conta Cloudflare). Créditos e geracoes_midia são
 * feitos direto pelo app no Firestore.
 *
 * Sem Firebase Storage (passou a exigir plano pago também) — a imagem
 * gerada é guardada como data URI (base64) direto no campo `preview_url`
 * do Firestore (e em `posts.image_url`, pra Minha Galeria). A imagem
 * original do Flux fica em ~350-500KB; antes de salvar, é redimensionada
 * no navegador (canvas) pra no máximo 480px no lado maior, o que deixa
 * cada imagem em ~40-90KB — bem abaixo do limite de 1MB por documento,
 * mesmo guardando várias no mesmo lugar com o tempo.
 *
 * Não há geração de vídeo nesse momento (a fal.ai, que fazia isso, saiu de
 * cena junto com o Supabase; o Workers AI não tem modelo de vídeo).
 */
@Injectable({
  providedIn: 'root'
})
export class StudioService {
  constructor(private firebase: FirebaseService) {}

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

          urls.push(await this.redimensionarBase64(json.imagemBase64));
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

  // ---------- Redimensionamento (deixa a imagem leve o bastante pro Firestore) ----------

  /** Reduz a imagem (via canvas) pra no máximo `maxLado` px no maior lado, e recomprime como JPEG. */
  private async redimensionarBase64(base64Original: string, maxLado = 480, qualidade = 0.72): Promise<string> {
    const original = `data:image/jpeg;base64,${base64Original}`;
    try {
      const img = new Image();
      const carregada = new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Falha ao processar a imagem gerada.'));
      });
      img.src = original;
      await carregada;

      const escala = Math.min(1, maxLado / Math.max(img.naturalWidth, img.naturalHeight));
      const largura = Math.max(1, Math.round(img.naturalWidth * escala));
      const altura = Math.max(1, Math.round(img.naturalHeight * escala));

      const canvas = document.createElement('canvas');
      canvas.width = largura;
      canvas.height = altura;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return original;
      }
      ctx.drawImage(img, 0, 0, largura, altura);
      return canvas.toDataURL('image/jpeg', qualidade);
    } catch {
      // Se o redimensionamento falhar por algum motivo, usa a imagem original
      // (maior, mas ainda dentro do limite de 1MB do Firestore sozinha).
      return original;
    }
  }
}
