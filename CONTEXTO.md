# Contexto do projeto — insolit.ai Mobile (FUMEC)

Este arquivo registra o histórico e as decisões desta conversa, para que
qualquer pessoa (ou uma IA numa sessão futura) consiga retomar o trabalho
sem precisar reconstruir esse contexto do zero. Atualize-o conforme o
projeto evoluir.

## 1. Objetivo original

Trabalho da disciplina de Desenvolvimento Mobile (FUMEC): construir um app
híbrido em **Ionic Framework 7 + Angular 17 + TypeScript**, com backend em
**Supabase**, replicando o design e as funcionalidades vistas em capturas
de tela do produto real **insolit.ai** (gerador de anúncios com IA para
e-commerce): dashboard, criação de mídia, piloto automático de postagens,
galeria, créditos/plano e configurações.

Repositório: https://github.com/will-ferr/Projeto-Mobile
Código do app: pasta `insolit-app/` (a raiz do repo Git).

## 2. Estrutura implementada

- `ion-tabs` com 6 abas: **Início**, **Criar**, **Piloto**, **Minha**,
  **Créditos**, **Configurações** — cada uma com seu próprio módulo Angular
  (NgModule, não standalone) em `src/app/<nome>/`.
- `LoginPage` (`src/app/login/`) com cadastro/login via Supabase Auth,
  protegendo as abas com `AuthGuard` (`src/app/guards/auth.guard.ts`).
- Tema escuro por padrão (`src/theme/variables.scss`), com alternância
  para claro via classe `.light-theme` no `<body>` (Configurações).
- `SupabaseService` (`src/app/services/supabase.service.ts`): client
  supabase-js único do app, autenticação, e acesso às tabelas do **schema
  fictício original** (`profiles`, `creditos`, `posts`, `agendamentos`,
  `redes_conectadas` — ver seção 3, essas tabelas ficaram órfãs).
- `StudioService` (`src/app/services/studio.service.ts`): fluxo real de
  criação de mídia via fal.ai, usando o schema real de produção
  (`geracoes_midia`) através de Edge Functions (ver seção 5).

## 3. Descoberta crítica: o projeto Supabase é de PRODUÇÃO

No início, o app foi montado assumindo um projeto Supabase vazio, com um
`supabase/schema.sql` próprio (tabelas `profiles`, `creditos`, `posts`,
`agendamentos`, `redes_conectadas`).

Ao receber as credenciais reais do projeto
(`icbnesvqrjvdrndwsmtn.supabase.co`) e rodar esse schema, descobrimos que
**esse projeto já é o backend real e em produção do insolit.ai** — o
mesmo que roda o site `insolit.ai/i` visto nos prints originais, com
código-fonte em `C:\Users\willi\smart-sell-ai` (TanStack Start + React).

Schema real (já existente, criado em 14/08/2026, gerenciado via
migrations do Supabase CLI):

- `profiles` — perfil real do usuário: `id, full_name, email, phone, plan,
  image_credits_used, image_credits_total, video_credits_used,
  video_credits_total, extra_image_credits, extra_video_credits,
  plan_status, plan_expires_at, pending_plan, credits_reset_on, renews_at,
  created_at, updated_at`. Os créditos vivem **dentro** dessa tabela, não
  numa tabela separada.
- `geracoes_midia` — cada criação de mídia (imagem/vídeo) gerada pela IA:
  `status, tipo_midia (banner|carrossel|video_ugc|video_3d), titulo,
  foto_original_url, fotos_originais (jsonb), preview_url,
  midia_final_url, copies (jsonb), config (jsonb), erro,
  creditos_imagem_gastos, creditos_video_gastos`.
- `schedules`, `agendamentos_postagens`, `conexoes_redes`, `media_assets`,
  `subscriptions`, `leads_cupom`, `suporte_mensagens`, `user_roles`.
- Buckets de storage: `produtos-originais` (fotos enviadas pelo usuário) e
  `midias-geradas` (resultado da IA) — **não** `media`.
- Função `consumir_credito(_user_id, _tipo)` — RPC `SECURITY DEFINER`,
  **revogada de `anon`/`authenticated`**: só pode ser chamada com a
  service role key (nunca do client).
- Trigger `on_auth_user_created` em `auth.users` → função
  `handle_new_user()`, que cria a linha em `profiles` no cadastro.

