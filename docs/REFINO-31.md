# Refino 31 — navegação guiada pela rota real

Local, sem push/deploy/merge, sobre Refinos 11..30 validados.
Núcleo puro `src/refino31.ts` sobre a polilinha do Refino 29,
ligado ao cartão-guia do HUD, ao minimapa e a
`__olindaStats.refino31`.

## Guia

- Manobras nascem da mudança de rumo entre trechos reais da
  rota (≥28°, trechos mínimos): partida, esquerda/direita,
  fechada, retorno e chegada. Curva de polilinha não vira
  instrução; nenhum atalho, GPS, trânsito ou oneway inventado.
- Cartão-guia no topo: seta girando pelo rumo relativo,
  instrução com distância até a manobra, restante, ETA
  declarado como estimativa e bússola (cardinal + graus,
  x=leste/z=sul, norte para cima igual ao minimapa).
- Progresso por projeção no segmento com janela ao redor do
  avanço anterior (não pula p/ trecho paralelo distante);
  chegada por raio declarado (12 m a pé, 22 m de carro).
- Fora da rota: desvio breve só avisa; desvio sustentado
  (≥4 s além de 30 m a pé/45 m de carro) com cooldown de 8 s
  recalcula da posição atual **só pelo grafo das vias locais**
  do Refino 29, com aviso no painel. Sem ligação no dado, o
  resultado honesto do grafo é mostrado, sem rota inventada.
- Minimapa desenha a mesma polilinha laranja + destino;
  legenda acessível (tecla L) recebe a instrução completa.
- Layout calculado e CSS contido: cabe sem corte de 320 px ao
  desktop e em paisagem, inclusive alvos grandes; cartão entra
  nos bloqueadores dos rótulos DOM.

## Validação

- `npm run build` OK.
- `tools/refino31_audit.py`: **18 checagens, 0 falhas** —
  inclui rota real Encruzilhada→Campo Grande guiada
  (1.615,8 m, 8 manobras na base local do eixo).
- Auditorias anteriores na bateria final do bloco.

## Limitações e fonte que falta

- Sem `oneway`/`maxspeed`/restrição de conversão no recorte:
  manobra é geométrica, não promessa de legalidade nem de
  trânsito. ETA é estimativa declarada.
- Sensação do guia, seta e recálculo só preview único +
  A56/desktop provam; FPS/heap não medidos.

## Pacote exato acumulado 11..31 — 78 arquivos

Os 75 do Refino 30 mais `src/refino31.ts`,
`tools/refino31_audit.py` e `docs/REFINO-31.md`.
`index.html`, `src/main.ts`, `src/style.css` e
`docs/REALISMO-ROADMAP.md` alterados, já estavam no pacote.
