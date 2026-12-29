# Refino 12 — marcos P1, fachada de rua, avatar/carro por partes, rua viva

Base: Refino 11 validado localmente sobre os Refinos 9+10
deployados (commit `5bfbbec`). Dono mandou continuar refinando
local antes de deployar (26/12/2026 17:36 BRT). Trabalho local,
sem push/deploy/merge e sem tocar `main`/produção.

Fonte: somente OSM/PE3D já locais. Nenhuma fachada, cor ou foto
inventada como medição; forma genérica por tipo real e ritmo
típico declarados. Sem logotipo, marca, escudo ou nome comercial
pintado. Conceitos do dono não copiados ao repo.

## 1. Marcos P1 genéricos por tipo real (`src/landmarks.ts`)

POI só vira marco com associação forte à planta real (dentro do
prédio, ou perto com área/tipo compatíveis); sem planta
comprovada, não cola entrada na casa vizinha. Dedupe por nome +
proximidade e de prédio compartilhado. Elemento fora da planta
só com recuo medido à borda da via; sem recuo, portal rente à
fachada e marquise/pilar/rampa/muro não nascem.

- **Estádio/clube**: anel/cornija no perímetro real, pilastras,
  arquibancada genérica em degraus recuados (≤ ~1,5 m acima da
  altura medida), campo interno, cobertura genérica no lado
  longo, 4 torres de iluminação dentro da planta, portais para a
  rua, muro/grade com abertura. Sem escudo/cor de clube.
  `sports_centre` pequeno vira clube institucional.
- **Culto** (prédio não `kind=church`): portal arqueado, janelas
  altas na frente/laterais de rua, frontão com óculo, campanário
  genérico recuado só com área/altura/fachada suficientes; cruz
  só quando o nome indica igreja/paróquia/capela.
- **Escola/colégio/hospital**: pórtico com painel liso sem
  texto/logo, portas de vidro com montantes, pilastras,
  marquise/pilares/rampa só com recuo, muro/grade com abertura,
  bicicletário/banco dentro do recuo.
- **Praça/parque/Largo da Encruzilhada**: polígono de área manda;
  núcleo pavimentado só se o anel inteiro couber fora de
  via/prédio, caminhos recortados, bancos/luminárias com folga,
  gradil/mureta recuados com aberturas.

Integração na fila de segundo plano do Refino 11, intercalada
por distância ao foco; LOD `mid`/`detail` pelo TileWorld.
Contadores em `userData.landmarks`/`landmarkStats` e
`__olindaStats.landmarks`.

Contagens reais do eixo local (base/orla ausentes neste
ambiente): POIs estádio 2, sports_centre 4, culto 10, escola 76
+ college 3, hospital 16, praça 59; áreas park 112 + garden 1.
Construídos: estádio 2, clube 1, culto 7, escola 25, hospital
15 (4 só por `kind`), praça/parque 96 de 104 planejados.
Pulados sem inventar: escola sem planta forte 53, hospital 4,
culto 3, esporte 1, praça pequena 9, praça sem geometria limpa
8. Largo: 1 dos 2 polígonos ganhou núcleo pavimentado.

Custo medido no eixo: 97 lotes de 256 m, 2 draws de origem por
lote (mid+detail, 193 no total antes do fatiamento por tile),
51.007 tris (mid 11.105 + detail 39.902), maior lote 1.816.
Tetos `LANDMARK_CAPS`: por marco 4.200 estádio / 1.400 culto /
1.800 praça / 1.100 institucional; lote 12.000; global 220.000.
Estourar o teto descarta o marco inteiro, sem meia geometria.
Auditoria sobre o JSON: sem NaN e nenhum vértice baixo sobre via
a mais de 1 m de um prédio.

## 2. Fachada de rua (`src/buildings.ts`)

Recesso profundo de vão (ombreiras, soffit da verga em sombra,
peitoril com pingadeira e escorrimento contido por idade),
entrada por uso+quarteirão (alpendre/degrau na casa, marquise de
portaria no prédio/institucional, casarão sem marquise),
marquise corrida comercial sem placa com vitrine de montantes e
porta recuada, sacada/julieta/contínua com sombra sob laje e
corrimão, grade térrea completa, pingadeira de platibanda,
tubo de queda com cotovelo, caixa de medidor e placa lisa sem
texto. Derivado nDSM em versão barata. Tudo fundido nos
MeshBuilders existentes: **0 draw novo**; cores derivadas da
paleta do imóvel; impostor/atlas inalterados.

