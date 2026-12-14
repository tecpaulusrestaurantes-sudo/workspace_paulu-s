-- Pessoas que atendem mais de uma unidade (ex.: nutricionista do Democrata que também cuida da Flormel). Pode rodar mais de uma vez.
alter table ws_usuarios add column if not exists outras_unidades text not null default '';   -- nomes separados por vírgula

-- confirmações de aviso: quem atende a unidade do aviso também entra na lista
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
    where u.ativo and (ws_aviso_para(v_unid, u.unidade)
      or exists (select 1 from unnest(string_to_array(u.outras_unidades, ',')) x where trim(x) <> '' and ws_aviso_para(v_unid, x)))
    order by l.lido_em is not null, coalesce(nullif(trim(u.nome), ''), u.email);
end $$;
revoke all on function ws_ciencia_aviso(uuid) from public, anon;
grant execute on function ws_ciencia_aviso(uuid) to authenticated;
