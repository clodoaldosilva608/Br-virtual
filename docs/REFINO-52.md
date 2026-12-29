# Refino 52 — Cidade viva: presença perto do jogador e conversa

Aprovado por Clodoaldo em 29/12/2026 ("cidade viva: NPCs, tráfego
e sons"). Entregue na `develop` para conferência; produção só com
aprovação dele e deploy manual (Direct Upload no Cloudflare Pages).

## Auditoria do que faltava

Tráfego (36 carros), pedestres (56), estacionados (34), semáforos
inferidos, travessia, ciclo dia/noite e som procedural já existiam.
O problema era distribuição: o spawn inicial era uniforme
(pedestre 18–240 m, carro 28–255 m), então a rua do jogador podia
nascer vazia nos primeiros minutos mesmo com os pools cheios — a
maioria dos agentes ficava longe demais para ser vista ou ouvida.
O respawn também só repunha longe (pedestre 50–195 m, carro
70–215 m), e a pausa de calçada era sempre solo.

## O que mudou

- **Bandas de presença no nascimento** (`src/refino52.ts`):
  16 pedestres nascem a 16–65 m do foco, 20 a 55–140 m, o resto
  como antes; 8 carros a 30–110 m, 12 a 80–190 m, o resto como
  antes. Com fallback para a banda antiga se a perto não achar
  rota livre — nunca nasce menos agente que antes.
- **Respawn com retorno ao entorno**: 40% das reposições voltam
  para 35–115 m (pedestre) / 45–145 m (carro), sem nascer em cima
  do jogador; 60% mantêm a banda distante (sem pop).
- **Conversa na calçada**: quando a pausa ocasional começa com
  outro pedestre a até 7 m (fora de travessia e fora de outra
  conversa), os dois param por 5–9,5 s virados um para o outro.
  O murmúrio procedural já sobe com a densidade perto do ouvinte,
  então grupo conversando também se ouve com o botão Som ligado.
- **Custo**: zero draw call novo, `LIFE_CAPS` intacto, mesmos
  pools instanciados; a busca de interlocutor roda só no início
  de uma pausa, não por frame.

## Validação

Build OK (`tsc -b && vite build`). `tools/refino52_audit.py`
8/8; `tools/refino51_audit.py` segue 20/20. Prova visual em
aparelho real não feita neste incremento: sensação de rua cheia,
frequência de conversas e FPS só se provam no A56 do responsável.

## Restantes honestos

- Evento de frevo/Carnaval (bonecos gigantes) não entrou: é o
  próximo incremento natural da Fase 4, com marco e horário
  próprios para não virar enfeite permanente.
- Densidade por horário/bairro segue a do Refino 20; presença
  perto do jogador à noite continua menor por desenho.
- Produção aguarda aprovação dele após conferir na `develop`.
