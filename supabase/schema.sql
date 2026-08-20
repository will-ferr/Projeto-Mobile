-- Esquema do banco de dados do insolit.ai
-- Execute este script no SQL Editor do seu projeto Supabase.
-- Idempotente: pode ser executado mais de uma vez sem erro.

-- ---------- Tabela profiles ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nome_completo text,
  telefone text,
  plano_atual text,
  criado_em timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "Usuários podem ver o próprio perfil" on public.profiles;
create policy "Usuários podem ver o próprio perfil"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "Usuários podem atualizar o próprio perfil" on public.profiles;
create policy "Usuários podem atualizar o próprio perfil"
  on public.profiles for all
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- ---------- Tabela creditos ----------
create table if not exists public.creditos (
  id_usuario uuid primary key references auth.users (id) on delete cascade,
  imagens_restantes int not null default 0,
  imagens_total int not null default 0,
  videos_restantes int not null default 0,
  videos_total int not null default 0
);

alter table public.creditos enable row level security;

drop policy if exists "Usuários podem ver os próprios créditos" on public.creditos;
create policy "Usuários podem ver os próprios créditos"
  on public.creditos for select
  using (auth.uid() = id_usuario);

drop policy if exists "Usuários podem atualizar os próprios créditos" on public.creditos;
create policy "Usuários podem atualizar os próprios créditos"
  on public.creditos for all
  using (auth.uid() = id_usuario)
  with check (auth.uid() = id_usuario);

-- Cria automaticamente um perfil e um saldo de créditos ao cadastrar o usuário
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, nome_completo, plano_atual)
  values (new.id, new.raw_user_meta_data ->> 'nome_completo', 'basic');

  insert into public.creditos (id_usuario, imagens_restantes, imagens_total, videos_restantes, videos_total)
  values (new.id, 200, 200, 0, 0);

  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ---------- Tabela posts ----------
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  id_usuario uuid not null references auth.users (id) on delete cascade,
  image_url text not null,
  tipo text not null check (tipo in ('video', 'carrossel', 'banner')),
  titulo text,
  pasta text,
  data_criacao timestamptz not null default now()
);

alter table public.posts enable row level security;

drop policy if exists "Usuários podem gerenciar os próprios posts" on public.posts;
create policy "Usuários podem gerenciar os próprios posts"
  on public.posts for all
  using (auth.uid() = id_usuario)
  with check (auth.uid() = id_usuario);

-- ---------- Tabela agendamentos ----------
create table if not exists public.agendamentos (
  id uuid primary key default gen_random_uuid(),
  id_post uuid references public.posts (id) on delete set null,
  id_usuario uuid not null references auth.users (id) on delete cascade,
  rede_social text not null,
  data_agendamento timestamptz not null,
  status text not null default 'pendente' check (status in ('pendente', 'publicado', 'erro'))
);

alter table public.agendamentos enable row level security;

drop policy if exists "Usuários podem gerenciar os próprios agendamentos" on public.agendamentos;
create policy "Usuários podem gerenciar os próprios agendamentos"
  on public.agendamentos for all
  using (auth.uid() = id_usuario)
  with check (auth.uid() = id_usuario);

-- ---------- Tabela redes_conectadas ----------
create table if not exists public.redes_conectadas (
  id uuid primary key default gen_random_uuid(),
  id_usuario uuid not null references auth.users (id) on delete cascade,
  rede text not null check (rede in ('instagram', 'tiktok', 'facebook', 'youtube', 'whatsapp')),
  conectado boolean not null default false,
  nome_conta text,
  unique (id_usuario, rede)
);

alter table public.redes_conectadas enable row level security;

drop policy if exists "Usuários podem gerenciar as próprias redes conectadas" on public.redes_conectadas;
create policy "Usuários podem gerenciar as próprias redes conectadas"
  on public.redes_conectadas for all
  using (auth.uid() = id_usuario)
  with check (auth.uid() = id_usuario);

-- ---------- Storage: bucket para as mídias geradas ----------
insert into storage.buckets (id, name, public)
values ('media', 'media', true)
on conflict (id) do nothing;

drop policy if exists "Leitura pública das mídias" on storage.objects;
create policy "Leitura pública das mídias"
  on storage.objects for select
  using (bucket_id = 'media');

drop policy if exists "Usuários podem enviar as próprias mídias" on storage.objects;
create policy "Usuários podem enviar as próprias mídias"
  on storage.objects for insert
  with check (bucket_id = 'media' and auth.uid()::text = (storage.foldername(name))[1]);
