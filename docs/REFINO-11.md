# Refino 11 — jogável cedo, feedback sempre, bordas sem penhasco

Base: Refinos 9+10 deployados no preview (commit `5bfbbec`) e
prova desktop de 26/12/2026. Trabalho local, sem
push/deploy/merge e sem tocar `main`/produção. Aguardando palavra
do dono para o próximo preview.

## Carregamento (1ª visita ~10 min, recarga 2–3 min)

Causas encontradas e corrigidas:

- **Downloads em fila**: base, depois camada 1, depois camada 2,
  cada uma esperando a anterior. Agora base + expansões +
  relevos baixam **em paralelo** desde o primeiro instante (a
  fusão continua na ordem antiga) e o `index.html` faz
  **preload** dos dados junto do JS.
- **Parse quadrático**: o JSON era concatenado string a string a
  cada chunk de rede — O(n²) nos arquivos de vários MB. Agora
  chunks em array + decode único no fim.
- **Mapa inteiro antes de jogar**: todas as ruas, impostores até
  1,9 km, vegetação, postes e mobiliário bloqueavam a abertura.
  Agora só o **núcleo do entorno do spawn** bloqueia (ruas/
  vegetação/postes/mobiliário perto, impostor até 950 m desktop /
  750 m celular); o resto entra por **fila de segundo plano
  priorizada por distância**, em fatias de 3–5 ms por frame.
  Nada some do mapa — só chega depois, perto primeiro.
- **Reindexação repetida**: cada lote de ruas/vegetação/postes/
  mobiliário reconstruía a grade espacial de todos os prédios e
  vias. Grades agora são **cacheadas** por identidade do array.
- **Custo fixo por atualização**: minimapa redesenhava mar +
  todas as vias + todos os pinos a cada 350 ms e a rua mais
  próxima varria todos os segmentos nomeados. Minimapa ganhou
  **camada estática em cache** (só marcadores por atualização) e
  a rua usa **grade espacial**. Na vista aérea afastada o
  orçamento de construção por frame cai (impostor basta).
- **Banner finito**: "Entorno carregando em segundo plano…", sem
  contagem subindo, some ao concluir ou em 25 s — não persiste
  mais em "100% pronto". Contagem do HUD atualiza uma vez só,
  quando os derivados fecham.
- Cache: HTTP padrão com revalidação (arquivo de dados sem hash
  no nome não pode ficar preso em cache velho após deploy);
  prioridade alta no fetch do mapa. Sem service worker.

Sem FPS/heap inventados: o ganho real de tempo só preview +
aparelho medem.

## Entrar fora da zona (E no desktop sem resposta)

O feedback dependia de ler `#prompt`/`#car-chip` do DOM e sumia
quando o prompt estava visível mas a ação não acontecia. Agora o
próprio `interact()` responde sempre: fora da zona, guia com
**distância e direção do alvo mais perto** (porta ou carro);
dentro de prédio longe da porta, quanto falta; na vista aérea,
como descer. Vale para tecla E e botão, com dedupe. Select do
painel não segura mais o teclado (blur ao trocar + E ignorado
com foco em campo).

## Sombra do avatar à tarde

Qualidade mínima não apaga mais a sombra; snap da caixa de
sombra de 16 m → 4 m (a grade grossa fazia a sombra pular/sumir
ao cruzar célula); viés acompanha a elevação do sol (sol baixo
descolava a sombra do pé); blob de contato assentado na
superfície desenhada todo frame, com opacidade reforçada à
tarde e renderOrder/polygonOffset para não sumir sob faixa/
calçada.

## Rótulos, atalhos e painel

- Rótulo medido de verdade (`getBoundingClientRect`) + folga de
  14 px na colisão: nome longo como "Igreja de Nossa Senhora
  dos Milagres" não vaza mais para trás do painel; retângulos
  do HUD com respiro maior e invalidação ao abrir/fechar painel.
- Fileira de atalhos indica rolagem: desbotamento só na borda
  que ainda tem conteúdo (classes por scroll/resize).
- Painel com scrollbar visível e dica fixa "Role para ver
  mais ↓" enquanto houver conteúdo abaixo ("Como jogar" não
  corta mais em silêncio).

## Vista aérea: penhascos norte/oeste e massa verde no mar

- **Saia do terreno**: o perfil antigo mantinha ~93% da altura
  a 190 m da borda — platô verde suspenso terminando em
  penhasco/slab. Descida **exponencial** (27% a 70 m, 58% a
  190 m, 85% a 420 m) com anéis mais densos perto da borda e
  cor de encosta (mata escura + terra/rocha em manchas).
- **Disco distante**: leste/sudeste fora do bbox agora é leito
  do mar azul-esverdeado escuro, não terra verde; canal do
  disco com ruído isotrópico (o anisotrópico desenhava faixas
  horizontais dentro do mar).
- **Mar**: dentro do bbox a profundidade real manda até 60 m
  da borda (antes a mistura de ±300 m diluía o mar na borda
  leste/sudeste e o disco verde aparecia através da água).
- Slab branco ao sul segue corrigido (Refino 10 preservado);
  fora do recorte continua entorno genérico declarado, sem
  geografia inventada.

## Spawn e câmera (Campo Grande, Aflitos, Encruzilhada)

Pouso de atalho/teleporte pontuado: candidatos nos dois lados
das vias próximas vencem por estar **fora da pista**, largura
de calçada, **folga livre de prédio/laje** ao redor (anéis de
1,2/2,2 m) e distância ao ponto. Centroide na pista não pousa
mais no ponto (Campo Grande no meio da rua), calçada estreita
espremida perde para a com folga (Aflitos) e laje saliente
entra na conta de folga (Encruzilhada). Câmera nasce de frente
para o ponto com pitch contido e gira em torno do avatar até
achar distância livre, sem ficar alta.

## Validação e arquivos

`npm run build` passou (aviso conhecido do vendor Three
>500 kB). Auditorias `eixo_validate`, `fix_audit` e
`refino4`–`refino11_audit` passaram. Medições da nova
auditoria: descida da saia 27%/58%/85% a 70/190/420 m; banner
finito; núcleo de boot com impostor até 950/750 m.

Pacote exato Refino 11 para o próximo preview autorizado:
`index.html`, `src/main.ts`, `src/gameplay.ts`,
`src/streets.ts`, `src/style.css`, `tools/refino11_audit.py`,
`docs/REFINO-11.md`, `docs/REALISMO-ROADMAP.md`.

## Limitações

Mundo completo/GLBs não abrem localmente neste ambiente; tempo
real de carga, sombra à tarde, bordas da vista aérea e spawns
só preview + A56/desktop provam. FPS/heap não medidos nem
inventados. Rótulos por zoom, barra compacta, noite e telhados
preservados; base livre mantida, nenhum dado novo.
