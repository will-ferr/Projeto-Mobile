/**
 * Cobrança de créditos feita no Worker, direto na API REST do Firestore, com o
 * ID token do próprio usuário (sem chave de conta de serviço). Quem garante que
 * o saldo não fica negativo são as regras do Firestore (firestore.rules).
 */

export interface Conta {
  projectId: string;
  uid: string;
  token: string;
}

export class ErroCredito extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const semSaldo = () => new ErroCredito('Você não tem créditos de imagem disponíveis.', 402);
const indisponivel = () => new ErroCredito('Não foi possível conferir seu saldo. Tente de novo.', 502);

const documento = (c: Conta) => `projects/${c.projectId}/databases/(default)/documents/creditos/${c.uid}`;

async function lerSaldo(conta: Conta, buscar: typeof fetch): Promise<number> {
  const res = await buscar(`https://firestore.googleapis.com/v1/${documento(conta)}`, {
    headers: { Authorization: `Bearer ${conta.token}` }
  });
  if (res.status === 404) return 0;
  if (!res.ok) throw indisponivel();
  const json = (await res.json()) as { fields?: { imagens_restantes?: { integerValue?: string } } };
  return Number(json.fields?.imagens_restantes?.integerValue ?? 0);
}

async function cobrar(conta: Conta, buscar: typeof fetch): Promise<void> {
  const url = `https://firestore.googleapis.com/v1/projects/${conta.projectId}/databases/(default)/documents:commit`;
  const res = await buscar(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${conta.token}`, 'Content-Type': 'application/json' },
    // Incremento atômico: pedidos simultâneos não descontam sobre o mesmo valor antigo.
    body: JSON.stringify({
      writes: [
        {
          transform: {
            document: documento(conta),
            fieldTransforms: [{ fieldPath: 'imagens_restantes', increment: { integerValue: '-1' } }]
          },
          currentDocument: { exists: true }
        }
      ]
    })
  });
  // 403 = as regras recusaram, ou seja, o saldo acabou entre a leitura e a cobrança.
  if (res.status === 403) throw semSaldo();
  if (!res.ok) throw indisponivel();
}

/** Só chama a IA com saldo, e só entrega o resultado depois que o crédito foi cobrado. */
export async function comCredito<T>(conta: Conta, gerar: () => Promise<T>, buscar: typeof fetch = fetch): Promise<T> {
  if ((await lerSaldo(conta, buscar)) <= 0) throw semSaldo();
  const resultado = await gerar();
  await cobrar(conta, buscar);
  return resultado;
}
