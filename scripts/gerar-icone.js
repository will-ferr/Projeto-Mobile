// Gera o ícone do app: quadrado azul #3b82f6 com um "i" minimalista
// (traço arredondado + ponto), em PNG puro, sem dependências externas (só zlib do Node).
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

const AZUL = [0x3b, 0x82, 0xf6];
const BRANCO = [0xff, 0xff, 0xff];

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

/** Desenha um quadrado arredondado azul com um "i" branco minimalista (traço + ponto), devolve um Buffer PNG. */
function gerarPng(tamanho) {
  const raio = Math.round(tamanho * 0.18); // cantos arredondados, estilo ícone de app
  const pixels = Buffer.alloc(tamanho * tamanho * 4);

  const dentroDoCantoArredondado = (x, y) => {
    const cx = x < raio ? raio : x >= tamanho - raio ? tamanho - 1 - raio : -1;
    const cy = y < raio ? raio : y >= tamanho - raio ? tamanho - 1 - raio : -1;
    if (cx === -1 || cy === -1) return true;
    const dx = x - cx;
    const dy = y - cy;
    return dx * dx + dy * dy <= raio * raio;
  };

  // Geometria do "i": traço vertical com pontas arredondadas (cápsula) + ponto, bem espaçados.
  const meio = tamanho / 2;
  const espessura = Math.max(4, Math.round(tamanho * 0.16));
  const raioTraco = espessura / 2;
  const tracoTopo = Math.round(tamanho * 0.46);
  const tracoBase = Math.round(tamanho * 0.78);
  const centroTopoCapsula = tracoTopo + raioTraco;
  const centroBaseCapsula = tracoBase - raioTraco;
  const vaoAtePonto = Math.round(tamanho * 0.045);
  const raioPonto = raioTraco;
  const centroPontoY = tracoTopo - vaoAtePonto - raioPonto;

  const dentroDoTraco = (x, y) => {
    let cy = y;
    if (y < centroTopoCapsula) cy = centroTopoCapsula;
    else if (y > centroBaseCapsula) cy = centroBaseCapsula;
    const dx = x - meio;
    const dy = y - cy;
    return dx * dx + dy * dy <= raioTraco * raioTraco;
  };

  const dentroDoPonto = (x, y) => {
    const dx = x - meio;
    const dy = y - centroPontoY;
    return dx * dx + dy * dy <= raioPonto * raioPonto;
  };

  for (let y = 0; y < tamanho; y++) {
    for (let x = 0; x < tamanho; x++) {
      const i = (y * tamanho + x) * 4;
      let cor = AZUL;
      let alfa = 255;

      if (!dentroDoCantoArredondado(x, y)) {
        alfa = 0; // fora do ícone (transparente) -- fica fora do "cartão" arredondado
      } else if (dentroDoTraco(x, y) || dentroDoPonto(x, y)) {
        cor = BRANCO;
      }

      pixels[i] = cor[0];
      pixels[i + 1] = cor[1];
      pixels[i + 2] = cor[2];
      pixels[i + 3] = alfa;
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
