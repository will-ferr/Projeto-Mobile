import { Component, OnInit, inject } from '@angular/core';
import { Router } from '@angular/router';
import { BancoService } from '../services/banco.service';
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
  private banco = inject(BancoService);
  tema = inject(TemaService);
  private router = inject(Router);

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

  ngOnInit(): void {
    this.carregarDados();
  }

  ionViewWillEnter(): void {
    this.carregarDados();
  }

  async carregarDados(): Promise<void> {
    this.carregando = true;
    try {
      const user = await this.banco.getCurrentUser();
      if (!user) {
        return;
      }

      const [perfil, creditos, postsNoMes, proximos, recentes, redes] = await Promise.all([
        this.banco.getProfile(user.id),
        this.banco.getCreditos(user.id),
        this.banco.getPostsCriadosNoMes(user.id),
        this.banco.getProximosAgendamentos(user.id),
        this.banco.getPosts(user.id, undefined, 4),
        this.banco.getRedesConectadas(user.id)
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

  irParaCriar(): void {
    this.router.navigateByUrl('/tabs/criar');
  }

  irParaAgendamentos(): void {
    this.router.navigateByUrl('/tabs/piloto');
  }
}
