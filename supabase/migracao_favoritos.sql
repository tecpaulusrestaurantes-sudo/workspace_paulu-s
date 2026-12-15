-- "Meus atalhos" (ws_preferencias.favoritos): no máximo 30 itens, e cada um só pode ser
--   o link de um atalho (http/https, sem aspas nem < >), painel:<id>, form:<id> ou manutencao.
-- Fecha o achado 7 do check-up de segurança (a lista aceitava qualquer texto).
-- Pode rodar mais de uma vez. Itens fora do formato que já estiverem gravados são retirados
-- (o site nunca os mostrava); quem tiver mais de 30 fica com os 30 primeiros.

create or replace function ws_favorito_ok(v text) returns boolean
language sql immutable as $$
  select length(v) <= 2000 and (
    v ~* '^https?://[^\s''"<>]+$'
    or v ~ '^(painel|form):[a-z0-9][a-z0-9-]{0,62}$'
    or v = 'manutencao')
$$;

create or replace function ws_favoritos_ok(v text[]) returns boolean
language sql immutable as $$
  select coalesce(array_length(v, 1), 0) <= 30 and coalesce(bool_and(ws_favorito_ok(x)), true) from unnest(v) x
$$;

update ws_preferencias p
   set favoritos = coalesce((select array_agg(x order by i) from (
                               select x, i from unnest(p.favoritos) with ordinality u(x, i)
                                where ws_favorito_ok(x) order by i limit 30) bons), '{}')
 where not ws_favoritos_ok(p.favoritos);

alter table ws_preferencias drop constraint if exists ws_preferencias_favoritos_formato;
alter table ws_preferencias add constraint ws_preferencias_favoritos_formato check (ws_favoritos_ok(favoritos));
