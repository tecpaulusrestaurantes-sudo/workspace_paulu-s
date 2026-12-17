-- Fechamento diário de refeições. Pode rodar mais de uma vez.
-- Cada linha = o que uma unidade lançou num dia. O Work só grava uma vez por unidade e dia (sem alterar depois):
-- correções são feitas direto na planilha de fechamento.
--   itens    = quantidades na ordem das entradas da unidade (ex.: Almoço, Janta)
--   sem      = "não teve refeição" (itens todos 0)
--   enviado  = true quando a ponte gravou na planilha; false quando a célula já estava preenchida
--              (o número fica só no Work, para controle da unidade)

create table if not exists ws_fechamentos (
  id        bigint generated always as identity primary key,
  unidade   text not null,
  dia       date not null,
  itens     int[] not null,
  sem       boolean not null default false,
  enviado   boolean not null default true,
  por       text not null default ws_email(),
  criado_em timestamptz not null default now(),
  constraint ws_fechamentos_unico unique (unidade, dia),
  constraint ws_fechamentos_itens check (cardinality(itens) between 1 and 10 and 0 <= all (itens) and 100000 >= all (itens)),
  constraint ws_fechamentos_unidade check (length(unidade) between 1 and 80)
);
create index if not exists ws_fechamentos_dia on ws_fechamentos (dia);

-- unidades que a pessoa atende: a dela + "também atende" (minúsculas, sem espaços nas pontas)
create or replace function ws_minhas_unidades() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array(
    select distinct lower(trim(x)) from ws_usuarios u,
      unnest(array[u.unidade] || string_to_array(u.outras_unidades, ',')) x
    where u.email = ws_email() and u.ativo and trim(coalesce(x, '')) <> ''), '{}')
$$;
revoke all on function ws_minhas_unidades() from public, anon;
grant execute on function ws_minhas_unidades() to authenticated;

-- dia de hoje no horário de Brasília
create or replace function ws_hoje_br() returns date
language sql stable as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;

alter table ws_fechamentos enable row level security;
drop policy if exists ws_fech_ler on ws_fechamentos;
drop policy if exists ws_fech_criar on ws_fechamentos;
-- ler: a unidade vê os próprios lançamentos; administradores veem todos
create policy ws_fech_ler on ws_fechamentos for select
  using (ws_total() or lower(trim(unidade)) = any (ws_minhas_unidades()));
-- lançar: só para as próprias unidades, em nome próprio, de 62 dias atrás até hoje
create policy ws_fech_criar on ws_fechamentos for insert
  with check (ws_cadastrado() and por = ws_email() and lower(trim(unidade)) = any (ws_minhas_unidades())
    and dia <= ws_hoje_br() and dia >= ws_hoje_br() - 62);
-- sem políticas de update/delete: depois de lançado, ninguém altera pelo Work

revoke all on ws_fechamentos from anon;
revoke update, delete, truncate on ws_fechamentos from authenticated;
grant select, insert on ws_fechamentos to authenticated;

-- O cartão só aparece no Work depois de ligado. Rode a linha abaixo quando a planilha estiver configurada na ponte:
-- insert into ws_config (chave, valor) values ('fechamento_ativo', 'sim') on conflict (chave) do update set valor = 'sim';
