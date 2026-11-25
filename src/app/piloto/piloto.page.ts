import { Component, OnInit } from '@angular/core';
import { AlertController, ToastController } from '@ionic/angular';
import { SupabaseService } from '../services/supabase.service';
import { TemaService } from '../services/tema.service';
import { Agendamento, RedeConectada, RedeSocial } from '../models/models';

interface RedeSocialConfig {
  rede: RedeSocial;
  nome: string;
  icone: string;
  provedorLogin: string;
}

@Component({
  selector: 'app-piloto',
  templateUrl: './piloto.page.html',
  styleUrls: ['./piloto.page.scss'],
  standalone: false
})
export class PilotoPage implements OnInit {
  segmento: 'contas' | 'calendario' = 'contas';
  redesConectadas: RedeConectada[] = [];
  agendamentos: Agendamento[] = [];
  carregando = true;

  readonly redes: RedeSocialConfig[] = [
    { rede: 'instagram', nome: 'Instagram', icone: 'logo-instagram', provedorLogin: 'Meta (Facebook / Instagram / WhatsApp)' },
    { rede: 'facebook', nome: 'Facebook', icone: 'logo-facebook', provedorLogin: 'Meta (Facebook / Instagram / WhatsApp)' },
    { rede: 'tiktok', nome: 'TikTok', icone: 'logo-tiktok', provedorLogin: 'TikTok' },
    { rede: 'youtube', nome: 'YouTube', icone: 'logo-youtube', provedorLogin: 'Google (YouTube)' },
    { rede: 'whatsapp', nome: 'WhatsApp', icone: 'logo-whatsapp', provedorLogin: 'Meta (Facebook / Instagram / WhatsApp)' }
  ];

  constructor(
    private supabase: SupabaseService,
    public tema: TemaService,
    private alertCtrl: AlertController,
    private toastCtrl: ToastController
  ) {}

  ngOnInit(): void {
    this.carregarDados();
  }

  ionViewWillEnter(): void {
    this.carregarDados();
  }

  async carregarDados(): Promise<void> {
    this.carregando = true;
    try {
      const user = await this.supabase.getCurrentUser();
      if (!user) {
        return;
      }
      const [redes, agendamentos] = await Promise.all([
        this.supabase.getRedesConectadas(user.id),
        this.supabase.getAgendamentos(user.id)
      ]);
      this.redesConectadas = redes;
      this.agendamentos = agendamentos;
    } catch (err) {
      console.error('Erro ao carregar piloto automático', err);
    } finally {
      this.carregando = false;
    }
  }

  redeEstaConectada(rede: RedeSocial): boolean {
    return this.redesConectadas.some(r => r.rede === rede && r.conectado);
  }

  async conectar(config: RedeSocialConfig): Promise<void> {
    await this.mostrarToast(`Login com ${config.provedorLogin} ainda não configurado.`);
  }

  private async mostrarToast(message: string, color: 'medium' | 'danger' = 'medium'): Promise<void> {
    const toast = await this.toastCtrl.create({ message, duration: 2500, color, position: 'top' });
    await toast.present();
  }

  async novoAgendamento(): Promise<void> {
    const alert = await this.alertCtrl.create({
      header: 'Novo agendamento',
      inputs: [
        {
          name: 'rede_social',
          type: 'text',
          placeholder: 'Rede social (ex: Instagram)'
        },
        {
          name: 'data_agendamento',
          type: 'datetime-local'
        }
      ],
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        {
          text: 'Agendar',
          handler: async data => {
            if (!data.rede_social || !data.data_agendamento) {
              return false;
            }
            const user = await this.supabase.getCurrentUser();
            if (!user) {
              return false;
            }
            try {
              await this.supabase.criarAgendamento({
                id_post: null,
                id_usuario: user.id,
                rede_social: data.rede_social,
                data_agendamento: new Date(data.data_agendamento).toISOString(),
                status: 'pendente'
              });
              await this.carregarDados();
              return true;
            } catch (err) {
              console.error('[Piloto] falha ao criar agendamento', err);
              await this.mostrarToast('Não foi possível criar o agendamento. Tente de novo.', 'danger');
              return false;
            }
          }
        }
      ]
    });
    await alert.present();
  }
}
