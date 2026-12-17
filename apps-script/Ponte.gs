/**
 * Workspace Paulu's · PONTE com o Google (Apps Script)
 * ---------------------------------------------------------------
 * O portal (GitHub Pages + Supabase) chama esta ponte só para o que mora no Google:
 *   - ler as planilhas dos painéis e corrigir células (admin)
 *   - gravar as respostas dos formulários na planilha (e anexos no Drive)
 *   - ler a Agenda Google (sala de reunião etc.)
 *   - importar um Google Forms para o portal (admin)
 *   - gravar o fechamento diário de refeições na planilha de fechamento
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
    const acoes = { painel: painel_, celula: celula_, responder: responder_, agenda: agenda_, importar: importar_,
      paulinho: paulinho_, paulinhoStatus: paulinhoStatus_, paulinhoRecarregar: paulinhoRecarregar_, fechamento: fechamento_ };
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

// ===================== FECHAMENTO DE REFEIÇÕES =====================
/**
 * A unidade lança quantas refeições serviu; a ponte grava a QTD na planilha de fechamento UMA vez e registra no Supabase.
 * A ponte nunca lê valores da planilha para mostrar a ninguém: só confere se a célula está vazia na hora de gravar.
 * Se qualquer célula daquele dia já estiver preenchida, não grava nada (o número fica só no Work, para controle).
 * Planilha: propriedade do script FECH_PLANILHA_ID (o ID que fica no link, entre /d/ e /edit).
 * Abas: uma por mês, com nome no padrão "DEZEMBRO 2026". Linha 2: "01/12 · ter." etc.; linha 3: QTD | FAT.
 * Cada entrada = uma linha da planilha, achada pelo nome na coluna A.
 *   { r: 'NOME' }             linha com esse nome
 *   { r: 'NOME', vez: 2 }     segunda linha com esse nome (JUSSARA JBS aparece duas vezes)
 *   { abaixo: 'NOME' }        linha sem nome logo abaixo de NOME (janta da Difiorenna, Evasola e Flormel)
 * A ordem das entradas tem que ser a mesma de FECH_ENTRADAS no index.html.
 */
const FECHAMENTO = {
  DIAS_ATRAS: 62,
  MAXIMO: 100000,
  MESES: ['JANEIRO', 'FEVEREIRO', 'MARÇO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO'],
  ENTRADAS: {
    'Atonal': [{ r: 'ATONAL' }],
    'Anatomic': [{ r: 'ANATOMIC' }],
    'Cevasa': [{ r: 'CEVASA ALM' }, { r: 'CEVASA JAN' }, { r: 'CEVASA MAD' }],
    'Cocapec': [{ r: 'COCAPEC' }, { r: 'CREDCOCAPEC' }],
    'Couroquímica': [{ r: 'COURO' }, { r: 'PRIMAVERA' }, { r: 'MARCELA' }, { r: 'COMITE' }, { r: 'JANTA' }],
    'Couroquímica CD': [{ r: 'CD' }],
    'Della Torre': [{ r: 'D.TORRE' }, { r: 'D.TORRE JANTA' }],
    'Democrata': [{ r: 'DEMOCRATA' }, { r: 'FOCAL' }],
    'Difiorenna': [{ r: 'DIFIORENNA' }, { abaixo: 'DIFIORENNA' }],
    'Dikka': [{ r: 'DIKKA' }],
    'Evasola': [{ r: 'EVASOLA' }, { abaixo: 'EVASOLA' }],
    'Ferracini': [{ r: 'FERRACINI' }, { r: 'ARIZONA' }],
    'Flormel': [{ r: 'FLORMEL' }, { abaixo: 'FLORMEL' }],
    'Gelco': [{ r: 'GELCO ALM' }, { r: 'GELCO JANTA' }, { r: 'INCAL ALMOÇO' }, { r: 'INCAL JANTA' }],
    'J Arantes': [{ r: 'CHOK DOCE AL' }],
    'Jussara': [{ r: 'JUSSARA' }, { r: 'JUSSARA JBS', vez: 1 }, { r: 'JUSSARA JAN' }, { r: 'JUSSARA JBS', vez: 2 }],
    'Nino': [{ r: 'NINO' }],
    'Rochfer': [{ r: 'ROCHFER' }],
  },
};

