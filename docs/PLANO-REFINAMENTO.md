# Plano de refinamento — Olinda Virtual

> Objetivo: sair do "mapa 3D reconhecível" (v0.2.0) para uma cidade que
> pareça Olinda de verdade na rua, sem perder o que nos diferencia:
> **comércio e serviços reais, no navegador e no celular, sem download,
> 100% Free**. Este plano registra o diagnóstico honesto, a referência
> (Verdadeiro Rio de Janeiro), as decisões de tecnologia e de fontes de
> dados, e as fases com entregáveis e critérios de aceite visuais.
>
> Regra que vale para todas as fases: nada é dado como pronto sem
> captura de tela comparada com a referência real (desktop e celular),
> com as divergências declaradas. Trabalho novo nasce na `develop`
> (teste na Netlify) e só sobe para a `main` (Cloudflare Pages: https://br-virtual.pages.dev) com aprovação.

## 1. Diagnóstico: onde estamos e o que falta

O que já é real hoje (v0.2.0):

- Traçado das ruas, plantas dos 7.222 prédios, áreas e 189 pontos
  nomeados vêm do OpenStreetMap, em escala 1:1.
- O relevo é real (elevação SRTM/Terrain Tiles): as ladeiras existem e
  têm a altura certa, ainda que suavizadas (resolução ~30 m).
- Casarões coloniais e igrejas com torres sobre as plantas reais,
  joystick no celular, busca, minimapa e pontos de referência.

O que ainda está longe do desejado, em ordem de impacto visual:

1. **A rua não parece rua**: piso liso de uma cor só, sem
   paralelepípedo, sem calçada, sem meio-fio, sem faixa, sem poste.
   É o primeiro plano de quem anda — e hoje é o elemento mais pobre.
2. **Árvores são cones verdes** e não há mobiliário urbano (postes,
   bancos, placas).
3. **Luz chapada**: céu de cor única, sombra cobrindo o mapa inteiro
   (borrada de perto) em vez de sombra nítida ao redor do jogador.
4. **Altura e cor de cada prédio são estimadas** pelo padrão colonial,
   não medidas: um casarão de 2 andares pode estar com 1 ou 3, e a cor
   da fachada é sorteada da paleta, não a cor real daquela casa.
5. **Não dá para encostar em nada**: sem colisão, sem entrar em loja,
   sem interior.
6. **Cidade vazia**: sem pessoas, sem carros, sem som, sem noite.
7. **Só o Sítio Histórico e entorno**: falta o resto de Olinda, e o
   mundo inteiro carregado de uma vez não escala para a cidade toda.

## 2. Referência: como o Verdadeiro Rio de Janeiro é feito

Pesquisa feita em 21/12/2026 sobre o projeto `@verdadeirorj_vrj`
(Verdadeiro Rio de Janeiro), que o responsável apontou como inspiração:

- **Motor**: Unreal Engine 5 (Nanite para geometria densa, Lumen para
  iluminação global), publicado na plataforma Helix (Steam). Começou
  como mod de GTA V/FiveM e migrou.
- **Dados**: base pública do Instituto Pereira Passos (IPP), incluindo
  **nuvem de pontos 3D/LiDAR de 2019** da cidade — é isso que dá a
  altura e a forma reais de cada prédio, não modelagem manual.
- **Assets modulares**: postes, calçadas e fachadas reutilizáveis
  combinados com peças únicas dos marcos; ninguém modela casa por casa.
- **Equipe e ritmo**: ~15 pessoas; cerca de 6 meses por bairro com
  10 pessoas. Ou seja: mesmo com LiDAR e Unreal, fidelidade leva tempo
  e equipe — o plano abaixo assume isso e prioriza impacto por esforço.

## 3. Ferramentas deles × nossas, e a decisão de stack

| Camada | Verdadeiro RJ | Olinda Virtual (decisão) |
|---|---|---|
| Motor 3D | Unreal Engine 5 (Nanite/Lumen) | **Three.js** no navegador |
| Distribuição | Download (Helix/Steam), PC gamer | **Link**: abre no celular, sem instalar |
| Dados da cidade | IPP + LiDAR 2019 (Rio) | **OSM + PE3D** (LiDAR de Pernambuco) |
| Geometria | Nanite (bilhões de triângulos) | Instancing + geometria fundida + LOD |
| Iluminação | Lumen (global, tempo real) | Sol direcional com sombra local, céu gradiente, tone mapping ACES; iluminação global assada (bake) no futuro |
| Texturas | PBR fotográficas/modulares | Procedurais (canvas) agora; PBR por levantamento depois |
| Equipe/custo | ~15 pessoas, meses por bairro | 1 responsável + agentes, **100% Free** |
| Diferencial | Roleplay/gameplay | **Comércio e serviços reais** (Pix, parceiros) |

**Decisão: não migrar para Unreal agora.** O nosso produto não é um
jogo para baixar; é uma cidade-serviço que precisa abrir em qualquer
celular a partir de um link (é assim que um cliente entra numa loja).
Unreal/Helix fecharia essa porta e exigiria equipe e orçamento que o
projeto não tem hoje. O equivalente web do que eles fazem é: dados
LiDAR reais (PE3D, ver §4), assets modulares instanciados, texturas
procedurais/PBR, sombras locais nítidas e, quando a cidade crescer,
streaming por tiles com LOD. Se um dia houver investidor e equipe, a
base de dados (plantas, alturas, fachadas levantadas) é reaproveitável
em qualquer motor — o investimento em dados não se perde.

## 4. Fontes de dados: o que pode e o que não pode

| Fonte | Uso | Licença/custo |
|---|---|---|
| **OpenStreetMap** | Ruas, plantas, áreas, pontos (base atual) | ODbL, atribuição visível |
| **PE3D** — Pernambuco Tridimensional (`pe3d.pe.gov.br`) | **LiDAR de todo o estado**: MDT/MDS com resolução de 1 m, ortofotos; cidades principais em 1:1.000. `MDS − MDT` = **altura real de cada prédio** | Acesso livre com **cadastro gratuito** |
| **Mapillary** | Imagens de rua (CC BY-SA) como **referência** para cor de fachada, placa, mobiliário, rua a rua | CC BY-SA, atribuição |
| **Wikimedia Commons / IPHAN** | Fotos e fichas dos marcos tombados (igrejas, casarões) | Variável por arquivo; conferir |
| **Fotos próprias** | Levantamento de campo do responsável (cor exata, fachada, interior de parceiro) | Própria |
| **Google Maps / Street View / 3D Tiles** | **Não usar como fonte de dados** | Ver abaixo |

**Google Maps fica fora, e o motivo é licença, não preferência:** os
termos do Google proíbem copiar imagens, geometria 3D e Street View
para dentro de outro produto; os Photorealistic 3D Tiles são uma API
paga, com custo por uso incompatível com o 100% Free e com o modelo de
cidade própria. Usar o Google Maps como *consulta visual* (olhar um
endereço, conferir um nome) é legítimo; extrair dele a cidade, não.
O equivalente livre e até melhor para nós é o **PE3D**: é o "IPP de
Pernambuco" — LiDAR oficial do estado inteiro, gratuito.

> **Cadastro feito pelo responsável em 21/12/2026** e acervo de
> Olinda + entorno baixado (ver Fase 2). Login salvo no cofre seguro
> para downloads futuros de outras cidades/estados.

## 5. Fases

### Fase 1 — A rua de verdade (executada nesta entrega)

- Paralelepípedo procedural no núcleo histórico; asfalto fora dele;
  piso de pedra nos caminhos de pedestres. Textura repete por
  distância real, acompanhando a ladeira.
- **Calçadas dos dois lados** com meio-fio (elevadas ~12 cm), textura
  de pedra/concreto com juntas.
- Faixa central tracejada e **faixas de pedestres** só nas vias
  maiores fora do núcleo, onde elas existem de verdade.
- **Árvores de verdade**: tronco + copa em esferas com variação de
  cor/escala (instanciadas); **palmeiras** na orla e nas áreas baixas
  perto do mar. Fim dos cones.
- **Postes de iluminação** ao longo das ruas (espaçamento ~45 m,
  alternando lados), com braço, luminária e fios entre postes do
  mesmo lado.
- **Luz**: céu em gradiente com brilho do sol, névoa leve, tone
  mapping ACES e **sombra nítida só ao redor da câmera** (o mapa de
  sombra acompanha o jogador), em vez de sombra borrada no mapa todo.
- Critério de aceite: capturas desktop e celular nos Quatro Cantos e
  numa rua do núcleo (Rua do Amparo/Prudente de Morais) mostrando
  paralelepípedo, calçada com meio-fio, postes e árvores; build verde;
  busca/minimapa/joystick/deep-links intactos; triângulos e draw calls
  medidos e declarados.

### Fase 2 — Altura e cor reais, rua a rua

> **Status em 22/12/2026 — altura e terreno reais concluídos.** O
> responsável fez o cadastro no PE3D e o acervo de **Olinda inteira +
> entorno** foi baixado (29 quadrículas/folhas MDE+MDT, LiDAR 1 m;
> inventário em `docs/FONTES_DE_DADOS.md`). O pipeline virou mosaico
> preguiçoso de folhas (`tools/pe3d_heights.py`): **6.633 dos 7.222
> prédios (91,8%) com altura medida** (`hSrc: "pe3d"`; mediana 5,9 m;
> Carmo 20,2 m, Misericórdia 18,4 m, Sé 17,3 m, São Bento 15,8 m,
> São Francisco 13,9 m) e **terreno vindo do MDT** em 85,9% da grade
> (SRTM só no mar/bordas). Os 589 prédios restantes seguem estimados
> por falta de retorno válido do LiDAR na planta, não por falta de
> download. **O que falta da Fase 2 é o levantamento de cor/fachada**
> rua a rua (itens abaixo), que é trabalho de referência fotográfica,
> não de dado LiDAR.

- ~~Baixar MDT/MDS do PE3D e derivar a altura medida de cada prédio~~
  **feito** (ver status acima); onde o LiDAR falhar, a estimativa é
  mantida e marcada como estimada (ausência de `hSrc`).
- Levantamento de fachada por rua — começando por **Quatro Cantos,
  Rua do Amparo e Prudente de Morais** — usando Mapillary, Wikimedia/
  IPHAN e fotos próprias: cor real, número de andares, portas/janelas
  da frente. Guardar como dado por imóvel (não como textura única),
  para escalar rua a rua.
- Marcos modelados com mais fidelidade (Sé, Carmo, São Bento, Quatro
  Cantos) a partir de foto de referência licenciada.
- Critério de aceite: nas três ruas iniciais, altura e cor conferem
  com a foto de referência lado a lado; divergências listadas imóvel a
  imóvel quando houver.

### Fase 3 — Entrar na cidade ✅ (na `develop`, aguardando aprovação)

- **Avatar em terceira pessoa** com braços/pernas animados
  proceduralmente, nasce nos Quatro Cantos; câmera segue atrás
  (arrastar gira, roda/pinça aproxima, encurta se houver prédio no
  caminho). Modo voar mantido (`F`/botão) para vista de cima.
- **Controles**: WASD/setas relativo à câmera, `Shift` corre,
  `Espaço` pula com gravidade sobre o terreno MDT (ladeiras),
  `E` interage. Celular: joystick + botões Entrar/Pular/Correr.
- **Colisão** círculo × planta real dos 7.222 prédios (grade
  espacial, desliza na parede) e limite do recorte.
- **Entrar nos prédios**: landmarks e POIs nomeados de
  comércio/serviço têm porta na fachada voltada para a rua, placa
  com o nome real ao aproximar e **interior gerado sob demanda**
  dentro da planta real (loja, restaurante/bar, igreja, mercado ou
  genérico: piso, paredes, teto, balcão/prateleiras/mesas/bancos,
  luz interna). Sair pela mesma porta. Prédio sem POI continua
  fechado, com colisão total.
- **Veículo dirigível**: hatch estacionado perto dos Quatro Cantos
  (marcado no minimapa e com placa), entrar/sair com `E`,
  acelerar/frear/ré, direção proporcional à velocidade, rodas que
  giram/viram, inclinação na ladeira, colisão com prédios,
  câmera atrás e velocímetro no HUD.
- Placas e nomes reais **só de comércios parceiros autorizados**
  quando houver comércio de verdade; por ora a placa usa o nome
  público do POI do OpenStreetMap, sem marca/logotipo.
- Critério de aceite: andar dos Quatro Cantos até uma loja,
  entrar, ver prateleiras e sair, sem atravessar parede, no
  celular; e dirigir pelas ruas sem atravessar prédio.

### Refinamento visual e de alinhamento (22/12/2026, na `develop`)

Feedback do responsável após a Fase 3: "muitas coisas ainda estão
distorcidas e ruas não estão alinhadas com a realidade e o visual
está como desenho, quero visual real" (avatar/carro novos aguardam
aprovação de conceito e não foram mexidos).

