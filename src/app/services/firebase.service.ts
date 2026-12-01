import { Injectable } from '@angular/core';
import { FirebaseApp, initializeApp } from 'firebase/app';
import {
  Auth,
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  UserCredential
} from 'firebase/auth';
import { collection, doc, Firestore, getDocs, initializeFirestore, limit, query, serverTimestamp, setDoc } from 'firebase/firestore';
import { FIREBASE_CONFIG } from '../../environments/firebase-credentials';

export type StatusConexaoFirebase = {
  app: 'ok' | 'erro';
  auth: 'autenticado' | 'anonimo' | 'erro';
  firestore: 'alcancavel' | 'bloqueado_por_regra' | 'erro';
  detalhe?: string;
};

/** Forma mínima e estável de usuário, independente do SDK por baixo (compatível com o antigo User do supabase-js). */
export type AppUser = { id: string; email: string | null };

/**
 * Traduz os códigos de erro do Firebase Auth (`err.code`, tipo
 * "auth/invalid-credential") pra mensagens claras em português — o SDK por
 * padrão só dá algo como "Firebase: Error (auth/invalid-credential).".
 */
export function traduzirErroAuth(err: unknown): string {
  const codigo = (err as { code?: string } | undefined)?.code ?? '';
  switch (codigo) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'E-mail ou senha incorretos.';
    case 'auth/email-already-in-use':
      return 'Já existe uma conta com esse e-mail. Tente entrar em vez de cadastrar.';
    case 'auth/invalid-email':
      return 'E-mail inválido.';
    case 'auth/weak-password':
      return 'Senha fraca — use pelo menos 6 caracteres.';
    case 'auth/too-many-requests':
      return 'Muitas tentativas seguidas. Espere um pouco e tente de novo.';
    case 'auth/network-request-failed':
      return 'Sem conexão com a internet. Confira sua rede e tente de novo.';
    default:
      return 'Não foi possível concluir a operação. Tente novamente.';
  }
}

/**
 * Conexão com o projeto Firebase (app-login-5c7f3) — Auth + Firestore.
 * Desde 14/11/2026, quando o projeto Supabase de produção saiu do ar (DNS
 * parou de resolver), este é o backend real do app; o BancoService
 * (nome histórico: era o client do Supabase) virou uma fachada que
 * lê/escreve neste Firestore.
 *
 * Sem Firebase Storage de propósito — passou a exigir o plano pago
 * (Blaze) também, então imagens geradas (tela Criar) são guardadas como
 * data URI direto no Firestore em vez de um arquivo no Storage.
 */
@Injectable({
  providedIn: 'root'
})
export class FirebaseService {
  private readonly app: FirebaseApp;
  private readonly firestore: Firestore;
  private readonly auth: Auth;
  private readonly authPronto: Promise<void>;

  constructor() {
    this.app = initializeApp(FIREBASE_CONFIG);
    // ignoreUndefinedProperties: campos `undefined` (comuns em objetos opcionais
    // do TypeScript, ex.: StudioConfig.slides quando não é carrossel) travariam
    // o addDoc/setDoc com "Unsupported field value: undefined" sem isso.
    this.firestore = initializeFirestore(this.app, { ignoreUndefinedProperties: true });
    this.auth = getAuth(this.app);

    console.info(`[Firebase] app inicializado — projectId=${FIREBASE_CONFIG.projectId}`);

    // Observabilidade passiva: loga toda mudança de estado de autenticação
    // (login, logout, sessão restaurada) enquanto o app estiver aberto.
    // A primeira chamada também marca que a restauração da sessão salva
    // (assíncrona) terminou — usado por verificarConexao() para não ler
    // currentUser antes da hora.
    let marcarAuthPronto: () => void;
    this.authPronto = new Promise((resolve) => (marcarAuthPronto = resolve));
    let primeiraChamada = true;
    onAuthStateChanged(this.auth, (user) => {
      if (user) {
        console.info(`[Firebase] auth: autenticado como ${user.email ?? user.uid} (uid=${user.uid})`);
      } else {
        console.info('[Firebase] auth: sem usuário autenticado no momento.');
      }
      if (primeiraChamada) {
        primeiraChamada = false;
        marcarAuthPronto();
      }
    });
  }