function fechamento_(req, quem) {
  exigirCadastrado_(quem);
  const un = Object.keys(FECHAMENTO.ENTRADAS).filter(u => norm_(u) === norm_(req.unidade))[0];
  if (!un) throw new Error('Esta unidade não tem fechamento de refeições.');
  const ent = FECHAMENTO.ENTRADAS[un];
  const dia = String(req.dia || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) throw new Error('Dia inválido.');
  const fuso = 'America/Sao_Paulo', agora = new Date();
  const hoje = Utilities.formatDate(agora, fuso, 'yyyy-MM-dd');
  const limite = Utilities.formatDate(new Date(agora.getTime() - FECHAMENTO.DIAS_ATRAS * 864e5), fuso, 'yyyy-MM-dd');
  if (dia > hoje) throw new Error('Não dá para lançar um dia que ainda não chegou.');
  if (dia < limite) throw new Error('Esse dia é antigo demais para lançar pelo Work. Fale com o responsável pela planilha.');
  const sem = req.sem === true;
  const itens = sem ? ent.map(() => 0) : (Array.isArray(req.itens) ? req.itens : []).map(Number);
  if (itens.length !== ent.length || itens.some(n => !Number.isInteger(n) || n < 0 || n > FECHAMENTO.MAXIMO)) throw new Error('Quantidades inválidas.');

  const minhas = (sbRpc_(quem, 'ws_minhas_unidades') || []).map(norm_);
  if (minhas.indexOf(norm_(un)) < 0) throw new Error('Você não está cadastrada nesta unidade. Fale com a TI.');
  if (sbGet_(quem, 'ws_fechamentos?unidade=eq.' + encodeURIComponent(un) + '&dia=eq.' + dia + '&select=id').length) throw new Error('Esse dia já foi lançado.');

  const id = PropertiesService.getScriptProperties().getProperty('FECH_PLANILHA_ID');
  if (!id) throw new Error('A planilha de fechamento ainda não foi configurada. Avise a TI.');
  const ss = abrirPlanilha_(id, 'A conta da ponte (TI) não tem acesso à planilha de fechamento. Peça para compartilharem como editora.');

  let ocupado = false;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const alvo = celulasFechamento_(ss, un, dia);
    const atuais = alvo.celulas.map(c => alvo.aba.getRange(c.linha, alvo.coluna).getValue());
    ocupado = atuais.some(v => v !== '' && v !== null);
    if (!ocupado) {
      alvo.celulas.forEach((c, j) => alvo.aba.getRange(c.linha, alvo.coluna).setValue(itens[j]));
      SpreadsheetApp.flush();
    }
  } finally {
    lock.releaseLock();
  }

  const r = UrlFetchApp.fetch(PONTE.SUPABASE_URL + '/rest/v1/ws_fechamentos', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { apikey: PONTE.SUPABASE_KEY, Authorization: 'Bearer ' + quem.token, Prefer: 'return=representation' },
    payload: JSON.stringify({ unidade: un, dia: dia, itens: itens, sem: sem, enviado: !ocupado }) });
  if (r.getResponseCode() >= 300) {
    console.warn('Fechamento gravado na planilha (' + !ocupado + ') mas não registrado no Supabase: ' + r.getContentText().slice(0, 300));
    if (/duplicate|unique|23505/.test(r.getContentText())) throw new Error('Esse dia já foi lançado.');
    throw new Error(ocupado ? 'Não consegui registrar no Work. Tente de novo.' : 'Gravado na planilha, mas não consegui registrar no Work. Avise a TI.');
  }
  return { enviado: !ocupado, ocupado: ocupado, registro: JSON.parse(r.getContentText())[0] };
}

