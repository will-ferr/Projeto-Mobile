import { Injectable } from '@angular/core';
import { SupabaseClient } from '@supabase/supabase-js';
import { StudioConfig, TipoMidia } from '../models/models';
import { SupabaseService } from './supabase.service';

const BUCKET_ORIGINAIS = 'produtos-originais';

type GerarPreviewResultado = { url: string; urls: string[]; creditosImagem: number } | { error: string };
type IniciarVideoResultado = { requestId: string } | { error: string };
type StatusVideoResultado = { status: 'processando' } | { status: 'concluido'; url: string } | { error: string };

/**
 * Client do fluxo de criação de mídia (Studio) via fal.ai.
 * Só fala com as Edge Functions em supabase/functions — nunca chama a fal.ai
 * nem a RPC consumir_credito diretamente (essas exigem segredos de servidor).
 */
@Injectable({
  providedIn: 'root'
})
export class StudioService {
  private readonly client: SupabaseClient;

  constructor(supabase: SupabaseService) {
    this.client = supabase.getClient();
  }

  /** Envia a foto original do produto para o bucket produtos-originais e devolve o path salvo. */
  async enviarFotoOriginal(userId: string, file: File): Promise<string> {
    const extensao = file.name.split('.').pop() ?? 'jpg';
    const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${extensao}`;
    const { error } = await this.client.storage.from(BUCKET_ORIGINAIS).upload(path, file, { upsert: true });
    if (error) {
      throw error;
    }
    return path;
  }

  async criarGeracao(tipo: TipoMidia, fotos: string[], config: StudioConfig): Promise<string> {
    const { data, error } = await this.client.functions.invoke<{ id?: string; error?: string }>('criar-geracao', {
      body: { tipo, fotos, config }
    });
    if (error) {
      throw error;
    }
    if (!data?.id) {
      throw new Error(data?.error ?? 'Falha ao criar geração.');
    }
    return data.id;
  }

  async gerarPreviewImagem(geracaoId: string): Promise<GerarPreviewResultado> {
    const { data, error } = await this.client.functions.invoke<GerarPreviewResultado>('gerar-preview-imagem', {
      body: { geracaoId }
    });
    if (error) {
      throw error;
    }
    return data as GerarPreviewResultado;
  }

  async iniciarVideoFinal(geracaoId: string): Promise<IniciarVideoResultado> {
    const { data, error } = await this.client.functions.invoke<IniciarVideoResultado>('iniciar-video-final', {
      body: { geracaoId }
    });
    if (error) {
      throw error;
    }
    return data as IniciarVideoResultado;
  }

  async statusVideoFinal(geracaoId: string, requestId: string): Promise<StatusVideoResultado> {
    const { data, error } = await this.client.functions.invoke<StatusVideoResultado>('status-video-final', {
      body: { geracaoId, requestId }
    });
    if (error) {
      throw error;
    }
    return data as StatusVideoResultado;
  }

  /** Faz polling do vídeo até concluir, dar erro, ou estourar o tempo limite. */
  async aguardarVideoFinal(
    geracaoId: string,
    requestId: string,
    opts: { intervaloMs?: number; tentativasMaximas?: number } = {}
  ): Promise<StatusVideoResultado> {
    const intervalo = opts.intervaloMs ?? 5000;
    const maxTentativas = opts.tentativasMaximas ?? 60;

    for (let tentativa = 0; tentativa < maxTentativas; tentativa++) {
      const resultado = await this.statusVideoFinal(geracaoId, requestId);
      if ('status' in resultado && resultado.status === 'processando') {
        await new Promise(resolve => setTimeout(resolve, intervalo));
        continue;
      }
      return resultado;
    }
    return { error: 'Tempo limite ao aguardar o vídeo. Tente novamente em instantes.' };
  }
}
