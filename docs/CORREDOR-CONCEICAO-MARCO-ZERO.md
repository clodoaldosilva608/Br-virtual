# Olinda Virtual — Corredor Praia da Conceição (Paulista) → Marco Zero (Recife): preparação da Etapa 4

> Documento de preparação. Não é promessa de mapa pronto: é o plano executável por trechos, com fontes, limites e o que falta do dono. Números de orçamento (triângulos, draw calls, memória) são **metas declaradas de engenharia, não medições**. Contagens de prédios dos trechos novos **não são afirmadas** — só existirão depois de baixar OSM/PE3D de cada trecho e rodar o pipeline.
>
> Regras do projeto: 100% Free sem decisão explícita do dono; Google Maps/Street View só consulta visual, nunca extrair imagem/geometria/textura; fontes livres OSM (ODbL), PE3D/APAC, Mapillary CC BY-SA, Wikimedia/IPHAN com licença conferida por arquivo; marcas/fachadas comerciais sem autorização não entram; um deploy por vez; merge/deploy de produção só com palavra específica do dono.

Contexto: repo `clodoaldosilva608/olinda-virtual`, Three.js, mundo atual OSM+PE3D do Sítio Histórico de Olinda (develop `a418637` na Etapa 1). Corredor futuro relatado: Praia da Conceição (Paulista) → Marco Zero (Recife), ~21,4 km em linha reta (distância relatada pelo coordenador, não medida neste documento; o traçado jogável por ruas/orla será mais longo).

## 1. Traçado proposto (por onde o jogador anda/dirige)

Eixo contínuo pela orla e vias costeiras, do norte para o sul. Nomes de via exatos de cada segmento devem ser confirmados no OSM ao baixar cada trecho — este documento fixa a sequência de lugares, não a geometria.

1. **Praia da Conceição (Paulista)** — bairro Nossa Senhora da Conceição, perto da Igrejinha de Nossa Senhora da Conceição (relatada como de 1842, em pedra, na Rua João Sérgio de Farias, em frente à praia; conferir em fonte oficial/foto de campo antes de modelar como marco fiel). Início do corredor: areia, coqueiral, casas de veraneio/barracas genéricas (sem marca).
2. **Nossa Senhora do Ó → Pau Amarelo** — Igreja de Nossa Senhora do Ó junto à rodovia costeira (relatada); Forte de Nossa Senhora dos Prazeres (Forte de Pau Amarelo) à beira-mar (relatado como séc. XVIII; datas variam entre fontes — não travar data no jogo sem fonte oficial). Orla urbana, barracas genéricas.
3. **Janga → Enseadinha → divisa com Olinda (Rio Doce/Paratibe)** — orla com calçadão/ciclovia relatados no Janga, recifes/diques de contenção relatados, residências. Ponte/divisa como ponto de transição de trecho.
4. **Olinda orla → Sítio Histórico** — subida ao casario colonial já existente no mundo atual (Quatro Cantos, Rua do Amparo, Prudente de Morais, Alto da Sé). Este é o trecho-âncora já construído; o corredor **conecta** nele, não o substitui.
5. **Olinda → Recife Antigo** — descida pelo Varadouro/Carmo e eixo viário costeiro até o bairro do Recife. Trecho mais urbano/denso; prédios genéricos fora dos marcos, sem logotipo.
6. **Recife Antigo / Marco Zero (Praça Rio Branco)** — praça ampla, Rosa dos Ventos no piso (obra de Cícero Dias relatada — reproduzir só como padrão geométrico genérico de rosa-dos-ventos, sem copiar a obra), casarões coloridos ao redor, Rua do Bom Jesus, vista para o estuário e Parque das Esculturas ao fundo (silhueta genérica, sem copiar escultura protegida).