/** Acha a aba do mês, a coluna QTD do dia e a linha de cada entrada da unidade. */
function celulasFechamento_(ss, un, dia) {
  const ano = Number(dia.slice(0, 4)), mes = Number(dia.slice(5, 7)), d = Number(dia.slice(8, 10));
  const nomeAba = FECHAMENTO.MESES[mes - 1] + ' ' + ano;
  const aba = ss.getSheets().filter(s => norm_(s.getName()).replace(/\s+/g, ' ') === norm_(nomeAba))[0];
  if (!aba) throw new Error('A aba "' + nomeAba + '" ainda não foi criada na planilha de fechamento. Avise o responsável.');
  const nLin = aba.getLastRow(), nCol = aba.getLastColumn();
  if (nLin < 4 || nCol < 3) throw new Error('A aba "' + nomeAba + '" está vazia.');
  const tela = aba.getRange(1, 1, nLin, nCol).getDisplayValues();

  // coluna do dia: célula que começa com dd/mm (ex.: "05/01 · ter."), com "QTD" logo abaixo
  const reDia = new RegExp('^0?' + d + '\\s*/\\s*0?' + mes + '(\\D|$)');
  let coluna = 0;
  for (let i = 0; i < Math.min(6, nLin - 1) && !coluna; i++)
    for (let c = 0; c < nCol; c++)
      if (reDia.test(String(tela[i][c]).trim()) && norm_(tela[i + 1][c]) === 'qtd') { coluna = c + 1; break; }
  if (!coluna) throw new Error('Não achei a coluna do dia ' + dia.slice(8, 10) + '/' + dia.slice(5, 7) + ' na aba "' + nomeAba + '".');

  const nomes = tela.map(l => norm_(l[0]));
  const linhaDe = (rotulo, vez) => {
    let achou = 0;
    for (let i = 0; i < nLin; i++) if (nomes[i] === norm_(rotulo) && ++achou === (vez || 1)) return i + 1;
    throw new Error('Não achei a linha "' + rotulo + '"' + (vez > 1 ? ' (' + vez + 'ª)' : '') + ' na aba "' + nomeAba + '".');
  };
  const celulas = FECHAMENTO.ENTRADAS[un].map(e => {
    if (e.abaixo) {
      const l = linhaDe(e.abaixo) + 1;
      if (l > nLin || nomes[l - 1] !== '') throw new Error('A linha abaixo de "' + e.abaixo + '" deveria estar sem nome na aba "' + nomeAba + '".');
      return { linha: l };
    }
    return { linha: linhaDe(e.r, e.vez) };
  });
  return { aba: aba, coluna: coluna, celulas: celulas };
}

/**
 * Rode no editor depois de colar o FECH_PLANILHA_ID: confere se a aba de hoje existe e se acha a célula de cada
 * entrada de todas as unidades. Não grava nada.
 */
function conferirPlanilhaFechamento() {
  const id = PropertiesService.getScriptProperties().getProperty('FECH_PLANILHA_ID');
  if (!id) { Logger.log('Falta a propriedade FECH_PLANILHA_ID (Configurações do projeto > Propriedades do script).'); return; }
  const ss = abrirPlanilha_(id), dia = Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyy-MM-dd');
  Logger.log('Planilha: ' + ss.getName() + ' · dia ' + dia);
  let erros = 0;
  Object.keys(FECHAMENTO.ENTRADAS).forEach(un => {
    try {
      const a = celulasFechamento_(ss, un, dia);
      const col = a.aba.getRange(1, a.coluna).getA1Notation().replace(/\d+/, '');
      Logger.log('OK   ' + un + ': ' + a.celulas.map((c, j) => {
        const e = FECHAMENTO.ENTRADAS[un][j]; return (e.r || 'abaixo de ' + e.abaixo) + ' → ' + col + c.linha; }).join(', '));
    } catch (e) { erros++; Logger.log('ERRO ' + un + ': ' + e.message); }
  });
  Logger.log(erros ? erros + ' unidade(s) com problema.' : 'Tudo certo: todas as unidades acharam suas células.');
}

// ===================== AUXILIARES =====================

