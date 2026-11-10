export interface Profile {
  id: string;
  nome_completo: string | null;
  telefone: string | null;
  plano_atual: string | null;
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

// ---------- Studio / fal.ai (schema real do insolit.ai) ----------

export type TipoMidia = 'banner' | 'carrossel' | 'video_ugc' | 'video_3d';

export interface StudioConfig {
  tipo: TipoMidia;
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
  /** Qual IA usa pra gerar a imagem; escolhido pelo usuário na tela Criar. */
  provedorImagem?: 'fal' | 'leonardo';
}

export type StatusGeracao = 'pendente' | 'processando' | 'concluido' | 'erro';

export interface GeracaoMidia {
  id: string;
  user_id: string;
  status: StatusGeracao;
  tipo_midia: TipoMidia;
  titulo: string | null;
  foto_original_url: string | null;
  fotos_originais: string[];
  preview_url: string | null;
  midia_final_url: string | null;
  copies: Record<string, string>;
  config: StudioConfig;
  erro: string | null;
  created_at: string;
  updated_at: string;
}