Diagnóstico medido sobre os dados reais (amostragem a cada 3 m):

| Métrica | Antes | Depois |
|---|---|---|
| Pontos de calçada dentro de planta | 5,3% (meio) / 7,1% (borda) | **0%** |
| Borda de pista dentro de planta | 3,5% | **0,37%** (mínimo de 0,9 m onde a fachada encosta no eixo) |
| Prédios flutuando >0,5 m na ladeira | 225 | **1** (clamp de fundação de 7 m) |
| Borda de rua fora do terreno >0,34 m | 6,8% | **0%** |

Correções: largura de pista/calçada por lado limitada pela
distância real até a fachada (raios contra as plantas OSM a cada
vértice; calçada some onde o vão é <0,45 m — 4.189 amostras de
lado), fita subdividida a cada ≤6 m, prioridade de altura nos
cruzamentos, fundação/saia de pedra até o terreno mínimo da planta,
postes e árvores fora de planta. Realismo dentro do teto web/
celular/Free: texturas procedurais com bump (reboco com manchas e
escorridos, telha peça a peça, paralelepípedo irregular, asfalto
trincado, concreto com juntas, grão de terreno), paleta colonial
dessaturada, vidro escuro, oclusão de contato na base, copas
irregulares, sol/hemisfério/névoa/céu recalibrados. O que continua
não-fotorrealista e por quê: cor de fachada ainda é paleta (não a
cor real imóvel a imóvel — levantamento fotográfico da Fase 2),
sem iluminação global (Lumen é Unreal/PC), geometria é extrusão da
planta (sem sacadas, gradis, fiação detalhada) e o terreno é grade
de ~14 m do MDT.

