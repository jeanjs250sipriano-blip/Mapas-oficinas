/**
 * config.js — ÚNICO lugar com os ajustes do Equipeças Mapa.
 * Tudo aqui foi tirado do Equipeças Rota (loja, senha, Firebase) ou é escolha técnica documentada no GUIA.md.
 */
window.APP_CONFIG = {
  /* Loja Equipeças (mesma coordenada de SEDE_EQUIPECAS no app.js do Equipeças Rota) */
  LOJA: { lat: -25.538823, lng: -49.3014834, label: 'Equipeças' },

  /* Vista inicial / botão "Região" [oeste, sul, leste, norte]: Curitiba, SJP, Fazenda Rio Grande, Araucária, Rio Branco do Sul, Mandirituba... */
  VISTA_INICIAL: [-49.85, -25.92, -48.95, -25.12],

  /* Limite de navegação: um pouco maior que a vista inicial, para dar folga de arrastar/afastar.
     Se existir oficina/origem fora dele, o limite cresce sozinho. */
  REGIAO: [-50.05, -26.1, -48.75, -24.95],

  /* Mapa vetorial claro do OpenFreeMap (sem chave, sem cadastro). Trocar de provedor = trocar esta URL de estilo. */
  MAP_STYLE: 'https://tiles.openfreemap.org/styles/liberty',

  /* Roteamento: servidor demo público do OSRM (o mesmo que o Equipeças Rota já usa). Sem chave, sem garantia. */
  OSRM_URL: 'https://router.project-osrm.org',
  OSRM_INTERVALO_MS: 1100,   // pausa mínima entre chamadas (uso educado do servidor público)
  MAX_PONTOS_OSRM: 80,       // mesmo limite do Equipeças Rota (origem + paradas + loja)

  /* Trava operacional já usada no Equipeças Rota (admin-service.js). NÃO é segurança real. */
  SENHA_OPERACIONAL: '3003',

  /* Link do botão "voltar" */
  EQUIPECAS_ROTA_URL: 'https://jeanjs250sipriano-blip.github.io/equipecas-rotas/',

  /* Cores das 4 rotas */
  ROTAS: [
    { cor: '#2563EB', nome: 'Azul',    texto: '#fff' },
    { cor: '#F97316', nome: 'Laranja', texto: '#fff' },
    { cor: '#16A34A', nome: 'Verde',   texto: '#fff' },
    { cor: '#EAB308', nome: 'Amarela', texto: '#1F2937' }
  ]
};