Fontes textuais consultadas para a sequência de lugares (consulta, licença não livre, nada extraído):
- https://www.viagensecaminhos.com/paulista-pe/ — praias de Paulista (Enseadinha, Janga, Pau Amarelo, Conceição, Maria Farinha), Igrejinha da Conceição relatada de 1842, Forte de Pau Amarelo, orla do Janga com calçadão/ciclovia relatados.
- https://pt.wikivoyage.org/wiki/Paulista_(Pernambuco) — Praia da Conceição entre Nossa Senhora do Ó e Maria Farinha, igreja perto da beira-mar, casas de veraneio/barracas, coqueiros; acesso PE-01/PE-15/PE-22 relatado.
- https://www.ferias.tur.br/cidade/5384/paulista-pe.html — Igreja Nossa Senhora da Conceição na Rua João Sérgio de Farias (relatado), Forte de Pau Amarelo, praias.
- https://pernambucosecreto.com/marco-zero-recife-o-coracao-e-seus-pontos-turisticos-imperdiveis — Marco Zero = Praça Rio Branco, Rosa dos Ventos, casarões coloridos do Recife Antigo, Rua do Bom Jesus.
- https://www.civitatis.com/blog/pt-br/o-que-fazer-recife/ — Marco Zero na Praça Rio Branco, Rua do Bom Jesus de paralelepípedos e casarões coloridos.

Verificado × relatado: a **sequência geográfica** Conceição → Ó/Pau Amarelo → Janga → Olinda → Recife Antigo é consistente entre as fontes e com o pedido do dono. Datas de igreja/forte, nomes exatos de via por segmento e qualquer contagem são **relatados/não verificados** até baixar OSM e conferir marcos em fonte oficial ou foto de campo.

## 2. Trechos/fases executáveis (um por vez, com aprovação do dono)

Cada trecho só entra depois de: (a) OSM baixado, (b) PE3D do trecho baixado ou fallback declarado, (c) preview provado no celular, (d) palavra do dono para seguir ao próximo. Ordem sugerida do já-pronto para fora, para nunca quebrar o mundo atual:

- **Fase 4.0 — Infra de tiles (sem mapa novo):** fatiar o mundo atual do Sítio Histórico em tiles com streaming/LOD (seção 3) e provar no A56 que anda igual ou melhor. Sem isso, corredor vira um JSON gigante que o celular não aguenta.
- **Fase 4.1 — Olinda orla ↔ Sítio Histórico:** ligar o casario existente à orla de Olinda (descida/subida jogável). Reaproveita acervo PE3D atual (Olinda+entorno).
- **Fase 4.2 — Recife Antigo / Marco Zero:** destino final como “ilha” detalhada (praça, Bom Jesus, casarões genéricos coloridos), inicialmente ligada por rota simplificada; detalhe só no entorno da praça.
- **Fase 4.3 — Janga/Pau Amarelo:** orla de Paulista sul, forte como marco genérico de pedra, calçadão, coqueiral, residências genéricas.
- **Fase 4.4 — Conceição/Ó:** início do corredor, Igrejinha como marco, praia e coqueiral; fecha o eixo.
- **Fase 4.5 — Ligação contínua e polimento:** costurar trechos sem tela de carregamento visível, minimapa/placas genéricas, spawn/teleporte entre marcos, teste de travessia completa a pé e de carro.

Se performance ou dado faltar, trecho entra em modo “cenário de passagem” (rua + volumes genéricos + vegetação) e o detalhe vem depois — nunca travar o corredor inteiro por um marco.

## 3. Tiles com streaming + LOD para Three.js no celular

### Grade
- **Tile de mundo: 256 m × 256 m** (meta declarada). Corredor é linear: carregar só tiles ao redor do jogador, não a faixa inteira. Origem única em UTM 25S/SIRGAS2000 convertida para metros locais (x/z) na geração; cada tile é arquivo próprio (JSON binário/GLB gerado offline — formato a decidir na Fase 4.0, preferindo o que o pipeline atual já emite).
- **Anéis de detalhe (metas declaradas):**
  - **Perto (0–180 m):** prédios com fachada procedural completa (vãos, moldura, sacada), rua/calçada detalhadas, vegetação individual, postes/fios moderados.
  - **Médio (180–450 m):** prédios como volumes com cor de fachada/telhado e vãos simplificados (textura procedural atlas ou cor + poucos vãos), árvores como copa instanciada, sem fios.
  - **Longe (450–1.200 m):** volumes simples com cor média, terreno, mar, skyline; sem vãos.
  - **Além de 1.200 m:** só terreno/mar/céu e silhuetas de marcos (igreja/forte/torres) como impostores simples. Fog/haze leve azulado na distância (dossiê de referências §7), nunca névoa densa.
