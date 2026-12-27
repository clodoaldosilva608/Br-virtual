# Refino 38 — pouso pavimentado com contexto e noite legível

Local, sem push/deploy/merge, sobre Refinos 11..37.
Núcleo puro `src/refino38.ts`, exposto em
`__olindaStats.refino38`. Defeito de partida: na prova local
11..37 a Encruzilhada pousava em lote/área aberta sem rua
pavimentada visível no enquadramento.

## O que mudou

1. **Pouso só em superfície pavimentada desenhada.**
   `landingVerdict38`: calçada só dentro da faixa desenhada
   (lateral entre `half+0,25` e `half+max(0,9,walk)+0,15`) ou
   centro de via de pedestre (`lateral ≤ max(0,8,half)`).
   Lote, grama, terra, meio-fio e meio da pista são recusados.
2. **`safeSpawnPoint` reescrito** em `src/main.ts`: candidatos
   só na faixa pavimentada (calçada dos dois lados ou via de
   pedestre), até 260 m do ponto, folga mínima de 1,2 m,
   contagem de prédios reais a 10/18/28 m para contexto e
   score do núcleo puro (calçada e via nomeada premiadas,
   folga boa até ~2,2 m, folga excessiva/lote aberto perde
   ponto, distância ao lugar penaliza). Removido o bônus do
   ponto original fora da pista. Fallback `snapToStreet(600)`.
3. **Câmera olhando ao longo da rua** no sentido do lugar
   (`landingFaceYaw38`, convenção do main: frente = −dir(cam)).
4. **Noite legível também na rua**: `nightLegibility38` sobe o
   hemisfério +22% no auge da noite (`hemiScale` 1,22), teto
   de exposição 1,15, aplicado em `refreshDaylight` e na
   transição manual de horário. Nenhuma luz/geografia inventada.

## Prova local (screenshots reais, headless SwiftShader)

Pasta `docs/provas-local-11-38/` (mobile 540×1170, stats em
`stats.json`; único erro: 404 de favicon):

- `01-encruzilhada-dia.png` — pouso em calçada da Avenida
  Beberibe, 31 m do lugar, carro a 22 m.
- `02-campo-grande-dia.png` — calçada da Rua Manuel de Barros
  Lima, 33 m do lugar, carro a 15 m, carro vermelho visível.
- `03-arruda-dia.png` — calçada da Rua José Austregésilo,
  18 m do lugar, carro a 15 m. Limitação honesta: o entorno
  ainda lê bege/aberto no enquadramento; a superfície provada
  pelos stats é a calçada, mas o contexto urbano ali é esparso.
- `04-aflitos-dia.png` — calçada da Rua Carneiro Vilela,
  74 m do lugar, carro a 15 m; calçada pavimentada clara ao
  lado da pista, pedestre e tráfego no enquadramento.
- `05-rua-inicial-noite21.png` — 21:00 nos Quatro Cantos,
  calçada da Rua Prudente de Morais, 4 m do lugar, carro a
  6 m, `hemiScale` 1,22; paralelepípedo, avatar e fachada
  legíveis à noite, sem lavar.

## Validação

- `npm run build` OK (aviso conhecido do chunk Three).
- Auditoria nova `tools/refino38_audit.py`: 12 checagens,
  0 falhas (calçada é pouso; lote/meio de pista/meio-fio
  recusados; via de pedestre é pouso e fora dela recusado;
  contexto urbano vence folga aberta; rumo ao longo da rua;
  noite sobe hemisfério dentro do teto; dia não altera;
  runtime ligado; ponto original em lote sem bônus).
- Bateria completa `eixo_validate`, `fix_audit` e
  `refino2`–`refino40_audit` OK. Uma checagem do Refino 11
  procurava o token `onRoad`, removido na reescrita do pouso;
  atualizada para aceitar o portão mais forte
  `landingVerdict38` (recusa meio de pista e lote), sem
  afrouxar a regra.
- FPS/heap do A56 não medidos nem inventados; sensação do
  pouso só preview + A56/desktop provam.

## Pacote

Acumulado 11..38: **99 arquivos** (96 do Refino 37 +
`src/refino38.ts`, `tools/refino38_audit.py`,
`docs/REFINO-38.md`; `src/main.ts` e roadmap já estavam).
Screenshots de prova não entram no pacote.
