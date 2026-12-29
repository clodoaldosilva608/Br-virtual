# Marcos e fachadas bairro por bairro — inventário da próxima rodada

Preparado em 26/12/2026 somente a partir dos dados locais em
`public/data/recife-eixo-encruzilhada-arruda.json`,
`public/data/tiles-eixo-manifest.json`, dos nove chunks
`public/data/derivados-eixo-*.json` e dos documentos locais do eixo,
do corredor e do Sítio Histórico. Nenhum código, dado do jogo ou job
foi alterado por este inventário.

Regras: OSM com atribuição ODbL; PE3D com citação ao Governo de
Pernambuco e à Secretaria de Desenvolvimento Econômico; Mapillary
CC BY-SA ou fotos próprias para referência; Google nunca como dado,
imagem, geometria ou textura; nenhuma marca, logotipo ou fachada
comercial identificável entra no mundo. Nome real de POI neste
documento serve para localizar o levantamento; no jogo, comércio e
serviço privado viram volume/cor genéricos, sem placa da marca.

## Como ler este inventário

- **Verificado (V):** contagem ou campo lido diretamente dos arquivos
  locais nesta preparação.
- **Inferido (I):** agrupamento operacional calculado aqui. O principal
  é “bairro mais próximo”: cada prédio/POI/área foi atribuído ao
  `landmark` de bairro mais perto do seu centroide/ponto. Isso **não**
  é limite oficial de bairro e distorce bordas — por exemplo, Torreão
  absorve grande faixa leste e Bomba do Hemetério/Fundão ficam com
  zero prédios OSM atribuídos, embora tenham POIs, áreas e vias.
  Use as contagens por bairro para ordenar trabalho, não como cadastro
  oficial.
- **Ausente (A):** não existe nos arquivos locais disponíveis. Os
  arquivos-base `olinda-sitio-historico.json` e
  `olinda-orla-salgadinho.json` continuam ausentes neste ambiente;
  marcos do Sítio Histórico/Salgadinho abaixo são **relatados nos docs
  locais**, não reverificados em dado local.
- Comprimento de via por bairro é soma dos trechos atribuídos pelo
  ponto médio ao landmark mais próximo; serve para roteiro de coleta,
  não para medir a rua oficial inteira.

## Base verificada

| Item | Valor verificado |
|---|---:|
| Bbox completo | lat -8.048..-8.004, lon -34.905..-34.838 |
| Camada do eixo | faixa oeste lon -34.905..-34.878 |
| Prédios OSM | 10.313 |
| Altura PE3D / estimada | 10.164 (98,6%) / 149 |
| Vias / trechos nomeados | 3.045 / 2.262 |
| Áreas | 370 |
| POIs nomeados | 524 |
| Landmarks de bairro | 21 |
| Tiles de 256 m com objeto | 253 |
| Derivados nDSM | 32.633 em 9 chunks |
| Terreno | grade 569×375, 213.375 alturas, 32.599 nodata |

POIs por grupo: comércio 164, público 104, alimentação 83, lazer 72,
saúde 66, cultura/turismo 14, religião 10, serviços 8, hospedagem 3.
Categorias mais frequentes: escola 76, praça/parque 59, restaurante
45, clínica 25, farmácia 22, supermercado 18, hospital 16, posto 15,
loja de roupa 14, café 12, fast-food 11, banco 10 e local de culto 10.

Tipos de prédio OSM: `yes` 9.948 (96,5%), apartamentos 95, casa 75,
hospital 45, residencial 40, varejo 24, escola 22, cobertura 19,
estacionamento 12 e os demais tipos somam 33. Conclusão prática: a
planta e a altura são fortes; **uso, cor, ritmo de vãos, varanda,
grade, telhado e estado da fachada quase não estão no dado**. É essa
a lacuna central para “extremamente realista”.

