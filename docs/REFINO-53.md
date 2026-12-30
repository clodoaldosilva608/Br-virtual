# Refino 53 — HUD translúcida + sidebar recolhível

Pedido de Clodoaldo em 29/12/2026 às 20:55: "existem muitos
elementos obstruindo a tela, sobrepondo as imagens da tela. Se
possível deixar eles transparentes, mas que seja possível
visualizar. E que tenha uma sidebar para poder clicar nos
elementos e assim que clica a sidebar fecha para não ficar esses
cards abertos na tela o tempo todo. E verificar os controles,
eles não podem ficar sobrepondo as imagens, tem que ser algo
transparente também, translúcido."

Entregue na `develop` para conferência; produção só com
aprovação dele e deploy manual (Direct Upload no Cloudflare
Pages).

## O que obstruía

- Desktop: painel de busca/opções fixo e sempre aberto à direita
  (292 px), card do título expandido e card de lugar — três
  cards permanentes sobre a cena.
- Cards e botões quase opacos (branco 88–96%).
- Mobile já tinha painel recolhível, mas controles de toque
  (joystick, ações, pedais) eram quase opacos.

## O que mudou

- **Sidebar em qualquer tamanho**: o painel vira gaveta lateral
  à direita (`min(340px, 92vw)`, altura total), fechada por
  padrão no desktop e no celular. Abre pelo botão de busca
  (agora visível também no desktop, 48 px). Sem painel fixo,
  chips e HUD voltam a usar a largura inteira.
- **Fecha ao clicar**: escolher uma ação da sidebar (vista
  aérea, câmera, rótulos, pontos, som, rota, sugestão de busca,
  minimapa) ou trocar horário/clima/qualidade fecha a gaveta e
  devolve a tela ao jogo. Ficam abertos só os itens cujo
  resultado mora dentro dela: checklist de prova, "Como jogar"
  e volume do som. Esc fecha devolvendo o foco ao botão;
  clique na cena também fecha. `aria-expanded`/`aria-hidden`
  sincronizados.
- **Card do título** nasce recolhido também no desktop (só o
  título translúcido; ⌄ expande as estatísticas).
- **Vidro translúcido**: cards/sidebar/painel do ponto em
  branco 58% com blur leve (10 px) só nos painéis — sem blur de
  tela cheia; chips 58%, botões 62%, atribuição 45–50%,
  rótulos 72%. Prompt/chip do carro/velocímetro/guia de rota
  em azul escuro 62%. Texto continua escuro sobre vidro claro
  (e branco sobre vidro escuro); modo contraste alto continua
  vencendo o vidro.
- **Controles de toque translúcidos**: joystick 16% (miolo
  55%), botões de ação 50%, direção/pedais/freio de mão 50%
  (pedais mantêm o tom verde/vermelho a 55%). Alvos de toque
  inalterados (≥44 px; ações 56–64 px).

## Validação

Build OK (`tsc -b && vite build`). `tools/refino53_audit.py`
21/21; `tools/refino52_audit.py` segue 8/8. Screenshot
headless não obtido neste ambiente (Chromium local bloqueado
por política e download do Playwright estourou o tempo) —
conferência visual fica para o preview no navegador e para o
aparelho dele. Não provado: legibilidade do vidro sob sol no
aparelho dele e custo do backdrop-filter no A56 — se pesar,
baixar o blur é uma variável (`--glass-blur`).

## Restantes honestos

- Sidebar aberta ainda cobre a faixa direita enquanto o dono
  escolhe — é o comportamento pedido (fecha ao clicar).
- Produção aguarda aprovação dele após conferir na `develop`
  (preview), junto com o Refino 52.