- **Streaming:** fila de carregamento por distância, no máximo **2 tiles carregando por vez** (meta), descarregar tile além de ~700 m do jogador (meta) liberando geometria/textura (`dispose`). Pré-carregar na direção do movimento (carro rápido pede raio maior que a pé: escalar raio pela velocidade, com teto).
- **Instancing obrigatório:** árvores/coqueiros, postes, casas genéricas repetidas e blocos de paralelepípedo (via textura, não geometria) com `InstancedMesh`; fachadas por atlas de textura procedural compartilhado, não textura por prédio.

### Orçamento por tile (metas declaradas, não medição — validar no A56)
| Item | Perto | Médio | Longe |
|---|---|---|---|
| Triângulos por tile | ≤ 120 mil | ≤ 35 mil | ≤ 8 mil |
| Draw calls por tile | ≤ 40 | ≤ 15 | ≤ 6 |
| Memória GPU estimada por tile | ≤ 24 MB | ≤ 8 MB | ≤ 2 MB |
| Tiles residentes típicos | 4–9 no anel perto+médio (meta) | — | fundos simples |

Teto de quadro (meta): ~600 mil triângulos e ~250 draw calls visíveis no celular; se estourar, primeiro corta vãos/sacadas do anel médio, depois vegetação, nunca a rua onde o jogador está. Texturas: atlas ≤ 2048² por material compartilhado (meta), compressão quando o formato permitir, sem textura fotográfica de terceiro.

Colisão/navegação: colisão simples por caixa dos prédios do anel perto + altura do terreno do tile; fora do anel perto, sem colisão fina (jogador não alcança antes do tile promover de LOD). Spawn e marcos sempre em tile “perto” forçado.

## 4. Fontes por trecho

Base comum (ver `docs/FONTES_DE_DADOS.md`): OSM via Overpass (`tools/fetch_osm.py`, ODbL, atribuição no produto); PE3D MDE/MDT raster 1 m UTM 25S/SIRGAS2000 para altura de prédio (p90 de MDE−MDT na planta OSM; p97 em igrejas) e terreno (mediana do MDT); fallback de elevação Terrain Tiles/Tilezen onde não houver PE3D, declarado no produto; Mapillary CC BY-SA e fotos de campo próprias para cor/ritmo de fachada (amostragem visual, sem copiar textura); Wikimedia/IPHAN só com licença conferida por arquivo.

- **Acervo PE3D atual (verificado no doc local):** Olinda inteira + margem, aprox. lat -8,06..-7,94, lon -34,93..-34,82, 29 folhas únicas MDE+MDT baixadas em 21–22/12/2026. Cobre o Sítio Histórico e entorno; **não** cobre Paulista (Conceição/Janga/Pau Amarelo) nem o Recife Antigo/Marco Zero em detalhe — folhas de Paulista e Recife **ainda a baixar com login do dono** no portal `pe3d.pe.gov.br` (cadastro gratuito; produtos MDE/MDT raster e ortofoto — ortofoto só como consulta de implantação/cor média se os termos permitirem, sem redistribuir raster bruto; confirmar termos antes de uso comercial, como já registrado no doc local).
- **Conceição/Ó/Pau Amarelo/Janga (Paulista):** OSM Overpass do recorte costeiro; PE3D folhas de Paulista a baixar; Mapillary/fotos de campo da orla, Igrejinha, Igreja do Ó e Forte (marcos). Sem foto de campo, marco entra genérico e rotulado.
- **Olinda (orla + Sítio Histórico):** OSM + PE3D já baixado; paleta/ritmo da Etapa 2 (`pesquisa-fachadas.md` + dossiê de referências).
- **Recife Antigo/Marco Zero:** OSM Overpass do bairro do Recife; PE3D folhas de Recife a baixar; fotos de campo/Wikimedia conferido para casarões da Praça Rio Branco e Rua do Bom Jesus (cor por trecho, sem marca de loja/banco/museu sem autorização — volumes e cores genéricas, placas inventadas genéricas ou nenhuma).
- **Mar/praia/rios:** linha de costa e hidrografia do OSM; areia/coqueiral procedurais; nenhum dado Google.

