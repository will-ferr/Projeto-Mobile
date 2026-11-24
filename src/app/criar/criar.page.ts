import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { LoadingController, ToastController } from '@ionic/angular';
import { StudioService } from '../services/studio.service';
import { SupabaseService } from '../services/supabase.service';
import { TemaService } from '../services/tema.service';
import { StudioConfig, TipoMidia, TipoPost } from '../models/models';

type FaseResultado = 'gerando-imagem' | 'concluido' | 'erro';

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

  tipo: TipoMidia = 'banner';
  nomeProduto = '';
  slides = '3';

  geracaoId: string | null = null;
  fase: FaseResultado = 'gerando-imagem';
  imagemGeradaUrl: string | null = null;
  mensagemErro: string | null = null;

  readonly formatos: { valor: TipoMidia; nome: string; icone: string }[] = [
    { valor: 'banner', nome: 'Banner', icone: 'image-outline' },
    { valor: 'carrossel', nome: 'Carrossel', icone: 'copy-outline' }
  ];

  constructor(
    private studio: StudioService,
    private supabase: SupabaseService,
    public tema: TemaService,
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

  async avancar(): Promise<void> {
    if (!this.nomeProduto.trim()) {
      await this.mostrarToast('Informe o nome do produto.');
      return;
    }
    this.etapa = 2;
    await this.gerarImagem();
  }

  private montarConfig(): StudioConfig {
    const config: StudioConfig = { tipo: this.tipo, nomeProduto: this.nomeProduto.trim() };
    if (this.tipo === 'carrossel') {
      config.slides = this.slides;
    }
    return config;
  }

  private async gerarImagem(): Promise<void> {
    this.fase = 'gerando-imagem';
    this.mensagemErro = null;
    const loading = await this.loadingCtrl.create({ message: 'Gerando imagem com IA...' });
    await loading.present();

    try {
      this.geracaoId = await this.studio.criarGeracao(this.tipo, this.montarConfig());

      const resultado = await this.studio.gerarPreviewImagem(this.geracaoId);
      if ('error' in resultado) {
        throw new Error(resultado.error);
      }

      this.imagemGeradaUrl = resultado.url;

      const user = await this.supabase.getCurrentUser();
      if (user) {
        await this.supabase.criarPost({
          id_usuario: user.id,
          image_url: resultado.url,
          tipo: this.tipo as TipoPost,
          titulo: this.nomeProduto.trim()
        });
      }

      this.fase = 'concluido';
      this.etapa = 3;
    } catch (err: any) {
      this.mensagemErro = err?.message ?? 'Não foi possível gerar a mídia.';
      this.fase = 'erro';
      this.etapa = 3;
    } finally {
      await loading.dismiss();
    }
  }

  recomecar(): void {
    this.etapa = 1;
    this.arquivoSelecionado = null;
    this.previewUrl = null;
    this.tipo = 'banner';
    this.nomeProduto = '';
    this.slides = '3';
    this.geracaoId = null;
    this.fase = 'gerando-imagem';
    this.imagemGeradaUrl = null;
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
