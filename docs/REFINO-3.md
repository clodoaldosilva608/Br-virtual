# Refino 3 — análise polígono por polígono (24/12/2026)

Pedido do dono no A56, testando o preview do Refino 2 às 23:16:
"Está rodando bem, mais ainda precisa de muitas correções e
refinanciamento, analise polígono por polígono". Defeitos dos
screenshots dele: vista aérea com faixa de ajuda e atribuição
cortadas, mar/praia cor de areia chapada em metade da tela, bordas
do mapa retas, vegetação verde chapado, labels sobrepostos; rua do
Sítio Histórico com chão todo cor de areia (rua/calçada/praça sem
distinção), textura repetida/pixelada de perto, fachada chapada
com janela genérica, carro simples, avatar sem sombra de contato
legível, card de 1/3 da tela, botões enormes, chips e label
cortados.

Esta rodada vai só na `develop`/preview — merge e produção só com
nova palavra dele depois do teste no A56. Um deploy por vez, 100%
Free, Google Maps/Street View só referência visual (nada extraído;
fontes OSM + PE3D, orto só cor média já medida no Refino 1).

Método: auditoria numérica reproduzível em
`tools/refino3_audit.py` sobre os dados que o jogo carrega (OSM +
derivados nDSM + terreno 4.1), camada por camada, com contagem;
capturas desktop+mobile antes/depois nos mesmos enquadramentos
dos screenshots dele em `workspace/olinda-virtual-provas/refino3/`
(Chromium headless + SwiftShader, `?shot=1`, mobile com emulação
de toque/pointer coarse; FPS/heap do A56 não medidos aqui e não
inventados — heap/triângulos/draws são do headless, método
declarado nas capturas).

## Auditoria por camada (antes medido → correção)

### Terreno
- Grade MDT 349×349, célula de 12,7×14,0 m, bbox de 4.410×4.866 m.
  **46,8% das células abaixo de 1,2 m eram pintadas de areia** e o
  resto era um bege urbano único: a cidade lia como praia/deserto
  e o chão entre prédios era "cor de areia" (screenshot da rua).
- No celular a malha visual tinha metade da resolução (célula de
  ~25 m) e ficava **0,47 m acima da grade jogável no Quatro
  Cantos** (p99 da diferença malha×grade: 0,48 m; máx. 1,67 m):
  o terreno cobria o paralelepípedo e enterrava as canelas do
  avatar — o "chão todo cor de areia" da rua era isto, não falta
  de textura. Correção: malha cheia também no celular
  (+182 mil triângulos na base, ~5 MB de atributos; qualidade
  adaptativa protege o FPS).
- Correção (`buildTerrain`): leito submerso verde-azulado, areia
  molhada só na cota da praia, areia com mancha de vegetação até
  1,6 m, chão urbano cinza-esverdeado com manchas de quintal em
  ruído de duas escalas (~180 m e ~45 m), morro verde, rocha em
  declive >55% e variação fina por vértice. Borda do bbox desbota
  para a neblina nos últimos ~320 m + disco distante de
  terra/estuário sob o mapa: a reta do retângulo some.

### Mar e praia
- **O mar nem renderizava.** O `TileWorld.add` clonava a folha do
  shader (já com posição/rotação) e aplicava `matrixWorld` de
  novo: transformação dupla jogava o plano para fora do lugar.
  O "mar cor de areia em metade da tela" do screenshot era o
  terreno abaixo de 1,2 m aparecendo onde o oceano devia estar.
- Além disso o plano era um **quadrado de 7 km a y=0,25** cobrindo
  tudo a leste de x=−1.700 m, com cor só em função do x e espuma
  em faixa reta. **35,5% das células do terreno estão abaixo de
  0,25 m** — mar, estuário e bairro baixo ao sul/oeste; 562
  células construídas (grade de 60 m) ficariam sob o plano.