Áreas: parque 112, piscina 62, residencial 63, campo/quadra 44,
grama 34, bosque 19, água 15, estação de ginástica 8, floresta 4,
industrial 3, construção 2, cemitério 1, jardim 1, fileira de árvores
1 e área degradada 1. Piscina/quadra de condomínio ou clube não deve
virar detalhe hero sem foto; longe, basta cor/material coerente.

## Prioridade geral por impacto/custo no A56

### P0 — antes de modelar marco novo

1. **Ortofoto PE3D ou fotos próprias dos eixos principais** para cor
   real de telhado/parede por trecho. Sem isso, qualquer cor imóvel a
   imóvel é paleta semeada declarada, não medição.
2. **Prova no preview completo + A56** dos derivados e das fachadas
   atuais. Não gastar triângulo em marco se o raio de detalhe já
   estiver pesado; FPS/heap seguem não medidos.
3. **Limites reais de bairro no pipeline** (relações OSM) para substituir
   o agrupamento por landmark mais próximo. Custo de runtime zero;
   melhora inventário, spawn, rótulo e coleta.

### P1 — marcos que o jogador reconhece de longe

Estádios do Arruda/Aflitos, Largo da Encruzilhada, Parque da Jaqueira,
Parque da Tamarineira, Jardim do Baobá/Parque das Graças, Cemitério de
Santo Amaro, igrejas matrizes/paróquias nomeadas, hospitais/escolas
públicas de grande volume e praças nomeadas dos atalhos. Técnica:
silhueta e cor medidas por foto, detalhe só no anel perto, impostor
com atlas longe, nenhum escudo/logotipo.

### P2 — fachada de rua principal

Avenidas Norte, Beberibe, Professor José dos Anjos, Conselheiro Rosa e
Silva, João de Barros, Agamenon Magalhães, Rui Barbosa, Estrada de
Belém e Estrada Velha de Água Fria. Levantar por trecho de 100–200 m:
cor predominante, altura/varanda/grade, marquise, muro, calçada,
poste/fio, árvore e ponto de ônibus. Aplicar como regra de trecho +
variação semeada, não textura fotográfica copiada.

### P3 — miolo residencial

Casas baixas de Campo Grande, Arruda, Fundão, Cajueiro, Beberibe,
Água Fria e Campina do Barreto. O salto vem de muro/portão, telha,
caixa d'água, ar-condicionado, grade, calçada irregular e sombra —
instanciado e com LOD. Foto de rua inteira vale mais que foto de uma
casa isolada.

### P4 — torres

Espinheiro, Graças, Aflitos, Jaqueira, Rosarinho e Tamarineira têm os
maiores conjuntos acima de 30 m no agrupamento operacional. Longe:
volume, cor e ritmo de varanda/janela em atlas. Perto: portaria,
muro/grade, marquise e base comercial genérica. Não modelar topo
detalhado de todas; só as que fecham vista de avenida/praça.

## Inventário por bairro do eixo e entorno

Contagens abaixo são V no total e I na atribuição ao bairro.
“Prédios >15/>30” indica altura PE3D/estimada do arquivo, não número
de andares conferido.

