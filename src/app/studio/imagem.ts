/** Redimensionamento, download e compartilhamento de mídia, tudo no próprio aparelho. */

export function medidasReduzidas(largura: number, altura: number, maxLado: number) {
  const escala = Math.min(1, maxLado / Math.max(largura, altura));
  return {
    largura: Math.max(1, Math.round(largura * escala)),
    altura: Math.max(1, Math.round(altura * escala))
  };
}

export function carregarImagem(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não foi possível ler a imagem.'));
    img.src = src;
  });
}

/** Reduz a imagem pra no máximo `maxLado` px no maior lado e recomprime como JPEG (data URI). */
export async function redimensionarImagem(src: string, maxLado: number, qualidade: number): Promise<string> {
  const img = await carregarImagem(src);
  const { largura, altura } = medidasReduzidas(img.naturalWidth, img.naturalHeight, maxLado);
  const canvas = document.createElement('canvas');
  canvas.width = largura;
  canvas.height = altura;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Este aparelho não permite processar imagens.');
  }
  ctx.drawImage(img, 0, 0, largura, altura);
  return canvas.toDataURL('image/jpeg', qualidade);
}

export function dataUriParaArquivo(dataUri: string, nome: string): File {
  const [cabecalho, base64] = dataUri.split(',');
  const tipo = cabecalho.slice('data:'.length).split(';')[0];
  const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
  return new File([bytes], nome, { type: tipo });
}

export function nomeArquivo(titulo: string | null | undefined, extensao: string): string {
  const base = (titulo ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${base || 'midia'}.${extensao}`;
}

export function baixarArquivo(arquivo: File): void {
  const url = URL.createObjectURL(arquivo);
  const link = document.createElement('a');
  link.href = url;
  link.download = arquivo.name;
  link.click();
  // Dá tempo do navegador começar o download antes de liberar a URL.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function podeCompartilhar(arquivo: File): boolean {
  return !!navigator.canShare?.({ files: [arquivo] });
}

export async function compartilharArquivo(arquivo: File): Promise<void> {
  try {
    await navigator.share({ files: [arquivo], title: arquivo.name });
  } catch (e) {
    // AbortError = o usuário fechou a janela de compartilhar; não é falha.
    if ((e as Error).name !== 'AbortError') throw e;
  }
}
