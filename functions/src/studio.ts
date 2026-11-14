/**
 * Porta de supabase/functions/_shared/studio.ts (Deno + Postgres/Supabase
 * Storage) para Node.js + Firestore/Firebase Storage.
 */
import * as admin from 'firebase-admin';

export const PASTA_GERADAS = 'midias-geradas';

export type TipoMidia = 'banner' | 'carrossel' | 'video_ugc' | 'video_3d';

export type StudioConfig = {
  tipo: TipoMidia;
  nomeProduto?: string;
  preco?: string;
  topicos?: string;
  modo?: 'varejo' | 'atacado';
  proporcao?: string;
  cenario?: string;
  selo?: string;
  slides?: string;
  estiloCarrossel?: string;
  apresentador?: string;
  tom?: string;
  movimento?: string;
  luz?: string;
  previewPaths?: string[];
  provedorImagem?: 'fal' | 'leonardo';
};

export type GeracaoMidia = {
  user_id: string;
  tipo_midia: TipoMidia;
  status: 'pendente' | 'processando' | 'concluido' | 'erro';
  titulo: string | null;
  foto_original_url: string | null;
  fotos_originais: string[];
  preview_url: string | null;
  midia_final_url: string | null;
  config: StudioConfig;
  erro: string | null;
  creditos_imagem_gastos?: number;
  creditos_video_gastos?: number;
};

/** Busca a geração e garante que pertence ao usuário chamador. */
export async function buscarGeracaoDoUsuario(geracaoId: string, uid: string): Promise<GeracaoMidia & { id: string }> {
  const snap = await admin.firestore().collection('geracoes_midia').doc(geracaoId).get();
  const dados = snap.data() as GeracaoMidia | undefined;
  if (!snap.exists || !dados || dados.user_id !== uid) {
    throw new Error('Geração não encontrada.');
  }
  return { id: snap.id, ...dados };
}

/**
 * Baixa o arquivo gerado pela IA e sobe pro Storage, devolvendo uma URL de
 * download assinada (7 dias) — equivalente ao persistirNoBucket + signPath
 * originais, só que numa chamada só.
 */
export async function persistirNoBucket(opts: {
  externalUrl: string;
  userId: string;
  geracaoId: string;
  nome: string;
  contentType: string;
}): Promise<string> {
  const res = await fetch(opts.externalUrl);
  if (!res.ok) throw new Error(`Falha ao baixar mídia gerada (${res.status})`);
  const buffer = Buffer.from(await res.arrayBuffer());

  const bucket = admin.storage().bucket();
  const path = `${PASTA_GERADAS}/${opts.userId}/${opts.geracaoId}/${opts.nome}`;
  const file = bucket.file(path);
  await file.save(buffer, { contentType: opts.contentType });
  const [url] = await file.getSignedUrl({ action: 'read', expires: Date.now() + 7 * 24 * 60 * 60 * 1000 });
  return url;
}

/** Debita 1 crédito de forma atômica (transação). Retorna false quando não há saldo. */
export async function consumirCredito(userId: string, tipo: 'imagem' | 'video'): Promise<boolean> {
  const ref = admin.firestore().collection('creditos').doc(userId);
  const campo = tipo === 'imagem' ? 'imagens_restantes' : 'videos_restantes';
  return admin.firestore().runTransaction(async tx => {
    const snap = await tx.get(ref);
    const atual = (snap.data()?.[campo] as number | undefined) ?? 0;
    if (!snap.exists || atual <= 0) return false;
    tx.update(ref, { [campo]: atual - 1 });
    return true;
  });
}

/** Devolve 1 crédito quando a geração falha depois de ter sido debitada. */
export async function devolverCredito(userId: string, tipo: 'imagem' | 'video'): Promise<void> {
  const campo = tipo === 'imagem' ? 'imagens_restantes' : 'videos_restantes';
  await admin
    .firestore()
    .collection('creditos')
    .doc(userId)
    .update({ [campo]: admin.firestore.FieldValue.increment(1) });
}

