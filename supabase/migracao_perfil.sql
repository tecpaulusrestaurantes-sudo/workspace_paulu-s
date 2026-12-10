-- Meu perfil: foto, nome, cargo, aniversário e tema (claro/escuro/automático). Pode rodar mais de uma vez.
alter table ws_usuarios add column if not exists foto        text not null default '';
alter table ws_usuarios add column if not exists foto_google text not null default '';
alter table ws_usuarios add column if not exists cargo       text not null default '';
alter table ws_usuarios add column if not exists aniv_dia    int;
alter table ws_usuarios add column if not exists aniv_mes    int;
alter table ws_usuarios add column if not exists tema        text not null default 'auto';
do $$ begin
  alter table ws_usuarios add constraint ws_usuarios_foto_ok check (foto in ('', 'nenhuma') or (length(foto) <= 90000 and foto ~ '^data:image/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table ws_usuarios add constraint ws_usuarios_foto_google_ok check (foto_google = '' or (length(foto_google) <= 600 and foto_google ~* '^https://[a-z0-9.-]+\.googleusercontent\.com/[^\s''"<>]+$'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table ws_usuarios add constraint ws_usuarios_perfil_ok check (length(cargo) <= 80 and tema in ('auto', 'claro', 'escuro')
    and (aniv_dia is null) = (aniv_mes is null) and (aniv_mes is null or (aniv_mes between 1 and 12 and aniv_dia between 1 and (array[31,29,31,30,31,30,31,31,30,31,30,31])[aniv_mes])));
exception when duplicate_object then null; end $$;

-- a proteção do próprio cadastro só vale para quem é Super Admin (antes bloqueava qualquer pessoa de mexer no próprio cadastro)
create or replace function ws_usuarios_proteger() returns trigger
language plpgsql security definer set search_path = public as $$ begin
  if tg_op in ('UPDATE', 'DELETE') and old.email = ws_email() and ws_email() <> '' then
    if tg_op = 'DELETE' then raise exception 'Você não pode excluir o seu próprio cadastro.'; end if;
    if new.email <> old.email or new.ativo is distinct from old.ativo and not new.ativo
       or (old.perfil = 'super' and new.perfil <> 'super') then
      raise exception 'Você não pode tirar o seu próprio Super Admin nem se desativar. Peça para outro Super Admin.';
    end if;
  end if;
  return coalesce(new, old);
end $$;

-- a própria pessoa salva só estes campos (perfil, grupos, unidade e acessos continuam só com o Super Admin)
create or replace function ws_salvar_perfil(p_nome text, p_cargo text, p_dia int, p_mes int, p_tema text, p_foto text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not ws_cadastrado() then raise exception 'Sem acesso ao portal.'; end if;
  if length(trim(coalesce(p_nome, ''))) < 2 then raise exception 'Escreva o seu nome.'; end if;
  update ws_usuarios set
    nome = left(trim(p_nome), 80),
    cargo = left(trim(coalesce(p_cargo, '')), 80),
    aniv_dia = case when p_dia is null or p_mes is null then null else p_dia end,
    aniv_mes = case when p_dia is null or p_mes is null then null else p_mes end,
    tema = coalesce(nullif(p_tema, ''), tema),
    foto = coalesce(p_foto, foto)
  where email = ws_email();
end $$;

-- guarda a foto da conta Google (o portal usa quando a pessoa não enviou outra)
create or replace function ws_foto_google(p_url text) returns void
language sql security definer set search_path = public as $$
  update ws_usuarios set foto_google = coalesce(p_url, '')
  where email = ws_email() and ws_cadastrado() and foto_google is distinct from coalesce(p_url, '');
$$;

-- aniversários que as pessoas cadastraram no próprio perfil (só dia e mês)
create or replace function ws_aniversarios_equipe() returns table (nome text, dia int, mes int, unidade text, foto text)
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(trim(u.nome), ''), initcap(split_part(split_part(u.email, '@', 1), '.', 1))),
         u.aniv_dia, u.aniv_mes, u.unidade,
         case when u.foto like 'data:%' then u.foto when u.foto = '' then u.foto_google else '' end
  from ws_usuarios u
  where ws_cadastrado() and u.ativo and u.aniv_dia is not null and u.aniv_mes is not null;
$$;

revoke all on function ws_salvar_perfil(text, text, int, int, text, text), ws_foto_google(text), ws_aniversarios_equipe() from public, anon;
grant execute on function ws_salvar_perfil(text, text, int, int, text, text), ws_foto_google(text), ws_aniversarios_equipe() to authenticated;
