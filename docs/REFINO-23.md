# Refino 23 — bairros e acessibilidade (módulo isolado)

Local, sem push/deploy/merge. Módulo **isolado**: nenhum arquivo
compartilhado existente foi editado (`main.ts`, `index.html`,
`style.css` intactos). É núcleo puro + auditoria + esta doc; ligar
na tela/mundo é passo separado, com aprovação.

## Bairros (`src/refino23.ts`, núcleo puro)

Alvos fixos em `NEIGHBORHOODS23` (11): Olinda — Varadouro, Bairro
Novo, Casa Caiada, Rio Doce, Jardim Atlântico, Fragoso, Peixinhos;
eixo Recife — Encruzilhada, Campo Grande, Arruda, Aflitos.

Regras duras:

- **Matching estrito**: presença só por nome normalizado idêntico
  (`normalizeName23`: sem acento, caixa baixa, espaços colapsados)
  contra itens **fornecidos** de `landmarks`/`pois`/`roads`.
  Substring não conta ("Mercado Rio Doce", "Estrada do Fragoso"),
  nome parecido não conta ("Rio Doce II"), e não há stemming nem
  remoção de palavras.
- **Sem correspondência exata, sem spawn** — nada é inventado. O
  rótulo honesto diz "sem correspondência exata nos dados
  fornecidos", o que **não afirma ausência no mundo real**.
- **Spawn só copia coordenada fornecida** do item correspondente
  (prioridade landmark > POI > via; via usa o 1º ponto fornecido),
  sem deslocamento. Presente sem coordenada fornecida:
  `spawn: null`, motivo `correspondencia-sem-coordenada-fornecida`.
- **Sinalização/travessia/rampa** (`signage`/`crossing`/`ramp`) só
  são `elegivel-com-evidencia` com flag explicitamente `true` no
  item que casou — forma canônica `evidence: { signage, crossing,
  ramp }`, aliases planos `signage`/`hasSignage` etc. também
  aceitos. Flag ausente, `false` ou de outro tipo (ex.: string
  `"true"`) é `sem-evidencia-fornecida` (sem evidência fornecida):
  o módulo nunca afirma que a estrutura existe ou não existe no
  lugar.

## Acessibilidade

`AccessibilitySettings23`: `contrast` (`padrao`|`alto`), `captions`,
`reducedMotion`, `largeTargets`, `keyboardAlternatives`.

- `defaultAccessibility23(system)`: movimento reduzido e contraste
  reforçado do sistema já nascem ligados; alternativas de teclado
  nascem disponíveis; legendas/alvos grandes são escolha explícita.
- `normalizeAccessibility23(input, system)`: entrada parcial/suja
  normalizada campo a campo (só boolean de verdade e o enum).
- `deriveAccessibility23`: alvo de toque 48 px (64 px com alvos
  grandes), fonte de legenda 16/18 px, `animationMs` 0 com
  movimento reduzido, anel de foco 2/3 px conforme contraste.
- `KEYBOARD_ALTERNATIVES23` / `keyboardAlternative23`: mapa
  proposto de 5 ações (mover WASD/setas, interagir E/Enter, fechar
  Esc, legendas C, focar HUD Tab); desligado retorna `null`. É
  declaração do mapa — a fiação das teclas é da integração.
