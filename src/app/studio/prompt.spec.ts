import { MODELOS, aplicarModelo, dimensoes } from './presets';
import { montarPrompt, quantidadeImagens } from './prompt';

describe('presets', () => {
  it('devolve largura e altura da proporção escolhida', () => {
    expect(dimensoes('9:16')).toEqual({ largura: 720, altura: 1280 });
  });

  it('usa quadrado quando a proporção não é conhecida', () => {
    expect(dimensoes(undefined)).toEqual({ largura: 1024, altura: 1024 });
    expect(dimensoes('7:3')).toEqual({ largura: 1024, altura: 1024 });
  });

  it('aplica o modelo sem apagar o que o usuário digitou', () => {
    const config = aplicarModelo({ tipo: 'banner', nomeProduto: 'Tênis', preco: 'R$ 99' }, 'catalogo');
    expect(config.modelo).toBe('catalogo');
    expect(config.modo).toBe('atacado');
    expect(config.nomeProduto).toBe('Tênis');
    expect(config.preco).toBe('R$ 99');
  });

  it('todo modelo tem uma estrutura de layout', () => {
    expect(MODELOS.every(m => m.layout.length > 0)).toBeTrue();
  });
});

describe('quantidadeImagens', () => {
  it('gera uma imagem para banner', () => {
    expect(quantidadeImagens({ tipo: 'banner', slides: '5' })).toBe(1);
  });

  it('gera um item por slide do carrossel, até 10', () => {
    expect(quantidadeImagens({ tipo: 'carrossel', slides: '5' })).toBe(5);
    expect(quantidadeImagens({ tipo: 'carrossel', slides: '40' })).toBe(10);
  });

  it('gera uma imagem por cena do vídeo, 3 por padrão', () => {
    expect(quantidadeImagens({ tipo: 'video' })).toBe(3);
    expect(quantidadeImagens({ tipo: 'video', slides: '2' })).toBe(2);
  });
});

describe('montarPrompt', () => {
  it('inclui a estrutura do modelo escolhido', () => {
    const prompt = montarPrompt({ tipo: 'banner', nomeProduto: 'Café', modelo: 'oferta' });
    expect(prompt).toContain(MODELOS.find(m => m.id === 'oferta')!.layout);
  });

  it('manda preservar o produto quando há foto de referência', () => {
    expect(montarPrompt({ tipo: 'banner' }, undefined, true)).toContain('foto de referência');
    expect(montarPrompt({ tipo: 'banner' })).not.toContain('foto de referência');
  });

  it('só destaca preço no varejo', () => {
    expect(montarPrompt({ tipo: 'banner', modo: 'varejo', preco: 'R$ 10' })).toContain('R$ 10');
    expect(montarPrompt({ tipo: 'banner', modo: 'atacado', preco: 'R$ 10' })).not.toContain('R$ 10');
  });

  it('inclui cenário, iluminação, selo e diferenciais', () => {
    const prompt = montarPrompt({
      tipo: 'banner',
      cenario: 'Madeira rústica',
      luz: 'Dramática',
      selo: 'Frete Grátis',
      topicos: 'grãos especiais'
    });
    for (const trecho of ['Madeira rústica', 'Dramática', 'Frete Grátis', 'grãos especiais']) {
      expect(prompt).toContain(trecho);
    }
  });

  it('varia a cena em cada imagem de um vídeo', () => {
    const cfg = { tipo: 'video' as const };
    expect(montarPrompt(cfg, { index: 1, total: 3 })).not.toBe(montarPrompt(cfg, { index: 2, total: 3 }));
  });
});
