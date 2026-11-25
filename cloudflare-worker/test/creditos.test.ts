import assert from 'node:assert/strict';
import { test } from 'node:test';
import { comCredito, ErroCredito } from '../src/creditos.ts';

const conta = { projectId: 'proj', uid: 'u1', token: 'tk' };
const BASE = 'https://firestore.googleapis.com/v1/projects/proj/databases/(default)/documents';

function firestoreFalso(saldo: number | null, statusDoCommit = 200) {
  const chamadas: { url: string; init?: RequestInit }[] = [];
  const buscar = (async (url: string, init?: RequestInit) => {
    chamadas.push({ url, init });
    if (url.endsWith(':commit')) return new Response('{}', { status: statusDoCommit });
    if (saldo === null) return new Response('{}', { status: 404 });
    return Response.json({ fields: { imagens_restantes: { integerValue: String(saldo) } } });
  }) as typeof fetch;
  return { buscar, chamadas };
}

const recusa = (status: number) => (e: unknown) => e instanceof ErroCredito && e.status === status;

test('gera e cobra um crédito com o token do próprio usuário', async () => {
  const { buscar, chamadas } = firestoreFalso(3);

  assert.equal(await comCredito(conta, async () => 'imagem', buscar), 'imagem');

  assert.equal(chamadas[0].url, `${BASE}/creditos/u1`);
  assert.equal(chamadas[1].url, `${BASE}:commit`);
  for (const c of chamadas) {
    assert.equal(new Headers(c.init?.headers).get('Authorization'), 'Bearer tk');
  }
  assert.deepEqual(JSON.parse(String(chamadas[1].init?.body)), {
    writes: [
      {
        transform: {
          document: 'projects/proj/databases/(default)/documents/creditos/u1',
          fieldTransforms: [{ fieldPath: 'imagens_restantes', increment: { integerValue: '-1' } }]
        },
        currentDocument: { exists: true }
      }
    ]
  });
});

test('não chama a IA quando não há saldo', async () => {
  for (const saldo of [0, null]) {
    let gerou = false;
    const { buscar } = firestoreFalso(saldo);
    await assert.rejects(comCredito(conta, async () => (gerou = true), buscar), recusa(402));
    assert.equal(gerou, false);
  }
});

test('não entrega a imagem se a cobrança for recusada pelas regras', async () => {
  const { buscar } = firestoreFalso(1, 403);
  await assert.rejects(comCredito(conta, async () => 'imagem', buscar), recusa(402));
});

test('não cobra quando a geração falha', async () => {
  const { buscar, chamadas } = firestoreFalso(2);
  await assert.rejects(comCredito(conta, async () => Promise.reject(new Error('IA fora')), buscar), /IA fora/);
  assert.equal(chamadas.length, 1);
});

test('avisa quando o Firestore está indisponível na cobrança', async () => {
  const { buscar } = firestoreFalso(2, 500);
  await assert.rejects(comCredito(conta, async () => 'imagem', buscar), recusa(502));
});
