# Fase 4.1 — Salgadinho + orla de Olinda (primeiro eixo com PE3D novo)

> Entregue na `develop` (preview). `main`/produção só com palavra
> específica do dono. Ordem do `CORREDOR-CONCEICAO-MARCO-ZERO.md`:
> eixo âncora (Sítio Histórico) → **Salgadinho + orla de Olinda**
> → Encruzilhada/Campo Grande/Arruda/Aflitos → Conde da Boa
> Vista/Aurora/Parque 13 de Maio → Marco Zero → orla norte
> (Janga/Pau Amarelo/Ó/Conceição) → costura contínua.

## O que entrou

- **Pipeline** `tools/pe3d_tiles.py` (numpy+Pillow, sem
  rasterio/pyproj): lê os zips MDT/MDE de `data/raw/pe3d/`
  (gitignored, nunca commitados), baixa OSM do recorte via
  Overpass (1 query, cache local, 429 = parada dura) e gera os
  derivados em `public/data/`. Rodar de novo:
  `python3 tools/pe3d_tiles.py` (`--refresh-osm` força nova query;
  `PE3D_DIR=` aponta outro acervo).
- **Dados gerados** (schema igual ao mundo atual, só o novo,
  dedupe por id OSM contra o Sítio Histórico):
  `olinda-orla-salgadinho.json`, `terrain-4-1.json` (grade MDT do
  bbox inteiro) e `tiles-4-1-manifest.json` (tiles de 256 m
  alinhados à Fase 4.0: id, bbox, centro, contagens, projeção e
  atribuições). Relatório numérico em `docs/FASE-4-1-DADOS.md`
  (regenerado pelo pipeline).
- **Runtime** (`src/main.ts`): busca a expansão e mescla sobre o
  mundo atual (prédios/vias/POIs deduplicados por id, terreno
  substituído pela grade expandida); se os arquivos faltarem, o
  mundo atual abre igual. Vista aérea, minimapa, colisão e limites
  de movimento acompanham o terreno novo automaticamente. Tiles
  256 m/LOD da Fase 4.0 fatiam o mundo mesclado.
- **Atribuição PE3D visível** nos créditos, conforme termos:
  citação ao Governo do Estado de Pernambuco e à Secretaria de
  Desenvolvimento Econômico. Ortoimagem não entra como raster no
  produto (só consulta de implantação/cor média).

## Números medidos (pipeline, 24/12/2026)

- Recorte: lat −8,048..−8,004, lon −34,878..−34,838.
- **4.661 prédios novos** (total mesclado 11.883), altura
  `hSrc=pe3d` (p90 de MDE−MDT) em 1.555 (33,4%); restante
  estimado declarado (tag OSM ou 7,0 m). **1.475 vias novas**
  (922 nomeadas), 237 áreas, 118 POIs, 17 landmarks novos
  (inclui Salgadinho e Praia dos Milagres, pontos reais do OSM).
- Terreno: grade 349×349 (~13 m), mediana MDT; **169 tiles**
  de 256 m com objeto no manifesto.
- Conversão UTM 25S/SIRGAS2000 ↔ local conferida: erro de volta
  0,000019 m nos pontos de controle (Quatro Cantos, Alto da Sé,
  Salgadinho, Marco Zero); resíduo da convenção local vs
  landmarks atuais ≤0,134 m. Detalhe em `FASE-4-1-DADOS.md`.

## Limite crítico declarado

O acervo PE3D baixado (21 quadrículas do bbox ampliado) **não
cobre a faixa central deste eixo** (lat ≈−8,040..−8,020:
Salgadinho, Varadouro sul, orla Bairro Novo/Casa Caiada) nem o
canto sudeste do recorte — as folhas dessa janela eram do acervo
anterior de Olinda, que não está neste ambiente. Nessa faixa o
terreno é interpolado (Laplace, declarado no manifesto) e a
altura é estimada; é por isso que só 33,4% dos prédios novos têm
altura medida. Baixar as folhas dessas janelas no portal PE3D e
rodar o pipeline de novo troca estimativa por medição sem mudar
schema nem runtime. OSM também é esparso fora do centro (poucas
plantas em Salgadinho/Peixinhos) — trecho entra como cenário de
passagem onde falta planta, sem inventar prédio.

## Próximos eixos (estimativa honesta)

Cada eixo novo = 1 recorte OSM + folhas PE3D do trecho + rodar o
pipeline + prova no A56. Com o pipeline pronto, o gargalo deixa
de ser código e passa a ser (a) cobertura de folhas PE3D por
trecho e (b) densidade do OSM. Ordem registrada: Encruzilhada →
Campo Grande → Arruda → Aflitos; Conde da Boa Vista → Rua da
Aurora → Parque 13 de Maio; Marco Zero/Recife Antigo; orla norte
Janga/Pau Amarelo/Ó/Conceição; costura contínua. Centro do Recife
é denso/alto: validar orçamento de tile no A56 antes de abrir
cada bairro. Merge/produção só com palavra específica do dono.

## Refino 1 (24/12/2026, só develop/preview)

- Fileira central PE3D baixada (NE-A-III Salgadinho/Varadouro/orla,
  NO-B-IV Encruzilhada/Arruda/Aflitos, NO-B-III Casa Amarela/Casa
  Forte; orto da NO-B-III aparentemente inexistente no portal).
  Pipeline rerodado: altura medida dos prédios novos da 4.1 subiu de
  1.555/4.661 (33,4%) para **4.498/4.661 (96,5%)**; terreno da faixa
  central deixou de ser interpolado (nodata restante = mar/janela
  sudeste, declarado em `FASE-4-1-DADOS.md`).
- Edificações que faltavam no OSM derivadas do nDSM LiDAR
  (`tools/refino_derivados.py`, auditoria em
  `docs/REFINO-1-DERIVADOS.md`): total de prédios 11.883 → 30.504,
  derivados marcados `src=pe3d-ndsm`, volume simples no render, cor de
  telhado medida na orto onde ela cobre. Referência visual/marcos e
  lista de conferência Street View em `docs/REFINO-1-REFERENCIA.md`
  (Google só referência, nada extraído).
- Próximo eixo Encruzilhada/Campo Grande/Arruda/Aflitos: MDT+MDE da
  NO-B-IV já no acervo; falta 1 query OSM a oeste de lon −34,878.
  Merge/produção só com palavra específica do dono; FPS no A56 a
  medir por ele (não afirmado).