// ===================== PAULINHO (assistente com Gemini) =====================
/*
 * A chave do Gemini fica SÓ aqui, em Configurações do projeto > Propriedades do script:
 *   GEMINI_KEY    = chave criada em https://aistudio.google.com/apikey   (obrigatória)
 *   GEMINI_MODELO = opcional (um ou mais, separados por vírgula); padrão: gemini-flash-lite-latest, com gemini-flash-latest de reserva
 * A base de conhecimento e as instruções vêm do Supabase (Administração › Paulinho), lidas com o login da pessoa.
 */
const PAULINHO = { MAX_MENSAGENS: 12, MAX_CARACTERES: 2000, LIMITE_10MIN: 30, MINUTOS_BASE: 30,
  LIMITE_DIA: 1000,   // perguntas por dia somando todo mundo; troque pela propriedade PAULINHO_LIMITE_DIA
  MODELOS: ['gemini-flash-lite-latest', 'gemini-flash-latest'] };   // o lite responde mais rápido; o outro é reserva

/** Só quem está cadastrado e ativo no Work usa o Paulinho. Guarda o "sim" por 5 min (desativar alguém vale em até 5 min). */
function exigirCadastrado_(quem) {
  const cache = CacheService.getScriptCache(), k = 'cad:' + Utilities.base64EncodeWebSafe(quem.email);
  if (cache.get(k)) return;
  if (!sbRpc_(quem, 'ws_perfil')) throw new Error('Seu acesso ao Work não está ativo. Fale com a TI.');
  cache.put(k, '1', 300);
}

function limiteDiaPaulinho_() {
  const n = Number(PropertiesService.getScriptProperties().getProperty('PAULINHO_LIMITE_DIA'));
  return n > 0 ? n : PAULINHO.LIMITE_DIA;
}
function chaveDiaPaulinho_(quando) { return 'pdia_' + Utilities.formatDate(quando || new Date(), Session.getScriptTimeZone(), 'yyyyMMdd'); }

/** Conta mais uma pergunta no dia (todo mundo junto). Recusa se o limite do dia já foi atingido. */
function contarDiaPaulinho_() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) throw new Error('O Paulinho está atendendo muita gente agora. Tente de novo em instantes.');
  try {
    const props = PropertiesService.getScriptProperties(), k = chaveDiaPaulinho_(), usados = Number(props.getProperty(k) || 0);
    if (usados >= limiteDiaPaulinho_()) throw new Error('O Paulinho já respondeu o máximo de perguntas de hoje. Volte amanhã ou fale com a TI.');
    props.setProperty(k, String(usados + 1));
    if (!usados) Object.keys(props.getProperties()).forEach(p => { if (p.indexOf('pdia_') === 0 && p !== k) props.deleteProperty(p); });   // limpa os dias anteriores
  } finally { lock.releaseLock(); }
}

