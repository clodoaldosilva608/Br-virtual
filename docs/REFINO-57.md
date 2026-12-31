# Refino 57 — a geometria exata dos 3 restantes

Aprovado por Clodoaldo em 30/12/2026 ("Refino 57: identificar
a geometria exata dos 3"), após a revalidação do preview do
Refino 56 manter Alto da Sé, Carmo e Encruzilhada na tela
apesar da prova geométrica. Método: reproduzir o pouso exato
de cada parada, enumerar a geometria visível com origem,
identificar a peça do screenshot e corrigir essa peça.
Sondas `tools/refino57_probe_a/b/c.ts`, auditoria
`tools/refino57_audit.py`. Entregue na `develop`; produção só
com aprovação dele após revalidação no preview.

## Item a item

1. **Alto da Sé: plataforma flutuando com bancos** — a peça
   não era a fita de rua do 55/56 (borda exposta das ruas já
   era 0). É a praça/caminhos do adro de
   `landmarks.ts/buildPark` (camada `landmarks-mid`) + bancos
   `landmarks-detail`: disco centro (80,8/−112,7) com anel
   y52,4–55,9 sobre encosta, leque sem subdivisão assentado
   em `heightAt+0,34` onde a malha do gramado fica até
   ~0,5 m abaixo — topo até 0,86 m acima do gramado visual,
   26 m² com vão >0,5 m, borda sul sem saia (o vão escuro),
   pé de banco até 0,35 m no ar. Correção: praça com
   desnível >0,8 m ganha anéis concêntricos assentados
   (passo ≤2,6 m), saia de arrimo no perímetro e nas
   laterais dos caminhos até `heightAt−0,28`, pé de banco
   até o terreno do próprio pé. Prova (sonda a, 5/5, contra
   malha triangular do terreno/áreas): borda exposta
   vão >0,5 m 2 arestas → **0**; pé de banco 0,35 → **0,00
   m**; parques 170 → 170, tris landmarks 89,1k → 101,5k,
   draws iguais.
2. **Carmo: placa triangular sobre o gramado** — é a fita
   cobble da via de acesso OSM 315268831 "Acesso Igreja
   Santo Antônio do Carmo" (trecho baixo x[376,403]
   z[445,478]) sobre o parque Praça da Abolição, vista no
   quadro pós-giro de câmera do teleporte (camYaw −120,8°).
   Causa: `roadGradePoints` permitia desvio de greide de
   ±1,2 m do terreno — eixo +0,53 m, borda com vão até
   0,94 m (a saia do 55/56 fechava a borda, mas o topo lia
   como placa solta com parede marrom). Correção: teto de
   desvio assimétrico [−0,30, +0,05] m reaplicado após o
   teto de greide (vale p/ fita e `surfaceY`) e avanço do
   talude 1,6× → 3,2×vão. Prova (sonda b): área suspensa
   sobre verde 85,5 → **0,0 m²**; vão máx. centroide
   0,89 → 0,48 m; sonda 56a segue com borda exposta **0**
   em Alto/Carmo/Quatro Cantos; tris de rua 372,5k →
   369,8k.
3. **Encruzilhada: árvore da altura dos prédios** — é árvore
   de calçada da Av. Beberibe em (−4275,9, 2456,6), copa
   3,63×3,24 m e topo 5,52 m, **dentro** do teto do 56. O
   defeito era pouso+câmera: com derivados carregados o
   pouso provado cai a 76 m do marco, tronco a 3,4 m do
   avatar, câmera encurtada a 9,85 m, copa a 8,9 m da
   câmera = 14,7% da tela em retrato (~50% da altura) e
   22,2% em paisagem; yaw era o da porta descartada.
   Correção: plantio extraído p/ `collectStreetTreeSpots` +
   `streetTreeSpotsNear` (spots determinísticos), plantio
   rejeitando pela grade de vias do contexto completo,
   penalidade de pouso p/ copa a <9 m do candidato e <10 m
   da câmera, `camYaw` do pouso real e giro também quando
   o enterable não pousou na porta. Prova (sonda c, 15/15):
   mesma copa **0,0%** nos dois formatos, maior copa no
   quadro 0,2%/1,5%, tronco mais perto 20,7 m do avatar;
   pousos de Quatro Cantos, Alto da Sé, Campo Grande,
   Aflitos, Arruda, Mercado da Encruzilhada e Praia dos
   Milagres com deslocamento **0,0 m**.

## Validação

Build verde. Auditorias: refino52 8/8, refino53 21/21,
refino54 14/14, refino55 26/26, refino56 10/10, refino57
(este) verdes; sondas 57a 5/5, 57b e 57c 15/15. Literais de
saia das auditorias 54/55 atualizados (1,6→3,2).

## Restantes honestos

- Sem conferência visual no preview/aparelho (publicação e
  revalidação são do agente principal); prova geométrica/
  projeção, não screenshot.
- Alto da Sé: topo do caminho leste segue até 0,87 m acima
  da malha do gramado, agora contido pela saia — terraço do
  adro intencional; se a parede ler alta no screenshot, o
  passo seguinte é rebaixar o caminho à malha do gramado.
- Carmo: vão de vértice de borda de 0,71 m persiste por
  caimento lateral, fechado pela saia; teto de greide é
  global, vale conferir outros pousos na revalidação.
- Encruzilhada: pouso continua a 77 m do marco (agora Rua
  Castro Alves) — não redesenhado, só sem copa no quadro.
  Grade de vias completa remove árvores de esquina em
  violação: pits globais 9.466 → 8.296 (−12%), Encruzilhada
  ≤120 m 29 → 26; conferir se alguma rua desarborizou.
  Penalidade cobre só copa de calçada/canteiro.
- Vista aérea e FPS no aparelho seguem não provados.