| Bairro/landmark | Prédios | Mediana | >15 / >30 m | POIs | Áreas | Leitura para realismo |
|---|---:|---:|---:|---:|---:|---|
| Espinheiro | 844 | 7,3 m | 123 / 82 | 44 | 17 | Torres + saúde/educação; fachada de avenida e base de torre |
| Graças | 727 | 7,9 m | 138 / 70 | 53 | 27 | Torres, praças, rio e casarões; cor/telhado por trecho |
| Aflitos | 246 | 7,2 m | 48 / 37 | 38 | 14 | Estádio/clube e Rosa e Silva; silhueta hero + torres |
| Torreão | 3.865 | 5,2 m | 12 / 1 | 34 | 49 | Faixa leste absorvida pelo método; separar Santo Amaro/Peixinhos antes de concluir |
| Encruzilhada | 367 | 6,8 m | 22 / 6 | 46 | 6 | Largo/mercado genérico e cruzamento; spawn e fachada de esquina |
| Jaqueira | 311 | 8,2 m | 59 / 43 | 87 | 20 | Parque, escolas e comércio genérico; borda do parque |
| Hipódromo | 212 | 5,1 m | 5 / 3 | 11 | 16 | Miolo baixo; muro/telha/calçada |
| Rosarinho | 160 | 7,4 m | 33 / 26 | 44 | 15 | Torres e praças; base/varanda |
| Tamarineira | 202 | 6,8 m | 31 / 13 | 16 | 36 | Parque e torres; verde real e borda |
| Campo Grande | 1.591 | 5,4 m | 35 / 11 | 16 | 20 | Casa baixa densa; rua viva e derivados sem virar árvore |
| Ponto de Parada | 492 | 5,8 m | 10 / 3 | 15 | 10 | Praças e Beberibe/José dos Anjos |
| Arruda | 543 | 6,5 m | 3 / 0 | 9 | 22 | Estádio/clube, canal/verde e casa baixa |
| Bomba do Hemetério | 0 | — | 0 / 0 | 8 | 4 | Zero é artefato do agrupamento; conferir limite/derivados |
| Mangabeira | 544 | 6,2 m | 5 / 0 | 7 | 4 | Casa baixa e maracatu como marco cultural sem placa inventada |
| Campina do Barreto | 73 | 6,4 m | 1 / 0 | 14 | 28 | Praças, rio/estação de tratamento genérica e miolo |
| Água Fria | 18 | 6,5 m | 1 / 0 | 26 | 8 | Contagem OSM subrepresenta; derivados e ladeira são críticos |
| Fundão | 0 | — | 0 / 0 | 11 | 5 | Zero é artefato; Beberibe e praças primeiro |
| Cajueiro | 5 | 7,9 m | 0 / 0 | 7 | 4 | OSM esparso; terminal/praças/igreja e derivados |
| Loteamento Companhia de Caridade | 47 | 11,8 m | 14 / 1 | 14 | 29 | Conjuntos e Presidente Kennedy; bloco repetido com variação |
| Beberibe | 12 | 9,0 m | 3 / 0 | 17 | 15 | Escolas/Compaz e ladeira; OSM esparso |
| Porto da Madeira | 54 | 12,3 m | 0 / 0 | 7 | 21 | Presidente Kennedy/Beberibe, praças e conjuntos |

### Encruzilhada — P1

- **Marcos/POIs reais no dado:** Largo da Encruzilhada, Praça Dom
  Miguel Valverde, Praça Vila do Moinho Recife, monumento Rotary
  Encruzilhada, Escola Técnica Estadual Professor Agamenon Magalhães,
  Centro Integrado de Saúde Amaury de Medeiros, CAPS Professor Zaldo
  Rocha e local de culto na Rua Carlos Borromeu. Há ainda 18 POIs de
  comércio e 8 de alimentação: viram fachada genérica, sem marca.
- **Precisa:** geometria do largo e das esquinas, piso/mobiliário/
  árvores, cor e marquise dos volumes do entorno, ritmo de portas e
  janelas, calçada e travessia. Foto frontal das quatro frentes do
  largo e dos dois lados da Av. Norte/Estrada de Belém.
- **Custo A56:** hero só no largo; resto por atlas/regra de trecho.

### Campo Grande — P1/P3

- **Marcos/POIs:** Praça Vinte de Julho, Paróquia Nossa Senhora do Bom
  Parto, Igreja Evangélica Assembleia de Deus — Campo Grande 1,
  Colégio Imaculado Coração de Maria e anexo, Colégio Jesus
  Crucificado, Escola Mario Melo, Escola Municipal Poeta Jonatas
  Braga e duas USF. Só 16 POIs para 1.591 prédios atribuídos: POI está
  submapeado em relação ao tecido.
