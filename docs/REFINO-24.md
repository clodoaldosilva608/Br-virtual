# Refino 24 — regressão visual sintética + orçamento por cena

Módulo **isolado**, local, sem push/deploy/merge e **sem editar
nenhum arquivo existente compartilhado**: nada foi ligado no
`main.ts`, no HUD real ou no renderer. É a régua determinística
para, quando integrado, comparar a cena de hoje com um baseline
aprovado e conferir se ela continua dentro do orçamento declarado
da cena — sem inventar desempenho de aparelho.

## O que é (e o que não é)

- **É** regressão *sintética/estrutural*: contagens por categoria,
  draws, triângulos, rótulos (id/texto/retângulo) e retângulos do
  HUD viram um snapshot normalizado com assinatura determinística;
  baseline × atual é comparado com tolerâncias explícitas.
- **Não é** regressão de pixel: não captura screenshot, não lê o
  renderer, não enxerga cor/textura/sombra erradas se contagens e
  retângulos estiverem iguais. Prova visual continua exigindo
  preview/aparelho.
- **Nenhum número de quadros por segundo** é calculado, estimado
  ou derivado. Os únicos tempos são ms **declarados** de projeto
  (alvo de quadro, fatias de streaming/background) e as únicas
  medições são **contagens de operações sintéticas** efetivamente
  executadas por quem chama. Desempenho real segue sendo assunto
  do medidor em runtime no preview/A56/desktop.

## Modelo (`src/refino24.ts`, núcleo puro e autônomo)

Sem imports de nenhum tipo (nem do próprio projeto): os conceitos
do orçamento por cena (cena × degrau × aparelho, pressão ponderada
draws/triângulos, fatias de ms) foram reimplementados de forma
autônoma para o módulo poder ser auditado e integrado sozinho.

### Snapshot e assinatura

`createSnapshot24(input)` normaliza a entrada — chaves e ids
ordenados, coordenadas arredondadas a 2 casas, negativos cortados,
degrau limitado a 0–3 — e assina cada componente separadamente
(`counts`, `geometry`, `labels`, `hud`) mais a assinatura total
(FNV-1a 64 bits sobre serialização canônica, hex de 16 dígitos).
Entradas logicamente iguais em ordens diferentes produzem a mesma
assinatura; mudar o texto de um rótulo mexe só nas assinaturas de
rótulos/total, mudar draws só em geometria/total — dá para saber
*qual* componente regrediu antes de abrir o diff.
`validateSnapshotInput24` aponta problema estrutural (id
duplicado/sem id, contagem negativa, viewport sem área) separado
de estouro de orçamento.

### Comparação com tolerâncias

`compareSnapshots24(baseline, atual, tolerâncias?)` devolve
`pass/warn/fail` por campo e no total: dentro da tolerância
(maior entre absoluto e percentual) é `pass`, até 2× é `warn`,
além é `fail`. Defaults em `DEFAULT_TOLERANCES24` (draws ±8/2%,
triângulos ±20 mil/2%, contagens ±2/5%, HUD ±2 px, ops ±10%).
Conjunto de rótulos/HUD que muda (novo, removido, texto alterado)
reprova por padrão e pode ser rebaixado p/ `warn`/`ignore`;
cena/degrau/aparelho/viewport diferentes do baseline reprovam
(comparar contextos diferentes não é regressão, é outro baseline).
`runRegression24(casos)` roda a suíte e resume pass/warn/fail.

### Orçamento por cena

`budgetForScene24(cena, degrau, aparelho)` declara tetos de
draws, triângulos, rótulos, agentes de rua (`lifeCars`/`lifePeds`
quando contados) e operações sintéticas, mais os ms declarados.
Tabela monótona: degrau maior nunca aumenta teto; interior/aérea
pedem menos que a pé/carro; toque nasce com fatias menores.
`evaluateBudget24(snapshot)` avalia item a item (`warn` acima de
85% do teto, `fail` acima do teto), a pressão ponderada
(draws 65% + triângulos 35%, guia — não tempo) e as fatias
declaradas somadas contra o alvo de quadro declarado (limite é o
alvo cheio, pois fatia é teto, não consumo simultâneo garantido;
o `warn` sinaliza aperto, ex.: desktop degrau 0 declara
8+5=13 ms de um alvo de 16,7 ms).
`SyntheticOpCounter24` conta operações executadas por categoria
para alimentar `syntheticOps` do snapshot — contagem medida,
nunca convertida em tempo.

### Viewports, overflow, sobreposição e contraste

