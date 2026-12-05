/**
 * rotas-store.js — rotas ficam SOMENTE neste aparelho (localStorage). Nada vai ao Firebase.
 * 4 posições fixas: rotas[0..3] = null (não criada) ou objeto de rota.
 */
(function (global) {
  'use strict';
  const CHAVE = 'equipecas_mapa_rotas_v1';

  function nova(i) {
    return { nome: 'Rota ' + (i + 1), visivel: true, retorno: false, origem: null, paradas: [],
             otimizada: false, geometria: null, distKm: null, durMin: null, metodo: null, aviso: null };
  }
  function sanear(r, i) {
    if (!r || typeof r !== 'object') return null;
    const b = nova(i), ok = (p) => p && Number.isFinite(+p.lat) && Number.isFinite(+p.lng);
    return Object.assign(b, {
      nome: String(r.nome || b.nome).slice(0, 40), visivel: r.visivel !== false, retorno: !!r.retorno,
      origem: ok(r.origem) ? { lat: +r.origem.lat, lng: +r.origem.lng, tipo: r.origem.tipo || 'manual', label: String(r.origem.label || ''), em: r.origem.em || null } : null,
      paradas: (Array.isArray(r.paradas) ? r.paradas : []).filter((p) => p && p.id && ok(p)).map((p) => ({ id: String(p.id), nome: String(p.nome || ''), lat: +p.lat, lng: +p.lng, removida: !!p.removida })),
      otimizada: !!r.otimizada,
      geometria: Array.isArray(r.geometria) && r.geometria.length > 1 ? r.geometria : null,
      distKm: Number.isFinite(r.distKm) ? r.distKm : null, durMin: Number.isFinite(r.durMin) ? r.durMin : null,
      metodo: r.metodo || null, aviso: r.aviso || null
    });
  }
  function carregar() {
    try {
      const j = JSON.parse(localStorage.getItem(CHAVE) || 'null');
      if (j && Array.isArray(j.rotas)) return [0, 1, 2, 3].map((i) => sanear(j.rotas[i], i));
    } catch (e) { console.warn('[rotas] leitura local falhou:', e); }
    return [null, null, null, null];
  }
  function salvar(rotas) {
    try { localStorage.setItem(CHAVE, JSON.stringify({ versao: 1, rotas })); return true; }
    catch (e) { console.warn('[rotas] não foi possível salvar:', e); return false; }
  }
  global.RotasStore = { nova, carregar, salvar, sanear };
})(typeof window !== 'undefined' ? window : globalThis);
