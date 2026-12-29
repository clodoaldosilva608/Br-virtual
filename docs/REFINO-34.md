# Refino 34 — avatar/carro/NPCs/câmera e impacto

Local, sem push/deploy/merge, sobre Refinos 11..33.
Núcleo puro `src/refino34.ts`, exposto em
`__olindaStats.refino34`.

- Impacto/empurrão por fórmula declarada: momento,
  restituição 0,12, delta-v do veículo e do alvo, distância
  de deslize pelo atrito da superfície (molhado empurra
  mais), raspão transfere menos, severidade pelo delta-v do
  alvo, tremor de câmera e cue de som contidos. Sem dano/
  lesão reais nem deformação do GLB de casca única.
- NPC desvia lateralmente conforme velocidade/distância de
  aproximação; colisão continua sólida pelo mundo de física.
- Avatar: inclinação na curva, balanço de braço pela marcha,
  cabeça limitada a ±55°, respiração e agachamento no ar —
  só juntas do rig existente, sem osso de mão/dedo inventado.
- Interior do carro: ângulo do volante pelo esterço,
  rolagem/arfagem da carroceria, vibração do retrovisor por
  velocidade/rugosidade e FOV que abre pouco com a
  velocidade. Porta segue sem pivô no GLB.
- Câmera: atraso menor em velocidade, tremor com decaimento
  exponencial e distância nunca além da folga livre medida.

## Validação

- `npm run build` OK (48 módulos; aviso conhecido do chunk
  Three acima de 500 kB).
- `tools/refino34_audit.py`: **14 checagens, 0 falhas**.

## Limitações e fonte que falta

Sensação de impacto/pose/câmera só preview único + A56/
desktop provam. Avatar/carro totalmente por partes dependem
de modelo livre/próprio com rig de mãos/dedos, morphs,
portas separadas e pivôs.

## Pacote exato acumulado 11..34 — 87 arquivos

Os 84 do Refino 33 mais `src/refino34.ts`,
`tools/refino34_audit.py` e `docs/REFINO-34.md`.
`src/main.ts` alterado, já estava no pacote.
