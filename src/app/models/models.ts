export interface Profile {
  id: string;
  nome_completo: string | null;
  telefone: string | null;
  plano_atual: string | null;
  pastas?: string[];
  criado_em?: string;
}

export interface Creditos {
  id_usuario: string;
  imagens_restantes: number;
  imagens_total: number;
  videos_restantes: number;
  videos_total: number;
}

export type TipoPost = 'video' | 'carrossel' | 'banner';

export interface Post {
  id: string;
  id_usuario: string;
  image_url: string;
  tipo: TipoPost;
  titulo?: string | null;
  pasta?: string | null;
  /** Id da geração: junta os slides de um carrossel ou as cenas de um vídeo. */
  grupo?: string | null;
  /** Ordem dentro do grupo (1, 2, 3...). */
  ordem?: number;
  data_criacao: string;
}

export type StatusAgendamento = 'pendente' | 'publicado' | 'erro';

export interface Agendamento {
  id: string;
  id_post: string | null;
  id_usuario: string;
  rede_social: string;
  data_agendamento: string;
  status: StatusAgendamento;
}

export type RedeSocial = 'instagram' | 'tiktok' | 'facebook' | 'youtube' | 'whatsapp';

export interface RedeConectada {
  id: string;
  id_usuario: string;
  rede: RedeSocial;
  conectado: boolean;
  nome_conta?: string | null;
}

export interface Plano {
  id: 'basic' | 'pro' | 'pro_max';
  nome: string;
  precoOriginal: number;
  precoAtual: number;
  recursos: string[];
}

// ---------- Studio (tela Criar) ----------

export type TipoMidia = TipoPost;

export interface StudioConfig {
  tipo: TipoMidia;
  /** Modelo de referência do folder (ver studio/presets.ts). */
  modelo?: string;
  nomeProduto?: string;
  preco?: string;
  topicos?: string;
  modo?: 'varejo' | 'atacado';
  proporcao?: string;
  cenario?: string;
  selo?: string;
  slides?: string;
  estiloCarrossel?: string;
  apresentador?: string;
  tom?: string;
  movimento?: string;
  luz?: string;
  previewPaths?: string[];
}
