# Olinda Virtual — Referências visuais reais do Sítio Histórico (dossiê p/ código procedural)

> Método: busca de imagens reais (image-search) + leitura visual direta de 3 fotos
> (Catedral da Sé, Igreja do Carmo, Mercado da Ribeira) e descrições das demais
> (Ladeira da Misericórdia, Quatro Cantos, Rua do Amparo, São Francisco,
> Rosário dos Homens Pretos, vistas do Alto da Sé). Hex = aproximação por
> observação sob sol forte, não amostragem pixel a pixel. Não copiar foto/textura
> protegida: usar só paleta, proporção e padrão procedural.
> Regra-mãe: **nada é cor chapada limpa** — tudo tem desbotado, mancha de umidade,
> variação por casa e sombra quente. Saturação alta só em fachada recém-pintada
> (minoria); a maioria é pastel gasto.

## 1. Paleta das fachadas (casarões geminados, 1–3 pavimentos)

Distribuir por rua sem repetir vizinho igual; pesos sugeridos entre parênteses.
Cada cor com 2 variantes: fresca e desbotada (misturar 15–30% de `#E8E0D0`).

| Família | Fresca | Desbotada | Peso |
|---|---|---|---|
| Amarelo-ocre/mostarda | `#E3A82B` / `#D98E2B` | `#E8C97A` | 18% |
| Azul (céu→turquesa) | `#3E7CB1` / `#2E9CCA` / `#35B5AC` | `#9FC3D8` | 18% |
| Rosa/salmão | `#E58AA5` / `#F0A488` | `#EFC3C0` | 14% |
| Verde (menta→bandeira) | `#5FA86B` / `#2F7D5B` | `#A8C3A0` | 12% |
| Branco cal / creme | `#F4EFE3` | `#E3DAC6` (mancha `#B9AE97`) | 20% |
| Laranja/terracota parede | `#E07B39` | `#D9A07A` | 8% |
| Vermelho tijolo (raro, destaque) | `#B84A39` | `#C0806E` | 5% |
| Lilás/roxo carnaval (raríssimo) | `#8E6BB8` | — | 5% |

- **Moldura/platibanda/cornija**: quase sempre branco cal `#F7F3E8` OU cor
  complementar escura (azul-marinho `#24466B`, verde `#1F5C46`, marrom `#6B4232`)
  sobre parede clara — e o inverso (moldura branca sobre parede saturada).
  Nunca moldura da mesma cor da parede.
- **Rodapé/soco** (0,4–0,9 m): faixa mais escura e suja que a parede —
  cinza-pedra `#8A8378`, marrom `#7A5A44`, ou a cor da moldura escurecida 30%.
  Base com respingo de lama/umidade: gradiente escuro nos 0,3 m inferiores.
- **Platibanda** (ecletismo séc. XIX): parede sobe escondendo o telhado,
  coroa com cornija saliente (filete branco) + às vezes frontãozinho central
  triangular/curvo, urnas/vasos de louça nas pontas e pilastras marcando os
  vãos. Casas mais antigas/coloniais: **beiral aparente** de telha sobre a
  fachada, sem platibanda. Misturar ~50/50 por rua.
- **Pilastras de canto** e faixas entre pavimentos (cinta) na cor da moldura.
- Mancha procedural: ruído vertical escorrido sob cornija/janela
  (cinza-esverdeado `#9AA08E`, alpha 0,08–0,25), descascado revelando
  reboco `#CBBFA5`/tijolo `#A9714F` em 10–20% das casas.

## 2. Esquadrias (o que mais vende o realismo de perto)

- **Vão alto e estreito**: porta 1,0–1,2 × 2,4–3,0 m; janela 0,9–1,1 × 1,8–2,4 m.
  Ritmo regular: 2–5 vãos por pavimento, alinhados verticalmente.
- **Moldura** saliente 0,08–0,15 m em volta do vão, com **verga** reta ou
  arco abatido/pleno (arco mais nas portas térreas e igrejas); soleira/peitoril
  saliente. Bandeira (transom) sobre porta/janela, às vezes com vidro colorido
  ou gradil.
