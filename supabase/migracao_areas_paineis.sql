-- Painéis em várias áreas + painel aberto na página da área. Pode rodar mais de uma vez.
alter table ws_paineis add column if not exists areas   text[]  not null default '{}';   -- áreas extras onde o painel também aparece
alter table ws_paineis add column if not exists na_area boolean not null default false;  -- aparece aberto (consulta rápida) na página da área
