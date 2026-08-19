# insolit.ai — App Móvel (Ionic + Angular + Supabase)

Aplicativo híbrido que replica o produto insolit.ai: geração de anúncios com IA, agendamento em piloto automático, galeria de mídias e gestão de créditos/plano.

## Stack

- Ionic Framework 7 + Angular 17 (NgModules)
- TypeScript
- Supabase (Auth, Database, Storage)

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
2. Execute o script [`supabase/schema.sql`](supabase/schema.sql) no SQL Editor do projeto — ele cria as tabelas `profiles`, `creditos`, `posts`, `agendamentos`, `redes_conectadas`, as políticas de RLS e o bucket de storage `media`.
3. Copie a `URL` e a `anon key` do projeto (Project Settings → API) e preencha `src/environments/environment.ts` e `environment.prod.ts`:

```ts
export const environment = {
  production: false,
  supabaseUrl: 'https://SEU_PROJETO.supabase.co',
  supabaseKey: 'SUA_ANON_KEY'
};
```

## Rodando o projeto

```bash
npm install
ionic serve
```

## Build

```bash
ionic build
```
