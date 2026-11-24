import { Component, OnInit } from '@angular/core';
import { AlertController } from '@ionic/angular';
import { Router } from '@angular/router';
import { SupabaseService } from '../services/supabase.service';
import { TemaService } from '../services/tema.service';
import { Post, TipoPost } from '../models/models';

type Filtro = 'todos' | TipoPost;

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

  constructor(
    private supabase: SupabaseService,
    public tema: TemaService,
    private alertCtrl: AlertController,
    private router: Router
  ) {}

  ngOnInit(): void {
    this.carregarPosts();
  }

  ionViewWillEnter(): void {
    this.carregarPosts();
  }

  get postsFiltrados(): Post[] {
    if (this.filtro === 'todos') {
      return this.posts;
    }
    return this.posts.filter(p => p.tipo === this.filtro);
  }

  async carregarPosts(): Promise<void> {
    this.carregando = true;
    try {
      const user = await this.supabase.getCurrentUser();
      if (!user) {
        return;
      }
      this.posts = await this.supabase.getPosts(user.id);
    } catch (err) {
      console.error('Erro ao carregar galeria', err);
    } finally {
      this.carregando = false;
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