Consulta pública sobre o PE3D (verificado na busca): portal com cadastro gratuito e download de produtos (ortofoto, MDE/MDT) — https://srhs.pe.gov.br/programas-acoes/pe3d e https://www.apac.pe.gov.br/pe3d . Termos de uso comerciais: confirmar no portal antes de lançar (já é pendência registrada em `FONTES_DE_DADOS.md`).

## 5. Pipeline reaproveitando o existente

Reaproveitar, sem reescrever do zero (ferramentas citadas nos docs locais; conferir nomes/flags no repo ao executar):
1. `tools/fetch_osm.py` — baixar OSM por recorte/trecho (Overpass), um arquivo por trecho, com data do download registrada.
2. `tools/pe3d_heights.py` — alturas MDE−MDT por planta OSM e terreno MDT, mosaico preguiçoso de folhas; prédio com `hSrc: "pe3d"` quando medido, estimado declarado quando não.
3. `build_world.py` (citado no pedido como existente; confirmar caminho no repo) — gerar mundo; **evoluir** para emitir tiles 256 m + LODs (perto/médio/longe) + manifesto de tiles (origem UTM, bounds, marcos, atribuições), em vez de um mundo monolítico.
4. Validação por trecho: contagem real de prédios/altura medida × estimada **depois** de rodar (nunca antes), tamanho de tile, triângulos/draw calls medidos no preview, teste no A56 (a pé e de carro), prova desktop+mobile.
5. Atribuições no produto por trecho: OSM contributors (ODbL), PE3D/APAC, Tilezen se fallback usado, Mapillary/fotógrafos CC BY-SA quando amostragem vier deles.

Dados brutos PE3D continuam fora do repo (`data/raw/pe3d/`, gitignored, inventário local), como hoje; só derivados (alturas/terreno/tiles) entram.

## 6. O que falta do dono

1. **Login PE3D** para baixar as folhas de Paulista e de Recife (MDE+MDT raster; ortofoto só se decidir usar como consulta) — ele digita a senha no navegador/portal, nunca em chat; arquivos vão para `data/raw/pe3d/`.
2. **Fotos de campo** dos trechos novos: Igrejinha da Conceição e entorno, Igreja do Ó, Forte de Pau Amarelo, orla do Janga, Praça Rio Branco/Rua do Bom Jesus (frentes retas, luz do dia, sem rosto/placa em destaque). Sem foto, marco é genérico.
3. **Aprovação de cada trecho/fase** (4.0 → 4.5), uma por vez, com preview provado; merge/deploy de produção só com palavra específica.
4. Decisão sobre **spawn inicial** do corredor (Conceição, Quatro Cantos ou Marco Zero) e se haverá teleporte entre marcos desde a primeira versão.
5. Confirmar se ortofoto PE3D pode ser usada como consulta de cor média de telhado/vegetação (termos do portal) ou se fica só MDE/MDT.

## 7. Riscos e mitigação

