# Refino 51 — teste A56 do Refino 50 corrigido na causa

Local, sem push/deploy/merge. Evidência: 8 screenshots do dono
no A56 (28/12/2026 00:52–00:55 BRT, preview Refino 50):
aérea 14 FPS 1% 6 / 11 FPS 1% 4 / 8,6 FPS com placa clara
gigante ao sul; rua Quatro Cantos 21 FPS 1% 2 avatar no meio
da via, chip inferior cortado; interior 34/32/29 FPS com NPC
clone aparente, avatar gigante de costas, bege vazio, blocos
verdes, painéis chapados, letreiro cortado; carro interior
23 FPS 1% 7 pilar preto gigante, braços longos, mapa flutuante.

## Causas e correções
- **Aérea pesada**: orçamento só limitava full/detail; tile
  base (1,7 km) e mid seguiam inteiros. `perfBudget51` teto
  em base/mid/detail/full, pixelRatio toque aérea ≤0,42→0,30,
  sem sombra, vida/sinalização só <520 m, fatia síncrona de
  streaming ≤0,6 ms e background ≤0,5 ms na aérea (1% low).
  FPS novo só o A56 confirma — nenhum número inventado.
- **Placa branca ao sul**: disco distante desbotava p/ névoa
  clara (`uHaze` = cor da névoa). Agora destino é estuário
  escuro com teto de luminância no shader e no daylight,
  alpha some mais cedo (2,6–4,2 km). Sem branco em horário
  nenhum; fora do recorte segue entorno genérico declarado.
- **Interior clone/gigante**: câmera pontuava foco mas podia
  nascer NA FRENTE do avatar (ele de frente, cordão visível =
  clone aparente) e perto demais. `interiorFrameScore51`
  veta câmera de frente (`behindAlign<0,45`) e dist <4 m,
  ideal 5,4 m atrás mirando balcão/atendente.
- **NPC clone**: atendente de camisa clara/off-white em
  público/igreja/restaurante e nos interiores elegíveis.
  `attendantStyle51`: uniforme saturado distinto por tipo,
  sem off-white/cordão/barba do personagem principal, atrás
  do balcão. Presença desativada sem aceite.
- **Blocos verdes/painéis**: cadeiras viram assento/encosto
  de madeira, planta vira vaso + folhagem esférica, painéis
  chapados viram quadros emoldurados contidos, letreiro
  menor/mais baixo inteiro no quadro.
- **Chips cortados**: fileira inferior rola com snap, fade
  de borda indicando rolagem e respiro nas pontas.
- **Cockpit**: pilar A fino (0,022 m) na borda extrema,
  travessa mais alta/fina, braços proporcionais (raio
  0,021 m, cotovelos baixos/perto), tela central integrada
  em berço no painel, não flutuando.
- **Spawn meio da via**: spawn inicial nasce na calçada
  provada (`snapToStreet`), não no centro do marco.

## Validação
Build OK (63 módulos). `refino51_audit` 20/20; auditorias
10/45/48/49/50 atualizadas p/ regra nova sem afrouxar.
Bateria eixo/fix/refino3–51 verde.
Prova visual local 390×844 headless SwiftShader em
`docs/provas-local-11-51/` (FPS da captura NÃO é do A56):
aérea sem placa branca ao sul, interior Quatro Cantos com
avatar de costas inteiro, atendente de uniforme atrás do
balcão e letreiro inteiro; captura do carro caiu na câmera
externa escura (cockpit não provado na imagem, só código/
auditoria) e spawn inicial ainda lia meio da via na captura
— snap de calçada aplicado depois, a provar no A56.
Pacote acumulado 11..51: **138 arquivos** (135 + src/tools/
docs do 51; main/gameplay/style/daylight/roadmap já estavam).
Alterados/novos do 51: `src/refino51.ts`, `src/main.ts`,
`src/gameplay.ts`, `src/style.css`, `src/daylight.ts`,
`tools/refino51_audit.py`, `tools/refino10/45/48/49/50_audit.py`,
`docs/REFINO-51.md`, `docs/REALISMO-ROADMAP.md`.
Novo preview só com palavra específica de Clodoaldo.
Restantes honestos: FPS/1% low reais da aérea e sensação do
interior/cockpit só no A56; cinco bairros costeiros seguem
sem recorte; interior segue tipologia genérica sem planta
interna real nem vínculo oficial.
