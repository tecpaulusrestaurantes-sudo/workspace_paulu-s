/**
 * Workspace Paulu's · PONTE com o Google (Apps Script)
 * ---------------------------------------------------------------
 * O portal (GitHub Pages + Supabase) chama esta ponte só para o que mora no Google:
 *   - ler as planilhas dos painéis e corrigir células (admin)
 *   - gravar as respostas dos formulários na planilha (e anexos no Drive)
 *   - ler a Agenda Google (sala de reunião etc.)
 *   - importar um Google Forms para o portal (admin)
 *
 * Segurança: toda chamada traz o login do Supabase (token). A ponte confere o token no Supabase e
 * lê a configuração (painel, formulário, calendário) USANDO O TOKEN DA PESSOA. Assim as regras de
 * acesso do banco (perfis, grupos, itens liberados) valem aqui também: se a pessoa não pode ver no
 * portal, a ponte também não entrega.
 *
 * Implantar: Implantar > Nova implantação > App da Web
 *   Executar como: Eu (conta da TI)   ·   Quem pode acessar: Qualquer pessoa
 * Depois copie a URL /exec para PONTE_URL no index.html.
 */

const PONTE = {
  SUPABASE_URL: 'https://cxfllpquidhzfhdilzfc.supabase.co',   // igual ao index.html
  SUPABASE_KEY: 'sb_publishable_XyQNGDHmbGUmJHTCNzZvng_wA4WSm-y',   // chave pública (publishable), igual ao index.html
  NOME_SITE: "Workspace Paulu's",
  MINUTOS_CACHE: 10,
  MAX_LINHAS_PAINEL: 3000,
  MAX_ARQUIVO: 8 * 1024 * 1024,
  DIAS_AGENDA_ANTES: 60,
  DIAS_AGENDA_DEPOIS: 180,
};

// ===================== ENTRADA =====================
function doPost(e) {
  const inicio = Date.now();
  let saida, acao = '?', quem = null;
  const marca = 'diag_' + inicio + '_' + Math.random().toString(36).slice(2, 6);
  try {
    const bruto = (e && e.postData && e.postData.contents) || '{}';
    const req = JSON.parse(bruto);
    acao = String(req.acao || '?');
    // diário: anota o início; se a execução morrer sem chegar ao fim, a anotação fica (ver verDiagnostico)
    diario_(marca, { quando: new Date(inicio).toISOString(), acao: acao, id: String(req.id || req.url || '').slice(0, 120), bytes: bruto.length });
    quem = quemEh_(req.token);
    const acoes = { painel: painel_, celula: celula_, responder: responder_, agenda: agenda_, importar: importar_ };
    if (!acoes[acao]) throw new Error('Ação desconhecida.');
    saida = { ok: true, dados: acoes[acao](req, quem) };
  } catch (err) {
    console.warn('Ponte: ' + acao + ' (' + (quem ? quem.email : 'sem login') + ') falhou: ' + (err && err.stack ? err.stack : err));
    saida = { ok: false, erro: String(err && err.message ? err.message : err) };
  }
  let texto;
  try { texto = JSON.stringify(saida); } catch (err) { texto = JSON.stringify({ ok: false, erro: 'Resposta inválida: ' + err }); }
  console.log('Ponte: ' + acao + ' · ' + (quem ? quem.email : '-') + ' · ' + (saida.ok ? 'ok' : 'erro') + ' · ' + (Date.now() - inicio) + ' ms · ' + texto.length + ' bytes');
  try {
    const props = PropertiesService.getScriptProperties();
    if (saida.ok) props.deleteProperty(marca);
    else props.setProperty(marca, JSON.stringify({ quando: new Date(inicio).toISOString(), acao: acao, email: quem ? quem.email : '-', erro: saida.erro, ms: Date.now() - inicio, fim: true }));
  } catch (err) { /* diário é opcional */ }
  return ContentService.createTextOutput(texto).setMimeType(ContentService.MimeType.JSON);
}

