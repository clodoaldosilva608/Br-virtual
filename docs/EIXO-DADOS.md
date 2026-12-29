# Eixo Encruzilhada/Campo Grande/Arruda/Aflitos — dados gerados

Gerado por `tools/eixo_tiles.py` em 2026-12-25.
Bbox completo lat -8.048..-8.004, lon
-34.905..-34.838; camada só da faixa oeste nova lon
-34.905..-34.878. Origem local lat -8.014, lon
-34.8525 (x=leste, z=sul, 1 unidade = 1 m). Bases OSM por faixa:
[['2026-12-25T14:41:51Z', '2026-12-25T14:41:51Z', '2026-12-25T14:41:51Z', '2026-12-25T14:41:51Z'], ['2026-12-25T14:41:51Z', '2026-12-25T14:41:51Z', '2026-12-25T14:41:51Z', '2026-12-25T14:41:51Z'], ['2026-12-25T14:41:51Z', '2026-12-25T14:42:50Z', '2026-12-25T14:42:50Z', '2026-12-25T14:42:50Z'], ['2026-12-25T14:42:50Z', '2026-12-25T14:44:51Z', '2026-12-25T14:44:51Z', '2026-12-25T14:43:51Z'], ['2026-12-25T14:44:51Z', '2026-12-25T14:45:51Z', '2026-12-25T14:45:51Z', '2026-12-25T14:46:51Z'], ['2026-12-25T14:46:51Z', '2026-12-25T14:46:51Z', '2026-12-25T14:46:51Z', '2026-12-25T14:46:51Z'], ['2026-12-25T14:47:55Z', '2026-12-25T14:48:58Z', '2026-12-25T14:48:58Z', '2026-12-25T14:48:58Z'], ['2026-12-25T14:48:58Z', '2026-12-25T14:50:02Z', '2026-12-25T14:50:02Z', '2026-12-25T14:50:02Z']].

## Números medidos nesta geração

| Item | Valor |
|---|---:|
| Prédios OSM da faixa oeste | 10313 |
| Altura medida PE3D (`hSrc=pe3d`) | 10164 (98.6%) |
| Altura estimada declarada (`hSrc=estimado`) | 149 |
| Vias | 3045 (2262 nomeadas) |
| Áreas | 370 |
| POIs nomeados | 524 |
| Landmarks | 21 |
| Tiles 256 m com objeto | 253 |
| Terreno | grade retangular 569×375, dx=13.0 m, dz=13.01 m |
| Nodata do terreno | 32599/213375 pontos |
| Folhas PE3D usadas | SC-25-V-A-III-1-NE-A-I, SC-25-V-A-III-1-NE-A-II, SC-25-V-A-III-1-NE-A-III, SC-25-V-A-III-1-NE-C-I, SC-25-V-A-III-1-NO-B-I, SC-25-V-A-III-1-NO-B-II, SC-25-V-A-III-1-NO-B-III, SC-25-V-A-III-1-NO-B-IV, SC-25-V-A-III-1-NO-D-I, SC-25-V-A-III-1-NO-D-II |

Landmarks: Espinheiro, Graças, Aflitos, Torreão, Encruzilhada, Jaqueira, Hipódromo, Rosarinho, Tamarineira, Campo Grande, Ponto de Parada, Arruda, Bomba do Hemetério, Mangabeira, Campina do Barreto, Água Fria, Fundão, Cajueiro, Loteamento Companhia de Caridade, Beberibe, Porto da Madeira.

Tamanhos: `recife-eixo-encruzilhada-arruda.json` 2769884 bytes, `terrain-eixo.json` 916559 bytes, `tiles-eixo-manifest.json` 50262 bytes.

## Dedupe e costura

Dedupe geométrico contra []; ausentes neste ambiente: ['olinda-sitio-historico.json', 'olinda-orla-salgadinho.json']. Sem esses arquivos não houve dedupe de pipeline contra eles; o runtime deduplica por id+geometria ao mesclar as camadas.
Descartados por já existirem com a mesma geometria: prédios
0, vias 0, POIs
0, áreas 9. Mantidos por
serem trecho oeste de objeto cortado na costura com o mesmo id OSM:
prédios 0, vias
0.

## Método e limites

- OSM Overpass em 8 faixas de latitude, cache em `data/raw/osm-eixo*.json`,
  dedupe por tipo+id entre faixas; 429 = parada dura.
- Prédio: base = mediana MDT na planta; altura = p90(MDE−MDT), clamp
  2,5..120 m, `hSrc=pe3d` com ≥4 amostras e p90 ≥1,0 m; senão estimado
  declarado (tag height/levels ou 7,0 m). Nome de prédio do OSM não entra.
- Via: y = MDT amostrado (0 pontos sem MDT
  usaram o terreno expandido); largura por classe igual ao mundo atual.
- Terreno: mediana MDT em janela 15×15 m; nodata por interpolação
  harmônica declarada. O canto sudeste oceânico sem quadrícula PE3D é
  nodata/mar, não medição. 0 prédios
  usaram base do terreno por falta de MDT na planta.
- Derivados nDSM: ver `tools/eixo_derivados.py` e o bloco
  `meta.stats.eixo` da camada quando gerados.
- Atribuições: OSM ODbL 1.0; PE3D com citação ao Governo de Pernambuco
  e à Secretaria de Desenvolvimento Econômico. Google só referência
  visual declarada; nada extraído.

## Conferências de conversão

| Ponto | UTM E | UTM N | local x/z | erro volta UTM | MDT |
|---|---:|---:|---:|---:|---:|
| Campo Grande (relação OSM 4274836) | 292844.83 | 9111893.44 | -2991.6 / 1786.9 | 1.9e-05 m | 2.7 m |
| Encruzilhada (relação OSM 4263965) | 291629.18 | 9111347.51 | -4209.6 / 2327.2 | 1.9e-05 m | 2.8 m |
| Arruda (relação OSM 4274835) | 291767.59 | 9112582.58 | -4065.5 / 1092.9 | 1.9e-05 m | 4.0 m |
| Aflitos (relação OSM 4263447) | 291057.59 | 9110763.71 | -4783.8 / 2908.2 | 1.9e-05 m | 5.6 m |
| Quatro Cantos | 295796.26 | 9113616.01 | -32.6 / 78.0 | 1.9e-05 m | 20.5 m |
| Marco Zero | 293757.38 | 9108275.87 | -2095.7 / 5408.1 | 1.9e-05 m | sem cobertura |

## Como rodar de novo

```sh
python3 tools/eixo_tiles.py            # caches OSM em data/raw/
python3 tools/eixo_tiles.py --refresh-osm
python3 tools/eixo_derivados.py        # derivados nDSM em chunks
python3 tools/eixo_validate.py         # auditoria dos arquivos gerados
```

Rasters PE3D e caches OSM ficam em `data/raw/` (gitignored), nunca no repo.
