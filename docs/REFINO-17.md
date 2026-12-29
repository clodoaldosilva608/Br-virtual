# Refino 17 — fila P1/P2 do preview 9+10 corrigida na causa

Local, sem push/deploy/merge, sobre Refinos 11–16 validados.
Só fonte livre local/OSM/PE3D: sem geografia/cor real inventada
fora do recorte, sem marca/logotipo, sem estabelecimento/órgão/
catálogo/preço inventados. Base completa e orla ausentes neste
ambiente: medições são do eixo local
Encruzilhada/Campo Grande/Arruda/Aflitos + sintéticos declarados;
mar/mangue da base completa são provados por shader sobre o
mesmo código, não por contagem local. FPS/heap não medidos.

Núcleo puro novo `src/refino17.ts` (busca ranqueada, oclusão de
rótulo, layout do HUD, faixas de chegada, perfil da saia),
medido por `tools/refino17_audit.py` sobre o código embarcado.

## P1 restante — bordas/falésia verde, lotes planos, mar/mangue

Causa: cor só por vértice (grade ~13 m no terreno, 6 m nas
áreas, 7 anéis na saia) — dentro da célula/anél não havia nada,
e cada vértice da borda descia em linha reta (listra radial).

- **Detalhe de fragmento do chão** (`groundDetail17`, 0 draw/
  geometria nova): manchas correlacionadas em 3 escalas, lote
  genérico girado 11×16 m com tom próprio e borda suave
  (textura de quadra, não divisa/uso real inventado), copa
  clara/escura e canal de lama por máscara de cor dentro da
  área real; modo água com corrente anisotrópica e brilho
  rendado. Desbota com a distância p/ não aliasar.
- **Hillshade assado** do gradiente real do MDT + mancha de
  ~23 m no vértice do terreno: a encosta sombreia a si mesma.
- **Saia**: 10 anéis densos na borda (0/18/45/90/150/240/380/
  580/860/1250 m), deslocamento tangencial por anel quebrando
  as listras radiais, relevo em 2 escalas, cor multi-escala.
  Medido no eixo: perímetro 1.884 pontos, 33.912 tris (antes
  22.608), descida 18%/34%/60%/85% a 45/90/200/420 m.
- **Mar**: piso de ondulação na aérea (antes o detalhe zerava
  e o mar virava plano), corrente larga e glitter contidos,
  espuma mais presente longe. Sem geografia nova: profundidade
  continua a do MDT e fora do bbox o contexto gasto anterior.

## P2 — HUD/chips/minimapa

- **HUD cortando**: card `flex:none` + botões nowrap somavam
  mais que 360 px. Agora `hudTopLayout` calcula card/botão/
  margens p/ caber por construção (variáveis CSS), texto
  quebra dentro do card, controles laterais dentro da
  safe-area (botão esquerdo cortado). Medido: cabe em
  320/360/390/540/740/844/1024 px com e sem safe-area de
  24 px (card 140 px em 320, 180 em 360, 210 em 390).
- **Chips**: nome + distância viva (m/km), estado ativo do
  pouso com `aria-current` e rolagem até o chip — mesma cor
  do botão aéreo/minimapa.
- **Minimapa**: norte, barra de escala (1/2 km conforme a
  escala real), cunha de rumo do avatar, mesmos marcadores
  da legenda; clique pousa a 26 m (antes pedia 220 m e o
  clamp escondia).

## P2 — rótulos, fachadas/telhados, NPC, avatar

- **Rótulos atravessando parede/sobrepostos**: oclusão do raio
  câmera→rótulo por topo de prédio real (cache 220 ms),
  atrás de parede desbota (medido 1,00→0,66 no sintético),
  perde prioridade e ganha borda tracejada; teto a pé
  10 (estreito)/16 (largo) em vez de 999.
- **Fachadas/telhados repetidos**: paleta discreta + jitter
  estreito + vão centrado na fração da fachada = vizinhos
  gêmeos alinhados. Jitter contínuo mais largo (parede/
  telhado), vão ±10% por imóvel, fase do ritmo deslocando os
  vãos dentro da margem. Medido nos 10.313 prédios do eixo:
  10.165 assinaturas distintas (maior fatia <0,1%), 87 tons
  de parede e 26 de telhado em quantização grossa, 6 formas
  de telhado, fase 0,00–1,00, spacing 3,25±0,35 m.
