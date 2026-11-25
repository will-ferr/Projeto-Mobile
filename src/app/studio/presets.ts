/**
 * Opções que o usuário escolhe na tela Criar. Cada "modelo" é a referência de
 * estrutura do folder do produto (onde vai título, produto e preço) mais um
 * conjunto de escolhas prontas, que o usuário ainda pode ajustar.
 */
import { StudioConfig } from '../models/models';

export interface Modelo {
  id: string;
  nome: string;
  icone: string;
  layout: string;
  config: Partial<StudioConfig>;
}

export const MODELOS: Modelo[] = [
  {
    id: 'oferta',
    nome: 'Oferta',
    icone: 'pricetag-outline',
    layout:
      'Estrutura: chamada de oferta grande no topo, produto grande centralizado, preço em destaque no terço inferior.',
    config: { modo: 'varejo', cenario: 'Estúdio clean', luz: 'Suave', selo: 'Oferta' }
  },
  {
    id: 'lancamento',
    nome: 'Lançamento',
    icone: 'rocket-outline',
    layout:
      'Estrutura: produto como herói ocupando o centro, nome do produto no topo, bastante respiro, selo de novidade no canto.',
    config: { modo: 'varejo', cenario: 'Neon urbano', luz: 'Dramática', selo: 'Lançamento' }
  },
  {
    id: 'catalogo',
    nome: 'Catálogo',
    icone: 'grid-outline',
    layout:
      'Estrutura: ficha de catálogo, produto centralizado em fundo limpo, nome no rodapé e diferenciais em lista curta ao lado.',
    config: { modo: 'atacado', cenario: 'Estúdio clean', luz: 'Natural', selo: 'Sem Selo' }
  },
  {
    id: 'premium',
    nome: 'Premium',
    icone: 'diamond-outline',
    layout:
      'Estrutura: composição editorial elegante, produto levemente fora do centro, tipografia fina e pouco texto.',
    config: { modo: 'varejo', cenario: 'Mármore elegante', luz: 'Dramática', selo: 'Sem Selo' }
  }
];

export const PROPORCOES = [
  { valor: '1:1', nome: 'Quadrado (feed)', largura: 1024, altura: 1024 },
  { valor: '4:5', nome: 'Retrato (feed)', largura: 896, altura: 1120 },
  { valor: '9:16', nome: 'Vertical (stories e reels)', largura: 720, altura: 1280 },
  { valor: '16:9', nome: 'Horizontal', largura: 1280, altura: 720 }
];

export const CENARIOS = [
  'Estúdio clean',
  'Mármore elegante',
  'Madeira rústica',
  'Ao ar livre',
  'Neon urbano',
  'Cozinha moderna'
];

export const SELOS = ['Sem Selo', 'Oferta', 'Lançamento', 'Frete Grátis', 'Mais Vendido'];

export const LUZES = ['Suave', 'Natural', 'Dramática', 'Neon'];

export const ESTILOS_CARROSSEL = ['Minimalista', 'Colorido', 'Premium', 'Editorial'];

export function dimensoes(proporcao: string | undefined): { largura: number; altura: number } {
  const { largura, altura } = PROPORCOES.find(p => p.valor === proporcao) ?? PROPORCOES[0];
  return { largura, altura };
}

export function aplicarModelo(config: StudioConfig, id: string): StudioConfig {
  const modelo = MODELOS.find(m => m.id === id);
  return modelo ? { ...config, ...modelo.config, modelo: modelo.id } : config;
}
