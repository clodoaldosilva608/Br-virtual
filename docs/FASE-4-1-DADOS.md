# Fase 4.1 — dados Salgadinho + orla de Olinda (gerado por tools/pe3d_tiles.py)

Gerado em 2026-12-24 · bbox lat -8.048..-8.004,
lon -34.878..-34.838 (proposto, sem ajuste) · base OSM 2026-12-24T13:40:57Z
(fonte: cache local) · origem local lat -8.014, lon -34.8525
(x=leste, z=sul, metros).

## Números medidos nesta geração

| Item | Valor |
|---|---|
| Prédios novos (dedupe por id OSM; 7222 já estavam no mundo atual) | 4661 |
| Altura medida PE3D (hSrc=pe3d) | 4498 (96.5%) |
| Altura estimada (hSrc=estimado: tag height/levels do OSM ou 7,0 m) | 163 |
| Vias novas (854 dedupe; 922 nomeadas) | 1475 |
| Áreas novas (143 dedupe por kind/nome/centroide) | 237 |
| POIs nomeados novos (186 dedupe) | 118 |
| Landmarks novos (bairro/praia do OSM) | 17 |
| Tiles 256 m com objeto | 169 |
| Terreno | grade 349×349, dx=12.67 m, dz=13.98 m, nodata 31115/121801 pontos preenchidos por interpolação harmônica |
| Folhas PE3D usadas | SC-25-V-A-III-1-NE-A-I, SC-25-V-A-III-1-NE-A-II, SC-25-V-A-III-1-NE-A-III, SC-25-V-A-III-1-NE-C-I, SC-25-V-A-III-1-NO-B-II, SC-25-V-A-III-1-NO-B-IV, SC-25-V-A-III-1-NO-D-II |

Landmarks novos: Peixinhos, Jardim Brasil, Vila Popular, Monte, Milagres, Santa Tereza, Sítio Novo, 7º/RO, Guadalupe, Bonsucesso, Varadouro, Carmo, Amparo, Amaro Branco, Salgadinho, Praia del Chifre, Praia dos Milagres.

Tamanhos: `olinda-orla-salgadinho.json` 1754434 bytes, `terrain-4-1.json` 534999 bytes, `tiles-4-1-manifest.json` 31891 bytes.

## Conferência de conversão (lat/lon -> UTM 25S -> volta; lat/lon -> local -> volta)

| Ponto | UTM E | UTM N | local x/z | erro volta UTM | erro volta local | MDT amostrado |
|---|---|---|---|---|---|---|
| Quatro Cantos (-8.0147051, -34.8527961) | 295796.26 | 9113616.01 | -32.6 / 78.0 | 1.9e-05 m | 0.0 m | 20.5 m |
| Alto da Sé (-8.0129859, -34.8519795) | 295885.43 | 9113806.57 | 57.4 / -112.2 | 1.9e-05 m | 0.0 m | 55.2 m |
| Salgadinho (coord. do doc do corredor) (-8.0249, -34.8644) | 294522.03 | 9112482.58 | -1311.9 / 1205.5 | 1.9e-05 m | 0.0 m | 3.1 m |
| Marco Zero (-8.0629, -34.87151) | 293757.38 | 9108275.87 | -2095.7 / 5408.1 | 1.9e-05 m | 0.0 m | 2.9 m |

Resíduo máximo da convenção local contra os 7
landmarks do mundo atual: 0.134 m (arredondamento de 0,1 m
do arquivo atual).

## Método

- Prédio: `base` = mediana do MDT amostrado dentro da planta;
  `height` = p90(MDE−MDT) na planta, clamp 2,5..120 m, `hSrc=pe3d`
  quando há ≥4 amostras válidas e p90 ≥ 1,0 m; senão `hSrc=estimado`
  (tag `height`/`building:levels` do OSM, ou 7,0 m — estimado fixo do
  mundo atual). Nome do prédio no OSM não entra (`name: null`): marca
  comercial não vira nome de prédio; nome só em POI/landmark.
- Via: `y` de cada ponto = MDT amostrado (0
  pontos sem MDT usaram o terreno expandido); `width` por classe igual
  ao mundo atual (classes novas: motorway 16, *_link 7, track 3,
  corridor 2, construction 6; desconhecida 5,5).
- Área: `base` = MDT no centroide (fallback terreno). Relação
  multipolygon: anéis externos costurados; prédio em relação usa o
  maior anel externo (pátio interno não é recortado).
- Terreno: mediana local do MDT (janela 15×15 m) na grade do bbox
  inteiro, row-major norte→sul; nodata preenchido por interpolação
  harmônica (Laplace) das bordas válidas — no mar herda os valores MDT
  de mar (~−0,6 m); na faixa sem folha interpola norte–sul.
- Tiles: 256 m alinhados à origem local, contagem pelo centroide.
- Geometria recortada ao bbox (planta/área por Sutherland–Hodgman;
  via pelo maior trecho contínuo dentro do bbox).

## Limites

- OSM incompleto fora do centro: planta/rua faltante ou desatualizada
  entra como está (ou não entra); altura estimada é declarada, nunca
  disfarçada de medida. Prédio mais novo que o voo LiDAR cai em
  estimado (p90 < 1,0 m).
- **Cobertura PE3D desta geração**: folhas usadas listadas acima;
  nodata do terreno = 31115/121801 pontos (mar e eventual janela
  sem folha), preenchido por interpolação harmônica declarada;
  0 prédios com base do terreno
  interpolado por falta de MDT na planta. Em 24/12/2026 a fileira
  central lat ≈−8,042..−8,020 (NE-A-III/NO-B-IV/NO-B-III) entrou no
  acervo e trocou estimativa por medição na faixa
  Salgadinho/Varadouro/orla.
- Ortoimagem PE3D não foi usada como raster nem como fonte de cor.
- Coastline do OSM não vira área (linha aberta); a praia entra como
  área `beach` onde o OSM tem polígono.
- Atribuições: OSM ODbL 1.0; PE3D com citação ao Governo de
  Pernambuco e à Secretaria de Desenvolvimento Econômico.

## Como rodar de novo

```sh
cd workspace/olinda-virtual-etapa2
python3 tools/pe3d_tiles.py            # usa cache data/raw/osm-4-1.json
python3 tools/pe3d_tiles.py --refresh-osm   # baixa do Overpass (1 query)
PE3D_DIR=/caminho/pe3d python3 tools/pe3d_tiles.py
```

Rasters PE3D e cache OSM ficam em `data/raw/` (gitignored), nunca no repo.