- **Precisa:** padrão de casa baixa, muro/portão/grade, telha, caixa
  d'água, cor por rua, calçada e poste/fio. Igreja/escola com foto
  frontal e lateral; sem placa comercial.
- **Ruas de coleta:** Jerônimo Vilela, São Caetano, Voluntários da
  Pátria, Cirilino Afonso de Melo, Oliveira Fonseca, Odorico Mendes,
  Marquês de Abrantes e Franklin Távora.

### Arruda — P1

- **Marcos/POIs:** Estádio José do Rego Maciel e Santa Cruz Futebol
  Clube na Av. Beberibe, Escola Técnica Estadual Professor Alfredo
  Freyre, Policlinica Solomão Kelner, Praça Professora Antonia Galvão
  e creche municipal. Áreas incluem bosque/verde e água.
- **Precisa:** silhueta do estádio a partir da planta/altura e foto dos
  quatro lados; arquibancada/cobertura só onde a foto provar, sem
  escudo, nome pintado ou publicidade. Entorno: canal/verde, muro,
  calçada, ponto de ônibus genérico e casa baixa.
- **Ruas:** Professor José dos Anjos, Zeferino Agra, Rua das Moças,
  Beberibe, Triunfo, Raul Pompéia, Machado e Ramiz Galvão.

### Aflitos — P1

- **Marcos/POIs:** Estádio Eládio de Barros Carvalho e Clube Náutico
  Capibaribe, Praça da FEB, Hospital Infantil Jorge de Medeiros,
  Fundação Nacional da Saúde, cinema e escolas na Rosa e Silva.
- **Precisa:** silhueta do estádio/clube, muro e entrada genéricos,
  sem escudo/marca; torres da Rosa e Silva com base, varanda e cor por
  trecho; praça com piso/árvores/mobiliário fotografados.
- **Ruas:** Carneiro Vilela, Quarenta e Oito, Conselheiro Rosa e
  Silva, Santos Dumont, Norte, Teles Júnior, Angustura e Desembargador
  Martins Pereira.

### Espinheiro — P1/P4

- **Marcos/POIs:** Igreja Matriz do Espinheiro, Universidade de
  Pernambuco, CUCA UPE, Hospital Oswaldo Cruz, escolas e clínicas.
  Farmácias/hospitais privados são localização, não fachada de marca.
- **Precisa:** igreja com torre/fachada por foto; campus/hospital como
  conjunto de volumes, entrada e muro; torres com varanda/base.
- **Ruas:** Agamenon Magalhães, João de Barros, Rua da Hora, Rua do
  Espinheiro, Quarenta e Oito, Conselheiro Portela, Barão de
  Itamaracá e Santo Elias.

### Graças — P1/P4

- **Marcos/POIs:** Museu do Estado, Mansão Henry Gibson, Jardim do
  Baobá, Parque das Graças, Praça Beira Rio, Praça Capiba, Praça Ponte
  D'Uchoa e outras praças; Rio Capibaribe consta como área de água.
- **Precisa:** casarão/museu por foto frontal/lateral, grade/jardim,
  margem do rio, ponte e vista da Beira Rio; torres sem copiar nome de
  edifício. Memorial e obra em praça só como forma genérica até
  conferir autoria/licença.
- **Ruas:** Rua do Futuro, Rui Barbosa, Amélia, Alberto Paiva, Beira
  Rio, Rosa e Silva, Ponte da Torre e Esmeraldino Bandeira.

### Jaqueira — P1

- **Marcos/POIs:** Parque da Jaqueira, Academia Pernambucana de Letras,
  Praça Souto Filho, Praça Doutor Pedro Cavalcanti, Colégio Damas,
  Colégio Nossa Senhora de Lourdes e Hospital Correia Picanço. É o
  maior total de POIs do agrupamento: 87.
- **Precisa:** borda do parque, gradil, entradas, pista, árvores e
  mobiliário; escolas/hospital como conjunto genérico com entrada e
  muro; comércio sem marca.
