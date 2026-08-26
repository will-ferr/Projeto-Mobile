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
