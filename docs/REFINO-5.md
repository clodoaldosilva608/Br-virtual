# Refino 5 — materiais, luz, rua viva, avatar/carro (local)

Ordem do dono em 25/12/2026 23:24 BRT: refinamento até o nível
extremamente realista em todos os aspectos. Conceitos visuais
dele recebidos 23:25 BRT (carro e avatar, referência local fora
do repo) tratados como contrato visual. Sem push/deploy/merge;
entra no push+deploy único de 26/12/2026 ~12:40 BRT se validado.
Roadmap completo: `docs/REALISMO-ROADMAP.md`. Auditoria medida:
`tools/refino5_audit.py`.

## 1. Materiais PBR baratos (`src/materials.ts`, novo)

Antes: o desenho colorido servia de bump **e** de roughnessMap —
junta escura virava lisa, pedra clara virava áspera, e o sol lia
como plástico. Agora roughness e normal nascem da luminância em
**meia resolução** (Sobel com wrap, sem costura), compartilhados:

- Paralelepípedo, asfalto, calçada (canvas 1024): rough+normal
  512 = 2,67 MiB cada. Telha, reboco, esquadria, grão do
  terreno/áreas (512): 0,67 MiB cada. Meio-fio, terra, folhagem:
  só roughness. **Total novo: 11,42 MiB GPU com mipmaps, 0 draw
  call novo** (auditoria).
- Faixas físicas por material: junta/umidade mais lisa (segura
  água), topo gasto/poeira mais áspero; bump reduzido onde o
  normal assume o relevo. Vidro de janela com reflexo contido
  (env 1,7 → 1,35).

## 2. Luz de Recife

Sol mais alto (elevação ~56°, sombra curta e legível), exposição
1,12 → 1,04, hemisfério 0,50 → 0,42, ambiente PMREM 0,42 → 0,36:
branco de fachada/areia não estoura e a sombra mantém contraste.
Direção do sol casada entre céu, PMREM e shader do mar.

## 3. Rua viva instanciada (`buildStreetFurniture`)

Placas genéricas sem texto/marca, lixeiras, balizadores, tampas
de bueiro na pista, bocas de lobo junto ao meio-fio e entulho
discreto — ao longo do traçado OSM real, rejeitados dentro de
planta e sobre outra via, sem inventar comércio. Medido no eixo:
287,7 km de via não-pedestre, ~6.520 pontos candidatos a cada
38 m antes das rejeições. Tetos por lote de 600 vias (placas 220,
lixeiras 160, balizadores 260, tampas 300, bocas 220, entulho
90), **teto de 32.480 triângulos e 7 draw calls por lote**, LOD
detail (some além de 340 m no celular).

## 4. Avatar e carro no contrato visual

- **Avatar**: pele/cabelo com roughness físico (0,58/0,62), sheen
  contido, faixa lateral do tênis virou costura neutra (sem
  logotipo). Cabelo cacheado com degradê, barba, relógio, cordão
  com cruz, pulseira e tatuagem já existiam no modelo/acessórios
  e foram preservados. Marcha amarrada ao passo (2,2 m/s: passo
  0,91 m; 5,5 m/s: 1,60 m) com sola plantada — sem deslizar por
  construção; NPCs do piloto ganharam a mesma cadência, giro de
  quadril e balanço contidos.
- **Carro**: pintura vermelha com clearcoat 0,85–0,9 e reflexo
  contido (env 2,1–2,2 → 1,30), vidros levemente escuros
  (opacidade 0,38, env 1,40), rodas de liga multirraios girando
  por velocidade/raio 0,333 m com Ackermann, placa branca sem
  texto, sem logotipo. Faróis com projetor, grade preta,
  neblina, lanternas e aerofólio discreto já existiam nos
  detalhes procedurais e foram preservados.
- **Limite do modelo atual** (honesto): avatar e carro são GLB de
  malha única (CC0 customizado) — sem morph facial, mão
  articulada, simulação de roupa, portas que abrem ou interior
  modelado por partes. O próximo salto é modelo próprio/livre
  por partes, registrado no roadmap; conceitos do dono não foram
  copiados para o repo.

## Validação e limitações

- `npm run build` ✅ (aviso conhecido de chunk >500 kB),
  `tools/eixo_validate.py` ✅, `tools/fix_audit.py` ✅ (controles
  0 px), `tools/refino4_audit.py` ✅, `tools/refino5_audit.py` ✅.
- Mundo completo **não abre local** (dados base e
  `public/models/*.b64` ausentes): antes/depois visual de
  materiais, luz, mobiliário e avatar/carro só o preview completo
  de 26/12 + A56 do dono provam. FPS/heap não medidos nem
  inventados. Erros/sobreposições/fora da margem/botões/
  carregamento entram na prova visual do deploy agendado.

## Arquivos para o push de 26/12 (além de correções + Refino 4)

Novos: `src/materials.ts`, `tools/refino5_audit.py`,
`docs/REFINO-5.md`, `docs/REALISMO-ROADMAP.md`.
Alterados: `src/main.ts`, `src/streets.ts`, `src/buildings.ts`,
`src/models.ts`, `src/gameplay.ts`, `src/life.ts`.
Nenhum dado do eixo alterado, nada apagado, conceitos do dono
fora do repo.