- Correção: shader recortado pela grade do MDT (altura em textura
  de dados 349×349 codificada em byte, ~0,12 MB): alpha zero em
  terra firme, profundidade real tinge raso→profundo, espuma nasce
  na linha d'água real animada, neblina manual casada com a da
  cena e fade na borda do plano. Praia continua área OSM (13
  polígonos, 0,054 km²) sobre a faixa de areia do terreno.

### Áreas (parques, quadras, água…)
- **3,80 km² de áreas não eram desenhadas**: residential
  (41 polígonos, 2,67 km² de quadras), military (0,81), coastline
  (0,16), industrial (0,14), construction/brownfield/cliff/
  fitness_station. Caíam no bege do terreno.
- Correção: todos os tipos desenhados com empilhamento
  (quadra/industrial/militar embaixo, parque/praia/quadra
  esportiva por cima), paleta menos saturada e variação de cor
  por célula de 6 m (grama seca/terra, desgaste de pátio) contra
  o verde chapado. Água de rio/canal/lagoa: 24 polígonos,
  0,73 km², plano na base da área como antes.

### Vias (281,3 km em 2.329 trechos)
- Material antes: asfalto 231,5 km, paralelepípedo 24,8 km,
  terra/cascalho 25,1 km — **incluindo 3,78 km de via de pedestre
  dentro do Sítio Histórico lendo como trilha de areia**. Largura
  é genérica por classe (residential sempre 6,5 m; primary 12 m;
  trunk 14 m) — sem fonte livre de largura real por trecho.
- Correções: pedestre no núcleo histórico vira paralelepípedo,
  escada vira concreto, track continua terra, ciclofaixa asfalto;
  tile do paralelepípedo 3,4→2,7 m (fiada de ~19 cm, escala real;
  pedra menos marrom); calçada de cimento cinza com junta escura
  (antes bege-areia, igual ao terreno); saia/talude vira terra
  com mato (antes textura de calçada = calçada larga de areia);
  vias maiores ganham faixas de borda contínuas além do tracejado
  central. Texturas seguem 1024 px (~380 px/m no tile novo).

### Prédios OSM (11.883) e derivados nDSM (18.621)
- OSM: altura mediana 5,8 m (p90 8,5; máx. 38,8), 11.131 com
  altura PE3D, 163 estimadas, 589 sem origem declarada; cor de
  telhado medida na orto em 3.137 (26%). No raio histórico de
  720 m são 3.459 prédios, dos quais **2.629 têm altura medida
  abaixo do piso de 7,6 m** que o runtime impõe (casarão de dois
  pavimentos) — mantido nesta rodada e declarado: baixar o piso
  muda o skyline inteiro e pede conferência rua a rua.
- Derivados: mediana 6,3 m (p90 10,7; máx. 66,4; 41 acima de
  25 m), planta mediana de 120 m² com 13,6 vértices (bloco
  fundido, não casa a casa), telhado medido em 7.817 (42%),
  889 encostando na borda do bbox (artefato de quadrícula,
  declarado). **Todos nasciam sem janela/porta** (`src=pe3d-ndsm`
  pulava o detalhe): 61% das edificações da cidade eram parede
  chapada — em Peixinhos, 4.736 de 4.828.
- Correções: derivado ganha fachada barata nas paredes voltadas
  para a rua (recesso+vidro+peitoril, 6 tris/janela, porta no
  térreo, rodapé e cornija); janela OSM ganha variação por vão
  (largura/altura semeadas fora do núcleo, ~12% fechadas/escuras,
  caixa de ar-condicionado em parte das janelas de bairro comum).
  Planta, altura e cor de telhado medidas não mudam; ritmo de
  vãos é típico declarado, sem fonte imóvel a imóvel. Soleira
  segue o reassentamento do Refino 2 (base no percentil do MDT).

### Vegetação, postes e fios
- Árvores só dentro de área verde/praia, teto de 1.300 para
  1,28 km² de verde: copa rala sobre verde chapado, rua pelada.