`VIEWPORT_MATRIX24` cobre 10 viewports (320×640 até 1920×959,
incluindo paisagem 844×390). `layoutHud24(viewport, aparelho)`
deriva deterministicamente os retângulos do HUD (painel, pill de
desempenho, atalhos, prompt, barra inferior, controle de toque
56 px) a partir da viewport + safe-areas;
`evaluateViewportMatrix24(safeAreaPx)` roda a matriz inteira
conferindo overflow, sobreposição entre peças e alvo de toque
≥48 px. `checkOverflow24` mede px fora da área útil (safe-area
incluída) e `findOverlaps24` lista pares sobrepostos com área
(encostar não conta). Contraste é matemática WCAG 2.x pura:
`parseHexColor24`, `relativeLuminance24`, `contrastRatio24`
(cor inválida lança `RangeError`, nunca inventa razão) e
`checkContrast24` com piso 4,5:1 (3:1 p/ texto grande);
`DEFAULT_HUD_COLOR_PAIRS24` traz os pares declarados do HUD
escuro — conferir contra o CSS real na integração.
`evaluateScene24` junta tudo (estrutura + orçamento + overflow/
sobreposição de HUD e rótulos + contraste) e
`formatEvaluation24` resume em linhas PT-BR rotulando os ms como
declarados, não medição.

## Medições sintéticas (auditoria)

`tools/refino24_audit.py` — **265 checagens, 0 falhas**, código
embarcado via esbuild+Node, tudo sintético/determinístico:

- 32 orçamentos (4 cenas × 4 degraus × 2 aparelhos): monotonicidade
  de todos os tetos e das fatias de ms declaradas; interior <
  a pé; toque ≤ desktop em streaming.
- 32 cenas sintéticas a 80% do teto (HUD da matriz, rótulos no
  teto, agentes no teto, 1.000 ops contadas = 500 + 250×2):
  todas passam, pressão ≈0,8, 32 assinaturas distintas.
- Determinismo: ordem de chaves/rótulos/HUD não muda a assinatura;
  isolamento por componente provado; hash sensível a acento.
- Comparações: idêntico, dentro da tolerância, `warn` até 2×,
  `fail` além, rótulo novo/removido/texto, HUD ±2 px × 40 px,
  contexto divergente; suíte resume 2 pass / 1 fail.
- Orçamento: no teto passa (pressão 1,0); estouro de draws,
  triângulos, rótulos, agentes, ops ou fatias declaradas reprova.
- Matriz de 10 viewports com e sem safe-area de 24 px: HUD cabe,
  sem overflow, sem sobreposição, alvo de toque ≥48 px.
- Overflow medido em px (60 px à direita, 20 px invadindo
  safe-area); sobreposição só do par real (2.500 px²).
- Contraste: preto×branco 21:1, mesma cor 1:1, pares padrão do
  HUD entre 8,8:1 e 16,3:1 (todos ≥4,5:1), cinza-sobre-cinza
  reprova, cor inválida reprova sem razão inventada.
- Isolamento provado no código: sem import/rede/storage/DOM e sem
  nenhum número de quadros por segundo no módulo.
- `tsc --strict` isolado sobre `src/refino24.ts`: OK. Build do app
  não foi rodado (módulo não integrado; nenhum arquivo
  compartilhado foi tocado) — como `tsconfig` inclui `src/`, o
  próximo build compila o módulo mesmo sem uso.

## Pacote exato do Refino 24 (3 arquivos novos)

- `src/refino24.ts` — módulo isolado (API acima).
- `tools/refino24_audit.py` — auditoria sintética (265 checagens).
- `docs/REFINO-24.md` — este documento.

Nenhum arquivo existente foi alterado. Integração futura (fora
deste pacote, com palavra do dono): capturar snapshot real no
runtime (draws/triângulos do renderer, contagens da cena, rótulos
e retângulos reais do HUD), gravar baselines aprovados por
cena/degrau/aparelho/viewport e rodar `runRegression24` +
`evaluateScene24` no ciclo corrigir → deployar → testar.

## Limitações

- Sintético ≠ visual: cor, textura, iluminação, sombra e
  geometria erradas com as mesmas contagens passam despercebidas.
  Não substitui screenshot nem teste no A56/desktop.
- Os tetos e ms são **declarados de projeto**, herdados dos
  conceitos do orçamento por cena; sem leitura do medidor em
  runtime eles não provam fluidez em aparelho nenhum.
- Os pares de cor padrão são declarados neste módulo; se o CSS
  real divergir, o contraste conferido é o do par declarado, não
  o da tela — a integração deve ler as cores reais.
- O layout do HUD é matemática de retângulos que cabe por
  construção, não o HUD real medido no DOM; divergência entre os
  dois só aparece quando os retângulos reais alimentarem o
  snapshot.
- Baseline ainda não existe: sem captura aprovada da cena real,
  a comparação prova a régua, não a ausência de regressão hoje.

## Integração local (pai)
`main.ts` avalia snapshot/orçamento a cada 2 s e expõe `__olindaStats.refino24` com assinatura/status/pressão. Ms são declarados; FPS real só pelo medidor do Refino 18. Baseline visual real ainda não capturado.
