/**
 * app.js — interface e fluxo do Equipeças Mapa (usa Dados, Mapa, Roteamento e RotasStore).
 */
(function () {
  'use strict';
  const C = APP_CONFIG, R = Roteamento, $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const ICONS = {
    voltar: '<path d="M15 18l-6-6 6-6"/>', mapa: '<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14"/>',
    rota: '<circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="5" r="2.5"/><path d="M8.5 19H15a3.5 3.5 0 000-7H9a3.5 3.5 0 010-7h6.5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>', x: '<path d="M18 6L6 18M6 6l12 12"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeoff: '<path d="M3 3l18 18M10.6 6.1A10 10 0 0112 6c6.5 0 10 6 10 6a17 17 0 01-3 3.7M6.6 6.6A17 17 0 002 12s3.5 6 10 6a10 10 0 004.2-.9"/>',
    up: '<path d="M6 15l6-6 6 6"/>', down: '<path d="M6 9l6 6 6-6"/>', trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', plus: '<path d="M12 5v14M5 12h14"/>', min: '<path d="M5 12h14"/>'
  };
  const ic = (n) => '<svg class="i" viewBox="0 0 24 24">' + ICONS[n] + '</svg>';
  const esc = (s) => (s == null ? '' : String(s)).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const ok = (o) => !!o && R.coordsValidas(o.lat, o.lng);
  const provedor = R.criarProvedorOsrm(C);

  let rotas = RotasStore.carregar(), oficinas = [], porId = new Map(), senhaCb = null, dadosPronto = false;
  const ui = { ativa: 0, aberta: null, otimizando: new Set(), gps: {}, escolhendoOrigem: null, cardId: null, cardMin: false, editId: null, editVersao: 0 };
  ui.aberta = rotas.findIndex((r) => r); if (ui.aberta < 0) ui.aberta = null; else ui.ativa = ui.aberta;

  /* ------------------------------------------------ utilidades ------------------------------------------------ */
  function toast(msg, tipo) {
    const t = $('#toast'); t.textContent = msg; t.className = 'toast mostrar ' + (tipo || '');
    clearTimeout(toast._t); toast._t = setTimeout(() => { t.className = 'toast'; }, 3200);
  }
  const largo = () => matchMedia('(min-width:900px)').matches;
  /* Computador x celular: celular = UA móvel OU tela de toque com ponteiro "grosso" (também pega iPad). Notebook com touch → computador. */
  function ehCelular() {
    return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 0 && matchMedia('(pointer:coarse)').matches);
  }
  const fmtKm = (k) => k.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' km';
  const fmtMin = (m) => (m >= 60 ? Math.floor(m / 60) + ' h ' + String(Math.round(m % 60)).padStart(2, '0') + ' min' : Math.round(m) + ' min');
  const ativas = (r) => r.paradas.filter((p) => !p.removida);
  function copiar(txt) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(txt);
    return new Promise((res, rej) => { const a = document.createElement('textarea'); a.value = txt; document.body.appendChild(a); a.select(); try { document.execCommand('copy') ? res() : rej(); } catch (e) { rej(e); } a.remove(); });
  }

  /* ------------------------------------------------ rotas (estado) ------------------------------------------------ */
  function commit() {
    RotasStore.salvar(rotas); Mapa.setRotas(rotas); renderResumo(); renderRotas(); renderCard(true); atualizarBuscas();
  }
  function invalidar(r) {          // qualquer mudança volta a rota ao estado provisório
    r.otimizada = false; r.geometria = null; r.distKm = null; r.durMin = null; r.metodo = null; r.aviso = null; r._v = (r._v || 0) + 1;
  }
  function iniciarRota(i) {
    if (rotas[i]) return;
    rotas[i] = RotasStore.nova(i); ui.ativa = i; ui.aberta = i; origemPadrao(i); commit();
  }
  function origemPadrao(i) {
    if (ehCelular()) capturarGps(i);
    else setOrigem(i, { lat: C.LOJA.lat, lng: C.LOJA.lng, tipo: 'loja', label: C.LOJA.label + ' (loja)' });
  }
  function setOrigem(i, o) {
    const r = rotas[i]; if (!r) return;
    r.origem = Object.assign({ em: new Date().toISOString() }, o); delete ui.gps[i]; invalidar(r); commit();
  }
  function capturarGps(i) {
    const tok = ui.gps[i] = { estado: 'buscando' };
    const falha = (msg) => { if (ui.gps[i] === tok) { ui.gps[i] = { estado: 'erro', msg }; renderRotas(); } };
    renderRotas();
    if (!navigator.geolocation) return falha('Este navegador não oferece geolocalização.');
    if (!window.isSecureContext) return falha('A localização só funciona em página segura (https).');
    navigator.geolocation.getCurrentPosition((pos) => {
      if (ui.gps[i] !== tok || !rotas[i]) return;
      setOrigem(i, { lat: pos.coords.latitude, lng: pos.coords.longitude, tipo: 'gps', label: 'Minha localização' });
    }, (err) => falha(err.code === 1 ? 'Permissão de localização negada. Libere nas configurações do navegador e tente de novo.'
      : err.code === 3 ? 'A localização demorou demais. Tente novamente.' : 'Localização indisponível no momento.'),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  }
  function addParada(i, id) {
    const o = porId.get(id);
    if (!o) return;
    if (!ok(o)) return toast('Esta oficina não tem coordenadas válidas. Edite-a para informar a localização.', 'erro');
    if (!rotas[i]) { rotas[i] = RotasStore.nova(i); origemPadrao(i); }
    const r = rotas[i];
    if (r.paradas.some((p) => p.id === id && !p.removida)) return toast('Já está na ' + r.nome + '.');
    r.paradas = r.paradas.filter((p) => p.id !== id);
    r.paradas.push({ id, nome: o.nome, lat: o.lat, lng: o.lng });
    invalidar(r); ui.ativa = i; if (ui.aberta == null) ui.aberta = i; commit();
    toast('Adicionada à ' + r.nome + ' (' + ativas(r).length + ')', 'sucesso');
  }
  function removerParada(i, id) { const r = rotas[i]; if (!r) return; r.paradas = r.paradas.filter((p) => p.id !== id); invalidar(r); commit(); }
  function mover(i, k, d) {
    const r = rotas[i], j = k + d; if (!r || j < 0 || j >= r.paradas.length) return;
    const t = r.paradas[k]; r.paradas[k] = r.paradas[j]; r.paradas[j] = t; invalidar(r); commit();
  }
  const noRota = (i, id) => !!rotas[i] && rotas[i].paradas.some((p) => p.id === id && !p.removida);

  /* ------------------------------------------------ otimização ------------------------------------------------ */
  async function otimizar(i) {
    const r = rotas[i]; if (!r || ui.otimizando.has(i)) return;
    const a = ativas(r);
    if (!a.length) return toast('Adicione ao menos uma oficina.', 'erro');
    if (!r.origem) return toast(ui.gps[i] && ui.gps[i].estado === 'buscando' ? 'Aguardando a localização do aparelho...' : 'Defina o ponto de partida antes de otimizar.', 'erro');
    const nos = a.length + 1 + (r.retorno ? 1 : 0);
    if (nos > C.MAX_PONTOS_OSRM) return toast('Paradas demais (máx. ' + (C.MAX_PONTOS_OSRM - 1 - (r.retorno ? 1 : 0)) + '). Divida em duas rotas.', 'erro');
    const v0 = r._v || 0; ui.otimizando.add(i); renderRotas();
    const pts = [r.origem].concat(a); if (r.retorno) pts.push(C.LOJA);
    const coords = pts.map((p) => ({ lat: p.lat, lng: p.lng }));
    let ordem, metodo = 'vias reais', aviso = null, dist = null;
    try {
      if (a.length === 1) ordem = [0];
      else {
        const res = R.otimizarMatriz(await provedor.matriz(coords), a.length, r.retorno);
        if (!Number.isFinite(res.distKm)) throw new Error('sem ligação viária entre os pontos');
        ordem = res.ordem; dist = res.distKm;
      }
    } catch (e) {
      console.warn('[otimizar] OSRM indisponível, usando linha reta:', e && e.message);
      ordem = R.otimizarMatriz(R.matrizHaversine(coords), a.length, r.retorno).ordem; metodo = 'linha reta';
      aviso = 'Servidor de rotas indisponível: a ordem foi calculada por distância em linha reta.';
    }
    ui.otimizando.delete(i);
    if (rotas[i] !== r || (r._v || 0) !== v0) { renderRotas(); return toast('A rota mudou durante o cálculo. Otimize novamente.', 'erro'); }
    r.paradas = ordem.map((k) => a[k]).concat(r.paradas.filter((p) => p.removida));
    r.otimizada = true; r.metodo = metodo; r.aviso = aviso; r.geometria = null; r.distKm = dist; r.durMin = null;
    commit();
    await desenhar(i);
    if (r.geometria) toast('Rota otimizada: ' + fmtKm(r.distKm), 'sucesso');
  }
  async function desenhar(i) {      // só o trajeto real (não reotimiza)
    const r = rotas[i]; if (!r || !r.otimizada || ui.otimizando.has(i)) return;
    const v0 = r._v || 0; ui.otimizando.add(i); renderRotas();
    const pts = [r.origem].concat(ativas(r)); if (r.retorno) pts.push(C.LOJA);
    try {
      const t = await provedor.rota(pts.map((p) => ({ lat: p.lat, lng: p.lng })));
      if (rotas[i] === r && (r._v || 0) === v0) {
        r.geometria = t.geometria; r.distKm = t.distKm; r.durMin = t.durMin;
        if (r.metodo === 'linha reta') r.aviso = 'A ordem foi calculada em linha reta (servidor fora do ar); o trajeto desenhado segue as ruas.'; else r.aviso = null;
      }
    } catch (e) {
      console.warn('[trajeto]', e && e.message);
      if (rotas[i] === r && (r._v || 0) === v0) r.aviso = (r.aviso ? r.aviso + ' ' : '') + 'Não foi possível calcular o trajeto real pelas ruas. A lista e a ordem foram mantidas.';
      toast('Não foi possível desenhar o trajeto real.', 'erro');
    }
    ui.otimizando.delete(i); commit();
  }

  /* ------------------------------------------------ compartilhamento ------------------------------------------------ */
  const pontosLink = (r) => { const p = [r.origem].concat(ativas(r)); if (r.retorno) p.push(C.LOJA); return p; };
  function textoCompartilhar(i) {
    const r = rotas[i], links = R.linksGoogle(pontosLink(r));
    return r.nome + ' — ' + ativas(r).length + ' oficina(s)' + (r.retorno ? ', com retorno à Equipeças' : '') + '\n' +
      (links.length > 1 ? links.map((l, k) => 'Trecho ' + (k + 1) + '/' + links.length + ': ' + l).join('\n') : links[0]);
  }

  /* ------------------------------------------------ busca ------------------------------------------------ */
  function indice() { oficinas.forEach((o) => { o._b = norm([o.nome, o.endereco, o.bairro, o.cidade, o.estado].filter(Boolean).join(' ')); }); }
  function buscar(q) {
    const t = norm(q).split(/\s+/).filter(Boolean); if (!t.length) return [];
    return oficinas.filter((o) => t.every((x) => o._b.includes(x)))
      .sort((a, b) => (norm(a.nome).startsWith(t[0]) ? 0 : 1) - (norm(b.nome).startsWith(t[0]) ? 0 : 1) || a.nome.localeCompare(b.nome, 'pt-BR')).slice(0, 10);
  }
  function linhasRes(lista, modo) {
    if (!lista.length) return '<div class="res-vazio">Nenhuma oficina encontrada.</div>';
    return lista.map((o) => {
      const sub = [o.endereco, o.bairro, o.cidade].filter(Boolean).join(' · ') || 'Sem endereço';
      const acoes = modo === 'topo'
        ? '<div class="chips">' + C.ROTAS.map((c, i) => '<button class="chip' + (noRota(i, o.id) ? ' sel' : '') + '" data-add="' + i + '" style="background:' + c.cor + ';color:' + c.texto + '" title="Rota ' + (i + 1) + '"' + (ok(o) ? '' : ' disabled') + '>R' + (i + 1) + '</button>').join('') + '</div>'
        : '<button class="mini" data-add="' + ui.ativa + '" title="Adicionar à Rota ' + (ui.ativa + 1) + '"' + (ok(o) ? '' : ' disabled') + '>' + ic(noRota(ui.ativa, o.id) ? 'trash' : 'plus') + '</button>';
      return '<div class="res" data-id="' + esc(o.id) + '"><div class="t"><b>' + esc(o.nome) + '</b><small>' + esc(sub) + (ok(o) ? '' : ' · sem coordenadas') + '</small></div>' + acoes + '</div>';
    }).join('');
  }
  function atualizarBuscas() {
    const q1 = $('#busca').value, box = $('#resultadosBusca');
    if (q1.trim() && !box.classList.contains('oculto')) box.innerHTML = linhasRes(buscar(q1), 'topo');
    const q2 = $('#buscaRota').value; $('#resultadosRota').innerHTML = q2.trim() ? linhasRes(buscar(q2), 'rota') : '';
    $('#lblBuscaRota').textContent = 'Adicionar à ' + (rotas[ui.ativa] ? rotas[ui.ativa].nome : 'Rota ' + (ui.ativa + 1));
  }
  function aoClicarResultado(ev, modo) {
    const add = ev.target.closest('[data-add]'), row = ev.target.closest('.res');
    if (!row) return;
    const id = row.dataset.id, i = add ? +add.dataset.add : null;
    if (add) { if (add.disabled) return; if (modo === 'rota' && noRota(i, id)) removerParada(i, id); else addParada(i, id); return; }   // busca continua aberta
    if (modo === 'topo') { $('#resultadosBusca').classList.add('oculto'); $('#busca').blur(); }
    abrirCard(id, true);
  }

  /* ------------------------------------------------ card da oficina ------------------------------------------------ */
  function abrirCard(id, mudarZoom) {
    const o = porId.get(id); if (!o) return;
    ui.cardId = id; ui.cardMin = false; $('#cardOficina').classList.remove('oculto'); renderCard();
    if (!largo()) $('#painelRotas').classList.add('escondido');
    Mapa.destacar(ok(o) ? o : null);
    if (ok(o)) requestAnimationFrame(() => Mapa.focar(o, largo() ? 0 : $('#cardOficina').offsetHeight, mudarZoom));
  }
  function fecharCard() {
    ui.cardId = null; ui.cardMin = false; $('#cardOficina').classList.add('oculto'); $('#painelRotas').classList.remove('escondido'); Mapa.destacar(null); Mapa.folga(0);
  }
  function renderCard(soChips) {
    const el = $('#cardOficina'); if (!ui.cardId) return;
    const o = porId.get(ui.cardId);
    if (!o) return fecharCard();
    const chips = '<p>Adicionar à rota</p><div class="chips">' + C.ROTAS.map((c, i) => '<button class="chip" data-a="toggle-rota" data-r="' + i + '" style="background:' + c.cor + ';color:' + c.texto + '"' + (ok(o) ? '' : ' disabled') + '>' + (noRota(i, o.id) ? '✓ ' : '') + 'Rota ' + (i + 1) + '</button>').join('') + '</div>';
    if (soChips && $('.rotas-add', el)) { $('.rotas-add', el).innerHTML = chips; return; }
    const tel = o.telefone ? String(o.telefone).replace(/[^\d+]/g, '') : '', link = R.linkOficina(o);
    const local = [o.bairro, o.cidade, o.estado].filter(Boolean).join(' · ');
    el.classList.toggle('mini', ui.cardMin);
    el.innerHTML = '<button class="mini fechar" data-a="fechar-card" aria-label="Fechar">' + ic('x') + '</button><button class="mini minimizar" data-a="min-card" aria-label="Recolher ou expandir" title="Recolher / expandir">' + ic(ui.cardMin ? 'up' : 'min') + '</button><h2>' + esc(o.nome) + '</h2><div class="linhas">' +
      (o.endereco ? '<span><b>Endereço:</b> ' + esc(o.endereco) + '</span>' : '') + (local ? '<span><b>Local:</b> ' + esc(local) + '</span>' : '') +
      (tel ? '<span><b>Telefone:</b> <a href="tel:' + esc(tel) + '">' + esc(o.telefone) + '</a></span>' : '') +
      (ok(o) ? '<span><b>Coordenadas:</b> <span class="coord">' + o.lat.toFixed(6) + ', ' + o.lng.toFixed(6) + '</span></span>' : '<span style="color:#B91C1C"><b>Sem coordenadas válidas</b> — use Editar para informar. Não aparece no mapa.</span>') +
      '</div><div class="rotas-add">' + chips + '</div><div class="linha-btns">' +
      (link ? '<a class="btn" href="' + esc(link) + '" target="_blank" rel="noopener">Abrir no Google Maps</a>' : '') + '<button class="btn" data-a="editar">Editar</button></div>';
  }

  /* ------------------------------------------------ senha + edição ------------------------------------------------ */
  function pedirSenha(cb) { senhaCb = cb; const i = $('#inputSenha'); i.value = ''; $('#modalSenha').classList.remove('oculto'); setTimeout(() => i.focus(), 50); }
  function confirmarSenha() {
    const v = $('#inputSenha').value.trim();
    if (!v) return toast('Informe a senha.', 'erro');
    if (v !== C.SENHA_OPERACIONAL) { $('#inputSenha').value = ''; return toast('Senha incorreta.', 'erro'); }
    $('#modalSenha').classList.add('oculto'); const cb = senhaCb; senhaCb = null; if (cb) cb();
  }
  const CAMPOS_FORM = [['nome', 'Nome *', 200], ['endereco', 'Endereço', 300], ['cidade', 'Cidade', 120], ['estado', 'Estado', 60], ['telefone', 'Telefone', 40], ['mapsLink', 'Link do Google Maps', 500]];
  function abrirEdicao(id) {
    const o = porId.get(id); if (!o) return;
    ui.editId = id; ui.editVersao = o.versao;
    const f = (n, l, max, v, extra) => '<div class="campo"><label for="f_' + n + '">' + l + '</label><input id="f_' + n + '" name="' + n + '" maxlength="' + max + '" value="' + esc(v == null ? '' : v) + '"' + (extra || '') + '></div>';
    $('#formEditar').innerHTML = CAMPOS_FORM.map((c) => f(c[0], c[1], c[2], o[c[0]])).join('') +
      '<div class="duo">' + f('lat', 'Latitude', 20, o.lat, ' inputmode="decimal"') + f('lng', 'Longitude', 20, o.lng, ' inputmode="decimal"') + '</div>' +
      '<button type="button" class="btn pequeno" data-a="extrair">Extrair coordenadas do link</button>';
    $('#erroEditar').textContent = ''; $('#modalEditar').classList.remove('oculto');
  }
  /** Mesmos formatos de link que o Equipeças Rota reconhece (extrairCoordsTexto). */
  function extrairCoords(t) {
    let raw = String(t || '').trim(); if (!raw) return null;
    try { raw = decodeURIComponent(raw); } catch (_) {}
    const num = (m, a, b) => ({ lat: parseFloat(m[a]), lng: parseFloat(m[b]) });
    let m;
    if ((m = raw.match(/!3d(-?\d+\.?\d*).*!4d(-?\d+\.?\d*)/))) return num(m, 1, 2);
    if ((m = raw.match(/@(-?\d+\.?\d*)\s*,\s*(-?\d+\.?\d*)/))) return num(m, 1, 2);
    if ((m = raw.match(/[?&](?:q|query|ll|destination|center)=(-?\d+\.?\d*)\s*,\s*(-?\d+\.?\d*)/i))) return num(m, 1, 2);
    if ((m = raw.match(/^(-?\d+\.?\d*)\s*,\s*(-?\d+\.?\d*)$/))) return num(m, 1, 2);
    return null;
  }
  function lerFormulario() {
    const v = (n) => $('#f_' + n).value.trim(), campos = {};
    CAMPOS_FORM.forEach((c) => { campos[c[0]] = v(c[0]) || null; });
    if (!campos.nome) return { erro: 'O nome é obrigatório.' };
    const la = v('lat').replace(',', '.'), ln = v('lng').replace(',', '.');
    if (la || ln) {
      if (!(la && ln) || !R.coordsValidas(la, ln)) return { erro: 'Latitude e longitude devem ser números válidos (informe as duas).' };
      campos.lat = +la; campos.lng = +ln;
    } else { campos.lat = null; campos.lng = null; }
    return { campos };
  }
  async function salvarEdicao() {
    const l = lerFormulario(), btn = $('#btnSalvarEdicao'), err = $('#erroEditar');
    if (l.erro) { err.textContent = l.erro; return; }
    err.textContent = ''; btn.disabled = true; btn.textContent = 'Salvando...';
    try {
      const o = porId.get(ui.editId), res = await Dados.salvar(ui.editId, Object.assign({}, l.campos), ui.editVersao);
      if (res && res.ok) { $('#modalEditar').classList.add('oculto'); toast('Oficina atualizada.', 'sucesso'); }
      else if (res && res.conflito) err.textContent = 'Outra pessoa alterou esta oficina enquanto você editava. Feche, reabra e refaça a edição.';
      else err.textContent = (res && res.erro) || 'Não foi possível salvar.';
      void o;
    } catch (e) {
      err.textContent = /permission-denied/.test(e && e.code) ? 'O Firestore recusou a gravação (regras). Veja o GUIA.md, seção Firebase.'
        : /unavailable|network|offline/i.test((e && e.code) + ' ' + (e && e.message)) ? 'Sem conexão: a edição precisa de internet.' : 'Erro ao salvar: ' + ((e && e.message) || e);
    }
    btn.disabled = false; btn.textContent = 'Salvar';
  }

  /* ------------------------------------------------ painel de rotas ------------------------------------------------ */
  function setRecolhido(v) {
    painel().classList.toggle('recolhido', v); $('#btnAbrirPainel').classList.toggle('oculto', !v);
    try { localStorage.setItem('equipecas_mapa_painel_recolhido', v ? '1' : '0'); } catch (_) {}
  }
  function renderResumo() {
    $('#pillN').textContent = rotas.reduce((s, r) => s + (r ? ativas(r).length : 0), 0);
    $('#resumo').innerHTML = C.ROTAS.map((c, i) => {
      const r = rotas[i];
      return '<div class="rs ' + (!r ? 'vazia' : !r.visivel ? 'oculta' : '') + '" data-a="resumo" data-r="' + i + '" title="' + (r ? r.nome : 'Rota ' + (i + 1)) + '"><i style="background:' + c.cor + '"></i><b>' + (r ? ativas(r).length : 0) + '</b>R' + (i + 1) + (r && r.distKm ? ' · ' + Math.round(r.distKm) + ' km' : '') + '</div>';
    }).join('');
  }
  function htmlRota(i) {
    const cfg = C.ROTAS[i], r = rotas[i];
    if (!r) return '<div class="rota"><div class="rota-cab" data-a="iniciar" data-r="' + i + '"><span class="cor" style="background:' + cfg.cor + '"></span><div class="nome">Rota ' + (i + 1) + '<small>' + cfg.nome + ' · vazia</small></div><button class="btn pequeno primario" data-a="iniciar" data-r="' + i + '">Iniciar</button></div></div>';
    const n = ativas(r).length, aberta = ui.aberta === i, busy = ui.otimizando.has(i), g = ui.gps[i];
    let h = '<div class="rota' + (ui.ativa === i ? ' ativa' : '') + '" style="--cor:' + cfg.cor + '"><div class="rota-cab" data-a="abrir" data-r="' + i + '"><span class="cor" style="background:' + cfg.cor + '"></span><div class="nome">' + esc(r.nome) +
      '<small>' + n + ' oficina' + (n === 1 ? '' : 's') + (r.otimizada && r.distKm ? ' · ' + fmtKm(r.distKm) : r.otimizada ? ' · otimizada' : n ? ' · provisória' : '') + '</small></div>' +
      '<button class="mini" data-a="visivel" data-r="' + i + '" title="' + (r.visivel ? 'Ocultar no mapa' : 'Mostrar no mapa') + '">' + ic(r.visivel ? 'eye' : 'eyeoff') + '</button>' + ic(aberta ? 'up' : 'down') + '</div>';
    if (!aberta) return h + '</div>';
    h += '<div class="rota-corpo">';
    const o = r.origem;                                      // partida
    h += '<div class="bloco"><b>Partida:</b> ' + (o ? esc(o.label || 'Ponto escolhido') + (o.tipo === 'gps' && o.em ? ' (capturada às ' + new Date(o.em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + ')' : '') : g && g.estado === 'buscando' ? 'obtendo localização...' : 'não definida') +
      (g && g.estado === 'erro' ? '<br><span style="color:#B91C1C">' + esc(g.msg) + '</span>' : '') + '</div>' +
      '<div class="seg"><button class="btn' + (o && o.tipo === 'loja' ? ' on' : '') + '" data-a="o-loja" data-r="' + i + '">Equipeças</button><button class="btn' + (o && o.tipo === 'gps' ? ' on' : '') + '" data-a="o-gps" data-r="' + i + '">' + (g && g.estado === 'erro' ? 'Tentar localização' : 'Minha localização') + '</button><button class="btn' + (o && o.tipo === 'manual' ? ' on' : '') + '" data-a="o-mapa" data-r="' + i + '">No mapa</button></div>';
    h += '<label class="sw"><span>Retornar à Equipeças no fim</span><input type="checkbox" data-a="retorno" data-r="' + i + '"' + (r.retorno ? ' checked' : '') + '></label>';
    h += r.paradas.length ? '<div>' + r.paradas.map((p, k) => '<div class="parada' + (p.removida ? ' removida' : '') + '"><span class="n" style="background:' + cfg.cor + ';color:' + cfg.texto + '">' + (k + 1) + '</span><div class="t" data-a="ver-parada" data-r="' + i + '" data-id="' + esc(p.id) + '"><b>' + esc(p.nome) + '</b>' + (p.removida ? '<small>Removida do cadastro ou sem coordenadas</small>' : '') + '</div>' +
      '<button class="mini" data-a="subir" data-r="' + i + '" data-k="' + k + '"' + (k === 0 ? ' disabled' : '') + ' aria-label="Subir">' + ic('up') + '</button><button class="mini" data-a="descer" data-r="' + i + '" data-k="' + k + '"' + (k === r.paradas.length - 1 ? ' disabled' : '') + ' aria-label="Descer">' + ic('down') + '</button>' +
      '<button class="mini perigo" data-a="remover" data-r="' + i + '" data-id="' + esc(p.id) + '" aria-label="Remover">' + ic('x') + '</button></div>').join('') + '</div>'
      : '<div class="bloco">Busque uma oficina acima ou toque nos pontos do mapa para adicionar.</div>';
    if (r.otimizada && r.geometria) h += '<div class="bloco"><b>Otimizada:</b> ' + fmtKm(r.distKm) + (r.durMin ? ' · ' + fmtMin(r.durMin) : '') + (r.metodo ? ' · ordem por ' + r.metodo : '') + '</div>';
    else if (r.otimizada) h += '<div class="bloco alerta">Ordem otimizada, mas sem o trajeto real desenhado.</div><button class="btn" data-a="desenhar" data-r="' + i + '"' + (busy ? ' disabled' : '') + '>Tentar desenhar o trajeto</button>';
    else if (n) h += '<div class="bloco">Rota <b>provisória</b>: a linha tracejada só liga os pontos na ordem atual. Toque em OTIMIZAR ROTA para calcular a melhor sequência e o trajeto pelas ruas.</div>';
    if (r.aviso) h += '<div class="bloco alerta">' + esc(r.aviso) + '</div>';
    h += '<button class="btn primario" data-a="otimizar" data-r="' + i + '"' + (busy || !n ? ' disabled' : '') + '>' + (busy ? '<span class="girando"></span> Calculando...' : 'OTIMIZAR ROTA') + '</button>';
    if (r.otimizada && n) {
      const links = R.linksGoogle(pontosLink(r));
      h += '<div class="linha-btns">' + links.map((l, k) => '<a class="btn sucesso" href="' + esc(l) + '" target="_blank" rel="noopener">' + (links.length > 1 ? 'Maps · trecho ' + (k + 1) + '/' + links.length : 'Abrir no Google Maps') + '</a>').join('') + '</div>' +
        '<div class="linha-btns"><button class="btn pequeno" data-a="copiar" data-r="' + i + '">Copiar link</button><button class="btn pequeno" data-a="whats" data-r="' + i + '">WhatsApp</button>' + (navigator.share ? '<button class="btn pequeno" data-a="nativo" data-r="' + i + '">Compartilhar</button>' : '') + '</div>' +
        (links.length > 1 ? '<div class="bloco">O Google Maps aceita no máximo 9 paradas intermediárias por link; a rota foi dividida em ' + links.length + ' trechos, na ordem otimizada.</div>' : '');
    }
    h += '<div class="linha-btns"><button class="btn pequeno" data-a="ver" data-r="' + i + '">Ver no mapa</button><button class="btn pequeno" data-a="renomear" data-r="' + i + '">Renomear</button><button class="btn pequeno perigo" data-a="excluir" data-r="' + i + '">Excluir</button></div>';
    return h + '</div></div>';
  }
  function renderRotas() {
    const lista = $('#listaRotas'), y = lista.scrollTop;
    lista.innerHTML = [0, 1, 2, 3].map(htmlRota).join(''); lista.scrollTop = y;
    $('#lblBuscaRota').textContent = 'Adicionar à ' + (rotas[ui.ativa] ? rotas[ui.ativa].nome : 'Rota ' + (ui.ativa + 1));
  }
  function pontosRota(r) { return (r.origem ? [r.origem] : []).concat(ativas(r)).concat(r.retorno ? [C.LOJA] : []); }

  function acaoRota(a, el) {
    const i = +el.dataset.r, r = rotas[i], id = el.dataset.id, k = +el.dataset.k;
    switch (a) {
      case 'iniciar': iniciarRota(i); break;
      case 'abrir': ui.ativa = i; ui.aberta = ui.aberta === i ? null : i; renderRotas(); atualizarBuscas(); break;
      case 'resumo': if (!r) { iniciarRota(i); break; } r.visivel = !r.visivel; commit(); break;
      case 'visivel': r.visivel = !r.visivel; commit(); break;
      case 'o-loja': setOrigem(i, { lat: C.LOJA.lat, lng: C.LOJA.lng, tipo: 'loja', label: C.LOJA.label + ' (loja)' }); break;
      case 'o-gps': capturarGps(i); break;
      case 'o-mapa': ui.escolhendoOrigem = i; setSheet('min'); mostrarAviso('Toque no mapa para definir a partida da ' + r.nome, 'Cancelar', () => { ui.escolhendoOrigem = null; esconderAviso(); }); break;
      case 'subir': mover(i, k, -1); break;
      case 'descer': mover(i, k, 1); break;
      case 'remover': removerParada(i, id); break;
      case 'ver-parada': abrirCard(id, true); break;
      case 'otimizar': otimizar(i); break;
      case 'desenhar': desenhar(i); break;
      case 'ver': Mapa.ajustar(pontosRota(r)); break;
      case 'renomear': { const n = prompt('Nome da rota:', r.nome); if (n && n.trim()) { r.nome = n.trim().slice(0, 40); commit(); } break; }
      case 'excluir': if (confirm('Excluir a ' + r.nome + ' e todas as suas paradas?')) { rotas[i] = null; delete ui.gps[i]; if (ui.aberta === i) ui.aberta = null; commit(); } break;
      case 'copiar': copiar(textoCompartilhar(i)).then(() => toast('Link copiado.', 'sucesso'), () => toast('Não foi possível copiar.', 'erro')); break;
      case 'whats': window.open('https://wa.me/?text=' + encodeURIComponent(textoCompartilhar(i)), '_blank', 'noopener'); break;
      case 'nativo': navigator.share({ title: r.nome, text: textoCompartilhar(i) }).catch(() => {}); break;
    }
  }

  /* ------------------------------------------------ painel/sheet, abas, avisos, ajustes ------------------------------------------------ */
  const painel = () => $('#painelRotas');
  const maxH = () => innerHeight - 56 - 64 - 110;
  function setSheet(s) { const p = painel(); p.classList.remove('s-min', 's-meio', 's-cheio'); p.classList.add('s-' + s); }
  function aba(t) {
    $$('.tab-btn').forEach((b) => b.classList.toggle('ativo', b.dataset.tab === t));
    if (t === 'ajustes') return abrirAjustes();
    if (t === 'rotas') { painel().classList.add('aberto'); if (ui.cardId) fecharCard(); setSheet(painel().classList.contains('s-cheio') ? 'cheio' : 'meio'); }
    else painel().classList.remove('aberto');
  }
  function mostrarAviso(txt, btn, fn) {
    const a = $('#avisoMapa'); a.innerHTML = '<span>' + esc(txt) + '</span>' + (btn ? '<button>' + esc(btn) + '</button>' : ''); a.classList.remove('oculto');
    const b = $('button', a); if (b) b.onclick = fn;
  }
  const esconderAviso = () => $('#avisoMapa').classList.add('oculto');

  function atualizarStatus(s) {
    const d = $('#statusDot'), cls = s.estado === 'online' ? 'online' : s.estado === 'offline' || s.cache ? 'cache' : s.estado === 'erro' ? 'erro' : '';
    d.className = 'dot ' + cls;
    d.title = s.estado === 'online' ? 'Sincronizado com o Firebase' : s.estado === 'erro' ? 'Erro: ' + (s.erro || '') : s.cache ? 'Mostrando cache local (sem confirmação do servidor)' : 'Conectando...';
  }
  function abrirAjustes() {
    const sem = oficinas.filter((o) => !ok(o)), st = Dados.getStatus();
    $('#conteudoAjustes').innerHTML =
      '<div class="aj-l"><span>Firebase</span><span>' + esc(st.estado + (st.cache ? ' (cache)' : '')) + '</span></div>' + (st.erro ? '<div class="bloco erro">' + esc(st.erro) + '</div>' : '') +
      '<div class="aj-l"><span>Oficinas oficiais</span><span>' + oficinas.length + '</span></div><div class="aj-l"><span>No mapa</span><span>' + (oficinas.length - sem.length) + '</span></div>' +
      '<div class="aj-l"><span>Sem coordenadas</span><span>' + sem.length + '</span></div>' +
      (sem.length ? '<div class="aj-sem">' + sem.map((o) => '<div class="res" data-sem="' + esc(o.id) + '"><div class="t"><b>' + esc(o.nome) + '</b><small>' + esc(o.endereco || o.cidade || 'sem endereço') + '</small></div></div>').join('') + '</div>' : '') +
      '<div class="aj-l"><span>Este aparelho</span><span>' + (ehCelular() ? 'celular/tablet (partida = localização)' : 'computador (partida = Equipeças)') + '</span></div>' +
      '<div class="aj-l"><span>Loja (partida/retorno)</span><span>' + C.LOJA.lat.toFixed(5) + ', ' + C.LOJA.lng.toFixed(5) + '</span></div>' +
      '<div class="linha-btns" style="margin-top:10px"><button class="btn" data-a="testar">Testar conexão</button><a class="btn" href="' + esc(C.EQUIPECAS_ROTA_URL) + '">Equipeças Rota</a></div><div id="resTeste" class="legenda"></div>';
    $('#modalAjustes').classList.remove('oculto');
  }
  async function testarConexao() {
    const r = $('#resTeste'); r.textContent = 'Testando...';
    try { r.textContent = '✓ Servidor respondeu: ' + (await Dados.testar()) + ' documentos em oficinas_oficiais.'; }
    catch (e) { r.textContent = '✗ Falhou: ' + ((e && e.code) || '') + ' ' + ((e && e.message) || e); }
  }

  /* ------------------------------------------------ dados em tempo real ------------------------------------------------ */
  function reconciliar(sincronizado) {
    let mudou = false;
    rotas.forEach((r) => {
      if (!r) return;
      r.paradas.forEach((p) => {
        const o = porId.get(p.id);
        if (!o || !ok(o)) { if (!p.removida && (sincronizado || o)) { p.removida = true; mudou = true; invalidar(r); } return; }
        if (p.removida) { p.removida = false; mudou = true; invalidar(r); }
        if (o.lat !== p.lat || o.lng !== p.lng) { p.lat = o.lat; p.lng = o.lng; mudou = true; invalidar(r); }
        if (o.nome !== p.nome) { p.nome = o.nome; mudou = true; }
      });
    });
    if (mudou) commit();
  }
  function aoMudarDados(lista, meta) {
    oficinas = lista; porId = new Map(lista.map((o) => [o.id, o])); indice(); dadosPronto = true;
    Mapa.setOficinas(lista); reconciliar(meta.sincronizado); atualizarBuscas();
    if (ui.cardId) { if (porId.has(ui.cardId)) { renderCard(); Mapa.destacar(porId.get(ui.cardId)); } else fecharCard(); }
    const sem = lista.filter((o) => !ok(o)).length;
    if (meta.sincronizado && sem && !sessionStorage.getItem('mapa_aviso_sem_coord') && !ui.escolhendoOrigem) {
      sessionStorage.setItem('mapa_aviso_sem_coord', '1');
      mostrarAviso(sem + ' oficina(s) sem coordenadas não aparecem no mapa.', 'Ver', () => { esconderAviso(); abrirAjustes(); });
    }
  }

  /* ------------------------------------------------ inicialização ------------------------------------------------ */
  function init() {
    $$('[data-ic]').forEach((e) => { e.innerHTML = ic(e.dataset.ic); });
    const v = $('#btnVoltar'); v.innerHTML = ic('voltar'); v.href = C.EQUIPECAS_ROTA_URL;
    Mapa.iniciar('mapa', {
      aoClicarOficina: (id) => abrirCard(id, false),
      aoClicarMapa: (ll) => {
        if (ui.escolhendoOrigem != null) {
          const i = ui.escolhendoOrigem; ui.escolhendoOrigem = null; esconderAviso();
          return setOrigem(i, { lat: ll.lat, lng: ll.lng, tipo: 'manual', label: 'Ponto escolhido no mapa' });
        }
        $('#resultadosBusca').classList.add('oculto'); if (ui.cardId) fecharCard();
      }
    });
    Mapa.setRotas(rotas); renderResumo(); renderRotas(); setSheet('meio');
    if (largo()) painel().classList.add('aberto');
    try { if (localStorage.getItem('equipecas_mapa_painel_recolhido') === '1') setRecolhido(true); } catch (_) {}
    $('#btnRecolher').onclick = () => setRecolhido(true); $('#btnAbrirPainel').onclick = () => setRecolhido(false);
    Dados.iniciar({ aoMudar: aoMudarDados, aoStatus: atualizarStatus });

    const busca = $('#busca'), box = $('#resultadosBusca');
    busca.addEventListener('input', () => { if (!busca.value.trim()) return box.classList.add('oculto'); box.classList.remove('oculto'); box.innerHTML = linhasRes(buscar(busca.value), 'topo'); });
    busca.addEventListener('focus', () => { if (busca.value.trim()) { box.classList.remove('oculto'); box.innerHTML = linhasRes(buscar(busca.value), 'topo'); } });
    busca.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const r = buscar(busca.value)[0]; if (r) { box.classList.add('oculto'); busca.blur(); abrirCard(r.id, true); } } });
    box.addEventListener('click', (e) => aoClicarResultado(e, 'topo'));
    document.addEventListener('click', (e) => { if (!e.composedPath().includes($('#buscaBox'))) box.classList.add('oculto'); });   // composedPath: o alvo pode ter sido redesenhado
    $('#buscaRota').addEventListener('input', atualizarBuscas);
    $('#resultadosRota').addEventListener('click', (e) => aoClicarResultado(e, 'rota'));

    $('#listaRotas').addEventListener('click', (e) => {
      const el = e.target.closest('[data-a]'); if (!el || el.matches('input')) return;
      if (el.matches('.rota-cab') && e.target.closest('button,svg')) { const b = e.target.closest('[data-a]'); if (b !== el) return acaoRota(b.dataset.a, b); }
      acaoRota(el.dataset.a, el);
    });
    $('#listaRotas').addEventListener('change', (e) => {
      const el = e.target.closest('[data-a="retorno"]'); if (!el) return;
      const r = rotas[+el.dataset.r]; if (r) { r.retorno = el.checked; invalidar(r); commit(); }
    });
    $('#resumo').addEventListener('click', (e) => { const el = e.target.closest('[data-a]'); if (el) acaoRota(el.dataset.a, el); });
    $('#btnEnquadrar').onclick = () => { const p = []; rotas.forEach((r) => { if (r && r.visivel) p.push(...pontosRota(r)); }); if (p.length) Mapa.ajustar(p); else Mapa.regiao(); };
    $('#btnRegiao').onclick = () => Mapa.regiao();

    $('#cardOficina').addEventListener('click', (e) => {
      const el = e.target.closest('[data-a]'); if (!el) return;
      const o = porId.get(ui.cardId); if (!o) return;
      if (el.dataset.a === 'fechar-card') fecharCard();
      else if (el.dataset.a === 'min-card') { ui.cardMin = !ui.cardMin; renderCard(); if (!largo()) Mapa.folga(ui.cardMin ? 0 : $('#cardOficina').offsetHeight); }
      else if (el.dataset.a === 'editar') pedirSenha(() => abrirEdicao(o.id));
      else if (el.dataset.a === 'toggle-rota') { const i = +el.dataset.r; if (noRota(i, o.id)) removerParada(i, o.id); else addParada(i, o.id); }
    });
    $('#btnSenhaOk').onclick = confirmarSenha;
    $('#inputSenha').addEventListener('keydown', (e) => { if (e.key === 'Enter') confirmarSenha(); });
    $('#btnSalvarEdicao').onclick = salvarEdicao;
    $('#formEditar').addEventListener('click', (e) => {
      if (!e.target.closest('[data-a="extrair"]')) return;
      const c = extrairCoords($('#f_mapsLink').value) || extrairCoords($('#f_lat').value + ',' + $('#f_lng').value);
      if (!c) return ($('#erroEditar').textContent = 'Não encontrei coordenadas nesse link. Cole um link completo do Google Maps (não encurtado).');
      $('#f_lat').value = c.lat; $('#f_lng').value = c.lng; $('#erroEditar').textContent = '';
    });
    $$('[data-fechar]').forEach((b) => b.addEventListener('click', () => { $('#' + b.dataset.fechar).classList.add('oculto'); if (b.dataset.fechar === 'modalSenha') senhaCb = null; }));
    $('#conteudoAjustes').addEventListener('click', (e) => {
      if (e.target.closest('[data-a="testar"]')) return testarConexao();
      const s = e.target.closest('[data-sem]'); if (s) { $('#modalAjustes').classList.add('oculto'); abrirCard(s.dataset.sem, false); }
    });
    $('#btnAjustesTop').onclick = abrirAjustes;
    $$('.tab-btn').forEach((b) => b.addEventListener('click', () => aba(b.dataset.tab)));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { $$('.modal').forEach((m) => m.classList.add('oculto')); box.classList.add('oculto'); } });
    addEventListener('resize', () => Mapa.redimensionar());

    const arr = $('#arrasto'); let y0 = null, h0 = 0, moveu = false;      // arrastar a folha inferior (celular)
    arr.addEventListener('pointerdown', (e) => { y0 = e.clientY; h0 = painel().offsetHeight; moveu = false; painel().style.transition = 'none'; arr.setPointerCapture(e.pointerId); });
    arr.addEventListener('pointermove', (e) => { if (y0 == null) return; if (Math.abs(y0 - e.clientY) > 4) moveu = true; painel().style.height = Math.max(92, Math.min(maxH(), h0 + (y0 - e.clientY))) + 'px'; });
    const fim = () => {
      if (y0 == null) return; const h = painel().offsetHeight; y0 = null; painel().style.transition = ''; painel().style.height = '';
      const alvos = { min: 92, meio: innerHeight * .46, cheio: maxH() }; let best = 'meio', bd = 1e9;
      if (!moveu) best = painel().classList.contains('s-min') ? 'meio' : painel().classList.contains('s-cheio') ? 'min' : 'cheio';
      else Object.keys(alvos).forEach((k) => { const d = Math.abs(alvos[k] - h); if (d < bd) { bd = d; best = k; } });
      setSheet(best);
    };
    arr.addEventListener('pointerup', fim); arr.addEventListener('pointercancel', fim);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