- **Folhas**: madeira pintada — verde-escuro `#1E5B43`, azul `#26547C`,
  marrom `#5C3A28`, vermelho-vinho `#7A2E2E`, branco. Tipos: porta de 2 folhas
  almofadadas; janela de **guilhotina** (2 folhas vidro quadriculado 2×3/3×4,
  vidro escuro azulado `#2A3B42` com reflexo de céu) + **veneziana** externa
  de 2 folhas; ou janela-porta abrindo p/ sacada.
- **Sacada de ferro** (2º pavimento): laje fina saliente 0,35–0,5 m ou só
  gradil rente (balaustrada de ferro), guarda-corpo preto `#1C1C1E` ou
  enferrujado `#5A4034`, barras verticais finas + faixa ornamental; algumas
  sacadas corridas ligando 2–3 vãos. Plantas/vasos em ~20% delas.
- **Gradil térreo**: barras de ferro nas janelas do térreo, preto.
- Número da casa pequeno sobre a porta; placa de ateliê/loja discreta em
  algumas (Rua do Amparo = ateliês); ar-condicionado de janela ocasional
  (não exagerar).

## 3. Telhados

- **Telha de barro canal/capa-e-bica**: vermelho-terracota variando por casa e
  por fileira: base `#B4552F`, clara `#C96F3E`, escura/envelhecida `#8F3F26`,
  musgo raro `#6E6B4A`. Fileiras longitudinais com sombra entre canais —
  textura procedural: listras verticais (sentido da água) + jitter de cor por
  telha + fileira de cumeeira mais clara.
- Inclinação ~25–35% (14–20°); **2 águas** predominante (cumeeira paralela à
  rua), 4 águas em casarões de esquina/platibanda. Beiral saliente 0,4–0,8 m
  com sombra dura sobre a fachada quando aparente.
- Vista de cima (ladeira/Alto da Sé): mar de telhados terracota entremeado de
  copa verde — telhado é a cor dominante do panorama, não a fachada.

## 4. Igrejas (brancas, torre sineira, frontão, cruz)

Padrão comum: parede **branco cal gasto** `#F2EDDF` com mancha cinza-esverdeada
escorrida, cantos/pilastras/cornijas em **pedra arenito amarelo-ocre**
`#C9A35C`→`#B98A45` (Sé e Carmo bem marcados) ou branco; porta de madeira
escura/vermelha; telha de barro atrás do frontão.

- **Catedral da Sé (Alto da Sé)**: fachada branca com molduras/pilastras
  amarelo-ocre, 2 torres sineiras quadradas com sineira em arco, coruchéu
  piramidal cinza-pedra `#9AA0A2` manchado + pináculos nos cantos; frontão
  triangular simples com óculo redondo; portal central em arco com colunas,
  portas **vermelho-vinho** `#8E2434`; adro elevado de pedra escura cercado de
  mureta branca com pilares/bolas; palmeira imperial ao lado; atrás, mar.
- **Igreja do Carmo**: 2 torres com cúpula bulbosa branca manchada + pináculos
  amarelos; frontão curvo barroco (volutas) com cruz de pedra no topo e nicho
  central com imagem; 3 janelas do coro com moldura ornamentada; portal em
  arco com colunas, porta madeira escura `#3E2C22`; sino bronze esverdeado
  `#4E6B5A` visível numa torre; gramado e escadaria de pedra na frente,
  coqueiros em volta, mar ao fundo.
- **São Francisco (convento)**: 1 torre sineira lateral com cúpula; frontão
  barroco com volutas, cruz e nicho; 3 portas em arco **verde-escuras**
  `#1F5C46`, janelas do coro com veneziana verde; corpo do convento de 2
  pavimentos grudado ao lado, janelas regulares verdes; cercado de árvores.
- **Rosário dos Homens Pretos**: 1 torre sineira lateral; frontão curvo com
  cruz e pináculos; térreo com **arcada** (3–4 arcos = galilé/portaria) com
  gradil; janelas altas com veneziana verde e sacadinha de ferro; branco bem
  manchado/desgastado — a mais "gasta" das quatro.
