import { Injectable } from '@angular/core';
import { StudioConfig, TipoMidia } from '../models/models';
import { FirebaseService } from './firebase.service';

const PASTA_ORIGINAIS = 'produtos-originais';

type GerarPreviewResultado = { url: string; urls: string[]; creditosImagem: number } | { error: string };
type IniciarVideoResultado = { requestId: string } | { error: string };
type StatusVideoResultado = { status: 'processando' } | { status: 'concluido'; url: string } | { error: string };

/**
 * Client do fluxo de criação de mídia (Studio) via fal.ai/Leonardo.ai.
 * Só fala com Cloud Functions do Firebase — nunca chama a fal.ai/Leonardo
 * diretamente (essas exigem segredos de servidor, que só existem lá).
 */
@Injectable({
  providedIn: 'root'
})
export class StudioService {
  constructor(private firebase: FirebaseService) {}

  /** Envia a foto original do produto pro Storage e devolve a URL de download. */
  async enviarFotoOriginal(userId: string, file: File): Promise<string> {
    const extensao = file.name.split('.').pop() ?? 'jpg';
    const path = `${PASTA_ORIGINAIS}/${userId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${extensao}`;
    return this.firebase.uploadArquivo(path, file);
  }

  async criarGeracao(tipo: TipoMidia, fotos: string[], config: StudioConfig): Promise<string> {
    const resultado = await this.firebase.chamarFuncao<{ id?: string; error?: string }>('criarGeracao', {
      tipo,
      fotos,
      config
    });
    if (!resultado?.id) {
      throw new Error(resultado?.error ?? 'Falha ao criar geração.');
    }
    return resultado.id;
  }

  async gerarPreviewImagem(geracaoId: string): Promise<GerarPreviewResultado> {
    return this.firebase.chamarFuncao<GerarPreviewResultado>('gerarPreviewImagem', { geracaoId });
  }

  async iniciarVideoFinal(geracaoId: string): Promise<IniciarVideoResultado> {
    return this.firebase.chamarFuncao<IniciarVideoResultado>('iniciarVideoFinal', { geracaoId });
  }

  async statusVideoFinal(geracaoId: string, requestId: string): Promise<StatusVideoResultado> {
    return this.firebase.chamarFuncao<StatusVideoResultado>('statusVideoFinal', { geracaoId, requestId });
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
