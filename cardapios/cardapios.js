/* ===== Cardápios: lê o cardápio do Teknisa, monta a folha A4 e baixa em PDF ou imagem ===== */
const CP_PASSOS = [
  ['Abra o menu do Teknisa', 'No Painel de controle, clique nas três linhas no canto superior esquerdo. Confira se a unidade certa está selecionada.'],
  ['Entre em Elaboração do Cardápio', 'Siga o caminho Planejamento, Cardápio e Elaboração do Cardápio.'],
  ['Escolha unidade, serviço e mês', 'Marque Número de comensais. Em Planejado e Realizado, use Custo Médio Líquido Atual. Depois clique em Confirmar.'],
  ['Clique em Ações', 'Com o cardápio do mês aberto, o botão fica no canto inferior direito da tela.'],
  ['Escolha Compartilhar Cardápio', 'É a última opção da lista de ações.'],
  ['Gere e copie o link', 'Confira a data de expiração, clique em Gerar Link e depois em Copiar Link. Volte aqui e cole no campo do link.']
];
const CP_PADRAO = { id: 'padrao', nome: "Padrão Paulu's", cor: '#00906d', logo: null, horizontal: null, vertical: null };
const CP_CAMPOS = ['unidade', 'servico', 'nutri', 'crn'];
const CP = { d: null, atual: null, semana: null, editando: null, ocupado: false, passo: 0, zoom: false, vez: 0, chave: null, erro: '' };
const cpEl = id => document.getElementById(id);
const cpUnidades = () => [...new Set([D.usuario.unidade].concat(D.usuario.outrasUnidades || []).filter(u => u && !/escrit[óo]rio/i.test(u)))];

/* --- guardar neste navegador (IndexedDB: as imagens dos packs não cabem no localStorage) --- */
function cpBanco(modo, fn) {
  return new Promise((ok, falha) => {
    const a = indexedDB.open('work-cardapios', 1);
    a.onupgradeneeded = () => a.result.createObjectStore('kv');
    a.onerror = () => falha(a.error);
    a.onsuccess = () => {
      const t = a.result.transaction('kv', modo), r = fn(t.objectStore('kv'));
      t.oncomplete = () => { a.result.close(); ok(r.result); };
      t.onerror = t.onabort = () => { a.result.close(); falha(t.error); };
    };
  });
}
async function cpCarregar() {
  const vazio = { recentes: [], correcoes: {}, linhas: {}, packs: [], packAtual: 'padrao', visual: cpSoVisual(CP_PADRAO), formato: 'h', soUteis: false, juntar: false };
  let g = null;
  try { g = await cpBanco('readonly', s => s.get(D.usuario.email || 'eu')); } catch (e) { /* começa do zero */ }
  CP.d = Object.assign(vazio, g || (window.CP_DEMO ? window.CP_DEMO.inicio() : {}));
}
let cpTarefa;
function cpGravar() {
  clearTimeout(cpTarefa);
  cpTarefa = setTimeout(() => cpBanco('readwrite', s => s.put(JSON.parse(JSON.stringify(CP.d)), D.usuario.email || 'eu'))
    .catch(() => { if (!CP.semGuardar) toast('Este navegador não deixa guardar. O que você mudar some ao fechar a página.', 'alerta'); CP.semGuardar = true; }), 400);
}

/* --- telas --- */
function telaCardapios(arg) {
  if (!CP.d) return '<h1>Cardápios</h1><p class="sub">Carregando...</p>';
  if (arg === 'visual') return cpAbas('visual') + cpTelaVisual();
  if (arg === 'abrir' && CP.atual) return cpTelaFolha();
  return cpAbas('inicio') + cpTelaInicio();
}
function cpDepois(arg) {
  if (!CP.d) { cpCarregar().then(() => { if (rota.split(':')[0] === 'cardapios') desenhar(); }); return; }
  if (arg === 'visual') { cpVisual(); cpFolha(); } else if (arg === 'abrir' && CP.atual) { CP.chave = null; cpPainel(); cpFolha(); }
}
const cpAbas = a => `<h1>Cardápios</h1><p class="sub">Cole o link do Teknisa e o cardápio da semana sai pronto para imprimir ou mandar no WhatsApp.</p>
  <div class="adm-tabs"><button class="${a === 'inicio' ? 'ativo' : ''}" onclick="ir('cardapios')">${ic('talheres', 17)} Cardápios</button>
  <button class="${a === 'visual' ? 'ativo' : ''}" onclick="ir('cardapios:visual')">${ic('imagem', 17)} Visual</button></div>`;

