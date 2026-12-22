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

- Terrain Tiles (Tilezen/Mapzen), hospedado no AWS Open Data, formato
  Terrarium; compila SRTM, GMTED2010, ETOPO1 e outras fontes.
- Créditos exibidos no produto; lista completa de atribuições do projeto
  Tilezen (joerd) deve ser revisada antes do lançamento comercial.
- Resolução efetiva ~30 m: suficiente para as ladeiras, insuficiente para
  degraus e calçadas. Suavizamos a grade no pipeline.

## PE3D — Pernambuco Tridimensional (altura real dos prédios)

- LiDAR oficial do Governo de Pernambuco (APAC), portal
  `pe3d.pe.gov.br`, download gratuito com cadastro. Produtos usados:
  **MDE** (superfície) e **MDT** (terreno), raster GeoTIFF de 1 m,
  UTM 25S/SIRGAS2000. Altura do prédio = percentil alto de
  `MDE − MDT` dentro da planta do OpenStreetMap
  (`tools/pe3d_heights.py`); prédios assim marcados levam
  `hSrc: "pe3d"` no JSON do mundo, os demais seguem estimados.
- Atribuição exibida no produto: "PE3D — Pernambuco
  Tridimensional/APAC". Os rasters brutos **não** são redistribuídos
  neste repositório (ficam em `data/raw/pe3d/`, gitignored); só as
  alturas derivadas por imóvel entram no mundo gerado. Antes de uso
  comercial, confirmar os termos de uso do portal.
- Estado em 22/12/2026: baixada a quadrícula **1091-OLINDA**, folha
  `SC-25-V-A-III-1-NE-A-II` (E 296.736–300.292, N 9.112.892–9.115.312).
  Ela cobre só a **faixa leste** do recorte (Varadouro/orla): 469 dos
  7.222 prédios ganharam altura medida. O Sítio Histórico
  (Alto da Sé, Quatro Cantos, Carmo) fica **a oeste** dessa folha —
  faltam as quadrículas vizinhas que cobrem E 294.666–296.736 e
  N 9.112.593–9.114.795. Com elas, basta rodar `npm run data:build`.
- O terreno continua vindo do SRTM: o MDT baixado não cobre o
  recorte (só a faixa leste, área baixa de orla). Quando o MDT do
  Sítio Histórico chegar, a grade do terreno passa a vir dele (1 m).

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
