/**
 * mapa.js — tudo que fala com o MapLibre. O app só usa esta interface (Mapa.*),
 * então trocar de biblioteca/provedor de mapa não exige mexer no resto.
 */
(function (global) {
  'use strict';
  const C = global.APP_CONFIG, VALIDA = (a, b) => global.Roteamento.coordsValidas(a, b);
  let map, pronto = false, fila = [], cb = {}, geo = { type: 'FeatureCollection', features: [] }, tGeo = null, tLim = null;
  let mkRotas = [], mkLoja = null, mkOrigens = [], mkPino = null;
  const PAD = { top: 0, bottom: 0, left: 0, right: 0 };   // área coberta por painéis (a câmera centraliza no que sobra)
  const comPad = (x) => ({ top: x + PAD.top, bottom: x + PAD.bottom, left: x + PAD.left, right: x + PAD.right });
  const ATUAL = { oficinas: [], rotas: [null, null, null, null] };

  const aoPronto = (fn) => (pronto ? fn() : fila.push(fn));
  const vazio = () => ({ type: 'FeatureCollection', features: [] });
  const linha = (cs, t) => ({ type: 'Feature', properties: { t }, geometry: { type: 'LineString', coordinates: cs } });

  function iniciar(id, callbacks) {
    cb = callbacks || {};
    const [w, s, e, n] = C.REGIAO, [vw, vs, ve, vn] = C.VISTA_INICIAL;
    map = new maplibregl.Map({
      container: id, style: C.MAP_STYLE, bounds: [[vw, vs], [ve, vn]], fitBoundsOptions: { padding: 10 },
      maxBounds: [[w, s], [e, n]], minZoom: 7.5, maxZoom: 19, attributionControl: false, dragRotate: false, pitchWithRotate: false
    });
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    map.on('load', montar);
    map.on('error', (ev) => console.warn('[mapa]', ev && ev.error ? ev.error.message : ev));
    return map;
  }

  function montar() {
    map.addSource('oficinas', { type: 'geojson', data: geo, cluster: true, clusterRadius: 42, clusterMaxZoom: 13 });
    map.addSource('sel', { type: 'geojson', data: vazio() });
    for (let i = 0; i < 4; i++) map.addSource('r' + i, { type: 'geojson', data: vazio() });

    map.addLayer({ id: 'cl', type: 'circle', source: 'oficinas', filter: ['has', 'point_count'], paint: {
      'circle-color': ['step', ['get', 'point_count'], '#EF6A6F', 10, '#E34A50', 30, '#C42B31'],
      'circle-radius': ['step', ['get', 'point_count'], 11, 10, 14, 30, 18],
      'circle-opacity': .82, 'circle-stroke-width': 2, 'circle-stroke-color': 'rgba(255,255,255,.9)' } });
    map.addLayer({ id: 'cl-n', type: 'symbol', source: 'oficinas', filter: ['has', 'point_count'],
      layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-allow-overlap': true },
      paint: { 'text-color': '#fff' } });
    map.addLayer({ id: 'pt', type: 'circle', source: 'oficinas', filter: ['!', ['has', 'point_count']], paint: {
      'circle-color': '#D91F26', 'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 3, 14, 5, 17, 7],
      'circle-stroke-width': 1.5, 'circle-stroke-color': '#fff' } });
    map.addLayer({ id: 'sel', type: 'circle', source: 'sel', paint: {
      'circle-radius': 12, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-width': 3, 'circle-stroke-color': '#0F172A' } });
    // linhas das rotas ficam ABAIXO dos pontos das oficinas
    for (let i = 0; i < 4; i++) {
      const cor = C.ROTAS[i].cor, src = 'r' + i;
      map.addLayer({ id: src + 'p', type: 'line', source: src, filter: ['==', ['get', 't'], 'p'], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': cor, 'line-width': 3, 'line-opacity': .85, 'line-dasharray': [1.5, 1.8] } }, 'cl');
      map.addLayer({ id: src + 'c', type: 'line', source: src, filter: ['==', ['get', 't'], 'r'], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#fff', 'line-width': 8, 'line-opacity': .9 } }, 'cl');
      map.addLayer({ id: src + 'r', type: 'line', source: src, filter: ['==', ['get', 't'], 'r'], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': cor, 'line-width': 5 } }, 'cl');
    }
    realcarCidades();
    map.on('click', (e) => {
      const b = [[e.point.x - 12, e.point.y - 12], [e.point.x + 12, e.point.y + 12]];
      const fs = map.queryRenderedFeatures(b, { layers: ['cl', 'pt'] });
      if (!fs.length) { if (cb.aoClicarMapa) cb.aoClicarMapa(e.lngLat); return; }
      const f = fs[0];
      if (f.properties.cluster_id != null) {
        map.getSource('oficinas').getClusterExpansionZoom(f.properties.cluster_id).then((z) => map.easeTo({ center: f.geometry.coordinates, zoom: z + .5 })).catch(() => {});
      } else if (cb.aoClicarOficina) cb.aoClicarOficina(f.properties.id);
    });
    map.on('mousemove', (e) => {
      const b = [[e.point.x - 8, e.point.y - 8], [e.point.x + 8, e.point.y + 8]];
      map.getCanvas().style.cursor = map.queryRenderedFeatures(b, { layers: ['cl', 'pt'] }).length ? 'pointer' : '';
    });
    mkLoja = new maplibregl.Marker({ element: el('div', 'mk-loja', '<span>⌂</span><b>' + C.LOJA.label + '</b>'), anchor: 'bottom' })
      .setLngLat([C.LOJA.lng, C.LOJA.lat]).addTo(map);
    pronto = true;
    fila.splice(0).forEach((f) => f());
  }
  /* Nomes de cidades mais fortes (e visíveis em zooms menores). Mexe só nos rótulos de lugares do estilo base. */
  function realcarCidades() {
    try {
      const ids = [];
      (map.getStyle().layers || []).forEach((l) => {
        if (l.type !== 'symbol' || l['source-layer'] !== 'place') return;
        ids.push(l.id);
        if (!/city|town/.test(l.id)) return;
        map.setLayerZoomRange(l.id, 0, 24);
        map.setLayoutProperty(l.id, 'text-size', ['interpolate', ['linear'], ['zoom'], 7, 13, 11, 18, 14, 22]);
        map.setLayoutProperty(l.id, 'text-padding', 2);
        map.setPaintProperty(l.id, 'text-color', '#111827');
        map.setPaintProperty(l.id, 'text-halo-color', '#ffffff');
        map.setPaintProperty(l.id, 'text-halo-width', 2);
      });
      console.info('[mapa] camadas de lugares do estilo:', ids.join(', '));
    } catch (e) { console.warn('[mapa] não foi possível realçar cidades:', e && e.message); }
  }
  function el(tag, cls, html) { const e = document.createElement(tag); e.className = cls; if (html != null) e.innerHTML = html; return e; }

  /* ---- oficinas (um setData, nada de recriar o mapa) ---- */
  function setOficinas(lista) {
    ATUAL.oficinas = lista;
    geo = { type: 'FeatureCollection', features: lista.filter((o) => VALIDA(o.lat, o.lng)).map((o) => ({
      type: 'Feature', properties: { id: o.id, nome: o.nome }, geometry: { type: 'Point', coordinates: [o.lng, o.lat] } })) };
    clearTimeout(tGeo);
    tGeo = setTimeout(() => aoPronto(() => { map.getSource('oficinas').setData(geo); limites(); }), 120);
  }

  /* ---- rotas: linhas + marcadores numerados ---- */
  function setRotas(rotas) {
    ATUAL.rotas = rotas;
    aoPronto(() => {
      mkRotas.forEach((m) => m.remove()); mkOrigens.forEach((m) => m.remove()); mkRotas = []; mkOrigens = [];
      rotas.forEach((r, i) => {
        const src = map.getSource('r' + i);
        if (!r) { src.setData(vazio()); return; }
        const vis = r.visivel ? 'visible' : 'none';
        ['p', 'c', 'r'].forEach((s) => map.setLayoutProperty('r' + i + s, 'visibility', vis));
        const pts = (r.origem ? [[r.origem.lng, r.origem.lat]] : []).concat(r.paradas.filter((p) => !p.removida).map((p) => [p.lng, p.lat]));
        if (r.retorno) pts.push([C.LOJA.lng, C.LOJA.lat]);
        const fs = [];
        if (pts.length > 1 && !(r.otimizada && r.geometria)) fs.push(linha(pts, 'p'));     // provisória (tracejada)
        if (r.otimizada && r.geometria) fs.push(linha(r.geometria, 'r'));                  // trajeto real pelas ruas
        src.setData({ type: 'FeatureCollection', features: fs });
        if (!r.visivel) return;
        const dx = (i - 1.5) * 9, cfg = C.ROTAS[i];
        r.paradas.forEach((p, k) => {
          if (p.removida) return;
          const e = el('div', 'mk-num', String(k + 1));
          e.style.background = cfg.cor; e.style.color = cfg.texto; e.title = p.nome;
          e.addEventListener('click', (ev) => { ev.stopPropagation(); if (cb.aoClicarOficina) cb.aoClicarOficina(p.id); });
          mkRotas.push(new maplibregl.Marker({ element: e, offset: [dx, 0] }).setLngLat([p.lng, p.lat]).addTo(map));
        });
        if (r.origem && r.origem.tipo !== 'loja') {
          const e = el('div', 'mk-origem', '<i></i><b>R' + (i + 1) + '</b>'); e.style.setProperty('--c', cfg.cor); e.title = 'Partida da ' + r.nome;
          mkOrigens.push(new maplibregl.Marker({ element: e }).setLngLat([r.origem.lng, r.origem.lat]).addTo(map));
        }
      });
      limites();
    });
  }

  /* ---- câmera ---- */
  function focar(o, mudarZoom) {
    aoPronto(() => {
      const opt = { center: [o.lng, o.lat], duration: 700, padding: comPad(0) };
      if (mudarZoom) opt.zoom = Math.max(map.getZoom(), 15.5);
      map.easeTo(opt);
    });
  }
  function destacar(o) {
    aoPronto(() => map.getSource('sel').setData(o && VALIDA(o.lat, o.lng)
      ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [o.lng, o.lat] } }] } : vazio()));
  }
  function ajustar(pontos, opts) {
    const ps = pontos.filter((p) => VALIDA(p.lat, p.lng));
    if (!ps.length) return;
    aoPronto(() => {
      const b = new maplibregl.LngLatBounds();
      ps.forEach((p) => b.extend([p.lng, p.lat]));
      map.fitBounds(b, Object.assign({ padding: comPad(70), maxZoom: 16, duration: 700 }, opts || {}));
    });
  }
  function regiao() { const [w, s, e, n] = C.VISTA_INICIAL; aoPronto(() => map.fitBounds([[w, s], [e, n]], { padding: comPad(10), duration: 700 })); }
  function redimensionar() { if (map) map.resize(); }
  function margem(m) { Object.assign(PAD, { top: 0, bottom: 0, left: 0, right: 0 }, m || {}); aoPronto(() => map.easeTo({ padding: comPad(0), duration: 250 })); }
  function pino(lat, lng) {
    limparPino();
    aoPronto(() => { mkPino = new maplibregl.Marker({ element: el('div', 'mk-pino', '<i></i>'), anchor: 'bottom' }).setLngLat([lng, lat]).addTo(map); });
  }
  function limparPino() { if (mkPino) { mkPino.remove(); mkPino = null; } }

  /* Limite de navegação = região padrão + (oficinas/origens fora dela). Só cresce quando há algo distante. */
  function limites() {
    clearTimeout(tLim);
    tLim = setTimeout(() => {
      const [w, s, e, n] = C.REGIAO;
      let W = w, S = s, E = e, N = n;
      const abre = (lat, lng) => { if (!VALIDA(lat, lng)) return; W = Math.min(W, lng - .12); E = Math.max(E, lng + .12); S = Math.min(S, lat - .12); N = Math.max(N, lat + .12); };
      ATUAL.oficinas.forEach((o) => abre(o.lat, o.lng));
      ATUAL.rotas.forEach((r) => { if (r && r.origem) abre(r.origem.lat, r.origem.lng); });
      try { map.setMaxBounds([[W, S], [E, N]]); } catch (_) {}
    }, 200);
  }

  global.Mapa = { iniciar, setOficinas, setRotas, focar, destacar, ajustar, regiao, redimensionar, margem, pino, limparPino, get map() { return map; } };
})(window);
