import { Component, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { SupabaseService } from '../services/supabase.service';
import { TemaService } from '../services/tema.service';
import { Agendamento, Post, RedeConectada, RedeSocial } from '../models/models';

interface RedeSocialItem {
  rede: RedeSocial;
  nome: string;
  icone: string;
}

@Component({
  selector: 'app-inicio',
  templateUrl: './inicio.page.html',
  styleUrls: ['./inicio.page.scss'],
  standalone: false
})
export class InicioPage implements OnInit {
  nomeUsuario = '';
  postsCriadosNoMes = 0;
  agendamentosProgramados = 0;
  creditosImagem = 0;
  proximosAgendamentos: Agendamento[] = [];
  criacoesRecentes: Post[] = [];
  redesConectadas: RedeConectada[] = [];
  carregando = true;

  readonly redesSociais: RedeSocialItem[] = [
    { rede: 'instagram', nome: 'Instagram', icone: 'logo-instagram' },
    { rede: 'tiktok', nome: 'TikTok', icone: 'logo-tiktok' },
    { rede: 'facebook', nome: 'Facebook', icone: 'logo-facebook' },
    { rede: 'youtube', nome: 'YouTube', icone: 'logo-youtube' },
    { rede: 'whatsapp', nome: 'WhatsApp', icone: 'logo-whatsapp' }
  ];

  constructor(private supabase: SupabaseService, public tema: TemaService, private router: Router) {}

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

      const [perfil, creditos, postsNoMes, proximos, recentes, redes] = await Promise.all([
        this.supabase.getProfile(user.id),
        this.supabase.getCreditos(user.id),
        this.supabase.getPostsCriadosNoMes(user.id),
        this.supabase.getProximosAgendamentos(user.id),
        this.supabase.getPosts(user.id, undefined, 4),
        this.supabase.getRedesConectadas(user.id)
      ]);
      this.nomeUsuario = perfil?.nome_completo ?? user.email ?? '';

      this.creditosImagem = creditos?.imagens_restantes ?? 0;
      this.postsCriadosNoMes = postsNoMes;
      this.proximosAgendamentos = proximos;
      this.agendamentosProgramados = proximos.length;
      this.criacoesRecentes = recentes.slice(0, 4);
      this.redesConectadas = redes;
    } catch (err) {
      console.error('Erro ao carregar dashboard', err);
    } finally {
      this.carregando = false;
    }
  }

  get inicial(): string {
    return (this.nomeUsuario || 'U').charAt(0).toUpperCase();
  }

  redeEstaConectada(rede: RedeSocial): boolean {
    return this.redesConectadas.some(r => r.rede === rede && r.conectado);
  }

  async conectarRede(rede: RedeSocial): Promise<void> {
    const user = await this.supabase.getCurrentUser();
    if (!user) {
      return;
    }
    await this.supabase.conectarRede(user.id, rede);
    await this.carregarDados();
  }

  irParaCriar(): void {
    this.router.navigateByUrl('/tabs/criar');
  }

  irParaAgendamentos(): void {
    this.router.navigateByUrl('/tabs/piloto');
  }
}
