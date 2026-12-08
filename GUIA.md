# Equipeças Mapa — guia de instalação, publicação e testes

App independente (HTML/CSS/JS puro, sem build) que lê as **oficinas oficiais** do mesmo Firebase do Equipeças Rota, mostra tudo num mapa e organiza até **4 rotas** por aparelho.

## A. Arquivos (todos na raiz do repositório)

| Arquivo | Para que serve |
|---|---|
| `index.html` | Tela, carrega MapLibre e Firebase 10.14.1 (mesma versão do Equipeças Rota) |
| `styles.css` | Visual (mesma paleta vermelha, Inter, cards, botões e barra inferior do Rota) |
| `config.js` | **Único** lugar de ajustes: coordenada da loja, região do mapa, estilo do mapa, URL do OSRM, senha, link de volta, cores das rotas |
| `firebase-config.js` | Configuração pública do Firebase — **cópia exata** da do Equipeças Rota (projeto `equipecas-rotas`) |
| `dados.js` | Firestore: `onSnapshot` de `oficinas_oficiais` + `oficinas_excluidas`; edição de oficina (transação) |
| `roteamento.js` | Otimização, cliente OSRM (cache, fila, retentativa), links do Google Maps |
| `geocodificacao.js` | Busca de endereço (rua) com o **mesmo Mapbox do Equipeças Rota** (mesmo token, mesmas regras, mesma contagem de usos) |
| `rotas-store.js` | Salva as rotas no `localStorage` do aparelho |
| `mapa.js` | Tudo do MapLibre (clusters, linhas, marcadores). Trocar de biblioteca = reescrever só este arquivo |
| `app.js` | Interface e fluxo |
| `testes-logica.js` | Testes automáticos da lógica (`node testes-logica.js`) |

## B. Firebase

- **Projeto:** o mesmo (`equipecas-rotas`). Nada a criar. `firebase-config.js` já veio copiado dos arquivos que você enviou.
- **Serviços:** apenas **Firestore** (já ativo). Sem Authentication, sem Functions, sem Storage.
- **Coleções usadas:** lê `oficinas_oficiais` e `oficinas_excluidas` (as lápides, para respeitar exclusões oficiais, igual ao Rota). **Nunca** lê `oficinas_pendentes`.
- **Regras do Firestore: nenhuma alteração é necessária.** Conferi o `regras.txt` enviado:
  - `oficinas_oficiais`: `allow read: if true` → o mapa lê.
  - `oficinas_excluidas`: `allow read: if true` → lápides lidas.
  - Edição: `allow update` exige dados válidos e `versao` = versão atual + 1. O app grava exatamente isso (transação, `merge`, `versao+1`, `atualizadoEm`), mexendo só em nome, endereço, cidade, estado, telefone, mapsLink, lat e lng. Não cria nem apaga documentos.
  - Não mexa nas regras. **Não** use `allow read, write: if true`.
- **Limite honesto da senha:** `3003` (a mesma do Rota) só existe no JavaScript. As regras não distinguem quem grava; quem conhecer o projeto consegue gravar dentro das validações. É uma trava contra toque acidental, não segurança. Proteção real exigiria login (Firebase Auth), o que o próprio Rota deixou de fora.
- **Chave de API restrita?** Se no Google Cloud você restringiu a chave por site (referrer), adicione o domínio novo (`SEU-USUARIO.github.io/*`) ou o Firestore vai recusar.
- **Cotas (plano Spark):** com o cache local do Firestore, a 1ª abertura lê ~330 documentos; as seguintes leem só o que mudou.
- **Testar a conexão:** abra o app → **Ajustes** → **Testar conexão** (mostra quantos documentos o servidor devolveu). A bolinha no topo fica verde quando sincronizou com o servidor, âmbar se está mostrando só cache, vermelha se houve erro.

## C. MapLibre + OpenFreeMap

- Carregados por `<script>` em `index.html` (MapLibre 4.7.1, via unpkg). O estilo é `https://tiles.openfreemap.org/styles/liberty` (claro, parecido com o Google Maps).
- **Não precisa de chave, token nem cadastro.** O OpenFreeMap é gratuito, mas sem garantia de disponibilidade; se um dia cair, troque `MAP_STYLE` em `config.js` por outro estilo vetorial.
- **Perímetro:** `REGIAO` (limite de arrastar/afastar) é um pouco maior que `VISTA_INICIAL` (o enquadramento ao abrir e o botão "Região"). Para afastar mais ou menos, mexa nesses dois números em `config.js` `[oeste, sul, leste, norte]`.
- **Sobre "não carregar o Brasil inteiro":** o mapa vetorial só baixa os blocos da tela. O que o app faz é **travar a navegação em Curitiba e região** (`REGIAO` em `config.js`: Fazenda Rio Grande, São José dos Pinhais, Rio Branco do Sul, Araucária, Mandirituba, Campo Largo…). Se existir uma oficina (ou ponto de partida) fora dessa área, o limite **cresce sozinho** para alcançá-la. Todas as 326 oficinas com coordenadas do backup enviado já cabem na região padrão.

