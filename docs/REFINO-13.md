# Refino 13 — avenidas P2, tráfego, luz/materiais, jogabilidade/HUD

Base: Refinos 11+12 validados localmente sobre os Refinos 9+10
deployados (commit `5bfbbec`). Dono mandou continuar refinando
local antes de deployar (26/12/2026 18:06 BRT). Trabalho local,
sem push/deploy/merge e sem tocar `main`/produção.

Fonte: somente OSM/PE3D já locais. Nenhum dado, fachada ou cor
inventados como medição; faixas/sentido, semáforo/PARE/preferência
e parada são modelo/inferência declarados onde o pipeline não traz
`lanes/oneway/maxspeed/traffic_signals/bus_stop/sidewalk`. Sem
logotipo, marca ou nome comercial pintado.

## 1. Avenidas P2 provadas pela geometria (`src/streets.ts`, `src/main.ts`)

O dado local não traz largura medida/faixas/oneway (`width` é
nominal por classe), mas prova a geometria: Norte, Beberibe,
Presidente Kennedy, João de Barros e Estrada Velha de Água Fria
são duas pistas de mesmo nome/hierarquia, paralelas, eixos a
8–13 m — e cada uma era desenhada com a largura nominal de via
única, sobrepondo a parceira e pavimentando calçada sobre o
canteiro.

- `avenueLaneModel` + `PairIndex`: faixas por hierarquia (trunk
  3×3,4=11,2 m/sentido; primary 2×3,3=7,4; secondary 2×3,15=7,1;
  tertiary 2×3,0=6,6) e parceira provada (mesmo nome e hierarquia,
  paralela |dot|≥0,93, lateral 6,2–22 m). Canteiro derivado:
  distância entre eixos − pista do sentido, só com 0,7–5,0 m
  sobrando sem invadir faixa.
- Seção transversal única (`sectionFit`) para pista/calçada,
  árvore, poste e mobiliário: lado do canteiro sem calçada, lado
  externo aparado à pista do sentido + calçada ajustada à fachada.
  `surfaceY` no main usa a mesma conta (`avenuePairAt`): meia-pista
  do sentido, calçada só fora, topo do canteiro em nível de
  calçada. Builders recebem `contextRoads` — pareamento não
  depende do fatiamento em lotes.
- Canteiro com topo (grama ≥2,4 m, terra/concreto gasto se
  estreito), meio-fio e nariz de ponta, metade por lado sem
  z-fighting, abertura onde via/ciclovia cruza ou há planta.
  Sinalização por hierarquia (divisora/bordas na dupla, eixo
  amarelo na única, estacionamento na secundária), zebra recortada
  com refúgio no canteiro ≥1,6 m, frente comercial sem placa
  (soleira + passeio livre + faixa de serviço só com planta rente
  provada), baia de parada só em via única com meia-pista ≥5,6 m,
  árvore/poste no canteiro com dedupe e fios sem zigue-zague.
- Zero canteiro onde não há prova: Rosa e Silva, Professor José
  dos Anjos (~33 m), Estrada de Belém, Rui Barbosa e Agamenon
  Magalhães (eixos ~38 m com canal — canteiro ali seria invenção).

Medido headless no JSON real do eixo (altura plana, comparativo):
pareado 6,18 km de pista, canteiro desenhado 5,59 km, 115
aberturas, 285 travessias, 19 refúgios, 225 trechos de frente
comercial, 41 árvores e 39 postes de canteiro, 61 baias/243
abrigos. Draws: ruas 126→126, vegetação 76→76, postes 55→55,
mobiliário 127→137 (+1 baia/lote). Tris: ruas +8,1% (faixas em
LOD detail), vegetação +0,7%, postes +1,1%, mobiliário +1,4%.
0 NaN em 2,29 M vértices.

## 2. Tráfego/pedestres/áudio (`src/life.ts`, `src/ambience.ts`)

- Fila com distância por velocidade (headway 0,85–1,5 s +
  aproximação), aceleração/freio por motorista com jerk limitado,
  teto por curvatura, via estreita mais lenta, deslocamento ao
  cruzar fluxo contrário. Conversão planejada ~38 m antes do nó
  com Bézier, yaw limitado, esterço pela guinada, pitch/roll
  contidos. Preferência via maior > chegada > semente, esquerda
  cede, PARE/dê-a-preferência inferidos declarados, amarelo só se
  der para parar, caixa limpa sem deadlock, quebra de empate.
- Seta âmbar ~1,6 Hz e luz de freio por cor de instância, mesmo
  draw. 5 arquétipos correlacionados (15 hatch/10 sedã/7 SUV/
  2 perua/2 utilitário), paleta contida, spawn com folga e
  reciclagem longe do foco. Pedestre atravessa de verdade: espera
  na guia, brecha por semáforo/tempo de chegada, pressa no meio,
  carro cede na faixa; variedade de porte/cabelo/roupa/bolsa.
