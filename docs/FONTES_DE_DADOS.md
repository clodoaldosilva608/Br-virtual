# Fontes de dados e licenças

## OpenStreetMap (ruas, construções, pontos)

- Consulta via Overpass API (`tools/fetch_osm.py`).
- Dados © OpenStreetMap contributors, licença **ODbL 1.0**.
- Obrigações: mostrar a atribuição no produto e, ao distribuir
  publicamente uma base derivada, mantê-la sob a ODbL.
- Qualidade: o traçado e as plantas são reais, mas alturas de prédio,
  nomes de alguns pontos e interiores podem estar ausentes ou desatualizados.
  Correções devem ser feitas no próprio OpenStreetMap quando forem fatos
  do mundo real.

## Elevação (terreno e ladeiras)

- **Principal: MDT do PE3D** (LiDAR bare-earth de 1 m, ver abaixo).
  A grade do jogo (161×161, ~14 m) amostra a mediana do MDT numa
  janela de ~15 m: **22.266 dos 25.921 pontos (85,9%)** vêm do MDT;
  o restante (mar e bordas fora do acervo) cai para o fallback.
- **Fallback: Terrain Tiles** (Tilezen/Mapzen, AWS Open Data, formato
  Terrarium; compila SRTM, GMTED2010, ETOPO1 e outras fontes),
  resolução efetiva ~30 m. Créditos exibidos no produto; lista completa
  de atribuições do projeto Tilezen (joerd) deve ser revisada antes do
  lançamento comercial. O SRTM enxerga telhado e copa, por isso
  superestimava altitudes no Sítio Histórico (Quatro Cantos: 30,9 m no
  SRTM contra 21,0 m no MDT; Alto da Sé: 56,5 m contra 55,1 m).

## PE3D — Pernambuco Tridimensional (altura e terreno reais)

- LiDAR oficial do Governo de Pernambuco (APAC), portal
  `pe3d.pe.gov.br`, download gratuito com cadastro. Produtos usados:
  **MDE** (superfície) e **MDT** (terreno), raster GeoTIFF de 1 m,
  UTM 25S/SIRGAS2000, nodata -9999. Altura do prédio = percentil alto
  de `MDE − MDT` dentro da planta do OpenStreetMap (p90; p97 nas
  igrejas, para captar a torre), com exigência de cobertura mínima e
  limites sãos — `tools/pe3d_heights.py`, mosaico preguiçoso de
  folhas. Prédios assim marcados levam `hSrc: "pe3d"` no JSON do
  mundo; os demais seguem estimados. O terreno também vem do MDT
  (ver acima).
- Atribuição exibida no produto: "PE3D — Pernambuco
  Tridimensional/APAC". Os rasters brutos **não** são redistribuídos
  neste repositório (ficam em `data/raw/pe3d/`, gitignored, com
  inventário local em `data/raw/pe3d/INVENTARIO.md`); só as alturas e
  o terreno derivados entram no mundo gerado. Antes de uso comercial,
  confirmar os termos de uso do portal.
- **Acervo baixado em 21–22/12/2026**: Olinda inteira + margem
  (aprox. lat -8,06..-7,94, lon -34,93..-34,82), quadrículas do
  portal 1089, 1091, 1107, 1111, 1446, 1448, 1462, 1464, 1466, 1469,
  1470, 1472, 1688, 1745, 1793, 1796, 1799, 1802, 1808, 1811, 1814,
  1817, 1829, 1835, 1838, 1859, 1865, 1904 e 1907 — **29 folhas
  únicas, MDE+MDT em todas** (1,38 GB de zips; duplicatas de retry
  descartadas por nome interno da folha). Extensão total do acervo
  (com lacunas fora de Olinda): E 276.039–300.292,
  N 9.105.898–9.131.427 (UTM 25S). Para rebaixar: portal > mapa >
  selecionar quadrículas > tipo de arquivo (MDE/MDT RASTER) >
  Download > Confirmar, com o login do responsável; deixar os zips
  em `data/raw/pe3d/` e rodar `npm run data:build` (extração e
  mosaico automáticos).
