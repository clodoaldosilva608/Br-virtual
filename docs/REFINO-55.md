# Refino 55 — corrigir de verdade, com prova

Aprovado por Clodoaldo em 30/12/2026 ("Refino 55: corrigir de
verdade com prova visual"), após a revalidação do preview do
Refino 54 mostrar que a maioria dos defeitos continuava na
tela. Método deste refino: para cada defeito, identificar a
geometria exata (gerador/dado/coordenadas) executando os
geradores reais sobre `public/data`, corrigir na origem e
provar com auditoria geométrica reproduzível
(`tools/refino55_audit.py`, 25/25) e sonda executável
(`tools/refino55_probe.ts`, 15/15). Entregue na `develop`;
produção só com aprovação dele após revalidação no preview.

## Item a item

1. **Spawn Quatro Cantos: telhados/janela em primeiro plano** —
   causa provada: não era telhado duplicado nem janela gigante
   (maior vão de vidro no entorno: 1,08×2,00 m). Era a câmera
   a 1,1–1,3 m da fachada do prédio 1301007544, escolhida por
   busca estreita e com altura crua: 40/64 prédios a 60 m do
   spawn são desenhados com o piso histórico de 7,6 m, mas a
   folga da câmera usava a altura crua (até 3,9 m mais baixa).
   Correção: `drawnBuildingHeight()` como fonte única, usada
   em câmera, folga, interior e oclusão de rótulo; busca do
   enquadramento expandida (folga do vencedor: 1 m → ≥6 m).
   Extra provado: leque de laje/forro e água côncava vazavam
   fora do lote (Igreja do Carmo: ~65 m² de telhado fora da
   planta) — agora triangulados/contidos, Carmo 65 → 0 m².
2. **Alto da Sé: calçadas em cunha + carro inclinado** — a
   saia de 1,9 m do Refino 54 nunca entrava: o clearance é
   medido só até `half+walk+0,4`, logo o avanço era sempre
   ≤0,36 m; na Rua Saldanha Marinho a borda está 2,38 m acima
   do terreno e a saia descia em parede de 82°. Correção:
   avanço dimensionado pelo vão (1,6×vão, teto 3,2 m, talude
   ~35°), veto planta/via em 5 pontos. Saia íngreme (>50°):
   Alto 286 → 132 m², Quatro Cantos 190 → 56 m². Carro: no
   cruzamento Ladeira da Misericórdia × Saldanha a diferença
   entre rodas chega a 0,75 m (roll cru 30°; o clamp do 54 só
   continha em 8°). `carSettle55` ajusta o plano às 4 rodas
   (resíduo ±0,16 m, roll ≤~5,2°; ladeira de 20% mantém pitch
   11,3°) e vaga com roll cru >7° não é pose segura.
3. **Carmo: retalho cinza elevado** — mesma causa do item 2
   (borda 0,7–1,0 m acima do terreno, saia de 0,36 m a 74°).
   Depois: íngreme >50° 171 → 25 m², inclinação máxima da
   saia 74° → 62°.
4. **Praia dos Milagres: manchas brancas na areia** — eram
   três camadas, não uma: (a) 10 discos planos
   `ground-micro-patches` de 3,0–6,1 m a 4,9–23,6 m do pouso,
   flutuando até 0,45 m na borda — a mancha poligonal literal;
   (b) laje/rochas do overlay do Refino 46 nos vértices de
   linha d'água (cota 0,79/0,83 m); (c) espuma do shore com
   centro a 0,83–1,16 m de cota (mar: 0,35 m), ou seja, sobre
   areia seca — por isso o 54 não mudou a tela. Correções:
   mancha não nasce em `beach`; espuma/areia molhada só com
   centro ≤0,65 m (global 82 → 27 faixas; Milagres 8 → 0);
   calçadão/enrocamento só no fundo da praia (cota >1,6 m).
5. **Encruzilhada: árvore gigante** — o teto do Refino 54 era
   só no fator `s`; o multiplicador por eixo (até 1,27/1,30)
   desfazia o teto. Medido: eixo máximo 1,61, copa até 8,7 m,
   topo até 9,47 m; toda árvore de calçada no entorno tinha
   copa de 5,2–7,7 m. Correção: teto absoluto por eixo —
   calçada 0,80 (copa ≤4,8 m), área perto de via 0,92 (copa
   ≤5,6 m), área longe 1,12. Depois: copa máxima 8,7 → 6,05 m,
   topo 9,47 → 7,74 m.
6. **Prefeitura: planta + saída com E** — o 54 encolheu o vaso
   do interior público, mas a Prefeitura usa interior
   genérico: a planta era o vaso+esferas verdes de
   `gameplay.ts` a ~3 m do spawn. Planta de vaso removida de
   vez dos três interiores. Saída: spawn a 8,16 m da porta e
   o prompt longe da porta não citava E; o botão "Sair" não
   saía. Agora `interiorExit55` é a mesma regra no prompt e
   na ação: `E — sair pela porta (faltam 8 m)` e E sai de
   qualquer ponto, exceto junto ao balcão, onde o prompt
   declara falar no balcão + distância da porta. Decisão de
   desenho registrada: se o dono preferir "voltar à porta",
   troca-se a ação no helper — o prompt já sinaliza E.
7. **Mercado da Ribeira: bloco bege + porta na tela** — o POI
   está fora de qualquer planta (prédio associado a 4,0 m,
   27,6 m²); o overlay axis-aligned de 24–26 m em cota única
   projetava ~8 m além da planta e flutuava com vão de 0,68 m
   (o terreno cai 2,08 m; enterrar 1,4 m não bastava e ainda
   virava a viga em bloco de 2,10 m). Correção: overlay
   contido na planta associada, alinhado à aresta longa,
   assentado peça a peça, laje de pátio removida, viga sem
   enterrar (extensão 26 → 8,4 m, vão ≤−0,03 m, viga 0,55 m).
   Porta cortando a tela: não era o marcador; era a câmera —
   spawn a 0,21 m do atendente degenerava o foco, todos os
   candidatos eram vetados e o fallback punha a câmera fora
   da planta, atrás da parede da porta. Correção: spawn nunca
   a <2 m do foco e `interiorCamera55` garante câmera sempre
   dentro da planta (Ribeira: 2,6 m do avatar).

## Validação

Build verde. Auditorias: refino52 8/8, refino53 21/21,
refino54 14/14, refino55 25/25; sonda executável
`tools/refino55_probe.ts` 15/15 sobre o dado. Auditorias
49/50/51/54 tiveram expectativas atualizadas para a nova
fiação, no mesmo padrão do 54 atualizando o 52.

## Restantes honestos

- Sem conferência visual no preview/aparelho (publicação e
  revalidação são do agente principal); prova aqui é
  geométrica/executável, não screenshot.
- Onde fachada/via veta o avanço da saia, ela continua curta
  (não invadir lote/via manda mais que o talude): residual
  íngreme nos itens 2/3. Declive transversal do terreno sob a
  fita plana continua; benching é incremento próprio.
- Busca de câmera expandida é só do enquadramento inicial;
  rua-cânion em gameplay ainda pode encostar em fachada.
- Palmeira segue sem teto (na Praia dos Milagres há uma com
  copa de 11,4×11,9 m e topo a 13,6 m) — próximo teto óbvio.
- Fundo da praia mantém laje/rochas do Refino 46 e o espigão
  de 12 m; a planta real da Ribeira no OSM é um prédio pequeno
  sem nome — a leitura de "mercado" continua tipológica.
- Vista aérea segue sem verificação visual; FPS/sensação no
  aparelho dele não provados.