- Detalhes procedurais que bastam: frontão = extrusão de perfil curvo
  (voluta simplificada) ou triangular; cruz fina de pedra no topo; pináculo =
  cone pequeno sobre cubo nos cantos da torre/frontão; sineira = arco escuro
  recuado + sino (cone truncado) bronze; óculo/nicho central.

## 5. Mercado da Ribeira

Edifício térreo em U, branco gasto, **frontão triangular largo pintado com
figuras de carnaval** (não copiar as figuras: silhuetas coloridas genéricas de
foliões/estandartes em cores primárias bastam), varanda coberta com
**colunata branca** (colunas redondas) e bancas de artesanato coloridas
embaixo (redes, tecidos, sombrinhas de frevo multicoloridas), plataforma/
calçada elevada vermelha `#A63D2E` na frente, casarão azul+branco com sacada
de ferro colado ao lado.

## 6. Chão: paralelepípedo, calçada, ladeira

- **Paralelepípedo** (ruas do sítio): pedra cinza-azulada escura variando
  `#4E5157`–`#6B6E73`, algumas marrons `#6E6257`; blocos retangulares
  ~0,12×0,22 m assentados em fileiras (não espinha de peixe), topo arredondado
  irregular, **rejunte de terra/areia escura** `#3A3733` bem marcado; brilho
  especular baixo e irregular (pedra polida pelo uso no centro da rua).
  Textura procedural: grade com jitter de posição/cor/rotação por bloco +
  normal/bump forte — a irregularidade é a assinatura.
- **Calçada**: estreita (0,8–1,5 m), cimento gasto `#A79E8E` ou pedra/
  tijoleira avermelhada `#9C6B52` (frente do Mercado), com remendos, mato nas
  juntas e degraus acompanhando a ladeira; **meio-fio** pedra/concreto
  `#8E887C`, às vezes pintado de branco/amarelo gasto só em esquina.
- **Ladeiras**: inclinação forte e **curva** (rua não é reta: segue a encosta,
  casarões escalonados — cada casa com piso em nível diferente, degrau na
  porta); cruzamentos irregulares (Quatro Cantos = 4 esquinas de casarões
  coloridos, um por cor, poste e fios no meio).
- Adros/praças: laje de pedra escura `#55565A` em placas grandes (Sé),
  mureta branca, escadaria de pedra.

## 7. Luz, céu, mar, névoa

- **Sol quente lateral** (manhã/tarde): luz direcional quente `#FFF1D6`,
  intensidade alta, sombras curtas, duras e azuladas (`#5A6B7D` no ambiente/
  hemisfério: céu `#BFE3F2` / chão `#8A7A63`). Fachada no sol estoura p/ quase
  branco; fachada na sombra fica saturada — é esse contraste que dá a foto.
- **Céu litoral**: gradiente azul vivo no zênite `#3E8FC9` → pálido no
  horizonte `#CFEAF2`, nuvens cúmulos brancas esparsas e achatadas.
- **Mar** (leste, visto do Alto da Sé/Carmo): turquesa raso `#3FB3B0` perto da
  costa → azul profundo `#1E6FA8`/`#155E96` no horizonte, faixa de areia clara
  e quebra-mar de pedra escura; brilho especular do sol na água.
- **Recife ao fundo** (sul, do Alto da Sé): skyline de torres altas
  cinza-azuladas dessaturadas `#9FB4C2`, bem longe, levemente enevoada —
  silhueta simples basta; contraste colonial baixo × torre moderna é o cartão
  postal.
- **Névoa**: quase zero no sítio (ar limpo de litoral); só leve haze azulado
  `#C7DEE8` na distância (Recife/horizonte). Fog denso = errado aqui.

## 8. Vegetação e mobiliário urbano

- **Árvores**: copa tropical densa verde-escura `#2E5D33`–`#4A7A3A` entre/
  atrás dos casarões (quintais arborizados são metade do panorama);
  **coqueiros/palmeiras** altos de tronco fino cinza `#9A938A` e copa em leque
  (Sé, Carmo, fundo de quintal); bougainvillea rosa/magenta `#C94F7C`
  escorrendo de muro/varanda; grama verde-viva nos adros.