function diario_(marca, dados) {
  try { PropertiesService.getScriptProperties().setProperty(marca, JSON.stringify(dados)); } catch (e) { /* opcional */ }
}
/** Rode no editor: mostra as chamadas que falharam (fim:false = morreram sem resposta) e limpa as antigas. */
function verDiagnostico() {
  const props = PropertiesService.getScriptProperties(), todas = props.getProperties(), agora = Date.now();
  const itens = Object.keys(todas).filter(k => k.indexOf('diag_') === 0).sort().map(k => {
    const t = Number(k.split('_')[1]);
    if (agora - t > 7 * 864e5) { props.deleteProperty(k); return null; }
    if (agora - t < 60000) return null;   // ainda pode estar rodando
    const d = JSON.parse(todas[k]); d.fim = !!d.fim; return d;
  }).filter(Boolean);
  Logger.log(itens.length ? itens.map(d => JSON.stringify(d)).join('\n') : 'Nenhuma falha registrada.');
  return itens;
}

function doGet() {
  return ContentService.createTextOutput(JSON.stringify({ ok: true, ponte: PONTE.NOME_SITE }))
    .setMimeType(ContentService.MimeType.JSON);
}

// ===================== SUPABASE =====================
/** Confere o token no Supabase. Devolve { email, token }. Guarda por 5 min para não perguntar toda hora. */
function quemEh_(token) {
  if (!token || typeof token !== 'string' || token.length > 4000) throw new Error('Faça login no portal de novo.');
  const k = 'tk:' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token));
  const cache = CacheService.getScriptCache(), salvo = cache.get(k);
  if (salvo) return { email: salvo, token: token };
  const r = UrlFetchApp.fetch(PONTE.SUPABASE_URL + '/auth/v1/user', {
    headers: { apikey: PONTE.SUPABASE_KEY, Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('Sessão expirada. Atualize a página e entre de novo.');
  const email = String(JSON.parse(r.getContentText()).email || '').toLowerCase();
  if (!email) throw new Error('Conta sem e-mail.');
  cache.put(k, email, 300);
  return { email: email, token: token };
}

/** GET na API do Supabase como a própria pessoa (as políticas do banco decidem o que volta). */
function sbGet_(quem, caminho) {
  const r = UrlFetchApp.fetch(PONTE.SUPABASE_URL + '/rest/v1/' + caminho, {
    headers: { apikey: PONTE.SUPABASE_KEY, Authorization: 'Bearer ' + quem.token, Accept: 'application/json' }, muteHttpExceptions: true });
  if (r.getResponseCode() >= 300) throw new Error('Supabase: ' + r.getContentText().slice(0, 200));
  return JSON.parse(r.getContentText());
}
function sbRpc_(quem, funcao) {
  const r = UrlFetchApp.fetch(PONTE.SUPABASE_URL + '/rest/v1/rpc/' + funcao, {
    method: 'post', contentType: 'application/json', payload: '{}',
    headers: { apikey: PONTE.SUPABASE_KEY, Authorization: 'Bearer ' + quem.token }, muteHttpExceptions: true });
  if (r.getResponseCode() >= 300) throw new Error('Supabase: ' + r.getContentText().slice(0, 200));
  return JSON.parse(r.getContentText());
}
function linhaVisivel_(quem, tabela, id, msg) {
  const l = sbGet_(quem, tabela + '?id=eq.' + encodeURIComponent(id) + '&select=*');
  if (!l.length) throw new Error(msg || 'Não encontrado ou sem acesso.');
  return l[0];
}
function exigirAdmin_(quem) {
  if (sbRpc_(quem, 'ws_total') !== true) throw new Error('Só administradores podem fazer isso.');
}

// ===================== PAINÉIS =====================
function painel_(req, quem) {
  const p = linhaVisivel_(quem, 'ws_paineis', req.id, 'Painel não encontrado ou sem acesso.');
  const k = 'painel:' + p.id + ':' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, p.planilha + '|' + p.abas + '|' + p.intervalo));
  if (req.forcar) CacheService.getScriptCache().remove(k);
  const salvo = cacheLer_(k);
  if (salvo) return salvo;
  const ss = abrirPlanilha_(idDoDrive_(p.planilha));
  const nomes = p.abas ? p.abas.split(',').map(s => s.trim()).filter(String) : [ss.getSheets()[0].getName()];
  const abas = nomes.map(nome => {
    const sh = ss.getSheetByName(nome);
    if (!sh) return { nome: nome, erro: 'Aba "' + nome + '" não encontrada na planilha.' };
    const faixa = p.intervalo ? sh.getRange(p.intervalo) : sh.getDataRange();
    const r0 = faixa.getRow(), c0 = faixa.getColumn();
    const valores = faixa.getDisplayValues().slice(0, PONTE.MAX_LINHAS_PAINEL);
    const usadas = [];
    valores.forEach(l => l.forEach((v, j) => { if (String(v).trim() && usadas.indexOf(j) < 0) usadas.push(j); }));
    usadas.sort((a, b) => a - b);
    const linhas = [];
    valores.forEach((l, i) => {
      const cel = usadas.map(j => String(l[j]).trim());
      if (cel.some(String)) linhas.push({ r: r0 + i, v: cel });
    });
    return { nome: nome, cols: usadas.map(j => c0 + j), linhas: linhas };
  });
  const res = { id: p.id, abas: abas, lidoEm: new Date().toISOString() };
  cacheGuardar_(k, res, 300);
  return res;
}