- Correções: teto de área verde 1.300→2.400 e **árvores de
  calçada fora do núcleo histórico** (~30 m alternando o lado,
  teto de 1.000, rejeitando planta e pista de outra via;
  palmeira na orla baixa). Posição é arborização típica
  declarada, não inventário. Postes a cada 50 m alternando o
  lado (teto 2.000) ganham feixe de 3 fios com barriga, em vez
  de fio solitário.

### Marcos hero, avatar e carro
- Igrejas (10 no OSM) seguem com torres sineiras, óculo, portas
  em arco e direção de fachada conferida; sem mudança nesta
  rodada além da paleta do entorno.
- Avatar/carro GLB já tinham blob de contato, mas pequeno/fraco
  (0,78 m a 40%; carro 2,05×4,25 m a 44%) e o procedural de
  fallback não tinha nenhum: no A56 (sombra de 768 px em caixa
  de 164 m = texel de ~21 cm) o avatar lia flutuando.
- Correções: blob do avatar 1,0 m a 52%, do carro 2,25×4,5 m a
  55%, presente também no procedural; caixa de sombra mobile
  164→110 m (texel ~14 cm). Carro continua o hatch vermelho do
  conceito (GLB CC0 customizado, clearcoat) — "simples" no
  screenshot é em parte a distância; sem troca de modelo.

### UI mobile
- Card do HUD sem recolher (1/3 da tela), botões de toque de
  64 px, chips de 44 px cortados na borda, faixa de ajuda com
  reticências, atribuição truncada atrás da pill de streaming,
  24 labels sempre desenhados e cortados na borda.
- Correções: card recolhível (nasce recolhido em tela pequena,
  só o título; botão expande), botões de toque 56 px, joystick
  96 px, chips de 38 px com rolagem sinalizada por desbotamento
  nas bordas, ajuda/prompt quebra em até 2 linhas sem cortar,
  atribuição inteira em até 2 linhas com a pill de streaming
  acima dela, labels com declutter por distância (perto ganha,
  colisão esconde) e centro preso dentro da tela.

## Checklist polígono a polígono por bairro

Contagens da auditoria (`tools/refino3_audit.py`, mesmos centros/
raios do Refino 2):

### (a) Sítio Histórico/Quatro Cantos (r=650 m)
- 2.881 prédios OSM, 0 derivados, 26,3 km de vias, 49 áreas verdes.
- [x] Chão distinguível: paralelepípedo em escala real na pista
  e no beco/calcadão, calçada cinza, saia de terra, terreno/
  quintal sem areia chapada.
- [x] Fachada com ritmo variado; sombra de contato legível.
- [x] UI compacta; capturas rua + aérea antes/depois.

### (b) Bairro Novo/Casa Caiada (r=650 m)
- 1.232 OSM + 1.418 derivados, 22,3 km de vias, 22 áreas verdes.
- [x] Derivados com fachada; quadras residential desenhadas;
  árvores de calçada; mar recortado pela costa real ao norte.

### (d) Peixinhos/Jardim Brasil (r=800 m)
- 92 OSM + **4.736 derivados**, 43,4 km de vias, 6 áreas verdes.
- [x] Fachada nos derivados (era o bairro mais chapado);
  captura aérea antes/depois.

### (e) Salgadinho/Varadouro (r=850 m)
- 2.172 OSM + 1.855 derivados, 39,0 km de vias, 34 áreas verdes.
- [x] Mar/estuário sem cobrir bairro baixo; captura de rua
  antes/depois.

### (c) Rio Doce/Jardim Atlântico — só a franja sul está no mapa
- [!] Como no Refino 2: o bairro fica ao norte do bbox; a franja
  (919 OSM + 1.285 derivados) recebe as mesmas correções, mas
  ampliar o mapa é fase própria (OSM + quadrículas PE3D novas).

