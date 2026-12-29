# Br-virtual — Cidades Reais do Brasil em Escala 1:1

**▶ Jogar agora: https://br-virtual.pages.dev**

> Antes chamado Olinda Virtual — o mundo começou por Olinda (PE) e cresce para o Brasil inteiro.

![Olinda Virtual — cidade histórica, mar e pôr do sol neon](assets/banner-olinda-virtual.webp)

> **Um mundo virtual jogável de cidades reais brasileiras, onde também é
> possível fazer as tarefas da vida real**: comprar no mercado e no shopping,
> dirigir pelas ruas de verdade, pagar conta na lotérica, tomar uma cerveja
> no bar, ir a show e teatro, depositar e sacar no banco — resumindo, fazer
> no virtual tudo que também é possível na vida real, com empresas, comércios
> e órgãos de verdade oferecendo seus serviços dentro do mundo.

![Quatro Cantos e o Sítio Histórico de Olinda em 3D](docs/images/quatro-cantos.jpg)

| | |
|---|---|
| **Versão atual** | `0.2.0` — mapa real + arquitetura colonial |
| **Primeira cidade** | Olinda (PE) — Sítio Histórico e entorno |
| **Escala** | 1:1 (1 unidade do mundo = 1 metro real) |
| **Construções reais** | 7.222 plantas do OpenStreetMap · 6.633 com altura medida por LiDAR (PE3D) |
| **Vias reais** | 854 trechos · 340 ruas nomeadas |
| **Pontos reais** | 239 comerciais e públicos (restaurantes, lojas, igrejas, Prefeitura, polícia, Correios…) — registro em [`data/partners.json`](data/partners.json) |
| **Relevo** | Terreno real do LiDAR PE3D/MDT (as ladeiras de Olinda de verdade) |
| **Status** | Protótipo navegável em produção no Cloudflare Pages (PWA instalável), em desenvolvimento ativo |

---

## Índice

