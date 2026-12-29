# Refino 32 — vida urbana por horário/clima e interiores

Local, sem push/deploy/merge, sobre Refinos 11..31.
Núcleo puro `src/refino32.ts`, ligado aos tetos de agentes do
Refino 20, ao painel do ponto e a `__olindaStats.refino32`.

## Vida urbana simulada

- Densidade declarada por hora (curva de jogo: picos manhã,
  meio-dia e fim de tarde; madrugada vazia) combinada ao clima
  simulado do Refino 25: chuva forte esvazia a calçada,
  concentra busca de abrigo e aumenta pressão de fila;
  tráfego cai menos que pedestre.
- Agentes sempre dentro do teto da cena/degrau do Refino 20;
  interior reduz agentes externos. **Não é contagem real** de
  pessoas/carros nem horário de funcionamento de lugar algum.

## Interiores e fila

- Seis tipologias (comércio, serviço, repartição, saúde,
  escola, cultura) com zonas, mobiliário genérico, colisão
  declarada por zona, orientação (wayfinding), acessibilidade,
  iluminação simulada e posto do atendente — mostrados no
  painel do ponto junto do fluxo do Refino 29.
- Fila encenada coerente com horário/clima só com a
  demonstração local ligada; desligada, nenhuma pessoa/senha.
  Atendente rotula ponto não ativado; presença continua
  desativada sem aceite, sem catálogo/preço/protocolo/
  agendamento/vínculo oficial inventados.

## Validação

- `npm run build` OK.
- `tools/refino32_audit.py`: **16 checagens, 0 falhas**.
- Auditorias anteriores na bateria final do bloco.

## Limitações e fonte que falta

- Densidade/fila são encenação declarada; movimento real,
  horário real e planta interna real exigiriam fonte/aceite
  próprios. Visual só preview único + A56/desktop.

## Pacote exato acumulado 11..32 — 81 arquivos

Os 78 do Refino 31 mais `src/refino32.ts`,
`tools/refino32_audit.py` e `docs/REFINO-32.md`.
`index.html`, `src/main.ts`, `src/style.css` e
`docs/REALISMO-ROADMAP.md` alterados, já estavam no pacote.