/** Soma o consumo de créditos registrado na linha da geração. */
export async function registrarCreditos(geracaoId: string, delta: { imagem?: number; video?: number }): Promise<void> {
  const updates: Record<string, admin.firestore.FieldValue> = {};
  if (delta.imagem) updates['creditos_imagem_gastos'] = admin.firestore.FieldValue.increment(delta.imagem);
  if (delta.video) updates['creditos_video_gastos'] = admin.firestore.FieldValue.increment(delta.video);
  if (Object.keys(updates).length === 0) return;
  await admin.firestore().collection('geracoes_midia').doc(geracaoId).update(updates);
}

/** Quantidade de imagens a gerar: carrossel usa o número de slides escolhido. */
export function quantidadeImagens(cfg: StudioConfig): number {
  if (cfg.tipo !== 'carrossel') return 1;
  const n = parseInt(String(cfg.slides ?? '').replace(/\D/g, ''), 10);
  if (!Number.isFinite(n) || n < 1) return 3;
  return Math.min(10, n);
}

/** Roteamento inteligente: UGC → MiniMax/Hailuo, 3D Motion → Kling. */
export function videoModel(tipo: string): string {
  return tipo === 'video_ugc'
    ? 'fal-ai/minimax/hailuo-02/standard/image-to-video'
    : 'fal-ai/kling-video/v2.1/pro/image-to-video';
}

function ratioSize(proporcao?: string): { width: number; height: number } {
  if (!proporcao) return { width: 1080, height: 1920 };
  if (proporcao.startsWith('1:1')) return { width: 1080, height: 1080 };
  if (proporcao.startsWith('4:5')) return { width: 1080, height: 1350 };
  if (proporcao.startsWith('16:9')) return { width: 1920, height: 1080 };
  if (proporcao.startsWith('21:9')) return { width: 1920, height: 824 };
  return { width: 1080, height: 1920 };
}

export function imagePrompt(
  cfg: StudioConfig,
  slide?: { index: number; total: number }
): { prompt: string; size: { width: number; height: number } } {
  const partes = [
    `Anúncio publicitário profissional de e-commerce do produto "${cfg.nomeProduto || 'produto'}".`,
    `Cenário: ${cfg.cenario || 'estúdio clean'}.`,
    cfg.modo === 'varejo' && cfg.preco ? `Destaque o preço ${cfg.preco} em tipografia moderna.` : 'Sem exibir preço (catálogo/atacado).',
    cfg.selo && cfg.selo !== 'Sem Selo' ? `Inclua um selo de oferta: ${cfg.selo}.` : '',
    cfg.topicos ? `Diferenciais a comunicar: ${cfg.topicos}.` : '',
    cfg.tipo === 'carrossel' && slide
      ? `Slide ${slide.index} de ${slide.total} de um carrossel, estilo ${cfg.estiloCarrossel || 'minimalista'}, identidade visual consistente entre os slides.`
      : '',
    'Iluminação de estúdio, alta definição, composição limpa, fidelidade total ao produto enviado.'
  ];
  return { prompt: partes.filter(Boolean).join(' '), size: ratioSize(cfg.proporcao) };
}

export function videoPrompt(cfg: StudioConfig): string {
  if (cfg.tipo === 'video_ugc') {
    return [
      `Vídeo UGC realista com ${cfg.apresentador || 'modelo'} apresentando/vestindo o produto "${cfg.nomeProduto || 'produto'}" para a câmera do celular,`,
      `tom ${cfg.tom || 'empolgado'}, expressões faciais e gestos humanos naturais, corpo em movimento suave,`,
      'caimento realista do tecido/peça no corpo, proporções anatômicas corretas, ambiente cotidiano com luz natural.',
      cfg.topicos ? `Destacando: ${cfg.topicos}.` : ''
    ]
      .filter(Boolean)
      .join(' ');
  }
  return [
    `Showcase 3D cinematográfico do produto "${cfg.nomeProduto || 'produto'}":`,
    `${cfg.movimento || 'giro 360° suave'}, iluminação ${cfg.luz || 'de estúdio'},`,
    'câmera estável, geometria e materiais fiéis às fotos de referência de múltiplos ângulos,',
    'sem deformações, sem alterar formato, cores ou logotipos do objeto.'
  ].join(' ');
}
