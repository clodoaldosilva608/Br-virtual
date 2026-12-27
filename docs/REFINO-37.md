# Refino 37 — correções das provas locais 11..36

Local, sem push/deploy/merge, sobre Refinos 11..36.
Núcleo puro `src/refino37.ts`, exposto em
`__olindaStats.refino37`. Defeitos provados nos screenshots
`docs/provas-local-11-36/` e corrigidos na causa:

1. **Encruzilhada vazia + carro a 4.882 m** (prova 06):
   o entorno do pouso entrava só em fatias de poucos ms por
   quadro e a pose do carro só aceitava o critério estrito.
   Agora o teleporte dispara rajada prioritária de streaming
   (ruas/prédios do entorno novo: 350 ms síncronos + janela de
   6 s com fatias elevadas por relógio) e o carro vem junto com
   anéis mais largos e fallback provado — footprint ≥0,20 m,
   corredor ≥0,10 m, frente ≥0,15 m, saída segura e ≤90 m;
   sem folga medida, continua recusado (nunca parede).
   Causa raiz achada na prova: `surfaceSegments` são
   subdivididos a cada ≤6 m e `findSafeCarSpawn` exigia
   segmento ≥14 m — zero poses em qualquer bairro. Filtro
   corrigido para ≥5 m (footprint cabe; corredor/saída são
   medidos além do segmento). Provado local: carro a 38 m,
   pose estrita segura, footprint/corredor 3 m.
2. **Horário manual não clareava** (provas 13/14: mode 10,
   hour 0,17, night 1): a transição avançava por `dt` de
   quadro clampado a 0,05 s, então em aparelho lento/headless
   a hora quase não andava. Agora a transição é por relógio
   real (2,5 s de parede): poucos ou muitos quadros, o estado
   final é sempre a hora escolhida. Provado local: mode 10,
   hour 10, label "dia", night 0.
3. **Oeste da aérea/mapa escuro/vazio à noite** (prova 12):
   entrar na aérea dispara rajada de impostores/ruas do mapa
   inteiro (450/250 ms + janela de 8 s) e o piso noturno da
   paleta subiu contido (hemisfério, exposição, névoa mais
   claros nas paradas -18°/-12°), sem inventar geografia.

## Validação

- `npm run build` OK (aviso conhecido do chunk Three).
- `tools/refino37_audit.py`: **18 checagens, 0 falhas**.
- Bateria completa OK: `eixo_validate`, `fix_audit` e
  `refino2`–`refino37_audit` (18/20 ajustadas ao novo piso
  noturno, exposição dentro do teto auditado de 1,15).
- Screenshots novos em `docs/provas-local-11-37/` (Chromium
  headless local, SwiftShader): manhã 10:00 clara, Encruzilhada
  com rua/prédios e carro perto, vista aérea.

## Limitações e fonte que falta

Headless por software é muito mais lento que o A56: FPS/heap
do aparelho seguem não medidos nem inventados, e a sensação
do pouso/rajada (pausa curta síncrona) só o preview + A56
provam. Cor/fachada por imóvel e base completa seguem
dependendo de ortoimagem/fotos/Mapillary conferidos.

## Pacote exato acumulado 11..37 — 96 arquivos

Os 93 do Refino 36 mais `src/refino37.ts`,
`tools/refino37_audit.py` e `docs/REFINO-37.md`.
`src/main.ts`, `src/daylight.ts`, `src/gameplay.ts` e
`docs/REALISMO-ROADMAP.md`
alterados, já estavam no pacote. Lista completa é a do
`docs/REFINO-28.md` acrescida dos três arquivos de cada
Refino 29–37. Screenshots de prova não entram no pacote.
