import assert from 'node:assert/strict';
import { test } from 'node:test';
import { montarFormulario, validarPedido } from '../src/pedido.ts';

test('usa 1024x1024 quando o app não manda medidas', () => {
  const pedido = validarPedido({ prompt: 'um café' });
  assert.deepEqual(pedido, { prompt: 'um café', width: 1024, height: 1024, foto: null });
});

test('recusa corpo sem prompt', () => {
  for (const corpo of [null, {}, { prompt: '  ' }, { prompt: 5 }]) {
    assert.throws(() => validarPedido(corpo), /prompt/);
  }
});

test('recusa prompt grande demais', () => {
  assert.throws(() => validarPedido({ prompt: 'a'.repeat(3001) }), /prompt/);
});

test('recusa medidas fora de 256 a 1920', () => {
  for (const width of [100, 4000, 512.5, '512']) {
    assert.throws(() => validarPedido({ prompt: 'x', width }), /Medidas/);
  }
});

test('decodifica a foto de referência', () => {
  const pedido = validarPedido({ prompt: 'x', fotoBase64: Buffer.from('foto').toString('base64') });
  assert.equal(Buffer.from(pedido.foto!).toString(), 'foto');
});

test('recusa foto inválida ou grande demais', () => {
  assert.throws(() => validarPedido({ prompt: 'x', fotoBase64: '%%%' }), /Foto/);
  assert.throws(() => validarPedido({ prompt: 'x', fotoBase64: 'A'.repeat(800_000) }), /Foto/);
});

test('monta o formulário do FLUX.2 com a foto em input_image_0', () => {
  const form = montarFormulario(validarPedido({ prompt: 'x', width: 720, height: 1280, fotoBase64: 'aGVsbG8=' }));
  assert.equal(form.get('prompt'), 'x');
  assert.equal(form.get('width'), '720');
  assert.equal(form.get('height'), '1280');
  assert.equal((form.get('input_image_0') as Blob).size, 5);
});

test('não manda imagem quando não há foto', () => {
  assert.equal(montarFormulario(validarPedido({ prompt: 'x' })).has('input_image_0'), false);
});
