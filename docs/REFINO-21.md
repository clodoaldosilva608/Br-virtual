# Refino 21 — preparação de presença comercial/serviço

Local, sem push/deploy/merge, sobre Refinos 11–20 validados.
Direção do dono: plataforma urbana/digital twin; comércio,
serviço e repartição só ativáveis com aceite/autorização
registrada, **sem inventar loja/órgão/catálogo/preço/horário/
integração/marca**. Nenhum checkout, pagamento, pedido, entrega,
protocolo, agendamento ou vínculo oficial é simulado como real.

## Modelo local (`src/presence21.ts`, núcleo puro)

Escada de estados apenas como modelo:

1. **Mapeado** — ponto presente no dado do mapa (POI/planta).
2. **Presença** — interior/balcão/atendente genéricos no mundo
   (Refinos 15/16/19 preservados).
3. **Conectado** — aceite registrado **e** integração autorizada.
4. **Experiência** — conectado **e** conteúdo/fluxo fornecido e
   conferido pelo responsável (catálogo, serviços, fluxo de
   repartição ou visitação de cultura, conforme o tipo).

Pré-condição dura: sem aceite registrado de quem responde pelo
lugar, o modelo **recusa** autorizar integração e fornecer
conteúdo, e nenhuma combinação alcança conectado/experiência.
Aceite/integração/conteúdo exigem referência de registro externo
(ato fora deste modelo); a referência não é guardada — fica só o
fato booleano. Aceite sozinho não conecta. Suspender derruba p/
presença; revogar limpa aceite/integração/conteúdo e desliga a
demo. A presença legada (Refino 16/19) é adaptada sem promoção:
aceite/catálogo antigos não viram "conectado" sem integração
autorizada no modelo novo.

## Painel mínimo de demonstração/configuração local

No painel do ponto (`index.html` + `main.ts` + `style.css`):
chips dos 4 estados com o atual marcado (`aria-current="step"`),
estado + rótulo honesto em `aria-live`, prévia ordenada do que
falta p/ ativar de verdade (aceite → integração → conteúdo, com
rótulo por tipo) e botão **"Demonstração local: desligada"**
(`aria-pressed`, alvo de 48 px).

- Desligada por padrão e renasce desligada a cada ponto; sair do
  interior apaga o estado. Nada é persistido.
- Ligar a demo só alterna uma flag local: **sem rede, sem
  storage, sem cadastro** — e o painel nunca chama as ações de
  aceite/integração do modelo (provado por auditoria no código).
- O antigo botão "Quero ativar meu ponto" (placeholder de
  cadastro) virou **"Ver o que falta para ativar"**: mostra a
  prévia e diz que nenhum dado foi enviado/gravado.

## Balcão coerente com o estado

Perto do balcão, prompt e botão dizem a ação real ("E ou botão:
falar no balcão (demonstração local desligada/ligada)", botão
"Balcão"; perto da porta segue "Sair"). A fala
(`counterMessage21`):

- **Demo desligada**: explica a trava — presença desativada/
  demonstrativa sem vínculo, sem catálogo, preço, pedido,
  protocolo ou agendamento sem aceite registrado.
- **Demo ligada**: ensaio rotulado "Demonstração local (só neste
  aparelho, sem rede; não é aceite nem atendimento real)".
  Comércio/serviço: atendente genérico explica o que existiria
  com aceite+catálogo, sem vender nada. Repartição: fluxo
  recepção→triagem→setor demonstrativo, nada protocolado,
  nenhum horário reservado, nenhum dado pessoal pedido. Cultura:
  sem visitação/ingresso/horário afirmados.
- **Modelo completo** (só alcançável com registros externos):
  mesmo assim, nesta versão nenhuma transação é executada.

## Acessibilidade/HUD e custo A56

`panelLayout21` deriva largura/altura do painel da viewport +
safe-areas p/ variáveis CSS `--r21-*`; conteúdo rola dentro do
painel, chips quebram linha, textos quebram sem corte, foco
visível e `prefers-reduced-motion` existentes preservados.
Cabe por construção em 320×640, 360×740, 390×844, 540×960,
760×1024, 844×390 (paisagem), 1024×768, 1280×800 e 1920×959,
com e sem safe-area de 24 px (matemática de layout + CSS, não
screenshot de aparelho). Custo declarado: **0 draw novo, 0
requisição, 0 registro gravado**; render do painel só ao abrir
ponto/alternar demo, prompt do balcão é uma distância por quadro
no interior. FPS/heap reais seguem não medidos (medidor do
Refino 18 no próximo preview/A56/desktop).

## Medições (eixo real + modelo exaustivo)

`tools/refino21_audit.py` (77 checagens), código embarcado via
esbuild+Node sobre o eixo local (524 POIs; base completa de
Olinda ausente neste ambiente, como nos Refinos 19/20):

- POIs por tipo de presença: comércio 322, repartição 104,
  serviço 74, cultura 24 — **524/524 nascem mapeados, demo
  desligada, com as 3 faltas** (aceite/integração/conteúdo).
- Exaustivo: 64 combinações booleanas (aceite × integração ×
  conteúdo × suspensão × demo × ponto) — 0 violação, demo nunca
  promove estado.
- Por tipo (comércio/serviço/repartição/cultura): integração e
  conteúdo recusados sem aceite; aceite sem evidência recusado;
  caminho aceite→integração→conteúdo só então
  conectado→experiência; suspender/revogar voltam a presença.

## Validação

`npm run build` OK (maior chunk do app ~166 kB; world ~161 kB;
three 642 kB bruto/165 kB gzip, aviso conhecido).
`eixo_validate`, `fix_audit`, `refino4`–`refino21_audit` OK,
sem alterar auditoria antiga. Centro Histórico estrito, física,
interiores, orçamento de cena, medidor FPS e carregamento cedo
preservados.

## Pacote exato acumulado 11..21 (48 arquivos)

Os 45 do Refino 20 (`docs/REFINO-20.md`) mais:
`src/presence21.ts`, `tools/refino21_audit.py`,
`docs/REFINO-21.md`. Alterados já no pacote: `index.html`,
`src/main.ts`, `src/style.css`, `docs/REALISMO-ROADMAP.md`.

## Limitações e fonte/autorizações que faltam

Isto é preparação: nenhum ponto está conectado de verdade.
Ativar um ponto real exige, fora desta versão local e por ponto:
(1) aceite registrado de quem responde pelo estabelecimento/
órgão/lugar, com identidade conferida; (2) canal/integração
autorizados por esse responsável (e, p/ repartição, autorização
oficial do órgão); (3) catálogo/serviços/fluxo/visitação
fornecidos e conferidos por ele — preço, horário e contato só
os que ele fornecer/conferir. Também faltam: desenho do fluxo
real de aceite/cadastro (quem confere, onde o registro mora,
revogação), termos/privacidade do atendimento e prova visual do
painel no preview/A56/desktop. Sem isso, presença segue
genérica e desativada, e a demo segue só ensaio local rotulado.
