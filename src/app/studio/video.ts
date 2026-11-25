/**
 * Monta um vídeo curto no próprio aparelho a partir das imagens geradas
 * (zoom lento, transição entre cenas e título), com canvas + MediaRecorder.
 * Não usa IA de vídeo nem servidor, então não tem custo.
 */
import { carregarImagem } from './imagem';

export interface Quadro {
  cena: number;
  /** 0 a 1: andamento dentro da cena, usado no zoom. */
  progresso: number;
  /** 0 a 1: quanto a próxima cena já apareceu. */
  transicao: number;
}

export interface OpcoesVideo {
  titulo?: string | null;
  duracaoCenaMs?: number;
}

const TRANSICAO_MS = 500;
const FPS = 30;
const ZOOM = 0.12;

const FORMATOS = [
  { mime: 'video/mp4;codecs=avc1.42E01E', extensao: 'mp4' },
  { mime: 'video/mp4', extensao: 'mp4' },
  { mime: 'video/webm;codecs=vp9', extensao: 'webm' },
  { mime: 'video/webm', extensao: 'webm' }
];

export function escolherFormatoVideo(suporta: (mime: string) => boolean) {
  return FORMATOS.find(f => suporta(f.mime)) ?? null;
}

export function quadroNoTempo(ms: number, cenas: number, duracaoCenaMs: number, transicaoMs: number): Quadro {
  const cena = Math.min(cenas - 1, Math.floor(ms / duracaoCenaMs));
  const dentro = ms - cena * duracaoCenaMs;
  const inicioTransicao = duracaoCenaMs - transicaoMs;
  return {
    cena,
    progresso: Math.min(1, dentro / duracaoCenaMs),
    transicao: cena < cenas - 1 && dentro > inicioTransicao ? (dentro - inicioTransicao) / transicaoMs : 0
  };
}

function desenharCena(ctx: CanvasRenderingContext2D, img: HTMLImageElement, progresso: number, opacidade: number): void {
  const { width, height } = ctx.canvas;
  const escala = Math.max(width / img.naturalWidth, height / img.naturalHeight) * (1 + ZOOM * progresso);
  const w = img.naturalWidth * escala;
  const h = img.naturalHeight * escala;
  ctx.globalAlpha = opacidade;
  ctx.drawImage(img, (width - w) / 2, (height - h) / 2, w, h);
  ctx.globalAlpha = 1;
}

function desenharTitulo(ctx: CanvasRenderingContext2D, titulo: string): void {
  const { width, height } = ctx.canvas;
  const tamanho = Math.round(width * 0.06);
  const faixa = tamanho * 3;
  const gradiente = ctx.createLinearGradient(0, height - faixa, 0, height);
  gradiente.addColorStop(0, 'rgba(0,0,0,0)');
  gradiente.addColorStop(1, 'rgba(0,0,0,0.75)');
  ctx.fillStyle = gradiente;
  ctx.fillRect(0, height - faixa, width, faixa);
  ctx.fillStyle = '#fff';
  ctx.font = `700 ${tamanho}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(titulo, width / 2, height - tamanho, width * 0.9);
}

export async function gerarVideo(imagens: string[], opcoes: OpcoesVideo = {}): Promise<Blob> {
  if (imagens.length === 0) {
    throw new Error('Nenhuma imagem para montar o vídeo.');
  }
  const formato =
    typeof MediaRecorder === 'undefined' ? null : escolherFormatoVideo(t => MediaRecorder.isTypeSupported(t));
  const canvas = document.createElement('canvas');
  if (!formato || !canvas.captureStream) {
    throw new Error('Este navegador não consegue gravar vídeo.');
  }

  const cenas = await Promise.all(imagens.map(carregarImagem));
  // Codificadores de vídeo exigem largura e altura pares.
  canvas.width = cenas[0].naturalWidth - (cenas[0].naturalWidth % 2);
  canvas.height = cenas[0].naturalHeight - (cenas[0].naturalHeight % 2);
  const ctx = canvas.getContext('2d')!;

  // Com uma imagem só, a cena dura mais para o vídeo não ficar curto demais.
  const duracaoCena = opcoes.duracaoCenaMs ?? (cenas.length === 1 ? 5000 : 3000);
  const transicao = Math.min(TRANSICAO_MS, duracaoCena / 3);
  const total = duracaoCena * cenas.length;

  const desenhar = (ms: number) => {
    const q = quadroNoTempo(ms, cenas.length, duracaoCena, transicao);
    desenharCena(ctx, cenas[q.cena], q.progresso, 1);
    if (q.transicao > 0) {
      desenharCena(ctx, cenas[q.cena + 1], 0, q.transicao);
    }
    if (opcoes.titulo) {
      desenharTitulo(ctx, opcoes.titulo);
    }
  };

  desenhar(0);
  const stream = canvas.captureStream(FPS);
  const gravador = new MediaRecorder(stream, { mimeType: formato.mime, videoBitsPerSecond: 4_000_000 });
  const pedacos: Blob[] = [];
  gravador.ondataavailable = e => pedacos.push(e.data);

  const finalizado = new Promise<void>((resolve, reject) => {
    gravador.onstop = () => resolve();
    gravador.onerror = () => reject(new Error('Falha ao gravar o vídeo.'));
  });

  gravador.start();
  const inicio = performance.now();
  // setTimeout em vez de requestAnimationFrame: o rAF para de vez com a aba em segundo plano.
  const proximo = () => {
    const ms = performance.now() - inicio;
    if (ms >= total) {
      gravador.stop();
      return;
    }
    desenhar(ms);
    setTimeout(proximo, 1000 / FPS);
  };
  proximo();

  try {
    await finalizado;
  } finally {
    stream.getTracks().forEach(t => t.stop());
  }
  return new Blob(pedacos, { type: formato.mime.split(';')[0] });
}
