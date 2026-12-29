# Eixo Encruzilhada → Campo Grande → Arruda → Aflitos

Estado em 25/12/2026: Refino 3 aprovado pelo dono no A56 e mantido em
preview (`develop` `0b395b3`). Este eixo começa só na `develop`/preview;
`main`/produção seguem intocadas até palavra específica. Um deploy por
vez no conjunto todo; recusa de cota é parada dura.

Base permitida: OSM (ODbL) + PE3D (MDT/MDE/orto com citação ao Governo
de Pernambuco e à Secretaria de Desenvolvimento Econômico) +
Mapillary CC BY-SA/fotos próprias para referência de fachada. Google
Maps/Street View só como referência visual declarada, nunca como dado,
geometria, imagem ou textura extraída.

## Recorte proposto

O mundo atual (Fase 4.1) cobre lat `-8.048..-8.004`, lon
`-34.878..-34.838`. Os centros OSM conferidos em 25/12/2026 mostram que
o eixo fica a oeste dessa borda:

| Bairro | Nó OSM | Relação administrativa | Centro da relação |
|---|---:|---:|---:|
| Campo Grande | -8.0316256, -34.8794090 | 4274836 | -8.030157, -34.879637 |
| Encruzilhada | -8.0367282, -34.8908676 | 4263965 | -8.035042, -34.890686 |
| Arruda | -8.0250816, -34.8913229 | 4274835 | -8.023882, -34.889379 |
| Aflitos | -8.0392007, -34.8967064 | 4263447 | -8.040296, -34.895895 |

Proposta: expandir só para oeste, mantendo sul/norte/leste atuais:

- **Bbox completo proposto:** lat `-8.048..-8.004`, lon `-34.905..-34.838`
- **Faixa nova:** lat `-8.048..-8.004`, lon `-34.905..-34.878`
  (aprox. 4,87 km norte-sul × 2,97 km leste-oeste pela convenção local)
- Origem local continua lat `-8.014`, lon `-34.8525` (x=leste, z=sul,
  1 unidade = 1 m), para não deslocar o mundo já aprovado.

A faixa nova também alcança partes de Torreão, Hipódromo, Rosarinho,
Espinheiro, Graças, Fundão, Cajueiro, Campina do Barreto e Água Fria.
Isso é consequência geométrica do retângulo, não promessa de refinamento
desses bairros nesta rodada.

## Inventário OSM da faixa nova (25/12/2026)

Contagens Overpass `out count`, base OSM de 25/12/2026 ~13:45–13:48 UTC.
Prédios/vias foram contados em quatro faixas de latitude porque a
consulta única estourou nos servidores públicos; elemento que cruza a
divisa de faixa pode ser contado duas vezes, então os totais são teto
aproximado de inventário, não contagem final deduplicada.

| Faixa lat | Prédios OSM | Vias | Vias nomeadas |
|---|---:|---:|---:|
| -8.048..-8.037 | 6.028 | 879 | 623 |
| -8.037..-8.026 | 3.319 | 749 | 515 |
| -8.026..-8.015 | 913 | 759 | 651 |
| -8.015..-8.004 | 132 | 781 | 576 |
| **Soma das faixas** | **10.392** | **3.168** | **2.365** |

Na faixa nova inteira:

- Áreas `leisure`/`natural`/`landuse`: **451** elementos.
- POIs `amenity`/`shop`/`office`/`tourism`/`healthcare`/`craft`/
  `historic`/`emergency`: **847** elementos.
- Lugares `suburb`/`neighbourhood`/`quarter`: **23** elementos.
- Prédios com tag `height`: **21**. Com `building:levels`: **107**
  (esta última contagem veio de espelho com base OSM de 19/12/2026).

Leitura honesta: altura por tag OSM é exceção. Sem PE3D, quase tudo
cairia em altura estimada, o que fere a meta de realismo. A faixa norte
(Arruda/Fundão) tem poucas plantas OSM em relação à densidade esperada;
como em Peixinhos, os derivados nDSM do PE3D tendem a ser decisivos
para não deixar quadra vazia. Nenhuma contagem de derivado é afirmada
antes de processar as folhas.

Reproduzir: `python3 tools/eixo_audit.py` (contagens em faixas,
429 = parada dura, sem baixar geometria).

## O que falta para gerar o eixo de verdade

1. **Folhas PE3D MDT+MDE da faixa oeste** (e orto, se for usar cor média
   de telhado). O acervo PE3D do outro ambiente não está neste
   ambiente; sem ele não há terreno medido, altura medida nem derivado
   nDSM honestos. Não substituir por terreno/altura inventados.
2. Pipeline parametrizado por recorte: hoje `tools/pe3d_tiles.py` é
   fixo na Fase 4.1 (bbox, cache, arquivos de saída e relatório). O eixo
   precisa gerar camada própria (`recife-eixo-encruzilhada-arruda.json`,
   terreno expandido e manifesto de tiles) deduplicando contra o mundo
   atual + Fase 4.1, sem sobrescrever os arquivos aprovados.
3. Runtime carregando camadas de expansão em lista, com fallback: se a
   camada do eixo faltar, o mundo atual abre igual. Terreno válido passa
   a ser o do bbox expandido; derivados entram em segundo plano por
   tile, como no Refino 1, para não regredir o A56.
4. Landmarks/heróis só com fonte: cruzamentos principais e igrejas de
   bairro como volume genérico até foto própria/Mapillary conferir.
   Marca comercial não vira nome de prédio nem fachada.
