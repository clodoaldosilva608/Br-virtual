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