function cpTelaInicio() {
  const r = CP.d.recentes;
  return `<div class="cp-inicio">
    <div>
      <form class="bloco" onsubmit="cpLer(event)" novalidate>
        <label class="cp-rot" for="cpLink">Link do cardápio</label>
        <input class="entrada" id="cpLink" placeholder="https://food.teknisa.com/pla/..." autocomplete="off" spellcheck="false" oninput="cpErro('')">
        <p class="cp-erro" id="cpErro" role="alert" hidden></p>
        <button class="botao" id="cpLerBt">${ic('documento', 17)} Ler cardápio</button>
        ${cpAvisoExt()}
      </form>
      <h2>Cardápios recentes</h2>
      ${r.length ? `<div class="cp-lista">${r.map((x, i) => `<button onclick="cpAbrir(${i})"><span class="cp-ic">${ic('talheres', 20)}</span>
        <span><b>${esc(x.unidade || 'Sem unidade')}</b><small>${esc([x.servico, x.cardapio.mes].filter(Boolean).join(' · '))}</small></span>${ic('direita', 17)}</button>`).join('')}</div>`
        : '<p class="sub">Os cardápios que você abrir aparecem aqui.</p>'}
    </div>
    <div class="bloco" id="cpTutorial">${cpTutorial()}</div></div>`;
}
function cpTutorial() {
  const n = CP.passo, p = CP_PASSOS[n];
  return `<div class="cp-tut-cab"><b>Como gerar o link no Teknisa</b><span>Passo ${n + 1} de 6</span></div>
    <div class="cp-passos">${CP_PASSOS.map((q, i) => `<button type="button" class="${i <= n ? 'feito' : ''}" ${i === n ? 'aria-current="step"' : ''} onclick="cpPasso(${i})" aria-label="Passo ${i + 1}: ${esc(q[0])}">${i + 1}</button>`).join('')}</div>
    <div class="cp-quadro"><img src="${CP_IMG['t' + (n + 1)]}" alt="${esc(p[0])}"></div>
    <h3>${esc(p[0])}</h3><p>${esc(p[1])}</p>
    <div class="cp-tut-pe"><button type="button" class="botao sec pq" ${n ? '' : 'style="visibility:hidden"'} onclick="cpPasso(${n - 1})">Voltar</button>
    <button type="button" class="botao sec pq" onclick="cpPasso(${(n + 1) % 6})">${n === 5 ? 'Ver de novo' : 'Próximo passo'}</button></div>`;
}
function cpPasso(n) { CP.passo = n; cpEl('cpTutorial').innerHTML = cpTutorial(); }
function cpErro(m) { const e = cpEl('cpErro'); if (e) { e.textContent = m; e.hidden = !m; } }

const cpPalco = () => '<div class="cp-palco" id="cpPalco"><div class="cp-moldura" id="cpMoldura"></div></div>';
function cpTelaFolha() {
  const a = CP.atual, un = cpUnidades();
  const campo = (k, rot, max) => `<label>${rot}<input class="entrada" id="cp_${k}" maxlength="${max}" autocomplete="off" value="${esc(a[k])}" oninput="cpCampo('${k}', this.value)"></label>`;
  return `<div class="cp-cab"><button class="redondo" onclick="ir('cardapios')" aria-label="Voltar">${ic('esquerda', 18)}</button>
      <div><h1 id="cpTitulo">${esc(a.unidade || 'Cardápio')}</h1><p class="sub">${esc(maiuscula(a.cardapio.mes))} · lido em ${esc(new Date(a.lidoEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))}
        <button class="cp-texto" id="cpAtualizar" onclick="cpAtualizar()">Atualizar do Teknisa</button></p></div>
      <div class="cp-acoes"><button class="botao sec" data-cpsalvar onclick="cpSalvar('png')">${ic('imagem', 17)} Baixar imagem</button>
        <button class="botao" data-cpsalvar onclick="cpSalvar('pdf')">${ic('arquivo', 17)} Baixar PDF</button></div></div>
    <div class="cp-semanas" id="cpSemanas"></div>
    <div class="cp-corpo"><div class="cp-meio"><div class="cp-barra" id="cpBarra"></div>${cpPalco()}
        <p class="cp-aviso" id="cpPequeno" hidden>Com tantas linhas, o texto ficou pequeno para caber em uma página.</p></div>
      <div class="cp-lado">
        <div class="bloco" id="cpNomes"></div>
        <div class="bloco cp-campos"><b class="cp-rot">Dados do cardápio</b>
          <p class="cp-aviso" id="cpConfira" ${a.conferida ? 'hidden' : ''}>O link do Teknisa não informa a unidade. Confira antes de baixar.</p>
          ${un.length > 1 ? `<div class="chips">${un.map((u, i) => `<button class="chip" onclick="cpUnidade(${i})">${esc(u)}</button>`).join('')}</div>` : ''}
          ${campo('unidade', 'Nome que sai no cardápio', 60)}${campo('servico', 'Serviço', 30)}${campo('nutri', 'Nutricionista', 60)}${campo('crn', 'CRN', 20)}</div>
        <div class="bloco"><b class="cp-rot">Linhas do cardápio</b><div class="cp-linhas" id="cpLinhas"></div></div>
      </div></div>`;
}

