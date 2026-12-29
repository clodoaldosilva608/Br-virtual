# Refino 18 — medidor FPS real + defeitos desktop provados

Local, sem push/deploy/merge, sobre Refinos 11–17 validados.
Motivo: o teste desktop 1920×959 do preview 9+10 não conseguiu
medir FPS — a página não tinha medidor e a automação não injeta
JS/rAF; captura levando 4–10 s não é FPS. **Nenhum FPS de
aparelho é afirmado aqui**: o medidor prova no próximo preview,
no A56 e no desktop.

## Medidor real opcional

- Núcleo puro novo `src/perf-meter.ts`: delta bruto entre
  callbacks de `requestAnimationFrame` (sem o clamp de 50 ms da
  física, que escondia queda abaixo de 20 FPS), anel fixo de
  1.200 amostras, sem alocação por frame.
- Leitura: FPS médio e ms/quadro dos últimos ~2 s, pior janela
  completa de 500 ms e 1% low (média dos 1% piores quadros) nos
  últimos ~10 s — 1% low só com ≥100 quadros, senão não existe
  estatística e o campo fica fora. Pausa de aba (>1 s) não conta
  como quadro lento. Sem amostras: "FPS medindo…", nunca número
  inventado.
- Por cena: a pé · câmera / carro · câmera / vista aérea /
  interior, na mesma linha. Heap JS usado só se
  `performance.memory` existir (Chromium), sempre rotulado.
- Liga/desliga no painel ("Medidor FPS") ou `?fps=1`; nasce
  desligado. Pill discreta acima da atribuição, fora dos
  atalhos, entra nos retângulos bloqueadores dos rótulos e
  atualiza 4×/s. Snapshot também em `__olindaStats.perf`.
- A qualidade adaptativa passou a usar o delta bruto: antes o
  `fpsEma` lia o `dt` clampado e nunca via quadro pior que
  50 ms.
- Provado por simulação sintética declarada em
  `tools/refino18_audit.py`: 60 FPS limpo mede 60,0 FPS /
  16,67 ms / 1% low 60; queda p/ 20 FPS aparece (1% low 20,
  pior janela 20, pior quadro 50 ms); pausa de 5 s ignorada.

## Defeitos desktop corrigidos na causa

- **Avatar sobre telhado / carro inalcançável**: spawn inicial
  agora tem prova final (`spawnProof` em `__olindaStats`):
  avatar fora de prédio (repouso seguro se o marco cair sobre
  casarão) e carro alcançável. `bringCarNearPlayer` tenta
  anéis de offsets (14/22/32/44 m × 8 rumos) e só aceita pose
  segura a ≤60 m — uma tentativa única falhava em quadra
  densa. Vale também p/ teleporte/atalho.
- **Banner 100% persistente**: aviso com janela própria que o
  loop de streaming não reabre, prazo duro do banner de
  entorno 25 s → 18 s e derivados sem `setLoading` depois do
  boot fechado (nada de "100%" preso).
- **Total variável**: construções rotuladas "(entorno
  entrando…)" enquanto derivados PE3D entram; total final uma
  única vez ao fechar.
- **Painel/minimapa/atalhos cortados (1920×959)**: painel
  292 px contido, termina acima da fileira de atalhos
  (118 + 733 < 863), HUD e atalhos terminam antes do painel,
  minimapa com proporção inteira, botões do painel quebram
  linha em vez de cortar.
- **"Modo: andar" confuso**: botão diz a ação ("Abrir vista
  aérea" / "Voltar a pé"); estado atual vai no `title`.
- **Noite escura / disco de poste**: piso noturno mais legível
  (lua 0,84, hemisfério 0,50, exposição 1,10), poça de luz com
  queda radial via alphaMap (sem borda de disco), halo menor e
  teto de opacidade noturna 0,45 → 0,30.
- **Mar turquesa/faixas/lajes/polígonos flutuantes**: raso e
  mancha menos turquesa, arrebentação sem faixa dura
  (breaker 0,55 → 0,26, espuma 0,52 → 0,38) e áreas côncavas
  trianguladas de verdade (`ShapeUtils.triangulateShape`) —
  o leque antigo desenhava triângulo fora da área, a laje
  flutuante sobre rua/mar. Provado: L de área 3 cobre 3.
- **Carregamento lento**: núcleo desktop 900 → 650 m de ruas e
  impostor de boot 950 → 700 m (resto na fila priorizada),
  preload do `terrain-4-1.json` que faltava, modelos antes dos
  derivados (não disputam banda/CPU no primeiro passeio).

## Validação

`npm run build` OK (maior chunk do app ~157 kB; three 642 kB
bruto/165 kB gzip, aviso conhecido). `eixo_validate`,
`fix_audit`, `refino4`–`refino18_audit` OK. A checagem do
Refino 11 foi atualizada p/ os novos valores (700 m, 18 s).

## Pacote exato acumulado 11..18 (38 arquivos)

Os 35 do Refino 17 (`docs/REFINO-17.md`) mais:
`src/perf-meter.ts`, `tools/refino18_audit.py`,
`docs/REFINO-18.md`. Alterados já no pacote: `index.html`,
`src/main.ts`, `src/style.css`, `src/daylight.ts`,
`src/streets.ts`, `tools/refino11_audit.py`,
`docs/REALISMO-ROADMAP.md`.

## Limitações

FPS/heap reais, spawn no Quatro Cantos da base completa,
painel em 1920×959 e noite/mar só o próximo preview + A56 +
desktop provam — com o medidor ligado (`?fps=1`), a leitura é
da cena na tela, sem estimativa. Base completa/orla ausentes
neste ambiente: medições locais são do eixo + sintéticos
declarados.
