import { Injectable } from '@angular/core';
import { AuthChangeEvent, AuthSession, createClient, Session, SupabaseClient, User } from '@supabase/supabase-js';
import { environment } from 'src/environments/environment';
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
import { FirebaseService } from './firebase.service';

@Injectable({
  providedIn: 'root'
})
export class SupabaseService {
  private readonly client: SupabaseClient;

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

  constructor(private firebase: FirebaseService) {
    this.client = createClient(environment.supabaseUrl, environment.supabaseKey);
  }

  /**
   * Espelha uma escrita do Supabase no Firestore (mesmo id do registro),
   * para manter os dois bancos em paridade. Best-effort: nunca propaga erro
   * nem atrasa o retorno ao chamador — o Supabase continua sendo a fonte
   * real de dados do app.
   */
  private espelharFirebase(colecao: string, id: string, dados: Record<string, unknown>): void {
    this.firebase
      .salvarDocumento(colecao, id, dados)
      .then(() => console.info(`[Firebase] espelhado em ${colecao}/${id}`))
      .catch((err) => console.warn(`[Firebase] falha ao espelhar ${colecao}/${id}.`, err));
  }

  get auth() {
    return this.client.auth;
  }

  /** Client bruto do supabase-js, compartilhado por outros services (ex.: StudioService) para evitar múltiplas instâncias de GoTrueClient. */
  getClient(): SupabaseClient {
    return this.client;
  }

  // ---------- Autenticação ----------

  signUp(email: string, password: string) {
    return this.client.auth.signUp({ email, password });
  }

  signIn(email: string, password: string) {
    return this.client.auth.signInWithPassword({ email, password });
  }

  signOut() {
    return this.client.auth.signOut();
  }

  async getSession(): Promise<AuthSession | null> {
    const { data } = await this.client.auth.getSession();
    return data.session;
  }

  async getCurrentUser(): Promise<User | null> {
    const { data } = await this.client.auth.getUser();
    return data.user;
  }

  onAuthStateChange(callback: (event: AuthChangeEvent, session: Session | null) => void) {
    return this.client.auth.onAuthStateChange(callback);
  }

  private readonly limitesPlano: Record<string, { imagens: number; videos: number }> = {
    basic: { imagens: 200, videos: 0 },
    pro: { imagens: 1000, videos: 30 },
    pro_max: { imagens: 4000, videos: 120 }
  };

  async assinarPlano(userId: string, planoId: string): Promise<void> {
    const limites = this.limitesPlano[planoId];
    if (!limites) {
      throw new Error('Plano inválido');
    }
    const { error: erroPerfil } = await this.client.from('profiles').update({ plano_atual: planoId }).eq('id', userId);
    if (erroPerfil) {
      throw erroPerfil;
    }
    const { error: erroCreditos } = await this.client
      .from('creditos')
      .upsert(
        {
          id_usuario: userId,
          imagens_restantes: limites.imagens,
          imagens_total: limites.imagens,
          videos_restantes: limites.videos,
          videos_total: limites.videos
        },
        { onConflict: 'id_usuario' }
      );
    if (erroCreditos) {
      throw erroCreditos;
    }

    this.espelharFirebase('profiles', userId, { plano_atual: planoId });
    this.espelharFirebase('creditos', userId, {
      id_usuario: userId,
      imagens_restantes: limites.imagens,
      imagens_total: limites.imagens,
      videos_restantes: limites.videos,
      videos_total: limites.videos
    });
  }

  // ---------- Perfil ----------

  async getProfile(userId: string): Promise<Profile | null> {
    const { data, error } = await this.client.from('profiles').select('*').eq('id', userId).maybeSingle();
    if (error) {
      throw error;
    }
    return data as Profile | null;
  }

  async upsertProfile(profile: Profile): Promise<Profile> {
    const { data, error } = await this.client.from('profiles').upsert(profile).select().single();
    if (error) {
      throw error;
    }
    this.espelharFirebase('profiles', data.id, data as unknown as Record<string, unknown>);
    return data as Profile;
  }

  // ---------- Créditos ----------

  async getCreditos(userId: string): Promise<Creditos | null> {
    const { data, error } = await this.client.from('creditos').select('*').eq('id_usuario', userId).maybeSingle();
    if (error) {
      throw error;
    }
    return data as Creditos | null;
  }