**As tabelas do meu schema fictício (`creditos`, `posts`, `agendamentos`,
`redes_conectadas`) continuam no banco, vazias e sem uso pelo app real —
são resíduo, mas não conflitam com nada.** O bucket `media` que criei
também é resíduo isolado.

## 4. Incidente: cadastro quebrado e correção

Ao rodar meu `schema.sql` original (não idempotente) uma segunda vez com
`drop trigger if exists` / `drop policy if exists`, **substitui a função
`handle_new_user()` real pela minha versão**, que inseria em colunas
(`nome_completo`, `plano_atual`) que não existem na tabela `profiles`
real. Resultado: **todo cadastro novo no insolit.ai real passou a falhar**
com erro de coluna inexistente, entre o momento da 2ª execução e a
correção.

A política de RLS original da `profiles` (`"own profile"`) **não** foi
apagada — meu script só adicionou duas políticas redundantes ao lado dela
(mesma condição, sem abrir brecha).

**Correção aplicada** (recuperando a definição original da migration
`20260814082144` via `supabase_migrations.schema_migrations`): o usuário
rodou no SQL Editor do Supabase um `CREATE OR REPLACE FUNCTION
public.handle_new_user()` restaurando o corpo original (insere em
`full_name, email, phone`, com `ON CONFLICT (id) DO NOTHING`). Confirmado
via consulta somente-leitura que a função está restaurada — **cadastro
está funcionando normalmente de novo**.

`supabase/schema.sql` no repo foi reescrito para ser **idempotente**
(`drop policy/trigger if exists` antes de cada `create`), mas ele
continua sendo o schema fictício original — hoje serve só de referência
histórica, o app não depende mais dele para o fluxo de criação de mídia.

**Lição gravada**: nunca mais tratar um projeto Supabase como "vazio" sem
antes inspecionar o schema existente (tabelas, triggers, funções,
migrations) quando credenciais reais forem fornecidas.

## 5. Integração fal.ai (schema real)

Portamos a lógica de `smart-sell-ai/src/lib/fal.server.ts` +
`src/lib/studio.server.ts` + `src/utils/studio.functions.ts` para
**Supabase Edge Functions** (`insolit-app/supabase/functions/`), porque o
app Ionic é 100% client-side e não pode guardar `FAL_KEY` nem a service
role key (ambas exigidas pelo fluxo real: geração de imagem/vídeo e a RPC
`consumir_credito`).

Functions criadas (Deno, mesma lógica 1:1 do smart-sell-ai):

| Function | Faz o quê |
| --- | --- |
| `criar-geracao` | Cria a linha em `geracoes_midia` com as fotos já enviadas |
| `gerar-preview-imagem` | Remove fundo (birefnet) + gera imagem (nano-banana/flux), debita crédito de imagem |
| `iniciar-video-final` | Envia o job de vídeo pra fila da fal.ai (Kling ou MiniMax/Hailuo) |
| `status-video-final` | Consulta a fila, salva o vídeo no bucket, debita crédito de vídeo |
| `salvar-copies` | Salva legendas geradas na linha da geração |

Não portado: `gerarCopyGemini` (usa Gemini, não fal.ai — fora do escopo
pedido).

Em 03/11/2026, foi adicionada a **Leonardo.ai** como segunda opção de IA
pra gerar imagem (o usuário escolhe na tela Criar — tem plano gratuito):

- `supabase/functions/_shared/leonardo.ts`: client mínimo (mesmo padrão do
  `fal.ts`) — upload de init image (fluxo de 3 passos: pede URL assinada,
  sobe os bytes, usa o id retornado), `leonardoGenerate`/`leonardoStatus`/
  `leonardoAguardar` (fila assíncrona, como o vídeo da fal.ai).
- `StudioConfig.provedorImagem?: 'fal' | 'leonardo'` (em `models.ts` e no
  tipo espelhado em `_shared/studio.ts`) — escolhido na tela Criar, viaja
  dentro do `config` já salvo em `criar-geracao`, lido de volta por
  `gerar-preview-imagem` (não precisou mudar a assinatura de nenhuma
  chamada do `StudioService`).
- A remoção de fundo (birefnet) continua sempre pela fal.ai, independente
  do provedor escolhido — só a geração da imagem final muda.