  getFirestore(): Firestore {
    return this.firestore;
  }

  signUp(email: string, password: string): Promise<UserCredential> {
    return createUserWithEmailAndPassword(this.auth, email, password);
  }

  signIn(email: string, password: string): Promise<UserCredential> {
    return signInWithEmailAndPassword(this.auth, email, password);
  }

  signOut(): Promise<void> {
    return firebaseSignOut(this.auth);
  }

  /** Espera a restauração da sessão salva e devolve o usuário logado, ou null. */
  async getCurrentUser(): Promise<AppUser | null> {
    await this.authPronto;
    const user = this.auth.currentUser;
    return user ? { id: user.uid, email: user.email } : null;
  }

  getFirebaseAuth(): Auth {
    return this.auth;
  }

  /** ID token do usuário logado — usado pra autenticar chamadas ao Cloudflare Worker (Studio). */
  async getIdToken(): Promise<string | null> {
    await this.authPronto;
    return this.auth.currentUser?.getIdToken() ?? null;
  }

  /**
   * Grava/atualiza o registro do usuário na coleção "usuarios" do Firestore
   * (doc id = uid do Auth). `criadoEm` só é escrito no cadastro; `ultimoLogin`
   * é atualizado em todo cadastro/login.
   */
  async salvarUsuario(uid: string, email: string, opts: { novoCadastro: boolean }): Promise<void> {
    const dados: Record<string, unknown> = {
      email,
      ultimoLogin: serverTimestamp()
    };
    if (opts.novoCadastro) {
      dados['criadoEm'] = serverTimestamp();
    }
    await this.salvarDocumento('usuarios', uid, dados);
  }

  /**
   * Grava/atualiza um documento genérico no Firestore (merge, não sobrescreve
   * campos que não forem passados). Usado para espelhar as tabelas do
   * Supabase (profiles, creditos, posts, agendamentos, redes_conectadas) com
   * o mesmo id, mantendo os dois bancos em paridade.
   */
  async salvarDocumento(colecao: string, id: string, dados: Record<string, unknown>): Promise<void> {
    await setDoc(doc(this.firestore, colecao, id), dados, { merge: true });
  }

  /**
   * Testa a conexão de ponta a ponta (app inicializado, Auth e Firestore
   * alcançáveis) e devolve um diagnóstico — pensado para ser chamado e
   * inspecionado no console do navegador (ex.: via DevTools) quando se
   * precisa confirmar "está 100% conectado?".
   */
  async verificarConexao(): Promise<StatusConexaoFirebase> {
    // Espera a restauração da sessão salva terminar antes de ler currentUser,
    // senão um usuário já logado apareceria como "anonimo" por uma corrida.
    await this.authPronto;

    const status: StatusConexaoFirebase = {
      app: this.app ? 'ok' : 'erro',
      auth: this.auth.currentUser ? 'autenticado' : 'anonimo',
      firestore: 'erro'
    };

    try {
      // Nome de coleção comum (não pode começar e terminar com "__", o
      // Firestore reserva esse padrão). Qualquer resposta do servidor
      // (mesmo "permission-denied") prova que a conexão chegou; só erro de
      // rede/configuração conta como falha de verdade.
      await getDocs(query(collection(this.firestore, 'diagnostico_conexao'), limit(1)));
      status.firestore = 'alcancavel';
    } catch (e) {
      const codigo = (e as { code?: string })?.code ?? '';
      if (codigo === 'permission-denied') {
        status.firestore = 'bloqueado_por_regra';
      } else {
        status.firestore = 'erro';
        status.detalhe = e instanceof Error ? e.message : String(e);
      }
    }

    console.info('[Firebase] diagnóstico de conexão:', status);
    return status;
  }
}