/* --- ler o link --- */
/* O Teknisa só entrega o cardápio para quem está logado nele, então quem lê é a extensão do Chrome. */
const cpExtensao = () => document.documentElement.dataset.cardapiosExt || '';
const cpCelular = () => /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
function cpAvisoExt() {
  const v = cpExtensao();
  if (v === CP_EXT.versao) return `<p class="cp-ext ok">${ic('check', 16)} <span>Extensão ligada neste navegador.</span></p>`;
  if (cpCelular()) return `<p class="cp-ext">${ic('computador', 18)} <span>Para ler o link do Teknisa, use o Work no computador, pelo Chrome.</span></p>`;
  return `<div class="cp-ext">${ic('alerta', 18)} <span><b>${v ? 'Há uma versão nova da extensão' : 'Falta instalar a extensão'}</b>
    ${v ? 'Baixe e instale de novo para continuar lendo o Teknisa.' : 'É ela que lê o cardápio com o seu login do Teknisa. Precisa instalar só uma vez neste computador.'}
    <button type="button" class="botao sec pq" onclick="cpInstalarExt()">${v ? 'Atualizar extensão' : 'Baixar extensão'}</button></span></div>`;
}
function cpInstalarExt() {
  const borda = /Edg\//.test(navigator.userAgent), end = borda ? 'edge://extensions' : 'chrome://extensions', nova = !!cpExtensao();
  abrirModal(`<div class="modal-cab"><h2>${nova ? 'Atualizar' : 'Instalar'} a extensão</h2><button class="redondo" onclick="fecharModal()" aria-label="Fechar">${ic('fechar', 18)}</button></div>
    <div class="modal-corpo"><ol class="cp-inst">
      <li><b>Baixe o arquivo.</b><a class="botao pq" href="${CP_EXT.url}" download="extensao-cardapios.zip">${ic('arquivo', 16)} Baixar extensão</a></li>
      <li><b>Extraia o arquivo.</b> Nos Downloads, clique nele com o botão direito e escolha <b>Extrair tudo</b>. ${nova ? 'Extraia por cima da pasta antiga.' : 'Guarde a pasta em Documentos e não apague depois: o navegador usa os arquivos dela.'}</li>
      <li><b>Abra a página de extensões.</b> Copie o endereço e cole na barra do navegador:<span class="cp-end"><code>${end}</code><button type="button" class="botao sec pq" onclick="navigator.clipboard.writeText('${end}').then(() => toast('Endereço copiado.', 'check'), () => toast('Não consegui copiar. Digite o endereço.', 'alerta'))">Copiar</button></span></li>
      ${nova ? '<li>Em <b>Cardápios do Work</b>, clique na <b>seta de recarregar</b>.</li>'
        : '<li>Ligue o <b>Modo do desenvolvedor</b>.</li><li>Clique em <b>Carregar sem compactação</b> e escolha a pasta <b>extensao-cardapios</b> que você extraiu.</li>'}
      <li>Volte aqui e clique em <b>Já instalei</b>.</li></ol>
      <p class="cp-nota">A extensão só lê os pratos do mês. Ela não vê nem guarda a sua senha.</p></div>
    <div class="modal-pe"><button class="botao sec" onclick="fecharModal()">Agora não</button><button class="botao" onclick="location.reload()">${ic('check', 16)} Já instalei</button></div>`);
}
async function cpLerLink(link) {
  if (window.CP_DEMO && (!cpExtensao() || /^exemplo-/.test(link))) return window.CP_DEMO.ler(link);
  if (!cpExtensao()) throw new Error('Falta instalar a extensão neste computador. Clique em Baixar extensão.');
  const json = await new Promise((ok, falha) => {
    const id = Date.now() + '-' + Math.random();
    const ouve = ev => {
      const m = ev.data;
      if (ev.source !== window || !m || m.para !== 'cardapios-work' || m.id !== id) return;
      if (m.tipo === 'login') return toast('Entre no Teknisa na aba que abriu. O Work continua sozinho depois.', 'alerta', 15000);
      window.removeEventListener('message', ouve);
      if (m.tipo === 'ok') ok(m.json); else falha(new Error(m.texto));
    };
    window.addEventListener('message', ouve);
    window.postMessage({ para: 'cardapios-ext', acao: 'ler', id, link }, '/');
  });
  try { return Nucleo.interpretar(json); }
  catch (e) { throw new Error(e.message === 'vazio' ? 'Este link não tem nenhum prato cadastrado. Confira o mês e o serviço no Teknisa.' : 'O Teknisa respondeu de um jeito inesperado. Tente de novo em alguns minutos.'); }
}
async function cpBuscar(link) {
  const cardapio = await cpLerLink(link), r = CP.d.recentes;
  const i = r.findIndex(x => x.link === link), un = cpUnidades(), ult = r[0] || {};
  const x = i >= 0 ? r.splice(i, 1)[0] : { link, unidade: un.length === 1 ? un[0] : '', servico: 'Almoço', nutri: ult.nutri || '', crn: ult.crn || '', conferida: false };
  x.cardapio = cardapio; x.lidoEm = new Date().toISOString();
  r.unshift(x); r.length = Math.min(r.length, 24);
  cpGravar();
  return x;
}
async function cpLer(ev) {
  ev.preventDefault();
  if (CP.ocupado) return;
  const v = cpEl('cpLink').value, link = Nucleo.validarLink(v), b = cpEl('cpLerBt');
  if (!link) return cpErro(v.trim() ? 'Este não parece ser um link de cardápio do Teknisa. Copie de novo pelo botão Copiar Link.' : 'Cole aqui o link copiado do Teknisa.');
  CP.ocupado = true; b.disabled = true; b.textContent = 'Lendo o cardápio...';
  try { await cpBuscar(link); CP.ocupado = false; if (rota === 'cardapios') cpAbrir(0); }
  catch (e) { CP.ocupado = false; cpErro(e.message); if (b.isConnected) { b.disabled = false; b.innerHTML = ic('documento', 17) + ' Ler cardápio'; } }
}
async function cpAtualizar() {
  if (CP.ocupado) return;
  const b = cpEl('cpAtualizar'), sem = CP.semana, a = CP.atual;
  CP.ocupado = true; b.textContent = 'Atualizando...';
  try {
    await cpBuscar(a.link);
    toast('Cardápio atualizado com o que está no Teknisa agora.', 'check');
    if (CP.atual === a && rota === 'cardapios:abrir') { if (!a.cardapio.semanas.some(s => s.id === sem)) CP.semana = cpSemanaInicial(a.cardapio); desenhar(false); }
  } catch (e) { toast(e.message, 'alerta'); b.textContent = 'Atualizar do Teknisa'; }
  CP.ocupado = false;
}
function cpSemanaInicial(c) {
  const hoje = isoDia(new Date());
  return (c.semanas.find(s => s.dias[s.dias.length - 1].iso >= hoje) || c.semanas[c.semanas.length - 1]).id;
}
function cpAbrir(i) {
  const x = CP.d.recentes[i]; if (!x) return;
  CP.atual = x; CP.editando = null; CP.zoom = false; CP.semana = cpSemanaInicial(x.cardapio);
  ir('cardapios:abrir');
}