- `LEONARDO_API_KEY` é **opcional**: sem ela, só a opção Leonardo.ai falha
  (com erro claro), fal.ai continua funcionando normalmente. Segue o
  mesmo padrão de segredo local da seção 6 (`supabase/.env.local`,
  gitignorado).
- **Não testado de ponta a ponta**: não tenho acesso à API da Leonardo.ai
  pra confirmar os nomes exatos dos campos/resposta (`/init-image`,
  `/generations`, `init_strength`) — se algo tiver mudado, o erro da API
  aparece verbatim em `geracoes_midia.erro` (mesmo padrão do `fal.ts`),
  o que ajuda a depurar sem precisar adivinhar.

`StudioService` (Ionic) já chama essas functions via
`supabase.functions.invoke(...)`. `CriarPage` foi reescrita para: upload
da foto → `criarGeracao` → `gerarPreviewImagem` → (se vídeo) aprovação
manual → `iniciarVideoFinal` + polling de `statusVideoFinal`.

Confirmado (leitura das RLS de `storage.objects`) que o caminho de upload
usado (`${userId}/...`) bate exatamente com a política real
(`(storage.foldername(name))[1] = auth.uid()`).

**Pendente**: as Edge Functions ainda não foram publicadas — ficou
combinado que o usuário revisa e faz o deploy (ver
`supabase/functions/README.md`), para não repetir uma escrita direta
minha em produção depois do incidente da seção 4.

## 6. Segredos e configuração local

- `src/environments/supabase-credentials.ts`: URL + chave **publishable**
  do Supabase (`sb_publishable_...`). É seguro manter commitado — chave
  publishable é feita para ser pública, a segurança real está nas
  políticas de RLS do banco.
- `FAL_KEY` e a senha do banco (usada uma única vez, manualmente, para
  investigar/corrigir o incidente da seção 4) **nunca foram commitadas**.
  Padrão adotado: `supabase/.env.local` (gitignorado, criado a partir de
  `supabase/.env.local.example`) + `supabase secrets set --env-file
  ./supabase/.env.local` — o valor nunca é digitado num comando nem
  aparece em arquivo versionado.
- Token de acesso da Supabase CLI: não precisa ser guardado manualmente —
  `supabase login` cuida disso fora da pasta do projeto.

## 7. Pendências / decisões em aberto

1. **Publicar as Edge Functions** (o usuário faz isso, com sua `FAL_KEY`
   — ver seção 5 e `supabase/functions/README.md`).
2. **Schema fictício órfão** (`creditos`, `posts`, `agendamentos`,
   `redes_conectadas`, bucket `media`) — decidir se remove do banco de
   produção ou deixa (hoje não conflita com nada, só é lixo).
3. **Início / Créditos / Minha Galeria / Piloto Automático** ainda leem do
   schema fictício via `SupabaseService`, não do schema real
   (`profiles.image_credits_*`, `geracoes_midia`, `schedules`,
   `conexoes_redes`). Só a página **Criar** foi migrada para o real, via
   `StudioService`. Migrar o resto é trabalho futuro, se o usuário quiser
   que o app reflita dados reais do insolit.ai.
4. Login com uma conta real do insolit.ai funciona (mesmo Supabase Auth),
   mas as telas ainda não migradas (item 3) vão mostrar dado zerado/errado
   para essa conta até a migração ser feita.

## 8. Pivô: projeto Supabase próprio, separado da produção

Em 16/09/2026, decidimos parar de depender do projeto de produção real do
insolit.ai (`icbnesvqrjvdrndwsmtn`) e passar a usar um projeto Supabase
**novo e vazio**, criado pelo usuário especificamente para este trabalho:

- URL: `https://hpbaduqczsztjfcthvft.supabase.co`
- Chave publishable já atualizada em
  `src/environments/supabase-credentials.ts`.

Motivo: evitar qualquer risco de repetir o incidente da seção 4 (mexer
sem querer em dados/usuários reais do insolit.ai) e não depender de
aprovação/segredos de terceiros (Meta, TikTok, Stripe/Lovable) amarrados
à conta de produção.

Como esse projeto novo está vazio, `supabase/schema.sql` foi ampliado
para cobrir **os dois fluxos** que o app usa hoje, já que cada um
dependia de um schema diferente:

1. As tabelas "clássicas" que `SupabaseService` sempre usou
   (`profiles`, `creditos`, `posts`, `agendamentos`, `redes_conectadas`)
   — já existiam no schema.sql original.