- **Ruas:** Rosa e Silva, Neto de Mendonça, Doutor Malaquias, Rui
  Barbosa, Rua do Futuro, Capitão Sampaio Xavier e Xavier Marquês.

### Tamarineira e Rosarinho — P2/P4

- **Tamarineira:** Parque da Tamarineira, memorial e duas obras
  nomeadas, escola municipal e serviços de saúde. Precisa borda do
  parque, copa/grama, pista e torres do entorno; obra de arte só
  genérica até licença/autoria conferidas.
- **Rosarinho:** Praça Visconde de Mauá, Praça Phaelante da Câmara,
  Praça Amaro Albino Pimentel, Escola Regueira Costa e local de culto.
  Precisa praça fotografada, base de torre, varanda e comércio
  genérico.
- **Ruas:** Cônego Barata, José Carvalheira, Joseph Turton, Norte,
  Santos Dumont, Estrada Velha de Água Fria, Doutor José Maria e Caio
  Pereira.

### Hipódromo, Torreão e Ponto de Parada — P2/P3

- **Hipódromo:** Escola Embaixador Gilberto Amado e EREM Clóvis
  Beviláqua/Praça Tertuliano Feitosa. Pouco POI; foto de rua vale mais
  que marco isolado.
- **Torreão operacional:** Cemitério de Santo Amaro, Igreja de São
  Sebastião, Universidade de Pernambuco — Campus Santo Amaro, CTTU,
  Central de Flagrantes, escolas/USF e várias praças; Canal da
  Agamenon consta como água. Antes de modelar, separar Torreão,
  Santo Amaro e Peixinhos por limite real.
- **Ponto de Parada:** Praça das Flores, Praça Treze de Junho, Praça
  Antônio Luiz, Praça Luiz Inácio Pessoa de Mello, Praça Ulisses Leon
  de Oliveira, regional da Prefeitura, escola e UPAE Arruda.
- **Precisa:** cemitério com muro/portão/árvores sem lápide legível;
  canal com margem/ponte; praças com piso/banco/árvore; escolas e
  saúde com entrada/muro genéricos.

### Norte do eixo: Bomba do Hemetério, Mangabeira, Campina do Barreto, Água Fria, Fundão e Cajueiro — P2/P3

- **Marcos/POIs:** Praça Bomba do Hemetério e escolas/USF; Sede do
  Maracatu Nação Estrela Brilhante do Recife e Escola Mangabeira;
  praças Chão de Estrelas, Desenhista Eulino Santos, Jacarezinho,
  Novaes Filho e Rádio Capibaribe, Policlínica Amaury Coutinho e Rio
  Beberibe; muitas escolas em Água Fria/Alto do Pascoal; Praça do
  Fundão e Praça Doutor Pedro Alves Neto; Paróquia São Judas Tadeu,
  EREM Jarbas Pernambucano, Terminal de Cajueiro e praças.
- **Precisa:** primeiro corrigir leitura de densidade: OSM esparso e
  derivados nDSM carregam o tecido. Foto deve provar casa/ladeira,
  muro, escadaria quando houver, canal/rio, terminal genérico e
  praça. Maracatu é marco cultural: volume/cor do entorno sem copiar
  estandarte/arte sem autorização.
- **Ruas:** Bomba do Hemetério, Antônio Meira, Estrada Velha de Água
  Fria, Professor José dos Anjos, Ladeira de Pedra, São Sebastião,
  Aníbal Benévolo, Córrego do Deodato, Beberibe, Regeneração, Adolfo
  Simões Barbosa e Sebastião Salazar.

### Loteamento Companhia de Caridade, Beberibe e Porto da Madeira — P3

- **Marcos/POIs:** Terminal de Cajueiro no agrupamento do loteamento,
  praças Sementes do Amanhã/Melhor Idade/Cajueiro, Compaz Alto Santa
  Teresinha, Praça da Árvore, escolas de Beberibe, Praça Camilo Simões
  e praças do Porto da Madeira. Áreas residenciais nomeadas incluem
  conjuntos e condomínios; nomes não viram placa.
