# Refino 58 — Alto da Sé e Carmo: a borda que lia suspensa

Aprovado por Clodoaldo em 31/12/2026 ("Refino 58: Alto da Sé
e Carmo"), após a revalidação do preview do Refino 57 fechar
a Encruzilhada e manter os dois. Método: reproduzir
pouso/câmera exatos, identificar a peça visível por
posição/material e corrigir a leitura na origem. Sondas
`tools/refino58_probe_a/b.ts`, auditoria
`tools/refino58_audit.py`. Entregue na `develop`; produção só
com aprovação dele após revalidação no preview.

## Item a item

1. **Alto da Sé: borda escura suspensa do adro** — a peça
   era a própria saia vertical do Refino 57 (`wallLow`,
   0,61 m), em sombra própria com sol alto das 10h
   (`sunDot` médio 0,04): no raycast do pouso ocupava
   0,276% dos pixels, 5,9× o topo visível da praça — banda
   escura lendo como vão, sem vão real (borda exposta já
   era 0, gramado em sombra 0,000%). A "ponta em cunha" era
   a ponta do caminho leste sem fechamento, vão 0,43 m.
   Correção (`buildPark`): fechamento vira talude gramado
   inclinado para fora (`bankEdge`, cor do gramado de
   parque, pé enterrado; sem espaço, arrimo caiado),
   aplicado no perímetro, nas laterais de todos os trechos
   e na ponta; pé da mureta do gradil enterrado. Prova
   (sonda a, 9/9): pixel de saia vertical 0,276% →
   **0,000%**, vertical escuro 0,276% → 0,024% (arrimo
   caiado junto à footway), vão de fronteira máx. 0,43 →
   0,35 m, fundo da mureta +0,24 → −0,09 m, parques
   170 → 170, tris landmarks 101,5k → 108,1k.
2. **Carmo: canto triangular sobre o gramado** — é o talude
   oeste da via de acesso OSM 315268831 sobre a Praça da
   Abolição. Causa: avanço `3,2×vão` ignorava o enterro de
   0,25 m do pé, deixando inclinação de 26–38° (parede) e
   cor marrom/oliva na sombra da manhã. Correção
   (`apronSide`): avanço `3,2×(vão+0,25)` e tom gramado no
   talude (arrimo segue terra escura, como muro). Prova
   (sonda b): tela com inclinação >35° 0,42% → **0,00%**,
   inclinação máx. 44° → 31°, cor estimada passa a verde
   dominante; área suspensa segue 0,0 m² e borda exposta
   0 em Alto/Carmo/Quatro Cantos; tris de rua +2,1k,
   draws iguais.

## Validação

Build verde. Auditorias refino52–58 verdes; sondas 58a 9/9
e 58b, sondas 57a/57b seguem verdes.

## Restantes honestos

- Sem conferência visual no preview/aparelho (publicação e
  revalidação são do agente principal); prova é
  raycast/projeção, não screenshot. Quadro paisagem
  assumido no Alto da Sé.
- Alto da Sé: topo do caminho leste segue até 0,87 m acima
  da malha do gramado, agora contido por talude gramado;
  se o barranco ainda ler alto no screenshot, rebaixar o
  caminho à malha. Talude pode sobrepor
  mobiliário/gradil/outro caminho do mesmo parque.
- Carmo: talude mais largo e verde na cidade inteira
  (+46% de área de apron) — conferir no preview se em rua
  estreita não virou faixa verde larga demais. Inclinação
  residual até 31° e vão de vértice 0,71 m contidos pelo
  talude, não eliminados.
- Vista aérea e FPS no aparelho seguem não provados.