2. O necessário para o fluxo Studio/fal.ai (`StudioService` + Edge
   Functions da seção 5), que antes só existia no schema real de
   produção e cujas colunas exatas eu não tinha acesso: tabela
   `geracoes_midia` (colunas inferidas diretamente do código das Edge
   Functions/`_shared/studio.ts`), RPC `consumir_credito(_user_id,
   _tipo)` (implementada para debitar da própria tabela `creditos`,
   já que este projeto não tem os campos `image_credits_*` do schema
   real de produção) e os buckets `produtos-originais`/`midias-geradas`.

**Pendente**: rodar esse `schema.sql` atualizado no SQL Editor do projeto
novo (`hpbaduqczsztjfcthvft`) — ainda não foi executado. A Supabase CLI
também não está instalada neste ambiente, então `supabase link`/`supabase
functions deploy`/`supabase secrets set` (seção 5) precisam ser feitos
depois de instalá-la, agora apontando para este projeto novo em vez do de
produção.

Em 20/10/2026, o app foi reapontado de volta para a produção
(`icbnesvqrjvdrndwsmtn`) a pedido do usuário — `supabase-credentials.ts`
hoje aponta para lá. O projeto novo (`hpbaduqczsztjfcthvft`) e o
`schema.sql` ampliado continuam existindo e são o alvo correto para
testar o fluxo fal.ai sem risco; só a configuração do app é que mudou de
volta.

## 9. Segundo backend: Firebase (teste/desenvolvimento, isolado)

Em 27/10/2026, foi adicionado um projeto **Firebase** separado
(`app-login-5c7f3`), só para testes/desenvolvimento — não é Supabase e
não substitui nada:

- Config em `src/environments/firebase-credentials.ts` (o `apiKey` do
  Firebase não é segredo, pode ficar commitado — a segurança fica nas
  Regras de Segurança do projeto, não na chave).
- `FirebaseService` (`src/app/services/firebase.service.ts`) inicializa
  o app e expõe um client do Firestore.
- Pacote `firebase` adicionado em `package.json`.

Em seguida, a pedido do usuário, o `FirebaseService` ganhou métodos de
Auth (`signUp`/`signIn`/`signOut`) e o `LoginPage`
(`src/app/login/login.page.ts`) passou a **espelhar** cadastro/login
também no Firebase, logo depois do Supabase ter sucesso:

- Supabase continua sendo a **fonte real** de autenticação do app
  (`AuthGuard`, sessão, etc. — nada disso mudou).
- O espelhamento no Firebase é **best-effort**: se falhar (ex.: conta
  antiga que nunca existiu lá, ou login por e-mail/senha não habilitado
  no console do Firebase), só loga um `console.warn` e não impede o
  usuário de entrar.
- **Pendente de verificar**: o método de login "E-mail/senha" precisa
  estar habilitado em Authentication → Sign-in method no console do
  Firebase (`app-login-5c7f3`) — não tenho acesso a esse console para
  confirmar/ativar.
- Contas criadas no Supabase **antes** dessa mudança não existem no
  Firebase; só passam a existir lá a partir do primeiro cadastro novo
  feito depois dela.

Depois, a pedido do usuário ("replicar o que está no outro banco"), o
espelhamento foi ampliado de só o login para **todas as escritas que o
`SupabaseService` faz** — não só auth:

- `FirebaseService.salvarDocumento(colecao, id, dados)`: grava/atualiza
  (merge) um documento genérico no Firestore. `salvarUsuario` passou a
  usar esse método por baixo.
- `SupabaseService` agora injeta o `FirebaseService` e chama
  `espelharFirebase(colecao, id, dados)` (fire-and-forget, nunca lança
  erro) logo após cada escrita real dar certo: `assinarPlano` (profiles +
  creditos), `upsertProfile`, `criarPost`, `descontarCreditoImagem`,
  `criarAgendamento`, `conectarRede`. Os nomes das coleções no Firestore
  são os mesmos nomes das tabelas no Supabase (`profiles`, `creditos`,
  `posts`, `agendamentos`, `redes_conectadas`), e o id do documento é o
  mesmo id/uuid do Supabase — os dois bancos ficam com os mesmos ids.
- Continua best-effort: se o Firestore rejeitar (ex.: Regras de
  Segurança), só loga aviso no console — não afeta o fluxo real do app,
  que continua 100% Supabase.