  // ---------- Posts / Galeria ----------

  async getPosts(userId: string, tipo?: TipoPost): Promise<Post[]> {
    let query = this.client.from('posts').select('*').eq('id_usuario', userId).order('data_criacao', { ascending: false });
    if (tipo) {
      query = query.eq('tipo', tipo);
    }
    const { data, error } = await query;
    if (error) {
      throw error;
    }
    return (data ?? []) as Post[];
  }

  async getPostsCriadosNoMes(userId: string): Promise<number> {
    const inicioDoMes = new Date();
    inicioDoMes.setDate(1);
    inicioDoMes.setHours(0, 0, 0, 0);
    const { count, error } = await this.client
      .from('posts')
      .select('*', { count: 'exact', head: true })
      .eq('id_usuario', userId)
      .gte('data_criacao', inicioDoMes.toISOString());
    if (error) {
      throw error;
    }
    return count ?? 0;
  }

  async uploadImagem(userId: string, file: File): Promise<string> {
    const extensao = file.name.split('.').pop() ?? 'png';
    const caminho = `${userId}/${Date.now()}.${extensao}`;
    const { error } = await this.client.storage.from('media').upload(caminho, file, { upsert: true });
    if (error) {
      throw error;
    }
    const { data } = this.client.storage.from('media').getPublicUrl(caminho);
    return data.publicUrl;
  }

  async criarPost(post: Omit<Post, 'id' | 'data_criacao'>): Promise<Post> {
    const { data, error } = await this.client
      .from('posts')
      .insert({ ...post, data_criacao: new Date().toISOString() })
      .select()
      .single();
    if (error) {
      throw error;
    }
    this.espelharFirebase('posts', data.id, data as unknown as Record<string, unknown>);
    return data as Post;
  }

  async descontarCreditoImagem(userId: string, quantidade = 1): Promise<void> {
    const atual = await this.getCreditos(userId);
    if (!atual) {
      return;
    }
    const novoSaldo = Math.max(0, atual.imagens_restantes - quantidade);
    const { error } = await this.client.from('creditos').update({ imagens_restantes: novoSaldo }).eq('id_usuario', userId);
    if (error) {
      throw error;
    }
    this.espelharFirebase('creditos', userId, { imagens_restantes: novoSaldo });
  }

  // ---------- Agendamentos ----------

  async getAgendamentos(userId: string): Promise<Agendamento[]> {
    const { data, error } = await this.client
      .from('agendamentos')
      .select('*')
      .eq('id_usuario', userId)
      .order('data_agendamento', { ascending: true });
    if (error) {
      throw error;
    }
    return (data ?? []) as Agendamento[];
  }

  async getProximosAgendamentos(userId: string, limite = 5): Promise<Agendamento[]> {
    const { data, error } = await this.client
      .from('agendamentos')
      .select('*')
      .eq('id_usuario', userId)
      .eq('status', 'pendente')
      .gte('data_agendamento', new Date().toISOString())
      .order('data_agendamento', { ascending: true })
      .limit(limite);
    if (error) {
      throw error;
    }
    return (data ?? []) as Agendamento[];
  }

  async criarAgendamento(agendamento: Omit<Agendamento, 'id'>): Promise<Agendamento> {
    const { data, error } = await this.client.from('agendamentos').insert(agendamento).select().single();
    if (error) {
      throw error;
    }
    this.espelharFirebase('agendamentos', data.id, data as unknown as Record<string, unknown>);
    return data as Agendamento;
  }

  // ---------- Redes sociais conectadas ----------

  async getRedesConectadas(userId: string): Promise<RedeConectada[]> {
    const { data, error } = await this.client.from('redes_conectadas').select('*').eq('id_usuario', userId);
    if (error) {
      throw error;
    }
    return (data ?? []) as RedeConectada[];
  }

  async conectarRede(userId: string, rede: RedeSocial): Promise<RedeConectada> {
    const { data, error } = await this.client
      .from('redes_conectadas')
      .upsert({ id_usuario: userId, rede, conectado: true }, { onConflict: 'id_usuario,rede' })
      .select()
      .single();
    if (error) {
      throw error;
    }
    this.espelharFirebase('redes_conectadas', data.id, data as unknown as Record<string, unknown>);
    return data as RedeConectada;
  }
}
