/**
 * dados.js — acesso ao Firestore (mesmo projeto do Equipeças Rota).
 * LÊ: oficinas_oficiais (onSnapshot) e oficinas_excluidas (lápides). NUNCA toca em oficinas_pendentes.
 * ESCREVE: somente a edição de uma oficina oficial JÁ EXISTENTE (transação, versao+1, como o servico-admin.js do Rota).
 * Rotas nunca passam por aqui.
 */
(function (global) {
  'use strict';
  const COL = global.FIRESTORE_COLECAO_OFICINAS || 'oficinas_oficiais';
  const COL_EXC = 'oficinas_excluidas';
  const CAMPOS = ['nome', 'endereco', 'cidade', 'estado', 'telefone', 'mapsLink', 'lat', 'lng'];

  let db = null, iniciado = false, desligar = [];
  const docs = new Map(), lapides = new Set();
  let status = { estado: 'conectando', cache: false, erro: null }, aoMudar = null, aoStatus = null, carregouOficiais = false, doServidor = false;

  function docParaOficina(doc) {
    const d = doc.data() || {};
    const num = (v) => (v != null && v !== '' && Number.isFinite(+v)) ? +v : null;
    return {
      id: doc.id,                       // ID do documento = identificação única
      nome: d.nome || '', endereco: d.endereco || null, cidade: d.cidade || null, estado: d.estado || null,
      telefone: d.telefone || null, mapsLink: d.mapsLink || '', bairro: d.bairro || null,
      lat: num(d.lat), lng: num(d.lng), verificada: !!d.verificada, deletada: !!d.deletada,
      versao: Number.isFinite(d.versao) ? d.versao : 0
    };
  }
  function setStatus(s) { status = Object.assign({}, status, s); if (aoStatus) aoStatus(status); }
  function lista() { return Array.from(docs.values()).filter((o) => !o.deletada && !lapides.has(o.id) && o.nome); }
  function notificar() { if (aoMudar) aoMudar(lista(), { sincronizado: doServidor, carregou: carregouOficiais }); }

  function iniciar(cbs) {
    if (iniciado) return true;                       // nunca cria listeners duplicados
    aoMudar = cbs.aoMudar; aoStatus = cbs.aoStatus;
    const cfg = global.FIREBASE_CONFIG;
    if (!cfg || !cfg.apiKey || String(cfg.apiKey).indexOf('COLOQUE_') === 0) { setStatus({ estado: 'erro', erro: 'firebase-config.js não preenchido.' }); return false; }
    if (typeof firebase === 'undefined') { setStatus({ estado: 'erro', erro: 'SDK do Firebase não carregou.' }); return false; }
    try {
      firebase.initializeApp(cfg);
      db = firebase.firestore();
      try { db.settings({ experimentalAutoDetectLongPolling: true, merge: true }); } catch (_) {}
      try { db.enablePersistence({ synchronizeTabs: true }).catch(() => {}); } catch (_) {}   // cache local (economiza leituras)
    } catch (e) { setStatus({ estado: 'erro', erro: e.message || String(e) }); return false; }
    iniciado = true;
    const erro = (err) => setStatus({ estado: navigator.onLine === false ? 'offline' : 'erro', erro: (err && err.code ? err.code + ': ' : '') + ((err && err.message) || err) });

    desligar.push(db.collection(COL).onSnapshot((snap) => {
      snap.docChanges().forEach((c) => { if (c.type === 'removed') docs.delete(c.doc.id); else docs.set(c.doc.id, docParaOficina(c.doc)); });
      carregouOficiais = true; doServidor = !snap.metadata.fromCache;
      setStatus({ estado: doServidor ? 'online' : (navigator.onLine === false ? 'offline' : 'conectando'), cache: snap.metadata.fromCache, erro: null });
      notificar();
    }, erro));
    desligar.push(db.collection(COL_EXC).onSnapshot((snap) => {
      snap.docChanges().forEach((c) => { if (c.type === 'removed') lapides.delete(c.doc.id); else lapides.add(c.doc.id); });
      if (carregouOficiais) notificar();
    }, () => { /* sem lápides: segue sem propagar exclusões */ }));
    global.addEventListener('pagehide', parar);
    return true;
  }
  function parar() { desligar.forEach((f) => { try { f(); } catch (_) {} }); desligar = []; }

  /** Edita uma oficina OFICIAL existente. Lista branca de campos; merge preserva campos desconhecidos. */
  async function salvar(id, campos, versaoBase) {
    if (!db) throw new Error('Firebase indisponível');
    const limpo = {};
    CAMPOS.forEach((c) => { limpo[c] = campos[c] === undefined ? null : campos[c]; });
    limpo.mapsLink = limpo.mapsLink || '';
    return db.runTransaction(async (tx) => {
      const ref = db.collection(COL).doc(id);
      const snap = await tx.get(ref);
      if (!snap.exists) return { erro: 'Esta oficina não existe mais no cadastro oficial.' };
      if ((await tx.get(db.collection(COL_EXC).doc(id))).exists) return { erro: 'Esta oficina foi excluída oficialmente.' };
      const atual = snap.data() || {}, v = Number.isFinite(atual.versao) ? atual.versao : 0;
      if (v !== versaoBase) return { conflito: true };
      tx.set(ref, Object.assign({}, limpo, { versao: v + 1, atualizadoEm: firebase.firestore.FieldValue.serverTimestamp() }), { merge: true });
      return { ok: true };
    });
  }
  /** Diagnóstico simples (só leitura) para o painel Ajustes. */
  async function testar() {
    if (!db) throw new Error('Firebase indisponível');
    const s = await db.collection(COL).get({ source: 'server' });
    return s.size;
  }

  global.Dados = { iniciar, parar, salvar, testar, lista, getStatus: () => status, CAMPOS };
})(window);