/* --- folha --- */
const cpSemana = () => CP.atual.cardapio.semanas.find(s => s.id === CP.semana);
/* Uma unidade pode ter várias guarnições, saladas...: cada opção é uma linha própria (Guarnição 1, Guarnição 2). */
const cpVaga = (l, d, i) => { const o = l.ordens && d.vagas && d.vagas[l.id] ? [...l.ordens].sort((a, b) => a - b).indexOf(d.vagas[l.id][i]) : -1; return o < 0 ? i : o; };
function cpOpcoes() {
  const c = CP.atual.cardapio;
  return c.linhas.flatMap(l => {
    let usadas = [...new Set(c.semanas.flatMap(s => s.dias.flatMap(d => (d.pratos[l.id] || []).map((_, i) => cpVaga(l, d, i)))))].sort((a, b) => a - b);
    return usadas.map((v, i) => ({ l, vaga: v, chave: l.id + '#' + (i + 1), nome: usadas.length > 1 ? l.nome + ' ' + (i + 1) : l.nome }));
  });
}
const cpVisivel = o => CP.d.linhas[o.chave] ?? CP.d.linhas[o.l.id] ?? o.l.padrao;
const cpLinhas = () => cpOpcoes().filter(cpVisivel);
const cpDias = () => Nucleo.diasVisiveis(cpSemana(), CP.d.formato, CP.d.soUteis);
function cpMontar() {
  const a = CP.atual, s = cpSemana(), dias = cpDias(), c = CP.d.correcoes, grupos = [];
  cpLinhas().forEach(o => {
    const g = CP.d.juntar && grupos.find(x => x.l === o.l);
    if (g) g.vagas.push(o.vaga); else grupos.push({ l: o.l, nome: CP.d.juntar ? o.l.nome : o.nome, vagas: [o.vaga] });
  });
  return { formato: CP.d.formato, unidade: a.unidade.trim(), servico: a.servico.trim(), nutri: a.nutri.trim(), crn: a.crn.trim(),
    semana: s.numero, ano: s.id.slice(0, 4), periodo: Nucleo.periodo(dias), dias: dias.map(d => ({ nome: d.nome, data: d.data })), visual: CP.d.visual,
    linhas: grupos.map(({ l, nome, vagas }) => ({ nome, celulas: dias.map(d => (d.pratos[l.id] || []).filter((_, i) => vagas.includes(cpVaga(l, d, i))).map(cru => (
      { cru, linha: l.id, texto: Nucleo.nomeFinal(cru, l.id, c), marca: Nucleo.abreviado(cru) && !Object.hasOwn(c, cru) }))) }))
      .filter(x => x.celulas.some(y => y.length)) };   // linha sem nenhum prato na semana não ocupa espaço
}
/* A folha vive num shadow DOM: o estilo dela não muda o Work, e o do Work (tema escuro inclusive) não muda ela. */
function cpHost(pai) {
  const h = document.createElement('div'), raiz = h.attachShadow({ mode: 'open' });
  raiz.innerHTML = `<style>:host{all:initial;display:block;color-scheme:light}${CP_FOLHA_CSS}
    .nome[data-cru]{cursor:pointer}.nome[data-cru]:hover{background:#dff0ea}.marca:hover{background:#ffd75e}:focus-visible{outline:3px solid #7cc9b3;outline-offset:2px}</style><div id="f"></div>`;
  pai.append(h);
  return raiz.getElementById('f');
}
let cpAlvo = null;
async function cpFolha() {
  const m = cpEl('cpMoldura'); if (!m) return;
  if (!CP.atual) { if (!CP.d.recentes.length) { m.parentElement.innerHTML = '<p class="sub">Abra um cardápio para ver o visual aplicado na folha.</p>'; return; } CP.atual = CP.d.recentes[0]; }
  if (!cpSemana()) CP.semana = cpSemanaInicial(CP.atual.cardapio);
  if (!cpAlvo || !m.contains(cpAlvo.getRootNode().host)) {
    cpMedidor.disconnect(); cpMedidor.observe(m.parentElement);
    m.replaceChildren(); cpAlvo = cpHost(m); cpAlvo.style.transformOrigin = '0 0';
    cpAlvo.onclick = e => cpEditar(e.target);
    cpAlvo.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); cpEditar(e.target); } };
  }
  const vez = ++CP.vez, f = cpMontar(), alvo = cpAlvo;
  alvo.innerHTML = Folha.html(f, rota === 'cardapios:abrir');
  cpEscala();
  await Folha.pronta(alvo);
  if (vez !== CP.vez || !alvo.isConnected) return;
  const t = alvo.style.transform; alvo.style.transform = 'none';
  const texto = Folha.ajustar(alvo, f.dias.length);
  alvo.style.transform = t;
  if (cpEl('cpPequeno')) cpEl('cpPequeno').hidden = texto >= 9.5;
}
function cpEscala() {
  const p = cpEl('cpPalco'), m = cpEl('cpMoldura'); if (!p || !m || !cpAlvo) return;
  const [w, h] = Folha.MEDIDA[CP.d.formato], e = CP.zoom ? 1 : Math.min(p.clientWidth / w, CP.d.formato === 'v' ? 0.85 : 1);
  m.style.width = Math.floor(w * e) + 'px'; m.style.height = Math.floor(h * e) + 'px';
  cpAlvo.style.transform = `scale(${e})`; cpAlvo.style.width = w + 'px';
}
/* acompanha a janela e também o menu lateral abrindo e fechando */
const cpMedidor = new ResizeObserver(() => cpEscala());

