-- =====================================================================
--  Workspace Paulu's · banco no Supabase
--  Rode este arquivo inteiro no SQL Editor do projeto (uma vez).
--  Depois rode o seed.sql (dados iniciais).
--
--  Perfis:
--    super   → Super Admin: acesso total + configura usuários e grupos
--    admin   → Admin: acesso total, edita o conteúdo do portal
--    usuario → acesso parcial: o que é aberto a todos + grupos + itens liberados
--  Quem não está em ws_usuarios (ou está inativo) não lê nada.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------
create table if not exists ws_usuarios (
  email        text primary key check (email = lower(email) and email like '%@%'),
  nome         text not null default '',
  unidade      text not null default '',
  ativo        boolean not null default true,
  perfil       text not null default 'usuario' check (perfil in ('super', 'admin', 'usuario')),
  grupos       text[] not null default '{}',   -- áreas restritas (ex.: {RH, Gestão})
  calendarios  text[] not null default '{}',   -- vazio = padrão do perfil
  liberar      text[] not null default '{}',   -- itens restritos liberados só para esta pessoa
  ocultar      text[] not null default '{}',   -- itens escondidos desta pessoa
  criado_em    timestamptz not null default now()
);

create table if not exists ws_grupos (
  nome       text primary key,
  descricao  text not null default ''
);

create table if not exists ws_areas (
  id         text primary key,
  nome       text not null,
  icone      text not null default 'pasta',
  descricao  text not null default '',
  acesso     text[] not null default '{}',
  ordem      int not null default 0
);

create table if not exists ws_links (
  id         uuid primary key default gen_random_uuid(),
  area       text not null references ws_areas(id) on update cascade,
  secao      text not null default '',
  titulo     text not null,
  descricao  text not null default '',
  url        text not null default '' check (url ~* '^https?://[^\s''"<>]+$' or (url = '' and not ativo)),
  destaque   text not null default '',          -- '' | 'SIM' | lista de unidades
  acesso     text[] not null default '{}',
  ativo      boolean not null default true,
  icone      text not null default '',
  ordem      int not null default 0,
  criado_em  timestamptz not null default now()
);

create table if not exists ws_paineis (
  id         text primary key default ('p-' || substr(md5(random()::text), 1, 8)),
  titulo     text not null,
  descricao  text not null default '',
  planilha   text not null check (planilha ~* '^https://docs\.google\.com/spreadsheets/'),
  abas       text not null default '',           -- vazio = primeira aba; vários separados por vírgula
  intervalo  text not null default '',
  area       text not null references ws_areas(id) on update cascade,
  icone      text not null default '',
  destaque   text not null default '',
  acesso     text[] not null default '{}',
  editavel   boolean not null default false,
  ativo      boolean not null default true,
  inicio     boolean not null default false,    -- aberto na "Consulta rápida" da página inicial
  ordem      int not null default 0
);

create table if not exists ws_avisos (
  id      uuid primary key default gen_random_uuid(),
  data    date not null default current_date,
  titulo  text not null,
  texto   text not null default '',
  ativo   boolean not null default true,
  ate     date
);

create table if not exists ws_calendarios (
  id         text primary key default ('c-' || substr(md5(random()::text), 1, 8)),
  nome       text not null,
  cor        text not null default '#00906d' check (cor ~* '^#[0-9a-f]{6}$'),
  icone      text not null default 'agenda',
  descricao  text not null default '',
  painel     text not null default '',
  aba        text not null default '',
  acesso     text[] not null default '{}',
  ativo      boolean not null default true,
  ordem      int not null default 99,
  google     text not null default '' check (google = '' or google ~ '^[\w.+%-]+@[\w.-]+$')
);

create table if not exists ws_eventos (
  id           uuid primary key default gen_random_uuid(),
  inicio       date not null,
  fim          date,
  hora         text not null default '',
  titulo       text not null,
  descricao    text not null default '',
  local        text not null default '',
  categoria    text not null default 'Outro',
  unidades     text not null default '',
  ativo        boolean not null default true,
  calendario   text not null default 'geral' references ws_calendarios(id) on update cascade,
  responsavel  text not null default '',
  check (fim is null or fim >= inicio)
);
create index if not exists ws_eventos_datas on ws_eventos (inicio, fim);