- **Precisa:** bloco de conjunto com repetição controlada, cor por
  bloco, janela/varanda, caixa d'água, estacionamento, muro e rua
  interna; ladeira e escada onde a foto provar.
- **Ruas:** Presidente Kennedy, Vasco Rodrigues, Aníbal Benévolo,
  Uriel de Holanda, Beberibe, Cidade de Monteiro e Rio Beberibe.

## Entorno já no mundo, fora da camada do eixo

Estes itens são **relatados nos documentos locais** e não foram
reverificados em JSON local porque os arquivos-base estão ausentes
neste ambiente.

| Trecho | Marcos relatados | O que falta para extremamente realista |
|---|---|---|
| Sítio Histórico | Quatro Cantos, Rua do Amparo, Prudente de Morais, Alto da Sé/Catedral da Sé, Carmo, São Bento, São Francisco, Misericórdia, Rosário dos Homens Pretos, Mercado da Ribeira | Foto frontal/lateral licenciada ou própria de cada igreja/casarão; cor por imóvel, porta/janela, telha, azulejo genérico sem copiar painel, ladeira/calçada e mobiliário |
| Orla/Salgadinho | Orla de Olinda, Salgadinho e ligação ao eixo | Foto de calçadão, quiosque genérico, coqueiro, areia molhada, canal/mangue e costura de cor com Campo Grande |
| Centro futuro | Av. Conde da Boa Vista, Rua da Aurora, Parque 13 de Maio, Marco Zero/Praça Rio Branco, Rua do Bom Jesus | Ainda fora da camada local do eixo; baixar OSM/PE3D do recorte e fotografar praça, rio, casarões e avenida sem marca antes de modelar hero |
| Norte futuro | Praia da Conceição, Ó/Pau Amarelo, Janga | Fora do dado local atual; OSM/PE3D e foto de campo antes de qualquer marco fiel |

Alturas relatadas no doc de fontes para igrejas do Sítio Histórico:
Carmo 20,2 m, Misericórdia 18,4 m, Sé 17,3 m, São Bento 15,8 m e São
Francisco 13,9 m. Tratar como relatado até reverificar no arquivo-base
ou no PE3D.

## O que cada tipo de fachada precisa

| Tipo | Geometria | Cor/textura | Foto necessária | Custo A56 |
|---|---|---|---|---|
| Igreja/paróquia | Torre, nave, telhado, porta, janela, muro/adro | Cor medida, telha, pedra/madeira genérica | Frente, lateral, torre e entorno | Hero único, LOD por distância |
| Estádio/clube | Silhueta, cobertura/arquibancada só se provada, muro/entrada | Cor sem escudo/publicidade | 4 lados + vista da avenida | Hero único; interior fora |
| Escola/hospital público | Conjunto, entrada, marquise, muro/grade | Cor institucional genérica, sem logotipo | Frente e esquina | Volume + atlas; detalhe perto |
| Praça/parque | Piso, caminho, banco, gradil, árvore, equipamento | Grama/terra/piso por foto | Panorama e detalhes do piso/mobiliário | Instanciado; copa com LOD |
| Casa baixa | Muro, portão, grade, telha, caixa d'água, janela | Cor por trecho, sujeira/umidade contida | Rua inteira dos dois lados | Instância/regra, sem textura por casa |
| Torre | Base, varanda, janela, topo simples | Cor e ritmo por trecho | Frente/base e vista longa | Atlas longe; base perto |
| Comércio genérico | Marquise, vitrine, porta, calçada | Cor sem marca/placa | Trecho de avenida | Atlas/regra; nenhuma marca |
| Conjunto habitacional | Bloco repetido, escada/caixa d'água, estacionamento | Cor por bloco com variação | Bloco tipo + rua interna | Instância com variação |
| Rio/canal/mangue | Margem, ponte, talude, vegetação | Água/lama/verde por foto e cota | Margem e ponte | Shader/material compartilhado |