- [A visão](#a-visão)
- [O que se quer alcançar](#o-que-se-quer-alcançar)
- [Como o mundo se conecta com a vida real](#como-o-mundo-se-conecta-com-a-vida-real)
- [Parceiros: quem oferece serviço dentro do mundo](#parceiros-quem-oferece-serviço-dentro-do-mundo)
- [Plano de expansão](#plano-de-expansão)
- [Estado atual — o que já existe](#estado-atual--o-que-já-existe)
- [Galeria](#galeria)
- [Como funciona por dentro](#como-funciona-por-dentro)
- [Fontes de dados e licenças](#fontes-de-dados-e-licenças)
- [Como rodar](#como-rodar)
- [Controles](#controles)
- [Estrutura do repositório](#estrutura-do-repositório)
- [Roadmap](#roadmap)
- [Fluxo de desenvolvimento](#fluxo-de-desenvolvimento)
- [Versões e releases](#versões-e-releases)
- [Limitações honestas](#limitações-honestas)
- [Segurança, privacidade e regras do mundo](#segurança-privacidade-e-regras-do-mundo)
- [Documentação complementar](#documentação-complementar)

---

## A visão

Jogos de mundo aberto recriam cidades fictícias. Projetos recentes começaram a
recriar cidades reais em escala 1:1 para roleplay. **Este projeto vai um passo
além: a cidade real, jogável, conectada à economia e aos serviços reais.**

A pessoa entra com seu avatar, anda ou dirige pelas ruas reais da cidade,
entra numa loja de verdade, compra um produto de verdade, paga via Pix e
recebe em casa ou retira no local. Depois pode encontrar amigos numa praça,
assistir a um show, ir ao teatro, resolver um serviço público, passar no
banco — tudo dentro do mesmo mundo, na geografia real da cidade.

Olinda é o ponto de partida: cidade histórica, patrimônio da humanidade,
ladeiras, casarões coloridos, igrejas seculares e o Carnaval mais famoso do
Brasil. Se funciona em Olinda, funciona em qualquer cidade do país — porque o
mundo **não é desenhado à mão**: ele é gerado a partir de dados geográficos
reais e licenciados, cidade após cidade, com o mesmo processo repetível.

## O que se quer alcançar

1. **A cidade real como plataforma** — cada rua, casarão, igreja, mercado e
   praça no lugar certo, em escala 1:1, com o relevo real. Quem conhece a
   cidade se reconhece nela; quem não conhece, aprende a cidade de verdade.
2. **Comércio real dentro do mundo** — lojas, mercados, restaurantes, bares e
   shoppings parceiros com catálogo, preço e estoque reais, compra via Pix,
   retirada ou entrega. O comerciante ganha uma vitrine 3D na rua real dele,
   sem precisar saber nada de 3D.
3. **Serviços reais dentro do mundo** — ingressos para shows, teatro e
   eventos; agendamento e informação de órgãos públicos; serviços financeiros
   somente através de instituições parceiras oficiais (nunca pedindo senha de
   banco dentro do jogo).
4. **Vida social e cultural** — presença de outros jogadores, encontros,
   eventos ao vivo, festas populares recriadas no lugar real: o Carnaval de
   Olinda nas ladeiras de Olinda, com bonecos gigantes e frevo.
5. **Turismo virtual com pé no real** — visitar a cidade antes de ir, conhecer
   a história de cada ponto, e converter a visita virtual em visita real,
   compra real e serviço real para a economia local.
6. **Expansão nacional** — de Olinda para Pernambuco, de Pernambuco para as
   capitais, das capitais para o Brasil inteiro conectado.

## Como o mundo se conecta com a vida real

O projeto tem **duas camadas** que evoluem juntas:

### 1. O mundo 3D
A cidade gerada de dados reais (ruas, plantas dos prédios, relevo, pontos de
interesse), com arquitetura fiel ao lugar — em Olinda, casarões coloniais de
telha cerâmica e fachadas coloridas, igrejas brancas com torres sineiras.
Avatar, veículos, outros jogadores, eventos e clima social acontecem aqui.

### 2. A plataforma do parceiro
Um painel simples onde o comerciante, a empresa ou o órgão público cadastra
produtos, preços, estoque, horários, ingressos e serviços — e isso aparece
automaticamente dentro da loja dele no mundo 3D. Quem vende não precisa
entender de jogo; quem joga compra de verdade.

**Ordem de entrada dos serviços** (do mais simples ao mais regulado):

| Etapa | Serviços |
|---|---|
| 1 | Comércio local, restaurantes, bares, delivery e retirada |
| 2 | Turismo, cultura, shows, teatro e ingressos |
| 3 | Shopping, imobiliárias, cursos e serviços agendáveis |
| 4 | Órgãos públicos: informação, agendamento e acompanhamento |
| 5 | Banco e lotérica: **somente** via instituição parceira oficial |

## Parceiros: quem oferece serviço dentro do mundo

- **Comerciantes e lojistas** — especialmente os que hoje não têm site nem
  vitrine digital: ganham presença no mapa real da própria rua.
- **Empresas e marcas** — lojas-âncora, shoppings, redes e franquias.
- **Cultura e eventos** — teatros, casas de show, museus, festas populares.
- **Órgãos públicos** — prefeitura, secretarias e serviços ao cidadão.
- **Instituições financeiras** — apenas integrações oficiais e reguladas.

**Modelos de receita previstos:** assinatura do parceiro, comissão sobre
vendas e ingressos, pontos comerciais premium no mundo, publicidade em
outdoors e fachadas virtuais, patrocínio de eventos, itens cosméticos de
avatar/veículo/casa e planos premium para empresas e órgãos.

**Entrada gratuita para o usuário**, pagamento real via Pix desde o MVP;
moeda virtual somente para itens do jogo. Sem criptomoeda antes de existir
público.

## Plano de expansão

A ideia original do projeto, em ordem:

1. **Olinda (PE) completa**, como na vida real — começando pelo Sítio
   Histórico, o coração da cidade.
2. **Pernambuco** — expandir para as demais cidades do estado.
3. **Capitais do Brasil** — construir cada capital e conectar todas.

As cidades se conectam inicialmente por pontos de viagem (aeroporto,
rodoviária, portal de viagem), não por milhares de quilômetros contínuos de
estrada. Como cada cidade é gerada pelo mesmo processo a partir de dados
reais, expandir é repetir o processo com um novo recorte geográfico — e
refinar a fidelidade local de cada lugar.

## Estado atual — o que já existe

### Fase 4 — pontos completos, atendente virtual, avatar e carro novos (em produção desde 29/12/2026)
- **Todos os pontos comerciais e públicos do recorte: 239** (antes
  189), extraídos do OSM como nó, via ou relação — alimentação 66,
  comércio 40, cultura/turismo 32, público 32, lazer 21, religião 21,
  hospedagem 18, serviços 8, saúde 1. Contato público do OSM quando
  existe (28 com telefone, 12 com site, 13 com horário); 28 sem nome
  no OSM entram identificados como tal, sem nome inventado.
- **Registro de parceiros** [`data/partners.json`](data/partners.json)
  (gerado por `tools/build_partners.py`, preserva o funil ao
  regenerar): id estável, nome, categoria/grupo, lat/lon,
  endereço/telefone/site públicos, status `nao_contatado`,
  atendimento sugerido (IA ou humano) e serviços sugeridos por
  categoria. Fluxo contatar → ativar → catálogo → atendente →
  pedidos/Pix em [`docs/PARCEIROS.md`](docs/PARCEIROS.md).
- **No jogo**: pinos coloridos por grupo (ligável/desligável, legenda
  com contagens, só no entorno para não poluir), busca cobrindo os
  239 pontos, 189 com porta/interior e **atendente virtual atrás do
  balcão** (uniforme por tipo de ponto, idle de respiração) — o
  futuro agente de IA ou humano em home office. Painel do ponto com
  status "ainda não ativado", contato público e botão "Quero ativar
  meu ponto" (placeholder documentado, não envia nada). Órgãos
  públicos (Prefeitura, polícia, Correios, fórum, clínica, lotérica)
  com interior de balcão/guichês/espera.
- **Avatar e carro conforme os conceitos aprovados**: avatar de
  proporções humanas reais (~1,75 m), camiseta/jeans/tênis com tecido
  procedural, rosto com olhos/nariz/boca/orelhas/cabelo, cotovelo e
  joelho animados; hatch vermelho de perfil extrudado, pintura
  metálica com verniz, vidros com reflexo, faróis/lanternas, grade,
  maçanetas, retrovisores, rodas com pneu e aro de liga, placa
  genérica. Sem asset externo pago.

### Refinamento visual e de alinhamento (refinos 2–51, em produção desde 29/12/2026)
- **Rua alinhada com a fachada real**: a largura genérica por classe
  do OSM punha calçada dentro dos casarões nas ruas estreitas
  (medido: 5,3% dos pontos de calçada dentro de uma planta). Agora
  cada trecho mede a distância real até a fachada dos dois lados e
  pista/calçada são limitadas a esse vão (invasão de calçada: 0%);
  a fita da rua é subdividida a cada 6 m para seguir a ladeira, e
  cruzamentos não tremem mais (z-fighting).
- **Prédio assentado na ladeira**: a parede desce em fundação de
  pedra até abaixo do terreno mais baixo da planta (antes 225
  prédios flutuavam mais de 0,5 m na borda de baixo; agora 1, no
  limite do clamp de 7 m).
- **Visual menos "desenho"**: texturas procedurais com relevo
  (bump) de reboco caiado com manchas/escorridos, telha cerâmica
  peça a peça, paralelepípedo irregular, asfalto gasto com trincas,
  calçada de concreto com juntas e grão de terreno; paleta colonial
  dessaturada, vidro escuro nas janelas, oclusão de contato na base
  dos prédios, copas de árvore irregulares e névoa de maresia.
  Sem asset pago ou licenciado — tudo gerado em código, 100% Free.

### v0.2.0 — arquitetura colonial (atual)
- **Casarões coloniais** sobre as plantas reais: telhado inclinado de telha
  cerâmica com beiral, fachadas nas cores vivas de Olinda (amarelo, azul,
  verde, rosa, laranja, vermelho) com moldura branca, cornija, portas e
  janelas em arco com venezianas e peitoril. A porta principal fica na
  parede voltada para a rua.
- **Igrejas** brancas com detalhes amarelos, duas torres sineiras com sino,
  cobertura piramidal, cruz, óculo redondo, portas em arco e janelas nas
  laterais — com a direção real da fachada registrada para as principais:
  Carmo, Sé, São Bento, São Francisco e Misericórdia.
- Fora do núcleo histórico, paleta mais sóbria e parte dos telhados plana,
  como nos bairros do entorno — e detalhe concentrado onde é casarão de
  verdade, para o celular continuar leve.
- **Joystick de toque** para andar no celular (arrastar para olhar, pinça
  para aproximar).

### v0.1.0 — mapa real
- Pipeline repetível de dados reais: OpenStreetMap (ruas, plantas, pontos)
  + elevação real, projetados em metros locais na escala 1:1.
- Protótipo Three.js navegável: avatar nos Quatro Cantos, busca por rua ou
  ponto, minimapa real clicável, rótulos dos pontos de referência, modos
  andar e voar, HUD com rua mais próxima, coordenadas e altitude reais.

![Antes e depois — dos blocos genéricos aos casarões e igrejas](docs/images/comparativo-antes-depois.jpg)

## Galeria

**Casarões do Sítio Histórico, de perto** — telha, cor viva, arco e veneziana:

![Casarões coloridos do Sítio Histórico](docs/images/casaroes.jpg)

**Igreja do Carmo** — duas torres sineiras, sino, óculo, cruz e porta em arco:

![Igreja do Carmo com as duas torres](docs/images/igreja-do-carmo.jpg)

**Alto da Sé** — a catedral sobre a ladeira, com a cidade em volta:

![Alto da Sé](docs/images/alto-da-se.jpg)

**Vista de cima do recorte atual** — Sítio Histórico e entorno:

![Vista de cima do Sítio Histórico](docs/images/vista-de-cima.jpg)

**No celular:**

<img src="docs/images/celular.jpg" alt="Olinda Virtual no celular" width="320" />

## Como funciona por dentro

**Não desenhamos a cidade à mão. Geramos a cidade de dados reais.**

```
OpenStreetMap (Overpass) ──┐
                           ├─► tools/build_world.py ─► public/data/*.json ─► Three.js
PE3D LiDAR (MDE+MDT 1 m) ──┤     projeção em metros 1:1     mundo compacto     mundo 3D
Terrain Tiles/SRTM ────────┘     terreno, alturas, ruas, POIs  (fallback fora do PE3D)
```

1. **`tools/fetch_osm.py`** baixa do OpenStreetMap (via Overpass API) os
   prédios, vias, áreas e pontos nomeados do recorte da cidade.
2. **`tools/build_world.py`** projeta latitude/longitude em metros locais
   (x = leste, z = sul, y = altitude; **1 unidade = 1 metro**), monta o
   terreno do MDT do PE3D (SRTM só fora da cobertura), deriva a altura
   medida de cada prédio (`MDE − MDT` sobre a planta, via
   `tools/pe3d_heights.py`), encaixa ruas/prédios/pontos no relevo e
   gera o JSON compacto do mundo.
3. **`src/main.ts`** monta a cena Three.js: terreno, mar, áreas, ruas que
   acompanham o relevo, árvores, rótulos, minimapa, busca, avatar e HUD.
4. **`src/buildings.ts`** veste as plantas reais com a arquitetura do lugar:
   paredes extrudadas da planta, telhados inclinados, fachadas, portas,
   janelas e igrejas — tudo mesclado em poucas malhas para rodar leve.

Recorte atual: Sítio Histórico e entorno imediato (Alto da Sé, Quatro Cantos,
Carmo, Varadouro e orla próxima), caixa geográfica
`(-8.0240, -34.8630) → (-8.0040, -34.8420)`, origem em
`lat -8.0140, lon -34.8525`. Ainda **não** é Olinda inteira — é o primeiro
pedaço, completo e navegável, sobre o qual o resto cresce.

Detalhes em [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md).

## Fontes de dados e licenças

| Dado | Fonte | Licença |
|---|---|---|
| Ruas, plantas dos prédios, áreas e pontos | © OpenStreetMap contributors | ODbL 1.0 (atribuição exibida no produto) |
| Terreno e altura dos prédios | PE3D — Pernambuco Tridimensional/APAC (LiDAR MDE+MDT 1 m) | Atribuição exibida; rasters não redistribuídos |
| Elevação fora da cobertura PE3D | Terrain Tiles (Tilezen/Mapzen, AWS Open Data), incluindo SRTM | Atribuições do projeto Tilezen |
| Código e arte originais deste repositório | Clodoaldo Silva | Source-available: estudo/contribuição livres; **revenda e uso comercial só com licença comercial escrita e pagamento ao criador** ([`LICENSE.md`](LICENSE.md)) |

Regras que o projeto segue desde o início:

- **Nada de Google Maps/Earth/Street View** sem licença.
- **Nada de fachada, logo ou marca real** de empresa sem autorização do
  parceiro.
- **Nada de foto de terceiro** sem licença compatível.
- Correções de fato da cidade (rua, nome, ponto) devem ser feitas no próprio
  OpenStreetMap, beneficiando todo mundo — e o mundo é regenerado.

Detalhes em [`docs/FONTES_DE_DADOS.md`](docs/FONTES_DE_DADOS.md).

## Como rodar

Pré-requisitos: Node.js 18+ e Python 3.10+ (só para regenerar os dados).

```bash
npm install
npm run dev        # desenvolvimento, com recarregamento automático
npm run build      # build de produção em dist/
npm run preview    # serve o build de produção localmente
```

Regenerar o mundo a partir dos dados reais (nova cidade = novo recorte):

```bash
pip install -r requirements-tools.txt
npm run data       # baixa o OSM e reconstrói public/data/*.json
```

Deep-links úteis para conferência visual:

```
?place=Igreja%20do%20Carmo&dist=95&height=26&yaw=180
?place=Quatro%20Cantos&dist=85&height=22
```

## Controles

| Ação | Computador | Celular |
|---|---|---|
| Andar | `W A S D` ou setas | Joystick na tela |
| Olhar | Arrastar o mouse | Arrastar o dedo |
| Aproximar | Roda do mouse | Pinça |
| Correr | `Shift` | Botão **Correr** |
| Pular | `Espaço` | Botão **Pular** |
| Entrar/sair de prédio ou do carro | `E` perto da porta/carro | Botão **Entrar/Sair** |
| Dirigir | `W/S` acelera/freia, `A/D` vira | Joystick (cima/baixo acelera, lados viram) |
| Câmera do carro (externa/interior) | `C` dirigindo | Botão **Câmera** |
| Voar (vista de cima) | `F` ou botão de modo; `Q`/`E` desce/sobe | Botão de modo |
| Ir a um ponto | Botões de referência, busca ou minimapa | Idem |

O avatar nasce nos **Quatro Cantos** e o carro fica estacionado
perto dali (quadrado azul no minimapa). Os pinos coloridos são os
239 pontos comerciais/públicos (botão **Pontos** liga/desliga, com
legenda por grupo). Ponto com porta na fachada da rua: aproxime-se,
entre, veja o atendente virtual no balcão e o painel do ponto. Deep-links de conferência:
`?place=Mercado da Ribeira&mode=inside`, `?mode=car`, `?mode=car&cam=interior`,
`?place=Igreja do Carmo&mode=fly&dist=90&height=35`.

## Estrutura do repositório

```
olinda-virtual/
├── index.html                  # página e HUD
├── src/
│   ├── main.ts                 # cena, controles, câmera, HUD, minimapa, busca
│   ├── gameplay.ts             # avatar, colisão, portas, interiores, carro
│   ├── buildings.ts            # arquitetura: casarões, igrejas, telhados
│   ├── streets.ts              # ruas, calçadas, árvores, postes, céu
│   └── style.css               # interface
├── tools/
│   ├── fetch_osm.py            # baixa dados reais do OpenStreetMap
│   ├── build_world.py          # gera o mundo em metros 1:1 com relevo
│   └── build_partners.py       # gera o registro de parceiros
├── public/data/
│   └── olinda-sitio-historico.json   # mundo gerado (dados ODbL)
├── data/
│   └── partners.json           # registro de pontos p/ contato e ativação
├── docs/
│   ├── ARQUITETURA.md          # decisões técnicas
│   ├── FONTES_DE_DADOS.md      # fontes, licenças e limites
│   ├── ROADMAP.md              # fases do projeto
│   ├── PLANO-REFINAMENTO.md    # diagnóstico, referência e fases de fidelidade
│   ├── PARCEIROS.md            # fluxo de ativação e atendente virtual
│   ├── PROCESSO.md             # fluxo main/develop e organização
│   └── images/                 # capturas do mundo
├── CHANGELOG.md                # histórico de versões
├── LICENSE.md                  # licença do código/arte originais
└── README.md                   # este documento
```

## Roadmap

Resumo — detalhe e checkboxes em [`docs/ROADMAP.md`](docs/ROADMAP.md).

- [x] **Fase 0 — Mapa real**: pipeline OSM + elevação, protótipo navegável 1:1
- [x] **Fase 1 — Fidelidade**: casarões coloniais e igrejas com torres
- [ ] **Fase 2 — Jogabilidade**: colisão, entrar nos prédios/lojas, veículos
- [ ] **Fase 3 — Parceiros**: painel do comerciante, catálogo, Pix, pedidos
- [ ] **Fase 4 — Social**: contas, presença, multijogador, chat, eventos
- [ ] **Fase 5 — Cidade completa**: Olinda inteira, depois Pernambuco
- [ ] **Fase 6 — Brasil conectado**: capitais ligadas por viagem virtual

## Fluxo de desenvolvimento

Este projeto **não tem fim** — ele cresce cidade a cidade, fase a fase. Por
isso o repositório é organizado como um produto profissional, pronto para
ser apresentado a parceiros e investidores a qualquer momento:

| Branch | Papel |
|---|---|
| `main` | Versão **aprovada e estável**. É o que vale, o que se mostra e o que ganha tag/release. Publicada no **Cloudflare Pages** (produção): https://br-virtual.pages.dev (migrada da Vercel em 29/12/2026; projeto na Vercel pausado) |
| `develop` | **Testes e desenvolvimento**. Toda novidade nasce e é conferida aqui primeiro. Publicada na **Netlify** (teste): https://olinda-virtual-preview.netlify.app |

Regras do fluxo:

1. Novidade entra na `develop` (direto ou por branch de funcionalidade).
2. Conferência na `develop`: build verde e, para mudança visual, capturas
   antes/depois no desktop e no celular.
3. Aprovado, sobe para a `main` por **pull request** `develop → main`.
4. Cada subida relevante para a `main` ganha **versão, tag, release no
   GitHub e entrada no `CHANGELOG.md`**.
5. Nada experimental vai direto para a `main`.

## Versões e releases

O projeto usa [versionamento semântico](https://semver.org/lang/pt-BR/):
`MAIOR.MENOR.CORREÇÃO`. Cada versão publicada ganha **tag e release no
GitHub** com as notas do que mudou, e entrada no
[`CHANGELOG.md`](CHANGELOG.md).

| Versão | Data | Entrega |
|---|---|---|
| `0.2.0` | 2026-12-21 | Casarões coloniais, igrejas com torres, joystick de celular |
| `0.1.0` | 2026-12-21 | Mapa real do Sítio Histórico em 3D, escala 1:1 |

## Limitações honestas

- **Altura medida na maioria dos imóveis**: 6.633 dos 7.222 prédios
  (91,8%) têm altura do LiDAR do PE3D; os 589 restantes seguem
  estimados (sem retorno válido do LiDAR na planta). A **cor e a
  fachada reais**, imóvel a imóvel, ainda são pelo padrão colonial e
  pedem levantamento fotográfico — próximo passo, começando pelos
  pontos-chave.
- Sem colisão com prédios, sem interiores, sem veículos dirigíveis ainda.
- Sem contas, multijogador, chat, parceiros ou compras reais ainda.
- O recorte é o Sítio Histórico e entorno — não Olinda inteira.
- O terreno vem do MDT de 1 m amostrado numa grade de ~14 m: as
  ladeiras são reais, mas degraus e meio-fio individuais não aparecem
  na grade (as calçadas são modeladas pela Fase 1).
- O nome `olinda-virtual` é provisório, até a marca definitiva do projeto.

## Segurança, privacidade e regras do mundo

- **Nunca pedir senha de banco dentro do jogo.** Dinheiro real só via Pix e
  instituições parceiras oficiais.
- Bebida alcoólica e conteúdo adulto exigem verificação de idade.
- Contas, moderação, antifraude e LGPD entram antes de qualquer transação
  real com público.
- Dados geográficos derivados do OpenStreetMap permanecem sob ODbL, com
  atribuição visível no produto.

## Documentação complementar

- [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md) — como o mundo é gerado e
  renderizado, decisões e limites técnicos.
- [`docs/FONTES_DE_DADOS.md`](docs/FONTES_DE_DADOS.md) — fontes, licenças,
  atribuições e o que não usar sem autorização.
- [`docs/ROADMAP.md`](docs/ROADMAP.md) — fases, checkboxes e próximos passos.
- [`docs/PLANO-REFINAMENTO.md`](docs/PLANO-REFINAMENTO.md) — diagnóstico
  honesto do que falta, como a referência (Verdadeiro RJ) é feita, decisão
  de stack/fontes de dados (PE3D sim, Google Maps não) e fases de
  refinamento com critérios de aceite visuais.
- [`docs/PROCESSO.md`](docs/PROCESSO.md) — fluxo main/develop, versões,
  releases e organização do repositório para parceiros e investidores.
- [`CHANGELOG.md`](CHANGELOG.md) — o que mudou em cada versão.

---

*Olinda primeiro. Depois Pernambuco. Depois o Brasil inteiro, conectado —
com a vida real acontecendo dentro do mundo.*

---

## Apoie o projeto

O **Br-virtual** é desenvolvido de forma independente. Quem apoia agora ajuda a
manter o refinamento contínuo deste mundo virtual de Olinda/Recife — e entra para a história do projeto, com crédito público dedicado
por tipo de contribuição e vantagens reais para quem acreditou desde o começo.

| | |
|---|---|
| **Pix (chave aleatória)** | `bde7ca55-faa9-4589-8a0f-abe387172552` |
| **Nome** | Clodoaldo Conceição Silva |

Confira o nome **Clodoaldo Conceição Silva** antes de confirmar o pagamento.
A contribuição é voluntária, de qualquer valor, sem promessa de data de
lançamento, e **não compra licença comercial**: revenda, uso comercial,
sublicenciamento ou produto derivado comercial continuam exigindo licença
comercial escrita e pagamento ao criador, conforme a licença deste repositório.

### 🏆 Contribuidores Fundadores

Quem apoiar financeiramente **durante o desenvolvimento, antes do lançamento
oficial**, é reconhecido como **Contribuidor Fundador** e recebe:

- **Créditos para sempre** na área dedicada aos Fundadores, neste README e nos
  créditos do projeto;
- **Selo de Fundador** junto ao nome nos créditos;
- **Acesso antecipado** a prévias e versões de teste, quando houver;
- **Acesso gratuito ao projeto quando ele estiver pronto e for lançado**, na
  versão base, para uso pessoal.

O acesso gratuito do Fundador é pessoal e não inclui licença comercial,
revenda ou uso comercial do projeto.

### Categorias de contribuição e créditos

Cada forma de ajudar tem sua própria área de créditos — porque dinheiro, código,
conteúdo e teste são contribuições diferentes, e todas merecem reconhecimento:

| Categoria | Como contribuir | Reconhecimento |
|---|---|---|
| 🏆 **Contribuidores Fundadores** | Apoio financeiro durante o desenvolvimento, antes do lançamento | Créditos permanentes com selo de Fundador, acesso antecipado a prévias quando houver e acesso gratuito à versão base de uso pessoal no lançamento |
| 💚 **Apoio de Custo** | Pix de qualquer valor para ajudar nos custos do projeto | Nome na área de créditos de Apoio de Custo |
| 🛠️ **Desenvolvimento** | Código, correção ou melhoria com Pull Request mergeado | Nome na área de créditos de Desenvolvimento |
| 📸 **Conteúdo e Referência** | Fotos livres, dados ou material de referência com autorização de uso | Nome na área de créditos de Conteúdo e Referência |
| 🧪 **Testes e Comunidade** | Testar no aparelho, reportar defeitos, revisar, divulgar e ajudar outros usuários | Nome na área de créditos de Testes e Comunidade |

### Como entrar nos créditos

1. Contribua da forma que preferir — Pix, Pull Request, conteúdo autorizado ou
   testes e comunidade.
2. Comente na [discussion de apoio](https://github.com/clodoaldosilva608/Br-virtual/discussions/8) dizendo que quer entrar nos
   créditos e em qual categoria. **Não poste comprovante, documento nem dado
   bancário publicamente.**
3. Seu nome só é publicado **com a sua autorização**, do jeito que você indicar
   (nome, apelido ou usuário do GitHub).

### Créditos de quem apoia

#### 🏆 Contribuidores Fundadores

_Seja o primeiro a apoiar e inaugure esta área._

#### 💚 Apoio de Custo

_Seja o primeiro a apoiar e inaugure esta área._

#### 🛠️ Desenvolvimento

_Seja o primeiro a contribuir e inaugure esta área._

#### 📸 Conteúdo e Referência

_Seja o primeiro a contribuir e inaugure esta área._

#### 🧪 Testes e Comunidade

_Seja o primeiro a contribuir e inaugure esta área._

Obrigado por acreditar no **Br-virtual** desde o começo.
