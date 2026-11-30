import { Component, OnInit } from '@angular/core';
import { AlertController, LoadingController, ToastController } from '@ionic/angular';
import { SupabaseService } from '../services/supabase.service';
import { TemaService } from '../services/tema.service';
import { Creditos, Plano, Profile } from '../models/models';

@Component({
  selector: 'app-creditos',
  templateUrl: './creditos.page.html',
  styleUrls: ['./creditos.page.scss'],
  standalone: false
})
export class CreditosPage implements OnInit {
  perfil: Profile | null = null;
  creditos: Creditos | null = null;
  carregando = true;

  constructor(
    private supabase: SupabaseService,
    public tema: TemaService,
    private alertCtrl: AlertController,
    private loadingCtrl: LoadingController,
    private toastCtrl: ToastController
  ) {}

  ngOnInit(): void {
    this.carregarDados();
  }

  ionViewWillEnter(): void {
    this.carregarDados();
  }

  get planos(): Plano[] {
    return this.supabase.planos;
  }

  get progressoImagens(): number {
    if (!this.creditos || this.creditos.imagens_total === 0) {
      return 0;
    }
    return (this.creditos.imagens_total - this.creditos.imagens_restantes) / this.creditos.imagens_total;
  }

  get progressoVideos(): number {
    if (!this.creditos || this.creditos.videos_total === 0) {
      return 0;
    }
    return (this.creditos.videos_total - this.creditos.videos_restantes) / this.creditos.videos_total;
  }

  get nomePlanoAtual(): string {
    const plano = this.planos.find(p => p.id === this.perfil?.plano_atual);
    return plano?.nome ?? this.perfil?.plano_atual ?? 'Free';
  }

  async carregarDados(): Promise<void> {
    this.carregando = true;
    try {
      const user = await this.supabase.getCurrentUser();
      if (!user) {
        return;
      }
      const [perfil, creditos] = await Promise.all([this.supabase.getProfile(user.id), this.supabase.getCreditos(user.id)]);
      this.perfil = perfil;
      this.creditos = creditos;
    } catch (err) {
      console.error('Erro ao carregar créditos', err);
    } finally {
      this.carregando = false;
    }
  }

  async assinar(plano: Plano): Promise<void> {
    const alert = await this.alertCtrl.create({
      header: `Assinar ${plano.nome}`,
      message:
        `Assinatura do plano ${plano.nome} por R$ ${plano.precoAtual.toFixed(2)}/mês. ` +
        'Seus créditos de imagem e vídeo serão substituídos agora pelos deste plano — créditos não usados do plano atual não acumulam.',
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: 'Confirmar', handler: () => this.confirmarAssinatura(plano) }
      ]
    });
    await alert.present();
  }

  private async confirmarAssinatura(plano: Plano): Promise<void> {
    const loading = await this.loadingCtrl.create({ message: 'Atualizando plano...' });
    await loading.present();
    try {
      const user = await this.supabase.getCurrentUser();
      if (!user) {
        return;
      }
      await this.supabase.assinarPlano(user.id, plano.id);
      await this.carregarDados();
      const toast = await this.toastCtrl.create({ message: `Plano ${plano.nome} ativado!`, duration: 2500, color: 'success', position: 'top' });
      await toast.present();
    } catch (err) {
      console.error('[Créditos] falha ao assinar plano', err);
      const toast = await this.toastCtrl.create({
        message: 'Não foi possível ativar o plano. Verifique sua conexão e tente de novo.',
        duration: 2500,
        color: 'danger',
        position: 'top'
      });
      await toast.present();
    } finally {
      await loading.dismiss();
    }
  }
}
