// Gera o ícone do app: "I" geométrico facetado em azul sobre fundo preto
// (inspirado num logo fornecido), em PNG puro, sem dependências externas (só zlib do Node).
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

const PRETO = [0x0a, 0x0a, 0x0a];
const AZUL_CLARO = [0x6c, 0xaa, 0xff];
const AZUL_MEDIO = [0x3b, 0x82, 0xf6];
const AZUL_ESCURO = [0x1e, 0x40, 0x96];
const AZUL_MAIS_ESCURO = [0x11, 0x24, 0x5a];

/** Ray casting: true se (x,y) está dentro do polígono (lista de [x,y] em frações 0..1 de `tamanho`). */
function dentroPoligono(x, y, pontos) {
  let dentro = false;
  for (let i = 0, j = pontos.length - 1; i < pontos.length; j = i++) {
    const [xi, yi] = pontos[i];
    const [xj, yj] = pontos[j];
    const intersecta = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersecta) dentro = !dentro;
  }
  return dentro;
}

/** Gradiente diagonal (claro no canto superior-esquerdo) dentro da caixa do próprio polígono, para dar aspecto de faceta. */
function corDoFacet(x, y, pontos, corA, corB) {
  const xs = pontos.map(p => p[0]);
  const ys = pontos.map(p => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const tx = (x - minX) / (maxX - minX || 1);
  const ty = (y - minY) / (maxY - minY || 1);
  const t = Math.max(0, Math.min(1, (tx + ty) / 2));
  return [
    Math.round(corA[0] + (corB[0] - corA[0]) * t),
    Math.round(corA[1] + (corB[1] - corA[1]) * t),
    Math.round(corA[2] + (corB[2] - corA[2]) * t)
  ];
}

/** As facetas do "I", em frações do tamanho do ícone (0..1). Desenhadas nesta ordem. */
function facetasDoI() {
  return [
    // Barra de cima: retângulo principal + triângulo recortado na ponta (faceta de sombra).
    { pontos: [[0.32, 0.21], [0.59, 0.21], [0.59, 0.33], [0.32, 0.33]], corA: AZUL_CLARO, corB: AZUL_MEDIO },
    { pontos: [[0.59, 0.21], [0.68, 0.21], [0.59, 0.33]], corA: AZUL_MEDIO, corB: AZUL_ESCURO },
    // Haste vertical, alinhada com a quina da barra de cima.
    { pontos: [[0.44, 0.33], [0.59, 0.33], [0.59, 0.67], [0.44, 0.67]], corA: AZUL_MEDIO, corB: AZUL_ESCURO },
    // Barra de baixo: retângulo principal + triângulo recortado na ponta oposta (simetria rotacional).
    { pontos: [[0.41, 0.67], [0.68, 0.67], [0.68, 0.79], [0.41, 0.79]], corA: AZUL_ESCURO, corB: AZUL_MAIS_ESCURO },
    { pontos: [[0.32, 0.79], [0.41, 0.79], [0.41, 0.67]], corA: AZUL_MAIS_ESCURO, corB: AZUL_ESCURO }
  ];
}

function crc32(buf) {
  let c;
  const table = crc32.table || (crc32.table = (() => {
    const t = [];
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })());
  c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(tipo, dados) {
  const tipoBuf = Buffer.from(tipo, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(dados.length, 0);
  const corpo = Buffer.concat([tipoBuf, dados]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(corpo), 0);
  return Buffer.concat([len, corpo, crc]);
}

/** Desenha o "I" geométrico facetado sobre fundo preto, devolve um Buffer PNG. */
function gerarPng(tamanho) {
  const pixels = Buffer.alloc(tamanho * tamanho * 4);
  const facetas = facetasDoI();

  for (let y = 0; y < tamanho; y++) {
    for (let x = 0; x < tamanho; x++) {
      const i = (y * tamanho + x) * 4;
      const xf = x / tamanho;
      const yf = y / tamanho;

      let cor = PRETO;
      for (const faceta of facetas) {
        if (dentroPoligono(xf, yf, faceta.pontos)) {
          cor = corDoFacet(xf, yf, faceta.pontos, faceta.corA, faceta.corB);
          break;
        }
      }

      pixels[i] = cor[0];
      pixels[i + 1] = cor[1];
      pixels[i + 2] = cor[2];
      pixels[i + 3] = 255; // fundo opaco (sem cantos arredondados, igual à referência)
    }
  }

  // Filtro "none" (0) em cada linha, como o formato PNG exige.
  const linhas = Buffer.alloc(tamanho * (1 + tamanho * 4));
  for (let y = 0; y < tamanho; y++) {
    const destino = y * (1 + tamanho * 4);
    linhas[destino] = 0;
    pixels.copy(linhas, destino + 1, y * tamanho * 4, (y + 1) * tamanho * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(tamanho, 0);
  ihdr.writeUInt32BE(tamanho, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(linhas);
  const assinatura = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  return Buffer.concat([
    assinatura,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

const tamanhos = [72, 96, 128, 144, 152, 192, 384, 512];
const pastaIcons = path.join(__dirname, '..', 'public', 'icons');
for (const t of tamanhos) {
  fs.writeFileSync(path.join(pastaIcons, `icon-${t}x${t}.png`), gerarPng(t));
  console.log(`icon-${t}x${t}.png gerado`);
}

const pastaFavicon = path.join(__dirname, '..', 'src', 'assets', 'icon');
fs.writeFileSync(path.join(pastaFavicon, 'favicon.png'), gerarPng(48));
console.log('favicon.png gerado');