function celula_(req, quem) {
  exigirAdmin_(quem);
  const p = linhaVisivel_(quem, 'ws_paineis', req.id, 'Painel não encontrado.');
  if (!p.editavel) throw new Error('Este painel não está liberado para edição.');
  const linha = Number(req.r), coluna = Number(req.c);
  if (!(linha >= 1 && coluna >= 1)) throw new Error('Célula inválida.');
  const nomes = p.abas ? p.abas.split(',').map(s => s.trim()) : null;
  const ss = abrirPlanilha_(idDoDrive_(p.planilha));
  const sh = nomes ? (nomes.indexOf(req.aba) >= 0 ? ss.getSheetByName(req.aba) : null) : ss.getSheets()[0];
  if (!sh) throw new Error('Aba inválida.');
  if (p.intervalo) {
    const f = sh.getRange(p.intervalo);
    if (linha < f.getRow() || linha > f.getLastRow() || coluna < f.getColumn() || coluna > f.getLastColumn()) throw new Error('Célula fora do painel.');
  }
  const cel = sh.getRange(linha, coluna);
  if (cel.getFormula()) throw new Error('Esta célula tem fórmula. Edite direto na planilha.');
  const antigo = cel.getValue();
  const texto = String(req.v == null ? '' : req.v).trim();
  let novo = texto;
  if (texto && typeof antigo === 'number') {
    const n = Number(texto.replace(/R\$|%|\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
    if (!isFinite(n)) throw new Error('Esta célula é numérica. Use um número, como 0,150.');
    novo = /%/.test(texto) ? n / 100 : n;
  } else if (texto && antigo instanceof Date) {
    const m = texto.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (!m) throw new Error('Use a data no formato dd/mm/aaaa.');
    novo = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  } else if (/^[=+@-]/.test(texto) && typeof antigo !== 'number') {
    novo = "'" + texto;   // não deixa virar fórmula
  }
  cel.setValue(novo);
  limparCachePainel_(p);
  console.log('Célula alterada por ' + quem.email + ': ' + p.id + ' ' + (req.aba || '') + ' L' + linha + 'C' + coluna);
  return cel.getDisplayValue();
}
function limparCachePainel_(p) {
  CacheService.getScriptCache().remove('painel:' + p.id + ':' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, p.planilha + '|' + p.abas + '|' + p.intervalo)));
}

