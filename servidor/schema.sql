-- ============================================================
-- Diligências RTD · banco de dados (Supabase / PostgreSQL)
-- Cole este arquivo inteiro no SQL Editor do Supabase e clique em Run.
-- Pode ser executado mais de uma vez (é idempotente).
-- ============================================================
create extension if not exists pgcrypto;

-- ---------- funcionários ----------
create table if not exists public.perfis (
  id uuid primary key references auth.users(id) on delete restrict,
  nome text not null default '',
  cpf text not null default '',
  cargo text not null default 'Escrevente autorizado(a)',
  gestor boolean not null default false,
  ativo boolean not null default false,
  criado_em timestamptz not null default now()
);
alter table public.perfis enable row level security;

-- O 1º usuário vira gestor e já fica ativo; os demais aguardam o gestor ativar.
create or replace function public.novo_usuario() returns trigger
language plpgsql security definer set search_path = public as $$
declare primeiro boolean;
begin
  select not exists(select 1 from public.perfis) into primeiro;
  insert into public.perfis(id, nome, cpf, cargo, gestor, ativo)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'nome',''),
          coalesce(new.raw_user_meta_data->>'cpf',''),
          coalesce(nullif(new.raw_user_meta_data->>'cargo',''),'Escrevente autorizado(a)'),
          primeiro, primeiro)
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists trg_novo_usuario on auth.users;
create trigger trg_novo_usuario after insert on auth.users
  for each row execute function public.novo_usuario();

-- Sessão com 2 fatores (aal2) + funcionário ativo
create or replace function public.ok2fa() returns boolean
language sql stable as $$ select coalesce(auth.jwt()->>'aal','') = 'aal2' $$;

create or replace function public.ativo() returns boolean
language sql stable security definer set search_path = public as $$
  select public.ok2fa() and exists(select 1 from public.perfis where id = auth.uid() and ativo)
$$;

create or replace function public.gestor() returns boolean
language sql stable security definer set search_path = public as $$
  select public.ok2fa() and exists(select 1 from public.perfis where id = auth.uid() and ativo and gestor)
$$;

drop policy if exists perfis_ler on public.perfis;
create policy perfis_ler on public.perfis for select
  using (id = auth.uid() or public.ativo());
drop policy if exists perfis_gestor on public.perfis;
create policy perfis_gestor on public.perfis for update
  using (public.gestor()) with check (public.gestor());

-- Ninguém altera o próprio cargo/gestor/ativo; o gestor não se rebaixa sozinho
create or replace function public.protege_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.id = auth.uid() and (new.gestor is distinct from old.gestor or new.ativo is distinct from old.ativo) then
    raise exception 'O gestor não pode alterar o próprio acesso.';
  end if;
  return new;
end $$;
drop trigger if exists trg_protege_perfil on public.perfis;
create trigger trg_protege_perfil before update on public.perfis
  for each row execute function public.protege_perfil();

-- ---------- notificações ----------
create table if not exists public.notas (
  id text primary key,
  protocolo text,
  nome text,
  cidade text,
  status text,
  proxima_data date,
  dados jsonb not null,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid references auth.users(id),
  excluida boolean not null default false
);
create index if not exists notas_status on public.notas(status);
alter table public.notas enable row level security;
drop policy if exists notas_ler on public.notas;
create policy notas_ler on public.notas for select using (public.ativo());
drop policy if exists notas_incluir on public.notas;
create policy notas_incluir on public.notas for insert with check (public.ativo() and atualizado_por = auth.uid());
drop policy if exists notas_alterar on public.notas;
create policy notas_alterar on public.notas for update using (public.ativo()) with check (public.ativo() and atualizado_por = auth.uid());
-- Sem política de DELETE: exclusão é lógica (excluida = true), só pelo gestor.
create or replace function public.protege_nota() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.excluida and not old.excluida and not public.gestor() then
    raise exception 'Somente o gestor exclui notificações.';
  end if;
  if old.excluida and not new.excluida and not public.gestor() then
    raise exception 'Somente o gestor restaura notificações.';
  end if;
  new.atualizado_em := now();
  return new;
end $$;
drop trigger if exists trg_protege_nota on public.notas;
create trigger trg_protege_nota before update on public.notas
  for each row execute function public.protege_nota();

-- ---------- registro de eventos (só acrescenta; encadeado por hash) ----------
create table if not exists public.eventos (
  id bigint generated always as identity primary key,
  nota_id text,
  uid uuid not null default auth.uid(),
  nome text,
  cargo text,
  acao text not null,
  det text,
  em timestamptz not null default now(),
  no_aparelho timestamptz,
  lat double precision,
  lng double precision,
  hash_anterior text,
  hash text
);
create index if not exists eventos_nota on public.eventos(nota_id);
create index if not exists eventos_em on public.eventos(em desc);
alter table public.eventos enable row level security;
drop policy if exists eventos_ler on public.eventos;
create policy eventos_ler on public.eventos for select using (public.ativo());
drop policy if exists eventos_incluir on public.eventos;
create policy eventos_incluir on public.eventos for insert with check (public.ativo() and uid = auth.uid());