## Orçamento A56 (não regredir)

- Streaming por tile de 256 m e derivados em segundo plano
  intactos; heap do 1º frame segue na casa dos ~215 MB locais do
  perf-fix (conferir nas capturas depois, método headless).
- Custos novos declarados: textura de altura do mar ~0,12 MB;
  árvores instanciadas a mais só nos tiles de detalhe visíveis;
  fachada de derivado só no tile completo perto do foco
  (janela de 6 tris); labels: 24 projeções/frame com declutter.
- FPS/heap no A56 real: só o teste do dono confirma.

## Pendências declaradas

- Piso de altura de 7,6 m no núcleo histórico (2.629 prédios
  acima da altura medida): revisar com conferência rua a rua.
- Largura de via genérica por classe; soleira imóvel a imóvel
  sem fonte livre; cor de fachada por imóvel sem fonte livre
  (paleta amostrada, como desde o piloto).
- Derivados de planta fundida (mediana 120 m²) e 889 na borda
  do bbox: separar casas e limpar artefato pede reprocessar o
  nDSM (fase própria).
- Rio Doce/Jardim Atlântico inteiros fora do bbox.
- Conferência rua a rua contra Street View (referência visual)
  segue pendente desde o Refino 1.

## Medido antes/depois nas capturas (headless, método declarado)

Chromium headless + SwiftShader, `?shot=1` (pixelRatio 0,65,
sombras dinâmicas desligadas no shot), mobile 390×844 com toque,
desktop 1280×800, mesmo enquadramento e mesma espera. Streaming
incompleto nos dois lados (derivados ainda carregando, exceto a
captura de Peixinhos com espera extra) e heap do headless com
variação de GC — triângulos/draws são a comparação firme; FPS e
heap do A56 não foram medidos aqui.

| enquadramento | triângulos antes→depois | draws | labels |
|---|---|---|---|
| aérea inteira desktop | 1,48M → 1,72M | 3.851 → 3.869 | 6 → 13 |
| aérea inteira mobile | 0,97M → 1,24M | 3.093 → 3.098 | 5 → 10 |
| aérea Sítio desktop | 1,99M → 2,04M | 794 → 929 | 5 → 5 |
| aérea Sítio mobile | 1,42M → 1,44M | 681 → 671 | 3 → 3 |
| rua Quatro Cantos desktop | 1,47M → 1,48M | 595 → 569 | 2 → 2 |
| rua Quatro Cantos mobile | 1,32M → 1,34M | 387 → 376 | 0 → 0 |
| rua Salgadinho mobile | 0,26M → 0,28M | 227 → 231 | 0 → 0 |
| aérea Peixinhos mobile | 0,19M → 0,20M | 300 → 304 | 0 → 0 |

O aumento na aérea inteira é a malha cheia do terreno no celular
(+182 mil triângulos declarados) e as áreas/árvores novas; draws
praticamente iguais. Na rua, triângulos e draws estáveis.

Ajustes que nasceram da captura "depois" (não da auditoria):
disco distante com fade radial e raio menor que o domo do céu
(antes furava o domo e desenhava um arco); leito visual assentado
abaixo de 0,85 m (o MDT do estuário oscila em fileiras e furava o
plano do mar em listras); cores do shader do mar em espaço linear
(constante sRGB clareava o mar para cinza); zona do HUD reservada
no declutter de labels (label não nasce atrás do card); pill de
streaming no topo no mobile (embaixo cobria joystick/chips);
card recolhido com largura mínima (o botão cobria o título).
- O shader do mar nasceu com variável `patch` (palavra reservada
  no GLSL): o programa não compilava e o mar sumia em silêncio,
  mostrando o disco distante no lugar — só apareceu lendo o
  console do headless. Renomeada para `patchNoise`; o mar também
  saiu do streaming por tile (plano de 9,6 km direto na cena, um
  draw call) e o disco distante ganhou renderOrder -1.
