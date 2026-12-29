// Transforma a resposta do Teknisa em semanas, linhas e pratos prontos para o cardápio.
(function (raiz) {
  'use strict';

  const DIAS = ['SEGUNDA', 'TERÇA', 'QUARTA', 'QUINTA', 'SEXTA', 'SÁBADO', 'DOMINGO'];
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

  const semAcento = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  // Palavras que o Teknisa grava sem acento.
  const ACENTOS = {};
  ('FEIJÃO SUÍNO SUÍNA SUÍNOS SUÍNAS SUÍÇO SUÍÇA FILÉ FILÉS LIMÃO MAÇÃ MAMÃO MELÃO PÊSSEGO MARACUJÁ AÇAÍ CAQUI ' +
   'MACARRÃO PURÊ SUFLÊ FRICASSÊ RÚCULA AGRIÃO ALMEIRÃO CHICÓRIA MANJERICÃO PIMENTÃO JILÓ GRÃO GRÃOS PÃO PÃES ' +
   'ÓLEO MOÍDA MOÍDO MOÍDAS MOÍDOS HAMBÚRGUER ALMÔNDEGA ALMÔNDEGAS PAÇOCA AÇUCARADA AÇÚCAR SACOLÉ SACHÊ SALPICÃO SALADÃO CABOTIÁ ' +
   'VERÃO CAFÉ CHÁ PATÊ ROSÉ DORÊ CAÇAROLA LINGUIÇA CALABRESA FEIJÕES CAMARÃO SALMÃO TILÁPIA ESTROGONOFE GUARNIÇÃO ' +
   'MAÇÃS LIMÕES MEDALHÃO MEDALHÕES PERNIL SALSÃO BRÓCOLIS ACÉM MÚSCULO COLCHÃO CORAÇÃO CROCANTE JARDINEIRA PARMIGIANA ' +
   'ESPANHOLA ITALIANA CHINÊS JAPONÊS FEIJÃOZINHO AÇAFRÃO ORÉGANO GERGELIM BAIÃO TUTU VIRADO PIRÃO ACARAJÉ VATAPÁ ' +
   'FUBÁ CURAU PAMONHA CANJICA PUDIM MOUSSE PAVÊ BRIGADEIRO BEIJINHO ROMÃ ABACAXI CREPIOCA PANQUECA NHOQUE HORTELÃ ' +
   'CAMPONÊS CAMPONESA ESTAÇÃO TROPICAL TRÊS ÁRABE CEREAIS PORTUGUÊS')
    .split(' ').forEach((p) => { const s = semAcento(p); if (s !== p) ACENTOS[s] = p; });
  Object.assign(ACENTOS, { SOUFLE: 'SUFLÊ', CAESER: 'CAESAR', FRUTI: 'FRUTTI' });

  const FRASES = [
    [/\bA (MILANESA|PARMEGIANA|CUBANA|FRANCESA|ITALIANA|GREGA|BOLONHESA|PORTUGUESA|ESPANHOLA|MINEIRA|CAMPONESA|JARDINEIRA|VINAGRETE|DOR[EÊ])(?![A-ZÀ-Ü])/g, 'À $1'],
    [/\bA MODA\b/g, 'À MODA']
  ];

  // Abreviações que aparecem quando o nome não coube no Teknisa.
  const ABREVIADAS = { PRE: 'PRESUNTO', PRES: 'PRESUNTO', QUEI: 'QUEIJO', QJO: 'QUEIJO', EMPA: 'EMPANADO', EMP: 'EMPANADO', MUSS: 'MUSSARELA', GRELH: 'GRELHADO', REFOG: 'REFOGADO', ACEB: 'ACEBOLADO', PARM: 'PARMEGIANA', REQ: 'REQUEIJÃO', CATUP: 'CATUPIRY' };
  const LIMITE_TEKNISA = 40;

  const palavras = (s, f) => s.replace(/[A-ZÀ-Ü]+/g, f);

  function acentuar(nome) {
    let s = String(nome).toUpperCase().replace(/\s+/g, ' ').trim();
    s = palavras(s, (p) => (Object.hasOwn(ACENTOS, p) ? ACENTOS[p] : p));
    for (const [de, para] of FRASES) s = s.replace(de, para);
    return s;
  }

  const chaveNome = (nome) => String(nome).replace(/\s+/g, ' ').trim();

  function abreviado(nome) {
    const n = chaveNome(nome).toUpperCase();
    let achou = n.length >= LIMITE_TEKNISA;
    palavras(n, (p) => { if (Object.hasOwn(ABREVIADAS, p)) achou = true; return p; });
    return achou;
  }

  function sugerir(nome) {
    return acentuar(palavras(chaveNome(nome).toUpperCase(), (p) => (Object.hasOwn(ABREVIADAS, p) ? ABREVIADAS[p] : p)));
  }

  function limpar(nome, linha) {
    let s = acentuar(chaveNome(nome).replace(/\s+(l|I{1,3}|IV|V)$/, ''));
    if (/^salada/.test(linha)) s = s.replace(/^SALADA D[EOA] (?=\S)/, '');
    if (linha === 'molho') s = s.replace(/^MOLHO D[EOA] (?=\S)/, '');
    if (linha === 'suco') {
      s = s.replace(/^SUCO NATURAL (LIFE|NUTRISUCO) (?=\S)/, '')
        .replace(/^SUCO ARTIFICIAL (?:CITRUS )?(\S.*)$/, '$1 (ARTIFICIAL)')
        .replace(/^SUCO (?:DE )?(?=\S)/, '');
    }
    return s;
  }

  // Categoria do Teknisa -> linha do cardápio. Categoria desconhecida vira linha própria.
  const LINHAS = [
    [/^arroz\b|^feijao\b/, 'arroz', 'Arroz e feijão', false],
    [/^prato principal/, 'principal', 'Prato principal', true],
    [/^opcao (de )?troca/, 'troca', 'Opção de troca', false],
    [/^guarnicao\s*\/?\s*opcao/, 'guarnicao-opcao', 'Guarnição opção', true],
    [/^guarnicao/, 'guarnicao', 'Guarnição', true],
    [/^salada (de )?folha/, 'salada-folhas', 'Salada de folhas', true],
    [/^salada elab/, 'salada-elaborada', 'Salada elaborada', true],
    [/^sobremesa/, 'sobremesa', 'Sobremesa', true],
    [/^suco/, 'suco', 'Suco', false],
    [/^molho (de |da |p\/ ?)?salada/, 'molho', 'Molho da salada', false],
    [/pimenta|tempero/, 'temperos', 'Pimenta e temperos', false]
  ];

  function linhaDe(categoria) {
    const limpa = String(categoria || 'Outros').replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim() || 'Outros';
    const n = semAcento(limpa).toLowerCase();
    for (const [re, id, nome, padrao] of LINHAS) if (re.test(n)) return { id, nome, padrao };
    return { id: 'x-' + n.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), nome: limpa, padrao: true };
  }

  function lerData(texto) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(texto || '');
    if (!m) return null;
    const d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
    return d.getUTCDate() === +m[1] && d.getUTCMonth() === +m[2] - 1 ? d : null;
  }

  const doisDig = (n) => String(n).padStart(2, '0');
  const diaMes = (d) => doisDig(d.getUTCDate()) + '/' + doisDig(d.getUTCMonth() + 1);
  const diaSemana = (d) => (d.getUTCDay() + 6) % 7; // segunda = 0

  function semanaIso(d) {
    const q = new Date(d);
    q.setUTCDate(q.getUTCDate() + 3 - diaSemana(q));
    const ano = q.getUTCFullYear();
    return { ano, n: 1 + Math.floor((q - Date.UTC(ano, 0, 1)) / 6048e5) };
  }

  function interpretar(resposta) {
    const itens = resposta && resposta.dataset && resposta.dataset.result;
    if (!Array.isArray(itens)) throw new Error('formato');
    const linhas = new Map(), semanas = new Map(), meses = {};
    for (const it of itens) {
      const data = lerData(it.DTCARDAPIO);
      if (!data) continue;
      const ordem = Number(it.NRORDCNFMES) || 999;
      const l = linhaDe(it.NMTIPOPRAT);
      const guardada = linhas.get(l.id);
      if (!guardada) linhas.set(l.id, { ...l, ordem, ordens: [ordem] });
      else { guardada.ordem = Math.min(guardada.ordem, ordem); if (!guardada.ordens.includes(ordem)) guardada.ordens.push(ordem); }
      const cru = chaveNome(it.NMPRATO || '');
      if (!cru || cru === 'NO_DISH') continue;
      const mes = data.getUTCFullYear() * 12 + data.getUTCMonth();
      meses[mes] = (meses[mes] || 0) + 1;
      const w = semanaIso(data), cs = w.ano + '-' + doisDig(w.n), cd = data.toISOString().slice(0, 10);
      if (!semanas.has(cs)) semanas.set(cs, { id: cs, numero: w.n, dias: new Map() });
      const s = semanas.get(cs);
      if (!s.dias.has(cd)) s.dias.set(cd, { iso: cd, dia: diaSemana(data), nome: DIAS[diaSemana(data)], data: diaMes(data), pratos: {} });
      const lista = (s.dias.get(cd).pratos[l.id] ||= []);
      if (!lista.some((p) => p.cru === cru)) lista.push({ cru, ordem });
    }
    if (!semanas.size) throw new Error('vazio');
    const mes = Number(Object.entries(meses).sort((a, b) => b[1] - a[1])[0][0]);
    return {
      mes: MESES[mes % 12] + ' de ' + Math.floor(mes / 12),
      linhas: [...linhas.values()].sort((a, b) => a.ordem - b.ordem),
      semanas: [...semanas.values()].sort((a, b) => (a.id < b.id ? -1 : 1)).map((s) => {
        const dias = [...s.dias.values()].sort((a, b) => (a.iso < b.iso ? -1 : 1));
        for (const d of dias) {
          // vagas: em qual opção (guarnição 1, 2...) cada prato está, para não trocar de linha quando um dia vem sem a primeira.
          d.vagas = {};
          for (const k in d.pratos) { d.pratos[k].sort((a, b) => a.ordem - b.ordem); d.vagas[k] = d.pratos[k].map((p) => p.ordem); d.pratos[k] = d.pratos[k].map((p) => p.cru); }
        }
        return { id: s.id, numero: s.numero, dias };
      })
    };
  }

  function diasVisiveis(semana, formato, soUteis) {
    const uteis = semana.dias.filter((d) => d.dia < 5);
    return (formato === 'v' || soUteis) && uteis.length ? uteis : semana.dias;
  }

  const periodo = (dias) => (dias.length > 1 ? dias[0].data + ' a ' + dias[dias.length - 1].data : dias[0].data);

  function nomeFinal(cru, linha, correcoes) {
    return correcoes && Object.hasOwn(correcoes, cru) ? correcoes[cru] : limpar(cru, linha);
  }

  function pendentes(semana, dias, visiveis, correcoes) {
    const r = [];
    for (const d of dias) for (const l of visiveis) for (const cru of d.pratos[l] || []) {
      if (abreviado(cru) && !Object.hasOwn(correcoes, cru) && !r.some((x) => x.cru === cru)) r.push({ cru, linha: l });
    }
    return r;
  }

  const LINK = /^https:\/\/food\.teknisa\.com(:443)?\//i;
  function validarLink(texto) {
    const t = String(texto || '').trim();
    if (!LINK.test(t)) return null;
    try {
      const u = new URL(t);
      return u.searchParams.get('param') && !u.username ? t : null;
    } catch { return null; }
  }

  const api = { interpretar, diasVisiveis, periodo, nomeFinal, pendentes, abreviado, sugerir, limpar, acentuar, linhaDe, semanaIso, lerData, validarLink };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else raiz.Nucleo = api;
})(globalThis);
