import { Component, OnInit } from '@angular/core';
import { AlertController, InfiniteScrollCustomEvent } from '@ionic/angular';
import { Router } from '@angular/router';
import { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { SupabaseService } from '../services/supabase.service';
import { TemaService } from '../services/tema.service';
import { Post, TipoPost } from '../models/models';

type Filtro = 'todos' | TipoPost;

const TAMANHO_PAGINA = 24;

@Component({
  selector: 'app-minha',
  templateUrl: './minha.page.html',
  styleUrls: ['./minha.page.scss'],
  standalone: false
})
export class MinhaPage implements OnInit {
  filtro: Filtro = 'todos';
  visualizacao: 'grade' | 'lista' = 'grade';
  posts: Post[] = [];
  pastas: string[] = [];
  carregando = true;
  temMais = true;

  private cursor: QueryDocumentSnapshot<DocumentData> | null = null;

  constructor(
    private supabase: SupabaseService,
    public tema: TemaService,
    private alertCtrl: AlertController,
    private router: Router
  ) {}

  ngOnInit(): void {
    this.recarregarDoInicio();
  }

  ionViewWillEnter(): void {
    this.recarregarDoInicio();
  }

  selecionarFiltro(filtro: Filtro): void {
    if (this.filtro === filtro) {
      return;
    }
    this.filtro = filtro;
    this.recarregarDoInicio();
  }

  private get tipoAtual(): TipoPost | undefined {
    return this.filtro === 'todos' ? undefined : this.filtro;
  }

  async recarregarDoInicio(): Promise<void> {
    this.carregando = true;
    this.posts = [];
    this.cursor = null;
    this.temMais = true;
    try {
      const user = await this.supabase.getCurrentUser();
      if (!user) {
        return;
      }
      const pagina = await this.supabase.getPostsPagina(user.id, this.tipoAtual, TAMANHO_PAGINA, null);
      this.posts = pagina.posts;
      this.cursor = pagina.cursor;
      this.temMais = pagina.posts.length === TAMANHO_PAGINA;
    } catch (err) {
      console.error('Erro ao carregar galeria', err);
    } finally {
      this.carregando = false;
    }
  }

  async carregarMais(event: InfiniteScrollCustomEvent): Promise<void> {
    if (!this.temMais) {
      await event.target.complete();
      return;
    }
    try {
      const user = await this.supabase.getCurrentUser();
      if (!user) {
        return;
      }
      const pagina = await this.supabase.getPostsPagina(user.id, this.tipoAtual, TAMANHO_PAGINA, this.cursor);
      this.posts = [...this.posts, ...pagina.posts];
      this.cursor = pagina.cursor;
      this.temMais = pagina.posts.length === TAMANHO_PAGINA;
    } catch (err) {
      console.error('Erro ao carregar mais posts', err);
    } finally {
      await event.target.complete();
    }
  }

  async criarPasta(): Promise<void> {
    const alert = await this.alertCtrl.create({
      header: 'Criar pasta',
      inputs: [{ name: 'nome', type: 'text', placeholder: 'Nome da pasta' }],
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        {
          text: 'Criar',
          handler: data => {
            if (!data.nome) {
              return false;
            }
            this.pastas.push(data.nome);
            return true;
          }
        }
      ]
    });
    await alert.present();
  }

  irParaCriar(): void {
    this.router.navigateByUrl('/tabs/criar');
  }
}