### Fase 4 antecipada — pontos completos e atendente virtual (22/12/2026, na `develop`)

Pedido do responsável após aprovar os conceitos de avatar/carro:
colocar todos os pontos comerciais e públicos para contato e
ativação futura, com atendente virtual (IA ou humano em home
office). Entregue: 239 pontos (189 → 239; grupos e contato público
do OSM no README), registro `data/partners.json` + fluxo em
`docs/PARCEIROS.md`, pinos por grupo com legenda, 189 interiores
com atendente no balcão e painel do ponto, avatar/carro novos dos
conceitos aprovados. A "cidade viva" abaixo continua pendente.

### Fase 4 — Cidade viva

- NPCs simples andando pelas calçadas; carros estacionados e
  circulando nas vias maiores (mão correta pelo traçado OSM).
- Sons ambiente (mar, sino, rua) com licença livre; **ciclo
  dia/noite** com postes acendendo.
- Eventos: Carnaval virtual de Olinda (bonecos gigantes, frevo),
  calendário cultural real.
- Critério de aceite: 5 minutos andando sem a cidade parecer vazia;
  FPS estável no celular do responsável.

### Fase 5 — Gente e comércio de verdade

- **Multijogador**: presença, chat, encontrar amigos num ponto real.
- **Painel do parceiro**: catálogo, preços, estoque, horários e
  pedidos sem o comerciante saber 3D.
