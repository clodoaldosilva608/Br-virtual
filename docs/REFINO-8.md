# Refino 8 — procedural corrigido na causa (26/12/2026)

Ordem do dono em 26/12/2026 07:47 BRT, com 7 screenshots do A56 do
preview completo `olinda-virtual-preview-cn3pemseu.vercel.app`
(commit `ffe4121`): “Continue com os refinanciamentos pois anda nao
está realista, corrija o procedural”. Feito localmente, sem
push/deploy/merge e sem tocar `main`/produção. Checkpoint
reconciliado: nenhum arquivo local tinha mudado depois de `ffe4121`
(última alteração 26/12 03:03 BRT, inventário de marcos).

## Antes (screenshots do dono) → depois (código)

### 1. Interior do carro
- Antes: teto/pilar marrom bloqueando metade superior, cluster
  esticado/ilegível, vista estreita, controles sobre o cluster,
  botão Interior cortado pela toolbar.
- Causa: casca externa (GLB de malha única) visível por dentro +
  cockpit procedural com forro/colunas/encostos + olho alto/recuado.
- Depois: casca externa some na câmera interior (só cockpit por
  partes + sombra de contato); cockpit refeito sem forro, colunas
  B/C, quebra-sóis, retrovisor, encostos e capela alta — moldura
  fina só nas bordas, painel baixo (tampo ~0,94 m), cluster afastado
  e virado ao olho com textura 1024×384 no plano 0,32×0,12 m
  (proporção 2,667, sem esticar), volante R=0,15 mais baixo, console
  contido, braços com raiz atrás do olho. Olho (0,38; 1,31; −0,06),
  pitch −7° retrato → −9° paisagem, FOV contínuo por aspect
  (72° retrato / 58° paisagem, sem salto ao girar).
- Medido: cockpit 228→29 meshes/draws, 9.494→6.552 tris; 0 vértices
  na região central-superior do retrato (antes 46); travessa fina a
  +25,9° (borda superior no retrato, fora na paisagem); cluster e
  arco do volante dentro do quadro nos três formatos.
- HUD: chips somem no modo carro, controles descem liberando o
  cluster, coluna Sair/Interior 48 px para dentro da borda (fora da
  toolbar externa), velocímetro à esquerda. Caixas sem sobreposição
  em 360×800, 390×844, 540×960, 800×360 e 915×412.

### 2. Procedural do mundo
- Prédios: `buildingStyle()` compartilhado completo/impostor —
  célula espacial de 112 m (quarteirão) define famílias de tinta,
  idade aparente, telha, ritmo de vãos, platibanda/veneziana; o
  imóvel varia dentro disso. Idade/uso são inferência declarada
  (kind OSM ou altura/área), sem inventar comércio/morador/ano.
  Telhados por forma (quatro águas, meia-água, duas águas, pirâmide,
  uma água, laje+platibanda+volume técnico), inclinação pelo vão,
  beiral/testeira, cumeeira só onde há cume, musgo/desbotado por
  orientação/idade; cor medida da orto continua mandando. Fachada
  com ritmo por uso: porta fora do centro, portão, vitrine só em
  uso comercial declarado sem marca, sacada/gradil/nenhuma, cornija,
  pilastras; muro de lote onde há recuo real. Lateral/fundo com
  janela barata e tetos — detalhe completo só na parede de rua.
- Ruas/calçadas: cor por vértice com mancha de quarteirão + desgaste
  ao longo da via, pista larga em 3 tiras (sarjeta/rodagem/eixo),
  calçada em 2 tiras com entrada de garagem ocasional, pintura gasta
  por trecho, arborização irregular com canteiro, banco/floreira só
  onde a calçada real é larga.
