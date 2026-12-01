import { Injectable, inject } from '@angular/core';
import {
  addDoc,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  DocumentData,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  QueryDocumentSnapshot,
  setDoc,
  startAfter,
  updateDoc,
  where
} from 'firebase/firestore';
import {
  Agendamento,
  Creditos,
  Plano,
  Post,
  Profile,
  RedeConectada,
  RedeSocial,
  TipoPost
} from '../models/models';
import { AppUser, FirebaseService } from './firebase.service';

/**
 * Fachada de acesso a dados (perfis, créditos, posts, agendamentos, redes
 * sociais) que lê/escreve do Firestore via FirebaseService.
 *
 * Nome antigo: SupabaseService — era o client do Supabase, o backend
 * original do projeto. O Supabase de produção saiu do ar em 14/11/2026
 * (o projeto parou de resolver no DNS) e o app foi migrado pra usar o
 * Firebase como backend real; a API pública (métodos e assinaturas) foi
 * mantida idêntica de propósito, pra nenhuma página precisar mudar.
 */
@Injectable({
  providedIn: 'root'
})
export class BancoService {
  private firebase = inject(FirebaseService);

  readonly planos: Plano[] = [
    {
      id: 'basic',
      nome: 'Basic',
      precoOriginal: 49,
      precoAtual: 29.99,
      recursos: ['200 imagens/mês', 'Copy com IA', 'Agendamento automático', 'Remoção de fundo']
    },
    {
      id: 'pro',
      nome: 'Pro',
      precoOriginal: 199,
      precoAtual: 99.99,
      recursos: ['30 vídeos/mês', '1.000 imagens/mês', 'Publicação multi-redes', 'Copy com IA']
    },
    {
      id: 'pro_max',
      nome: 'Pro Max',
      precoOriginal: 649,
      precoAtual: 299,
      recursos: ['120 vídeos/mês', '4.000 imagens/mês', 'Multi-contas', 'Fila prioritária', 'Suporte prioritário']
    }
  ];

  private readonly limitesPlano: Record<string, { imagens: number; videos: number }> = {
    basic: { imagens: 200, videos: 0 },
    pro: { imagens: 1000, videos: 30 },
    pro_max: { imagens: 4000, videos: 120 }
  };

  // ---------- Autenticação ----------

  async signUp(email: string, password: string): Promise<{ error: Error | null }> {
    try {
      await this.firebase.signUp(email, password);
      return { error: null };
    } catch (e) {
      return { error: e as Error };
    }
  }

  async signIn(email: string, password: string): Promise<{ error: Error | null }> {
    try {
      await this.firebase.signIn(email, password);
      return { error: null };
    } catch (e) {
      return { error: e as Error };
    }
  }

  signOut(): Promise<void> {
    return this.firebase.signOut();
  }

  async getSession(): Promise<AppUser | null> {
    return this.firebase.getCurrentUser();
  }

  async getCurrentUser(): Promise<AppUser | null> {
    return this.firebase.getCurrentUser();
  }

  async assinarPlano(userId: string, planoId: string): Promise<void> {
    const limites = this.limitesPlano[planoId];
    if (!limites) {
      throw new Error('Plano inválido');
    }
    const db = this.firebase.getFirestore();
    await updateDoc(doc(db, 'profiles', userId), { plano_atual: planoId }).catch(async () => {
      await this.setDocSeguro('profiles', userId, { plano_atual: planoId });
    });
    await this.setDocSeguro('creditos', userId, {
      id_usuario: userId,
      imagens_restantes: limites.imagens,
      imagens_total: limites.imagens,
      videos_restantes: limites.videos,
      videos_total: limites.videos
    });
  }

  // ---------- Perfil ----------

  async getProfile(userId: string): Promise<Profile | null> {
    const snap = await getDoc(doc(this.firebase.getFirestore(), 'profiles', userId));
    if (!snap.exists()) {
      return null;
    }
    return { id: snap.id, ...(snap.data() as Omit<Profile, 'id'>) };
  }

  async upsertProfile(profile: Profile): Promise<Profile> {
    const { id, ...resto } = profile;
    await this.setDocSeguro('profiles', id, resto);
    return profile;
  }

  // ---------- Créditos ----------

  async getCreditos(userId: string): Promise<Creditos | null> {
    const snap = await getDoc(doc(this.firebase.getFirestore(), 'creditos', userId));
    if (!snap.exists()) {
      return null;
    }
    return snap.data() as Creditos;
  }

  // ---------- Posts / Galeria ----------

  /** Primeira página (sem cursor) — usado onde só se quer uma amostra recente (ex.: dashboard). */
  async getPosts(userId: string, tipo?: TipoPost, limite = 20): Promise<Post[]> {
    const { posts } = await this.getPostsPagina(userId, tipo, limite, null);
    return posts;
  }

