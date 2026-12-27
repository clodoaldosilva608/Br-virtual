# Refino 39 — jornada do interior, fila física e física/colisão

Local, sem push/deploy/merge, sobre Refinos 11..38.
Núcleo puro `src/refino39.ts`, exposto em
`__olindaStats.refino39`.

## O que mudou

1. **Jornada detalhada por tipologia** (`interiorJourney39`):
   comércio, serviço, repartição, saúde, escola e cultura com
   passos por zona — zona, ação do visitante, ação do
   atendente, folga livre mínima e colisão declarada — mais
   acessibilidade por tipologia. Repartição: recepção/triagem
   genérica → espera → guichês → setor genérico → saída, sem
   vínculo oficial; protocolo/agendamento reais exigem
   autorização. `presenceEnabled:false`,
   `inventedCatalog:false` em todas: sem aceite não há
   catálogo, preço, pedido, protocolo nem agendamento.
2. **Painel do interior** (`renderInterior29` em `src/main.ts`)
   agora mostra a jornada genérica por zonas com folga/colisão
   e a nota da fila física.
3. **Fila física encenada** (`queuePositions39`): só com a
   demonstração local ligada, espaçamento de 0,85 m, primeira
   posição a 1,1 m, teto padrão de 8 visíveis (máx. 12).
   Demo desligada = fila vazia, nenhuma senha emitida.
4. **Física/colisão refinadas** (núcleo puro, fórmulas
   declaradas):
   - `sweptSteps39`: anti-túnel em subpassos ≤ raio/2, teto
     de 64 subpassos.
   - `stoppingDistance39`: distância de parada `v²/(2μg)` por
     atrito declarado; molhado para mais longe.
   - `doorClearance39`: margem de porta/soleira; porta
     estreita não é forçada.

## Prova local

Screenshots reais em `docs/provas-local-11-39-40/` (mobile
540×1170, headless SwiftShader, stats em `stats.json`; único
erro: 404 de favicon). `04-interior-ou-painel.png`: tecla E
nos Quatro Cantos entrou de verdade (`inside: "Quatro
Cantos"`) e o painel do ponto mostra "Ainda não ativado
(sem aceite registrado)", escada Mapeado→Presença→Conectado→
Experiência, o que falta para ativar, "Demonstração local:
desligada" e a seção Interior · fila · atendente. A jornada
detalhada do Refino 39 fica abaixo da dobra do painel nessa
captura. Limitação honesta: headless por software é muito
mais lento que o A56; jornada/fila/física são provadas pela
auditoria e pelos stats, e a sensação dentro do interior só
preview + A56/desktop provam.

## Validação

- `npm run build` OK (aviso conhecido do chunk Three).
- Auditoria nova `tools/refino39_audit.py`: 11 checagens,
  0 falhas (seis tipologias com jornada; presença
  desativada/sem catálogo; folga/colisão em cada zona;
  repartição exige autorização; demo desligada fila vazia;
  fila demo com teto/espaçamento 0,85 m; anti-túnel a
  50 km/h; andar devagar sem subpasso extra; molhado para
  mais longe; porta com margem passa e estreita não força;
  runtime ligado).
- FPS/heap não medidos nem inventados.

## Pacote

Acumulado 11..39: **102 arquivos** (99 do Refino 38 +
`src/refino39.ts`, `tools/refino39_audit.py`,
`docs/REFINO-39.md`; `src/main.ts` e roadmap já estavam).
Screenshots de prova não entram no pacote.
