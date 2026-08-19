import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { LoadingController, ToastController } from '@ionic/angular';
import { SupabaseService } from '../services/supabase.service';
import { TipoPost } from '../models/models';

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

  formato: TipoPost = 'banner';
  estilo = 'moderno';

  gerando = false;
  urlResultado: string | null = null;

  readonly formatos: { valor: TipoPost; nome: string; icone: string }[] = [
    { valor: 'banner', nome: 'Banner', icone: 'image-outline' },
    { valor: 'carrossel', nome: 'Carrossel', icone: 'copy-outline' },
    { valor: 'video', nome: 'Vídeo', icone: 'videocam-outline' }
  ];

  readonly estilos = [
    { valor: 'moderno', nome: 'Moderno' },
    { valor: 'minimalista', nome: 'Minimalista' },
    { valor: 'vibrante', nome: 'Vibrante' }
  ];

  constructor(private supabase: SupabaseService, private router: Router, private toastCtrl: ToastController, private loadingCtrl: LoadingController) {}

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

  avancar(): void {
    if (this.etapa === 1 && !this.arquivoSelecionado) {
      this.mostrarToast('Selecione uma foto do produto para continuar.');
      return;
    }
    if (this.etapa < 4) {
      this.etapa += 1;
    }
    if (this.etapa === 4) {
      this.gerar();
    }
  }

  private async gerar(): Promise<void> {
    this.gerando = true;
    const loading = await this.loadingCtrl.create({ message: 'Gerando sua mídia com IA...' });
    await loading.present();

    try {
      const user = await this.supabase.getCurrentUser();
      if (!user || !this.arquivoSelecionado) {
        return;
      }

      const imageUrl = await this.supabase.uploadImagem(user.id, this.arquivoSelecionado);
      await this.supabase.criarPost({
        id_usuario: user.id,
        image_url: imageUrl,
        tipo: this.formato
      });
      await this.supabase.descontarCreditoImagem(user.id);

      this.urlResultado = imageUrl;
    } catch (err: any) {
      await this.mostrarToast(err?.message ?? 'Não foi possível gerar a mídia.');
      this.etapa = 3;
    } finally {
      this.gerando = false;
      await loading.dismiss();
    }
  }

  recomecar(): void {
    this.etapa = 1;
    this.arquivoSelecionado = null;
    this.previewUrl = null;
    this.urlResultado = null;
    this.removerFundo = true;
    this.formato = 'banner';
    this.estilo = 'moderno';
  }

  irParaGaleria(): void {
    this.router.navigateByUrl('/tabs/minha');
  }

  private async mostrarToast(message: string): Promise<void> {
    const toast = await this.toastCtrl.create({ message, duration: 2500, color: 'medium', position: 'top' });
    await toast.present();
  }
}