  /**
   * Busca uma página de posts ordenada por data (mais recentes primeiro),
   * pronta pra "carregar mais" (ion-infinite-scroll). Passe o `cursor`
   * devolvido na chamada anterior pra pegar a próxima página; `null` no
   * cursor devolvido significa que não há mais posts.
   */
  async getPostsPagina(
    userId: string,
    tipo: TipoPost | undefined,
    limite: number,
    cursor: QueryDocumentSnapshot<DocumentData> | null
  ): Promise<{ posts: Post[]; cursor: QueryDocumentSnapshot<DocumentData> | null }> {
    const restricoes = [where('id_usuario', '==', userId)];
    if (tipo) {
      restricoes.push(where('tipo', '==', tipo));
    }
    const colRef = collection(this.firebase.getFirestore(), 'posts');
    const q = cursor
      ? query(colRef, ...restricoes, orderBy('data_criacao', 'desc'), startAfter(cursor), limit(limite))
      : query(colRef, ...restricoes, orderBy('data_criacao', 'desc'), limit(limite));
    const snap = await getDocs(q);
    const posts = snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<Post, 'id'>) }));
    return { posts, cursor: snap.docs[snap.docs.length - 1] ?? null };
  }

  async getPostsCriadosNoMes(userId: string): Promise<number> {
    const inicioDoMes = new Date();
    inicioDoMes.setDate(1);
    inicioDoMes.setHours(0, 0, 0, 0);
    const q = query(
      collection(this.firebase.getFirestore(), 'posts'),
      where('id_usuario', '==', userId),
      where('data_criacao', '>=', inicioDoMes.toISOString())
    );
    const snap = await getCountFromServer(q);
    return snap.data().count;
  }

  async criarPost(post: Omit<Post, 'id' | 'data_criacao'>): Promise<Post> {
    const dados = { ...post, data_criacao: new Date().toISOString() };
    const ref = await addDoc(collection(this.firebase.getFirestore(), 'posts'), dados);
    return { id: ref.id, ...dados };
  }

  async getPostsDaPasta(userId: string, pasta: string): Promise<Post[]> {
    const posts = await this.buscarPosts(userId, 'pasta', pasta);
    return posts.sort((a, b) => b.data_criacao.localeCompare(a.data_criacao));
  }

  /** Slides de um carrossel ou cenas de um vídeo, na ordem em que foram gerados. */
  async getPostsDoGrupo(userId: string, grupo: string): Promise<Post[]> {
    const posts = await this.buscarPosts(userId, 'grupo', grupo);
    return posts.sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));
  }

  async moverPost(postId: string, pasta: string | null): Promise<void> {
    await updateDoc(doc(this.firebase.getFirestore(), 'posts', postId), { pasta });
  }

  async excluirPost(postId: string): Promise<void> {
    await deleteDoc(doc(this.firebase.getFirestore(), 'posts', postId));
  }

  /** Só filtros de igualdade, então não precisa de índice composto. */
  private async buscarPosts(userId: string, campo: 'pasta' | 'grupo', valor: string): Promise<Post[]> {
    const q = query(
      collection(this.firebase.getFirestore(), 'posts'),
      where('id_usuario', '==', userId),
      where(campo, '==', valor)
    );
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<Post, 'id'>) }));
  }

  // ---------- Pastas (lista guardada no próprio perfil) ----------

  async getPastas(userId: string): Promise<string[]> {
    const perfil = await this.getProfile(userId);
    return [...(perfil?.pastas ?? [])].sort((a, b) => a.localeCompare(b));
  }

  async criarPasta(userId: string, nome: string): Promise<void> {
    await this.setDocSeguro('profiles', userId, { pastas: arrayUnion(nome) });
  }

  // ---------- Agendamentos ----------

  async getAgendamentos(userId: string): Promise<Agendamento[]> {
    const agendamentos = await this.buscarPorUsuario<Agendamento>('agendamentos', userId);
    return agendamentos.sort((a, b) => (a.data_agendamento > b.data_agendamento ? 1 : -1));
  }

  async getProximosAgendamentos(userId: string, limite = 5): Promise<Agendamento[]> {
    const agora = new Date().toISOString();
    const agendamentos = await this.getAgendamentos(userId);
    return agendamentos.filter(a => a.status === 'pendente' && a.data_agendamento >= agora).slice(0, limite);
  }

  async criarAgendamento(agendamento: Omit<Agendamento, 'id'>): Promise<Agendamento> {
    const ref = await addDoc(collection(this.firebase.getFirestore(), 'agendamentos'), agendamento);
    return { id: ref.id, ...agendamento };
  }

  // ---------- Redes sociais conectadas ----------

  async getRedesConectadas(userId: string): Promise<RedeConectada[]> {
    return this.buscarPorUsuario<RedeConectada>('redes_conectadas', userId);
  }

  async conectarRede(userId: string, rede: RedeSocial): Promise<RedeConectada> {
    const id = `${userId}_${rede}`;
    const resto = { id_usuario: userId, rede, conectado: true };
    await this.setDocSeguro('redes_conectadas', id, resto);
    return { id, ...resto };
  }

  // ---------- Helpers Firestore ----------

  /** Busca todos os documentos de uma coleção filtrados por id_usuario, já com o id anexado. */
  private async buscarPorUsuario<T extends { id: string }>(colecao: string, userId: string): Promise<T[]> {
    const q = query(collection(this.firebase.getFirestore(), colecao), where('id_usuario', '==', userId));
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as unknown as T));
  }

  /** setDoc com merge. `dados` nunca deve ter um campo `id` — ele já é a chave do documento. */
  private async setDocSeguro(colecao: string, id: string, dados: object): Promise<void> {
    await setDoc(doc(this.firebase.getFirestore(), colecao, id), dados, { merge: true });
  }
}