create table if not exists ws_aniversariantes (
  id       uuid primary key default gen_random_uuid(),
  nome     text not null,
  dia      int not null check (dia between 1 and 31),
  mes      int not null check (mes between 1 and 12),
  unidade  text not null default '',
  foto     text not null default ''
);

create table if not exists ws_formularios (
  id           text primary key default ('f-' || substr(md5(random()::text), 1, 8)),
  titulo       text not null,
  descricao    text not null default '',
  icone        text not null default 'formulario',
  cor          text not null default '#00906d' check (cor ~* '^#[0-9a-f]{6}$'),
  area         text not null references ws_areas(id) on update cascade,
  secao        text not null default 'Formulários',
  planilha     text not null default '',          -- vazio = aba "Respostas · título" na planilha padrão da ponte
  aba          text not null default '',
  acesso       text[] not null default '{}',
  avisar       text not null default '',
  confirmacao  text not null default '',
  ativo        boolean not null default false,
  destaque     text not null default '',
  origem       text not null default '',
  campos       jsonb not null default '[]'::jsonb
);

create table if not exists ws_preferencias (
  email      text primary key,
  favoritos  text[] not null default '{}',
  envios     jsonb not null default '{}'::jsonb
);

create table if not exists ws_log (
  id      bigserial primary key,
  quando  timestamptz not null default now(),
  email   text,
  tabela  text not null,
  acao    text not null,
  antes   jsonb,
  depois  jsonb
);

-- ---------------------------------------------------------------------
-- Quem sou eu / o que posso ver
-- ---------------------------------------------------------------------
create or replace function ws_email() returns text
language sql stable as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''))
$$;

-- security definer: lê ws_usuarios sem passar pelas políticas (evita recursão)
create or replace function ws_perfil() returns text
language sql stable security definer set search_path = public as $$
  select perfil from ws_usuarios where email = ws_email() and ativo
$$;

create or replace function ws_total() returns boolean
language sql stable as $$ select coalesce(ws_perfil() in ('super', 'admin'), false) $$;

create or replace function ws_super() returns boolean
language sql stable as $$ select coalesce(ws_perfil() = 'super', false) $$;

create or replace function ws_cadastrado() returns boolean
language sql stable as $$ select ws_perfil() is not null $$;

create or replace function ws_meus_grupos() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array(select lower(g) from ws_usuarios u, unnest(u.grupos) g where u.email = ws_email() and u.ativo), '{}')
$$;

create or replace function ws_minhas_excecoes(out liberar text[], out ocultar text[], out calendarios text[])
language sql stable security definer set search_path = public as $$
  select coalesce(u.liberar, '{}'), coalesce(u.ocultar, '{}'), coalesce(u.calendarios, '{}')
  from (select 1) x left join ws_usuarios u on u.email = ws_email() and u.ativo
$$;

-- acesso vazio = todos os cadastrados; com grupos = só quem é de algum deles
create or replace function ws_pode(acesso text[]) returns boolean
language sql stable as $$
  select ws_cadastrado() and (
    ws_total()
    or coalesce(array_length(acesso, 1), 0) = 0
    or exists (select 1 from unnest(acesso) a where lower(a) = any (ws_meus_grupos()))
  )
$$;

create or replace function ws_area_aberta(area_id text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from ws_areas a where a.id = area_id and ws_pode(a.acesso))
$$;

-- regra de um item (atalho = url, painel = 'painel:id', formulário = 'form:id')
create or replace function ws_ve_item(chave text, acesso text[], area_id text) returns boolean
language sql stable as $$
  select case
    when not ws_cadastrado() then false
    when ws_total() then true
    when chave = any ((ws_minhas_excecoes()).liberar) then true
    when chave = any ((ws_minhas_excecoes()).ocultar) then false
    else ws_pode(acesso) and ws_area_aberta(area_id)
  end
$$;

create or replace function ws_ve_calendario(cal_id text, acesso text[]) returns boolean
language sql stable as $$
  select case
    when not ws_cadastrado() then false
    when ws_total() then true
    when coalesce(array_length((ws_minhas_excecoes()).calendarios, 1), 0) > 0 then cal_id = any ((ws_minhas_excecoes()).calendarios)
    else ws_pode(acesso)
  end
$$;