// ===================== FORMULÁRIOS =====================
/** req.valores: { "<índice do campo>": valor }  (caixas = lista; arquivo = [{nome, tipo, dados(base64)}]) */
function responder_(req, quem) {
  const f = linhaVisivel_(quem, 'ws_formularios', req.id, 'Formulário não encontrado ou sem acesso.');
  const respostas = req.valores || {};
  const valores = [];
  (f.campos || []).forEach((c, i) => {
    if (c.tipo === 'secao' || c.tipo === 'pagina') return;
    let v = respostas[i];
    if (c.tipo === 'arquivo') {
      const arqs = (Array.isArray(v) ? v : []).filter(a => a && a.dados).slice(0, 10);
      if (c.obrig && !arqs.length) throw new Error('Anexe: ' + c.pergunta);
      valores.push({ c: c, arquivos: arqs });
      return;
    }
    if (Array.isArray(v)) v = v.map(String).filter(String).join(', ');
    v = v == null ? '' : String(v).trim().slice(0, 5000);
    if (c.obrig && v === '') throw new Error('Responda: ' + c.pergunta);
    if (v && (c.tipo === 'numero' || c.tipo === 'quantidade') && !isFinite(Number(v.replace(',', '.')))) throw new Error('Número inválido em: ' + c.pergunta);
    if (/^[=+@-]/.test(v) && c.tipo !== 'numero' && c.tipo !== 'quantidade') v = "'" + v;   // texto que parece fórmula
    valores.push({ c: c, v: v });
  });

  const agora = new Date();
  valores.filter(x => x.arquivos).forEach(x => { x.v = x.arquivos.map(a => salvarAnexo_(f, a)).join('\n'); });

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = abaDeRespostas_(f);
    let cab = sh.getLastRow() ? sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(h => String(h).trim()) : [];
    if (!cab.some(String)) cab = [];
    const acha = re => cab.findIndex(h => re.test(norm_(h)));
    let colData = acha(/^(carimbo|timestamp|data\/hora|data e hora)/), colEmail = acha(/^(endereco de e-?mail|e-?mail address|e-?mail)$/);
    if (colData < 0) { cab.push('Data/hora'); colData = cab.length - 1; }
    if (colEmail < 0) { cab.push('E-mail'); colEmail = cab.length - 1; }
    const linha = [];
    linha[colData] = agora; linha[colEmail] = quem.email;
    valores.forEach(x => {
      let col = cab.findIndex(h => norm_(h) === norm_(x.c.pergunta));
      if (col < 0) { cab.push(x.c.pergunta); col = cab.length - 1; }
      linha[col] = x.v;
    });
    for (let i = 0; i < cab.length; i++) if (linha[i] === undefined) linha[i] = '';
    sh.getRange(1, 1, 1, cab.length).setValues([cab]);
    sh.getRange(sh.getLastRow() + 1, 1, 1, cab.length).setValues([linha]);
  } finally {
    lock.releaseLock();
  }

  if (f.avisar) {
    const corpo = valores.filter(x => x.v !== '' && x.v !== '0').map(x => '<tr><td style="padding:4px 10px;color:#5f6763">' + esc_(x.c.pergunta) +
      '</td><td style="padding:4px 10px"><b>' + esc_(x.v).replace(/\n/g, '<br>') + '</b></td></tr>').join('');
    try {
      MailApp.sendEmail({ to: f.avisar, subject: 'Nova resposta: ' + f.titulo, replyTo: quem.email, name: PONTE.NOME_SITE,
        htmlBody: '<div style="font-family:Arial,sans-serif;font-size:14px"><p><b>' + esc_(quem.email) + '</b> respondeu <b>' + esc_(f.titulo) + '</b>.</p>' +
          '<table style="border-collapse:collapse">' + corpo + '</table></div>' });
    } catch (e) { console.warn('Aviso não enviado: ' + e); }
  }
  return { ok: true, quando: agora.toISOString() };
}

/** Sem planilha configurada: grava numa planilha "Respostas" criada pela própria ponte (uma aba por formulário). */
function abaDeRespostas_(f) {
  if (f.planilha) {
    const ss = abrirPlanilha_(idDoDrive_(f.planilha), 'A planilha de respostas deste formulário não está compartilhada com a conta da ponte (TI). Peça para compartilharem como editora.');
    const sh = f.aba ? ss.getSheetByName(f.aba) : ss.getSheets()[0];
    if (!sh) throw new Error('A aba "' + f.aba + '" não existe na planilha de respostas.');
    return sh;
  }
  const props = PropertiesService.getScriptProperties();
  let ss;
  try { ss = podeAbrir_(props.getProperty('PLANILHA_RESPOSTAS')) ? SpreadsheetApp.openById(props.getProperty('PLANILHA_RESPOSTAS')) : null; } catch (e) { ss = null; }
  if (!ss) {
    ss = SpreadsheetApp.create(PONTE.NOME_SITE + ' · Respostas dos formulários');
    props.setProperty('PLANILHA_RESPOSTAS', ss.getId());
  }
  const nome = ('Respostas · ' + f.titulo).replace(/[\[\]*?:\/\\]/g, ' ').slice(0, 90);
  return ss.getSheetByName(nome) || ss.insertSheet(nome);
}

