# Refino 20 — desempenho e vida por orçamento de cena

Local, sem push/deploy/merge, sobre Refinos 11–19 validados.
Direção do dono: plataforma urbana/digital twin, Centro
Histórico vertical slice (preservado estrito, Refino 19),
comércio só com aceite, repartições com atendente,
física/colisões, realismo extremo **sem inventar fonte, marca,
catálogo ou preço**. **Nenhum FPS/heap de aparelho é afirmado**:
tetos abaixo são declarados de projeto e a leitura real segue
sendo a do medidor do Refino 18 no próximo preview/A56/desktop
(`?fps=1`, agora com a linha de orçamento junto).

## Orçamento por cena (`src/scene-budget.ts`, núcleo puro)

Cena (a pé/carro/aérea/interior) × degrau de qualidade (0–3) ×
aparelho (toque/desktop) declaram: alvo de quadro, tetos de
draws/triângulos visíveis, fatia de streaming de prédios e de
background em ms/quadro, agentes de rua ativos, rótulos,
vozes de áudio e escala da caixa de sombra. Tabela monótona
(degrau econômico nunca aumenta teto). Toque no degrau 1
(nascimento do A56): a pé stream 4 + background 2,5 = 6,5 ms
potenciais/quadro contra 10 ms de antes (5+5 fixos); carro
4,6+2,0; aérea 2,4+1,5; interior 1,4+0,9 com agentes 10/16
contra 34/52 a pé. Pressão = draws/triângulos reais do
renderer contra o teto (draws pesam 0,65): guia, não verdade —
quem decide é o medidor.

## Governador sobre o medidor existente

Substitui o limiar único de EMA (<27 desce, >52 sobe): avalia
2×/s o snapshot do `PerfMeter` (FPS médio + 1% low/pior janela
+ pressão), com sustentação (2,2 s fraco, 0,8 s severo, 12 s
de folga p/ subir), cooldown de 4 s, graça de 2,5 s após troca
de cena (hitch de teleporte/interior não derruba qualidade),
piso do aparelho (toque nunca acima do degrau 1) e manual
soberano. Sem amostras: segura dizendo "medindo". Provado em
simulação sintética declarada de timestamps (20 FPS desce um
degrau após graça+sustentação, cooldown segura, 60 FPS
sustentado sobe, no piso segura) — regra provada, aparelho não.

## LOD/streaming priorizado

- Prédios (`building-stream.ts`): fila por score do orçamento
  — distância + rumo (à frente entra antes de atrás), full
  perto antes de impostor longe, downgrade sempre por último,
  aérea afastada impostor antes de full. Fatia = `streamMs`
  da cena.
- Background (ruas/vegetação/postes/marcos/orla/histórico):
  tarefas ganham posição e a fila **reordena pelo foco/rumo
  atuais** (antes só pelo foco de boot — teleportar deixava o
  bairro novo atrás dos lotes do spawn), fatia =
  `backgroundMs` da cena. Carregamento cedo preservado.
- Sombra: caixa encolhe no degrau econômico (mesmo mapa, texel
  menor perto do avatar) e desliga no interior (luz própria
  manda); volta ao sair.

## Tráfego/pedestres/NPCs mais vivos e seguros (`life.ts`)

- Orçamento da cena é teto sobre a densidade por hora/lugar;
  agente que volta do orçamento perto do foco renasce na faixa
  normal (sem pipocar na frente do avatar ao sair do interior).
- Agente longe decide a 15 Hz (carro >150 m) / 12 Hz
  (pedestre >120 m) com dt acumulado; perto e atravessando é
  todo quadro. Matriz continua todo quadro (sem salto visual).
- Segurança: alcance de frenagem do NPC cresce com a
  velocidade (pedestre enxergado a ~24 m a 12 m/s, antes 16 m
  fixos); travessia espera também o carro/avatar do jogador
  em aproximação (velocidade do obstáculo entra na brecha).
- Vida: pisca-alerta genérico em retenção longa parado
  (setas existentes, 0 draw novo), sem marca/placa legível.

## Som por proximidade (`ambience.ts` + snapshot)

Snapshot ganha pan do aglomerado e distância do pedestre mais
próximo; murmúrio ganha panner e filtro que abre perto/fecha
longe (presença × abafado), síntese sem voz inteligível.
Snapshot a 10 Hz e ambience a 15 Hz com dt acumulado (rampa
WebAudio a cada quadro era custo sem ganho audível); vozes de
passagem limitadas pelo orçamento da cena.

