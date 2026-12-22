# Auditoria de alinhamento — v16 (2026-12-22)

Análise medida de tudo que pode estar desalinhado (mundo, gameplay,
avatar/carro em movimento), com correção do que foi encontrado.
Método: réplica numérica da lógica de render/colisão sobre os dados
reais (7.222 prédios, 854 vias, 239 POIs, 156 áreas), amostragem
densa das fitas de rua, simulação FK+LBS do rig sobre a malha real
e parsing dos GLB. Capturas: `docs/images/comparativo-v16.jpg`,
`mapa-grade-v16.jpg` (renders offline; prova final no aparelho).

## Corrigido (antes → depois)

| # | Achado | Antes | Depois |
|---|---|---|---|
| 1 | Teto do interior espelhado em Z | mediana 712 m do interior, 0/189 com teto | bbox do teto = bbox da planta |
| 2 | Porta no canto/diagonal | 133/189 a <0,2 m do canto, outward 37° fora da normal | porta por segmentos de rua, normal exata, folga ≥0,85 m dos cantos, 0 violações |
| 3 | Interior expandido vazando | 51 plantas <70 m² virando 13×9,5 m, mediana 34% dentro | planta sempre real, layout compacto; 201/201 interiores com atendente/placa dentro |
| 4 | Pés/rodas afundando | 34 cm sob asfalto, 48 cm sob calçada | `surfaceY` pista/calçada/área/terreno |
| 5 | Colisão do carro (círculo r1,65) | para-choque 0,24 m dentro da parede; parede invisível 0,84 m lateral | 2 círculos r0,85 em z=±0,95 |
| 6 | Pitch/roll do carro (Euler XYZ) | inclina no eixo errado conforme yaw | `rotation.order=YXZ`, contatos das 4 rodas |
| 7 | Áreas sem seguir terreno | 17,7% abaixo, 14,4% >1 m acima | grade 6 m recortada seguindo terreno; água plana |
| 8 | Zebra fim da via fora da rua | 90,3% das amostras fora | sinal corrigido |
| 9 | Pinos abaixo do teto | 115/120 dentro de planta abaixo do teto | pino sobre a porta, ponta acima do teto |
| 10 | Árvores sobre pista | 76/1.289 troncos na pista; 23 áreas sem árvore | rejeita pista/calçada; cap round-robin |
| 11 | Rótulo de rua errado | 25,3% na calçada (vértice) | ponto-segmento, limiar 35 m (~6,5%) |
| 12 | Invasão rua×fachada residual | borda pista 0,81%, calçada 0,82% dentro | piso do fit clear−0,08; fita suprimida com eixo dentro de planta |
| 13 | Postes fora da calçada | 6,0% fora, 15,7% sobre outra pista, fios 100 m cruzando casas | offset pela calçada ajustada, rejeições, fios ≤60 m |
| 14 | Minimapa distorcido | 4,7% em z, mar até 14 m deslocado | escala uniforme letterbox, mar por dx exato |
| 15 | Parede flutuando | 3 prédios, máx. vão 3,49 m | perímetro amostrado ≤2 m, teto base−12 |
| 16 | Torres invadindo calçada | face 1,35 m além da fachada | face rente à fachada |
| 17 | Rig rasgando lateral perna/pé | stretch máx. 74,8×, sola com peso shin 0 | pesos contínuos, stretch máx. 3,6×, sola shin 1,0 |
| 18 | Marcha flutuante | pé de apoio +1,7..+11,9 cm andando | sola plantada −0,8..+0,9 cm, cadência pelo passo |
| 19 | Pinça de freio orbitando | gira com a roda | presa ao pivot |
| 20 | Mãos fora do volante ao virar | fixas às 9h/3h com volante a 76° | mãos filhas do volante |
| 21 | Direção | sem Ackermann, entre-eixos 2,75 vs 2,45 real | Ackermann, 2,45, R0,333, esterço ≤0,42 |
| 22 | Associação POI→prédio | limiar 42 m, 1 POI/prédio, landmarks descartados | ≤15 m ou contenção, múltiplos/prédio, landmark prioritário, 201 enterables |
| 23 | Paredes internas tortas | >20° em 294/1.018 arestas | paralelas à fachada |
| 24 | Sem colisão móveis/carro | atravessava balcão/atendente/carro | OBB de móveis, colisor do carro andando, linha de vista |
| 25 | Câmera interior acima do teto | 3,06 m em teto de 3,0 m, near 0,5 | clamp wallH−0,3, near 0,08 |
| 26 | Spawn carro atravessado | perpendicular à rua | yaw da rua, faixa da direita |
| 27 | Barba escorregando | ~10 mm no idle | queixo 99,4% head |
| 28 | Sombra blob subindo no pulo | filha do grupo | compensada, fica no solo |
| 29 | Fallback procedural desalinhado | avatar 1,81 m, sola −7 cm; carro rodas ±1,23 | 1,75 m, sola 0, rodas 1,10/−1,35 |
| 30 | Labels landmark | âncora fixa abaixo de teto, sem fade | teto+2,5 m, fade 260–950 m |

## Verificado correto (não mexido)

Orientação do mundo (terreno × heightAt erro 0,0000 m nos 25.921
vértices), lat/lon↔x/z ≤0,05 m, fit rua×fachada (invasão nominal
7,16%→0,82%), postes 0 dentro de planta, minimapa norte/leste e
clique inverso exato, grid de colisão, escala avatar 1,75 m, pneu
com fundo em 0,000 e arco concêntrico, acessórios presos aos ossos,
lado do motorista/pedais/alavancas.

## Restante (honesto)

- Rosto continua o do modelo livre CC0 (outra pessoa), traços
  alinhados mas não é a foto; carroceria é hatch genérico, não a
  estamparia exata da referência.
- `surfaceY` usa larguras nominais: em rua muito estreita com fita
  encolhida pode flutuar alguns cm perto da fachada.
- Braço superior do cockpit continua visível de fora (mãos ocultas);
  fios dos postes agora cruzam a rua em zigue-zague entre
  consecutivos (alternância de lado a cada 50 m).
- Vias fora do retângulo do terreno (12% do comprimento) seguem com
  altura clampada na borda; recorte/expansão da grade fica para a
  expansão do mapa.
- Capturas são render offline/diagrama; FPS, interior e marcha se
  provam no aparelho.