function salvarAnexo_(f, a) {
  const bytes = Utilities.base64Decode(String(a.dados).replace(/^data:[^,]+,/, ''));
  if (bytes.length > PONTE.MAX_ARQUIVO) throw new Error('Arquivo grande demais (máximo 8 MB): ' + a.nome);
  const props = PropertiesService.getScriptProperties();
  let raiz;
  try { raiz = DriveApp.getFolderById(props.getProperty('PASTA_ANEXOS')); } catch (e) {
    raiz = DriveApp.createFolder(PONTE.NOME_SITE + ' - Anexos de formulários');
    try { raiz.setSharing(DriveApp.Access.DOMAIN_WITH_LINK, DriveApp.Permission.VIEW); } catch (e2) { /* política da empresa */ }
    props.setProperty('PASTA_ANEXOS', raiz.getId());
  }
  const it = raiz.getFoldersByName(f.titulo);
  const pasta = it.hasNext() ? it.next() : raiz.createFolder(f.titulo);
  const nome = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH.mm') + ' - ' + String(a.nome || 'arquivo').replace(/[\\\/]/g, '-').slice(0, 80);
  return pasta.createFile(Utilities.newBlob(bytes, a.tipo || 'application/octet-stream', nome)).getUrl();
}

/** Lê um Google Forms (link de edição) e devolve a configuração para o portal gravar no Supabase. */
function importar_(req, quem) {
  exigirAdmin_(quem);
  const m = String(req.url || '').match(/\/forms\/d\/(?!e\/)([\w-]{20,})/);
  if (!m) throw new Error('Cole o link de EDIÇÃO do Google Forms (…/forms/d/…/edit), não o link de resposta.');
  let form;
  if (!podeAbrir_(m[1])) throw new Error('A conta da ponte (TI) não tem acesso a este formulário. Peça para o dono compartilhar como editora.');
  try { form = FormApp.openById(m[1]); } catch (e) { throw new Error('Não consegui abrir o formulário. A conta da ponte precisa ser editora dele.'); }
  const campos = [];
  const add = (pergunta, tipo, obrig, opcoes, ajuda) => campos.push({ pergunta: pergunta, tipo: tipo, obrig: !!obrig, opcoes: opcoes || '', ajuda: ajuda || '' });
  form.getItems().forEach(it => {
    const t = String(it.getType()), titulo = it.getTitle(), ajuda = it.getHelpText();
    const obrig = (() => { try { return it['as' + nomeDoTipo_(t) + 'Item']().isRequired(); } catch (e) { return false; } })();
    if (!titulo && t !== 'PAGE_BREAK') return;
    switch (t) {
      case 'TEXT': add(titulo, /quantidade|qtde|qtd/i.test(titulo) ? 'quantidade' : 'texto', obrig, '', ajuda); break;
      case 'PARAGRAPH_TEXT': add(titulo, 'paragrafo', obrig, '', ajuda); break;
      case 'MULTIPLE_CHOICE': {
        const ops = it.asMultipleChoiceItem().getChoices().map(c => c.getValue());
        add(titulo, ops.length === 2 && ops.map(norm_).join() === 'sim,nao' ? 'simnao' : 'escolha', obrig, ops.join('|'), ajuda); break;
      }
      case 'CHECKBOX': add(titulo, 'caixas', obrig, it.asCheckboxItem().getChoices().map(c => c.getValue()).join('|'), ajuda); break;
      case 'LIST': {
        const ops = it.asListItem().getChoices().map(c => c.getValue());
        if (ops.length && ops.every(o => /^\d+$/.test(String(o).trim()))) add(titulo, 'quantidade', obrig, 'max:' + Math.max.apply(null, ops.map(Number)), ajuda);
        else add(titulo, norm_(titulo) === 'unidade' ? 'unidade' : 'lista', obrig, ops.join('|'), ajuda);
        break;
      }
      case 'DATE': case 'DATETIME': add(titulo, 'data', obrig, '', ajuda); break;
      case 'TIME': case 'DURATION': add(titulo, 'hora', obrig, '', ajuda); break;
      case 'SCALE': { const s = it.asScaleItem(); add(titulo, 'escala', obrig, 'min:' + s.getLowerBound() + '|max:' + s.getUpperBound(), ajuda); break; }
      case 'SECTION_HEADER': add(titulo, 'secao', false, '', ajuda); break;
      case 'PAGE_BREAK': add(titulo || 'Próxima etapa', 'pagina', false, '', ajuda); break;
      case 'FILE_UPLOAD': add(titulo, 'arquivo', obrig, '', ajuda); break;
      case 'GRID': case 'CHECKBOX_GRID': add(titulo, 'paragrafo', obrig, '', (ajuda ? ajuda + ' · ' : '') + 'Pergunta em grade no Google Forms: responda em texto.'); break;
      default: break;
    }
  });
  let planilha = '', aba = '', aviso = '';
  try {
    if (form.getDestinationType() === FormApp.DestinationType.SPREADSHEET) {
      const destino = form.getDestinationId();
      if (!podeAbrir_(destino)) {
        planilha = 'https://docs.google.com/spreadsheets/d/' + destino + '/edit';
        aviso = 'A planilha de respostas deste formulário não está compartilhada com a conta da ponte (TI). Compartilhe como editora antes de ativar o formulário.';
        throw new Error('sem acesso');
      }
      const ss = SpreadsheetApp.openById(destino);
      planilha = ss.getUrl();
      const sh = ss.getSheets().filter(s => { try { return String(s.getFormUrl() || '').indexOf(form.getId()) >= 0; } catch (e) { return false; } })[0];
      aba = sh ? sh.getName() : '';
    }
  } catch (e) { /* sem planilha vinculada */ }
  return { titulo: form.getTitle(), descricao: String(form.getDescription() || '').slice(0, 500), planilha: planilha, aba: aba, aviso: aviso,
           origem: form.getEditUrl(), campos: campos };
}
function nomeDoTipo_(t) {
  return { TEXT: 'Text', PARAGRAPH_TEXT: 'ParagraphText', MULTIPLE_CHOICE: 'MultipleChoice', CHECKBOX: 'Checkbox', LIST: 'List',
           DATE: 'Date', DATETIME: 'DateTime', TIME: 'Time', DURATION: 'Duration', SCALE: 'Scale', GRID: 'Grid', CHECKBOX_GRID: 'CheckboxGrid' }[t] || 'Text';
}