- **Resultado no recorte atual**: **6.633 dos 7.222 prédios (91,8%)
  com altura medida** (mediana 5,9 m; p25 4,3 m; p75 7,2 m; máx.
  23,1 m, a Caixa D'Água). Igrejas principais: Carmo 20,2 m,
  Misericórdia 18,4 m, Sé 17,3 m, São Bento 15,8 m, São Francisco
  13,9 m. Os 589 restantes seguem estimados (7,0 m): LiDAR sem
  retorno válido na planta (cobertura <30%, altura <2,5 m ou planta
  fora do acervo) — não é falta de download. Delta contra a
  estimativa anterior: mediana -1,0 m (a estimativa era alta).

Folhas do acervo (extensão UTM 25S, metros):

| Folha | E | N |
|---|---|---|
| SB-25-Y-C-V-4-SE-F-II | 276,039–279,597 | 9,117,404–9,119,826 |
| SB-25-Y-C-VI-3-NE-E-III | 293,218–296,775 | 9,129,007–9,131,427 |
| SB-25-Y-C-VI-3-NO-E-III | 279,430–282,988 | 9,128,943–9,131,364 |
| SB-25-Y-C-VI-3-NO-F-IV | 289,771–293,329 | 9,128,992–9,131,412 |
| SB-25-Y-C-VI-3-SE-A-III | 293,238–296,795 | 9,124,399–9,126,819 |
| SB-25-Y-C-VI-3-SE-A-IV | 296,685–300,242 | 9,124,414–9,126,834 |
| SB-25-Y-C-VI-3-SE-C-I | 293,249–296,806 | 9,122,094–9,124,514 |
| SB-25-Y-C-VI-3-SE-C-II | 296,695–300,252 | 9,122,110–9,124,530 |
| SB-25-Y-C-VI-3-SE-C-III | 293,259–296,816 | 9,119,790–9,122,210 |
| SB-25-Y-C-VI-3-SE-E-I | 293,269–296,826 | 9,117,486–9,119,906 |
| SB-25-Y-C-VI-3-SE-E-II | 296,716–300,272 | 9,117,501–9,119,921 |
| SB-25-Y-C-VI-3-SE-E-IV | 296,726–300,282 | 9,115,197–9,117,617 |
| SB-25-Y-C-VI-3-SO-B-III | 286,345–289,903 | 9,124,367–9,126,788 |
| SB-25-Y-C-VI-3-SO-C-I | 279,463–283,021 | 9,122,030–9,124,451 |
| SB-25-Y-C-VI-3-SO-D-III | 286,367–289,924 | 9,119,758–9,122,179 |
| SB-25-Y-C-VI-3-SO-E-II | 282,932–286,489 | 9,117,437–9,119,858 |
| SB-25-Y-C-VI-3-SO-F-III | 286,389–289,946 | 9,115,149–9,117,570 |
| SB-25-Y-C-VI-3-SO-F-IV | 289,834–293,391 | 9,115,165–9,117,586 |
| SC-25-V-A-III-1-NE-A-I | 293,291–296,847 | 9,112,877–9,115,297 |
| SC-25-V-A-III-1-NE-A-II | 296,736–300,292 | 9,112,892–9,115,312 |
| SC-25-V-A-III-1-NO-A-III | 279,519–283,076 | 9,110,507–9,112,929 |
| SC-25-V-A-III-1-NO-B-I | 286,399–289,956 | 9,112,845–9,115,266 |
| SC-25-V-A-III-1-NO-B-II | 289,845–293,402 | 9,112,861–9,115,282 |
| SC-25-V-A-III-1-NO-B-III | 286,410–289,967 | 9,110,540–9,112,961 |
| SC-25-V-A-III-1-NO-B-IV | 289,856–293,412 | 9,110,556–9,112,977 |
| SC-25-V-A-III-1-NO-C-II | 282,976–286,533 | 9,108,220–9,110,641 |
| SC-25-V-A-III-1-NO-C-III | 279,542–283,099 | 9,105,898–9,108,320 |
| SC-25-V-A-III-1-NO-D-II | 289,867–293,423 | 9,108,252–9,110,673 |
| SC-25-V-A-III-1-NO-D-III | 286,432–289,988 | 9,105,932–9,108,353 |

## Modelos 3D do avatar e do carro

- Base **CC0 1.0** da biblioteca Mint ("Young Man in White T-Shirt" e
  "Blue Hatchback Car"), customizada para as referências aprovadas
  (`tools/customize_models.py`, rig/animação em `src/models.ts`).
  Detalhes e URLs em `LICENSES.md`. Sem marcas de terceiros.

## O que NÃO usar sem licença

- Imagens e dados 3D do Google Maps/Earth e do Street View.
- Fachadas, logotipos e marcas de empresas sem autorização do parceiro.
- Fotos de terceiros sem licença compatível.

## Alternativas futuras de fidelidade

- Ortofotos e bases cartográficas oficiais (prefeitura/estado/IBGE),
  verificando a licença de cada uma.
- Levantamento próprio com drone/fotogrametria dos marcos, com autorização
  quando exigida.
- Parceria com a prefeitura e órgãos de patrimônio para dados oficiais.
