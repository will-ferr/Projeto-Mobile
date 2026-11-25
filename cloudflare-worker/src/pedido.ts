/** Validação do corpo recebido do app e montagem da chamada ao FLUX.2 klein. */

export interface Pedido {
  prompt: string;
  width: number;
  height: number;
  /** Foto do produto (JPEG), usada como imagem de referência. */
  foto: Uint8Array | null;
}

const MAX_PROMPT = 3000;
/** ~525 KB de imagem. O app manda a foto reduzida (menor que 512x512), bem abaixo disso. */
const MAX_FOTO_BASE64 = 700_000;

function medida(valor: unknown): number {
  if (valor === undefined) return 1024;
  if (typeof valor !== 'number' || !Number.isInteger(valor) || valor < 256 || valor > 1920) {
    throw new Error('Medidas inválidas: use inteiros entre 256 e 1920.');
  }
  return valor;
}

function decodificarFoto(valor: unknown): Uint8Array | null {
  if (valor === undefined || valor === null || valor === '') return null;
  if (typeof valor !== 'string' || valor.length > MAX_FOTO_BASE64) {
    throw new Error('Foto inválida ou grande demais.');
  }
  try {
    return Uint8Array.from(atob(valor), c => c.charCodeAt(0));
  } catch {
    throw new Error('Foto inválida: não é base64.');
  }
}

export function validarPedido(corpo: unknown): Pedido {
  const dados = (corpo ?? {}) as Record<string, unknown>;
  const prompt = dados['prompt'];
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > MAX_PROMPT) {
    throw new Error(`Informe um prompt de até ${MAX_PROMPT} caracteres.`);
  }
  return {
    prompt,
    width: medida(dados['width']),
    height: medida(dados['height']),
    foto: decodificarFoto(dados['fotoBase64'])
  };
}

export function montarFormulario(pedido: Pedido): FormData {
  const form = new FormData();
  form.append('prompt', pedido.prompt);
  form.append('width', String(pedido.width));
  form.append('height', String(pedido.height));
  if (pedido.foto) {
    form.append('input_image_0', new Blob([pedido.foto], { type: 'image/jpeg' }), 'produto.jpg');
  }
  return form;
}
