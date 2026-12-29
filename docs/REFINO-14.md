# Refino 14 — física e colisões de vida real

Base: Refinos 11+12+13 validados localmente sobre os Refinos
9+10 deployados (commit `5bfbbec`). Ordem do dono em
26/12/2026: mapa extremamente realista, físicas de vida real,
colisões e interiores de repartições públicas detalhados,
trabalhando sem parar localmente. Trabalho local, sem
push/deploy/merge e sem tocar `main`/produção.

Fonte: somente OSM/PE3D já locais. Coeficientes de atrito,
massas e alturas de peça são modelo declarado (valores típicos),
não medição de campo. Sem logotipo/marca, sem gore, sem
FPS/heap inventados.

## 1. Mundo sólido (`src/physics.ts`, novo)

Módulo puro (sem THREE), exercitado pela simulação sintética
medida da auditoria. Colisores estáticos círculo/segmento/OBB
com **altura real da peça** e grade espacial de 8 m (chave
numérica, candidatos reusados, dedupe por id no streaming —
sem O(n²) global e sem alocação por consulta no caminho
quente). Quem desenha, registra: cada builder expõe
`group.userData.physicsColliders` e o main registra ao montar
o lote (núcleo e fila de segundo plano do Refino 11 — colisão
acompanha o carregamento cedo, sem bloquear o boot).

Sólidos agora: prédios (planta OSM/derivado, como antes),
tronco de árvore/coqueiro/mangue (copa não colide), grade de
muda, poste de iluminação, placa de rua/mobiliário, semáforo e
placa de nome/genérica (pool dinâmico de `signage.ts`, lista
viva — nunca posição velha), abrigo de ônibus (4 postes +
vidro de fundo/lateral + banco interno, frente aberta: dá
para entrar e esperar dentro), banco, lixeira, balizador,
floreira, sebe/arbusto (macio: resistência, atravessa
devagar), muro/portão/retorno de lote (`buildings.ts`, via
callback do streaming), grade/muro de marco P1, gradil/mureta
de praça, banco/luminária de marco, móveis de interior
(como antes) e carros NPC/estacionados/pedestres.

Altura manda: peça com topo até o degrau máximo do agente
(avatar 0,42 m; carro 0,16 m) é transponível — meio-fio,
soleira, degrau; peça acima da cabeça (marquise, cobertura do
abrigo, placa alta) não bloqueia. Tampa de bueiro/boca de
lobo/debris rentes ao chão seguem transponíveis.

Resolução varrida em subpassos ≤0,22 m (sem túnel a
21,5 m/s com dt de 50 ms, inclusive poste/placa finos),
solução iterativa prédio×peça (canto parede×poste/banco sem
prender nem teleportar), deslize ao longo da parede removendo
só a componente normal, restituição contida só em impacto
forte. Correção de sinal em `slideVelocity` (Refino 13
testava dot > 0 e nunca removia a componente que entra na
parede — o carro seguia empurrando a parede a cada frame).

## 2. Avatar (`stepCharacter`)

Gravidade real 9,81 m/s², pulo humano de 3,6 m/s (~0,63 m
medido), corte de altura ao soltar, buffer+coyote preservados,
queda com teto contido e pouso que cobra velocidade
horizontal conforme o impacto (mergulho de câmera pelo
impacto medido). Degrau/soleira/meio-fio até 0,42 m sobe
grudado; escada desce grudado (snap 0,55 m); parede de
terreno acima do degrau bloqueia/desliza por eixo, sem
teleportar para cima. Ladeira: componente da gravidade,
custo de velocidade subindo, escorregamento quando a
inclinação passa do atrito da superfície. Agachar não
entrou (sem controle livre sem quebrar câmera/joystick —
declarado); escorregar entrou pelo atrito.

Superfície física sob o pé/roda (`surfaceKindAt`, espelhando
o desenho de `streets.ts` e as áreas OSM): asfalto,
paralelepípedo (núcleo histórico fora das vias maiores),
calçada, terra, grama, areia, lama, água, interior — cada uma
com mu estático/cinético, rolamento, escala de velocidade e
afundamento contido do pé na areia/lama/grama.

## 3. Carro do jogador

Massa declarada 1.080 kg; aceleração/freio/curva saturam em
mu·g da superfície sob as rodas (lama/areia escorregam e a
frenagem alonga; paralelepípedo freia pior que asfalto),
rolamento por superfície, esterço por velocidade e teto de
aceleração lateral do pneu, transferência de peso contida
(pitch de freio/aceleração + roll de curva sobre a ladeira,
tetos 0,045/0,04 rad — sem capotar absurdo), ré/freio/ladeira
do Refino 13 preservados. Impacto com prédio/muro/poste/
árvore/abrigo/NPC/estacionado: perda da componente normal,
dano visual contido monotônico por energia (0,28 a 14 km/h,
0,60 a 30, teto a 50 — número + sacudida de carroceria; a
malha GLB única não amassa, limite declarado) e empurrão no
NPC atingido.

## 4. NPCs (`src/life.ts`)