## Luz/materiais, avatar/carro, HUD

- Luz/material coerentes conferidos por sonda: intensidade sem
  salto por grau de elevação (máx 0,215), exposição contida
  0,9–1,15, presets PBR com faixa válida — sem trocar a
  paleta provada dos Refinos 13/18.
- Avatar: olhar ocasional (giro+inclinação defasados) e
  antebraços respirando fora de fase no hero GLB e no
  procedural/atendente — dentro do rig/peças existentes; sem
  morph facial/mão articulada (limite do GLB, roadmap). Carro
  mantém partes/dinâmica existentes (porta/capô não abrem:
  malha única declarada).
- HUD: `hudLayout20` deriva painel/pill do medidor/barra
  aérea/atalhos da viewport+safe-area p/ variáveis CSS
  `--r20-*`; cabe por construção em 320×640, 360×740,
  390×844, 540×960, 760×1024, 844×390 (paisagem), 1024×768,
  1280×800 e 1920×959, com e sem safe-area de 24 px. Prova é
  matemática de layout + CSS, não screenshot de aparelho.

## Medições (eixo real + sintético declarado)

`tools/refino20_audit.py` (131 checagens), código embarcado
via esbuild+Node sobre o eixo local (3.045 vias, 10.313
prédios, 21 landmarks, 524 POIs; base completa de Olinda
ausente neste ambiente, como no Refino 19):

- Vida a pé (toque q1, 10h): ativos 25 carros/36 pedestres
  dentro do teto 34/52; interior: 10/16, exatamente o teto da
  cena (o orçamento morde). Pools 36/56 nos LIFE_CAPS.
- Vida instanciada: 16 draws, 89.984 tris de teto instanciado.
  60 quadros de `life.update` no Node local ≈ 89 ms
  (~1,5 ms/quadro **neste ambiente**, não é A56).
- Áudio no foco do eixo: vozes a 63 m/72 m com pan −0,79/
  +0,01, pedestre mais próximo a 56,3 m, nível 0 (longe).
- Scores: full perto 120 < impostor longe 860 < downgrade
  4.066; à frente 135 < atrás 405; aérea impostor 420 < full
  1.200; interior longe 2.000 > chão 500.

## Validação

`npm run build` OK (maior chunk do app ~157 kB; world ~161 kB;
three 642 kB bruto/165 kB gzip, aviso conhecido).
`eixo_validate`, `fix_audit`, `refino4`–`refino20_audit` OK.
Duas checagens antigas atualizadas p/ a fonte nova com
justificativa registrada (refino11: fatia fixa → orçamento por
cena; refino18: recuo fixo → variável derivada com o mesmo
fallback). Centro Histórico estrito, física, interiores,
avenidas/marcos, presença desativada sem aceite e carregamento
cedo preservados.

## Pacote exato acumulado 11..20 (45 arquivos)

Os 42 do Refino 19 (`docs/REFINO-19.md`) mais:
`src/scene-budget.ts`, `tools/refino20_audit.py`,
`docs/REFINO-20.md`. Alterados já no pacote: `src/main.ts`,
`src/life.ts`, `src/ambience.ts`, `src/building-stream.ts`,
`src/style.css`, `src/models.ts`, `src/gameplay.ts`,
`tools/refino11_audit.py`, `tools/refino18_audit.py`,
`docs/REALISMO-ROADMAP.md`.

## Limitações e fonte que falta

Os tetos do orçamento são declarados e podem precisar de um
ajuste fino depois da primeira leitura real do medidor por
cena no preview/A56/desktop (a linha do medidor agora mostra
cena/degrau/fatias p/ essa leitura). Tick distante pode ler
como movimento em degraus se o olho pousar exatamente na
fronteira de 120–150 m em tela grande. Sombra externa
desligada no interior muda o que se vê pela porta/vidro.
Cor/fachada imóvel a imóvel, planta interna, banca/loja/órgão
reais, catálogo/preço/horário, presença ativada, contagem
real de tráfego e modelo avatar/carro por partes continuam
impossíveis sem: orto PE3D, fotos próprias/Mapillary
conferidos, inventário OSM adicional, aceite real de cada
ponto e modelo próprio/livre com rig/morphs e portas.
