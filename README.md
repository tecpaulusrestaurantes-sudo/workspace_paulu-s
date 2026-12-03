# Workspace Paulu's

Portal interno da Paulu's Restaurantes Empresariais — atalhos, painéis, agenda, avisos, aniversariantes e formulários.

- **Site:** `index.html` (um arquivo só), publicado pelo GitHub Pages em **https://internopaulus.com.br**
- **Banco e login:** Supabase (`supabase/schema.sql` + `supabase/seed.sql`), login com a conta Google da empresa
- **Ponte com o Google:** `apps-script/Ponte.gs` — lê as planilhas dos painéis, grava as respostas dos formulários, lê a Agenda Google e importa Google Forms

## Perfis

| Perfil | Acesso |
|---|---|
| Super Admin | Tudo + configura usuários, perfis e grupos |
| Admin | Tudo (edita atalhos, painéis, avisos, agenda, formulários, aniversariantes) |
| Usuário | O que é aberto a todos + áreas dos seus grupos + itens liberados só para ele |

As regras ficam no banco (Row Level Security). Quem não está cadastrado, ou está inativo, não lê nada.

## Configuração

1. **Supabase › SQL Editor:** rode `supabase/schema.sql` e depois `supabase/seed.sql` (só na primeira vez).
2. **Supabase › Authentication › Providers › Google:** ative com o Client ID e o Secret do Google Cloud.
   **URL Configuration:** Site URL `https://internopaulus.com.br`, e em Redirect URLs a mesma URL.
3. **Apps Script (ponte):** crie um projeto, cole `Ponte.gs` e `appsscript.json`, rode `autorizar` uma vez e implante como
   App da Web (Executar como: Eu · Quem pode acessar: Qualquer pessoa). Copie a URL `/exec` para `PONTE_URL` no `index.html`.
4. **GitHub Pages:** Settings › Pages › Deploy from branch `main` / root. O arquivo `CNAME` aponta para o domínio.
5. **DNS de internopaulus.com.br:** registros `A` para 185.199.108.153, 185.199.109.153, 185.199.110.153 e 185.199.111.153
   (e `CNAME` de `www` para `tecpaulusrestaurantes-sudo.github.io`).

## Mudar configurações

No topo do script do `index.html` (bloco `CONFIG`): link do Paulinho, contato da TI e link do app de chamados.