function paulinho_(req, quem) {
  const props = PropertiesService.getScriptProperties();
  const chave = props.getProperty('GEMINI_KEY');
  if (!chave) throw new Error('O Paulinho ainda não foi ligado: falta a chave do Gemini na ponte. Avise a TI.');
  exigirCadastrado_(quem);

  // limite por pessoa (evita abuso e estouro da cota gratuita)
  const cache = CacheService.getScriptCache(), janela = Math.floor(Date.now() / 600000);
  const kLim = 'plim:' + Utilities.base64EncodeWebSafe(quem.email) + ':' + janela, usados = Number(cache.get(kLim) || 0);
  if (usados >= PAULINHO.LIMITE_10MIN) throw new Error('Você fez muitas perguntas seguidas. Espere alguns minutos e tente de novo.');
  cache.put(kLim, String(usados + 1), 660);
  contarDiaPaulinho_();   // limite geral do dia, somando todas as pessoas

  // conversa: só texto, últimas mensagens, começando por quem pergunta
  const conversa = (Array.isArray(req.mensagens) ? req.mensagens : []).slice(-PAULINHO.MAX_MENSAGENS)
    .map(m => ({ role: m && m.papel === 'paulinho' ? 'model' : 'user', parts: [{ text: String((m && m.texto) || '').slice(0, PAULINHO.MAX_CARACTERES) }] }))
    .filter(m => m.parts[0].text.trim());
  while (conversa.length && conversa[0].role !== 'user') conversa.shift();
  if (!conversa.length || conversa[conversa.length - 1].role !== 'user') throw new Error('Escreva sua pergunta.');

  const base = basePaulinho_(quem);
  let eu = {};
  try { eu = sbGet_(quem, 'ws_usuarios?email=eq.' + encodeURIComponent(quem.email) + '&select=nome,unidade')[0] || {}; } catch (e) { /* segue sem */ }
  const fuso = Session.getScriptTimeZone(), agora = new Date();
  const sistema = base.instrucoes +
    '\n\nCONTEXTO DESTA CONVERSA:' +
    '\n- Hoje é ' + ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'][Number(Utilities.formatDate(agora, fuso, 'u')) % 7] +
      ', ' + Utilities.formatDate(agora, fuso, "dd/MM/yyyy 'às' HH:mm") + ' (horário de Brasília).' +
    '\n- Quem pergunta: ' + (eu.nome || nomeDoEmail_(quem.email)) + (eu.unidade ? ' · unidade cadastrada: ' + eu.unidade : ' · unidade não cadastrada') + '.' +
    '\n\nBASE DE CONHECIMENTO (use somente o que está aqui):\n' + base.texto;

  const corpo = {
    systemInstruction: { parts: [{ text: sistema }] },
    contents: conversa,
    generationConfig: { temperature: 0.2, maxOutputTokens: 4096, thinkingConfig: { thinkingLevel: 'low' } },
  };
  const modelos = String(props.getProperty('GEMINI_MODELO') || '').split(',').map(m => m.trim())
    .concat(PAULINHO.MODELOS).filter((m, i, a) => m && a.indexOf(m) === i);
  let ultimo = 'O Paulinho está fora do ar no momento. Tente de novo em instantes.';
  const inicio = Date.now();
  for (let i = 0; i < modelos.length; i++) {
    if (i && Date.now() - inicio > 40000) break;   // não deixa a pessoa esperando demais
    let r;
    try {
      r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(modelos[i]) + ':generateContent', {
        method: 'post', contentType: 'application/json', payload: JSON.stringify(corpo),
        headers: { 'x-goog-api-key': chave }, muteHttpExceptions: true });
    } catch (e) { console.warn('Paulinho: ' + modelos[i] + ' sem resposta: ' + e); ultimo = 'O Paulinho demorou demais para responder. Tente de novo.'; continue; }
    let cod = r.getResponseCode();
    let j = {};
    try { j = JSON.parse(r.getContentText()); } catch (e) { /* resposta estranha */ }
    if (cod === 400 && /thinking/i.test(((j.error || {}).message) || '') && corpo.generationConfig.thinkingConfig) {
      delete corpo.generationConfig.thinkingConfig;   // modelo que não aceita o ajuste de raciocínio
      i--; continue;
    }
    if (cod === 200) {
      const cand = (j.candidates || [])[0] || {};
      const texto = ((cand.content || {}).parts || []).filter(p => p.text && !p.thought).map(p => p.text).join('').trim();
      const uso = j.usageMetadata || {};
      console.log('Paulinho: ' + quem.email + ' · ' + modelos[i] + ' · ' + (Date.now() - inicio) + ' ms · entrada ' + (uso.promptTokenCount || '?') + ' (cache ' + (uso.cachedContentTokenCount || 0) + ') · saída ' + (uso.candidatesTokenCount || '?'));
      if (!texto) {
        if (cand.finishReason === 'SAFETY' || (j.promptFeedback || {}).blockReason) return { texto: 'Não posso ajudar com esse assunto. Posso ajudar com a rotina da unidade, o TecFood e as receitas.' };
        throw new Error('O Paulinho não conseguiu responder agora. Tente reformular a pergunta.');
      }
      return { texto: texto };
    }
    const msg = ((j.error || {}).message || r.getContentText()).slice(0, 300);
    console.warn('Paulinho: Gemini ' + modelos[i] + ' respondeu ' + cod + ': ' + msg);
    if (cod === 400 && /api key|API_KEY/i.test(msg)) throw new Error('A chave do Gemini na ponte é inválida. Avise a TI.');
    if (cod === 403) throw new Error('A chave do Gemini não tem permissão para usar a API. Avise a TI.');
    ultimo = cod === 429 ? 'O Paulinho está atendendo muita gente agora (limite do plano do Gemini). Tente de novo em 1 minuto.'
      : 'O Paulinho está fora do ar no momento (' + cod + '). Tente de novo em instantes.';
    if (cod !== 404 && cod !== 429 && cod < 500) break;   // erro do pedido: não adianta trocar de modelo
  }
  throw new Error(ultimo);
}

