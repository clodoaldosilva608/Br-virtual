# Refino 22 — núcleo puro avatar/carro por partes, NPC/tráfego, câmera

Módulo **isolado**, sem integração neste passo: nenhum arquivo
compartilhado (`main`/`index`/`style`/`models`/`gameplay`/`life`/
roadmap) foi editado. `src/refino22.ts` é matemática pura e
determinística — sem THREE, sem DOM, sem rede, sem storage, sem
estado global. O pai chama, recebe números/estados novos e aplica
nos objetos que já existem. **FPS/heap não são medidos nem
prometidos** por este módulo (só tetos declarados de
peças/tris/draws).

## Limites declarados do GLB (malha única / casca única)

- **Avatar GLB em malha única**, rig sem osso de mão/dedo/
  tornozelo (hips/spine/head/upperArm/forearm/thigh/shin).
  `handPose22` devolve **parâmetros** (curl por dedo, oposição do
  polegar, pulso, pronação) para mão construída por partes — ex.:
  as mãos do cockpit presas ao volante — ou proxy separado. Não
  dobra os dedos da malha única; aplicar curl sobre ela duplicaria
  a mão (limite já registrado no Refino 12).
- **Carro GLB em casca única**, sem malha de porta separada nem
  pivô de dobradiça. Sem peça de porta + pivô declarados pelo pai,
  a máquina de porta trabalha **sem rig inventado**: o ângulo fica
  exatamente 0 e só o *reveal* visual do interior transiciona
  (fade de cockpit/carroceria/câmera). Com peça separada e pivô,
  o mesmo estado gira a peça até o teto declarado.
- **Roupa**: sway é offset contido para peça separada (barra de
  manga/jeans etc.); sem simulação de tecido e sem deformação de
  vértice da malha única.
- **Sombra**: parâmetros para o blob de contato existente; sem luz
  nem shadow map novo.
- **Câmera**: matemática contra caixas/esferas fornecidas e
  pré-filtradas pelo pai (teto de 64 por chamada, truncamento
  declarado na saída); expandir a caixa pelo raio da câmera é
  conservador — pode parar um pouco antes, nunca atravessa.
- **Tráfego**: parâmetros de credibilidade (IDM/headway/jerk/
  intenção), não medição de tráfego real nem garantia
  anti-colisão — estado inevitável é flagrado, não escondido.

Os mesmos limites estão em código, exportados como
`DECLARED_LIMITS22`, para o pai exibir/conferir sem reler a doc.

## O que o núcleo entrega

### Marcha sem deslizar + animação secundária

- `gaitParams22(speed)` — passo cresce com a velocidade e a
  cadência é **derivada** (`speed/stride`): a identidade
  `stride × cadência = velocidade` zera o deslize do pé de apoio
  por construção, em qualquer velocidade. Devolve modo
  (parado/andar/correr/sprint), amplitude geométrica da coxa
  `asin((stride/2)/perna)` com teto de 0,62 rad (acima disso a
  sola não planta dentro do clamp do `solePlantY22` na geometria
  do rig atual; a demanda maior em corrida/sprint é absorvida
  pela fase de voo, duty factor < 0,5), duty factor, fração de
  duplo apoio (andar) ou de voo (correr).
- `footSlideRatio22(speed, amplitudeAplicada)` — custo honesto de
  suavizar a amplitude: 0 = pé plantado, 0,2 = arrasta 20% da
  velocidade do corpo.
- `advanceGait22(state, dt, speed, grounded)` — fase avança pela
  cadência derivada; parado ou no ar a fase congela (sem deslize
  de arranque/parada), amplitude e `air` suavizam sem overshoot,
  dt limitado a 0,05 s, distância/passos acumulados conferíveis.
