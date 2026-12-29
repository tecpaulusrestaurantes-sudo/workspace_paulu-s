// Desenha a folha do cardápio. A mesma função serve para a prévia, o PDF e a imagem.
(function (raiz) {
  'use strict';
  const e = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const corValida = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c.toLowerCase() : '#00906d');
  const imagem = (src, padrao) => (/^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(src || '') ? src : padrao);
  const MEDIDA = { h: [1123, 794], v: [794, 1123] };

  function escurecer(cor) {
    return '#' + [1, 3, 5].map((k) => Math.round(parseInt(cor.slice(k, k + 2), 16) * 0.72).toString(16).padStart(2, '0')).join('');
  }

  // f: { formato, unidade, servico, nutri, crn, semana, periodo, dias:[{nome,data}], linhas:[{nome, celulas:[[{texto,cru,linha,marca}]]}], visual }
  function html(f, editavel) {
    const v = f.formato === 'v', cor = corValida(f.visual.cor);
    const fundo = imagem(v ? f.visual.vertical : f.visual.horizontal, v ? CP_IMG.fundoV : CP_IMG.fundoH);
    const sub = [f.servico, 'Semana ' + f.semana, f.periodo].filter((x) => String(x || '').trim()).map(e).join('&ensp;·&ensp;');
    const prato = (p) => `<div class="prato"><span class="nome${p.marca && editavel ? ' marca' : ''}"${editavel ? ` role="button" tabindex="0" title="Clique para editar" data-cru="${e(p.cru)}" data-linha="${e(p.linha)}"` : ''}>${e(p.texto)}</span></div>`;
    const rodape = [f.nutri && 'Nutricionista: ' + e(f.nutri), f.crn && 'CRN: ' + e(f.crn)].filter(Boolean).join('&ensp;·&ensp;');
    return `<div class="folha ${v ? 'fv' : 'fh'}" style="--cor:${cor};--escura:${escurecer(cor)}">
<div class="faixa"><img class="fundo" src="${fundo}" alt=""><div class="sombra"></div>
<div class="rotulo">CARDÁPIO DA SEMANA</div><div class="unidade">${e(f.unidade || 'Nome da unidade')}</div><div class="sub">${sub}</div></div>
<div class="area"><table><thead><tr><th class="canto"></th>${f.dias.map((d) => `<th scope="col"><b>${e(d.nome)}</b><i>${e(d.data)}</i></th>`).join('')}</tr></thead>
<tbody>${f.linhas.map((l) => `<tr><th scope="row">${e(l.nome)}</th>${l.celulas.map((c) => `<td>${c.map(prato).join('')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
<div class="pe"><img class="logo" src="${imagem(f.visual.logo, CP_IMG.logo)}" alt="Logo"><div><div>Cardápio sujeito a alterações.</div>${rodape ? `<b>${rodape}</b>` : ''}</div></div></div>`;
  }

  async function pronta(el) {
    await document.fonts.ready;
    await Promise.all([...document.fonts].map((x) => x.load().catch(() => {})));
    await Promise.all([...el.querySelectorAll('img')].map((i) => i.complete || new Promise((ok) => { i.onload = i.onerror = ok; })));
  }

  // Diminui o texto só o necessário para tudo caber em uma página.
  function ajustar(el, dias) {
    const folha = el.querySelector('.folha'), area = folha.querySelector('.area'), tab = area.querySelector('table');
    const nome = folha.querySelector('.unidade');
    for (let t = folha.classList.contains('fv') ? 44 : 38; t >= 18; t -= 2) {
      nome.style.fontSize = t + 'px';
      if (nome.scrollWidth <= nome.clientWidth && nome.offsetHeight <= t * 2.2) break;
    }
    const nomes = [...tab.querySelectorAll('.nome')];
    const base = folha.classList.contains('fh') && dias <= 5 ? 14 : 12.5;
    const procurar = () => {
      let t = base;
      for (; t > 4; t -= 0.5) {
        folha.style.setProperty('--texto', t + 'px');
        const limite = area.getBoundingClientRect(), usada = tab.getBoundingClientRect();
        if (usada.bottom <= limite.bottom + 1 && nomes.every((n) => n.parentElement.scrollWidth <= n.parentElement.clientWidth)) break;
      }
      return t;
    };
    let t = procurar();
    // Muitas linhas: aperta os espaços antes de aceitar um texto pequeno.
    if (t < 10.5) { folha.classList.add('densa'); t = procurar(); }
    return t;
  }

  raiz.Folha = { html, pronta, ajustar, corValida, MEDIDA, escapar: e };
})(globalThis);
