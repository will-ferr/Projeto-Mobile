-- Esquema do banco de dados do insolit.ai (projeto Supabase próprio do
-- trabalho, hpbaduqczsztjfcthvft — NÃO é o projeto de produção real).
-- Execute este script no SQL Editor do seu projeto Supabase.
-- Idempotente: pode ser executado mais de uma vez sem erro.
--
-- Cobre os dois fluxos usados pelo app:
--  1) Tabelas "clássicas" (profiles/creditos/posts/agendamentos/
--     redes_conectadas), usadas por SupabaseService (Início, Créditos,
--     Piloto, Minha Galeria).
--  2) Fluxo Studio/fal.ai (geracoes_midia + RPC consumir_credito +
--     buckets produtos-originais/midias-geradas), usado por StudioService
--     e pelas Edge Functions em supabase/functions/.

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

-- ---------- Storage: bucket para as mídias geradas (fluxo antigo/fictício) ----------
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

-- ============================================================
-- Fluxo Studio (fal.ai) — usado por StudioService e pelas Edge
-- Functions em supabase/functions/. Ver supabase/functions/README.md.
-- ============================================================

-- ---------- Tabela geracoes_midia ----------
create table if not exists public.geracoes_midia (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  tipo_midia text not null check (tipo_midia in ('banner', 'carrossel', 'video_ugc', 'video_3d')),
  status text not null default 'pendente' check (status in ('pendente', 'processando', 'concluido', 'erro')),
  titulo text,
  foto_original_url text,
  fotos_originais jsonb not null default '[]'::jsonb,
  preview_url text,
  midia_final_url text,
  copies jsonb,
  config jsonb,
  erro text,
  creditos_imagem_gastos int not null default 0,
  creditos_video_gastos int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.geracoes_midia enable row level security;

drop policy if exists "Usuários podem gerenciar as próprias gerações" on public.geracoes_midia;
create policy "Usuários podem gerenciar as próprias gerações"
  on public.geracoes_midia for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ---------- RPC consumir_credito ----------
-- Debita 1 crédito (imagem ou vídeo) de forma atômica a partir da tabela
-- "creditos" já existente. SECURITY DEFINER + revogada de anon/authenticated:
-- só pode ser chamada com a service role key, dentro das Edge Functions.
create or replace function public.consumir_credito(_user_id uuid, _tipo text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  atualizou boolean := false;
begin
  if _tipo = 'imagem' then
    update public.creditos
      set imagens_restantes = imagens_restantes - 1
      where id_usuario = _user_id and imagens_restantes > 0;
    atualizou := found;
  elsif _tipo = 'video' then
    update public.creditos
      set videos_restantes = videos_restantes - 1
      where id_usuario = _user_id and videos_restantes > 0;
    atualizou := found;
  end if;
  return atualizou;
end;
$$;

revoke all on function public.consumir_credito(uuid, text) from public;
revoke all on function public.consumir_credito(uuid, text) from anon, authenticated;

-- ---------- RPC devolver_credito ----------
-- Estorno de 1 crédito quando a geração falha depois de debitada.
create or replace function public.devolver_credito(_user_id uuid, _tipo text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if _tipo = 'imagem' then
    update public.creditos set imagens_restantes = imagens_restantes + 1 where id_usuario = _user_id;
  elsif _tipo = 'video' then
    update public.creditos set videos_restantes = videos_restantes + 1 where id_usuario = _user_id;
  end if;
end;
$$;

revoke all on function public.devolver_credito(uuid, text) from public;
revoke all on function public.devolver_credito(uuid, text) from anon, authenticated;

-- ---------- Storage: buckets do fluxo Studio ----------
insert into storage.buckets (id, name, public)
values ('produtos-originais', 'produtos-originais', false)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public)
values ('midias-geradas', 'midias-geradas', false)
on conflict (id) do nothing;

drop policy if exists "Usuários podem enviar produtos originais" on storage.objects;
create policy "Usuários podem enviar produtos originais"
  on storage.objects for insert
  with check (bucket_id = 'produtos-originais' and auth.uid()::text = (storage.foldername(name))[1]);

drop policy if exists "Usuários podem ler os próprios produtos originais" on storage.objects;
create policy "Usuários podem ler os próprios produtos originais"
  on storage.objects for select
  using (bucket_id = 'produtos-originais' and auth.uid()::text = (storage.foldername(name))[1]);

drop policy if exists "Usuários podem ler as próprias mídias geradas" on storage.objects;
create policy "Usuários podem ler as próprias mídias geradas"
  on storage.objects for select
  using (bucket_id = 'midias-geradas' and auth.uid()::text = (storage.foldername(name))[1]);
