# Refino 44 — correções da análise visual do preview 11..43

Local, sem push/deploy/merge. Autorizado por Clodoaldo em
27/12/2026 04:57 BRT ("Corrigir tudo local agora"). Núcleo
puro `src/refino44.ts`, stats `__olindaStats.refino44`.
FPS/heap da análise eram do navegador (540×1170 + 1280×599),
não do Galaxy A56; nenhum FPS/heap de aparelho é afirmado.

## Causas corrigidas

- **Performance/teleporte (P0)**: a rajada do Refino 37 era
  350+350 ms síncronos no pouso e 36+36 ms/quadro por 6 s —
  o orçamento estourava o quadro inteiro (5–9 FPS, 1% low 2).
  Agora ≤14 ms síncronos (teleporte) / ≤16 ms (aérea) e
  fatias de 2,5+3 / 2+2,5 ms por quadro, janela mais longa.
  Lotes de background menores (ruas 48, prédios 12 no toque;
  áreas 28 fatias; vegetação/postes/mobiliário 90 vias/fatia)
  e impostor de tile em lotes de 120 visível progressivamente,
  com impostor perto do foco antes do full — pouso não nasce
  vazio nem trava. Descarte segue o swap do TileWorld.
- **Pill FPS (P0)**: uma linha curta (`NN FPS · 1% NN`) no
  topo-centro, largura contida, some com painel aberto; detalhe
  completo continua no readout do painel. Não cobre mais
  joystick/Pular/painel em 320–540 px nem em paisagem.
- **Rota (P0)**: tubo de 0,09 m rente ao chão (+0,16 m) com
  `depthTest` ligado e destino como anel plano de 0,55 m —
  sem círculo/faixa/esfera gigantes cruzando prédio/avatar.
- **Pouso (P0/P1)**: veto de área verde/mata (copa, Aflitos),
  beco com prédios dos dois lados (Peixinhos), folga <1,1 m e
  fora de faixa pavimentada; enterable que caía em verde/
  parede (Mercado) pousa na calçada provada perto da porta.
  Contexto do lugar prefixa a rua (`Aflitos · …`) e rótulo de
  bairro vizinho não domina perto do contexto.
- **Interação (P0)**: porta × carro pelo alvo alcançável mais
  perto/na frente nos dois lugares (interact e prompt); prompt
  diz "seu carro vermelho". Interior não fica mais bloqueado
  pelo carro parado perto.
- **Unstick (P0)**: tentando andar e sem sair por ≥1,6 s,
  reposiciona na calçada provada mais perto, sem atravessar
  parede.
- **Mapa inteiro (P0)**: centro deslocado p/ leste (mar entra
  no enquadramento inicial), teto de rótulos 10/12, saia do
  terreno com anéis mais densos contra a parede listrada.
- **Carro no pouso (P1)**: câmera gira 72% p/ o carro quando
  ele está a 6–42 m fora do quadro; guia de rota antigo é
  limpo ao teleportar.
- **Buscar (P1)**: sugestões deduplicadas também na
  renderização, inputs com `box-sizing`/largura contida,
  painel sem corte embaixo, placeholder legível.
- **Interior (P1)**: genérico com tapete, balcão com tampo,
  espera, fila, estantes e plantas (sem marca/produto/preço
  inventados); rótulo externo oculto dentro; câmera enquadra
  o avatar inteiro; Correndo dentro da safe-area.
- **Carro (P1)**: olho da câmera capô recuado (capô visível),
  cone de farol discreto e só na externa, agulha do cluster
  viva com a mesma velocidade do HUD (antes textura fixa em
  38 km/h), olho interior ajustado.
- **Rua inicial/NPC/pino (P1)**: sombra de contato mais forte
  à noite, placa de rua maior, pino proporcional (escala
  ≤1,5, some a <7 m da câmera), obstáculo de câmera p/ NPC.
- **1280×599**: lift noturno da aérea aplicado de verdade
  (antes só existia no stats), guia abaixo do topo sem cobrir
  cartão expandido, chips com scroll-padding.

## Validação

- `npm run build`: OK (56 módulos).
- `tools/refino44_audit.py`: 36 checagens, 0 falhas
  (sintética/declarada; não mede FPS/heap).
- Auditorias existentes: `eixo_validate`, `fix_audit` e
  `refino2`–`refino43` todas verdes; `refino8_audit` e
  `refino17_audit` atualizadas p/ a regra nova mais forte
  (olho interior do Refino 44; saia com 13 anéis, custo
  declarado 45.216 tris na camada base).
- Prova local headless (SwiftShader, não é A56):
  `__olindaStats.refino44` presente, pouso inicial em calçada
  (Rua Prudente de Morais, 4 m do Quatro Cantos);
  screenshot não capturado — `captureScreenshot` travou sob
  CPU compartilhado; registro honesto em
  `docs/provas-local-11-44/stats.json`, fora do pacote.
- Pacote acumulado 11..44: **117 arquivos** (114 do Refino 43
  + `src/refino44.ts`, `tools/refino44_audit.py`,
  `docs/REFINO-44.md`; main/style/gameplay/models/signage/
  refino37/refino17/building-stream/roadmap já estavam).
  Screenshots fora do pacote.
- Novo preview só com palavra específica de Clodoaldo.
