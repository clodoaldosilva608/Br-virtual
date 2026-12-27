# Refino 36 — som por proximidade e legendas

Local, sem push/deploy/merge, sobre Refinos 11..35.
Núcleo puro `src/refino36.ts`, exposto em
`__olindaStats.refino36`, ligado ao clima, ao interior/carro
e às preferências de acessibilidade da sessão.

- Mixagem declarada por proximidade: ganho cai com o
  quadrado da fração do alcance por tipo (tráfego, passo,
  chuva, vento, mar, murmúrio, interior, impacto, sinal),
  pan contido e teto de vozes do orçamento da cena cortando
  as mais fracas.
- Interior/carro abafam o exterior: ganho menor e lowpass
  mais baixo para tráfego/chuva/vento/mar/vozes de fora.
- Legendas acessíveis: fila com prioridade (impacto/sinal
  primeiro), sem duplicar, no máximo 3, desligada não gera
  fila; respeita o liga/desliga de legendas do Refino 23.
- Mono zera o pan e movimento reduzido corta o tremor;
  preferências locais da sessão, nada gravado nem enviado.
- Sem gravação real do lugar nem áudio de terceiros; a
  síntese procedural existente continua sendo a fonte.

## Validação

- `npm run build` OK (48 módulos; aviso conhecido do chunk
  Three acima de 500 kB).
- `tools/refino36_audit.py`: **11 checagens, 0 falhas**.

## Limitações e fonte que falta

Escuta real, inteligibilidade das legendas no aparelho e
equilíbrio do mix só preview único + A56/desktop provam.
Som gravado do lugar exigiria fonte própria/autorizada.

## Pacote exato acumulado 11..36 — 93 arquivos

Os 90 do Refino 35 mais `src/refino36.ts`,
`tools/refino36_audit.py` e `docs/REFINO-36.md`.
`src/main.ts` e `docs/REALISMO-ROADMAP.md` alterados, já
estavam no pacote. Lista completa é a do
`docs/REFINO-28.md` acrescida dos três arquivos de cada
Refino 29–36.