/* --- painel ao lado da folha --- */
function cpPainel() {
  const d = CP.d, s = CP.atual.cardapio.semanas;
  if (!cpSemana()) CP.semana = cpSemanaInicial(CP.atual.cardapio);
  cpEl('cpSemanas').innerHTML = s.map((x, i) => `<button aria-pressed="${x.id === CP.semana}" onclick="cpTrocaSemana(${i})"><b>Semana ${x.numero}</b><small>${esc(Nucleo.periodo(x.dias))}</small></button>`).join('');
  const seg = (sim, fn, t) => `<button class="${sim ? 'sel' : ''}" aria-pressed="${!!sim}" onclick="${fn}">${t}</button>`;
  cpEl('cpBarra').innerHTML = `<div class="seg">${seg(d.formato === 'h', "cpOpcao('formato','h')", 'Horizontal')}${seg(d.formato === 'v', "cpOpcao('formato','v')", 'Vertical')}</div>` +
    (d.formato === 'h' ? `<div class="seg">${seg(!d.soUteis, "cpOpcao('soUteis',false)", 'Semana inteira')}${seg(d.soUteis, "cpOpcao('soUteis',true)", 'Segunda a sexta')}</div>` : '') +
    `<button class="cp-texto" onclick="cpZoom()">${CP.zoom ? 'Ver a folha inteira' : 'Ampliar'}</button>`;
  const ops = cpOpcoes();
  cpEl('cpLinhas').innerHTML = (ops.some(o => o.nome !== o.l.nome) ? `<div class="seg">${seg(!d.juntar, "cpOpcao('juntar',false)", 'Separadas')}${seg(d.juntar, "cpOpcao('juntar',true)", 'Juntas')}</div>` : '') +
    ops.map((o, i) => `<label><input type="checkbox" ${cpVisivel(o) ? 'checked' : ''} onchange="cpLinha(${i}, this)"> ${esc(o.nome)}</label>`).join('');
  cpNomes();
}
function cpRefaz() { cpPainel(); cpFolha(); }
function cpTrocaSemana(i) { CP.semana = CP.atual.cardapio.semanas[i].id; CP.editando = null; cpRefaz(); }
function cpOpcao(k, v) { CP.d[k] = v; cpGravar(); cpRefaz(); }
function cpZoom() { CP.zoom = !CP.zoom; cpPainel(); cpEscala(); }
function cpLinha(i, el) {
  if (!el.checked && cpLinhas().length === 1) { el.checked = true; return toast('O cardápio precisa de pelo menos uma linha.', 'alerta'); }
  CP.d.linhas[cpOpcoes()[i].chave] = el.checked; cpGravar(); cpNomes(); cpFolha();
}
function cpCampo(k, v) {
  const a = CP.atual; a[k] = v; a.conferida = true; cpEl('cpConfira').hidden = true;
  if (k === 'unidade') {
    cpEl('cpTitulo').textContent = v.trim() || 'Cardápio';
    const igual = v.trim() && CP.d.recentes.find(r => r !== a && r.unidade === v);
    if (igual) ['nutri', 'crn'].forEach(c => { if (igual[c]) { a[c] = igual[c]; cpEl('cp_' + c).value = igual[c]; } });
  }
  cpGravar(); cpFolha();
}
function cpUnidade(i) { const u = cpUnidades()[i]; cpEl('cp_unidade').value = u; cpCampo('unidade', u); }