## D. OSRM e otimização

- **Algoritmo:** reaproveita o do Rota (distâncias reais por via via OSRM `table`, com fallback em linha reta). Mudanças necessárias: a **partida entra no cálculo** e, com retorno, a **loja é o último ponto fixo**. Para até 12 paradas o resultado é **o ótimo exato**; acima disso usa vizinho-mais-próximo + 2-opt + or-opt.
- **Só roda no botão OTIMIZAR ROTA.** Antes disso há apenas uma linha tracejada provisória (sem chamar serviço). Qualquer mudança (adicionar, remover, reordenar, trocar partida, ligar/desligar retorno) volta a rota ao estado provisório.
- **Chamadas por otimização:** 1 `table` (ordem) + 1 `route` (desenho). Há cache em memória, 1 chamada por vez e pausa de ~1,1 s entre chamadas.
- **Serviço:** servidor demo público `router.project-osrm.org` (o mesmo que o Rota já usa). **Sem chave, mas sem garantia**: pode ficar lento, limitar uso ou sair do ar. Se falhar: a ordem é calculada em linha reta, a lista é preservada e aparece o aviso; o botão "Tentar desenhar o trajeto" refaz só o desenho.
- **Limite:** 80 pontos (partida + paradas + loja) por rota.
- **Trocar de serviço:** mude `OSRM_URL` em `config.js` para um OSRM próprio/outro compatível. Para outro tipo de serviço, basta um objeto com `matriz(coords)` e `rota(coords)` em `roteamento.js`.
- **Google Maps:** aceita no máximo 9 paradas intermediárias por link. Rotas maiores são divididas em **trechos encadeados** (botões "trecho 1/2…") na ordem otimizada.

## E. GitHub (passo a passo)

1. Em github.com → **New repository** → nome `equipecas-mapa` → **Public** → *Create repository* (sem README).
2. **Add file → Upload files** e arraste **todos os arquivos da pasta** (sem subpastas): `index.html`, `styles.css`, `config.js`, `firebase-config.js`, `dados.js`, `roteamento.js`, `rotas-store.js`, `mapa.js`, `app.js`, `testes-logica.js`, `GUIA.md`. → *Commit changes*.
3. **Settings → Pages** → *Source*: **Deploy from a branch** → Branch `main`, pasta `/ (root)` → **Save**.
4. Em ~1 minuto o endereço aparece no topo da página: `https://SEU-USUARIO.github.io/equipecas-mapa/`.
5. **Atualizar depois:** abra o arquivo no GitHub → lápis (editar) → *Commit*; ou **Add file → Upload files** com o mesmo nome (substitui). Aguarde ~1 min e use Ctrl+F5.
6. O GPS do celular só funciona em **https** (o GitHub Pages já é https).

## F. Botão no Equipeças Rota (mínimo possível)

No `index.html` do Rota já existe um atalho para o Entrega Fácil na barra inferior. Copie a mesma ideia (um `<a>` com a classe que já existe), trocando o endereço:

```html
<a class="tab-btn tab-link" href="https://SEU-USUARIO.github.io/equipecas-mapa/" aria-label="Abrir o Equipeças Mapa">
  <span class="ic"><!-- copie o <svg> de um botão vizinho --></span>Mapa
</a>
```

Nada mais no Rota muda. O botão "voltar" do Mapa já aponta para `https://jeanjs250sipriano-blip.github.io/equipecas-rotas/` (ajuste em `config.js` se mudar).

## G. Testes

**Já executados (ver relatório na conversa):** `node testes-logica.js` (13 testes: otimização exata e heurística, retorno à loja, Infinity na matriz, 40 paradas em ms, divisão em trechos do Google Maps, cache/retentativa do OSRM, persistência local) e um teste automatizado em navegador real (Chromium) **com MapLibre, Firebase e OSRM simulados**, cobrindo carga das 326 oficinas, pesquisa, 4 rotas, mesma oficina em 2 rotas, otimização com retorno, falha do OSRM, persistência após recarregar, card, senha, edição (payload) e GPS no celular simulado.