/** Instruções + base em texto. Fica no cache; Administração › Paulinho limpa ao salvar. */
function basePaulinho_(quem) {
  const k = 'paulinho:base';
  const guardada = cacheLer_(k);
  if (guardada) return guardada;
  const cfg = {};
  sbGet_(quem, 'ws_config?select=chave,valor&chave=like.paulinho_*').forEach(c => { cfg[c.chave] = c.valor; });
  let itens = [], lote;
  for (let de = 0; de < 20000; de += 1000) {
    lote = sbGet_(quem, 'ws_paulinho?ativo=eq.true&select=categoria,pergunta,resposta,palavras&order=categoria,ordem,id&limit=1000&offset=' + de);
    itens = itens.concat(lote);
    if (lote.length < 1000) break;
  }
  let cat = null;
  const linhas = [];
  itens.forEach(it => {
    if (it.categoria !== cat) { cat = it.categoria; linhas.push('', '## ' + cat); }
    linhas.push('P: ' + String(it.pergunta).trim(), 'R: ' + String(it.resposta).trim() + (it.palavras ? '\n(palavras-chave: ' + it.palavras + ')' : ''));
  });
  const base = {
    instrucoes: (cfg.paulinho_instrucoes || 'Você é o Paulinho, assistente virtual da Paulu\'s. Responda em português do Brasil usando só a base abaixo.').trim(),
    texto: linhas.join('\n').trim() || '(base vazia)',
    itens: itens.length,
  };
  cacheGuardar_(k, base, PAULINHO.MINUTOS_BASE * 60);
  return base;
}

function paulinhoRecarregar_(req, quem) {
  exigirAdmin_(quem);
  CacheService.getScriptCache().remove('paulinho:base');
  return { ok: true };
}

function paulinhoStatus_(req, quem) {
  exigirAdmin_(quem);
  const props = PropertiesService.getScriptProperties();
  const hoje = Number(props.getProperty(chaveDiaPaulinho_()) || 0);
  return { ligado: !!props.getProperty('GEMINI_KEY'), modelo: props.getProperty('GEMINI_MODELO') || PAULINHO.MODELOS[0], perguntasHoje: hoje, limiteDia: limiteDiaPaulinho_() };
}

/** Rode no editor depois de colar a GEMINI_KEY: confere a chave e o modelo com uma pergunta simples. */
function testarPaulinho() {
  const props = PropertiesService.getScriptProperties(), chave = props.getProperty('GEMINI_KEY');
  if (!chave) { Logger.log('Falta a propriedade GEMINI_KEY (Configurações do projeto > Propriedades do script).'); return; }
  [props.getProperty('GEMINI_MODELO')].concat(PAULINHO.MODELOS).filter(Boolean).forEach(m => {
    const t0 = Date.now();
    const r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + m + ':generateContent', {
      method: 'post', contentType: 'application/json', headers: { 'x-goog-api-key': chave }, muteHttpExceptions: true,
      payload: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Responda apenas: Paulinho pronto!' }] }] }) });
    Logger.log(m + ' → ' + r.getResponseCode() + ' em ' + (Date.now() - t0) + ' ms: ' + r.getContentText().slice(0, 300));
  });
}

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