- Studio/fal.ai (`geracoes_midia`, via `StudioService`/Edge Functions)
  **não foi incluído** nesse espelhamento — ficou restrito às tabelas
  "clássicas" que o `SupabaseService` já gerenciava.

## 10. Supabase saiu do ar — migração completa pro Firebase

Em 14/11/2026, descobrimos que **os dois projetos Supabase que o app já
usou** (`icbnesvqrjvdrndwsmtn`, produção, e `hpbaduqczsztjfcthvft`, o
projeto novo da seção 8) **pararam de resolver no DNS** — sinal de que
foram apagados (projetos gratuitos do Supabase são pausados depois de
~1 semana sem uso e apagados depois de mais tempo). Testado com `curl -v`
e `nslookup`: `NXDOMAIN` nos dois, enquanto outros domínios (incluindo o
próprio Hosting do Firebase) resolviam normalmente — não era problema de
rede.

A pedido do usuário, o app inteiro foi migrado pra rodar 100% no Firebase
(`app-login-5c7f3`), substituindo o Supabase por completo:

- **`SupabaseService`** (`src/app/services/supabase.service.ts`) — manteve
  o nome (histórico) e a API pública **idêntica** de propósito (mesmos
  métodos/assinaturas, pra nenhuma página precisar mudar), mas por baixo
  agora lê/escreve do **Firestore** via `FirebaseService`. `getCurrentUser()`
  devolve `AppUser` (`{id, email}`, com `id` = uid do Firebase) em vez do
  `User` do supabase-js.
  - `profiles`, `creditos`: chave do documento = uid do usuário.
  - `posts`, `agendamentos`, `redes_conectadas`: id próprio (gerado ou
    `${uid}_${rede}`), filtrados por um campo `id_usuario` dentro do
    documento. Ordenação feita em memória (não no Firestore) de propósito,
    pra não exigir índice composto.
- **`FirebaseService`** ganhou `getCurrentUser()`, Storage
  (`uploadArquivo`) e Cloud Functions (`chamarFuncao`), além do que já
  tinha (Auth, Firestore, diagnóstico de conexão).
- **`LoginPage`**: removido o conceito de "espelhar" — o Firebase
  (via `SupabaseService`) é agora a autenticação real, não um espelho.
- **`StudioService`** (fluxo Criar/fal.ai/Leonardo) reescrito pra chamar
  **Cloud Functions** do Firebase em vez de Edge Functions do Supabase.
- **`functions/`** (novo): projeto Node.js/TypeScript com as Cloud
  Functions `criarGeracao`, `gerarPreviewImagem`, `iniciarVideoFinal`,
  `statusVideoFinal` — porta 1:1 de `supabase/functions/*` (fal.ts,
  leonardo.ts, studio.ts), usando `firebase-admin` (Firestore + Storage)
  em vez do client/service-role do Supabase. `onCall` cuida sozinho da
  verificação do ID token e do CORS. `salvar-copies` não foi portada (não
  era chamada por nenhuma página). Segredos em `functions/.env`
  (gitignorado, mesmo padrão do `supabase/.env.local`).
- **`firestore.rules`** e **`storage.rules`** (novos, na raiz): posse por
  usuário (`request.auth.uid`), nos mesmos moldes do RLS do Supabase.
  `geracoes_midia` e `midias-geradas/` ficam bloqueados pro client —
  só as Cloud Functions (Admin SDK, que ignora as regras) tocam ali.
- `supabase/functions/*` e `supabase/schema.sql` **ficaram como estão**
  (histórico — não foram apagados, só não são mais usados).