**Ainda precisa ser validado por você, com o serviço real** (não tinha rede aqui):
- [ ] Mapa aparece (ruas, bairros, nomes legíveis) e os números dos clusters aparecem. *Se os números sumirem, o nome da fonte `Noto Sans Bold` em `mapa.js` precisa ser ajustado.*
- [ ] Bolinha verde / "Testar conexão" mostra ~327 documentos.
- [ ] Editar uma oficina no celular e ver a mudança aparecer no computador sem recarregar (tempo real).
- [ ] Criar uma oficina nova pelo Rota e aprová-la: ela surge no mapa sozinha.
- [ ] No celular: criar rota → pedir permissão de localização → partida correta; negar a permissão → mensagem e "Tentar localização".
- [ ] Rota com retorno: o trajeto desenhado termina na Equipeças.
- [ ] Rota com mais de 10 paradas: botões "trecho 1/2…" abrem no Google Maps.
- [ ] Teste em iPhone e Android (Safari/Chrome), celular e tablet.

**Erros mais prováveis**
| Sintoma | Causa provável | O que fazer |
|---|---|---|
| Bolinha vermelha, `permission-denied` | Regras do Firestore diferentes das enviadas | Republicar o `regras.txt` do Rota |
| Bolinha vermelha, sem mensagem de regra | Chave de API restrita por site | Adicionar o domínio do GitHub Pages à chave |
| Mapa branco | Sem internet ou OpenFreeMap fora do ar | Abrir o Console (F12); trocar `MAP_STYLE` |
| "Servidor de rotas indisponível" | OSRM demo lento/limitando | Aguardar e usar "Tentar desenhar o trajeto" |
| Localização não funciona | Página sem https ou permissão negada | Usar o link https; liberar nas configurações do navegador |
| Oficina não aparece | Sem coordenadas | Ajustes → lista; Editar → "Extrair coordenadas do link" |
| Rota some | Dados do navegador limpos | As rotas são locais por aparelho (de propósito) |

## Observações sobre os dados
- Os documentos **não têm campo `bairro`**; o app mostra `cidade`/`estado` e, se algum dia existir `bairro`, ele aparece e entra na busca. Nada foi inventado nem criado nos documentos.
- 1 oficina do backup (**Kiko**, Umbará) está sem coordenadas: aparece em Ajustes e pode ser corrigida pelo Editar.
- Oficinas excluídas (lápide ou `deletada`) somem do mapa; se estiverem numa rota, ficam riscadas até você removê-las.

## H. Busca de endereço (Mapbox, igual ao Equipeças Rota)

- Na barra de busca do topo, digite uma rua e aperte **Enter** (ou toque em "🔎 Buscar … como endereço"). Aparecem até 5 resultados; ao tocar em um, o mapa vai até lá com um pino e o card oferece **"Usar como partida"** da rota ativa.
- Ao **editar uma oficina**, o campo "Buscar coordenadas pelo endereço" preenche latitude/longitude. Nada é aplicado sozinho: só quando você toca no resultado certo (mesma regra do Rota).
- A busca só roda quando você pede (Enter/botão), nunca a cada letra, e repete a mesma pergunta sem gastar cota (cache).
- **Token:** é o mesmo token público do Equipeças Rota, copiado de lá. No Mapbox ele é **restrito por URL**: se aparecer "O Mapbox recusou o token para este site", entre em account.mapbox.com → Access tokens → esse token → **URL restrictions** e adicione `https://SEU-USUARIO.github.io/equipecas-mapa/` (ou, se já estiver como `*.github.io`, nada a fazer).
- **Contagem de usos:** usa a mesma chave do Rota; como os dois apps ficam no mesmo domínio `github.io`, somam juntos. Aparece em **Ajustes → Buscas de endereço neste mês**.

## Novidades da versão 2 (uso no computador)
- Painel de rotas com **metade da tela** (botão **Tela cheia** alterna) e botão grande **Ocultar painel · ver o mapa**; quando oculto, fica um botão grande **Abrir rotas**. O mapa centraliza no espaço que sobra.
- **+ Nova rota** (até 4) no lugar dos 4 quadros vazios: a 1ª é azul, depois laranja, verde e amarela. Rotas fechadas ficam recolhidas.
- Pesquisa de oficinas maior, com termos destacados, até 40 resultados, botão com o nome da rota de destino e **Enter** adiciona o 1º resultado. A busca continua aberta depois de adicionar.
- Testes adicionais para conferir no real: busca de endereço (Mapbox) e painel em metade/tela cheia.

## Novidades da versão 3 (painel mais enxuto)
- Controles viraram uma **barra fina** (Ver tudo · Região · tela cheia · Ocultar). O resto do painel é só conteúdo.
- Em telas largas o painel se divide em **duas colunas**: **Oficinas** (pesquisa e lista A–Z, já aberta) à esquerda e **Rotas** (resumo, + Nova rota, cartões) à direita. Em telas mais estreitas elas se empilham.
- A etiqueta "→ Rota X" ao lado de *Oficinas* mostra para qual rota o botão "+ Rota" vai adicionar.
