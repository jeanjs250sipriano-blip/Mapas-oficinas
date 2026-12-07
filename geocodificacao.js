/**
 * geocodificacao.js — busca de endereço (rua, número, bairro) com o MESMO serviço do Equipeças Rota
 * (Mapbox Geocoding, país BR, viés Curitiba, até 5 resultados). Não precisa de API do Google Maps.
 * O token é o token público do Equipeças Rota (restrito por URL no painel do Mapbox — ver GUIA.md).
 * Só consulta quando o usuário pede (Enter/botão), nunca a cada letra, para poupar a cota.
 * A contagem de usos usa a MESMA chave do Rota ('equipecas-mapbox-usos'), então os dois apps somam juntos
 * (o localStorage é compartilhado entre páginas do mesmo domínio github.io).
 */
(function (global) {
  'use strict';
  /* Token copiado do Equipeças Rota (montagem em memória, igual ao original) */
  const TOKEN = (function(){
    /* Peças codificadas — montagem só em memória (token atual restrito por URL) */
    const _b = [
      'cGsuZXlKMQ==',
      'SWpvaWE=',
      'bVZoYmk=',
      'MXphWEJ5YQ==',
      'V0Z1YjI=',
      'cHpJaXdpWQ==',
      'U0k2SW0=',
      'TnRkR1I=',
      'NVlqUmpNag==',
      'RXhOVzA=',
      'eWVIQjRaVw==',
      'cGljSFI=',
      'NWNEUWlmUQ==',
      'LjJWWTk=',
      'dDFmXzQ=',
      'N2EzWDdoNw==',
      'RzN2OXI=',
      'QQ=='
    ];
    try {
      return _b.map(function(x){
        try { return atob(x); } catch(e) { return ''; }
      }).join('');
    } catch(e) { return ''; }
  })()
  const CHAVE_USOS = 'equipecas-mapbox-usos', cache = new Map();

  function lerUsos() {
    try { const d = JSON.parse(localStorage.getItem(CHAVE_USOS) || 'null'); if (d) return { total: +d.total || 0, porMes: (d.porMes && typeof d.porMes === 'object') ? d.porMes : {}, ultimoUso: d.ultimoUso || null }; } catch (_) {}
    return { total: 0, porMes: {}, ultimoUso: null };
  }
  const chaveMes = () => { const a = new Date(); return a.getFullYear() + '-' + String(a.getMonth() + 1).padStart(2, '0'); };
  function registrarUso() {
    const d = lerUsos(), m = chaveMes();
    d.total += 1; d.porMes[m] = (+d.porMes[m] || 0) + 1; d.ultimoUso = new Date().toISOString();
    try { localStorage.setItem(CHAVE_USOS, JSON.stringify(d)); } catch (_) {}
  }
  const usosMes = () => +lerUsos().porMes[chaveMes()] || 0;

  async function buscar(texto) {
    const q = String(texto || '').trim();
    if (q.length < 3) throw new Error('Digite ao menos 3 caracteres do endereço.');
    const k = q.toLowerCase();
    if (cache.has(k)) return cache.get(k);
    if (!TOKEN) throw new Error('Token do Mapbox ausente.');
    const url = 'https://api.mapbox.com/geocoding/v5/mapbox.places/' + encodeURIComponent(q) + '.json?access_token=' + encodeURIComponent(TOKEN) +
      '&country=BR&proximity=-49.2731,-25.4284&limit=5&language=pt';
    registrarUso();
    const res = await fetch(url);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(body.message || body.error || ('HTTP ' + res.status)); e.status = res.status; throw e; }
    const lista = (Array.isArray(body.features) ? body.features : []).map((f) => {
      const c = f.center || (f.geometry && f.geometry.coordinates) || [null, null], ctx = Array.isArray(f.context) ? f.context : [];
      const get = (p) => { const h = ctx.find((x) => String(x.id || '').startsWith(p)); return h ? (h.text || h.name || '') : ''; };
      const titulo = [f.text || f.place_name || '', f.address ? String(f.address) : ''].filter(Boolean).join(', ');
      const bairro = get('neighborhood') || get('locality'), cidade = get('place'), uf = get('region');
      return { lat: c[1] != null ? +c[1] : null, lng: c[0] != null ? +c[0] : null, titulo: titulo || f.place_name || 'Resultado',
        sub: [bairro, cidade, uf].filter(Boolean).join(' — ') || f.place_name || '', cidade: cidade || null, estado: uf ? String(uf).slice(0, 2).toUpperCase() : null };
    }).filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng));
    cache.set(k, lista);
    return lista;
  }
  function mensagemErro(e) {
    const t = String((e && e.message) || e), st = e && e.status;
    if (st === 401 || st === 403 || /forbidden|unauthorized/i.test(t)) return 'O Mapbox recusou o token para este site. Adicione o endereço do Equipeças Mapa nas URLs permitidas do token (GUIA.md).';
    if (st === 429) return 'Limite de buscas do Mapbox atingido. Tente mais tarde.';
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'Sem internet.';
    return 'Falha na busca de endereço: ' + t;
  }
  global.Geo = { buscar, mensagemErro, usosMes };
})(window);
