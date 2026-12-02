/** Transforma as escolhas da tela Criar no prompt enviado à IA. */
import { StudioConfig } from '../models/models';
import { MODELOS } from './presets';

export interface Posicao {
  index: number;
  total: number;
}

const CENAS_VIDEO = [
  'plano de abertura com o produto inteiro em destaque',
  'close nos detalhes e na textura do produto',
  'o produto em uso, em um contexto real',
  'o produto visto de um ângulo lateral',
  'plano de encerramento com o produto centralizado'
];

export function quantidadeImagens(cfg: StudioConfig): number {
  if (cfg.tipo === 'banner') return 1;
  const n = parseInt(String(cfg.slides ?? '').replace(/\D/g, ''), 10);
  if (!Number.isFinite(n) || n < 1) return 3;
  return Math.min(10, n);
}

export function montarPrompt(cfg: StudioConfig, posicao?: Posicao, temFoto = false): string {
  const modelo = MODELOS.find(m => m.id === cfg.modelo);
  const partes = [
    `Anúncio publicitário profissional de e-commerce do produto "${cfg.nomeProduto || 'produto'}".`,
    temFoto
      ? 'Use o produto da foto de referência (imagem 0) e preserve fielmente formato, cores, rótulo e logotipo; troque apenas o fundo e a composição.'
      : '',
    // A estrutura de folder vale para peças impressas; as cenas de vídeo seguem o roteiro abaixo.
    cfg.tipo !== 'video' && modelo ? modelo.layout : '',
    `Cenário: ${cfg.cenario || 'Estúdio clean'}.`,
    `Iluminação: ${cfg.luz || 'Suave'}.`,
    cfg.modo !== 'atacado' && cfg.preco
      ? `Destaque o preço com o texto exato "${cfg.preco}" em tipografia moderna.`
      : 'Sem exibir preço.',
    cfg.selo && cfg.selo !== 'Sem Selo' ? `Inclua um selo com o texto exato "${cfg.selo}".` : '',
    cfg.topicos ? `Diferenciais a comunicar, como texto na peça: "${cfg.topicos}".` : '',
    cfg.tipo === 'carrossel' && posicao
      ? `Slide ${posicao.index} de ${posicao.total} de um carrossel, estilo ${cfg.estiloCarrossel || 'Minimalista'}, identidade visual consistente entre os slides.`
      : '',
    cfg.tipo === 'video' && posicao
      ? `Cena ${posicao.index} de ${posicao.total} de um vídeo curto: ${CENAS_VIDEO[(posicao.index - 1) % CENAS_VIDEO.length]}.`
      : '',
    'Alta definição, composição limpa.',
    // Modelos de imagem tendem a renderizar texto em inglês por padrão, mesmo com o resto
    // do prompt em português — essa instrução explícita é o que de fato corrige isso.
    'Todo texto, palavra, número ou letra escrita na imagem deve estar em português do Brasil, com acentuação e ortografia corretas; nunca traduza, substitua ou escreva em inglês qualquer texto solicitado acima.'
  ];
  return partes.filter(Boolean).join(' ');
}
