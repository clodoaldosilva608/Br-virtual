# Refino 15 — interiores detalhados de repartições públicas

Base: Refinos 11+12+13+14 validados localmente sobre os Refinos
9+10 deployados (commit `5bfbbec`). Ordem do dono em 26/12/2026:
interiores de repartições públicas detalhados, trabalhando sem
parar localmente. Trabalho local, sem push/deploy/merge e sem
tocar `main`/produção.

Fonte: somente OSM/PE3D já locais. O dado traz POI + categoria +
planta do prédio, **nunca a planta interna**: sem planta real, o
interior é **tipologia declarada dentro da planta existente** —
não é réplica nem layout de órgão específico, sem nome de órgão,
sem marca/logotipo/escudo. Sem FPS/heap inventados.

## 1. Onde nasce (e onde não nasce)

`src/public-interior.ts` (novo) + avaliação em `buildEnterables`
(`Enterable.publicInterior`). Tipo só pela categoria OSM real:
escola (`school/college/university/kindergarten`), saúde
(`hospital/clinic/doctors`), repartição/atendimento
(`government/townhall/courthouse/police/fire_station/post_office/
community_centre/social_facility/district/diplomatic`) e cultura
(`library/museum/arts_centre/gallery/theatre/cinema`). Categorias
novas no conjunto interagível: `college/university/kindergarten/
doctors`; `information` saiu (no eixo é conjunto residencial, não
repartição). Farmácia/banco/lotérica não viram repartição.

Elegível só com tudo comprovado pelo gancho do Refino 14: planta
≥ 60 m², profundidade ≥ 6,5 m e largura ≥ 5,5 m no eixo da porta,
associação forte POI↔planta (dentro ou ≤ 8 m; ≤ 15 m só em planta
≥ 250 m²), rua comprovada à frente da porta (≤ 40 m, normal
voltada à rua) e soleira transponível. Fora disso fica o interior
genérico anterior — nenhuma porta/interior inventado.

Contagens medidas nos dados locais do eixo (base/orla ausentes
neste ambiente; 524 POIs, 234 enterables): escola 19/32
elegíveis, saúde 23/25, repartição 10/11, cultura 3/5 — **55
interiores detalhados**. Recusas contadas: soleira não
transponível 8, POI sem planta forte 9, planta/profundidade/
largura insuficientes 3, rua/frente não comprovadas 2.

## 2. Interior por tipologia

Layout no referencial da porta (u entra, v lateral), cada peça
conferida dentro da planta real com margem — em planta irregular
a peça que não cabe não nasce. Layout detalhado contido a 23 m da
porta e 9,5 m por lado: em planta gigante (hospital/campus de
90 m) além disso fica a casca da planta real, sem fingir
pavimentos. Corredor central (|v| < 0,85 m) e saguão da porta
sempre livres de peça sólida.

Comum aos quatro tipos: recepção com balcão/guichês dos dois
lados do corredor (tampo, vidro parcial, divisórias, monitores
genéricos sem marca, trecho acessível rebaixado a 0,80 m), totem
e painel de senha genéricos (sem texto de órgão), fila com postes
e fita, espera com fileiras de cadeiras/bebedouro/planta,
corredor com runner, salas laterais com divisórias e vãos de
porta com verga, banheiros sinalizados (cabines, vasos, bancada
com pias/espelho, barra de apoio), copa, arquivo/depósito,
extintor e placa Saída junto à porta, piso de lajota procedural,
parede com faixa inferior na cor do tipo, janelas com caixilho e
persiana parcial recuadas da parede externa, forro com grelha e
luminárias emissivas, 2 luzes pontuais. Placas internas genéricas
num atlas fundido: Recepção, Espera, Atendimento/Secretaria/
Triagem, Salas/Salas de aula/Consultórios/Leitura, Banheiros,
Saída, Senha, Arquivo, Copa — sem nome do lugar dentro do
interior detalhado.

Por tipo: **escola** — salas de aula com quadro, mesa do
professor e carteiras em fileiras; **saúde** — consultórios com
maca, mesa, armário e biombo de vidro; **repartição** — mesas de
atendimento, estantes de arquivo e cadeira de espera interna;
**cultura** — estantes com lombadas coloridas, mesas de leitura
e painel de exposição genérico.

NPCs genéricos com orçamento (máx 4): atendente atrás do balcão
(mesmo avatar procedural de antes, idle), visitante sentado na
espera, pessoa na fila e aluno/paciente/visitante na primeira
sala — figuras fundidas na malha do interior, sem pessoa real.

Acessibilidade onde coube sem inventar obra: soleira
transponível comprovada, placa e piso tátil na entrada, giro
livre de 1,7 m na recepção, balcão rebaixado, barra de apoio no
banheiro. Rampa externa continua só onde o marco P1 do Refino 12
comprovou recuo — aqui não se inventa rampa sobre calçada sem
levantamento.

