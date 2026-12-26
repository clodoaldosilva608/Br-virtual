# Refino 7 — ciclo de luz, vegetação/orla e desempenho (local)

Continuação da ordem do dono de refinamento até nível extremamente
realista em todos os aspectos. Sem push/deploy/merge; entra no
push+deploy único de 26/12/2026 ~12:40 BRT porque validou local.
Auditoria medida: `tools/refino7_audit.py`. Contratos visuais do
dono (carro/avatar) seguem referência local fora do repo, sem
logotipo.

## 1. Ciclo de luz de Recife (`src/daylight.ts`, novo)

Antes: sol fixo alto, céu/mar/névoa sempre de dia, luminária com
brilho fraco permanente e nenhuma janela acesa.

Agora:

- nasce **automático pelo relógio real do aparelho**, declarado no
  painel; o dono pode fixar 05:30, 07:00, 10:00, 13:00, 16:00,
  17:30, 19:00, 21:00 ou 00:00 (hora local de Recife) sem
  recarregar, dentro do painel existente — sem cobrir joystick,
  pedais ou chips;
- direção do sol por data/hora/latitude de Recife; céu, sol/lua,
  névoa, mar, disco distante, exposição e ambiente seguem a mesma
  direção dominante. Lua simplificada oposta ao sol, estrelas e
  faixa de crepúsculo no mesmo domo, 0 draw call novo;
- medido em 26/12: 05:30 elevação 5,6°, 13:00 61,5°, 17:30 0,8°,
  21:00 −43,6°; luz artificial 0,07 às 05:30, 0,77 às 17:30 e
  1,00 à noite;
- janelas acesas por hash de célula: ~38% no build completo e
  ~36% no atlas do impostor, via uniform `uNight`, 0 geometria e
  0 draw call novos;
- iluminação pública instanciada: luminária emissiva + halo +
  poço de luz no chão por poste, sem PointLight por poste;
- faróis NPC com cone instanciado (1 draw) e lanternas mais
  fortes à noite; carro do jogador com 1 SpotLight sem sombra +
  cone contido, aceso só no modo carro conforme o crepúsculo;
- tráfego/pedestres e som usam a mesma hora do ciclo, não um
  relógio paralelo.

Limite: posição solar é aproximação para direção/cor de luz, não
efeméride astronômica; lua é simplificada, sem fase real. Janela
acesa é ritmo típico por hash, não inventário de quem está em casa.

## 2. Vegetação e orla (`src/streets.ts`)

Antes: coqueiro era cilindro reto com cones, mangue não existia
como tipo, grama/areia eram só textura e a árvore dependia só da
sombra dinâmica para ancorar.

Agora, tudo instanciado e no LOD detail:

- **coqueiro**: tronco curvo em 5 segmentos, 13 folhas em fita
  caída com nervura, 4 folhas secas, copa e 5 cocos — 648
  triângulos/instância medidos na auditoria;
- **mangue**: raízes-escora sobre lama/água + copa baixa e larga,
  232 triângulos/instância, onde a área OSM declara
  wetland/mangrove ou o terreno baixo de estuário encontra a água;
- copa larga ganhou galhos primários no tronco instanciado;
- densidade por tipo real da área: mata/mangue 1/420 m², praia
  1/650 m², grama 1/1.500 m²; tipos wetland/mangrove/scrub/heath/
  cemetery/orchard/meadow entraram no plantio;
- tufos de grama/mato e grama seca de praia: cruz de lâminas,
  24 triângulos, teto de 1.500 por lote de áreas (36 mil
  triângulos no teto do lote), só em área verde/praia OSM e fora
  de pista/planta;
- sombra de contato instanciada sob copa/coqueiro/mangue
  (18 triângulos/árvore, 1 draw por lote), que continua ancorando
  a árvore quando a qualidade econômica desliga a sombra dinâmica.

No eixo local há 172 áreas verdes/orla reais de 370 áreas
(112 park, 34 grass, 19 wood, 4 forest, 1 garden, 1 tree_row,
1 cemetery); wetland/mangrove/beach do eixo local: 0 — mangue e
coqueiro dependem das camadas base/orla no preview completo.

## 3. Desempenho e carregamento

Antes: chunk único de ~852 kB, qualidade só descia pixelRatio e
desligava sombra no último degrau, progresso de download era fase
fixa e camada/derivado que faltava sumia em silêncio.

Agora:

- code-splitting: `three` vendor separado/cacheável, `world`,
  `gameplay` e `index` separados; sinalização, vida, som e modelos
  por import dinâmico. Medido no build: maior chunk do app
  77,5 kB (gzip 28,7 kB); Three segue 627,1 kB bruto / 160,4 kB
  gzip por ser biblioteca única — o aviso do Vite continua só para
  ele, declarado, sem esconder com limite artificial;
- qualidade automática para A56/toque nasce **equilibrada**
  (pixelRatio 1,1, detail 300 m, build completo 300 m), desce com
  FPS medido em runtime abaixo de 27 sustentado e só sobe após
  12 s acima de 52, sem oscilar; controle manual
  alta/equilibrada/economia/mínima no painel não é sobrescrito;
  LOD de tiles e raio completo do streaming acompanham o degrau;
- carregamento com progresso real de bytes por camada
  (mapa, orla, eixo, relevo e derivados PE3D), sem inventar
  porcentagem quando o servidor não manda Content-Length;
- erro honesto: camada, relevo, derivado ou modelo que falta vira
  aviso visível + `bootWarnings` em `__olindaStats`; falha do mapa
  base mostra detalhe e botão **Tentar de novo**, sem tela morta.

FPS/heap reais continuam **não medidos** neste ambiente: só o
preview completo + A56 do dono provam.

## Validação e limitações

- `npm run build` ✅ (aviso só do chunk vendor Three),
  `tools/eixo_validate.py` ✅, `tools/fix_audit.py` ✅ (controles
  0 px), `tools/refino4_audit.py` ✅, `tools/refino5_audit.py` ✅,
  `tools/refino6_audit.py` ✅ e `tools/refino7_audit.py` ✅.
- Mundo completo **não abre local** (dados base e
  `public/models/*.b64` ausentes): ciclo de luz no aparelho,
  legibilidade noturna, coqueiro/mangue na orla real, tufos,
  sobreposições, fora da margem, botões, carregamento e FPS/heap
  só o preview completo de 26/12 + A56 provam.
- Auditoria de HUD medida: selects de horário/qualidade dentro do
  painel recolhível, 316/346/496 px úteis em 360/390/540 px, sem
  sobreposição com joystick/pedais/chips por construção.

## Arquivos para o push de 26/12 (além de correções + Refs. 4–6)

Novos: `src/daylight.ts`, `tools/refino7_audit.py`,
`docs/REFINO-7.md`.
Alterados: `src/main.ts`, `src/streets.ts`, `src/buildings.ts`,
`src/life.ts`, `src/tiles.ts`, `src/building-stream.ts`,
`index.html`, `src/style.css`, `vite.config.ts`,
`docs/REALISMO-ROADMAP.md`.
Nenhum dado do eixo alterado, nada apagado, conceitos do dono
fora do repo.