- **Carros NPC boxy**: caixa 1×1×6 de lateral plana virou
  4×2×10 deformada (seção arredondada, planta arredondada,
  topo coroado, sombreamento assado por vértice), cabine
  4×2×8 com tumblehome curvo, vinco de ombro, costuras de
  porta, painel de placa liso sem texto, antena genérica e
  escapamento. Medido: corpo 272 tris, cabine 224, trim 428
  por carro instanciado; teto de agentes inalterado.
- **Avatar rígido/sombra fraca**: pose era seno puro em fase
  em todas as juntas. Movimento secundário defasado
  (quadril desloca sobre o pé de apoio, ombros em
  contrarrotação atrasada, antebraço atrasado, cabeça
  estabilizada, braços abrem fora de fase, parado troca o
  peso de pé), sola continua plantada. Sombra: o loop do
  main sobrescrevia a opacidade do blob a 0,62 todo frame —
  base 0,82 (avatar)/0,78 (carro), núcleo menor e mais
  presente no GLB e no procedural.

## P2 — atalhos vazios e busca

- **Atalho sem tráfego/pedestre/placa**: respawn nascia a
  70–215 m (carro) e 50–195 m (pedestre) e a placa só entrava
  no próximo ciclo. `life.reseed` no pouso reposiciona quem
  está longe/oculto nas faixas de chegada (carro 24–95 m,
  pedestre 15–72 m, nunca em cima do avatar) e
  `signage.update` seleciona a placa já no pouso. Medido no
  eixo pousando nos Aflitos vindo de longe: 10 carros e 16
  pedestres reposicionados (tetos 10/16) de 36/56 agentes.
- **Busca Enter sem sugestão/teleporte**: só o texto exato do
  datalist no `change` teleportava, sem marco na lista e sem
  acento normalizado. Lista própria ranqueada
  (marco > ponto > rua; exato > prefixo > palavra > contém >
  termos), sugestões com tipo e distância, ↑/↓/Enter/Esc,
  Enter escolhe o destacado ou o melhor palpite, sem
  resultado avisa. Medido no eixo (1.654 entradas):
  "aflitos"→Aflitos, "gracas"→Graças, "encruz"→Encruzilhada,
  rua nomeada e parcial de rua encontram, inexistente = vazio.

## Preservado

Física/colisões do Refino 14, interiores públicos/comerciais
genéricos e presença desativada sem aceite (15/16),
carregamento cedo, avenidas/marcos, spawn do carro com
corredor provado, teleporte trazendo o carro, câmera Ombro e
luz contínua do Refino 16 — regressão conferida na auditoria
e na suíte completa abaixo.

## Validação

`npm run build` OK (maior chunk do app ~156 kB; three 642 kB
bruto/165 kB gzip, aviso conhecido). `eixo_validate`,
`fix_audit`, `refino4..refino17_audit` OK — medições acima de
`tools/refino17_audit.py`. A checagem do perfil da saia no
`refino11_audit.py` passou a ler a fórmula em
`src/refino17.ts` (fonte única `apronDescent`).

## Pacote exato acumulado 11..17 (35 arquivos)

Os 32 do Refino 16 (`docs/REFINO-16.md`) mais:
`src/refino17.ts`, `tools/refino17_audit.py`,
`docs/REFINO-17.md`. Alterados já no pacote: `index.html`,
`src/main.ts`, `src/buildings.ts`, `src/life.ts`,
`src/models.ts`, `src/gameplay.ts`, `src/style.css`,
`tools/refino11_audit.py`, `docs/REALISMO-ROADMAP.md`.

## Limitações e fonte que falta

Prova visual continua sendo preview único 11..17 com palavra
do dono + teste dele no A56 (e desktop): leitura do detalhe
de chão na aérea, HUD em aparelho real, oclusão de rótulo em
rua densa e custo por frame não se provam localmente.
Cor/fachada imóvel a imóvel, lote/divisa real, mar/mangue da
base completa com cor medida e avatar/carro por partes
continuam impossíveis sem: orto PE3D, fotos próprias/
Mapillary, rig/modelos por partes e inventário OSM adicional.
