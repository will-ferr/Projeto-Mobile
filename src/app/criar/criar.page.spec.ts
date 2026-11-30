import { CriarPage } from './criar.page';

const PIXEL = 'data:image/jpeg;base64,aGVsbG8=';

function criarPagina(urls: string[], opcoes: { falharAoSalvar?: boolean } = {}) {
  const studio = jasmine.createSpyObj('studio', ['criarGeracao', 'gerarPreviewImagem']);
  studio.criarGeracao.and.resolveTo('geracao-1');
  studio.gerarPreviewImagem.and.resolveTo({ urls, aviso: null });

  const supabase = jasmine.createSpyObj('supabase', ['getCurrentUser', 'criarPasta', 'criarPost']);
  supabase.getCurrentUser.and.resolveTo({ id: 'u1', email: null });
  supabase.criarPasta.and.resolveTo();
  supabase.criarPost.and.callFake(() =>
    opcoes.falharAoSalvar ? Promise.reject(new Error('rede')) : Promise.resolve({})
  );

  const loadingCtrl = { create: async () => ({ message: '', present: async () => {}, dismiss: async () => true }) };

  const pagina = new CriarPage(studio, supabase, {} as any, {} as any, {} as any, loadingCtrl as any);
  pagina.config.nomeProduto = ' Café ';
  return { pagina, studio, supabase };
}

describe('CriarPage', () => {
  it('salva todos os slides do carrossel na pasta do produto', async () => {
    const { pagina, supabase } = criarPagina([PIXEL, PIXEL, PIXEL]);
    pagina.selecionarFormato('carrossel');

    await pagina.gerarAgora();

    expect(supabase.criarPasta).toHaveBeenCalledOnceWith('u1', 'Café');
    expect(supabase.criarPost.calls.allArgs().map((a: any[]) => [a[0].pasta, a[0].grupo, a[0].ordem])).toEqual([
      ['Café', 'geracao-1', 1],
      ['Café', 'geracao-1', 2],
      ['Café', 'geracao-1', 3]
    ]);
  });

  it('envia a foto do produto para a geração', async () => {
    const { pagina, studio } = criarPagina([PIXEL]);
    pagina.foto = PIXEL;

    await pagina.gerarAgora();

    expect(studio.gerarPreviewImagem.calls.mostRecent().args[1]).toBe(PIXEL);
  });

  it('usa formato vertical e cenas válidas no vídeo', () => {
    const { pagina } = criarPagina([PIXEL]);
    pagina.config.slides = '8';

    pagina.selecionarFormato('video');

    expect(pagina.config.proporcao).toBe('9:16');
    expect(pagina.config.slides).toBe('3');
  });

  it('não envia preço em modelo de catálogo', async () => {
    const { pagina, studio } = criarPagina([PIXEL]);
    pagina.config.preco = 'R$ 10';
    pagina.selecionarModelo('catalogo');

    await pagina.gerarAgora();

    expect(studio.criarGeracao.calls.mostRecent().args[1].preco).toBeUndefined();
  });

  it('mostra as imagens já cobradas mesmo se a galeria falhar', async () => {
    const { pagina } = criarPagina([PIXEL], { falharAoSalvar: true });

    await pagina.gerarAgora();

    expect(pagina.fase).toBe('concluido');
    expect(pagina.resultados.length).toBe(1);
    expect(pagina.aviso).toContain('galeria');
  });
});
