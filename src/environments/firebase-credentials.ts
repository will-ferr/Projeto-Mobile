// Credenciais do projeto Firebase de TESTE/DESENVOLVIMENTO — separado do
// Supabase (produção/projeto novo), usado só para experimentos.
//
// O apiKey do Firebase não é um segredo: ele só identifica o projeto, a
// segurança real fica nas Regras de Segurança do Firestore/Auth. É seguro
// manter commitado, igual à publishable key do Supabase.
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyC-ttjBfBNzhXCG9pDDLTnCJstCa3_mLc0',
  authDomain: 'app-login-5c7f3.firebaseapp.com',
  projectId: 'app-login-5c7f3',
  storageBucket: 'app-login-5c7f3.firebasestorage.app',
  messagingSenderId: '657403415904',
  appId: '1:657403415904:web:2ce23ecd94f637bde26205'
};