const cpPendentes = () => cpMontar().linhas.flatMap(l => l.celulas.flat()).filter((p, i, t) => p.marca && t.findIndex(q => q.cru === p.cru) === i);
function cpNomes() {
  const pend = cpPendentes(), alvo = CP.editando || pend[0] || null, cx = cpEl('cpNomes');
  cx.classList.toggle('cp-pend', !!alvo && !CP.editando);
  if (!alvo) { CP.chave = null; cx.innerHTML = `<b class="cp-rot">Conferir nomes</b><p class="cp-ok">${ic('check', 17)} Tudo certo nesta semana.</p><p class="cp-nota">Para mudar um nome, clique nele na folha.</p>`; return; }
  const chave = alvo.cru + (CP.editando ? '|e' : '') + '|' + pend.length;
  if (chave === CP.chave && cx.firstChild) return;
  CP.chave = chave;
  const c = CP.d.correcoes[alvo.cru];
  cx.innerHTML = `<b class="cp-rot">Conferir nomes</b><label for="cpNome">${CP.editando ? 'Mudar este nome no cardápio.' : 'Este nome veio abreviado do Teknisa. Complete antes de baixar.' + (pend.length > 1 ? ` Faltam ${pend.length}.` : '')}</label>
    <p class="cp-nota">No Teknisa: ${esc(alvo.cru)}</p>
    <textarea class="entrada" id="cpNome" rows="3" maxlength="120" onkeydown="if(event.key==='Enter'){event.preventDefault();cpNomeOk()}">${esc(c ?? (Nucleo.abreviado(alvo.cru) ? Nucleo.sugerir(alvo.cru) : Nucleo.limpar(alvo.cru, alvo.linha)))}</textarea>
    <div class="cp-dupla"><button class="botao pq" onclick="cpNomeOk()">Confirmar nome</button>${CP.editando ? '<button class="cp-texto" onclick="cpNomeCancela()">Cancelar</button>' : ''}</div>`;
}
function cpNomeOk() {
  const alvo = CP.editando || cpPendentes()[0]; if (!alvo) return;
  const novo = cpEl('cpNome').value.replace(/\s+/g, ' ').trim().toUpperCase();
  if (novo) CP.d.correcoes[alvo.cru] = novo; else delete CP.d.correcoes[alvo.cru];
  CP.editando = null; CP.chave = null; cpGravar(); cpNomes(); cpFolha();
}
function cpNomeCancela() { CP.editando = null; CP.chave = null; cpNomes(); }
function cpEditar(el) {
  const n = el.closest('[data-cru]'); if (!n || rota !== 'cardapios:abrir') return;
  CP.editando = { cru: n.dataset.cru, linha: n.dataset.linha }; cpNomes();
  const t = cpEl('cpNome'); t.focus({ preventScroll: true }); t.select();
  t.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

/* --- baixar --- */
function cpPerguntar(texto, botao) {
  return new Promise(ok => {
    abrirModal(`<div class="modal-corpo"><p>${esc(texto)}</p></div><div class="modal-pe"><button class="botao sec" id="cpNao">Cancelar</button><button class="botao" id="cpSim">${esc(botao)}</button></div>`);
    cpEl('cpNao').onclick = () => { fecharModal(); ok(false); };
    cpEl('cpSim').onclick = () => { fecharModal(); ok(true); };
  });
}
async function cpCanvas(f, vezes) {
  const fora = document.createElement('div');
  fora.style.cssText = 'position:fixed;left:-20000px;top:0'; document.body.append(fora);
  try {
    const alvo = cpHost(fora), [w, h] = Folha.MEDIDA[f.formato];
    alvo.innerHTML = Folha.html(f, false); alvo.style.width = w + 'px';
    await Folha.pronta(alvo); Folha.ajustar(alvo, f.dias.length);
    const xml = new XMLSerializer().serializeToString(alvo.querySelector('.folha'));
    const fontes = CP_FONTES.map(x => `@font-face{font-family:"${x.nome}";font-weight:${x.peso};src:url(${x.url})}`).join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * vezes}" height="${h * vezes}" viewBox="0 0 ${w} ${h}"><style>${(fontes + CP_FOLHA_CSS).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</style><foreignObject width="${w}" height="${h}">${xml}</foreignObject></svg>`;
    const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await img.decode();
    const c = Object.assign(document.createElement('canvas'), { width: w * vezes, height: h * vezes }), g = c.getContext('2d');
    // Na primeira pintura as fontes e fotos de dentro do SVG podem não estar prontas: pinta, espera e pinta de novo.
    for (let i = 0; i < 2; i++) { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0); if (!i) await new Promise(r => setTimeout(r, 250)); }
    return c;
  } finally { fora.remove(); }
}
const cpBlob = (c, tipo, q) => new Promise((ok, falha) => c.toBlob(b => b ? ok(b) : falha(new Error('Não consegui gerar o arquivo neste navegador.')), tipo, q));
/* PDF de uma página A4 com a folha em alta resolução. */
async function cpPdf(c, deitado) {
  const jpg = new Uint8Array(await (await cpBlob(c, 'image/jpeg', 0.94)).arrayBuffer());
  const [W, H] = deitado ? [841.89, 595.28] : [595.28, 841.89], enc = new TextEncoder(), partes = [], pos = [];
  let n = 0;
  const poe = x => { const b = typeof x === 'string' ? enc.encode(x) : x; partes.push(b); n += b.length; };
  const obj = (i, t) => { pos[i] = n; poe(`${i} 0 obj\n${t}`); };
  poe('%PDF-1.4\n%');
  poe(new Uint8Array([226, 227, 207, 211, 10]));
  obj(1, '<</Type/Catalog/Pages 2 0 R>>\nendobj\n');
  obj(2, '<</Type/Pages/Kids[3 0 R]/Count 1>>\nendobj\n');
  obj(3, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Resources<</XObject<</F 4 0 R>>>>/Contents 5 0 R>>\nendobj\n`);
  obj(4, `<</Type/XObject/Subtype/Image/Width ${c.width}/Height ${c.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.length}>>\nstream\n`);
  poe(jpg); poe('\nendstream\nendobj\n');
  const des = `q ${W} 0 0 ${H} 0 0 cm /F Do Q`;
  obj(5, `<</Length ${des.length}>>\nstream\n${des}\nendstream\nendobj\n`);
  const xref = n;
  poe('xref\n0 6\n0000000000 65535 f \n' + [1, 2, 3, 4, 5].map(i => String(pos[i]).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(partes, { type: 'application/pdf' });
}
const cpNomeArq = s => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/\.+$/, '');
function cpBaixar(blob, nome) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: nome });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function cpSalvar(tipo) {
  if (CP.ocupado) return;
  const a = CP.atual;
  if (!a.unidade.trim()) { cpEl('cp_unidade').focus(); return toast('Preencha o nome da unidade antes de baixar.', 'alerta'); }
  if (!a.conferida) { if (!(await cpPerguntar(`Este cardápio é da unidade "${a.unidade.trim()}"?`, 'Sim, é desta unidade'))) return; a.conferida = true; if (cpEl('cpConfira')) cpEl('cpConfira').hidden = true; cpGravar(); }
  const falta = cpPendentes().length;
  if (falta && !(await cpPerguntar(falta === 1 ? 'Ainda há 1 nome abreviado nesta semana. Baixar assim mesmo?' : `Ainda há ${falta} nomes abreviados nesta semana. Baixar assim mesmo?`, 'Baixar assim mesmo'))) return;
  if (CP.ocupado) return;
  const bts = document.querySelectorAll('[data-cpsalvar]');
  CP.ocupado = true; bts.forEach(b => { b.disabled = true; });
  try {
    const f = cpMontar(), c = await cpCanvas(f, tipo === 'pdf' ? 3 : 2);
    const nome = [f.unidade, f.servico, f.ano + ' semana ' + f.semana, f.formato === 'v' ? 'vertical' : 'horizontal'].map(cpNomeArq).filter(Boolean).join(' - ');
    cpBaixar(tipo === 'pdf' ? await cpPdf(c, f.formato === 'h') : await cpBlob(c, 'image/png'), nome + (tipo === 'pdf' ? '.pdf' : '.png'));
    toast((tipo === 'pdf' ? 'PDF baixado' : 'Imagem baixada') + ': ' + nome, 'check');
  } catch (e) { console.error(e); toast('Não consegui gerar o arquivo. Tente pelo Chrome ou Edge atualizado.', 'alerta'); }
  CP.ocupado = false; bts.forEach(b => { b.disabled = false; });
}

/* --- visual e packs --- */
function cpSoVisual(p) { return { cor: Folha.corValida(p.cor), logo: p.logo || null, horizontal: p.horizontal || null, vertical: p.vertical || null }; }
function cpTelaVisual() {
  return `<div class="cp-corpo"><div class="cp-meio"><b class="cp-rot">Como fica na folha</b>${cpPalco()}
      <h2>Packs prontos</h2><div class="cp-packs" id="cpPacks"></div>
      <label class="botao sec cp-arq">${ic('pasta', 17)} Importar pack .zip<input type="file" accept=".zip,application/zip" onchange="cpImportar(this)"></label></div>
    <div class="cp-lado">
      <div class="bloco"><b class="cp-rot">Cor</b><div class="cp-cor"><input type="color" id="cpCor" aria-label="Escolher cor" oninput="cpMuda({cor:this.value})">
        <input class="entrada" id="cpCorTxt" maxlength="7" aria-label="Código da cor" spellcheck="false" oninput="cpCorTexto(this.value)" onblur="this.value=CP.d.visual.cor"></div>
        <p class="cp-aviso" id="cpClara" hidden>Cor muito clara: o texto branco do topo fica difícil de ler.</p></div>
      <div class="bloco"><b class="cp-rot">Foto de fundo</b><div class="cp-mini" id="cpMiniFundo"><img alt=""></div>
        <label class="botao sec pq cp-arq">Trocar foto<input type="file" accept="image/png,image/jpeg,image/webp" onchange="cpTrocar(this, 2400, ['horizontal','vertical'])"></label></div>
      <div class="bloco"><b class="cp-rot">Logo</b><div class="cp-mini logo"><img id="cpMiniLogo" alt="Logo atual"></div>
        <label class="botao sec pq cp-arq">Trocar logo<input type="file" accept="image/png,image/jpeg,image/webp" onchange="cpTrocar(this, 1000, ['logo'])"></label></div>
      <div class="bloco"><b class="cp-rot">Guardar este visual</b><label>Nome do pack<input class="entrada" id="cpPackNome" maxlength="40" placeholder="Ex.: Festa Junina"></label>
        <button class="botao pq" onclick="cpExportar()">Guardar e baixar .zip</button></div>
    </div></div>`;
}
const cpPacks = () => [CP_PADRAO].concat(CP.d.packs);
function cpVisual() {
  const v = CP.d.visual, at = CP.d.packAtual;
  cpEl('cpPacks').innerHTML = cpPacks().map((p, i) => `<div class="cp-pack ${at === p.id ? 'usado' : ''}"><button aria-pressed="${at === p.id}" onclick="cpUsar(${i})">
    <span class="cp-amostra" style="background:${Folha.corValida(p.cor)}"><img alt="" src="${esc(p.horizontal || CP_IMG.fundoH)}"></span><b>${esc(p.nome)}</b></button>
    ${i ? `<button class="cp-texto perigo" onclick="cpRemover(${i})" aria-label="Remover ${esc(p.nome)}">Remover</button>` : ''}</div>`).join('');
  cpEl('cpCor').value = v.cor;
  if (document.activeElement !== cpEl('cpCorTxt')) cpEl('cpCorTxt').value = v.cor;
  const lum = [1, 3, 5].map(k => parseInt(v.cor.slice(k, k + 2), 16) / 255).map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
  cpEl('cpClara').hidden = 1.05 / (lum + 0.05) >= 3;
  cpEl('cpMiniFundo').style.background = v.cor; cpEl('cpMiniFundo').firstChild.src = v.horizontal || CP_IMG.fundoH;
  cpEl('cpMiniLogo').src = v.logo || CP_IMG.logo;
}
function cpAplica() { cpGravar(); if (rota === 'cardapios:visual') { cpVisual(); cpFolha(); } }
function cpUsar(i) { const p = cpPacks()[i]; CP.d.packAtual = p.id; CP.d.visual = cpSoVisual(p); cpAplica(); }
function cpMuda(m) { CP.d.visual = Object.assign({}, CP.d.visual, m); CP.d.packAtual = null; cpAplica(); }
function cpCorTexto(t) { t = t.trim(); const c = t[0] === '#' ? t : '#' + t; if (/^#[0-9a-f]{6}$/i.test(c)) cpMuda({ cor: c.toLowerCase() }); }
async function cpRemover(i) {
  const p = cpPacks()[i];
  if (!(await cpPerguntar(`Remover o pack "${p.nome}"?`, 'Remover'))) return;
  CP.d.packs = CP.d.packs.filter(q => q !== p);
  if (CP.d.packAtual === p.id) { CP.d.packAtual = 'padrao'; CP.d.visual = cpSoVisual(CP_PADRAO); }
  cpAplica();
}
async function cpImagem(arq, max) {
  let b; try { b = await createImageBitmap(arq); } catch (e) { throw new Error('Não consegui abrir esta imagem. Use um arquivo PNG ou JPG.'); }
  const k = Math.min(1, max / Math.max(b.width, b.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(b.width * k)), height: Math.max(1, Math.round(b.height * k)) });
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(b, 0, 0, c.width, c.height);
  return arq.type === 'image/jpeg' ? c.toDataURL('image/jpeg', 0.92) : c.toDataURL('image/png');
}
async function cpTrocar(el, max, campos) {
  const a = el.files[0]; el.value = ''; if (!a) return;
  try { const src = await cpImagem(a, max); cpMuda(Object.fromEntries(campos.map(c => [c, src]))); } catch (e) { toast(e.message, 'alerta'); }
}
function cpInstalar(p) {
  const igual = CP.d.packs.find(q => q.nome.toLowerCase() === p.nome.toLowerCase());
  const novo = Object.assign(cpSoVisual(p), { nome: p.nome, id: igual ? igual.id : 'p' + Date.now() });
  CP.d.packs = igual ? CP.d.packs.map(q => q === igual ? novo : q) : CP.d.packs.concat(novo);
  CP.d.packAtual = novo.id; CP.d.visual = cpSoVisual(novo); cpAplica();
}
/* Pack .zip: pastas logo, background e cor (cor.txt com o código da cor). Mesmo formato do programa. */
const CP_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
const CP_PASTAS = { logo: /^logos?$/, fundo: /^(background|backgrond|backgrounds|fundos?|foto de fundo)$/, cor: /^(cor|cores|color)$/ };
function cpLerPack(bytes) {
  let total = 0, arq;
  try {
    arq = fflate.unzipSync(bytes, { filter: f => {
      const base = f.name.split(/[\\/]/).pop();
      if (!base || base[0] === '.' || /__MACOSX/.test(f.name) || !/\.(png|jpe?g|webp|txt)$/i.test(base)) return false;
      total += f.originalSize; if (f.originalSize > 25 * 1048576 || total > 80 * 1048576) throw new Error('grande');
      return true;
    } });
  } catch (e) { throw new Error(e.message === 'grande' ? 'As imagens deste pack são grandes demais. Use arquivos de até 25 MB.' : 'Não consegui abrir este arquivo. Confira se ele é um .zip.'); }
  const em = (t, re) => Object.keys(arq).filter(n => re.test(n) && n.split(/[\\/]/).slice(0, -1).some(p => CP_PASTAS[t].test(normB(p)))).sort();
  const foto = /\.(png|jpe?g|webp)$/i, blob = n => n ? new Blob([arq[n]], { type: CP_MIME[n.split('.').pop().toLowerCase()] }) : null;
  const logos = em('logo', foto), fundos = em('fundo', foto), cores = em('cor', /\.txt$/i);
  const vert = fundos.find(n => /vert|retrato/i.test(n.split(/[\\/]/).pop())), hor = fundos.find(n => n !== vert);
  const cor = cores.map(n => { const m = /#?\b([0-9a-f]{6}|[0-9a-f]{3})\b/i.exec(fflate.strFromU8(arq[n]).replace(/\0/g, '')); return m && '#' + (m[1].length === 3 ? [...m[1]].map(c => c + c).join('') : m[1]).toLowerCase(); }).find(Boolean) || null;
  if (cores.length && !cor) throw new Error('Não achei o código da cor no arquivo de texto. Escreva só o código, por exemplo #00906d.');
  if (!logos.length && !fundos.length && !cor) throw new Error('Este .zip não tem as pastas do pack. Ele precisa de "logo", "background" e "cor".');
  return { cor, logo: blob(logos[0]), horizontal: blob(hor || vert), vertical: blob(vert || hor) };
}
async function cpImportar(el) {
  const a = el.files[0]; el.value = ''; if (!a) return;
  try {
    if (a.size > 80 * 1048576) throw new Error('Este pack é grande demais. O limite é 80 MB.');
    const p = cpLerPack(new Uint8Array(await a.arrayBuffer())), nome = a.name.replace(/\.zip$/i, '').trim() || 'Pack', im = (b, m) => b ? cpImagem(b, m) : null;
    cpInstalar({ nome, cor: p.cor, logo: await im(p.logo, 1000), horizontal: await im(p.horizontal, 2400), vertical: await im(p.vertical, 2400) });
    toast(`Pack "${nome}" instalado e em uso.`, 'check');
  } catch (e) { toast(e.message, 'alerta'); }
}
function cpExportar() {
  const nome = cpNomeArq(cpEl('cpPackNome').value), v = CP.d.visual, z = {};
  if (!nome) { cpEl('cpPackNome').focus(); return toast('Dê um nome para o pack.', 'alerta'); }
  const por = (cam, src) => { const m = /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(src); if (m) z[cam + '.' + (m[1] === 'jpeg' ? 'jpg' : m[1])] = Uint8Array.from(atob(m[2]), c => c.charCodeAt(0)); };
  por('logo/logo', v.logo || CP_IMG.logo); por('background/horizontal', v.horizontal || CP_IMG.fundoH); por('background/vertical', v.vertical || CP_IMG.fundoV);
  z['cor/cor.txt'] = fflate.strToU8(v.cor + '\r\n');
  cpBaixar(new Blob([fflate.zipSync(z)], { type: 'application/zip' }), nome + '.zip');
  cpInstalar(Object.assign({}, v, { nome })); cpEl('cpPackNome').value = '';
  toast(`Pack "${nome}" guardado.`, 'check');
}
/* ===== fim Cardápios ===== */
