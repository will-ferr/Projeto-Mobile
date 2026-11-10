# insolit.ai — App Móvel (Ionic + Angular + Supabase)

Aplicativo híbrido que replica o produto insolit.ai: geração de anúncios com IA, agendamento em piloto automático, galeria de mídias e gestão de créditos/plano.

## Stack

- Ionic Framework 7 + Angular 17 (NgModules)
- TypeScript
- Supabase (Auth, Database, Storage, Edge Functions)
- fal.ai e Leonardo.ai — geração de imagem/vídeo (via Edge Functions, o usuário escolhe o provedor na tela Criar)
- Firebase (Auth + Firestore) — espelho secundário, só para testes (ver [CONTEXTO.md](CONTEXTO.md), seção 9)

## Estrutura de páginas

| Rota | Página | Descrição |
| --- | --- | --- |
| `/login` | Login/Cadastro | Autenticação via Supabase Auth |
| `/tabs/inicio` | Início | Dashboard com estatísticas, agendamentos e criações recentes |
| `/tabs/criar` | Criar | Fluxo de criação de mídia em 4 etapas |
| `/tabs/piloto` | Piloto Automático | Contas conectadas e calendário de agendamentos |
| `/tabs/minha` | Minha Galeria | Galeria de mídias geradas, com filtros e pastas |
| `/tabs/creditos` | Créditos & Plano | Saldo de créditos e planos disponíveis |
| `/tabs/configuracoes` | Configurações | Dados do perfil, tema e logout |

## Configuração do Supabase

1. Crie um projeto em [supabase.com](https://supabase.com).
2. Execute o script [`supabase/schema.sql`](supabase/schema.sql) no SQL Editor do projeto. Ele cria dois conjuntos de tabelas:
   - **Schema "clássico"** (`profiles`, `creditos`, `posts`, `agendamentos`, `redes_conectadas` + bucket `media`), usado hoje por Início/Créditos/Piloto/Minha Galeria via `SupabaseService`.
   - **Schema real do fluxo de IA** (`geracoes_midia` + buckets `produtos-originais`/`midias-geradas`), usado pela tela Criar via `StudioService` + Edge Functions.
3. Copie a `URL` e a **publishable key** do projeto (Project Settings → API) para `src/environments/supabase-credentials.ts`:

```ts
export const SUPABASE_URL = 'https://SEU_PROJETO.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_...';
```

4. Para a tela Criar funcionar (geração de imagem/vídeo com IA), publique as Edge Functions — passo a passo em [`supabase/functions/README.md`](supabase/functions/README.md) (precisa de uma `FAL_KEY`; `LEONARDO_API_KEY` é opcional, só se quiser oferecer a Leonardo.ai como segunda opção de imagem).

## Rodando o projeto

```bash
npm install
ionic serve
```

## Build

```bash
ionic build
```
