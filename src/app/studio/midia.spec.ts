import { dataUriParaArquivo, medidasReduzidas, nomeArquivo, redimensionarImagem } from './imagem';
import { escolherFormatoVideo, gerarVideo, quadroNoTempo } from './video';

function imagemDeTeste(largura: number, altura: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = largura;
  canvas.height = altura;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#c33';
  ctx.fillRect(0, 0, largura, altura);
  return canvas.toDataURL('image/png');
}

function carregar(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

describe('imagem', () => {
  it('reduz mantendo a proporção', () => {
    expect(medidasReduzidas(4000, 3000, 511)).toEqual({ largura: 511, altura: 383 });
  });

  it('não amplia imagem pequena', () => {
    expect(medidasReduzidas(300, 200, 511)).toEqual({ largura: 300, altura: 200 });
  });

  it('redimensiona de verdade para JPEG', async () => {
    const saida = await redimensionarImagem(imagemDeTeste(1200, 600), 511, 0.8);
    expect(saida.startsWith('data:image/jpeg;base64,')).toBeTrue();
    const img = await carregar(saida);
    expect(img.naturalWidth).toBe(511);
    expect(img.naturalHeight).toBe(256);
  });

  it('rejeita arquivo que não é imagem', async () => {
    await expectAsync(redimensionarImagem('data:image/jpeg;base64,AAAA', 511, 0.8)).toBeRejected();
  });

  it('converte data URI em arquivo para compartilhar', () => {
    const arquivo = dataUriParaArquivo('data:image/jpeg;base64,aGVsbG8=', 'a.jpg');
    expect(arquivo.type).toBe('image/jpeg');
    expect(arquivo.size).toBe(5);
    expect(arquivo.name).toBe('a.jpg');
  });

  it('gera nome de arquivo sem acentos nem símbolos', () => {
    expect(nomeArquivo('Tênis Runner / Pro!', 'jpg')).toBe('tenis-runner-pro.jpg');
    expect(nomeArquivo('', 'mp4')).toBe('midia.mp4');
  });
});

describe('video', () => {
  it('mostra a primeira cena no começo, sem transição', () => {
    const quadro = quadroNoTempo(0, 3, 3000, 500);
    expect(quadro.cena).toBe(0);
    expect(quadro.transicao).toBe(0);
  });

  it('faz transição para a próxima cena no fim de cada cena', () => {
    const quadro = quadroNoTempo(2750, 3, 3000, 500);
    expect(quadro.cena).toBe(0);
    expect(quadro.transicao).toBeCloseTo(0.5);
  });

  it('não faz transição depois da última cena', () => {
    const quadro = quadroNoTempo(8900, 3, 3000, 500);
    expect(quadro.cena).toBe(2);
    expect(quadro.transicao).toBe(0);
  });

  it('prefere MP4 e cai para WebM', () => {
    expect(escolherFormatoVideo(() => true)?.extensao).toBe('mp4');
    expect(escolherFormatoVideo(t => t.startsWith('video/webm'))?.extensao).toBe('webm');
    expect(escolherFormatoVideo(() => false)).toBeNull();
  });

  it('monta um vídeo com conteúdo a partir das imagens', async () => {
    const video = await gerarVideo([imagemDeTeste(320, 320), imagemDeTeste(320, 320)], {
      titulo: 'Teste',
      duracaoCenaMs: 400
    });
    expect(video.type.startsWith('video/')).toBeTrue();
    expect(video.size).toBeGreaterThan(0);
  }, 15000);

  it('recusa montar vídeo sem imagens', async () => {
    await expectAsync(gerarVideo([])).toBeRejected();
  });
});
