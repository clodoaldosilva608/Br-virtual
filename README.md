# Olinda Virtual

Mundo virtual de **cidades reais do Brasil**, em escala 1:1, onde o usuário
passeia com um avatar e executa tarefas da vida real: comprar no mercado e no
shopping, ir ao bar, assistir a shows e peças, pagar contas, usar serviços
bancários e públicos — com comerciantes, empresas, órgãos públicos e
entidades privadas oferecendo seus serviços dentro do mundo.

A primeira cidade é **Olinda (PE)**, começando pelo Sítio Histórico.
Depois: restante de Olinda → Recife e Região Metropolitana → polos de
Pernambuco → capitais do Nordeste → capitais do Brasil, conectadas entre si.

## Estado atual (v0.2 — mapa real + arquitetura colonial)

O protótipo já nasce do mapa e do relevo reais, não de desenho manual:

- **7.222 construções** com a planta real de cada imóvel
- **854 trechos de via** e **340 ruas nomeadas** no traçado real
- **189 pontos reais** (igrejas, mercados, bares, museus, lojas…)
- **Terreno com altitude real** — as ladeiras do Alto da Sé existem no jogo
- Avatar nos Quatro Cantos, busca por rua/ponto, minimapa real clicável,
  modo andar/voar e rótulos dos pontos de referência
- **Casarões coloniais**: telhado inclinado de telha, fachadas em cores
  vivas com moldura branca, portas e janelas em arco com venezianas
- **Igrejas**: paredes brancas com detalhes amarelos, torres sineiras com
  sino, portas em arco, óculo e cruz

> As alturas e as cores de cada casarão ainda são estimadas a partir do
> padrão colonial (o OpenStreetMap raramente traz `height`/cor nesta área).
> A cor e a fachada exatas de cada imóvel são uma fase posterior, com
> levantamento fotográfico dos pontos-chave.

## Como rodar

```bash
npm install
npm run dev
```

## Como o mapa real é gerado

```bash
pip install -r requirements-tools.txt
npm run data        # baixa o OpenStreetMap e gera o arquivo do mundo
```

1. `tools/fetch_osm.py` — consulta a Overpass API (OpenStreetMap) e baixa
   ruas, construções, áreas e pontos do recorte.
2. `tools/build_world.py` — projeta latitude/longitude para metros locais
   (1 unidade = 1 metro), amostra a elevação real (Terrain Tiles/SRTM) e
   gera `public/data/olinda-sitio-historico.json`.
3. `src/main.ts` — renderiza terreno, ruas, prédios extrudados, áreas verdes,
   mar e avatar com Three.js.

Para expandir para outra cidade, muda-se o recorte (`BBOX`) e repete-se o
processo. Detalhes em [docs/ARQUITETURA.md](docs/ARQUITETURA.md),
[docs/ROADMAP.md](docs/ROADMAP.md) e
[docs/FONTES_DE_DADOS.md](docs/FONTES_DE_DADOS.md).

## Fontes e licenças dos dados

- Mapa: © OpenStreetMap contributors, licença **ODbL 1.0**
  (openstreetmap.org/copyright)
- Elevação: Terrain Tiles (Tilezen/Mapzen, AWS Open Data), incluindo
  SRTM/GMTED2010/ETOPO1

O código deste repositório é proprietário — ver [LICENSE.md](LICENSE.md).
Os dados derivados do OpenStreetMap seguem a ODbL.
