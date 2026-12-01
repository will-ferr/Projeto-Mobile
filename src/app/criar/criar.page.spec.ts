import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { LoadingController, ToastController } from '@ionic/angular';
import { CriarPage } from './criar.page';
import { StudioService } from '../services/studio.service';
import { BancoService } from '../services/banco.service';
import { TemaService } from '../services/tema.service';

const PIXEL = 'data:image/jpeg;base64,aGVsbG8=';

/** CriarPage injeta suas dependências com inject(), então precisa ser criada dentro
 * do contexto do TestBed (não dá mais pra instanciar a classe direto com `new`). */
function criarPagina(urls: string[], opcoes: { falharAoSalvar?: boolean } = {}) {
  const studio = jasmine.createSpyObj('studio', ['criarGeracao', 'gerarPreviewImagem']);
  studio.criarGeracao.and.resolveTo('geracao-1');
  studio.gerarPreviewImagem.and.resolveTo({ urls, aviso: null });

  const banco = jasmine.createSpyObj('banco', ['getCurrentUser', 'criarPasta', 'criarPost']);
  banco.getCurrentUser.and.resolveTo({ id: 'u1', email: null });
  banco.criarPasta.and.resolveTo();
  banco.criarPost.and.callFake(() =>
    opcoes.falharAoSalvar ? Promise.reject(new Error('rede')) : Promise.resolve({})
  );

  const loadingCtrl = { create: async () => ({ message: '', present: async () => {}, dismiss: async () => true }) };

  TestBed.configureTestingModule({
    providers: [
      { provide: StudioService, useValue: studio },
      { provide: BancoService, useValue: banco },
      { provide: TemaService, useValue: {} },
      { provide: Router, useValue: {} },
      { provide: ToastController, useValue: {} },
      { provide: LoadingController, useValue: loadingCtrl }
    ]
  });
  const pagina = TestBed.runInInjectionContext(() => new CriarPage());
  pagina.config.nomeProduto = ' Café ';
  return { pagina, studio, banco };
}

describe('CriarPage', () => {
  it('salva todos os slides do carrossel na pasta do produto', async () => {
    const { pagina, banco } = criarPagina([PIXEL, PIXEL, PIXEL]);
    pagina.selecionarFormato('carrossel');

    await pagina.gerarAgora();

    expect(banco.criarPasta).toHaveBeenCalledOnceWith('u1', 'Café');
    expect(banco.criarPost.calls.allArgs().map((a: any[]) => [a[0].pasta, a[0].grupo, a[0].ordem])).toEqual([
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
