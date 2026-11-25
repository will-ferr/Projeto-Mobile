# insolit.ai — App Móvel (Ionic + Angular + Firebase + Cloudflare)

Aplicativo híbrido (PWA) que replica o produto insolit.ai: geração de anúncios com IA, agendamento em piloto automático, galeria de mídias e gestão de créditos/plano.

## Stack

- Ionic Framework 8 + Angular 20 (NgModules) + PWA (`@angular/pwa`)
- TypeScript
- **Firebase** — Auth, Firestore (banco principal) e Hosting (onde o PWA é publicado)
- **Cloudflare Workers AI** (modelo FLUX.2 klein 4B) — geração de imagem na tela Criar, via um Worker próprio (`cloudflare-worker/`)

> O backend já foi Supabase, depois Supabase + fal.ai/Leonardo.ai via Cloud Functions. Os dois projetos Supabase usados saíram do ar (DNS parou de resolver) e o Firebase Cloud Functions passou a exigir plano pago — por isso a arquitetura atual usa só Firebase (grátis) + um Worker do Cloudflare (grátis, sem cartão). Histórico completo em [CONTEXTO.md](CONTEXTO.md).

## Estrutura de páginas

| Rota | Página | Descrição |
| --- | --- | --- |
| `/login` | Login/Cadastro | Autenticação via Firebase Auth |
| `/tabs/inicio` | Início | Dashboard com estatísticas, agendamentos e criações recentes |
| `/tabs/criar` | Criar | Foto opcional (câmera ou biblioteca), formato (banner, carrossel, vídeo), modelo de folder e ajustes → gera com IA |
| `/tabs/piloto` | Piloto Automático | Contas conectadas e calendário de agendamentos |
| `/tabs/minha` | Minha Galeria | Galeria com filtros, paginação, pastas por produto, baixar, compartilhar, mover, excluir e montar vídeo |
| `/tabs/creditos` | Créditos & Plano | Saldo de créditos e planos disponíveis |
| `/tabs/configuracoes` | Configurações | Dados do perfil, tema claro/escuro e logout |

## Configuração do Firebase

1. Crie um projeto em [console.firebase.google.com](https://console.firebase.google.com) (plano Spark/gratuito já é suficiente).
2. Ative **Authentication** (provedor E-mail/senha) e **Firestore Database**.
3. Copie a config do app (Configurações do projeto → Seus apps → SDK config) para `src/environments/firebase-credentials.ts`:

```ts
export const FIREBASE_CONFIG = {
  apiKey: '...',
  authDomain: '...',
  projectId: '...',
  storageBucket: '...',
  messagingSenderId: '...',
  appId: '...'
};
```

4. Publique as Regras e os Índices do Firestore:

```bash
npx firebase-tools login
npx firebase-tools deploy --only firestore:rules,firestore:indexes
```

5. (Opcional, pra publicar o próprio app como PWA) Publique o Hosting:

```bash
npx firebase-tools deploy --only hosting
```

## Configuração do Cloudflare Worker (geração de imagem)

A tela Criar chama um Worker próprio que roda o Workers AI — veja o passo a passo completo em [`cloudflare-worker/`](cloudflare-worker). Resumo:

```bash
cd cloudflare-worker
npm install
npx wrangler login
npx wrangler secret put CLOUDFLARE_API_TOKEN   # token do Cloudflare com permissão de Workers AI
npx wrangler deploy
```

A URL publicada (`https://<nome>.<subdominio>.workers.dev`) precisa bater com a constante `WORKER_URL` em `src/app/services/studio.service.ts`.

## Rodando o projeto localmente

```bash
npm install
npx ng serve
```

## Testes

```bash
npx ng test --watch=false --browsers=ChromeHeadless
npm --prefix cloudflare-worker test
```

## Build de produção

```bash
npx ng build --configuration production
```

## Limitações conhecidas

- **Vídeo sem IA de vídeo** — o vídeo é montado no próprio aparelho (zoom, transições e título sobre as imagens geradas). Ele não é salvo na nuvem: a galeria guarda as cenas e monta o vídeo de novo quando pedido.
- **Sem remoção de fundo dedicada** — com foto de referência, o FLUX.2 recompõe o cenário, mas pode alterar detalhes do produto ou errar textos.
- **Cota gratuita** — o Workers AI dá 10.000 neurons por dia para a conta toda, algo em torno de 90 imagens 1024x1024.
- **Imagens guardadas como base64 no Firestore** (sem Storage, que também passou a exigir plano pago) — cada imagem é redimensionada no navegador antes de salvar, pra caber bem abaixo do limite de 1MB por documento.
- **Créditos sem pagamento** — o Worker confere e cobra o saldo, e as regras do Firestore só aceitam ativar um plano (valores fixos) ou gastar uma imagem. Como não há pagamento, o próprio usuário pode reativar um plano e recarregar o saldo. Há também um limite de 15 pedidos por minuto por usuário.