Teto duro só dos extras: **≤384 tris/prédio completo, ≤128
derivado**, gasto em ordem de leitura de rua, com nível de
recesso escolhido pelo nº de vãos. Medição headless (60
amostras/arquétipo): casa térrea +65 tris médios, casa 2 pav.
+124, casarão +93, apartamento h27 +239, comércio +145,
institucional +216, derivado casa +22, derivado prédio +59,
impostor +0. Extremos (torre/comércio/escola/casarão/galpão
grandes) dentro do teto; 301.590 vértices sem NaN, avanço
máximo além da planta 0,95 m (marquise).

## 3. Avatar/carro por partes (`src/models.ts`, `src/gameplay.ts`)

Avatar GLB: tênis por partes no osso `shin` (sola com
toe-spring + 16 lugs rentes ao y=0, cabedal, entressola,
biqueira, contraforte, língua, cadarço genérico sem marca,
costura), barra dobrada do jeans com costura dupla, costura de
manga/barra da camiseta e punho afunilado — +18 meshes fundidos
por material, ~6,7 mil tris. `solePlantY` preservado: pior
desvio da sola nova −3 mm correndo, dentro da tolerância da
malha original. Limite declarado: GLB sem osso de mão/dedos;
dedo sobreposto duplicaria a mão, então punho/manga melhoraram
em vez de forçar dedos. Procedural com os mesmos detalhes e mão
por partes fundida (punho, palma, 4 dedos, polegar).

Carro GLB e procedural coerentes: projetor/DRL segmentado,
filetes de lanterna, retrovisor com seta genérica e moldura,
maçaneta com recesso/fechadura, costuras de capô/tampa/portas,
tampa do tanque, saia/lábio/difusor, limpadores com pivô,
antena shark, válvula/tampa central da roda e placa branca
**sem texto nenhum** (saiu o "BRASIL" da textura) com moldura,
parafusos e luz de placa. Interior: costura aparente, pedais
com nervuras, retrovisor interno contido e quebra-sóis
recolhidos sem bloquear cluster/volante/HUD, cinto de colo
(diagonal cliparia sem coluna B — declarado). Rodas, volante e
mãos seguem separados; resto fundido por material.

## 4. Rua viva (`src/streets.ts`)

Rejeição pela pegada inteira (`footprintClear`: cantos + meios
de borda fora de planta e de outra via) e seção transversal
ajustada à fachada, nunca largura nominal. Abrigo de ônibus
genérico novo só em avenida/coletora com calçada ajustada
≥2,1 m comprovada, margem de esquina, espaçamento ≥55 m, teto
26/lote, ~190 tris, sem texto/marca — ritmo típico declarado,
sem `bus_stop` no dado local. Banco de ripas, floreira, sebe,
caixa de passagem, lixeira/balizador/placa refinados com
caminho livre mínimo por tipo e sombra de contato instanciada.
Árvore de calçada só com calçada ≥1,40 m e fora da esquina,
cova/gola de 0,92 m alinhada à via e grade de muda em calçada
larga (teto 180/lote). Desgaste fundido recortado pela seção
ajustada: remendo, mancha de óleo/água, reparo de calçada,
pintura gasta de meio-fio só em esquina comprovada e rampa
genérica de esquina sem afirmar acessibilidade real. Postes com
base flangeada, caixa no mastro e tirante. Contadores em
`userData.wearCounts`/`counts`/`vegetationCounts`.

Limite: builders separados não se enxergam — poste/árvore pode,
raramente, cair dentro de abrigo provado pelo mobiliário.

## Validação

`npm run build` passou (aviso conhecido do vendor Three
>500 kB; maior chunk do app ~118,8 kB). Auditorias
`eixo_validate`, `fix_audit` e `refino4`–`refino12_audit`
passaram. FPS/heap não medidos nem inventados; mundo completo/
GLBs não abrem localmente, então marcos, fachada, tênis sobre a
malha, interior e rua viva só preview + A56 provam.

## Pacote exato Refino 11+12 para o próximo preview autorizado

`index.html`, `src/main.ts`, `src/landmarks.ts`,
`src/buildings.ts`, `src/streets.ts`, `src/models.ts`,
`src/gameplay.ts`, `src/style.css`, `tools/refino11_audit.py`,
`tools/refino12_audit.py`, `docs/REFINO-11.md`,
`docs/REFINO-12.md`, `docs/REALISMO-ROADMAP.md` (13 arquivos).

## Fonte que ainda falta

Ortoimagem PE3D/fotos próprias/Mapillary para cor real de
parede/telhado e fachada imóvel a imóvel; foto dos marcos P1
(estádios, Largo, igrejas, parques) para sair do genérico;
`traffic_signals`/`oneway`/`maxspeed`/`bus_stop`/`bench` no
pipeline OSM para trocar inferência por inventário; modelo
livre com rig de mãos/morphs e carro por partes com portas.
Sem isso, o salto seguinte é prova no A56 e correção do que ela
mostrar — não mais geometria cega.
