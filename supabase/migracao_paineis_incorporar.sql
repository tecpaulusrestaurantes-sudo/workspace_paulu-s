-- Painéis que mostram uma página do Google incorporada (Looker Studio, Documentos, Apresentações, Planilhas, Drive).
-- Pode rodar mais de uma vez.
alter table ws_paineis add column if not exists incorporado boolean not null default false;
do $$ declare c text; begin
  for c in select conname from pg_constraint
           where conrelid = 'ws_paineis'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%planilha%' loop
    execute format('alter table ws_paineis drop constraint %I', c);
  end loop;
end $$;
alter table ws_paineis add constraint ws_paineis_link_google
  check (planilha ~* '^https://(docs|drive|lookerstudio|datastudio)\.google\.com/[^\s''"<>]+$');
