# Refino 33 — memória/streaming e cenas críticas

Local, sem push/deploy/merge, sobre Refinos 11..32.
Núcleo puro `src/refino33.ts`, exposto em
`__olindaStats.refino33` com orçamento da cena atual.

## Memória/streaming

- Plano de cache com teto declarado por cena/degrau/toque:
  fixados (spawn, rota ativa, interior) nunca saem; depois sai
  o mais distante/menos usado até caber. Fixado acima do teto
  é declarado `overBudget`, não fingido.
- Ordem de streaming: spawn → rota → interior → perto à
  frente → derivados → longe, com fatia em ms declarados e
  restante adiado (custo sintético declarado, não medição).

## Prova sintética de cenas críticas

Cinco casos (spawn com chuva, carro em avenida, aérea mapa
inteiro, interior de repartição demo, rota guiada) avaliados
contra tetos declarados de draws/triângulos/agentes/rótulos/
cache: todos `pass`, pressão abaixo do teto. Cena estourada
de propósito reprova com violações nomeadas na auditoria.
**Não é FPS/heap de aparelho** — isso só o medidor do
Refino 18 no preview/A56/desktop.

## Validação

- `npm run build` OK (45 módulos; aviso conhecido do chunk
  Three acima de 500 kB).
- `tools/refino33_audit.py`: **12 checagens, 0 falhas**.
- Bateria final: `eixo_validate`, `fix_audit` e
  `refino4`–`refino33_audit` OK.

## Limitações e fonte que falta

- Teto de cache é orçamento declarado; heap real, tempo de
  parse no A56 e sensação das cenas só preview único +
  A56/desktop com medidor provam.

## Pacote exato acumulado 11..33 — 84 arquivos

Os 81 do Refino 32 mais `src/refino33.ts`,
`tools/refino33_audit.py` e `docs/REFINO-33.md`.
`src/main.ts` e `docs/REALISMO-ROADMAP.md` alterados, já
estavam no pacote. Lista completa é a do `docs/REFINO-28.md`
acrescida dos três arquivos de cada Refino 29–33.
