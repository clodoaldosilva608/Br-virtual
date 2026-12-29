# Refino 30 — baseline de regressão sintética e checklist de prova

Local, sem push/deploy/merge, sobre Refinos 11..29 validados.
Núcleo `src/refino30.ts` sobre o snapshot/orçamento do Refino 24,
ligado ao painel e exposto em `__olindaStats.refino30`.

## Baseline estrutural/visual sintética

Sete casos declarados com assinatura determinística gravada,
todos `pass` no orçamento sintético:

| Caso | Assinatura |
|---|---|
| spawn-pe-a56 | `59c1ac08b4c38ad9` |
| carro-interior-a56 | `e1f5e75e4b3652c1` |
| chuva-forte-carro-a56 | `76a10e3de2a0cc61` |
| aerea-mapa-inteiro-a56 | `ffc445b3d6877551` |
| interior-publico-a56 | `e24733eae2371f19` |
| spawn-pe-desktop | `369ba44f0121c1cd` |
| rota-eixo-a56 | `c3432159717e094e` |

- Baseline é descrição declarada da cena (contagens, draws,
  triângulos, rótulos, HUD), **não screenshot nem baseline de
  pixel real**. Detecta deriva estrutural grande; comparação com
  cena atual usa tolerância larga e sinaliza, sem fingir
  igualdade visual.
- Chuva forte soma no máximo 3 draws ao caso do carro e rota
  soma linha/marcadores ao caso a pé, coerente com Refinos 28/29.

## Checklist de prova A56/desktop

- Botão no painel abre o checklist do aparelho inferido
  (toque/econômico = A56; senão desktop), sem storage.
- Cobre boot/spawn, andar/correr/pular, carro exterior/interior,
  chuva/vento/vidro/som, vista aérea/atalhos, rota a pé/carro,
  interior/fila, noite/horário, busca/painel, retrato/paisagem
  no A56, janela/teclado no desktop e qualidade/governador.
- Cada item pede ação, evidência (screenshot e/ou leitura do
  Medidor FPS do Refino 18) e critério de passa.
- Modelo de relatório nasce com preview/commit/data/FPS/heap
  **nulos** e itens pendentes: preencher só com leitura real do
  medidor e screenshots do aparelho. Nenhum FPS/heap inventado.

## Validação

- `npm run build` OK.
- `tools/refino30_audit.py`: **18 checagens, 0 falhas**.
- Auditorias anteriores `eixo_validate`, `fix_audit` e
  `refino4`–`refino29_audit` OK na mesma rodada.

## Limitações e fonte que falta

- Sem baseline de pixel real nem screenshot de referência neste
  ambiente; regressão visual de verdade exige preview + A56/
  desktop com o checklist acima.
- FPS/heap reais continuam não medidos. O próximo passo honesto
  é preview único dos Refinos acumulados com palavra do dono,
  medidor ligado por cena e screenshots antes/depois.

## Pacote exato acumulado 11..30 — 75 arquivos

Os 72 do Refino 29 mais `src/refino30.ts`,
`tools/refino30_audit.py` e `docs/REFINO-30.md`.
`index.html`, `src/main.ts`, `src/style.css` e
`docs/REALISMO-ROADMAP.md` foram alterados e já estavam no pacote.
Lista completa é a do `docs/REFINO-28.md` acrescida de
`src/refino29.ts`, `tools/refino29_audit.py`, `docs/REFINO-29.md`,
`src/refino30.ts`, `tools/refino30_audit.py` e `docs/REFINO-30.md`.
