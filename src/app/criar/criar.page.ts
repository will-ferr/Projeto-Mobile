import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { LoadingController, ToastController } from '@ionic/angular';
import { SupabaseService } from '../services/supabase.service';
import { StudioService } from '../services/studio.service';
import { StudioConfig, TipoMidia } from '../models/models';

type FaseResultado = 'gerando-imagem' | 'imagem-pronta' | 'renderizando-video' | 'concluido' | 'erro';

@Component({
  selector: 'app-criar',
  templateUrl: './criar.page.html',
  styleUrls: ['./criar.page.scss'],
  standalone: false
})
export class CriarPage {
  etapa = 1;

  arquivoSelecionado: File | null = null;
  previewUrl: string | null = null;
  removerFundo = true;

  tipo: TipoMidia = 'banner';
  nomeProduto = '';
  slides = '3';
  provedorImagem: 'fal' | 'leonardo' = 'fal';

  geracaoId: string | null = null;
  fase: FaseResultado = 'gerando-imagem';
  imagemGeradaUrl: string | null = null;
  videoGeradoUrl: string | null = null;
  mensagemErro: string | null = null;

  readonly formatos: { valor: TipoMidia; nome: string; icone: string }[] = [
    { valor: 'banner', nome: 'Banner', icone: 'image-outline' },
    { valor: 'carrossel', nome: 'Carrossel', icone: 'copy-outline' },
    { valor: 'video_ugc', nome: 'Vídeo UGC', icone: 'videocam-outline' },
    { valor: 'video_3d', nome: 'Vídeo 3D', icone: 'cube-outline' }
  ];

  get ehVideo(): boolean {
    return this.tipo === 'video_ugc' || this.tipo === 'video_3d';
  }

  constructor(
    private supabase: SupabaseService,
    private studio: StudioService,
    private router: Router,
    private toastCtrl: ToastController,
    private loadingCtrl: LoadingController
  ) {}

  onArquivoSelecionado(event: Event): void {
    const input = event.target as HTMLInputElement;
    const arquivo = input.files?.[0];
    if (!arquivo) {
      return;
    }
    this.arquivoSelecionado = arquivo;
    this.previewUrl = URL.createObjectURL(arquivo);
  }

  voltar(): void {
    if (this.etapa > 1) {
      this.etapa -= 1;
    }
  }

  async avancar(): Promise<void> {
    if (this.etapa === 1) {
      if (!this.arquivoSelecionado) {
        await this.mostrarToast('Selecione uma foto do produto para continuar.');
        return;
      }
      this.etapa = 2;
      return;
    }

    if (this.etapa === 2) {
      if (!this.nomeProduto.trim()) {
        await this.mostrarToast('Informe o nome do produto.');
        return;
      }
      this.etapa = 3;
      await this.gerarImagem();
    }
  }

  private montarConfig(): StudioConfig {
    return {
      tipo: this.tipo,
      nomeProduto: this.nomeProduto.trim(),
      slides: this.tipo === 'carrossel' ? this.slides : undefined,
      provedorImagem: this.provedorImagem
    };
  }

  private async gerarImagem(): Promise<void> {
    this.fase = 'gerando-imagem';
    this.mensagemErro = null;
    const loading = await this.loadingCtrl.create({ message: 'Removendo fundo e gerando imagem com IA...' });
    await loading.present();

    try {
      const user = await this.supabase.getCurrentUser();
      if (!user || !this.arquivoSelecionado) {
        return;
      }

      const path = await this.studio.enviarFotoOriginal(user.id, this.arquivoSelecionado);
      this.geracaoId = await this.studio.criarGeracao(this.tipo, [path], this.montarConfig());

      const resultado = await this.studio.gerarPreviewImagem(this.geracaoId);
      if ('error' in resultado) {
        throw new Error(resultado.error);
      }

      this.imagemGeradaUrl = resultado.url;
      this.fase = this.ehVideo ? 'imagem-pronta' : 'concluido';
      this.etapa = 4;
    } catch (err: any) {
      this.mensagemErro = err?.message ?? 'Não foi possível gerar a mídia.';
      this.fase = 'erro';
      this.etapa = 4;
    } finally {
      await loading.dismiss();
    }
  }

  async gerarVideo(): Promise<void> {
    if (!this.geracaoId) {
      return;
    }
    this.fase = 'renderizando-video';
    this.mensagemErro = null;
    const loading = await this.loadingCtrl.create({ message: 'Renderizando vídeo com IA... isso pode levar alguns minutos.' });
    await loading.present();

    try {
      const inicio = await this.studio.iniciarVideoFinal(this.geracaoId);
      if ('error' in inicio) {
        throw new Error(inicio.error);
      }

      const resultado = await this.studio.aguardarVideoFinal(this.geracaoId, inicio.requestId);
      if ('error' in resultado) {
        throw new Error(resultado.error);
      }
      if (resultado.status !== 'concluido') {
        throw new Error('Tempo limite ao renderizar o vídeo.');
      }

      this.videoGeradoUrl = resultado.url;
      this.fase = 'concluido';
    } catch (err: any) {
      this.mensagemErro = err?.message ?? 'Não foi possível renderizar o vídeo.';
      this.fase = 'erro';
    } finally {
      await loading.dismiss();
    }
  }

  recomecar(): void {
    this.etapa = 1;
    this.arquivoSelecionado = null;
    this.previewUrl = null;
    this.removerFundo = true;
    this.tipo = 'banner';
    this.nomeProduto = '';
    this.slides = '3';
    this.provedorImagem = 'fal';
    this.geracaoId = null;
    this.fase = 'gerando-imagem';
    this.imagemGeradaUrl = null;
    this.videoGeradoUrl = null;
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
