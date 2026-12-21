# Arquitetura

## Princípio central

O mundo não é desenhado à mão: ele é **gerado a partir de dados geográficos
reais**. Cada cidade é um pacote de dados (terreno + ruas + construções +
pontos) produzido pelo mesmo pipeline. Expandir = gerar o pacote da próxima
cidade, não remodelar tudo.

## Pipeline de dados

```
OpenStreetMap (Overpass API) ──► tools/fetch_osm.py ──► data/raw/*.json
Terrain Tiles (elevação)     ──┐
                               ▼
                        tools/build_world.py
                               │  projeção lat/lon -> metros (1:1)
                               │  altitude amostrada por ponto
                               ▼
                 public/data/<cidade>.json
                               ▼
                        Three.js (navegador)
```

- **Coordenadas**: origem no centro do recorte; `x` = leste, `z` = sul,
  `y` = altitude, tudo em metros. Distâncias no jogo = distâncias reais.
- **Terreno**: grade de elevação (161×161 no recorte atual, ~14 m/ponto),
  suavizada porque o SRTM enxerga telhados e copas.
- **Construções**: planta real do OSM extrudada; altura de `height` /
  `building:levels` quando existe, estimada quando não existe.
- **Ruas**: fitas sobre o terreno, largura por classe da via
  (`highway=*`), nome real preservado para busca e HUD.
- **Pontos**: `amenity/tourism/shop/historic/leisure` nomeados viram
  estabelecimentos e referências do mundo.

## Camadas do produto (visão)

1. **Mundo 3D** (este repositório, por enquanto): exploração, avatar,
   veículos, eventos, social.
2. **Plataforma do parceiro**: painel onde comerciante/empresa/órgão
   cadastra produtos, serviços, preços, estoque e recebe pedidos —
   sem precisar saber 3D.
3. **Transações reais**: Pix/cartão, pedidos, entrega/retirada, ingressos,
   agendamentos. Banco e lotérica somente via instituições parceiras e
   integrações oficiais; nunca senha bancária dentro do jogo.
4. **Identidade e segurança**: conta, verificação de idade (álcool),
   moderação, LGPD, antifraude.

## Decisões e limites conhecidos

- **Web primeiro** (Three.js): roda no navegador e no celular, sem download
  pesado. Unreal/Unity podem ser avaliados depois para uma versão premium,
  reaproveitando os mesmos pacotes de cidade.
- **Altura e fachada** dos prédios ainda são genéricas. Próxima fidelidade:
  cores reais por amostragem de imagem aérea licenciada, telhados inclinados
  e modelagem manual dos marcos (Sé, Carmo, São Bento, Quatro Cantos).
- **Interiores** ainda não existem: entrar nas lojas é a fase do MVP
  comercial, com interior padrão por categoria + catálogo do parceiro.
- **Multijogador** ainda não existe: exige servidor de estado (posição,
  chat, presença) e entra depois da validação do mapa e do comércio.
- Marcas e fachadas de empresas reais só entram com autorização do parceiro.
