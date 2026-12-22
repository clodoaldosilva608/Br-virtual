# Changelog — Olinda Virtual

Todas as mudanças relevantes do projeto, por versão. O formato segue
[Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e o projeto usa
[versionamento semântico](https://semver.org/lang/pt-BR/).

## [Não lançado] — develop

### Adicionado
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