**Pendente (só o usuário consegue fazer)**:
1. **Ativar o Firebase Storage** no Console (Storage → "Primeiros
   passos") — ainda não tinha sido provisionado nesse projeto; sem isso,
   o upload de foto na tela Criar falha.
2. **Mudar pro plano Blaze** (Configurações do projeto → Uso e
   faturamento) — Cloud Functions não roda no plano gratuito (Spark).
   Cota gratuita do Blaze dificilmente é excedida num projeto de
   faculdade, mas exige cartão cadastrado.
3. Depois dos dois acima: publicar as functions
   (`npx firebase-tools deploy --only functions`, dentro de
   `insolit-app`) — já testei que compilam sem erro (`npx tsc` em
   `functions/`), só falta o deploy em si.

**Já funciona** (testado via `ng build` + deploy): Login/Cadastro,
Início, Créditos (assinar plano), Minha Galeria, Piloto Automático
(conectar rede, agendar) — tudo via Firestore, já publicado no PWA
(https://app-login-5c7f3.web.app). Só a tela **Criar** (geração de
imagem/vídeo) depende dos 2 pendentes acima.

## 11. Criar migrado de novo: Cloud Functions → Cloudflare Workers AI

O usuário não queria colocar cartão pra habilitar o plano Blaze do
Firebase (exigido só pra publicar Cloud Functions). Em 18/11/2026, a tela
Criar foi migrada de novo, dessa vez pra usar o **Workers AI do
Cloudflare** (grátis, sem cartão) em vez de Cloud Functions/fal.ai/
Leonardo.ai:

- **`cloudflare-worker/`** (novo): um Worker único (`insolit-studio-worker`,
  publicado em `https://insolit-studio-worker.jdopropio.workers.dev`).
  Verifica o ID token do Firebase Auth do chamador (via `jose`, contra o
  JWKS público do Google/Firebase — sem precisar do Admin SDK) e, se
  válido, chama a API REST do Workers AI (`@cf/black-forest-labs/
  flux-1-schnell`) com um token da conta Cloudflare (secret do Worker,
  nunca no navegador: `npx wrangler secret put CLOUDFLARE_API_TOKEN`).
  Devolve a imagem em base64 (JPEG). Esse modelo só aceita `prompt` (sem
  `width`/`height`).
- **Créditos, `geracoes_midia` e upload da imagem gerada** deixaram de
  passar por qualquer function — o app faz tudo direto no Firestore/
  Storage (`StudioService`), já que o Worker só precisa fazer a parte que
  exige segredo (chamar a IA). `firestore.rules`/`storage.rules`
  atualizadas: `geracoes_midia` e `midias-geradas/` agora são acessíveis
  pelo próprio dono (antes só pelas Cloud Functions).
- **Sem geração de vídeo** nesse momento: a fal.ai (que fazia Kling/
  MiniMax) saiu de cena, e o Workers AI não tem modelo de vídeo. Removi
  as opções "Vídeo UGC"/"Vídeo 3D" da tela Criar (ficou só banner/
  carrossel) e os métodos de vídeo do `StudioService`, pra não deixar
  botão quebrado. Se precisar de vídeo de novo, é outra integração.
- **Sem remoção de fundo** (birefnet) também — o Workers AI não tem
  modelo equivalente no catálogo; a imagem gerada não recorta o produto
  do fundo antes.
- `functions/` (Firebase Cloud Functions) e `supabase/functions/`
  ficaram como histórico, sem uso — nenhum dos dois foi apagado, só
  pararam de ser chamados pelo app.

**Atualização de 18-19/11/2026**: o Firebase Storage passou a exigir o
plano Blaze também (não só Cloud Functions) — descobrimos isso tentando
ativar. Removido de vez: `storage.rules` apagado, `firebase.json` não
referencia mais `storage`, e `FirebaseService`/`StudioService` não usam
`firebase/storage`. A imagem gerada passou a ser guardada como data URI
(base64) direto num campo do Firestore em vez de um arquivo — ver seção
12 pra como isso foi mantido leve.

Depois de testar no celular, 3 bugs reais foram achados e corrigidos:
1. `criar.page.ts` mandava `slides: undefined` pra tipos != carrossel —
   Firestore recusa `undefined` como valor de campo, então **todo banner**
   (formato padrão) quebrava o `addDoc()`. Corrigido (omite a chave em vez
   de setar undefined) + `ignoreUndefinedProperties: true` no Firestore
   como rede de segurança.
2. A imagem gerada nunca aparecia em Minha Galeria — essa tela lê de
   `posts`, a geração só escrevia em `geracoes_midia`. Criar agora também
   cria um `post` (`criarPost`) após gerar com sucesso.
3. O ícone de tema (lua/sol) não tinha ação nenhuma em Criar/Créditos/
   Minha Galeria/Piloto (só decorativo), e o tema salvo só era aplicado
   ao visitar Configurações (reabrir o app voltava pro escuro). Criado
   `TemaService` (singleton, aplicado no `AppComponent`) como fonte única
   do tema, usado em todas as páginas.

## 12. Limpeza: Supabase apagado de vez, paginação, imagens menores

Em 24/11/2026, a pedido do usuário, quatro acertos:

- **README.md reescrito** — refletia a arquitetura de 3 migrações atrás
  (Supabase + fal.ai/Leonardo.ai). Agora descreve Firebase + Cloudflare
  Worker de verdade, com passo a passo de setup de cada um.
- **Arquivos mortos do Supabase apagados** (não só documentados como
  mortos — removidos): `src/environments/environment.ts`,
  `environment.prod.ts`, `supabase-credentials.ts` (nada mais importava
  `environment` desde a migração pro Firebase), a pasta `supabase/`
  inteira (Edge Functions + `schema.sql`, históricos e sem uso desde a
  migração pro Cloudflare Worker), o pacote `@supabase/supabase-js`
  (`npm uninstall`), e o `fileReplacements` de `environment.ts` no
  `angular.json`. `functions/` (Firebase Cloud Functions) **não** foi
  apagado — é um código morto diferente (Firebase, não Supabase), fora
  do que foi pedido.
- **Paginação de verdade na galeria**: `getPostsPagina` (cursor do
  Firestore, `startAfter` + `limit`) substituiu o "busca tudo e filtra em
  memória" antigo. Exigiu 3 índices compostos novos
  (`firestore.indexes.json`, publicados): `id_usuario+data_criacao`,
  `id_usuario+tipo+data_criacao` (filtro por formato) e
  `id_usuario+data_criacao` ascendente (usado por
  `getPostsCriadosNoMes`, que também passou a usar `getCountFromServer`
  em vez de buscar todos os posts só pra contar). `minha.page.ts` ganhou
  `ion-infinite-scroll` de verdade (24 posts por página).
- **Imagens redimensionadas antes de salvar**: `StudioService` agora
  desenha a imagem recebida do Worker num `<canvas>` e recomprime como
  JPEG (máx. 480px no lado maior, qualidade 0.72) antes de gravar no
  Firestore — cai de ~350-500KB pra ~40-90KB por imagem, bem abaixo do
  limite de 1MB por documento mesmo acumulando várias com o tempo.

## 13. Foto de referência, presets, pastas e vídeo

Em 24/11/2026, na branch `ajustes/produtos-presets-foto-video`:

- **Worker** passou de `flux-1-schnell` para `flux-2-klein-4b`, que aceita a
  foto do produto como imagem de referência (menor que 512x512) e largura e
  altura. Validação do pedido em `cloudflare-worker/src/pedido.ts`; limite de
  15 pedidos por minuto por usuário (binding `LIMITE` no `wrangler.toml`).
- **Criar**: botões "Tirar foto" e "Escolher da galeria", modelos de folder
  (Oferta, Lançamento, Catálogo, Premium — `src/app/studio/presets.ts`),
  proporção, cenário, iluminação, selo, preço e diferenciais.
- **Carrossel** agora salva todos os slides (antes cobrava todos e salvava só
  o primeiro). Imagens salvas em até 1280px.
- **Vídeo** montado no aparelho (`src/app/studio/video.ts`), sem custo de API.
  Cada cena consome um crédito de imagem; `videos_restantes` não é usado.
- **Galeria**: pastas persistidas em `profiles/{uid}.pastas` (uma por produto,
  criada automaticamente), abrir, baixar, compartilhar, mover e excluir.
  Não precisa de regra nem índice novo no Firestore.
- Outros geradores gratuitos verificados (Gemini, Hugging Face, Pollinations):
  nenhum com nível gratuito de imagem confirmado. Ficou só o Worker.
- **Pendente (só o usuário consegue fazer)**: `npx wrangler deploy` em
  `cloudflare-worker/`, e `npx firebase-tools deploy --only
  firestore:rules,hosting` depois do `npx ng build`.
- **Créditos**: o Worker confere o saldo e cobra pela API REST do Firestore
  com o token do próprio usuário (`cloudflare-worker/src/creditos.ts`, sem
  chave de conta de serviço). `firestore.rules` só aceita ativar um plano ou
  gastar uma imagem. Publicar Worker, regras e Hosting juntos: o app antigo
  com o Worker novo cobraria duas vezes.
- **Em aberto**: sem pagamento, o usuário ainda pode reativar um plano. `npx ng lint` não roda: ESLint 9 sem
  `eslint.config.js` (já era assim).
