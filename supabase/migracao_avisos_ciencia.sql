-- Avisos com "Li e estou ciente" + aviso só para algumas unidades. Pode rodar mais de uma vez.
alter table ws_avisos add column if not exists exige_ciencia boolean not null default false;
alter table ws_avisos add column if not exists unidades text not null default '';   -- vazio = todas; senão nomes separados por vírgula

create table if not exists ws_avisos_leitura (
  aviso   uuid not null references ws_avisos(id) on delete cascade,
  email   text not null,
  lido_em timestamptz not null default now(),
  primary key (aviso, email)
);
alter table ws_avisos_leitura enable row level security;
drop policy if exists ws_leitura_ler on ws_avisos_leitura;
drop policy if exists ws_leitura_criar on ws_avisos_leitura;
create policy ws_leitura_ler on ws_avisos_leitura for select using (email = ws_email() or ws_total());
create policy ws_leitura_criar on ws_avisos_leitura for insert with check (
  email = ws_email() and ws_cadastrado()
  and exists (select 1 from ws_avisos a where a.id = aviso and a.ativo and a.exige_ciencia));
revoke all on ws_avisos_leitura from anon;
grant select, insert on ws_avisos_leitura to authenticated;

-- a pessoa está entre os destinatários do aviso? (unidades vazias = todos)
create or replace function ws_aviso_para(p_unidades text, p_unidade text) returns boolean
language sql immutable as $$
  select coalesce(trim(p_unidades), '') = '' or lower(trim(p_unidades)) in ('sim', 'todas', 'todos')
      or exists (select 1 from unnest(string_to_array(p_unidades, ',')) u
                 where lower(trim(u)) = lower(trim(coalesce(p_unidade, ''))) and trim(u) <> '');
$$;

-- quem já confirmou e quem falta (só administração)
create or replace function ws_ciencia_aviso(p_aviso uuid)
returns table (nome text, email text, unidade text, lido_em timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare v_unid text;
begin
  if not ws_total() then raise exception 'Só administradores podem ver as confirmações.'; end if;
  select a.unidades into v_unid from ws_avisos a where a.id = p_aviso;
  return query
    select coalesce(nullif(trim(u.nome), ''), u.email), u.email, u.unidade, l.lido_em
    from ws_usuarios u
    left join ws_avisos_leitura l on l.aviso = p_aviso and l.email = u.email
    where u.ativo and ws_aviso_para(v_unid, u.unidade)
    order by l.lido_em is not null, coalesce(nullif(trim(u.nome), ''), u.email);
end $$;
revoke all on function ws_ciencia_aviso(uuid) from public, anon;
grant execute on function ws_ciencia_aviso(uuid) to authenticated;
