# Fase 4.0 — Infra de tiles no mundo atual + vista aérea

> Entregue na `develop` (preview). Sem mapa novo: o mundo continua o
> Sítio Histórico atual (7.222 prédios, 854 vias, terreno
> 2.315 × 2.211 m). A `main`/produção só recebe com palavra
> específica do dono. Números abaixo são **medições do build local**
> (Chromium headless, renderizador software SwiftShader, modo
> `?shot` sem sombra, `renderer.info`) — não são FPS do A56.

## Vista aérea (o que o dono não encontrava)

Antes: modo voar e "Vista de cima" ficavam dentro do painel de
busca/opções, que no celular nasce fechado atrás da lupa; a vista
enquadrava o avatar (+900 m), a névoa apagava o mapa de longe e o
minimapa teleportava o avatar.

Agora:

- Botão **"Vista aérea" sempre visível no HUD** (celular e desktop,
  fora do painel), com estado ativo; tecla **F** alterna, **Esc**
  volta ao avatar.
- Entrar **enquadra o mapa inteiro** (bbox do terreno) em vista
  inclinada; barra aérea com **Mapa inteiro / Descer aqui /
  Norte ↑ / Voltar ao avatar**.
- Navegar: arrastar com um dedo/mouse = deslizar pelo mapa (pan);
  pinça/roda = zoom da rua ao mapa inteiro; dois dedos giram;
  WASD/setas deslizam, `+`/`-` zoom, Q/E altura do alvo. Limites
  suaves nas bordas do mundo; câmera nunca abaixo do terreno.
- **Descer aqui** pousa o avatar no centro da vista (colisão e
  superfície respeitadas, pronto para andar); clique duplo desce
  naquele ponto. Minimapa na vista aérea **navega a câmera** (com
  retículo azul do alvo) em vez de teleportar.
- Névoa recua com a altitude e rótulos de referência continuam
  legíveis com o mapa inteiro enquadrado.
- Deep-links: `?mode=aerea` (mapa inteiro),
  `?mode=aerea&x=-33&z=78&dist=340` (aproximado num ponto),
  `?mode=fly` antigo continua valendo.

## Tiles de 256 m com LOD (`src/tiles.ts`)

Os builders emitem geometria fundida do mundo inteiro. A Fase 4.0
fatia cada malha fundida por tile espacial de **256 m** — triângulo
vai para o tile do centroide, instância para o tile da posição —
compartilhando atributos e material (cada tile ganha só um índice
próprio; fatiar copiando vértices triplicava a memória e travava a
abertura). Nenhum vértice muda de lugar; colisão, interiores,
busca, minimapa, spawn e carro não dependem dos tiles.

Camadas e raios de visibilidade (distância ao tile, foco =
avatar/carro no chão, centro do enquadramento na vista aérea):

| Camada | Conteúdo | Some além de |
|---|---|---|
| base | terreno, paredes, telhados, mar | 2.600 m (skyline/mapa inteiro) |
| mid | ruas/calçadas, áreas | 1.050 m (na aérea, escala com o zoom) |
| detail | fachada/vidro/esquadria, faixas, vegetação, postes/fios | 420 m |

Rua viva (NPCs/carros parados do piloto, instanciada e animada)
não é fatiada: o grupo inteiro só aparece perto do jogador ou com
a vista aérea aproximada. Qualidade adaptativa: FPS sustentado
abaixo de ~27 baixa o pixelRatio em degraus (1,5 → 1,25 → 1 no
celular), sem oscilar de volta na sessão.

Manifesto em runtime (`TileWorld.manifest()`): id `tile_<tx>_<tz>`,
bbox, centro, objetos e triângulos por tile — **143 tiles,
1.596 objetos** no mundo atual. É a mesma estrutura que o
streaming futuro vai usar: quando os dados de Paulista/Recife
chegarem, cada tile vira arquivo próprio carregado por distância
(máx. 2 carregando por vez, descarregar longe com `dispose`),
mantendo id/bbox. Debug: `?tiles=1` mostra tiles/objetos visíveis,
draw calls, triângulos, FPS aproximado e degrau de qualidade.

### Medido antes × depois (build local, `?shot`, sem sombra)

| Cena | Antes | Depois |
|---|---|---|
| Spawn Quatro Cantos 1280×800 | 4.330.942 tri · 300 draws | 1.002.646 tri · 471 draws |
| Vista aérea mapa inteiro | — (não existia) | 2.591.641 tri · 1.139 draws, dist. 2.294 m |
| Vista aérea zoom rua (dist. 340 m) | — | 1.598.947 tri · 532 draws |

Leitura honesta: triângulos no spawn caíram **~77%** (detalhe longe
não desenha mais); draw calls subiram porque cada tile desenha as
suas malhas — troca deliberada, e o gargalo no celular tende a ser
vértice/fragmento, mas **só o teste no A56 confirma**. Se o A56
acusar draw call, os próximos passos são fundir a camada base de
tiles distantes num impostor único e/ou baixar o raio de detalhe.
FPS do A56: **não medido** nesta entrega.

## PE3D — o que o dono precisa baixar (com o login dele)

Senha nunca em chat: ele entra no portal `pe3d.pe.gov.br` no
navegador dele, baixa e entrega os arquivos. Acervo atual cobre
Olinda + entorno (lat -8,06..-7,94, lon -34,93..-34,82; 29 folhas
MDE+MDT). Falta a área ampliada inteira:
**bbox de trabalho lat -8,075..-7,865, lon -34,905..-34,815**
(Praia da Conceição → Salgadinho → Campo Grande/Encruzilhada/
Aflitos/Arruda → Conde da Boa Vista/Rua da Aurora/Parque 13 de
Maio → Marco Zero).

No portal, selecionar **todas as quadrículas que intersectam esse
bbox** e baixar, para cada uma, os três produtos:

1. **MDT RASTER** (terreno) — obrigatório;
2. **MDE RASTER** (superfície; altura do prédio = MDE − MDT) —
   obrigatório;
3. **ORTOFOTO** — baixar junto; uso como consulta de
   implantação/cor média de telhado/vegetação, sem redistribuir o
   raster bruto, confirmando os termos do portal antes de uso
   comercial (pendência já registrada em `FONTES_DE_DADOS.md`).

Não renomear os zips: o nome interno da folha é a identidade no
mosaico. Entregar os arquivos para entrarem em `data/raw/pe3d/`
(gitignored, fora do repo, com inventário local como hoje) e rodar
`npm run data:build`. Folhas que já existirem do acervo de Olinda
podem ser puladas — duplicata é descartada pelo nome da folha.
Prioridade se for baixar em partes: primeiro Paulista
(Conceição/Janga/Pau Amarelo, lat acima de -7,94) e centro do
Recife (lat abaixo de -8,04: Conde da Boa Vista, Aurora, Parque
13 de Maio, Marco Zero); Salgadinho/Campo Grande/Encruzilhada/
Aflitos/Arruda podem cair em parte no acervo atual — confirmar
folha a folha no inventário depois do download.

## Próximo passo

1. Dono testa no A56: botão Vista aérea, navegar o mapa inteiro,
   Descer aqui, andar/dirigir igual a antes; `?tiles=1` se quiser
   ver os números no aparelho.
2. Com as folhas PE3D entregues: Fase 4.1 (Olinda orla ↔ Sítio
   Histórico) gerando tiles de verdade por arquivo, na ordem do
   `CORREDOR-CONCEICAO-MARCO-ZERO.md`.
