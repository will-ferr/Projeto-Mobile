# Edge Functions — integração fal.ai

Porta 1:1 de `smart-sell-ai/src/lib/fal.server.ts` + `src/lib/studio.server.ts` +
`src/utils/studio.functions.ts` para Supabase Edge Functions (Deno), porque o
app Ionic é um client puro (sem servidor próprio) e não pode guardar a
`FAL_KEY` nem a service role key.

## Funções

| Function | Equivalente em smart-sell-ai | O que faz |
| --- | --- | --- |
| `criar-geracao` | `criarGeracao` | Cria a linha em `geracoes_midia` com as fotos já enviadas ao bucket |
| `gerar-preview-imagem` | `gerarPreviewImagem` | Remove fundo (birefnet) + gera imagem (fal.ai ou Leonardo.ai, à escolha do usuário), debita crédito |
| `iniciar-video-final` | `iniciarVideoFinal` | Envia o job de vídeo para a fila da fal.ai (Kling ou MiniMax/Hailuo) |
| `status-video-final` | `statusVideoFinal` | Consulta a fila, salva o vídeo no bucket e debita o crédito de vídeo |
| `salvar-copies` | `salvarCopies` | Salva as legendas geradas na linha da geração |

`_shared/fal.ts`, `_shared/studio.ts` e `_shared/auth.ts` são os módulos
compartilhados (equivalentes a `fal.server.ts`, `studio.server.ts` e ao
middleware `requireSupabaseAuth`). `_shared/leonardo.ts` é a segunda IA de
imagem (opcional): a tela Criar deixa o usuário escolher entre fal.ai e
Leonardo.ai, salvo em `StudioConfig.provedorImagem`; `gerar-preview-imagem`
lê essa escolha e usa o provedor correspondente (a remoção de fundo
continua sempre pela fal.ai/birefnet, independente da escolha).

**Não portado**: `gerarCopyGemini` — usa Gemini, não fal.ai, fora do escopo
pedido.

## Pré-requisitos

- [Supabase CLI](https://supabase.com/docs/guides/cli) instalada
- Estar logado: `supabase login` (abre o navegador e guarda o token de acesso
  com segurança fora do projeto — você nunca digita nem cola esse token em
  lugar nenhum)
- Ter a `FAL_KEY` da sua conta em [fal.ai/dashboard/keys](https://fal.ai/dashboard/keys)
- (Opcional) `LEONARDO_API_KEY` da sua conta em
  [app.leonardo.ai/api-access](https://app.leonardo.ai/api-access) — tem
  plano gratuito. Sem essa chave, a opção Leonardo.ai na tela Criar falha
  com erro claro (`LEONARDO_API_KEY não configurada.`); o fal.ai continua
  funcionando normalmente.

## Configurando os segredos localmente

Nunca digite as chaves direto no comando (ficam salvas no histórico do
shell). Em vez disso:

```bash
cd insolit-app/supabase
cp .env.local.example .env.local
# edite .env.local e cole FAL_KEY (e, se quiser, LEONARDO_API_KEY) nele
# — esse arquivo é ignorado pelo git
```

## Deploy

```bash
cd insolit-app

# Vincula ao projeto de produção (só precisa fazer uma vez)
supabase link --project-ref icbnesvqrjvdrndwsmtn

# Configura o(s) segredo(s) a partir do .env.local, sem digitar o valor no terminal
supabase secrets set --env-file ./supabase/.env.local

# Publica as 5 functions
supabase functions deploy criar-geracao
supabase functions deploy gerar-preview-imagem
supabase functions deploy iniciar-video-final
supabase functions deploy status-video-final
supabase functions deploy salvar-copies
```

Para testar localmente antes de publicar:

```bash
supabase functions serve --env-file ./supabase/.env.local
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` já existem
automaticamente como secrets em toda Edge Function do projeto — não precisa
configurá-los.

## Verificando

```bash
supabase functions list
supabase secrets list
```

O app Ionic (`StudioService`) já está preparado para chamar essas 4
functions (`criar-geracao`, `gerar-preview-imagem`, `iniciar-video-final`,
`status-video-final`) assim que estiverem publicadas — nenhuma mudança
adicional é necessária no app depois do deploy.

## Segurança

- `FAL_KEY`, `LEONARDO_API_KEY` e a service role key só existem dentro das
  Edge Functions — nunca aparecem no bundle do app.
- Cada function valida o JWT do usuário (`_shared/auth.ts`) antes de fazer
  qualquer coisa, e usa esse `userId` para filtrar as linhas que pode ler
  ou alterar em `geracoes_midia`.
- `consumir_credito` só é chamada com a service role key, exatamente como
  no smart-sell-ai (a RPC está com `REVOKE` para `anon`/`authenticated`).
