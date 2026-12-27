# Refino 19 — Centro Histórico como vertical slice jogável

Local, sem push/deploy/merge, sobre Refinos 11–18 validados.
Direção do dono: plataforma urbana/digital twin, Centro
Histórico primeiro, comércio real só com aceite, repartições
com atendente, física/colisões e realismo extremo **sem
inventar fonte, marca/logotipo, órgão/loja/catálogo/preço**.

**Limite honesto do ambiente**: a base completa de Olinda
(`olinda-sitio-historico.json`/orla) não está neste ambiente —
os dados locais são o eixo Recife Encruzilhada/Campo Grande/
Arruda/Aflitos. Por isso o slice é **associação sobre o dado
carregado**: nó só existe onde POI/landmark/via nomeados
comprovam o lugar; na base completa ele acende nos lugares
reais, no eixo local ele prova que **nada é inventado** (0 nó,
0 tri, 0 draw). Cor/fachada/planta interna reais continuam
exigindo orto PE3D/foto/Mapillary — tipologia/inferência são
declaradas, do dossiê `REFERENCIAS-SITIO-HISTORICO.md` e do
piloto `PILOTO-QUATRO-CANTOS.md` (paleta amostrada da rua, sem
cor levantada imóvel a imóvel).

## Associação estrita (núcleo puro `src/historic-core.ts`)

- Nós: Alto da Sé/Catedral da Sé, Quatro Cantos, Amparo
  (ponto/igreja/Rua do Amparo), Mosteiro de São Bento,
  Convento de São Francisco/N. Sra. das Neves, Mercado da
  Ribeira e ladeira histórica nomeada (Misericórdia/Amparo/
  Sé) — sempre pelo nome real do dado, com dedupe por
  tipo+proximidade e via sem duplicar sobre o nó vizinho
  (Amparo/Misericórdia encontram os Quatro Cantos).
- Falso amigo recusado, provado no eixo real: "Rua São Bento"
  não é o mosteiro, POI com "Francisco" no nome não é o
  convento, "Rua Ladeira de Pedra" não vira Centro Histórico.
- Ladeira genérica só entra no slice se passar a ≤120 m de um
  nó associado **e** tiver declividade medida ≥4% (média) ou
  ≥8% (trecho) dos pontos reais da via. Declividade é medida
  (`roadSlope`), nunca afirmada pelo nome.
- Contexto/rumo de pouso por nó (`historicContext`/
  `historicSpawnYaw`): HUD mostra o contexto do lugar
  (tipologia declarada) e o avatar nasce olhando p/ o marco/
  porta, ao longo da rua no Amparo e morro acima na ladeira.

## Rua/fachada/vegetação/mobiliário/placas (`src/historic.ts`)

Builder fundido em segundo plano (não bloqueia o carregamento
cedo), 2 draws p/ o slice inteiro, tetos rígidos com rollback
do nó inteiro (2.600 tris/48 colisores por nó, 18.000 tris
globais). Peça só nasce em ponto provado fora de pista e fora
de planta, com folga da peça, espaçamento entre peças e base
sem barranco — calçada estreita sem recuo comprovado não
ganha banca/banco invadindo a passagem.

Tipologia do dossiê, sem marca/texto/figura copiada: placa
turística marrom lisa com faixa branca, banco de madeira,
floreira com bougainvillea, banca genérica de toldo colorido
(sem produto/preço), palmeira de adro, mureta branca com
coroamento de pedra (segmentos com vão, não fecha passagem),
colunata genérica + plataforma do mercado só com frente ≥12 m
e recuo ≥2,6 m comprovados, corrimão só em ladeira com
declividade medida ≥6%. Colisor sólido/macio registrado por
peça no PhysicsWorld do Refino 14. Fachada colonial, parale-
lepípedo das ladeiras, postes baixos do núcleo, sinalização
com nome real e igrejas brancas/pedra ocre já existiam
(Refinos anteriores) e foram preservados, não duplicados.

## Interiores públicos/comerciais genéricos + balcão

- Avaliação histórica (`assessHistoricInterior`): interior
  genérico só com POI+planta fortes, porta voltada à rua e
  soleira transponível (mesmo espírito dos Refino 15/16).
  São Bento/São Francisco/Alto da Sé: nave/bancos/altar já
  existentes + balcão de atendimento ao visitante genérico.
  Mercado da Ribeira: bancas de artesanato genéricas (volumes
  coloridos sem rótulo/produto/preço) + balcão. Amparo:
  ateliê genérico (cavaletes lisos, sem obra/marca) + balcão.
- Categoria OSM `marketplace` virou enterable (antes mercado
  sem porta): no eixo, enterables 234 → 235 (Mercado da
  Encruzilhada associado; expectativas das auditorias 15/16
  atualizadas com a justificativa registrada).
