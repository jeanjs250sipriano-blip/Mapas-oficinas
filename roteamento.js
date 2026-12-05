/**
 * roteamento.js — lógica de rotas SEM interface (roda no navegador e no Node, para testes).
 * Reaproveita do Equipeças Rota: haversine, coordsValidas, vizinho-mais-próximo (NN) + 2-opt sobre matriz
 * de distâncias OSRM e fallback em linha reta. Novidades: ponto de partida fixo, RETORNO opcional à loja
 * como último nó fixo, cache, fila com intervalo e geometria real do trajeto.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Roteamento = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function haversine(a, b) {
    const R = 6371, rad = (d) => d * Math.PI / 180;
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.asin(Math.sqrt(Math.max(0, s)));
  }
  function coordsValidas(lat, lng) {
    if (lat == null || lng == null || lat === '' || lng === '') return false;
    const la = +lat, ln = +lng;
    return Number.isFinite(la) && Number.isFinite(ln) && la >= -90 && la <= 90 && ln >= -180 && ln <= 180 && !(la === 0 && ln === 0);
  }
  function matrizHaversine(pts) {
    return pts.map((a) => pts.map((b) => haversine(a, b)));
  }

  /* ---- Otimização (nós: 0 = partida, 1..n = paradas, n+1 = loja quando há retorno) ---- */
  function custo(m, o) {
    let d = 0;
    for (let i = 0; i < o.length - 1; i++) {
      const t = m[o[i]][o[i + 1]];
      if (!Number.isFinite(t)) return Infinity;
      d += t;
    }
    return d;
  }
  function construirNN(m, n, temFim) {
    let melhor = null, melhorC = Infinity;
    for (let s = 1; s <= n; s++) {          // tenta cada parada como a 1ª (igual ao nnMelhorMatriz do Rota)
      const vis = new Set([s]), o = [0, s];
      while (o.length < n + 1) {
        const u = o[o.length - 1];
        let b = -1, bd = Infinity;
        for (let i = 1; i <= n; i++) if (!vis.has(i) && m[u][i] < bd) { bd = m[u][i]; b = i; }
        if (b < 0) for (let i = 1; i <= n; i++) if (!vis.has(i)) { b = i; break; }
        vis.add(b); o.push(b);
      }
      if (temFim) o.push(n + 1);
      const c = custo(m, o);
      if (!melhor || c < melhorC) { melhor = o; melhorC = c; }
    }
    return melhor;
  }
  function doisOpt(m, ordem, temFim) {
    let best = ordem.slice(), bc = custo(m, best), melhorou = true;
    const ultimo = best.length - (temFim ? 2 : 1);   // partida (0) e loja final nunca se movem
    while (melhorou) {
      melhorou = false;
      for (let i = 1; i < ultimo; i++) for (let j = i + 1; j <= ultimo; j++) {
        const nv = best.slice(0, i).concat(best.slice(i, j + 1).reverse(), best.slice(j + 1));
        const c = custo(m, nv);
        if (c + 1e-9 < bc) { best = nv; bc = c; melhorou = true; }
      }
    }
    return { caminho: best, custo: bc };
  }
  /** Or-opt: tenta mover 1 parada para outra posição (complementa o 2-opt do Rota). */
  function orOpt(m, ordem, temFim) {
    let best = ordem.slice(), bc = custo(m, best), melhorou = true;
    const ultimo = best.length - (temFim ? 2 : 1);
    while (melhorou) {
      melhorou = false;
      for (let i = 1; i <= ultimo; i++) for (let j = 1; j <= ultimo; j++) {
        if (i === j) continue;
        const nv = best.slice(); const [x] = nv.splice(i, 1); nv.splice(j, 0, x);
        const c = custo(m, nv);
        if (c + 1e-9 < bc) { best = nv; bc = c; melhorou = true; }
      }
    }
    return { caminho: best, custo: bc };
  }
  /** Solução EXATA (Held-Karp) para poucas paradas: partida fixa, loja final fixa quando há retorno. */
  function exato(m, n, temFim) {
    const T = 1 << n, dp = new Array(T * n).fill(Infinity), pai = new Int8Array(T * n).fill(-1);
    for (let j = 0; j < n; j++) dp[(1 << j) * n + j] = m[0][j + 1];
    for (let mask = 1; mask < T; mask++) for (let j = 0; j < n; j++) {
      const cur = dp[mask * n + j];
      if (!(mask & (1 << j)) || cur === Infinity) continue;
      for (let k = 0; k < n; k++) {
        if (mask & (1 << k)) continue;
        const nm = mask | (1 << k), v = cur + m[j + 1][k + 1];
        if (v < dp[nm * n + k]) { dp[nm * n + k] = v; pai[nm * n + k] = j; }
      }
    }
    let bj = -1, bc = Infinity;
    for (let j = 0; j < n; j++) { const v = dp[(T - 1) * n + j] + (temFim ? m[j + 1][n + 1] : 0); if (v < bc) { bc = v; bj = j; } }
    if (bj < 0) return null;
    const ordem = []; let mask = T - 1, j = bj;
    while (j >= 0) { ordem.push(j); const p = pai[mask * n + j]; mask &= ~(1 << j); j = p; }
    return { ordem: ordem.reverse(), distKm: bc };
  }
  /**
   * m: matriz (km) com n+1 nós (+1 se temFim). Retorna {ordem:[índices 0-based das paradas], distKm}.
   * Até 12 paradas: ótimo exato. Acima: NN + 2-opt + Or-opt (mesma base do Equipeças Rota).
   */
  function otimizarMatriz(m, n, temFim) {
    if (n < 1) return { ordem: [], distKm: 0 };
    if (n <= 12) { const e = exato(m, n, temFim); if (e) return e; }
    let caminho = construirNN(m, n, temFim), c = custo(m, caminho);
    if (n > 1) {
      for (let k = 0; k < 3; k++) {
        const a = doisOpt(m, caminho, temFim), b = orOpt(m, a.caminho, temFim);
        const melhorou = b.custo + 1e-9 < c; caminho = b.caminho; c = b.custo;
        if (!melhorou) break;
      }
    }
    return { ordem: caminho.slice(1, 1 + n).map((i) => i - 1), distKm: c };
  }

  /* ---- Cliente OSRM (substituível: qualquer objeto com matriz(coords) e rota(coords)) ---- */
  function criarProvedorOsrm(cfg, fetchFn) {
    const f = fetchFn || (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : null);
    const cacheM = new Map(), cacheR = new Map();
    let fila = Promise.resolve(), ultimo = 0;
    const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
    const chave = (cs) => cs.map((c) => (+c.lng).toFixed(6) + ',' + (+c.lat).toFixed(6)).join(';');
    function guardar(cache, k, v) { cache.set(k, v); if (cache.size > 30) cache.delete(cache.keys().next().value); }

    function agendar(fn) {   // 1 chamada por vez, com intervalo mínimo
      const p = fila.then(async () => {
        const w = (cfg.OSRM_INTERVALO_MS || 1000) - (Date.now() - ultimo);
        if (w > 0) await esperar(w);
        try { return await fn(); } finally { ultimo = Date.now(); }
      });
      fila = p.catch(() => {});
      return p;
    }
    async function pedir(url) {
      for (let t = 0; t < 2; t++) {
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), 15000) : null;
        try {
          const res = await f(url, ctrl ? { signal: ctrl.signal } : undefined);
          if ((res.status === 429 || res.status >= 500) && t === 0) { await esperar(1500); continue; }
          if (!res.ok) throw new Error('OSRM HTTP ' + res.status);
          return await res.json();
        } finally { if (timer) clearTimeout(timer); }
      }
      throw new Error('OSRM indisponível');
    }
    return {
      nome: 'OSRM',
      async matriz(coords) {
        const k = chave(coords);
        if (cacheM.has(k)) return cacheM.get(k);
        const data = await agendar(() => pedir(cfg.OSRM_URL + '/table/v1/driving/' + k + '?annotations=distance'));
        if (!data || data.code !== 'Ok' || !Array.isArray(data.distances)) throw new Error('OSRM: resposta inválida (matriz)');
        const m = data.distances.map((l) => l.map((v) => (v == null || !Number.isFinite(v)) ? Infinity : v / 1000));
        guardar(cacheM, k, m);
        return m;
      },
      async rota(coords) {
        const k = chave(coords);
        if (cacheR.has(k)) return cacheR.get(k);
        const data = await agendar(() => pedir(cfg.OSRM_URL + '/route/v1/driving/' + k + '?overview=full&geometries=geojson&steps=false'));
        const r = data && data.code === 'Ok' && data.routes && data.routes[0];
        if (!r || !r.geometry || !r.geometry.coordinates || r.geometry.coordinates.length < 2) throw new Error('OSRM: resposta inválida (trajeto)');
        const out = { geometria: r.geometry.coordinates, distKm: r.distance / 1000, durMin: r.duration / 60 };
        guardar(cacheR, k, out);
        return out;
      }
    };
  }

  /* ---- Links do Google Maps (limite do Maps: 9 paradas intermediárias por link → divide em trechos) ---- */
  function linksGoogle(pontos, modo) {
    const f = (p) => (+p.lat).toFixed(6) + ',' + (+p.lng).toFixed(6), links = [];
    let s = 0;
    while (s < pontos.length - 1) {
      const e = Math.min(s + 10, pontos.length - 1), way = pontos.slice(s + 1, e);
      let u = 'https://www.google.com/maps/dir/?api=1&origin=' + f(pontos[s]) + '&destination=' + f(pontos[e]) + '&travelmode=' + (modo || 'driving');
      if (way.length) u += '&waypoints=' + way.map(f).join('%7C');
      links.push(u); s = e;
    }
    return links;
  }
  /** Mesma prioridade do gerarLinkMapaOficina do Rota: coordenadas → mapsLink → endereço. */
  function linkOficina(o) {
    if (!o) return null;
    if (coordsValidas(o.lat, o.lng)) return 'https://www.google.com/maps/search/?api=1&query=' + o.lat + ',' + o.lng;
    if (o.mapsLink && String(o.mapsLink).trim()) return String(o.mapsLink).trim();
    const p = [o.endereco, o.cidade, o.estado].filter(Boolean).join(', ');
    return p ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(p) : null;
  }

  return { haversine, coordsValidas, matrizHaversine, otimizarMatriz, criarProvedorOsrm, linksGoogle, linkOficina };
});
