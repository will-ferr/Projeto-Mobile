import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { LoadingController, ToastController } from '@ionic/angular';
import { StudioService } from '../services/studio.service';
import { BancoService } from '../services/banco.service';
import { TemaService } from '../services/tema.service';
import { StudioConfig, TipoMidia } from '../models/models';
import { dataUriParaArquivo, nomeArquivo, redimensionarImagem } from '../studio/imagem';
import { aplicarModelo, CENARIOS, ESTILOS_CARROSSEL, LUZES, MODELOS, PROPORCOES, SELOS } from '../studio/presets';
import { quantidadeImagens } from '../studio/prompt';

type FaseResultado = 'gerando-imagem' | 'concluido' | 'erro';

interface Resultado {
  url: string;
  arquivo: File;
}

/** O FLUX.2 exige imagem de referência menor que 512x512. */
const MAX_LADO_FOTO = 511;

function configInicial(): StudioConfig {
  return aplicarModelo(
    {
      tipo: 'banner',
      nomeProduto: '',
      preco: '',
      topicos: '',
      proporcao: '1:1',
      slides: '3',
      estiloCarrossel: ESTILOS_CARROSSEL[0]
    },
    MODELOS[0].id
  );
}

@Component({
  selector: 'app-criar',
  templateUrl: './criar.page.html',
  styleUrls: ['./criar.page.scss'],
  standalone: false
})
export class CriarPage {
  private studio = inject(StudioService);
  private banco = inject(BancoService);
  tema = inject(TemaService);
  private router = inject(Router);
  private toastCtrl = inject(ToastController);
  private loadingCtrl = inject(LoadingController);

  etapa = 1;
  /** Passo do formulário dentro da etapa 1: 1 Foto, 2 Formato/Modelo, 3 Produto, 4 Ajustes. */
  passo = 1;
  readonly totalPassos = 4;
  config = configInicial();
  /** Foto do produto já reduzida (data URI). Só é enviada à IA, não é salva. */
  foto: string | null = null;

  fase: FaseResultado = 'gerando-imagem';
  resultados: Resultado[] = [];
  imagensGeradas: string[] = [];
  aviso: string | null = null;
  mensagemErro: string | null = null;
  /** Campo "Nome do produto" sem preenchimento ao tentar avançar. */
  erroNome = false;
  /** Mostrado no topo do formulário ao voltar de uma geração que falhou, para o usuário lembrar o motivo. */
  avisoAnterior: string | null = null;

  readonly modelos = MODELOS;
  readonly proporcoes = PROPORCOES;
  readonly cenarios = CENARIOS;
  readonly selos = SELOS;
  readonly luzes = LUZES;
  readonly estilosCarrossel = ESTILOS_CARROSSEL;
  readonly formatos: { valor: TipoMidia; nome: string; icone: string }[] = [
    { valor: 'banner', nome: 'Banner', icone: 'image-outline' },
    { valor: 'carrossel', nome: 'Carrossel', icone: 'copy-outline' },
    { valor: 'video', nome: 'Vídeo', icone: 'videocam-outline' }
  ];

  get opcoesDeQuantidade(): string[] {
    return this.config.tipo === 'video' ? ['2', '3', '5'] : ['3', '5', '8', '10'];
  }

  get creditosNecessarios(): number {
    return quantidadeImagens(this.config);
  }

  /** Centraliza a regra: preço não se aplica ao modo atacado. */
  get mostrarPreco(): boolean {
    return this.config.modo !== 'atacado';
  }