5. Prova antes/depois desktop+mobile nos mesmos enquadramentos e teste
   do dono no A56. FPS/heap só o aparelho confirma.

## Ordem de construção sugerida

1. Encruzilhada/Campo Grande (costura com Salgadinho e com a borda atual).
2. Arruda/Fundão (mais dependente de derivado nDSM).
3. Aflitos/Espinheiro (denso, prédio alto: fachada detalhada só no anel
   perto, atlas procedural no médio/longe).
4. Costura contínua Salgadinho → eixo → centro, sem tela de carregamento.

Cada trecho só entra com preview provado e palavra do dono. Merge para
`main`/produção continua exigindo palavra específica, separada desta
autorização de começar o eixo em preview.

## Download PE3D do eixo (25/12/2026)

Com login do dono no portal `pe3d.pe.gov.br`, foram confirmados
downloads gratuitos de **MDE RASTER** e **MDT RASTER** para 7
quadrículas: 1117-RECIFE, 1089-RECIFE, 1466-RECIFE, 1464-RECIFE,
1107-RECIFE, 1462-RECIFE e 1091-OLINDA. Depois, com o login salvo,
os arquivos foram baixados no navegador em nuvem, uma quadrícula por
vez, e conferidos neste ambiente em `data/raw/pe3d/` (inventário local
`INVENTARIO.md`, fora do repo): 10 folhas × MDT/MDE = 20 arquivos
(NE-A-I, NE-A-II, NE-A-III, NE-C-I, NO-B-I, NO-B-II, NO-B-III, NO-B-IV,
NO-D-I, NO-D-II), extensão E 286.400–300.293, N 9.108.235–9.115.312.
O bbox do eixo fica coberto em terra; o canto sudeste oceânico não tem
quadrícula no portal e seguirá nodata/mar declarado.

## Estado gerado localmente (25/12/2026, sem push/deploy)

Camada do eixo gerada e validada localmente; nada foi pushado,
deployado ou mergeado, e `main`/produção seguem intocadas.

- Pipeline novo `tools/eixo_tiles.py` (Fase 4.1 intacta): OSM Overpass
  em 8 faixas × 4 categorias com cache em `data/raw/osm-eixo*.json`,
  dedupe por tipo+id entre faixas, 429 = parada dura. Resultado:
  14.548 elementos OSM deduplicados; camada da faixa oeste com
  **10.313 prédios** (10.164 com altura medida PE3D, 98,6%; 149
  estimados declarados), **3.045 vias** (2.262 nomeadas), **370 áreas**,
  **524 POIs**, **21 landmarks** e **253 tiles** de 256 m.
- Terreno expandido do bbox completo: grade retangular **569×375**
  (~13,0 m), 213.375 alturas, nodata **32.599** pontos (canto sudeste
  oceânico sem quadrícula + mar), preenchido por interpolação harmônica
  declarada. Arquivos: `recife-eixo-encruzilhada-arruda.json`
  (2.770.980 bytes; gzip medido 599.859), `terrain-eixo.json`
  (916.559 bytes; gzip 161.101), `tiles-eixo-manifest.json`
  (50.262 bytes). Relatório: `docs/EIXO-DADOS.md`; prova visual dos
  dados: `docs/eixo-dados-preview.png`.
- Derivados nDSM (`tools/eixo_derivados.py`, método do Refino 1 na
  faixa oeste): **32.633 derivados** em 9 chunks
  `derivados-eixo-*.json` (11.240.372 bytes no total; gzip somado
  ~1,58 MB), carregados em segundo plano chunk a chunk. Por trecho:
  Arruda/Fundão/Água Fria 20.038 (OSM só tinha 1.019 prédios ali),
  Encruzilhada/Campo Grande 9.102, Aflitos/Espinheiro/Graças 3.493.
  Sem ortoimagem local: não há veto de vegetação nem cor de telhado
  medida; árvore alta pode virar volume baixo. Relatório:
  `docs/EIXO-DERIVADOS.md`; overlay Arruda/Fundão:
  `docs/eixo-derivados-preview.png`.
- Runtime (`src/main.ts`): expansões em lista com fallback por camada
  (Fase 4.1 → eixo), dedupe por id+geometria (trecho de costura com o
  mesmo id OSM não some), terreno retangular `gridX/gridY` válido como
  último terreno carregado, derivados Refino 1 + eixo em segundo plano
  chunk a chunk. Malha do terreno passa a 568×374 segmentos
  (~425 mil triângulos contra ~242 mil da grade 349²) — custo declarado,
  a provar no A56.
- Validação local: `py_compile` dos scripts, `npm run build` e
  `tools/eixo_validate.py` passaram. Prova visual do mundo completo
  não foi possível neste ambiente porque `public/data` do Sítio
  Histórico/Fase 4.1 e `public/models/*.b64` estão ausentes aqui; as
  provas geradas são dos dados do eixo (terreno/vias/plantas/derivados).

### Limitações e próximos passos

1. Dedupe de pipeline contra Sítio Histórico/Fase 4.1 **não** foi feito
   neste ambiente (arquivos ausentes); o runtime deduplica por
   id+geometria, mas a conferência final da costura exige o ambiente
   completo/preview.
2. Derivados sem orto: baixar orto PE3D das folhas do eixo e rerodar
   com veto de vegetação/cor de telhado antes de chamar o eixo pronto.
3. Push para `develop` + deploy de preview (um por vez, cota conferida)
   e teste do dono no A56 — FPS/heap e visual — só com palavra dele.
   Merge/`main`/produção continuam exigindo palavra específica separada.