- **Performance no A56:** corredor longo + cidade densa estoura memória/draw calls. Mitigação: tiles/LOD da seção 3, instancing, atlas compartilhado, teto de quadro com corte progressivo, teste real por fase — meta não é medição, só vale depois de rodar no aparelho.
- **Licenças:** OSM ODbL exige atribuição e base derivada sob ODbL se distribuída; PE3D exige atribuição e confirmação de termos comerciais; Mapillary/Wikimedia por arquivo (CC BY-SA obriga atribuição e compartilhamento igual do derivado quando aplicável); Google proibido como fonte. Mitigação: manifesto de fontes por tile/trecho e tela de créditos.
- **Marcas sem autorização:** orla e Recife Antigo têm comércio, bancos, museus, parque aquático e barracas com nome. Mitigação: fachada genérica, placa genérica inventada ou nenhuma, nenhum logotipo/nome real de empresa.
- **Dado OSM incompleto fora do centro:** Paulista/orla e periferia podem ter planta sem altura, rua sem nome, prédio faltando ou desatualizado (limite já registrado em `FONTES_DE_DADOS.md`). Mitigação: altura PE3D onde houver, estimativa declarada onde não, correção factual no próprio OSM quando for fato do mundo real, e trecho em modo cenário de passagem até conferir em campo.
- **Marco histórico errado:** datas/formas de igrejas e forte variam entre relatos. Mitigação: modelar volume genérico reconhecível, sem placa com data, até fonte oficial/foto de campo confirmar.
- **Escopo:** 21,4 km em linha reta viram muito mais por rua. Mitigação: fases independentes jogáveis, cada uma entregue e aprovada antes da próxima; corredor contínuo é a última fase, não a primeira.

## 8. Critério de pronto por trecho

Preview acessível, travessia a pé e de carro sem queda de tile, marcos reconhecíveis sem marca, créditos de fonte visíveis, números medidos (prédios, altura PE3D × estimada, triângulos/draw calls no A56) registrados no PR do trecho, e palavra do dono para merge/deploy. Sem isso, trecho é rascunho — não anunciar como pronto.

## 9. Área ampliada pelo dono (24/12/2026): miolo Olinda/Recife

Palavras do dono: *"Com uma área abrangendo: salgadinho, campo
grande, encruzilhada, aflitos, Arruda, marco zero, conde da boa
vista, rua da aurora, parque 13 de maio e etc..."*

Ou seja: **não é só a faixa costeira** Conceição→Marco Zero. A área
é um polígono do litoral de Paulista ao centro do Recife, com
largura inland até Arruda/Campo Grande/Encruzilhada/Aflitos. As
Etapas 2/3 (piloto Quatro Cantos + avatar/carro) não mudam; isto
redefine o escopo e a ordem da Etapa 4.

### Referências geocodificadas (24/12/2026, relatadas pelo coordenador)

| Ponto | Lat, lon |
|---|---|
| Praia da Conceição (Paulista) | ~-7,874, -34,832 |
| Salgadinho (Olinda) | -8,0249, -34,8644 |
| Arruda (Recife) | -8,02507, -34,88888 |
| Parque 13 de Maio | -8,05691, -34,88339 |
| Marco Zero | -8,0629, -34,87151 |

Campo Grande, Encruzilhada, Aflitos, Av. Conde da Boa Vista e Rua
da Aurora entram pelo nome do bairro/eixo; coordenada exata de cada
marco só ao baixar o OSM do trecho (não inventar aqui).

### Bbox/polígono proposto (meta de recorte, a confirmar no OSM)

- **Bbox de trabalho:** lat **-8,075 .. -7,865**, lon
  **-34,905 .. -34,815** (≈23 km norte-sul × ≈10 km leste-oeste;
  dimensões derivadas das coordenadas acima, não medição de área
  jogável). Cobre Arruda a oeste com margem, a costa a leste com
  faixa de mar, Conceição ao norte e Marco Zero/centro ao sul.
- **Polígono jogável** (tiles só onde há cidade/eixo; mar e vazio
  fora): Conceição → orla de Paulista (Ó/Pau Amarelo/Janga) →
  orla de Olinda → Salgadinho → eixo Encruzilhada/Campo
  Grande/Arruda/Aflitos → Av. Conde da Boa Vista → Rua da
  Aurora/Parque 13 de Maio → Marco Zero/Recife Antigo → fecha pela
  costa. Tile fora do polígono não é gerado nem baixado.
