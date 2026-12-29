# Refino 50 — verificação visual Refino 49 corrigida na causa

Local, sem push/deploy/merge. Evidência: verificação do
preview Refino 49 (27/12/2026).

## Causas e correções
- **Chip do carro clique morto**: `#car-chip` tinha
  `pointer-events:none`. Agora clicável (mouse/teclado, alvo
  ≥44 px), faixa própria (214 px) acima do guia (262 px),
  prompt 140 px, perf 104 px — nada se cobre; chip some dentro
  de interior. Clique pousa **junto ao carro** no ponto de
  saída provado (`carTeleport50` veta >5 m/planta/sem folga),
  câmera livre mirando o carro, Entrar acionável.
- **Interior parede bege vazia**: câmera pontuava lateral, não
  o balcão. Agora `interiorFrameScore50` veta foco
  (balcão/atendente) fora do quadro; olhar mistura
  avatar→foco; spawn junto à porta mirando o foco; painéis
  coloridos genéricos + tapete em todo interior genérico.
  Presença desativada sem aceite.
- **Praia dos Milagres 117 m rua escura**: causa raiz —
  "Praia dos Milagres" casava com enterable "Milagres" a
  117 m e pousava na porta dele. Praia/praça/parque/mirante
  nunca é porta. Areia provada com grade fina (polígono
  estreito), mar a leste visível, câmera a oeste olhando o
  mar, sem girar p/ o carro.
- **Letreiro espelhado**: `createSign` DoubleSide → duas
  faces FrontSide costas com costas, legível dos dois lados.
- **Câmera colada no rosto/parede**: `cameraEscape50` gira
  p/ yaw livre em vez de encurtar até 1,1 m.
- **Heap/FPS**: `perfBudget50` mais contido (pixelRatio,
  raios, rótulos ≤8/6, pinos ≤14, stream menor). Sem FPS
  de A56 afirmado.

## Validação
Build OK (62 módulos). `refino50_audit` 17/17; 48/49
atualizadas p/ regra nova. Bateria eixo/fix/refino3–50
verde (refino2 timeout conhecido sem falha assertiva).
Prova visual local 390×844 headless SwiftShader em
`docs/provas-local-11-50/` (FPS da captura NÃO é do A56):
Prefeitura com balcão/atendente no quadro, Misericórdia com
bancos, Praia dos Milagres na areia com mar visível
(player 104/907, ponto do atalho) e clique no chip pousando
junto ao carro com prompt "entrar no seu carro vermelho".
Ressalva: São Bento da prova caiu em Quatro Cantos
(deep-link) com atendente próximo e fundo bege — enquadramento
de igreja pequena a provar no preview/A56.
Pacote acumulado 11..50: **135 arquivos** (132 + src/tools/
docs do 50; main/gameplay/style/roadmap já estavam).
Alterados/novos do 50: `src/refino50.ts`, `src/main.ts`,
`src/gameplay.ts`, `src/style.css`, `tools/refino50_audit.py`,
`tools/refino48_audit.py`, `tools/refino49_audit.py`,
`docs/REFINO-50.md`, `docs/REALISMO-ROADMAP.md`.
Novo preview só com palavra específica de Clodoaldo.