- **Postes e fios**: poste de concreto cinza `#8E8E8A` (ou madeira escura) com
  **emaranhado de fios pretos** cruzando a rua em catenária — presença forte
  nas fotos reais (Quatro Cantos, Amparo); luminária de braço simples.
  Fio é feio-realista: incluir, mas com moderação p/ não poluir.
- **Placas**: placa de rua pequena azul/branca na esquina, placa turística
  marrom, sinal de trânsito redondo ocasional; cones/bancas/guarda-sóis
  coloridos no Alto da Sé e Mercado (barracas de tapioca: toldo azul/verde).
- Carros estacionados na calçada/rua estreita existem, mas p/ o jogo bastam
  poucos e genéricos — o foco é casario+igreja+mar.

## 9. Checklist rápido de aplicação (ordem de impacto)

1. Fachada = parede pastel gasta + moldura branca/complementar + rodapé escuro
   + platibanda OU beiral; vizinho nunca igual.
2. Vão alto com moldura saliente, veneziana/guilhotina colorida, sacada de
   ferro preta no 2º pavimento.
3. Telhado terracota com fileira/canal e variação por telha; domina a vista
   de cima.
4. Igreja branca manchada + pedra ocre + frontão curvo/triangular + cruz +
   torre sineira com pináculos; Sé = 2 torres + porta vermelha + óculo.
5. Paralelepípedo cinza escuro irregular com rejunte escuro; calçada estreita
   gasta; rua curva em ladeira com casas escalonadas.
6. Sol quente lateral, sombra azulada dura, céu azul vivo, mar turquesa→azul,
   Recife enevoado ao fundo, haze só na distância.
7. Copa verde densa + coqueiros entre casarões; postes com fios; bougainvillea.

## Fontes consultadas (fotos/páginas)

- Catedral da Sé / Alto da Sé: https://emalgumlugardomundo.com.br/o-que-fazer-em-olinda/
- Alto da Sé (aérea, barracas, Recife ao fundo): https://imperiodasmilhas.com/o-que-fazer-em-olinda/
- Ladeira da Misericórdia (casarões): https://www.pulsarimagens.com.br/foto/foto?assunto=Vista de cima da Ladeira da Misericórdia - centro histórico&procurar=Ladeira Misericórdia&codigo-imagem=08IS419&codigo=570846
- Quatro Cantos: https://www.livetheworld.com/activities/brazil/quatro-cantos-olinda
- Rua do Amparo / azulejos: https://www.pulsarimagens.com.br/foto/foto?assunto=Painel de azulejos portugueses ilustrando a vida de Santa Isabel na Igreja da Misericórdia&procurar=portugueses&codigo-imagem=08IS359&codigo=570672
- Mercado da Ribeira: https://classeturista.com/pt/brasil/olinda/roteiro-olinda-1-dia/ e https://viajantecomum.com/o-que-fazer-em-olinda-roteiro-de-um-dia/
- Igreja do Carmo: https://bahia.ws/fr/igreja-do-carmo-de-olinda/
- Convento São Francisco: https://www.pulsarimagens.com.br/foto/foto?procurar=igreja nossa senhora das neves&codigo-imagem=30JPR601&codigo=302978 (resultado de imagem do convento)
- Rosário dos Homens Pretos: https://www.historiadobrasil.net/brasil_colonial/irmandades_leigas.htm
- Vista Alto da Sé → mar/Recife: https://www.segueviagem.com.br/viagem/descubra-o-que-fazer-em-olinda-em-1-dia-com-uma-programacao-inesquecivel/ e https://correresmidestino.com/here-is-olinda-boa-viagems-stunning-antithesis/
- Fachadas/sacadas detalhe: https://guia.melhoresdestinos.com.br/olinda.html
- Contexto histórico/material (cal, platibanda, ecletismo): https://journals.openedition.org/cidades/3874 e https://latinoamerica.unam.mx/index.php/latino/article/download/57294/50959/164250