- **Contraste WCAG**: `parseHexColor23` (#RGB/#RRGGBB),
  `relativeLuminance23`, `contrastRatio23` (1..21, `null` se cor
  inválida) e `assessContrast23` (AA normal ≥ 4.5, AA grande ≥ 3,
  AAA normal ≥ 7, AAA grande ≥ 4.5, nível e `passesAA` conforme
  texto grande ou não). `ACCESSIBILITY_PALETTE23` sugere pares
  texto/fundo do HUD (padrão branco/#1A1A1A, alto
  amarelo/preto), ambos AAA na auditoria — sugestão, ainda não
  aplicada na tela.

## Layout de HUD sem corte

`hudLayout23(vw, vh, { safe*, settings })` deriva modo
(mobile/desktop/paisagem-compacta), margens, barras, largura e
altura máxima do painel (conteúdo rola dentro: `panelScrollable`),
faixa de legenda (altura 0 e sem reserva quando desligada) e alvo
de toque, tudo da viewport + safe-areas + ajustes. Em paisagem
compacta o painel vira coluna lateral de altura cheia e a legenda
ocupa a largura ao lado dele (empilhar cortaria o painel com alvos
grandes). `fits: false`
honesto em viewport degenerada/NaN, sem NaN no resultado. Custo
declarado em `REFINO23_CAPS`: **0 draw, 0 rede, 0 registro**.

## Medições (sintético + eixo real)

`tools/refino23_audit.py` (52 checagens, OK): sintético com o código embarcado
(esbuild+Node) + eixo real
`public/data/recife-eixo-encruzilhada-arruda.json` (chaves/contagens
inspecionadas com segurança; recontagem independente em Python
confere o módulo bairro a bairro, fonte a fonte):

- Eixo real: **21 landmarks, 524 POIs, 3.045 vias**.
- Presentes por correspondência exata: **Encruzilhada, Campo
  Grande, Arruda e Aflitos — 1 match cada, todos em landmarks**
  (POIs e vias: 0 exatos); 4 spawns copiando x/y/z do landmark.
- Os **7 bairros de Olinda estão ausentes nesse JSON** (é o eixo de
  Recife): 0 match, 0 spawn — nenhuma presença inventada.
- O eixo não traz flags de evidência: sinalização/travessia/rampa
  de todos os 11 ficam `sem-evidencia-fornecida`.
- Sintético prova: exato casa e substring/parecido não; flag
  string não é evidência e flag de item que não casou não vaza;
  presente sem coordenada não ganha spawn; contraste contra
  valores conhecidos (preto/branco = 21, #767676/branco ≈ 4.54 AA,
  #777777/branco só AA grande); HUD cabe em 320×640, 360×740,
  390×844, 540×960, 760×1024, 844×390, 1024×768, 1280×800 e
  1920×959, com/sem safe-area de 24 px e com legendas + alvos
  grandes (matemática de layout, não screenshot de aparelho).

## API exportada

`NEIGHBORHOODS23`, `REFINO23_CAPS`, `normalizeName23`,
`matchNeighborhoods23`, `neighborhoodResult23`,
`defaultAccessibility23`, `normalizeAccessibility23`,
`deriveAccessibility23`, `KEYBOARD_ALTERNATIVES23`,
`keyboardAlternative23`, `parseHexColor23`,
`relativeLuminance23`, `contrastRatio23`, `assessContrast23`,
`ACCESSIBILITY_PALETTE23`, `hudLayout23` (+ tipos `*23`).

## Pacote (3 arquivos novos, nada compartilhado editado)

`src/refino23.ts`, `tools/refino23_audit.py`, `docs/REFINO-23.md`.

## Limitações e o que falta

- **Não integrado**: nada disto está ligado em `main.ts`/HUD/mundo;
  ajustes não têm UI nem persistência, o mapa de teclado não está
  fiado, a paleta não foi aplicada e nenhum spawn é criado no jogo.
- **Sem fonte de dados de Olinda neste ambiente** (como nos refinos
  anteriores): os 7 bairros de Olinda só aparecerão quando uma base
  com landmarks/POIs/vias deles for fornecida ao módulo.
- Matching estrito é propositalmente conservador: variantes reais
  ("Bairro do Varadouro", apelidos) ficam de fora até existir uma
  lista de aliases conferida e aprovada — alias não se inventa.
- Sinalização/travessia/rampa dependem de flags de evidência que
  hoje nenhuma fonte local fornece; popular isso exige dado
  conferido (OSM `crossing`/`ramp`/sinalização ou levantamento),
  não inferência.
- Spawn de via usa o 1º ponto fornecido (ponta da via); ponto de
  entrada seguro por bairro é decisão de integração/dado.
- Layout é matemática conferida, não prova visual: falta screenshot/
  teste no A56 e desktop após integrar. FPS/heap não medidos aqui
  (módulo puro, custo declarado 0 draw/rede/registro).

## Integração local (pai)
Painel ganhou contraste alto, legendas, movimento reduzido e alvos grandes; tecla **L** alterna legendas (C já troca câmera). Bairros comprovados são calculados do dado carregado e exibidos sem spawn inventado. Sem persistência. Prova visual segue preview/A56/desktop.