- **Todo** interior genérico/histórico ganhou ponto de
  interação no balcão/atendente (antes só comércio/repartição
  elegíveis tinham; igreja/mercado genérico era clique morto).
  Presença nasce **desativada** sempre: comércio/serviço sem
  aceite não tem catálogo/preço/pedido; repartição segue
  demonstrativa sem vínculo oficial; novo tipo `cultura`
  (igreja/museu) sem visitação/ingresso/horário/vínculo
  afirmados. Atendente genérico presente em todos.

## Medições reais (dados locais) + sintético declarado

`tools/refino19_audit.py`, código embarcado via esbuild+Node:

- Eixo real: 21 landmarks, 524 POIs, 3.045 vias, 10.313
  prédios → **0 nó histórico, 0 tri, 0 draw** (nada inventado
  onde o dado não nomeia o lugar). As 10 vias "ladeira" reais
  do eixo foram medidas (declividade máxima de trecho
  2,1%–48,8%; ex.: Ladeira do Sapoti 15,2%, Rua Ladeira da
  Alegria 24,3%) sem virarem Centro Histórico.
- Sintético declarado (geometria de teste, não é Olinda):
  7 tipos de nó associados, 108 peças, 3.746 tris (teto
  18.000), 2 draws, 107 colisores, **0 peça sobre pista,
  0 dentro de planta**; plano sem recuo = 0 peça; mercado com
  frente/recuo = 10 colunas + 7 bancas (1.740 tris planejados,
  teto/nó 2.600); rumo de pouso provado nos 3 modos; 5
  interiores históricos elegíveis com atendente, balcão e
  presença desativada.

## Validação

`npm run build` OK (maior chunk do app ~157 kB; three 642 kB
bruto/165 kB gzip, aviso conhecido). `eixo_validate`,
`fix_audit`, `refino4`–`refino19_audit` OK. Física/colisões,
carregamento cedo, HUD, medidor FPS, avenidas/marcos/
interiores existentes e custo A56 preservados (slice em
segundo plano, 2 draws, tetos acima). FPS/heap reais seguem
não medidos — provam no próximo preview/A56/desktop com o
medidor do Refino 18 ligado.

## Pacote exato acumulado 11..19 (42 arquivos)

`index.html`, `src/main.ts`, `src/physics.ts`,
`src/public-interior.ts`, `src/landmarks.ts`,
`src/buildings.ts`, `src/streets.ts`, `src/models.ts`,
`src/gameplay.ts`, `src/style.css`, `src/life.ts`,
`src/ambience.ts`, `src/daylight.ts`, `src/materials.ts`,
`src/signage.ts`, `src/building-stream.ts`,
`src/urban-core.ts`, `src/shore.ts`, `src/commerce-interior.ts`,
`src/refino17.ts`, `src/perf-meter.ts`, `src/historic-core.ts`,
`src/historic.ts`, `tools/refino11_audit.py`,
`tools/refino12_audit.py`, `tools/refino13_audit.py`,
`tools/refino14_audit.py`, `tools/refino15_audit.py`,
`tools/refino16_audit.py`, `tools/refino17_audit.py`,
`tools/refino18_audit.py`, `tools/refino19_audit.py`,
`docs/REFINO-11.md`, `docs/REFINO-12.md`, `docs/REFINO-13.md`,
`docs/REFINO-14.md`, `docs/REFINO-15.md`, `docs/REFINO-16.md`,
`docs/REFINO-17.md`, `docs/REFINO-18.md`, `docs/REFINO-19.md`,
`docs/REALISMO-ROADMAP.md`.

Novos neste refino: `src/historic-core.ts`, `src/historic.ts`,
`tools/refino19_audit.py`, `docs/REFINO-19.md`. Alterados já
no pacote: `src/main.ts`, `src/gameplay.ts`,
`src/urban-core.ts`, `tools/refino15_audit.py`,
`tools/refino16_audit.py`, `docs/REALISMO-ROADMAP.md`.

## Limitações e fonte que falta

O slice só se prova visualmente no próximo preview com a base
completa + teste do dono no A56/desktop: se os nomes reais da
base casam com a associação estrita, se o recuo real dos adros/
Quatro Cantos/Mercado comporta as peças e como o pouso com
contexto/rumo lê na tela. Se um nome real divergir (ex.: POI
só "São Bento" sem substantivo), o nó não nasce — preferido a
inventar associação; o ajuste é acrescentar o nome exato
conferido na base, não relaxar a regra. Cor/fachada imóvel a
imóvel, planta interna, banca/loja/órgão reais, catálogo/
preço/horário e presença ativada continuam impossíveis sem:
orto PE3D, fotos próprias/Mapillary conferidos, inventário
OSM adicional e aceite real de quem responde por cada ponto.