create or replace function public.encadeia_evento() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare ant text;
begin
  perform pg_advisory_xact_lock(778899);
  select hash into ant from public.eventos order by id desc limit 1;
  select nome, cargo into new.nome, new.cargo from public.perfis where id = new.uid;
  new.em := now();
  new.hash_anterior := coalesce(ant,'');
  new.hash := encode(digest(new.hash_anterior || '|' || coalesce(new.nota_id,'') || '|' || new.uid::text || '|' ||
              new.acao || '|' || coalesce(new.det,'') || '|' || to_char(new.em at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US') , 'sha256'),'hex');
  return new;
end $$;
drop trigger if exists trg_encadeia on public.eventos;
create trigger trg_encadeia before insert on public.eventos
  for each row execute function public.encadeia_evento();

create or replace function public.bloqueia_alteracao() returns trigger
language plpgsql as $$ begin raise exception 'Registro de eventos não pode ser alterado nem apagado.'; end $$;
drop trigger if exists trg_bloqueia_upd on public.eventos;
create trigger trg_bloqueia_upd before update or delete on public.eventos
  for each row execute function public.bloqueia_alteracao();

-- Confere a cadeia inteira (gestor)
create or replace function public.confere_eventos() returns table(total bigint, quebras bigint)
language plpgsql stable security definer set search_path = public, extensions as $$
declare r record; ant text := ''; t bigint := 0; q bigint := 0; h text;
begin
  if not public.gestor() then raise exception 'Somente o gestor.'; end if;
  for r in select * from public.eventos order by id loop
    t := t + 1;
    h := encode(digest(ant || '|' || coalesce(r.nota_id,'') || '|' || r.uid::text || '|' || r.acao || '|' || coalesce(r.det,'') || '|' ||
         to_char(r.em at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US'),'sha256'),'hex');
    if r.hash_anterior is distinct from ant or r.hash is distinct from h then q := q + 1; end if;
    ant := r.hash;
  end loop;
  return query select t, q;
end $$;

-- ---------- posição da equipe (só durante a rota em serviço) ----------
create table if not exists public.posicoes (
  uid uuid primary key references auth.users(id) default auth.uid(),
  lat double precision not null,
  lng double precision not null,
  acc double precision,
  em timestamptz not null default now(),
  em_rota boolean not null default true
);
alter table public.posicoes enable row level security;
drop policy if exists pos_ler on public.posicoes;
create policy pos_ler on public.posicoes for select using (uid = auth.uid() or public.gestor());
drop policy if exists pos_gravar on public.posicoes;
create policy pos_gravar on public.posicoes for insert with check (public.ativo() and uid = auth.uid());
drop policy if exists pos_atualizar on public.posicoes;
create policy pos_atualizar on public.posicoes for update using (uid = auth.uid()) with check (public.ativo() and uid = auth.uid());

create table if not exists public.trajetos (
  id bigint generated always as identity primary key,
  uid uuid not null references auth.users(id) default auth.uid(),
  lat double precision not null,
  lng double precision not null,
  acc double precision,
  em timestamptz not null default now()
);
create index if not exists trajetos_uid_em on public.trajetos(uid, em desc);
alter table public.trajetos enable row level security;
drop policy if exists traj_ler on public.trajetos;
create policy traj_ler on public.trajetos for select using (uid = auth.uid() or public.gestor());
drop policy if exists traj_gravar on public.trajetos;
create policy traj_gravar on public.trajetos for insert with check (public.ativo() and uid = auth.uid());

-- ---------- rotas calculadas ----------
create table if not exists public.rotas (
  id bigint generated always as identity primary key,
  uid uuid not null references auth.users(id) default auth.uid(),
  data date not null,
  ordem jsonb not null,
  geo jsonb,
  km double precision,
  min double precision,
  criado_em timestamptz not null default now()
);
create index if not exists rotas_data on public.rotas(data desc);
alter table public.rotas enable row level security;
drop policy if exists rotas_ler on public.rotas;
create policy rotas_ler on public.rotas for select using (public.ativo());
drop policy if exists rotas_gravar on public.rotas;
create policy rotas_gravar on public.rotas for insert with check (public.ativo() and uid = auth.uid());

-- ---------- anexos (digitalizações) ----------
insert into storage.buckets (id, name, public) values ('anexos','anexos',false) on conflict (id) do nothing;
drop policy if exists anexos_ler on storage.objects;
create policy anexos_ler on storage.objects for select using (bucket_id = 'anexos' and public.ativo());
drop policy if exists anexos_gravar on storage.objects;
create policy anexos_gravar on storage.objects for insert with check (bucket_id = 'anexos' and public.ativo());

-- ---------- tempo real ----------
do $$ begin
  begin alter publication supabase_realtime add table public.notas; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.eventos; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.posicoes; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.trajetos; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.rotas; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.perfis; exception when duplicate_object then null; end;
end $$;

-- ---------- gestor: redefinir o 2º fator de um funcionário (celular perdido) ----------
create or replace function public.redefinir_2fa(alvo uuid) returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if not public.gestor() then raise exception 'Somente o gestor.'; end if;
  if alvo = auth.uid() then raise exception 'Use outro gestor para redefinir o seu próprio 2º fator.'; end if;
  delete from auth.mfa_factors where user_id = alvo;
  insert into public.eventos(nota_id, uid, acao, det) values (null, auth.uid(), '2º fator redefinido', (select nome from public.perfis where id = alvo));
end $$;
revoke all on function public.redefinir_2fa(uuid) from public, anon;
grant execute on function public.redefinir_2fa(uuid) to authenticated;