-- área aparece se é aberta para a pessoa ou se tem algum item liberado para ela
create or replace function ws_ve_area(area_id text, acesso text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select ws_cadastrado() and (ws_pode(acesso) or exists (
      select 1 from ws_links l where l.area = area_id and l.url = any ((ws_minhas_excecoes()).liberar)
      union all select 1 from ws_paineis p where p.area = area_id and ('painel:' || p.id) = any ((ws_minhas_excecoes()).liberar)
      union all select 1 from ws_formularios f where f.area = area_id and ('form:' || f.id) = any ((ws_minhas_excecoes()).liberar)))
$$;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table ws_usuarios        enable row level security;
alter table ws_grupos          enable row level security;
alter table ws_areas           enable row level security;
alter table ws_links           enable row level security;
alter table ws_paineis         enable row level security;
alter table ws_avisos          enable row level security;
alter table ws_calendarios     enable row level security;
alter table ws_eventos         enable row level security;
alter table ws_aniversariantes enable row level security;
alter table ws_formularios     enable row level security;
alter table ws_preferencias    enable row level security;
alter table ws_log             enable row level security;

do $$ declare t text; p record; begin
  -- recria as políticas do zero (pode rodar este arquivo de novo sem erro)
  for p in select policyname, tablename from pg_policies where schemaname = 'public' and tablename like 'ws\_%' loop
    execute format('drop policy %I on %I', p.policyname, p.tablename);
  end loop;
end $$;

-- usuários: cada um lê o próprio cadastro; Super Admin lê e edita todos
create policy ws_usuarios_ler on ws_usuarios for select using (email = ws_email() or ws_super());
create policy ws_usuarios_criar on ws_usuarios for insert with check (ws_super());
create policy ws_usuarios_mudar on ws_usuarios for update using (ws_super()) with check (ws_super());
create policy ws_usuarios_apagar on ws_usuarios for delete using (ws_super());

create policy ws_grupos_ler on ws_grupos for select using (ws_cadastrado());
create policy ws_grupos_criar on ws_grupos for insert with check (ws_super());
create policy ws_grupos_mudar on ws_grupos for update using (ws_super()) with check (ws_super());
create policy ws_grupos_apagar on ws_grupos for delete using (ws_super());

create policy ws_areas_ler on ws_areas for select using (ws_ve_area(id, acesso));

create policy ws_links_ler on ws_links for select using ((ativo or ws_total()) and ws_ve_item(url, acesso, area));
create policy ws_paineis_ler on ws_paineis for select using ((ativo or ws_total()) and ws_ve_item('painel:' || id, acesso, area));
create policy ws_formularios_ler on ws_formularios for select using ((ativo or ws_total()) and ws_ve_item('form:' || id, acesso, area));
create policy ws_calendarios_ler on ws_calendarios for select using ((ativo or ws_total()) and ws_ve_calendario(id, acesso));
-- evento só aparece se o calendário dele está visível (a política do calendário vale dentro do exists)
create policy ws_eventos_ler on ws_eventos for select using (
  ws_cadastrado() and (ativo or ws_total()) and exists (select 1 from ws_calendarios c where c.id = ws_eventos.calendario));
create policy ws_avisos_ler on ws_avisos for select using (
  ws_cadastrado() and (ws_total() or (ativo and (ate is null or ate >= current_date))));
create policy ws_aniversariantes_ler on ws_aniversariantes for select using (ws_cadastrado());

-- conteúdo: Admin e Super Admin editam
do $$ declare t text; begin
  foreach t in array array['ws_areas', 'ws_links', 'ws_paineis', 'ws_avisos', 'ws_calendarios', 'ws_eventos', 'ws_aniversariantes', 'ws_formularios'] loop
    execute format('create policy %I on %I for insert with check (ws_total())', t || '_criar', t);
    execute format('create policy %I on %I for update using (ws_total()) with check (ws_total())', t || '_mudar', t);
    execute format('create policy %I on %I for delete using (ws_total())', t || '_apagar', t);
  end loop;
end $$;

-- preferências (Meus atalhos, últimos envios): só a própria linha
create policy ws_pref_ler on ws_preferencias for select using (email = ws_email() and ws_cadastrado());
create policy ws_pref_criar on ws_preferencias for insert with check (email = ws_email() and ws_cadastrado());
create policy ws_pref_mudar on ws_preferencias for update using (email = ws_email()) with check (email = ws_email() and ws_cadastrado());

-- histórico: só o Super Admin lê; ninguém grava direto (só os gatilhos)
create policy ws_log_ler on ws_log for select using (ws_super());

-- ---------------------------------------------------------------------
-- Gatilhos
-- ---------------------------------------------------------------------
-- e-mail sempre minúsculo e sem espaços
create or replace function ws_usuarios_normalizar() returns trigger
language plpgsql as $$ begin
  new.email := lower(trim(new.email));
  return new;
end $$;
drop trigger if exists ws_usuarios_normalizar on ws_usuarios;
create trigger ws_usuarios_normalizar before insert or update on ws_usuarios
  for each row execute function ws_usuarios_normalizar();

-- ninguém tira o próprio Super Admin, se desativa ou se apaga; e sempre sobra pelo menos 1 Super Admin ativo
create or replace function ws_usuarios_proteger() returns trigger
language plpgsql security definer set search_path = public as $$ begin
  if tg_op in ('UPDATE', 'DELETE') and old.email = ws_email() and ws_email() <> '' then
    if tg_op = 'DELETE' then raise exception 'Você não pode excluir o seu próprio cadastro.'; end if;
    if new.perfil <> 'super' or not new.ativo or new.email <> old.email then
      raise exception 'Você não pode tirar o seu próprio Super Admin nem se desativar. Peça para outro Super Admin.';
    end if;
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists ws_usuarios_proteger on ws_usuarios;
create trigger ws_usuarios_proteger before update or delete on ws_usuarios
  for each row execute function ws_usuarios_proteger();

create or replace function ws_usuarios_ultimo_super() returns trigger
language plpgsql security definer set search_path = public as $$ begin
  if not exists (select 1 from ws_usuarios where perfil = 'super' and ativo) then
    raise exception 'O portal precisa de pelo menos um Super Admin ativo.';
  end if;
  return null;
end $$;
drop trigger if exists ws_usuarios_ultimo_super on ws_usuarios;
create constraint trigger ws_usuarios_ultimo_super after update or delete on ws_usuarios
  deferrable initially deferred for each row execute function ws_usuarios_ultimo_super();

-- grupos com nome reservado
create or replace function ws_grupos_validar() returns trigger
language plpgsql as $$ begin
  if lower(trim(new.nome)) in ('ti', 'admin', 'super admin', 'superadmin', 'todos') then
    raise exception 'Esse nome é reservado. Use os perfis (Super Admin / Admin) na aba Usuários.';
  end if;
  new.nome := trim(new.nome);
  return new;
end $$;
drop trigger if exists ws_grupos_validar on ws_grupos;
create trigger ws_grupos_validar before insert or update on ws_grupos
  for each row execute function ws_grupos_validar();

-- histórico de tudo que o admin muda (quem, quando, antes e depois)
create or replace function ws_registrar() returns trigger
language plpgsql security definer set search_path = public as $$ begin
  insert into ws_log (email, tabela, acao, antes, depois)
  values (nullif(ws_email(), ''), tg_table_name, lower(tg_op),
          case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end);
  return null;
end $$;
do $$ declare t text; begin
  foreach t in array array['ws_usuarios', 'ws_grupos', 'ws_areas', 'ws_links', 'ws_paineis', 'ws_avisos', 'ws_calendarios', 'ws_eventos', 'ws_aniversariantes', 'ws_formularios'] loop
    execute format('drop trigger if exists ws_registrar on %I', t);
    execute format('create trigger ws_registrar after insert or update or delete on %I for each row execute function ws_registrar()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Permissões da API (o RLS acima decide linha a linha)
-- ---------------------------------------------------------------------
revoke all on ws_usuarios, ws_grupos, ws_areas, ws_links, ws_paineis, ws_avisos, ws_calendarios,
  ws_eventos, ws_aniversariantes, ws_formularios, ws_preferencias, ws_log from anon;
grant select, insert, update, delete on
  ws_usuarios, ws_grupos, ws_areas, ws_links, ws_paineis, ws_avisos, ws_calendarios,
  ws_eventos, ws_aniversariantes, ws_formularios, ws_preferencias to authenticated;
grant select on ws_log to authenticated;
grant execute on function ws_perfil(), ws_total(), ws_super(), ws_cadastrado() to authenticated;
