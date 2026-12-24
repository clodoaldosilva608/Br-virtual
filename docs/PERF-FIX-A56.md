# Correção da trava no A56 (24/12/2026)

Produção (Refino 1, `main` a23940a) travou no Samsung Internet do
A56 real do dono: "A aba travou". Esta correção vai só na `develop`
(preview) — produção só com nova palavra dele.

## Causa provada (medição local, antes da correção)

Tudo era construído de uma vez, síncrono, antes do primeiro frame:
fetch + parse de ~9,6 MB de JSON (derivados inclusive), extrusão e
merge dos 30.504 prédios com detalhe de fachada, ruas, vegetação,
postes, colisão — com a tela de carregamento parada num texto fixo.

- Geometria só dos prédios: **5,69M triângulos, 17,07M vértices,
  ~769 MB de atributos** (detalhes de fachada: 3,28M triângulos).
- `buildBuildings` sozinho estoura um heap de 512 MB (OOM
  reproduzido em Node com `--max-old-space-size=512`).
- Headless desktop (Chromium + SwiftShader, sem throttle): heap JS
  de **2,69 GB**, primeiro frame aos **117 s**, spawn com 1,46M
  triângulos e 546 draw calls. No celular, a aba morre por memória.

Rede não era o gargalo: os JSON somam ~1,7 MB em gzip.

## Correção (nenhuma edificação some)

1. **Streaming de prédios por tile de 256 m**
   (`src/building-stream.ts`): perto do foco, build completo como
   antes (paredes texturizadas, telhado de quatro águas, fachada
   detalhada), construído em lotes pequenos e fundido por camada;
   longe, **volume simplificado** com a planta, a altura e as cores
   reais (telhado medido na orto PE3D quando há) — ~30 triângulos
   por prédio, 1 draw call por tile. O foco anda: tile que entra no
   raio sobe para completo, tile que fica longe desce para volume
   com dispose da geometria (memória devolvida). Vista aérea afastada
   mostra o mapa inteiro em volumes; aproximando, o detalhe volta.
2. **Derivados do Refino 1 fora do boot**: os 4 arquivos
   (18.621 edificações) baixam em segundo plano depois do primeiro
   frame, entram no streaming e na colisão, com indicador de
   progresso. Idem modelos GLB do avatar/carro.
3. **Boot em fases com progresso real** (barra + texto) e respiro
   entre lotes: ruas, vegetação e postes também em lotes.
4. **Atributos compactos**: cor em Uint8 e normal em Int8
   normalizados, UV só onde há textura (18–26 B/vértice em vez de
   44). Texturas procedurais em cache (antes redesenhadas a cada
   chamada do builder).
5. **Perfil mobile agressivo**: pixelRatio ≤ 1,25, sem MSAA, sombra
   768 PCF, raios de tile menores (base 1700/mid 820/detail 340),
   terreno com metade da resolução de malha (altura jogável segue
   na grade cheia), anisotropia 2. Qualidade adaptativa desce até
   0,85 e, no último degrau, desliga a sombra dinâmica.

## Números depois (medição local declarada)

- Volume simplificado de **todas** as 30.504 edificações:
  0,92M triângulos, 21,6 MB de atributos (antes: 5,69M / 769 MB).
- Build completo só no entorno do spawn (raio mobile 340 m,
  2.088 prédios): 1,79M triângulos / 113,7 MB de atributos,
  construído em lotes (pico de heap do lote, não do conjunto).
- Simulação do streaming em Node (heap limitado a 512 MB, sem OOM):
  boot constrói 6.973 prédios; com os derivados, os 30.504 ficam
  representados (14 tiles completos + 201 em volume no spawn);
  vista aérea do mapa inteiro: 0,93M triângulos em 216 objetos;
  teleportar para longe devolve os tiles do spawn a volume.
- Headless perfil mobile (412×915, DPR 2,625, CPU 4×, SwiftShader —
  tempo **não** representa o A56, que tem GPU de verdade): primeiro
  frame com heap de 202 MB (antes: 2,69 GB no desktop sem throttle),
  pixelRatio 1,25. FPS do A56 só o teste dele confirma.

## Trade-offs declarados

- Longe do jogador (>340 m no celular, >460 m no desktop) a
  edificação é volume sem detalhe de fachada e com telhado em leque
  até o ápice, não quatro águas com cumeeira. Ao aproximar, o tile
  sobe para o build completo (pode haver troca visível a ~340 m,
  mesma distância em que a camada de detalhe já aparecia/sumia).
- Ruas/vegetação/postes são construídos sem os derivados na grade
  de afastamento (eles chegam depois): calçada/árvore/poste pode
  encostar numa edificação derivada longe do núcleo. Colisão com
  derivados entra quando eles carregam (segundos após abrir).
- No celular: sem MSAA, sombra menor e terreno visual mais suave.
- A contagem de construções no HUD sobe de 11.883 para 30.504
  quando os derivados terminam de baixar.