  async onArquivoSelecionado(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const arquivo = input.files?.[0];
    // Limpa o campo para permitir escolher o mesmo arquivo de novo.
    input.value = '';
    if (!arquivo) {
      return;
    }
    const url = URL.createObjectURL(arquivo);
    try {
      this.foto = await redimensionarImagem(url, MAX_LADO_FOTO, 0.9);
    } catch {
      await this.mostrarToast('Não foi possível ler essa foto. Tente uma imagem JPEG ou PNG.');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  selecionarModelo(id: string): void {
    this.config = aplicarModelo(this.config, id);
  }

  selecionarFormato(tipo: TipoMidia): void {
    this.config.tipo = tipo;
    if (tipo === 'video') {
      this.config.proporcao = '9:16';
    }
    if (!this.opcoesDeQuantidade.includes(this.config.slides ?? '')) {
      this.config.slides = '3';
    }
  }

  async avancarPasso(): Promise<void> {
    if (this.passo === 3 && !this.config.nomeProduto?.trim()) {
      this.erroNome = true;
      await this.mostrarToast('Informe o nome do produto.');
      return;
    }
    this.erroNome = false;
    if (this.passo < this.totalPassos) {
      this.passo++;
    }
  }

  voltarPasso(): void {
    if (this.passo > 1) {
      this.passo--;
    }
  }

  /** Limpa o aviso de campo obrigatório assim que o usuário digita. */
  aoDigitarNome(): void {
    if (this.erroNome) {
      this.erroNome = false;
    }
  }

  async gerarAgora(): Promise<void> {
    if (!this.config.nomeProduto?.trim()) {
      this.passo = 3;
      this.erroNome = true;
      return;
    }
    this.avisoAnterior = null;
    this.etapa = 2;
    await this.gerar();
  }

  /** Só os campos que valem para o formato escolhido. */
  private montarConfig(): StudioConfig {
    const { slides, estiloCarrossel, preco, topicos, ...config } = this.config;
    return {
      ...config,
      nomeProduto: config.nomeProduto?.trim(),
      ...(preco?.trim() && this.mostrarPreco ? { preco: preco.trim() } : {}),
      ...(topicos?.trim() ? { topicos: topicos.trim() } : {}),
      ...(config.tipo !== 'banner' ? { slides } : {}),
      ...(config.tipo === 'carrossel' ? { estiloCarrossel } : {})
    };
  }

  private async gerar(): Promise<void> {
    this.fase = 'gerando-imagem';
    this.mensagemErro = null;
    const loading = await this.loadingCtrl.create({
      message: 'Gerando imagem com IA... Pode levar até 1 minuto.'
    });
    await loading.present();

    // A IA pode demorar bem mais que o normal; o usuário precisa saber que o app não travou.
    let emMultiplasImagens = false;
    const avisosDeDemora = [
      setTimeout(() => {
        if (!emMultiplasImagens) loading.message = 'Ainda gerando... modelos de imagem podem demorar um pouco mais em horários de pico.';
      }, 20000),
      setTimeout(() => {
        if (!emMultiplasImagens) loading.message = 'Quase lá, a IA está finalizando sua imagem...';
      }, 45000)
    ];

    try {
      const config = this.montarConfig();
      const geracaoId = await this.studio.criarGeracao(config.tipo, config);

      const resultado = await this.studio.gerarPreviewImagem(geracaoId, this.foto, (atual, total) => {
        if (total > 1) {
          emMultiplasImagens = true;
          loading.message = `Gerando imagem ${atual} de ${total}...`;
        }
      });
      if ('error' in resultado) {
        throw new Error(resultado.error);
      }

      const nome = config.nomeProduto ?? '';
      this.resultados = resultado.urls.map((url, i) => ({
        url,
        arquivo: dataUriParaArquivo(url, nomeArquivo(`${nome} ${i + 1}`, 'jpg'))
      }));
      this.imagensGeradas = resultado.urls;
      this.aviso = resultado.aviso;

      // As imagens já foram cobradas: uma falha ao salvar não pode escondê-las.
      try {
        await this.salvarNaGaleria(geracaoId, config, resultado.urls);
      } catch (e) {
        console.error('Erro ao salvar na galeria', e);
        this.aviso = 'Não foi possível salvar tudo na galeria. Baixe as imagens antes de sair.';
      }

      this.fase = 'concluido';
      this.etapa = 3;
    } catch (err: any) {
      this.mensagemErro = err?.message ?? 'Não foi possível gerar a mídia.';
      this.fase = 'erro';
      this.etapa = 3;
    } finally {
      avisosDeDemora.forEach(clearTimeout);
      await loading.dismiss();
    }
  }

  /** Cada imagem vira um post, na pasta do produto. */
  private async salvarNaGaleria(grupo: string, config: StudioConfig, urls: string[]): Promise<void> {
    const user = await this.banco.getCurrentUser();
    if (!user) {
      return;
    }
    const pasta = config.nomeProduto!;
    await this.banco.criarPasta(user.id, pasta);
    for (const [i, url] of urls.entries()) {
      await this.banco.criarPost({
        id_usuario: user.id,
        image_url: url,
        tipo: config.tipo,
        titulo: config.nomeProduto,
        pasta,
        grupo,
        ordem: i + 1
      });
    }
  }

  /** Volta ao formulário mantendo as escolhas, para ajustar e gerar de novo. */
  tentarNovamente(): void {
    this.avisoAnterior = this.mensagemErro;
    this.etapa = 1;
    this.passo = 1;
  }

  recomecar(): void {
    this.etapa = 1;
    this.passo = 1;
    this.config = configInicial();
    this.foto = null;
    this.erroNome = false;
    this.avisoAnterior = null;
    this.fase = 'gerando-imagem';
    this.resultados = [];
    this.imagensGeradas = [];
    this.aviso = null;
    this.mensagemErro = null;
  }

  irParaGaleria(): void {
    this.router.navigateByUrl('/tabs/minha');
  }

  private async mostrarToast(message: string): Promise<void> {
    const toast = await this.toastCtrl.create({ message, duration: 2500, color: 'medium', position: 'top' });
    await toast.present();
  }
}