## Lacunas de fonte

1. **Cor real:** ausente no eixo sem ortofoto/foto. Paleta atual é
   inferência visual declarada.
2. **Fachada imóvel a imóvel:** ausente. OSM traz planta; janela,
   varanda, grade, porta, marquise e estado não estão no arquivo.
3. **Uso do prédio:** 96,5% é `building=yes`; POI ajuda só onde existe
   e pode estar desatualizado ou duplicado.
4. **Limite de bairro:** ausente na camada; agrupamento atual é por
   landmark mais próximo.
5. **Derivados nDSM:** 32.633 volumes sem ortoimagem local para veto
   de vegetação/cor de telhado; árvore alta pode virar volume baixo.
6. **Mobiliário e sinalização reais:** inventário incompleto no dado
   local; inferência por hierarquia precisa ser substituída onde OSM
   tiver `traffic_signals`, `oneway`, `maxspeed`, `bus_stop`, `bench`
   e afins.
7. **Interior:** fora do inventário; marco hero é exterior e entorno.
8. **Licença de obra/arte:** memorial, escultura, azulejo e estandarte
   só entram fiéis com autoria/licença conferidas; até lá, forma
   genérica.
9. **Atualidade:** base OSM do eixo é de 25/12/2026; obra, fechamento
   e mudança de fachada posteriores não estão provados.

## Roteiro de coleta de fotos próprias/Mapillary

Coletar de dia, sem rosto/placa em destaque, com foto frontal reta,
lateral/esquina, detalhe de material e vista longa da rua. Registrar
rua, sentido, data e licença. No Mapillary, guardar atribuição CC
BY-SA e usar como referência de cor/ritmo, sem copiar textura.

1. **Encruzilhada → Campo Grande:** Largo da Encruzilhada, Av. Norte,
   Estrada de Belém, João de Barros, Jerônimo Vilela, São Caetano,
   Voluntários da Pátria e Praça Vinte de Julho.
2. **Arruda → Fundão/Cajueiro:** Beberibe, Professor José dos Anjos,
   Zeferino Agra, Rua das Moças, Regeneração, Sebastião Salazar,
   Terminal de Cajueiro e praças.
3. **Aflitos → Espinheiro/Jaqueira:** Rosa e Silva, Carneiro Vilela,
   Quarenta e Oito, João de Barros, Rua da Hora, Parque da Jaqueira e
   Agamenon Magalhães.
4. **Graças → Tamarineira/Rosarinho:** Rui Barbosa, Rua do Futuro,
   Amélia, Beira Rio/Jardim do Baobá, Cônego Barata, Parque da
   Tamarineira, Santos Dumont e praças do Rosarinho.
5. **Norte:** Estrada Velha de Água Fria, Bomba do Hemetério, Ladeira
   de Pedra, Córrego do Deodato, Aníbal Benévolo, Presidente Kennedy e
   Beberibe até Porto da Madeira.
6. **Sítio Histórico:** Quatro Cantos, Amparo, Prudente de Morais,
   Alto da Sé e igrejas, sempre com foto própria ou licença conferida.

Critério de aceite por trecho: foto de referência ao lado da captura
do jogo no mesmo enquadramento, divergências listadas imóvel a imóvel
nos marcos e por trecho nas ruas comuns, prova mobile/desktop e teste
do dono no A56. Sem isso, o item continua “inventariado”, não pronto.

## Atribuições

Dados de ruas, plantas, POIs e landmarks: © OpenStreetMap
contributors, ODbL 1.0. Terreno e alturas `hSrc=pe3d`: PE3D —
Pernambuco Tridimensional, com citação ao Governo de Pernambuco e à
Secretaria de Desenvolvimento Econômico. Mapillary, quando usado:
CC BY-SA, com atribuição ao contribuidor. Fotos próprias: do dono,
sem redistribuir rosto/placa em destaque.
