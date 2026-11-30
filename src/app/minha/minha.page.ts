import { Component, OnInit } from '@angular/core';
import { AlertController, InfiniteScrollCustomEvent, ToastController } from '@ionic/angular';
import { IonicSafeString } from '@ionic/core';
import { Router } from '@angular/router';
import { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { SupabaseService } from '../services/supabase.service';
import { TemaService } from '../services/tema.service';
import { Post, TipoPost } from '../models/models';
import { dataUriParaArquivo, nomeArquivo } from '../studio/imagem';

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
  pastaAtual: string | null = null;
  selecionado: Post | null = null;
  arquivoSelecionado: File | null = null;
  /** Preenchido quando o usuário pede o vídeo do item aberto. */
  imagensDoVideo: string[] | null = null;
  carregando = true;
  temMais = true;

  private cursor: QueryDocumentSnapshot<DocumentData> | null = null;
  /** Descarta respostas antigas quando o filtro muda no meio de um carregamento. */
  private carga = 0;

  constructor(
    private supabase: SupabaseService,
    public tema: TemaService,
    private alertCtrl: AlertController,
    private toastCtrl: ToastController,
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

  selecionarPasta(pasta: string | null): void {
    if (this.pastaAtual === pasta) {
      return;
    }
    this.pastaAtual = pasta;
    this.recarregarDoInicio();
  }

  private get tipoAtual(): TipoPost | undefined {
    return this.filtro === 'todos' ? undefined : this.filtro;
  }

  async recarregarDoInicio(): Promise<void> {
    const carga = ++this.carga;
    this.carregando = true;
    this.posts = [];
    this.cursor = null;
    this.temMais = false;
    try {
      const user = await this.supabase.getCurrentUser();
      if (!user) {
        return;
      }
      const pastas = await this.supabase.getPastas(user.id);
      let posts: Post[];
      let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
      if (this.pastaAtual) {
        // Dentro de uma pasta vem tudo de uma vez, e o formato é filtrado aqui.
        const daPasta = await this.supabase.getPostsDaPasta(user.id, this.pastaAtual);
        posts = daPasta.filter(p => !this.tipoAtual || p.tipo === this.tipoAtual);
      } else {
        ({ posts, cursor } = await this.supabase.getPostsPagina(user.id, this.tipoAtual, TAMANHO_PAGINA, null));
      }
      if (carga !== this.carga) {
        return;
      }
      this.pastas = pastas;
      this.posts = posts;
      this.cursor = cursor;
      this.temMais = cursor !== null && posts.length === TAMANHO_PAGINA;
    } catch (err) {
      console.error('Erro ao carregar galeria', err);
    } finally {
      if (carga === this.carga) {
        this.carregando = false;
      }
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

  abrir(post: Post): void {
    this.selecionado = post;
    this.arquivoSelecionado = dataUriParaArquivo(post.image_url, nomeArquivo(post.titulo, 'jpg'));
    this.imagensDoVideo = null;
  }

  fechar(): void {
    this.selecionado = null;
    this.arquivoSelecionado = null;
    this.imagensDoVideo = null;
  }

  async montarVideo(post: Post): Promise<void> {
    await this.executar('Não foi possível carregar as imagens do vídeo.', async userId => {
      const grupo = post.grupo ? await this.supabase.getPostsDoGrupo(userId, post.grupo) : [post];
      this.imagensDoVideo = grupo.map(p => p.image_url);
    });
  }

  async moverParaPasta(post: Post): Promise<void> {
    const opcoes = [{ label: 'Sem pasta', value: '' }, ...this.pastas.map(p => ({ label: p, value: p }))];
    const pastaAnterior = post.pasta ?? null;
    const alert = await this.alertCtrl.create({
      header: 'Mover para pasta',
      inputs: opcoes.map(o => ({ ...o, type: 'radio' as const, checked: o.value === (post.pasta ?? '') })),
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        {
          text: 'Mover',
          handler: (pastaEscolhida: string) => {
            const novaPasta = pastaEscolhida || null;
            if (novaPasta === pastaAnterior) {
              return;
            }
            // Atualiza a tela na hora; a chamada ao servidor só acontece se o usuário não desfizer.
            post.pasta = novaPasta;
            const saiuDaListaAtual = !!this.pastaAtual && this.pastaAtual !== novaPasta;
            if (saiuDaListaAtual) {
              this.posts = this.posts.filter(p => p.id !== post.id);
            }
            this.fechar();
            this.agendarComDesfazer(
              `Movido para ${novaPasta || 'Sem pasta'}.`,
              () => {
                post.pasta = pastaAnterior;
                if (saiuDaListaAtual && this.pastaAtual === pastaAnterior) {
                  this.posts = [post, ...this.posts];
                }
              },
              () => this.supabase.moverPost(post.id, novaPasta)
            );
          }
        }
      ]
    });
    await alert.present();
  }

  async excluir(post: Post): Promise<void> {
    const alert = await this.alertCtrl.create({
      header: 'Excluir item?',
      message: new IonicSafeString(
        `<img src="${post.image_url}" alt="" style="width:100%;border-radius:10px;margin-bottom:10px;display:block;" />` +
          'Essa imagem será apagada da galeria.'
      ),
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        {
          text: 'Excluir',
          role: 'destructive',
          handler: () => {
            const indice = this.posts.findIndex(p => p.id === post.id);
            // Some da lista na hora; a exclusão de verdade só acontece se o usuário não desfizer.
            this.posts = this.posts.filter(p => p.id !== post.id);
            this.fechar();
            this.agendarComDesfazer(
              `${post.titulo || 'Item'} excluído.`,
              () => {
                const posts = [...this.posts];
                posts.splice(Math.min(indice, posts.length), 0, post);
                this.posts = posts;
              },
              () => this.supabase.excluirPost(post.id)
            );
          }
        }
      ]
    });
    await alert.present();
  }

  /**
   * Mostra um toast com "Desfazer" antes de confirmar uma ação destrutiva.
   * A mudança já aparece na tela; `aoConfirmar` só roda se o toast expirar sem ser desfeito.
   */
  private async agendarComDesfazer(mensagem: string, aoDesfazer: () => void, aoConfirmar: () => Promise<void>): Promise<void> {
    let desfeito = false;
    const toast = await this.toastCtrl.create({
      message: mensagem,
      duration: 4000,
      position: 'top',
      buttons: [{ text: 'Desfazer', handler: () => (desfeito = true) }]
    });
    await toast.present();
    await toast.onDidDismiss();
    if (desfeito) {
      aoDesfazer();
      return;
    }
    try {
      await aoConfirmar();
    } catch (err) {
      console.error('Erro ao confirmar ação da galeria', err);
      aoDesfazer();
      const erroToast = await this.toastCtrl.create({
        message: 'Não foi possível concluir a ação. Tente novamente.',
        duration: 2500,
        color: 'danger',
        position: 'top'
      });
      await erroToast.present();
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
            const nome = String(data.nome ?? '').trim();
            if (!nome) {
              return false;
            }
            this.executar('Não foi possível criar a pasta.', async userId => {
              await this.supabase.criarPasta(userId, nome);
              this.pastas = await this.supabase.getPastas(userId);
            });
            return true;
          }
        }
      ]
    });
    await alert.present();
  }

  /** Roda uma ação do usuário logado e avisa na tela se ela falhar. */
  private async executar(mensagemErro: string, acao: (userId: string) => Promise<void>): Promise<void> {
    try {
      const user = await this.supabase.getCurrentUser();
      if (user) {
        await acao(user.id);
      }
    } catch (err) {
      console.error(mensagemErro, err);
      const toast = await this.toastCtrl.create({ message: mensagemErro, duration: 2500, color: 'danger', position: 'top' });
      await toast.present();
    }
  }

  irParaCriar(): void {
    this.router.navigateByUrl('/tabs/criar');
  }
}
