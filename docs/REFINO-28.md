# Refino 28 — chuva/vento visual e sonoro, molhado e vidro

Local, sem push/deploy/merge, sobre Refinos 11..27 validados.
Núcleo puro `src/refino28.ts`, ligado ao runtime e exposto em
`__olindaStats.refino28`.

## O que entrou

- **Orçamento por cena**: a pé/carro/vista aérea/interior × degrau
  0–3 × toque/desktop declaram tetos de riscos de chuva, respingos
  e poças. Buffers pré-alocados, no máximo **3 draws** novos
  (riscos, respingos, poças instanciadas). Toque nasce menor que
  desktop; aérea usa campo esparso/largo; interior zera partícula
  e poça. Movimento reduzido corta partículas sem apagar o
  molhado. Nenhum FPS é derivado ou afirmado.
- **Chuva/vento visual**: riscos inclinados por vento costeiro
  declarado com rajada determinística, respingos assentados na
  superfície desenhada e vento sem fingir chuva. O painel avisa:
  **simulação local, não é previsão nem observação real**.
- **Som**: síntese WebAudio sem arquivo externo — chuvisco agudo,
  batida em telhado/teto do carro, vento reforçado, abafamento em
  interior de prédio e do carro, passo molhado e pássaros
  suprimidos na chuva. Só após o gesto no botão Som, como antes.
- **Material molhado por superfície**: asfalto, paralelepípedo,
  calçada, terra, pintura, reboco, telha e vidro têm resposta
  própria de roughness/reflexo/escurecimento. Materiais são
  registrados quando o lote entra (rua/área/prédio em streaming)
  com `WeakRef`, sem varrer a cena por quadro. Interior é
  identidade exata: chuva não molha piso/móvel interno.
- **Poças/escoamento declarado**: poça instanciada só sobre
  segmento de via real do dado, no lado baixo da seção desenhada,
  com acúmulo menor em ladeira. É leitura visual simulada da
  seção: **sem boca de lobo, galeria ou alagamento real**
  afirmados.
- **Vidro do carro**: gotas/embaçamento com teto baixo no plano
  do para-brisa do cockpit, bordas mais molhadas e setor central
  limpo pelo limpador simulado; vidro externo ganha
  roughness/opacidade/reflexo molhados e limpadores oscilam.
  Painel, cluster, volante e mãos preservados; visibilidade
  declarada nunca abaixo de 0,72 no modelo.

## Validação

- `npm run build` OK.
- `tools/refino28_audit.py`: **33 checagens, 0 falhas**.
- Auditorias anteriores `eixo_validate`, `fix_audit` e
  `refino4`–`refino27_audit` OK na mesma rodada.
- FPS/heap reais não medidos nem inventados; chuva visual/sonora,
  poça e vidro só se provam no próximo preview + A56/desktop.

## Limitações e fonte que falta

- Sem previsão, sensor, tábua de maré ou drenagem real: clima
  continua preset simulado do Refino 25.
- Sem orto/fotos/Mapillary, cor molhada é resposta procedural da
  superfície, não medição da fachada/rua real.
- GLB do carro segue casca única; limpador é oscilação visual
  contida, sem pivô mecânico completo.

## Pacote exato acumulado 11..28 — 69 arquivos

Os 66 do Refino 27 mais `src/refino28.ts`,
`tools/refino28_audit.py` e `docs/REFINO-28.md`.
`index.html`, `src/main.ts`, `src/style.css`, `src/ambience.ts`,
`src/gameplay.ts`, `src/models.ts`, `src/building-stream.ts` e
`docs/REALISMO-ROADMAP.md` foram alterados e já estavam no pacote.

Lista completa: `index.html`, `src/main.ts`, `src/physics.ts`,
`src/public-interior.ts`, `src/landmarks.ts`, `src/buildings.ts`,
`src/streets.ts`, `src/models.ts`, `src/gameplay.ts`,
`src/style.css`, `src/life.ts`, `src/ambience.ts`,
`src/daylight.ts`, `src/materials.ts`, `src/signage.ts`,
`src/building-stream.ts`, `src/urban-core.ts`, `src/shore.ts`,
`src/commerce-interior.ts`, `src/refino17.ts`,
`src/perf-meter.ts`, `src/historic-core.ts`, `src/historic.ts`,
`src/scene-budget.ts`, `src/presence21.ts`, `src/refino22.ts`,
`src/refino23.ts`, `src/refino24.ts`, `src/refino25.ts`,
`src/refino26.ts`, `src/refino27.ts`, `src/refino28.ts`,
`tools/refino11_audit.py`, `tools/refino12_audit.py`,
`tools/refino13_audit.py`, `tools/refino14_audit.py`,
`tools/refino15_audit.py`, `tools/refino16_audit.py`,
`tools/refino17_audit.py`, `tools/refino18_audit.py`,
`tools/refino19_audit.py`, `tools/refino20_audit.py`,
`tools/refino21_audit.py`, `tools/refino22_audit.py`,
`tools/refino23_audit.py`, `tools/refino24_audit.py`,
`tools/refino25_audit.py`, `tools/refino26_audit.py`,
`tools/refino27_audit.py`, `tools/refino28_audit.py`,
`docs/REFINO-11.md`, `docs/REFINO-12.md`, `docs/REFINO-13.md`,
`docs/REFINO-14.md`, `docs/REFINO-15.md`, `docs/REFINO-16.md`,
`docs/REFINO-17.md`, `docs/REFINO-18.md`, `docs/REFINO-19.md`,
`docs/REFINO-20.md`, `docs/REFINO-21.md`, `docs/REFINO-22.md`,
`docs/REFINO-23.md`, `docs/REFINO-24.md`, `docs/REFINO-25.md`,
`docs/REFINO-26.md`, `docs/REFINO-27.md`, `docs/REFINO-28.md`,
`docs/REALISMO-ROADMAP.md`.
