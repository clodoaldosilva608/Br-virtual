# Refino 6 — sinalização, semáforos, tráfego, pedestres e som (local)

Continuação da ordem do dono de refinamento até nível extremamente
realista em todos os aspectos. Sem push/deploy/merge; entra no
push+deploy único de 26/12/2026 ~12:40 BRT se validado. Auditoria
medida: `tools/refino6_audit.py`. Contratos visuais do dono
(carro/avatar) seguem referência local fora do repo, sem logotipo.

## Fonte e inferência declarada

O recorte local traz `road.name/kind/width/points`, mas **não**
traz `traffic_signals`, `oneway` nem `maxspeed`. Portanto:

- nome de placa é sempre nome real do OSM;
- semáforo, PARE e dê-a-preferência são **inferidos pela
  hierarquia da via**, não inventário real;
- nenhuma velocidade legal, sentido único, comércio ou marca foi
  inventado. Velocidade de NPC é comportamento típico declarado.

## 1. Sinalização com nome real (`src/signage.ts`, novo)

Antes: placas genéricas sem texto do mobiliário do Refino 5.
Agora, perto do jogador:

- cruzamentos detectados pelos endpoints reais das vias OSM;
- até **32 esquinas** com duas lâminas perpendiculares de nome
  real (frente e verso legíveis, sem espelhar), atlas dinâmico
  LRU 1024×1024 (**5,33 MiB GPU** com mipmaps, 64 nomes);
- placa de travessia, PARE e dê-a-preferência genéricos corretos
  por hierarquia (pool 24/48/24), texturas procedurais próprias;
- seleção por distância/prioridade a cada 1,5 s ou 35 m de
  deslocamento, rejeitando planta de prédio e pista;
- **10 draw calls**, teto de ~14.024 triângulos ativos.

Medido no eixo: 483 cruzamentos, 432 com nome para placa,
162 aproximações candidatas a PARE inferido e 617 a placa de
travessia. Dê-a-preferência teve 0 candidatos no eixo pelo
critério adotado (terciária × primária/tronco sem semáforo).

## 2. Semáforos e marcações

- **157 cruzamentos do eixo** atendem ao critério de semáforo
  inferido (3+ braços maiores, ou 2+ primários/secundários em
  cruzamento de 4+ braços). Perto do jogador: até 20 cruzamentos
  e 100 cabeças instanciadas, uma por aproximação.
- Ciclo de 44 s por eixo viário: verde 18 s, amarelo 3 s,
  vermelho enquanto o eixo transversal passa; fase deslocada por
  cruzamento para não sincronizar a cidade inteira.
- Zebra ampliada em `src/streets.ts`: braço com largura ≥6,5 m em
  cruzamento com via maior (no núcleo histórico, só via maior),
  com **linha de retenção** antes da zebra na metade de
  aproximação. No eixo são 940 braços candidatos; teto de
  420/lote de ruas. Faixa central/borda das vias maiores do
  Refino 3 foi preservada; seta de sentido não entrou porque o
  recorte não traz `oneway`.

## 3. Tráfego e pedestres vivos (`src/life.ts` evoluído)

Antes: 30 pedestres e carros estacionados só no piloto Quatro
Cantos. Agora o mesmo sistema, sem duplicar:

- pool de **36 carros em movimento** sem marca (cor, comprimento
  e altura variados; farol/lanterna, rodas girando e esterçando)
  seguindo traçado real, mão direita, escolha de rota no
  cruzamento, fila atrás do carro da frente e parada no
  semáforo vermelho/amarelo distante;
- pool de **56 pedestres** nas calçadas de qualquer bairro,
  esperando no vermelho do fluxo paralelo antes de atravessar;
- até 34 estacionados do piloto preservados;
- densidade declarada por hora/núcleo (não é contagem real):
  fora do núcleo 10 carros à noite, 25 de dia, 34 no pico e
  12/36/48 pedestres; núcleo histórico 5/11 carros e 10/42
  pedestres;
- spawn/respawn fora da vista imediata (75–265 m), descarte a
  340 m, **17 draw calls** instanciados;
- colisão simples: NPC freia para avatar/carro do jogador à
  frente e `collideCircle` empurra o jogador para fora de
  carro/pedestre NPC; carro do jogador perde velocidade no
  contato.

Custo aproximado no teto: pedestres ~53,2 mil triângulos,
tráfego ~21,5 mil, estacionados ~18,6 mil, além da sinalização.
Sombra dinâmica pode redesenhar casters perto; FPS/heap reais só
o preview + A56 provam.

## 4. Som ambiente procedural (`src/ambience.ts`, novo)

Antes: nenhum áudio. Agora, **só após gesto** no botão
**Som** do painel, com volume/mudo no mesmo painel (sem cobrir
joystick, pedais ou chips):

- mar com respiração de arrebentação por proximidade da orla,
  vento, fundo de rua pela quantidade de tráfego ativo,
  passarinhos diurnos, passos pela distância percorrida e motor
  por velocidade do carro;
- 100% síntese WebAudio: **0 arquivo de áudio**, buffer de ruído
  gerado de 2 s (~0,37 MiB a 48 kHz), ~18 nós permanentes;
- compressor na saída, suspensão ao ocultar a aba e retomada só
  se o som estava ligado.

## Validação e limitações

- `npm run build` ✅ (aviso conhecido de chunk >500 kB),
  `tools/eixo_validate.py` ✅, `tools/fix_audit.py` ✅ (controles
  0 px), `tools/refino4_audit.py` ✅, `tools/refino5_audit.py` ✅
  e `tools/refino6_audit.py` ✅.
- Mundo completo **não abre local** (dados base e
  `public/models/*.b64` ausentes): legibilidade das placas,
  comportamento do tráfego, colisões, som no aparelho, erros,
  sobreposições, fora da margem, botões e carregamento só o
  preview completo de 26/12 + A56 do dono provam. FPS/heap não
  medidos nem inventados.
- Limites honestos: semáforo/PARE inferidos podem divergir do
  inventário real; NPC não tem motorista visível, seta de
  conversão, ônibus/moto nem regra de preferência completa em
  cruzamento sem semáforo; pedestre não atravessa fora da
  travessia modelada; som é síntese, não gravação do lugar.

## Arquivos para o push de 26/12 (além de correções + Refs. 4/5)

Novos: `src/signage.ts`, `src/ambience.ts`,
`tools/refino6_audit.py`, `docs/REFINO-6.md`.
Alterados: `src/main.ts`, `src/life.ts`, `src/streets.ts`,
`src/style.css`, `index.html`, `docs/REALISMO-ROADMAP.md`.
Nenhum dado do eixo alterado, nada apagado, conceitos do dono
fora do repo.