- `gaitPose22(phase, amplitude, air, {lean, turnRate})` — pose
  completa com nomes dos ossos do rig atual e secundária defasada
  (quadril sobre o pé de apoio, ombros em contrarrotação com
  atraso, antebraço atrasado, cabeça estabilizada, inclinação em
  curva), pesos de apoio por pé (somam 1 no chão), levantamento
  do pé de balanço e `solePlantY22` em forma fechada (mesma
  geometria do `solePlantY` de `models.ts`, generalizada).

### Mãos grip/open, roupa, sombra

- `gripTarget22(context, {steer, speed})` — volante aperta com
  esterço/velocidade; segurando/apoiando/gesticulando/repouso têm
  alvos próprios. `advanceGrip22` fecha mais rápido que abre, sem
  overshoot. `handPose22(grip, side, context)` — curl em cascata,
  abertura entre dedos, oposição do polegar, pulso/pronação
  espelhados por lado, palma contida (≤ 1,8 cm).
- `clothSwayStep22(state, dt, input)` — mola subcrítica por canal
  (barra X/Z, manga L/R) com teto duro (barra ≤ 6 cm, manga
  ≤ 3,5 cm): atrasa contra aceleração/vento, balança defasado da
  marcha, arrasta para trás correndo e decai para ~0 parado.
- `contactShadow22(input)` — altura espalha e clareia
  monotonicamente, sol baixo desloca/alonga para o lado contrário
  ao sol com teto de 1,6 m, noite quase apaga (resta núcleo fraco
  de ambiente para não flutuar), opacidade ≤ 0,97, núcleo/halo/
  suavidade separados para o blob existente.

### Porta/interior só visual

- `doorFeasibility22({hasSeparateDoorMesh, hasHingePivot,
  hasInteriorMesh})` — decide `porta-visual` (só com peça + pivô),
  `so-reveal-interior` (ângulo máximo 0) ou `indisponivel`, com
  motivos legíveis.
- `doorStep22(state, event, dt, feasibility, vehicleSpeed)` —
  fases fechada/abrindo/aberta/fechando/entreaberta, eventos
  abrir/fechar/alternar/travar/destravar, guardas (travada não
  abre; acima de 0,5 m/s não abre), `latch` ao fechar,
  `canDrive` só com a porta fechada, `interiorReveal` 0..1 com
  ease. No modo só-reveal, `angleRad` é 0 em toda a transição.

### NPC/tráfego: credibilidade

- `TRAFFIC22`/`trafficParams22(overrides)` — headway desejado
  1,4 s, vão mínimo 2,2 m, aceleração/freio confortável/freio
  máximo, jerk máximo 3,5 m/s³ (emergência 9), reação 0,7 s,
  aceleração lateral em curva 2,8 m/s²; overrides saneados.
- `desiredGap22`, `timeHeadway22` (parado com vão = `Infinity`
  honesto), `stoppingDistance22`, `curveSpeed22`.
- `idmAcceleration22` — Intelligent Driver Model limitado:
  via livre busca a velocidade desejada; com líder mantém
  vão/headway e freia progressivo; vão ≤ 0 = freio máximo.
- `limitJerk22` e `followStep22` — IDM → jerk → integração, sem
  velocidade negativa, com `requiredDecelMps2` e flag
  `collisionUnavoidable` quando nem o freio máximo evita o toque.
- `pedestrianIntent22` — leitura determinística de intenção
  (guia, rumo, olhar, espera) com estado, score, confiança,
  `driverShouldYield` e vão exigido; `pedestrianGapAcceptance22`
  compara travessia + margem com a chegada do veículo.
- `npcCredibilityScore22(sample)` — nota 0..1 para
  auditoria/ajuste do pai (penaliza headway curto, jerk alto,
  freio brusco sem emergência, invasão lateral).

### Câmera: clamp de colisão / no-clip

- `rayAabb22`/`raySphere22` — distância da primeira entrada,
  0 se a origem já está dentro, `null` sem impacto, com expansão
  pelo raio da câmera.
