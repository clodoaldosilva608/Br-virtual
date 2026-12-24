# Changelog — Olinda Virtual

Todas as mudanças relevantes do projeto, por versão. O formato segue
[Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e o projeto usa
[versionamento semântico](https://semver.org/lang/pt-BR/).

## [Não lançado] — develop

### Corrigido (v16 — auditoria completa de alinhamento)
- Relatório completo em `docs/ALINHAMENTO.md` (30 achados medidos).
  Destaques: teto de interior espelhado em Z (mediana 712 m fora),
  porta no canto em 133/189, interior expandido vazando da planta,
  pés/rodas afundando 34–48 cm, colisão do carro penetrando parede
  e com parede invisível lateral, áreas sem seguir o terreno,
  zebra fora da rua, pinos abaixo do teto, árvores na pista,
  rótulo de rua errado em 25%, minimapa distorcido, rig rasgando
  a lateral da perna, marcha flutuando, pinça de freio orbitando,
  mãos fora do volante e direção sem Ackermann — todos corrigidos
  e remedidos. Capturas `docs/images/*v16*.jpg`.

### Alterado (v15 — alinhamento de traços avatar/carro)
- Face medida contra a referência (queixo 0,858, boca 0,892, nariz
  0,904, olhos 0,928, sobrancelhas 0,937, cabelo 0,968; olhos a
  6,9 cm entre centros): traços originais da textura apagados
  (fim do olho/sobrancelha duplicados) e redesenhados simétricos
  nos marcos — olhos descem 1,0 cm, sobrancelhas arqueadas descem
  1,5 cm, boca sobe 0,7 cm, bigode estreito entre nariz e boca,
  linha do cabelo e costeletas simétricas, orelhas no marco
  medido. Barba/cabelo em volume e orelhas 3D nas mesmas medidas.
- Carro com coordenadas canônicas únicas entre textura e detalhes
  3D: maçanetas (desencontro de 56 cm em z e 5,6 cm em y zerado),
  vinco das portas (5,3 cm), faróis (3,3 cm), grade (largura),
  placa dianteira (3,5 cm), lanternas, neblina, escape (6,1 cm),
  arcos centrados nas rodas (1,8 cm) e vãos de porta alinhados à
  coluna B. Diferença esquerda×direita = 0 por construção.
- Validação com grade de alinhamento antes/depois
  (`docs/images/*grade*v15.jpg`, `comparativo-v15.jpg`).

### Alterado (v14 — refinamento avatar/carro)
- Barba curta e desenhada: degradê longo na bochecha na textura e
  volume bem menor/achatado/claro; bigode conectado, boca livre.
  Rosto com olhos redondos menores, sobrancelhas finas, pele fosca
  (roughness 0,68, envMap 0,30); cabelo em volume menor com degradê.
- Roupa: camiseta off-white mais quente com dobras mais marcadas,
  cinto só nas laterais/costas (frente coberta como na referência),
  jeans menos saturado, tênis fosco.
- Carro: farol em carcaça afilada extrudada assentada na curva (sem
  bloco no canto), grade preta sem filetes cromados/emblema, lente
  fumê com lâmpadas menores, vidros mais escuros/opacos, rodas com
  pneu mais fino e aro maior, altura 1,50 m, emissivos reduzidos.
- Cena: exposição 0,99, sol/hemisfério/ambiente levemente menores e
  sombras de contato mais leves — modelos menos "recortados".

### Alterado (v13 — refinamento profundo avatar/carro)
- **Texturas 2048** (difusa) com ORM e normal 1024 gerados por região
  (tecido, denim twill, pele, tatuagem desenhada, cabelo/barba; no
  carro pintura com flake, vãos de porta/capô, molduras de vidro) em
  `tools/customize_models.py`.
- **Detalhes 3D**: cabelo cacheado e barba em volume, cordão em V com
  cruz, relógio/pulseira justos; carro com vidros formatados com
  reflexo de ambiente (`scene.environment` PMREM), faróis com lente e
  refletores, retrovisores, maçanetas, antena, limpadores, pneus com
  banda de rodagem, disco de freio e pinça; cockpit detalhado (tela
  com mapa/rádio, quadro de instrumentos, costuras, bancos, pedais).
- **Correção de alinhamento**: a carroceria flutuava ~0,94 m acima das
  rodas e o avatar afundava ~0,07 m (boundingBox mutado por
  `geometry.scale()`); detalhes procedurais reposicionados contra a
  superfície real das malhas, validados por render offline da cena
  completa (`tools/render_models.py`, capturas `docs/images/*v13.jpg`).

### Alterado (v12 — ajustes pedidos sobre os modelos)
- **Avatar mais fiel à referência**: camiseta off-white (não branca),
  jeans azul médio mais claro com desbotado nas coxas/joelhos, costura
  e bolsos traseiros, tatuagem do braço direito densa e fechada,
  cabelo cacheado com degradê nas laterais, barba curta desenhada e
  sobrancelhas marcadas (`tools/customize_models.py`).
- **Carro mais fiel à referência**: faróis grandes angulares com
  refletores e seta âmbar, grade preta horizontal com filetes, entrada
  de ar inferior com faróis de neblina e lanternas traseiras abraçando
  os cantos (textura + volume em `src/models.ts`). **Rodas originais
  removidas da malha** (8.509 triângulos recortados no GLB); as rodas
  de liga de 10 raios assentam nos eixos reais (frente z=1,10,
  traseira z=-1,35) e giram/viram sem sobreposição. Vidros recortados
  no alpha da textura e refeitos como vidro transparente.
- **Modo de visão do interior do carro**: dirigindo, `C` ou o botão
  **Câmera** alterna externa ↔ interior (primeira pessoa no banco do
  motorista: volante que gira com a direção, painel com instrumentos e
  tela central, retrovisor interno, colunas A, capô visível e braços
  do avatar no volante). Arrastar olha ao redor; HUD indica o modo.
  Deep-link: `?mode=car&cam=interior`.

### Alterado
- **Avatar e carro agora são modelos 3D reais (GLB)**, não primitivas:
  base CC0 da Mint customizada para as referências aprovadas
  (`tools/customize_models.py` + `src/models.ts`, ver `LICENSES.md`).
  Avatar rigado com animação de andar/correr/pular, cordão com cruz,
  relógio e pulseira; hatch vermelho com rodas multirraios que
  giram/viram. Procedural vira fallback se o GLB não carregar.
- **Avatar e carro refeitos pelas referências aprovadas**
  (`docs/concepts/avatar-referencia.webp` e `carro-referencia.webp`):
  avatar moreno de camiseta off-white, jeans slim com barra dobrada e
  bolsos traseiros, tênis branco, tatuagem no braço direito, cordão
  prateado com cruz, relógio preto e pulseira, barba e cabelo cacheado
  com degradê; hatch compacto alto vermelho (3,82 × 1,66 × 1,54 m, sem
  marca) com grade preta horizontal, faróis angulares, neblina,
  aerofólio, lanternas laterais e rodas de liga multirraios.
- **Refinamento visual e de alinhamento** (feedback: "ruas não estão
  alinhadas com a realidade e o visual está como desenho"):
  pista/calçada limitadas pela distância real até a fachada de cada
  lado (calçada dentro de planta: 5,3% → 0% das amostras; borda de
  pista: 3,5% → 0,37%), fita de rua subdividida a cada ≤6 m seguindo
  a ladeira (desvio vertical >0,34 m: 6,8% → 0%), prioridade de
  altura entre vias nos cruzamentos (fim do z-fighting), fundação de
  pedra até o terreno mínimo da planta (prédios flutuando >0,5 m:
  225 → 1), postes/árvores não nascem dentro de planta, texturas
  procedurais PBR aproximadas (mapa + bump) de reboco, telha,
  paralelepípedo, asfalto, calçada e terreno, paleta dessaturada,
  vidro escuro, oclusão de contato na base, copas irregulares,
  luz/névoa/céu mais naturais. Avatar e carro sem mudança (aguardam
  aprovação de conceito).

### Adicionado
- **Fase 4 — pontos completos, atendente virtual, avatar e carro
  novos**: pipeline de pontos ampliado (`fetch_osm.py` em duas
  consultas: mundo com geometria + pontos `nwr` com centro e todas
  as tags; `build_world.py` com grupos, contato público do OSM e
  dedupe nome+categoria <30 m): **189 → 239 pontos** (alimentação
  66, comércio 40, cultura/turismo 32, público 32, lazer 21,
  religião 21, hospedagem 18, serviços 8, saúde 1; 28 com telefone
  público, 12 com site, 13 com horário, 28 sem nome no OSM).
  **Registro de parceiros** `data/partners.json`
  (`tools/build_partners.py`, preserva status/atendimento ao
  regenerar) e fluxo em `docs/PARCEIROS.md`: contatar → ativar →
  catálogo → atendente IA ou humano em home office → pedidos/Pix,
  com regras (sem senha bancária no jogo, idade p/ álcool, LGPD).
  No jogo: pinos instanciados por grupo com legenda e
  liga/desliga, busca dos 239, 189 interiores com **atendente
  virtual no balcão** e painel do ponto ("ainda não ativado",
  botão placeholder sem envio); órgãos públicos com interior de
  guichês/espera. Avatar e carro refeitos conforme os conceitos
  aprovados (proporções reais, rosto, tecido procedural, cotovelo/
  joelho; hatch extrudado vermelho metálico com verniz, vidros,
  faróis/lanternas, rodas com aro, placa genérica), sem asset pago.
- **Plano de refinamento** (`docs/PLANO-REFINAMENTO.md`): diagnóstico,
  referência Verdadeiro RJ, decisão de stack e de fontes de dados
  (PE3D/Mapillary; Google Maps fora por licença) e fases com critérios
  de aceite visuais.
- **Fase 1 — a rua de verdade**: paralelepípedo procedural no núcleo
  histórico e asfalto fora dele, calçadas com meio-fio dos dois lados,
  faixa central e faixas de pedestres nas vias maiores, árvores com
  tronco e copa (palmeiras na orla), postes de iluminação com fios,
  céu em gradiente e sombra nítida ao redor da câmera.
- **Fase 2 — altura e terreno reais via PE3D**: acervo completo de
  Olinda + entorno baixado do Pernambuco Tridimensional (29 folhas
  MDE+MDT, LiDAR 1 m) e pipeline em mosaico
  (`tools/pe3d_heights.py`, MDE−MDT sobre a planta OSM).
  **6.633 dos 7.222 prédios (91,8%) com altura medida**
  (`hSrc: "pe3d"`; Carmo 20,2 m, Sé 17,3 m) e **terreno vindo do
  MDT** em 85,9% da grade (SRTM só fora da cobertura).
- **Fase 3 — entrar na cidade**: avatar em terceira pessoa com
  membros animados, câmera que segue atrás, correr/pular com
  gravidade nas ladeiras, **colisão com os prédios reais**,
  **portas interagíveis** nos landmarks/POIs de comércio e serviço
  com **interior gerado sob demanda** dentro da planta real (loja,
  restaurante, igreja, mercado, genérico) e **carro dirigível**
  estacionado nos Quatro Cantos, com velocímetro e colisão.
  Controles de toque com botões Entrar/Pular/Correr.

## [0.2.0] — 2026-12-21

### Adicionado
- **Casarões coloniais** sobre as plantas reais do OpenStreetMap: telhado
  inclinado de telha cerâmica com beiral, fachadas nas cores vivas de Olinda
  com moldura branca, cornija, portas e janelas em arco com venezianas e
  peitoril; porta principal na parede voltada para a rua.
- **Igrejas** brancas com detalhes amarelos: duas torres sineiras com sino,
  cobertura piramidal, cruz, óculo redondo, portas em arco e janelas nas
  laterais. Direção real da fachada registrada para Carmo, Sé, São Bento,
  São Francisco e Misericórdia.
- **Joystick de toque** para andar no celular.
- Deep-links de conferência visual (`?place=...&dist=...&height=...&yaw=...`).
- Galeria de capturas em `docs/images/` e README detalhado do projeto.

### Alterado
- Fora do núcleo histórico, paleta mais sóbria, parte dos telhados plana e
  detalhe de fachada concentrado na parede da rua (performance no celular).

## [0.1.0] — 2026-12-21

### Adicionado
- Pipeline repetível de dados reais: OpenStreetMap via Overpass (ruas,
  plantas dos prédios, áreas e pontos) + elevação real (Terrain Tiles/SRTM),
  projetados em metros locais na escala 1:1.
- Mundo do Sítio Histórico de Olinda e entorno: 7.222 construções, 854
  trechos de via, 340 ruas nomeadas, 189 pontos reais, relevo real.
- Protótipo Three.js navegável: avatar nos Quatro Cantos, busca por rua ou
  ponto, minimapa real clicável, rótulos de referência, modos andar/voar,
  HUD com rua mais próxima, coordenadas e altitude.
- Documentação inicial: arquitetura, fontes de dados/licenças e roadmap.
