# Refino 4 — costura, mar, fachadas, árvores, rótulos (local)

Pedido do dono em 25/12/2026 à noite ("Continue com os
refinanciamentos" [refinamentos]). Sem push/deploy/merge; entra no
push+deploy único agendado para 26/12/2026 ~12:40 BRT, junto das
correções de avatar/câmera/controles (`docs/CORRECOES-25-12.md`,
não desfeitas). Produção intocada. Auditoria medida:
`tools/refino4_audit.py`.

## 1. Costura eixo × camada antiga + água ao sul

- Terreno: chão urbano mais quente/cinzento e quadra edificada
  predominando em terra baixa plana dos dois lados da costura
  (antes o oeste lia verde-azulado e a faixa vertical aparecia).
  Terra baixa de estuário/mangue (h < 1,35 m, plana, oeste/sul)
  vira verde molhado contínuo, sem virar praia nem quadra cinza.
- Áreas: `residential` alinhada ao novo chão urbano; mancha seca
  reduzida e **água sem mancha seca** (era a poça azul solta);
  água em verde-azulado de estuário, piscina segue azul.
- Mar (shader): terra baixa de 0,18–0,35 m não recebe mais água
  (3.520 células da grade do eixo deixam de virar poça azul;
  37.213 células de leito/estuário seguem com água).
- Prédios: paleta moderna mais quente/variada (14 tons) com
  variação semeada igual no build completo e no impostor; telha
  sem medição de orto mais marrom/cinza, perto da média medida.

## 2. Mar com vida barata

Mesmo plano/shader, 0 geometria nova: duas linhas de arrebentação
andando para a costa sobre a profundidade real do MDT, espuma
rendada mais forte (0,30 → 0,52 de mistura) e legível da vista
aérea (fade mínimo 0,5), ondulação normal mais forte com piso
de detalhe longe. Praia segue legível pela faixa de areia do
terreno + espuma na cota zero.

## 3. Fachadas laterais/fundos

- **Perto (build completo):** janela barata lateral/fundo
  (recesso + vidro + peitoril = 6 triângulos) em prédio OSM fora
  do núcleo (teto 16/prédio) e derivado nDSM fora da frente da
  rua (teto 12/prédio), ritmo típico declarado. Medido nos dados
  do eixo: até 87.897 janelas OSM e 318.118 derivadas **se tudo**
  fosse build completo — na prática só o raio de detalhe
  (340 m no celular) constrói completo; longe vale o atlas.
- **Longe (impostor):** atlas procedural compartilhado em canvas
  512×256 (~0,5 MiB de GPU): um vão por célula de 3,2 × 3,0 m
  (recesso, moldura, vidro com reflexo, peitoril, rodapé/cinta),
  UV half-float por vértice (5,88 MiB se os 42.946 prédios do
  eixo estivessem todos em impostor), telhado em faixa lisa do
  atlas via sentinela. **0 triângulo e 0 draw call novos**;
  triângulos do impostor inalterados (1.497.336 no eixo).

## 4. Árvores

Mesma geometria instanciada e mesma contagem de copa: inclinação
leve, escala não uniforme por eixo, tom de tronco por instância
e variação de matiz/saturação/luz mais larga (copa larga e
palmeira). Correção de custo: árvores de calçada eram plantadas
nos 4 lotes de áreas nas **mesmas posições** (até ~3.000
instâncias duplicadas); agora plantam uma vez, sem perder copa.

## 5. Rótulos e chips

- Rótulo de bairro: fundo quase opaco, borda e sombra mais
  fortes, sem reticências (largura máxima min(78vw, 280px)),
  opacidade cheia na vista aérea (a colisão já decluttera),
  remedida ao girar/redimensionar e clamp corrigido para o
  `translate(-50%,-130%)` (o topo cortava). Margem mínima de
  6 px nas bordas em 360/390/540 px (auditoria).
- Chips de referência: sem máscara de desbotamento (cortava o
  último item), padding e `scroll-padding-inline` de 8 px;
  primeiro e último item inteiros ao rolar até o fim.

## 6. Borda do mapa e linhas finas

- Borda do terreno desbota em 560 m (antes 320 m) até 90% da
  cor de neblina; disco distante em tom mais próximo do terreno
  e fade radial mais cedo — o retângulo some no horizonte.
- Linhas verticais finas no canto da vista aérea: o jitter de
  cor por vértice (hash sem correlação) aliasava em listras;
  virou ruído suave de 30 m. Fios/postes seguem só no raio de
  detalhe, como antes.

## Validação e limitações

- `npm run build` ✅ (aviso conhecido de chunk > 500 kB),
  `tools/eixo_validate.py` ✅, `tools/fix_audit.py` ✅ (controles
  seguem 0 px de sobreposição), `tools/refino4_audit.py` ✅.
- Mundo completo **não abre local** (dados base e
  `public/models/*.b64` ausentes): costura, mar, atlas, árvores
  e rótulos só o preview completo + A56 do dono provam.
  FPS/heap não medidos nem inventados.
- Custo declarado: +UV half-float no impostor, +janelas baratas
  só no raio de detalhe, −instâncias duplicadas de árvore,
  0 draw call novo de mar/atlas/árvore.

## Arquivos para o push de 26/12 (além dos das correções)

Alterados nesta rodada: `src/main.ts`, `src/buildings.ts`,
`src/streets.ts`, `src/style.css`. Novos: `tools/refino4_audit.py`,
`docs/REFINO-4.md`. Nenhum dado do eixo alterado, nada apagado.