// ===================== AGENDA GOOGLE =====================
/** A conta da ponte precisa ver a agenda (Google Agenda > Outras agendas > inscrever-se na sala). */
function agenda_(req, quem) {
  const cal = linhaVisivel_(quem, 'ws_calendarios', req.id, 'Calendário não encontrado ou sem acesso.');
  if (!cal.google) return { eventos: [], erro: '' };
  const k = 'gcal:' + cal.google, salvo = cacheLer_(k);
  if (salvo) return { eventos: salvo.eventos.map(e => Object.assign(e, { calendario: cal.id })), erro: salvo.erro };
  let r;
  try {
    const agenda = CalendarApp.getCalendarById(cal.google);
    if (!agenda) throw new Error('Agenda não encontrada, ou a conta da ponte não tem acesso a ela.');
    const fuso = Session.getScriptTimeZone(), f = (d, p) => Utilities.formatDate(d, fuso, p);
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    const ini = new Date(hoje.getTime() - PONTE.DIAS_AGENDA_ANTES * 864e5), fim = new Date(hoje.getTime() + PONTE.DIAS_AGENDA_DEPOIS * 864e5);
    const eventos = agenda.getEvents(ini, fim).slice(0, 600).map(e => {
      const diaTodo = e.isAllDayEvent();
      const i = diaTodo ? e.getAllDayStartDate() : e.getStartTime();
      let t = diaTodo ? new Date(e.getAllDayEndDate().getTime() - 864e5) : e.getEndTime();
      if (!diaTodo && f(t, 'HH:mm') === '00:00' && t > i) t = new Date(t.getTime() - 60000);
      const criador = (e.getCreators() || [])[0] || '';
      return {
        inicio: f(i, 'yyyy-MM-dd'), fim: f(t < i ? i : t, 'yyyy-MM-dd'),
        hora: diaTodo ? '' : f(i, 'HH:mm') + '–' + f(e.getEndTime(), 'HH:mm'),
        titulo: String(e.getTitle() || '').trim() || 'Reservado', descricao: limparHtml_(e.getDescription()).slice(0, 400),
        local: String(e.getLocation() || '').slice(0, 150), categoria: 'Reunião', calendario: cal.id, unidades: '',
        responsavel: criador ? nomeDoEmail_(criador) : '',
      };
    });
    r = { eventos: eventos, erro: '' };
  } catch (err) {
    r = { eventos: [], erro: String(err && err.message ? err.message : err) };
  }
  cacheGuardar_(k, r, (r.erro ? 2 : PONTE.MINUTOS_CACHE) * 60);
  return r;
}