Pedestre desvia/para diante de parede/peça sólida
(`physicsBlocked`: prédio + colisor estático), não atravessa
prédio/carro (separação dura pedestre×carroceria com tropeço
lateral), atravessa com brecha como no Refino 13. Tráfego
mantém distância/fila/preferência, freia para obstáculo
sólido à frente e a conversão não pousa dentro de
prédio/peça (volta e freia) — não entra em calçada/prédio.
Colisão jogador×NPC detalhada com normal/profundidade:
pedestre tropeça para fora do caminho (empurrão com teto,
sem gore), carro NPC freia e desloca conforme o impacto,
estacionado é sólido (antes atravessava), avatar é empurrado
para fora de carro NPC em movimento. Pools 36/56/34 e draws
inalterados.

## 5. Portas/soleiras — gancho p/ o Refino 15

`Enterable.physics` (`DoorPhysics`): cota da soleira, degrau
da rua, vão livre do marcador desenhado, transponível ou não
e interior associável. Só existe onde já há marco/interior
associável (POI real + planta real de `buildEnterables`) —
nenhuma porta inventada em fachada qualquer. Entrar já assenta
na cota da soleira. O Refino 15 detalha os interiores de
repartições públicas sobre este gancho.

## Validação (simulação sintética medida)

`tools/refino14_audit.py` empacota o código embarcado
(physics+gameplay+life) com o esbuild do projeto e roda os
cenários em Node — números medidos, não estimados:

- Túnel: carro x poste fino parou em x=−0,97 (lado de
  origem); avatar x muro fino x=−0,55; carro x prédio fino de
  1,2 m x=−1,47. Canto em L: contato + deslize de 0,50 m ao
  longo da parede sem prender.
- Meio-fio 0,14 m transponível; banco sólido empurra p/
  z=6,80; marquise a 2,4 m não bloqueia.
- Pulo 0,63 m e pouso; queda de 3 m em 0,78 s, impacto
  7,7 m/s; escada sem frame aéreo; parede de terreno de
  0,9 m bloqueia (y=0,00, sem teleporte).
- Parada a pé de 5,5 m/s: asfalto 1,25 m, areia 1,49 m, lama
  2,07 m. Velocidade de corrida: calçada 5,50, grama 4,40,
  areia 3,41 m/s. Ladeira 18%: sobe 1,51, plano 2,20, desce
  2,35 m/s.
- Carro 0–50 km/h no asfalto em 2,90 s; freio 50–0: asfalto
  13,2 m/1,92 s (mu·g honesto — substitui os 9,1 m otimistas
  do Refino 13), paralelepípedo 17,0 m, areia 23,4 m, lama
  32,7 m. Yaw em curva a 14 m/s: asfalto 0,53 x lama
  0,21 rad/s.
- Grade espacial: 6.000 colisores, máx 2 candidatos/consulta,
  média 0,9, ~0,003–0,016 ms/consulta na simulação local
  (não é FPS/heap do A56).
- NPC: contato sólido medido em mundo sintético de vias
  (pedestre, profundidade 0,80 m, empurrão aplicado); pools
  36 carros/56 pedestres/34 estacionados preservados.

`npm run build` passou (aviso conhecido do vendor Three
>500 kB; maior chunk do app ~123,6 kB). Auditorias
`eixo_validate`, `fix_audit` e `refino4`–`refino14_audit`
passaram. Carregamento cedo, HUD, rótulos, avenidas e marcos
preservados.

## Pacote exato Refino 11+12+13+14 p/ próximo preview autorizado

`index.html`, `src/main.ts`, `src/physics.ts`,
`src/landmarks.ts`, `src/buildings.ts`, `src/streets.ts`,
`src/models.ts`, `src/gameplay.ts`, `src/style.css`,
`src/life.ts`, `src/ambience.ts`, `src/daylight.ts`,
`src/materials.ts`, `src/signage.ts`, `src/building-stream.ts`,
`tools/refino11_audit.py`, `tools/refino12_audit.py`,
`tools/refino13_audit.py`, `tools/refino14_audit.py`,
`docs/REFINO-11.md`, `docs/REFINO-12.md`, `docs/REFINO-13.md`,
`docs/REFINO-14.md`, `docs/REALISMO-ROADMAP.md` (24 arquivos).

## Limitações honestas

Mundo completo/GLBs não abrem localmente neste ambiente:
sensação de peso/atrito, colisão em rua real densa, custo por
frame no A56 e dano/sacudida só preview + A56 provam.
FPS/heap não medidos nem inventados. Colisor de peça só existe
depois que o lote dela nasce (núcleo primeiro; peça longe
ainda não desenhada também não colide — coerente com o que se
vê). Copa de árvore, fio, marquise e cobertura não colidem
(altura real). Rampa de marco/abrigo é superfície aproximada,
sem colisor inclinado próprio. Interior segue o gerado atual
(móvel sólido, parede da planta); detalhe de repartição
pública é o Refino 15 sobre o gancho de soleira. Sem
`traffic_signals/oneway/maxspeed/bus_stop` no pipeline, o
comportamento de tráfego segue modelo/inferência declarados.