- Verde/mangue/água: value-noise fbm multi-escala por posição
  (terreno, áreas, grão periódico, mar), mangue com copa clara/escura,
  lama de maré e canais em bandas anisotrópicas, máscaras suaves com
  warp (fim dos cortes retos de classificação = costura
  Salgadinho/eixo), água de área subdividida em grade de 12 m com
  raso/canal/lama, mar só a leste/cantos fora do bbox com costa
  deformada, manchas instanciadas de umidade/lama/areia e arbustos
  sobre a área OSM real.
- Borda distante: saia externa soldada nos vértices da borda descendo
  em anéis irregulares até −0,35 m desbotando p/ névoa (mata slab
  norte e corte reto), disco de 128 lados com manchas fbm e fade
  irregular, pinos ocultos na aérea afastada (espinhos coloridos).
- NPC: paleta automotiva contida (branco/prata/cinza/preto dominam;
  roxo/amarelo saturados removidos), tipo hatch/sedã/SUV
  correlacionado, carroceria com tumblehome/capô inclinado, cabine
  de vidro com pilares, trim fundido instanciado, roda de liga com
  aro vazado + 5 raios, sombra de contato instanciada única.

### 3. Rótulos/HUD
- Antes: Peixinhos/Quatro Cantos/Torreão sob busca/Vista aérea/toolbar.
- Depois: prioridade explícita, colisão contra retângulos reais do
  HUD lidos do DOM e entre rótulos, deslocamento até ~150 px, sem
  espaço o menor some inteiro; sem corte/ellipsis. Teste sintético
  do algoritmo: 0 violações.

### 4. Avatar/carro
- Hatch GLB reescalado p/ 3,98×1,76×1,47 m (era 3,82×1,66×1,50,
  curto/estreito/alto = brinquedo), bitola/entre-eixos/placas
  acompanhando, vidro mais escuro, sem logotipo.
- Sombra de contato com núcleo sob carroceria/pés + halo suave,
  plano menor e legível sem mancha (carro 2,08×4,34 m; avatar
  0,94×1,02 m; procedural 2,15×4,35 m a 0,68).

## Custos medidos (cenário sintético idêntico antes/depois)
Prédios completo 150.858→64.796 tris (−57%), impostor +16%, ruas
+18%, vegetação −4%, mobiliário +8%, vida +36%; total −6% tris,
−22% atributos; draws novos todos instanciados/LOD detail. Saia do
terreno 18.840 tris na camada base fatiada; água ~2,0 mil tris no
eixo (+1 draw). Eixo: 10.313 prédios em 573 células de quarteirão.

## Validação
`npm run build` ✅ (aviso só do chunk vendor Three >500 kB) e
auditorias `eixo_validate`, `fix_audit`, `refino4/5/6/7_audit` e
nova `tools/refino8_audit.py` ✅.

## Arquivos exatos p/ próximo deploy autorizado
Alterados: `src/main.ts`, `src/gameplay.ts`, `src/style.css`,
`src/buildings.ts`, `src/streets.ts`, `src/life.ts`, `src/models.ts`,
`docs/REALISMO-ROADMAP.md`. Novos: `tools/refino8_audit.py`,
`docs/REFINO-8.md`. (`index.html` intacto; `dist/` e
`tsconfig.tsbuildinfo` regenerados pelo build, fora do push.)

## Limitações / só preview + A56 prova
Mundo completo e GLBs não abrem neste ambiente: interior sem teto,
cluster legível, costura, mangue, borda, fachada/telhado/rua/NPC e
sombra só o preview + screenshot do dono provam. FPS/heap não
medidos nem inventados. Colisão do carro (2 círculos) não mudou:
nariz +8 cm e largura +5 cm/lado conferir encostando em parede.
Muro/vitrine/portão são ritmo típico declarado por recuo/uso
inferido, não cadastro do imóvel. Cluster com valores estáticos
(os mesmos de antes); velocímetro real segue no HUD. Sem retrovisor
interno/quebra-sol/encostos por decisão de abrir a vista. Cor real
de fachada/telhado no eixo segue dependendo de orto/foto própria/
Mapillary (inventário em `docs/MARCOS-FACHADAS-INVENTARIO.md`).