## 3. Entrar, sair, colisão, câmera, som

Entrar nasce logo dentro da porta (1,35 m), na cota da soleira
física, no saguão livre — acabou o teleporte de 6,5 m para dentro
de móvel. Sair só junto à porta (≤ 3,0 m da fachada; longe, o
guia diz quantos metros faltam) e o retorno à rua escolhe o
primeiro ponto fora da fachada com folga real ≥ 0,75 m de
parede/peça (senão o de maior folga), resolvido contra prédio e
carro, assentado em `surfaceY`.

Colisão interna completa pelo `PhysicsWorld` do Refino 14
(instância própria do interior, descartada ao sair): divisórias
(segmento por trecho contínuo), balcão, mesas, estantes,
cadeiras, maca, cabines e NPCs sólidos, varredura anti-túnel e
deslize ao longo da parede; parede externa pela planta
(`resolveInside`). Câmera interna encurta até o segmento
foco→câmera ficar livre de divisória/móvel alto e dentro do
footprint (mín 0,55 m), sem clipping através de parede; teto
continua limitado como antes.

Som interior contido (`ambience.ts`): dentro, rua/mar/vento/
tráfego recuam a 14%, pássaros calam, murmúrio de recepção/espera
assume e chamada de senha suave (dois tons sintetizados, sem voz)
toca de tempos em tempos. Streaming A56: interior só constrói ao
entrar e é descartado ao sair (`disposeGroup`); antes de entrar
custa 0 tri/0 draw. Contadores em `__olindaStats.publicInteriors`
(elegíveis por tipo + interior atual).

## Validação (medida, código embarcado)

`tools/refino15_audit.py` empacota gameplay+public-interior+
physics com o esbuild do projeto, roda sobre o JSON local do eixo
e cenários sintéticos — números medidos:

- 55/55 elegíveis construídos; tetos `PUBLIC_INTERIOR_CAPS`
  (9.500 tris / 8 draws / 240 colisores / 4 NPCs / 2 luzes) com
  máximos medidos de **8.814 tris, 6 draws do interior**
  (piso/forro/opaco/vidro/emissivo/placas fundidos), **55
  colisores, 4 NPCs, 2 luzes**. O atendente procedural soma 56
  meshes próprias (custo pré-existente de todo interior).
- Circulação: BFS do spawn com a colisão real alcança o fundo do
  corredor que a planta permite em **55/55**; toda planta tem
  ≥ 1 sala mobiliada e placas Recepção/Senha/Saída em 55/55.
- Sintético 18×12 m nos 4 tipos: spawn com 1,27 m de folga,
  corredor com folga mínima de 0,95 m, divisória sólida para o
  avatar em x=0,52 (sem atravessar), vão de porta da sala passa,
  balcão sólido para em z=2,80, segmento de câmera bloqueado
  pela divisória e livre ao longo do corredor.
- Recusas provadas: farmácia não vira repartição, planta pequena,
  POI longe da planta e soleira alta são recusados com motivo.

`npm run build` passou (aviso conhecido do vendor Three >500 kB;
maior chunk do app ~125,0 kB). Auditorias `eixo_validate`,
`fix_audit` e `refino4`–`refino15_audit` passaram. Carregamento
cedo, HUD, rótulos, avenidas, marcos e física preservados.

## Pacote exato Refino 11+12+13+14+15 p/ próximo preview autorizado

`index.html`, `src/main.ts`, `src/physics.ts`,
`src/public-interior.ts`, `src/landmarks.ts`, `src/buildings.ts`,
`src/streets.ts`, `src/models.ts`, `src/gameplay.ts`,
`src/style.css`, `src/life.ts`, `src/ambience.ts`,
`src/daylight.ts`, `src/materials.ts`, `src/signage.ts`,
`src/building-stream.ts`, `tools/refino11_audit.py`,
`tools/refino12_audit.py`, `tools/refino13_audit.py`,
`tools/refino14_audit.py`, `tools/refino15_audit.py`,
`docs/REFINO-11.md`, `docs/REFINO-12.md`, `docs/REFINO-13.md`,
`docs/REFINO-14.md`, `docs/REFINO-15.md`,
`docs/REALISMO-ROADMAP.md` (27 arquivos).

## Limitações honestas

Mundo completo/GLBs não abrem localmente neste ambiente: sensação
de entrar/sair, leitura das placas, câmera em sala apertada, som
interior e custo por frame no A56 só preview + A56 provam.
FPS/heap não medidos nem inventados. Interior é tipologia
declarada num único pavimento térreo contido perto da porta —
planta interna real, pavimentos, escada/elevador e layout do
órgão não existem no dado e não foram inventados; em planta em L
a sala da ala lateral pode ficar além do corredor reto. Atendente
procedural segue com 56 meshes (reduzir é frente própria).
Contagens são só do eixo local (base/orla ausentes aqui); no
mundo completo os elegíveis serão mais, pelo mesmo critério.
