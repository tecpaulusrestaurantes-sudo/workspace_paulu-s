-- Identificadores de áreas, painéis, formulários e agendas: só letras minúsculas, números e hífen.
-- Fecha o achado 1 do check-up de segurança (código malicioso gravado no identificador por um Admin).
-- O site (index.html) aplica a mesma regra ao carregar os dados.
-- Pode rodar mais de uma vez. Se algum identificador atual estiver fora do formato, nada é alterado
-- e a mensagem de erro lista quais são, para corrigir antes.

create or replace function ws_id_ok(v text) returns boolean
language sql immutable as $$ select v ~ '^[a-z0-9][a-z0-9-]{0,62}$' $$;

create or replace function ws_ids_ok(v text[]) returns boolean
language sql immutable as $$ select coalesce(bool_and(ws_id_ok(x)), true) from unnest(v) x $$;

do $$ declare ruins text; begin
  select string_agg(t || ': ' || quote_literal(id), ', ') into ruins from (
    select 'ws_areas' t, id from ws_areas where not ws_id_ok(id)
    union all select 'ws_paineis', id from ws_paineis where not ws_id_ok(id) or not ws_ids_ok(areas)
    union all select 'ws_formularios', id from ws_formularios where not ws_id_ok(id)
    union all select 'ws_calendarios', id from ws_calendarios where not ws_id_ok(id) or not (painel = '' or ws_id_ok(painel))
  ) x;
  if ruins is not null then
    raise exception 'Identificadores fora do formato (corrija antes de rodar de novo): %', ruins;
  end if;
end $$;

alter table ws_areas       drop constraint if exists ws_areas_id_formato;
alter table ws_paineis     drop constraint if exists ws_paineis_id_formato;
alter table ws_paineis     drop constraint if exists ws_paineis_areas_formato;
alter table ws_formularios drop constraint if exists ws_formularios_id_formato;
alter table ws_calendarios drop constraint if exists ws_calendarios_id_formato;
alter table ws_calendarios drop constraint if exists ws_calendarios_painel_formato;

alter table ws_areas       add constraint ws_areas_id_formato       check (ws_id_ok(id));
alter table ws_paineis     add constraint ws_paineis_id_formato     check (ws_id_ok(id));
alter table ws_paineis     add constraint ws_paineis_areas_formato  check (ws_ids_ok(areas));
alter table ws_formularios add constraint ws_formularios_id_formato check (ws_id_ok(id));
alter table ws_calendarios add constraint ws_calendarios_id_formato check (ws_id_ok(id));
alter table ws_calendarios add constraint ws_calendarios_painel_formato check (painel = '' or ws_id_ok(painel));

-- Atalhos, painéis, formulários e eventos apontam para esses identificadores por chave estrangeira,
-- então herdam o formato sem regra própria.