- Tiles de 256 m e anéis de LOD da seção 3 valem igual; o que muda
  é a **quantidade de tiles potenciais** e a ordem de construção:
  construir por eixo/bairro jogável, nunca o bbox inteiro de uma vez.

### Trechos por bairro/eixo (ordem de construção sugerida)

1. **Eixo âncora já pronto:** Sítio Histórico de Olinda (Quatro
   Cantos/Amparo/Prudente/Alto da Sé) — piloto das Etapas 2/3.
2. **Salgadinho + orla de Olinda:** liga o casario à orla e ao eixo
   sul; reaproveita acervo PE3D atual (Olinda+entorno).
   Marco hero: orla/calçadão e vista do Sítio Histórico.
3. **Encruzilhada → Campo Grande → Arruda → Aflitos:** miolo
   residencial/comercial genérico (sem marca), avenidas largas com
   canteiro/árvores. Marcos hero: cruzamentos principais e igrejas
   de bairro como volumes genéricos até foto de campo confirmar.
4. **Av. Conde da Boa Vista → Rua da Aurora → Parque 13 de Maio:**
   centro do Recife. Marcos hero: **Parque 13 de Maio** (verde,
   lago/alamedas genéricos), **Rua da Aurora** com vista do
   Capibaribe e casarões coloridos genéricos, **Conde da Boa Vista**
   como avenida de prédios altos genéricos sem logotipo.
5. **Marco Zero / Recife Antigo:** Praça Rio Branco, Rua do Bom
   Jesus, casarões coloridos genéricos (seção 1, item 6).
6. **Orla norte:** Janga/Pau Amarelo/Ó/Conceição (fases 4.3/4.4),
   fechando o eixo costeiro até a Praia da Conceição.
7. **Costura contínua:** travessia Conceição→Marco Zero e também
   Sítio Histórico→Arruda→centro sem tela de carregamento, minimapa
   por bairro, teleporte entre marcos se o dono aprovar.

Cada trecho segue o critério da seção 8 e só entra com preview
provado + palavra do dono. Bairro fora desta lista entra pelo
"etc." do dono na ordem que ele aprovar, um por vez.

### Fontes por trecho (miolo)

- **OSM (Overpass):** ruas, plantas, praças (Parque 13 de Maio),
  hidrografia do Capibaribe, nomes de bairro/eixo. Conferir
  completude por bairro ao baixar; dado faltante = estimativa
  declarada, nunca inventada.
- **PE3D:** acervo atual cobre Olinda+entorno (lat -8,06..-7,94,
  lon -34,93..-34,82) — Salgadinho e parte do eixo norte do Recife
  podem cair nele, **a confirmar folha a folha**; Paulista e centro
  do Recife (Conde da Boa Vista/Aurora/13 de Maio/Marco Zero) pedem
  folhas novas baixadas com login do dono. Altura MDE−MDT por planta
  como hoje; prédio alto do centro sem retorno válido = altura
  estimada declarada.
- **Mapillary CC BY-SA / fotos de campo do dono:** cor de fachada e
  marcos hero (Parque 13 de Maio, Rua da Aurora, Conde da Boa
  Vista). Sem foto conferida, cor é paleta do trecho e marco é
  volume genérico rotulado.
- **Proibido como fonte:** Google Maps/Street View (só consulta
  visual), logotipo/nome de empresa, banco, loja ou instituição
  sem autorização — fachada genérica sempre.

### Risco novo do miolo

Centro do Recife é denso e alto: prédio alto genérico em quantidade
estoura triângulo/draw call se entrar com fachada detalhada. Mitigação:
anel perto só na rua do jogador, torre como volume com atlas de
janelas procedural no médio/longe, e orçamento por tile da seção 3
validado no A56 antes de abrir cada bairro.