- Áudio sem arquivo externo: até 3 vozes de passagem com pan/
  Doppler contido, murmúrio de pedestres, motor com faixas,
  vento em rajadas, passos alternados, clique de seta. Main liga
  `life.audioSnapshot` + seta do jogador.
- Custo: draws inalterados (21), pools 36/56/34 inalterados, tris
  do pool 97.964→101.052 (+3,2%), áudio 18→35 nós, mesmo buffer
  ~0,37 MiB, chunks lazy preservados. Simulação headless 90 s sem
  NaN/deadlock; uma passagem próxima demais (1,31 m) na grade
  sintética congestionada — limite honesto.

## 3. Luz/materiais (`src/daylight.ts`, `src/materials.ts`)

- Paleta 5→9 paradas por elevação com smoothstep, hemisfério
  monótono, cor da luz separada do disco (crepúsculo desatura sem
  lavar a rua de laranja), direção sol→lua por azimute sem pop,
  sombra contida por elevação, env que gira com o azimute e
  mergulha no crepúsculo, névoa casada com o horizonte e
  `fogScale` ligado no main, viés de sombra pela altura da luz
  dominante, mar com especular proporcional à luz (luar ~0,39×).
  Piso noturno do Refino 9 e meio-dia inalterados.
- PBR multi-escala nas texturas existentes: percentis 5–95%,
  escala larga no roughness/normal quebrando repetição, brilho
  úmido contido, anisotropia igual à do map, `PBR_PRESETS`
  adotados em folhagem (normal ligado em copa/coqueiro/mangue,
  env 0,25) e reboco; água de área com roughness pelo grain
  existente. Draws novos 0; GPU +~0,66 MiB do normal da folhagem
  e clone do coqueiro, resto Δ0.
- Limite: PMREM segue diurno (intensidade/giro contêm); lama/areia
  seguem no material único de áreas; lua sem fase.

## 4. Jogabilidade/HUD (`src/gameplay.ts`, `src/style.css`, `src/main.ts`)

- Dinâmica integrada no main: pedal com curso, freio com rampa,
  ré com engate após 0,22 s, arrasto/rolamento/freio-motor
  separados, ladeira pelo pitch assentado, esterço com teto por
  velocidade. Medido headless: 0–50 km/h em 2,90 s, teto 75 km/h,
  freio 50–0 em 9,1 m/1,32 s. Colisão varrida sem túnel e deslize
  ao longo da parede (raspão não corta mais a velocidade a 30%).
  Câmera encurta rápido/alonga lento, sem clipping nem salto.
- HUD medido por caixa: canvas com `touch-action`, velocímetro/
  prompt sem invasão em 360 px, topo recolhido com folga, ações
  em grade na paisagem curta, painel rolável, foco visível,
  alvos ≥44 px, `prefers-reduced-motion`, safe-areas. Fileira do
  carro 346/370/400 px em 360/390/540. Carregamento cedo intacto.

## Validação

`npm run build` passou (aviso conhecido do vendor Three >500 kB;
maior chunk do app ~119,7 kB). Auditorias `eixo_validate`,
`fix_audit` e `refino4`–`refino13_audit` passaram. FPS/heap não
medidos nem inventados; mundo completo/GLBs não abrem localmente,
então avenidas, tráfego, luz, dinâmica e HUD só preview + A56
provam.

## Pacote exato Refino 11+12+13 para o próximo preview autorizado

`index.html`, `src/main.ts`, `src/landmarks.ts`,
`src/buildings.ts`, `src/streets.ts`, `src/models.ts`,
`src/gameplay.ts`, `src/style.css`, `src/life.ts`,
`src/ambience.ts`, `src/daylight.ts`, `src/materials.ts`,
`tools/refino11_audit.py`, `tools/refino12_audit.py`,
`tools/refino13_audit.py`, `docs/REFINO-11.md`,
`docs/REFINO-12.md`, `docs/REFINO-13.md`,
`docs/REALISMO-ROADMAP.md` (19 arquivos).

## Fonte que ainda falta

Ortoimagem PE3D/fotos próprias/Mapillary para cor real, fachada
imóvel a imóvel, canteiro de avenida larga de pista única e foto
dos marcos/avenidas P1/P2; `lanes/oneway/maxspeed/
traffic_signals/bus_stop/bench/sidewalk` no pipeline OSM para
trocar modelo/inferência por inventário; modelo livre com rig de
mãos/morphs e carro por partes com portas; ônibus/moto/motorista
visível. Sem isso, o salto seguinte é prova no A56 e correção do
que ela mostrar — não mais geometria cega.
