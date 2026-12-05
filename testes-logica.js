/* Testes da lógica pura (sem navegador): node testes-logica.js */
const assert = require('assert');
const R = require('./roteamento.js');
const fs = require('fs');
let n = 0; const t = (nome, fn) => { try { const r = fn(); if (r && r.then) return r.then(() => { n++; console.log('✓', nome); }); n++; console.log('✓', nome); } catch (e) { console.error('✗', nome, '\n ', e.message); process.exitCode = 1; } };

// força bruta p/ comparar com a heurística
function permutacoes(a) { if (a.length <= 1) return [a]; return a.flatMap((x, i) => permutacoes(a.filter((_, j) => j !== i)).map((p) => [x, ...p])); }
function custoOrdem(m, ordem, temFim, n) { const c = [0, ...ordem.map((i) => i + 1)]; if (temFim) c.push(n + 1); let d = 0; for (let i = 0; i < c.length - 1; i++) d += m[c[i]][c[i + 1]]; return d; }
function rnd(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

(async () => {
  await t('haversine: Equipeças → centro de Curitiba ≈ 14 km', () => { const d = R.haversine({ lat: -25.538823, lng: -49.3014834 }, { lat: -25.4284, lng: -49.2733 }); assert(d > 11 && d < 14.5, d); });
  await t('coordsValidas rejeita nulo, texto, 0,0 e fora da faixa', () => {
    assert(!R.coordsValidas(null, null) && !R.coordsValidas('', '') && !R.coordsValidas(0, 0) && !R.coordsValidas(95, 10) && !R.coordsValidas('x', 1) && R.coordsValidas(-25.5, -49.3));
  });
  await t('otimização: ordem é permutação completa, com e sem retorno (100 casos aleatórios)', () => {
    const r = rnd(7);
    for (let k = 0; k < 100; k++) {
      const n = 1 + Math.floor(r() * 9), temFim = k % 2 === 0;
      const pts = Array.from({ length: n + 1 + (temFim ? 1 : 0) }, () => ({ lat: -25.4 - r() * .3, lng: -49.4 + r() * .3 }));
      if (temFim) pts[n + 1] = { lat: -25.538823, lng: -49.3014834 };
      const res = R.otimizarMatriz(R.matrizHaversine(pts), n, temFim);
      assert.deepStrictEqual([...res.ordem].sort((a, b) => a - b), Array.from({ length: n }, (_, i) => i));
    }
  });
  await t('otimização: até 7 paradas = solução ótima (força bruta), partida e loja fixas', () => {
    const r = rnd(42); let pior = 0;
    for (let k = 0; k < 40; k++) {
      const n = 4 + (k % 4), temFim = k % 2 === 0;
      const pts = Array.from({ length: n + 1 + (temFim ? 1 : 0) }, () => ({ lat: -25.4 - r() * .3, lng: -49.4 + r() * .3 }));
      const m = R.matrizHaversine(pts), res = R.otimizarMatriz(m, n, temFim);
      const otimo = Math.min(...permutacoes(Array.from({ length: n }, (_, i) => i)).map((o) => custoOrdem(m, o, temFim, n)));
      assert(Math.abs(res.distKm - custoOrdem(m, res.ordem, temFim, n)) < 1e-6, 'distKm inconsistente');
      pior = Math.max(pior, res.distKm / otimo - 1);
    }
    console.log('   pior desvio observado: ' + (pior * 100).toFixed(2) + '%');
    assert(pior < 1e-9, pior);
  });
  await t('15 paradas (heurística NN+2-opt+Or-opt): determinística e melhor que o melhor de 200 sorteios aleatórios', () => {
    const r = rnd(3); const n = 15, pts = Array.from({ length: n + 2 }, () => ({ lat: -25.4 - r() * .3, lng: -49.4 + r() * .3 }));
    const m = R.matrizHaversine(pts), a = R.otimizarMatriz(m, n, true), b = R.otimizarMatriz(m, n, true);
    assert.deepStrictEqual(a.ordem, b.ordem);
    let melhorAleat = Infinity; for (let k = 0; k < 200; k++) { const o = Array.from({ length: n }, (_, i) => i).sort(() => r() - .5); melhorAleat = Math.min(melhorAleat, custoOrdem(m, o, true, n)); }
    assert(a.distKm <= melhorAleat, 'heurística pior que sorteio aleatório'); assert(Math.abs(a.distKm - custoOrdem(m, a.ordem, true, n)) < 1e-6);
  });
  await t('retorno à loja muda o resultado (a loja entra no custo)', () => {
    // partida no extremo oeste, loja no extremo leste, paradas no meio
    const pts = [{ lat: -25.5, lng: -49.6 }, { lat: -25.5, lng: -49.2 }, { lat: -25.5, lng: -49.4 }, { lat: -25.5, lng: -49.3 }, { lat: -25.5, lng: -49.0 }];
    const aberto = R.otimizarMatriz(R.matrizHaversine(pts.slice(0, 4)), 3, false), fechado = R.otimizarMatriz(R.matrizHaversine(pts), 3, true);
    assert(fechado.distKm > aberto.distKm);
    assert.deepStrictEqual(aberto.ordem.length, 3);
  });
  await t('matriz com Infinity (sem ligação) → distKm não finito, sem travar', () => {
    const m = [[0, 1, Infinity], [1, 0, Infinity], [Infinity, Infinity, 0]];
    assert(!Number.isFinite(R.otimizarMatriz(m, 2, false).distKm));
  });
  await t('desempenho: 40 paradas reais do backup em < 3 s', () => {
    const arq = ['./backup_oficial_firebase.json', '../ref/equipecas-rotas-firebase-v4/backup_oficial_firebase.json'].find((f) => fs.existsSync(f));
    const d = arq ? JSON.parse(fs.readFileSync(arq, 'utf8')).oficinas.filter((o) => R.coordsValidas(o.lat, o.lng)).slice(0, 40)
      : Array.from({ length: 40 }, (_, i) => ({ lat: -25.4 - (i * 7 % 30) / 100, lng: -49.4 + (i * 11 % 30) / 100 }));
    const pts = [{ lat: -25.538823, lng: -49.3014834 }, ...d, { lat: -25.538823, lng: -49.3014834 }];
    const t0 = Date.now(), res = R.otimizarMatriz(R.matrizHaversine(pts), 40, true), ms = Date.now() - t0;
    console.log('   40 paradas: ' + ms + ' ms, ' + res.distKm.toFixed(1) + ' km (linha reta)');
    assert(ms < 3000);
  });
  await t('links do Google: 25 pontos → 3 trechos, ≤ 9 paradas intermediárias, trechos encadeados, ordem preservada', () => {
    const p = Array.from({ length: 25 }, (_, i) => ({ lat: -25 - i / 100, lng: -49 - i / 100 }));
    const l = R.linksGoogle(p);
    assert.strictEqual(l.length, 3);
    l.forEach((u) => assert((u.match(/%7C/g) || []).length <= 8));
    assert(l[0].includes('origin=-25.000000,-49.000000') && l[0].includes('destination=-25.100000,-49.100000') && l[1].includes('origin=-25.100000,-49.100000'));
    assert(l[2].includes('destination=-25.240000,-49.240000'));
    assert.strictEqual(R.linksGoogle(p.slice(0, 3)).length, 1);
  });
  await t('linkOficina: coords > mapsLink > endereço > null', () => {
    assert(R.linkOficina({ lat: -25.5, lng: -49.3, mapsLink: 'x' }).includes('query=-25.5,-49.3'));
    assert.strictEqual(R.linkOficina({ mapsLink: ' https://maps.app.goo.gl/x ' }), 'https://maps.app.goo.gl/x');
    assert(R.linkOficina({ endereco: 'Rua A, 1', cidade: 'Curitiba' }).includes('Rua%20A'));
    assert.strictEqual(R.linkOficina({}), null);
  });
  await t('provedor OSRM: cache (2ª chamada não vai à rede), repete em 503, converte metros em km, null → Infinity', async () => {
    let chamadas = 0, falhaUma = true;
    const fake = async (url) => {
      chamadas++;
      if (falhaUma) { falhaUma = false; return { ok: false, status: 503 }; }
      if (url.includes('/table/')) return { ok: true, status: 200, json: async () => ({ code: 'Ok', distances: [[0, 1500], [null, 0]] }) };
      return { ok: true, status: 200, json: async () => ({ code: 'Ok', routes: [{ distance: 2000, duration: 300, geometry: { coordinates: [[-49.3, -25.5], [-49.2, -25.4]] } }] }) };
    };
    const p = R.criarProvedorOsrm({ OSRM_URL: 'http://x', OSRM_INTERVALO_MS: 1 }, fake);
    const cs = [{ lat: -25.5, lng: -49.3 }, { lat: -25.4, lng: -49.2 }];
    const m = await p.matriz(cs); assert.strictEqual(m[0][1], 1.5); assert.strictEqual(m[1][0], Infinity);
    const antes = chamadas; await p.matriz(cs); assert.strictEqual(chamadas, antes);
    const r = await p.rota(cs); assert.strictEqual(r.distKm, 2); assert.strictEqual(r.durMin, 5); assert.strictEqual(r.geometria.length, 2);
  });
  await t('provedor OSRM: falha definitiva vira erro (o app preserva a lista)', async () => {
    const p = R.criarProvedorOsrm({ OSRM_URL: 'http://x', OSRM_INTERVALO_MS: 1 }, async () => ({ ok: false, status: 500 }));
    await assert.rejects(() => p.rota([{ lat: 1, lng: 1 }, { lat: 2, lng: 2 }]));
  });
  await t('RotasStore: salva e recarrega rotas, descarta lixo, ignora campos desconhecidos', () => {
    const mem = {}; global.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = v; } };
    require('./rotas-store.js');
    const S = global.RotasStore, r = S.nova(1);
    r.origem = { lat: -25.5, lng: -49.3, tipo: 'gps', label: 'x' }; r.retorno = true; r.paradas.push({ id: 'a', nome: 'A', lat: -25.4, lng: -49.2 }, { id: '', nome: 'sem id', lat: 1, lng: 1 }, { id: 'b', nome: 'B', lat: 'x', lng: 1 });
    r.otimizada = true; r.geometria = [[-49, -25], [-49.1, -25.1]]; r.distKm = 3.2;
    S.salvar([null, r, null, null]);
    const c = S.carregar();
    assert.strictEqual(c[0], null); assert.strictEqual(c[1].paradas.length, 1); assert(c[1].retorno && c[1].otimizada && c[1].origem.tipo === 'gps' && c[1].geometria.length === 2);
    mem['equipecas_mapa_rotas_v1'] = '{lixo'; assert.deepStrictEqual(S.carregar(), [null, null, null, null]);
  });
  console.log('\n' + n + ' testes passaram' + (process.exitCode ? ' (COM FALHAS)' : ''));
})();
