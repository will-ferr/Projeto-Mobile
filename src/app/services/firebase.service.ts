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
import { collection, doc, Firestore, getDocs, getFirestore, limit, query, serverTimestamp, setDoc } from 'firebase/firestore';
import { FirebaseStorage, getDownloadURL, getStorage, ref, uploadBytes } from 'firebase/storage';
import { Functions, getFunctions, httpsCallable } from 'firebase/functions';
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
 * Conexão com o projeto Firebase (app-login-5c7f3) — Auth + Firestore +
 * Storage. Desde 14/11/2026, quando o projeto Supabase de produção saiu do
 * ar (DNS parou de resolver), este é o backend real do app; o
 * SupabaseService virou uma fachada que lê/escreve neste Firestore.
 */
@Injectable({
  providedIn: 'root'
})
export class FirebaseService {
  private readonly app: FirebaseApp;
  private readonly firestore: Firestore;
  private readonly auth: Auth;
  private readonly storage: FirebaseStorage;
  private readonly functions: Functions;
  private readonly authPronto: Promise<void>;

  constructor() {
    this.app = initializeApp(FIREBASE_CONFIG);
    this.firestore = getFirestore(this.app);
    this.auth = getAuth(this.app);
    this.storage = getStorage(this.app);
    this.functions = getFunctions(this.app);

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

  getStorage(): FirebaseStorage {
    return this.storage;
  }

  /** Sobe um arquivo pro Storage e devolve a URL pública de download. */
  async uploadArquivo(path: string, file: File | Blob): Promise<string> {
    const storageRef = ref(this.storage, path);
    await uploadBytes(storageRef, file);
    return getDownloadURL(storageRef);
  }

  /** Chama uma Cloud Function (onCall) pelo nome. */
  async chamarFuncao<T>(nome: string, dados: unknown): Promise<T> {
    const fn = httpsCallable<unknown, T>(this.functions, nome);
    const resultado = await fn(dados);
    return resultado.data;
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