// ===================== AUXILIARES =====================
function cacheLer_(k) {
  const s = CacheService.getScriptCache().get(k);
  if (!s) return null;
  try {
    if (s.charAt(0) === 'z') return JSON.parse(Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(s.slice(1)), 'application/x-gzip')).getDataAsString());
    return JSON.parse(s);
  } catch (e) { return null; }
}
function cacheGuardar_(k, obj, segundos) {
  try {
    const json = JSON.stringify(obj);
    const v = json.length < 90000 ? json : 'z' + Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(json, 'application/json')).getBytes());
    if (v.length < 100000) CacheService.getScriptCache().put(k, v, segundos);
  } catch (e) { /* sem cache */ }
}
/**
 * Abre a planilha só depois de conferir o acesso. IMPORTANTE: quando o SpreadsheetApp/FormApp.openById esbarra em
 * falta de permissão, o Google marca a execução como "Falha" mesmo com try/catch, e a web app devolve uma página de
 * erro (no navegador aparece como erro de CORS). Por isso a conferência vem antes, pela API do Drive, que não quebra.
 */
function abrirPlanilha_(id, msg) {
  if (!podeAbrir_(id)) throw new Error(msg || 'A conta da ponte (TI) não tem acesso a esta planilha. Peça para compartilharem como editora.');
  return SpreadsheetApp.openById(id);
}
function podeAbrir_(id) {
  if (!id || !/^[\w-]{20,}$/.test(String(id))) return false;
  const cache = CacheService.getScriptCache(), k = 'acesso:' + id;
  if (cache.get(k) === '1') return true;
  const r = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + id + '?fields=id&supportsAllDrives=true', {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
  const ok = r.getResponseCode() === 200;
  if (ok) cache.put(k, '1', 1800);
  return ok;
}
function idDoDrive_(url) {
  const m = String(url).match(/\/d\/([\w-]{20,})/) || String(url).match(/[?&]id=([\w-]{20,})/);
  if (!m) throw new Error('Link de planilha inválido.');
  return m[1];
}
function limparHtml_(h) {
  return String(h || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\n{3,}/g, '\n\n').trim();
}
function esc_(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }
function norm_(s) { return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase(); }
function nomeDoEmail_(email) {
  const p = String(email).split('@')[0].split(/[._-]/)[0];
  return p ? p.charAt(0).toUpperCase() + p.slice(1) : '';
}

/** Rode uma vez pelo editor para autorizar Planilhas, Drive, Agenda, Forms e e-mail. */
function autorizar() {
  SpreadsheetApp.getActive; DriveApp.getRootFolder(); CalendarApp.getDefaultCalendar(); FormApp.getActiveForm; MailApp.getRemainingDailyQuota();
  UrlFetchApp.fetch(PONTE.SUPABASE_URL + '/auth/v1/health', { headers: { apikey: PONTE.SUPABASE_KEY }, muteHttpExceptions: true });
  console.log('Ponte autorizada.');
}