- **Pix** de verdade com retirada/entrega; ingressos de
  teatro/show; verificação de idade onde a lei exige (álcool).
- Critério de aceite: compra real de ponta a ponta com um parceiro
  piloto, do avatar na loja ao Pix confirmado.

### Fase 6 — Olinda inteira (e além)

- Expandir o recorte para **Olinda inteira** com **streaming por
  tiles e LOD**: só o entorno do jogador em detalhe, o resto
  simplificado — é o que permite a cidade crescer sem o celular
  travar. Depois Recife/região metropolitana, Pernambuco e capitais,
  na ordem já registrada no README.
- Critério de aceite: atravessar Olinda de ponta a ponta no celular
  sem tela de carregamento e sem queda brusca de FPS.

## 6. Riscos e limites (honestos)

- **Performance no celular é o teto de tudo.** Cada fase precisa
  medir triângulos/draw calls e testar no aparelho real. Instancing,
  geometria fundida e sombra local são obrigatórios, não opcionais.
- **Licenças**: OSM é ODbL (atribuição + share-alike da base
  derivada); Mapillary é CC BY-SA; foto de terceiro só com licença
  compatível; PE3D exige cadastro e os termos do portal devem ser
  relidos antes do uso comercial.
- **Marcas**: fachada, logo e nome de comércio real só com parceria/
  autorização. Sem isso, genérico.
- **Dado real tem buraco**: OSM pode estar desatualizado, LiDAR tem
  ruído (árvore vira "prédio" se não filtrar), e interior de imóvel
  não existe em nenhuma base pública — interior é modelado/parceiro.
- **Fidelidade total leva tempo**, como mostra a referência (meses
  por bairro com equipe). A estratégia aqui é impacto visual primeiro
  (rua, luz, árvore, poste), dado medido depois (PE3D), vida e
  comércio em seguida — nunca prometer "igual ao real" antes da
  captura comparada provar.