- `cameraBoom22(input)` — varre alvo→câmera desejada e para antes
  do primeiro obstáculo expandido. Prioridade é no-clip: parede
  mais perto que a distância mínima encurta abaixo do mínimo
  (flag `belowMinDistance`) em vez de atravessar; piso duro de
  0,05 m; `targetInsideObstacle` e `truncatedObstacles` flagrados.
- `segmentClear22`, `pushOutOfAabb22` (sai pela face mais próxima
  com margem, p/ respawn dentro de parede),
  `smoothBoomDistance22` (encurta rápido na colisão, volta
  devagar sem pulsar, sem overshoot) e `minBoomDistance22`
  (near/FOV → distância mínima p/ o plano near não cortar o alvo).

### Orçamento de peças

- `REFINO22_BUDGETS` — módulo adiciona 0 draw/0 rede/0 registro;
  tetos p/ peças novas do pai: avatar ≤ 24 meshes/9 000 tris,
  porta/interior ≤ 4 meshes/4 000 tris, câmera ≤ 64 obstáculos
  por chamada, dt de passo ≤ 0,05 s.
- `validatePartBudget22(parts, kind)` — confere totais e devolve
  violações legíveis (inclui peça sem nome).

## Receita de integração (para o pai, fora deste passo)

1. `models.ts`: trocar as constantes locais de cadência/amplitude
   por `gaitParams22`/`advanceGait22` e aplicar `gaitPose22` nos
   ossos existentes (mesmos nomes); blob usa `contactShadow22`;
   mãos do cockpit usam `gripTarget22`+`handPose22` nas peças
   existentes; sway só nas peças separadas já fundidas por osso.
2. `gameplay.ts`: entrar/sair do carro passa por
   `doorFeasibility22` (hoje: `so-reveal-interior`, pois a casca
   GLB não tem porta/pivô) + `doorStep22`; câmera de terceira
   pessoa usa `cameraBoom22` com caixas dos prédios próximos
   pré-filtradas + `smoothBoomDistance22`.
3. `life.ts`: longitudinais de NPC passam por
   `idmAcceleration22`/`followStep22` (ou só os parâmetros
   `TRAFFIC22` nos limites atuais), travessia consulta
   `pedestrianIntent22`/`pedestrianGapAcceptance22`.

Nada disso foi feito aqui: integração, prova visual no A56 e
qualquer FPS continuam pendentes do pai/dono.

## Validação

`tools/refino22_audit.py` compila o módulo com esbuild+Node (sem
esbuild, cai para o type-stripping do Node) e roda só checagens
sintéticas determinísticas — varreduras de velocidade/fase/grip,
simulações de marcha/roupa/seguir-líder, viabilidade de porta
exaustiva (8 combinações), 500 cenas aleatórias de câmera com
semente fixa conferindo que a câmera nunca termina dentro de
parede expandida — além de pureza (sem import/DOM/rede/storage/
`Math.random`) e presença dos exports/limites nesta doc.
Resultado: **109 checagens, OK** (identidade anti-deslize com
erro máximo 8,9e-16 em 161 velocidades; 2 880 poses dentro dos
limites; câmera com 0 violações em 500 cenas, 226 booms
encurtados por colisão e 100 casos de piso/alvo-dentro
declarados). `npm run build` OK — o `tsc -b` inclui `src/`,
então o módulo novo é type-checado mesmo sem importador; como
ninguém o importa ainda, ele não entra no bundle (33 módulos,
chunks inalterados) até o pai integrar.

## Pacote (adições exatas deste refino: 3 arquivos)

- `src/refino22.ts` — núcleo puro (API acima).
- `tools/refino22_audit.py` — auditoria sintética.
- `docs/REFINO-22.md` — esta doc.

Nenhum arquivo existente foi alterado por este refino.

## Integração local (pai)
`main.ts` importa marcha/mão/sombra/porta/tráfego, avança estado de marcha por quadro e expõe `__olindaStats.refino22`. Porta permanece honestamente `so-reveal-interior` (sem peça/pivô), sem rig inventado. Prova visual/FPS seguem preview/A56/desktop.
