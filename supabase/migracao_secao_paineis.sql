-- Painel pode ficar numa seção da área (junto dos atalhos do mesmo assunto). Pode rodar mais de uma vez.
alter table ws_paineis add column if not exists secao text not null default '';
