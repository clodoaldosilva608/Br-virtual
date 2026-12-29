# Roadmap de realismo — Olinda Virtual

Ordem do dono em 25/12/2026: refinamento até o nível
**extremamente realista em todos os aspectos**. Este documento é o
contrato de trabalho: estado provado, lacuna, fonte livre, custo no
A56 e ordem das rodadas. **Nada aqui promete fotorrealismo sem
prova**: cada rodada só vira "pronto" com build + auditoria medida +
prova visual no preview + teste do dono no A56.

Legenda: **V** = verificado neste ambiente/preview · **R** =
relatado/documentado, não reverificado aqui · **N** = não testado.

Contratos visuais do dono (referência local, não copiada ao repo):
hatch compacto 4 portas vermelho vivo, faróis grandes com projetor,
grade preta, neblina, rodas de liga prateadas multirraios, vidros
levemente escuros, lanternas vermelhas, aerofólio discreto, placa
branca sem texto, sem logotipo; avatar moreno de cabelo curto
cacheado com degradê, barba curta, camiseta off-white, jeans azul
slim com barra dobrada, tênis branco sem marca, relógio preto no
pulso esquerdo, cordão prateado com cruz, pulseira no direito e
tatuagem no braço direito.

## Matriz por aspecto

| Aspecto | Estado atual | Lacuna p/ extremamente realista | Fonte livre necessária | Custo A56 / técnica |
|---|---|---|---|---|
| Terreno/relevo | MDT PE3D 1 m, grade ~13 m, malha cheia no celular (V código; V preview parcial) | Grade de 13 m achata barranco/meio-fio natural; sem orto o chão é cor por cota/uso | PE3D MDT/MDE + orto PE3D quando disponível; fotos próprias | Terreno já ~425 mil tris no eixo (R/V dados); detalhe só perto (normal/roughness Refino 5) |
| Ruas/calçadas | Fita por via OSM, greide suavizado, paralelepípedo/asfalto/calçada/meio-fio procedurais (V) | Repetição de textura, sem remendo/buraco por trecho real, calçada sem rampa/tátil por esquina | OSM (surface, width, sidewalk), Mapillary/fotos próprias p/ trechos-chave | Textura compartilhada + PBR derivado (Refino 5); geometria fundida por lote |
| Prédios/fachadas/telhados | Planta OSM + altura PE3D 98,6% no eixo, derivados nDSM, fachada completa perto, atlas longe (V dados/código) | Cor de parede/telhado sem orto no eixo é paleta semeada; janela é ritmo típico, não a janela real; sem varanda/grade por casa | Orto PE3D, Mapillary, fotos próprias dos marcos; OSM building:colour/levels | Streaming por tile, impostor longe; janela barata só no raio detail |
| Vegetação | Coqueiro curvo/folha em fita, mangue com raízes, copa com galhos, tufos e sombra de contato instanciados (V código Refino 7; N visual) | Copa ainda é massa low-poly; sem espécie/posição real fora de área OSM; tufo não é fio de grama | OSM natural/tree_row/wetland, nDSM p/ copa alta, fotos próprias | Instancing/LOD detail; coqueiro 648 tris, mangue 232, tufo teto 1.500/lote |
| Mar/praia/rio/mangue | Shader por profundidade MDT, arrebentação/espuma (V código; N visual completo) | Sem onda com geometria, maré, reflexo de céu dinâmico nem areia molhada por cota fina | MDT PE3D (cota), fotos próprias da orla | 1 draw call; detalhe no fragmento com fade por distância |
| Céu/luz/sombras | Ciclo amanhecer/dia/entardecer/noite por relógio real ou hora fixa, lua/estrelas, janelas/postes/faróis acesos (V código Refino 7; N A56) | Lua sem fase real, nuvem sem sombra no chão, AO só de contato/vertex | Relógio do aparelho + posição solar aproximada de Recife | 0 draw novo no céu/janelas; halo/pool/cone instanciados; 1 SpotLight do jogador |
| Avatar | GLB CC0 customizado + rig procedural, cabelo/barba instanciados, acessórios do conceito (R modelo; V código) | Malha única sem morph facial/mão articulada; roupa sem simulação; tatuagem é textura | Modelo próprio/livre com rig e morphs; fotos do dono só com consentimento dele | 1 skinned mesh + instâncias de cabelo; animação procedural sem deslizar |
| Carro exterior/interior | Hatch GLB vermelho + detalhes procedurais (farol, grade, rodas, vidros), cockpit com volante/mãos (R modelo; V código) | Carroceria é malha única: porta/capô não abrem, interior é cockpit sobreposto, sem espelho funcional | Modelo próprio/livre por partes; conceito do dono como contrato | Clearcoat contido, rodas separadas girando/esterçando; interior só no modo carro |
| Mobiliário urbano | Postes/fios, mobiliário Refino 5 e sinalização Refino 6 perto do jogador (V código) | Posição é ritmo/hierarquia, não inventário real; sem abrigo/banco por ponto OSM ainda | OSM (traffic_signals, bus_stop, bench, waste_basket), fotos próprias | Instanciado, teto por lote/pool, LOD detail/perto |
| Sinalização | Nome real OSM em atlas dinâmico, semáforo/PARE/preferência inferidos por hierarquia, zebra + retenção (V código/dados eixo; N visual) | Inferência pode divergir do inventário; sem oneway/maxspeed no recorte; marca não vira fachada | OSM name/highway + traffic_signals/oneway/maxspeed quando o pipeline trouxer | Atlas 5,33 MiB, pools 32 esquinas/20 semáforos, 10 draws |
| NPCs/tráfego | 36 carros + 56 pedestres dinâmicos perto do foco, rota/fila/semáforo/colisão simples; estacionados do piloto (V código; N A56) | Sem motorista, seta, ônibus/moto, preferência completa sem semáforo nem contagem real | OSM vias/cruzamentos; nenhuma fonte externa de tráfego | Instancing, spawn 75–265 m, descarte 340 m, 17 draws |
| Som | Síntese WebAudio: mar/vento/rua/pássaros/passos/motor, volume/mudo no painel (V código; N aparelho) | Síntese não é gravação do lugar; sem buzina, comércio, chuva ou voz | Gravações próprias/livres (CC0) se o dono quiser elevar | Só após gesto; 0 arquivo, ~18 nós, buffer ~0,37 MiB |
| HUD/controles | Mobile sem sobreposição medido, câmera interior corrigida (V auditoria; N A56 pós-correção) | Sem prova desktop/paisagem completa; acessibilidade (fonte/escala) por auditar | Teste do dono no A56 + prova desktop | DOM leve; nada de framework novo |
| Desempenho | LOD/streaming por qualidade auto/manual, code-splitting, progresso real de bytes (V build/auditoria Refino 7) | FPS/heap do eixo completo **não medidos** (N); vendor Three >500 kB bruto | Medição no A56 do dono; overlay de diagnóstico já existe no código | Maior chunk do app 77,5 kB; A56 nasce equilibrado e adapta por FPS medido |

## Ordem das próximas rodadas

1. **Refino 5 (esta)**: materiais PBR baratos + luz de Recife +
   mobiliário instanciado + avatar/carro no contrato visual.
2. **Prova no preview completo + A56** (26/12): costura, mar,
   fachadas, avatar assentado, interior, controles, mobiliário.
   Defeito provado vira correção antes de aspecto novo.
3. **Orto/fotos próprias**: cor real de telhado/parede no eixo e
   marcos (igrejas, Quatro Cantos, Marco Zero) com foto do dono ou
   Mapillary — maior salto de "é o lugar de verdade".
4. **Refino 6 (esta rodada)**: sinalização com nome real,
   semáforos inferidos declarados, tráfego/pedestres dinâmicos e
   som procedural — prova no preview/A56 antes de expandir.
5. **Pipeline OSM completo**: trazer traffic_signals, oneway,
   maxspeed, bus_stop/bench quando a fonte permitir, substituindo
   inferência por inventário onde houver dado.
6. **Refino 7 (esta rodada)**: ciclo de luz completo,
   vegetação/orla e desempenho/carregamento — prova no preview/A56
   antes de expandir noite para interior/NPC com motorista.
7. **Avatar/carro por partes** (mão/rosto, portas/interior real)
   quando houver modelo próprio/livre — limite do GLB atual está
   documentado em `docs/REFINO-5.md`.

Regras permanentes: 100% Free; OSM + PE3D + Mapillary/fotos
próprias; Google só referência visual declarada; marca comercial
não vira fachada/logotipo; um deploy por vez; merge/produção só
com palavra específica do dono.

8. **Refino 8 (26/12, screenshots do A56)**: procedural corrigido
   na causa — interior sem casca/teto bloqueando e cluster sem
   esticar, variação por quarteirão de 112 m correlacionada
   (prédios/ruas/vegetação), fbm multi-escala em terreno/áreas/mar
   sem costura nem slab/espinhos, rótulos contra retângulos reais
   do HUD, NPC crível sem cor de brinquedo, carro em proporção real
   e sombra de contato legível. Detalhe em `docs/REFINO-8.md`;
   prova é preview + A56 antes de expandir.

9. **Refino 9 (26/12, prova mobile/desktop)**: Acelerar/HUD íntegros,
   cluster/volante/mãos legíveis, Entrar com guia, spawn/saída seguros,
   carro externo fechado, rótulos deduplicados, noite legível, pés e
   sombra assentados, telhados sem ápice/sobreposição, cunhas verdes
   recortadas e placas maiores. Detalhe em `docs/REFINO-9.md`; sem
   deploy até teste A56 do Refino 8 e palavra para próximo preview.

10. **Refino 10 (26/12, screenshots A56 15:53)**: vista aérea com
    densidade de rótulos por zoom (níveis 0/1/2 + teto por faixa/
    tela, ponto laranja fora da vista aérea e dentro da colisão a
    pé), placa branca ao sul corrigida na causa (fade de borda e
    saia por contexto escuro com manchas, disco manchado com névoa
    só no horizonte, mar mais profundo) e barra aérea em uma
    fileira de 44 px. Detalhe em `docs/REFINO-10.md`; sem deploy
    até palavra do dono para preview único Refino 9+10.

11. **Refino 11 (26/12, prova desktop)**: jogável cedo — downloads
    em paralelo + preload, parse sem concatenação quadrática,
    núcleo do entorno primeiro e resto em fila priorizada, grades
    espaciais cacheadas, minimapa estático em cache, banner finito
    sem contagem subindo; E/botão Entrar sempre com feedback
    (distância/direção); sombra consistente à tarde; rótulo longo
    sem vazar atrás do painel, atalhos/painel com indicação de
    rolagem; saia norte/oeste em encosta exponencial sem penhasco,
    disco leste/sudeste como leito do mar sem faixas; spawn
    pontuado fora da pista com folga de laje/fachada e câmera
    legível. Detalhe em `docs/REFINO-11.md`; sem deploy até palavra
    do dono para o próximo preview.

12. **Refino 12 (26/12, dono mandou continuar local)**: marcos P1
    genéricos por tipo real sobre planta/área OSM (estádio/clube,
    culto, escola/hospital, praça/parque/Largo) com associação
    honesta POI↔planta, recuo comprovado, tetos e fila de segundo
    plano; fachada de rua com recesso profundo, entrada/marquise
    por uso, grade/varanda, platibanda/tubo/medidor sob teto duro
    de 384/128 tris extras por prédio e 0 draw novo; avatar/carro
    por partes (tênis/cuff/costuras, projetor/seta/costuras/placa
    sem texto, interior com costura/pedais/retrovisor contido);
    rua viva com pegada inteira provada, abrigo genérico só em
    calçada larga comprovada, gola/grade de muda, desgaste
    recortado e pintura/rampa só em esquina comprovada. Detalhe
    em `docs/REFINO-12.md`; sem deploy até palavra do dono para
    preview único Refino 11+12. Próximo salto real continua sendo
    orto/foto/Mapillary + prova A56, não geometria cega.

13. **Refino 13 (26/12, dono mandou continuar local)**: avenidas
    P2 provadas pela geometria — pista dupla pareada por nome/
    hierarquia/paralelismo (Norte, Beberibe, Presidente Kennedy,
    João de Barros, Estrada Velha de Água Fria) com canteiro
    derivado, seção única pista/calçada/árvore/poste/mobiliário,
    sinalização por hierarquia, refúgio de travessia, frente
    comercial sem placa e baia só provada; zero canteiro sem prova
    (Agamenon/canal, Rosa e Silva, José dos Anjos). Tráfego com
    fila/conversão/preferência/seta/freio e pedestre que atravessa
    com brecha, áudio por proximidade ligado. Luz por elevação sem
    pop sol→lua, sombra/env/névoa contidos e PBR multi-escala com
    presets adotados. Dinâmica do carro por pedal/ladeira, colisão
    varrida com deslize, câmera sem salto/clipping e HUD medido
    360/390/540 + paisagem. Detalhe em `docs/REFINO-13.md`; sem
    deploy até palavra do dono para preview único 11+12+13.
    Próximo salto real continua orto/foto/Mapillary + prova A56.

14. **Refino 14 (26/12, dono mandou continuar local)**: física e
    colisões de vida real — mundo sólido com altura real da peça
    (prédio, tronco, poste, placa/semáforo, abrigo com frente
    aberta, banco/lixeira/balizador/floreira/sebe macia, muro/
    portão de lote, grade/gradil de marco/praça, NPC e
    estacionado) em grade espacial de 8 m registrada por lote
    sem bloquear o carregamento cedo; varredura anti-túnel,
    deslize em parede, canto sem prender, degrau/soleira/
    meio-fio transponíveis e marquise que não bloqueia. Avatar
    com gravidade 9,81, pulo humano, queda/pouso, atrito por
    superfície (asfalto/paralelepípedo/calçada/terra/grama/
    areia/lama/água/interior), ladeira e parede de terreno sem
    teleporte. Carro com massa declarada, freio/curva saturados
    em mu·g, transferência de peso contida, dano visual contido
    por energia e empurrão em NPC; pedestre desvia/para e não
    atravessa prédio/carro, tráfego freia p/ obstáculo e não
    entra em calçada/prédio. Gancho físico de soleira só onde
    há marco/interior associável, pronto p/ interiores do
    Refino 15. Simulação sintética medida do código embarcado
    em `tools/refino14_audit.py`; detalhe em
    `docs/REFINO-14.md`; sem deploy até palavra do dono para
    preview único 11+12+13+14. Próximo: Refino 15 (interiores
    de repartições públicas detalhados) + prova A56.

15. **Refino 15 (26/12, dono mandou continuar local)**: interiores
    detalhados de repartições públicas por tipologia real
    associável (escola, saúde, repartição/atendimento, cultura/
    biblioteca/museu genérico) sobre o gancho de soleira do
    Refino 14 — só com POI+planta fortes, porta voltada à rua
    comprovada e soleira transponível; sem planta interna real é
    tipologia declarada dentro da planta existente, sem nome de
    órgão/marca/escudo. Recepção/espera/balcão-guichê/senha
    genérica/corredor/salas por tipo (aula/consulta/atendimento/
    leitura)/banheiros/copa/arquivo, placas internas genéricas,
    extintor/saída, acessibilidade contida (tátil, giro livre,
    balcão rebaixado, barra de apoio), NPCs genéricos com
    orçamento (atendente + visitante/paciente/aluno, máx 4),
    colisão interna completa no PhysicsWorld (divisória/balcão/
    móvel/NPC, corredor livre), entrar na soleira e sair com
    retorno seguro à rua, câmera sem clipping em divisória, som
    interior contido (rua abafada, murmúrio, chamada de senha) e
    streaming só ao entrar/descartar ao sair. Medido no eixo
    local: 55 elegíveis (escola 19/32, saúde 23/25, repartição
    10/11, cultura 3/5), máx 8.814 tris/6 draws do interior/55
    colisores, circulação BFS livre em 55/55. Detalhe em
    `docs/REFINO-15.md`; sem deploy até palavra do dono para
    preview único 11+12+13+14+15. Próximo salto real continua
    orto/foto/Mapillary + prova A56.

16. **Refino 16 (26/12, dono mandou continuar local + visão
    “Criar Olinda no FiveM”)**: realismo restante do mapa
    construído e fundação jogável da plataforma/digital twin
    progressivo (Centro Histórico → Olinda → Recife → RMR →
    PE → Brasil). Núcleo puro independente do motor
    (`src/urban-core.ts`: dados reais/simulação/interação/
    presença) com presença comercial/serviço/repartição
    desativada até aceite registrado — sem catálogo/preço/
    pedido/protocolo inventados. P3 casa/conjunto com
    lote/varanda/caixa d'água/antena/quintal e variação por
    quarteirão (eixo: casa 6.842/7.194, conjunto 403/403,
    máx 154/176 tris, 120 assinaturas, 0 invasão); P4 torres
    com embasamento/pilotis/garagem genérica/varandas/topo
    (492/492, máx 494 tris, sem nome de edifício); orla/rio/
    mangue só onde área OSM comprova (eixo: 444 peças/1.816
    tris/2 barcos; praia/mangue sintéticos); interior
    comercial genérico por tipologia com caixa desativado
    (129 elegíveis, máx 2.348 tris/5 draws, circulação
    129/129, presença desativada 129/129) e repartição com
    fluxo demonstrativo sem vínculo oficial. P0/P1 do preview
    9+10: spawn do carro alinhado com corredor frente/ré
    provado, luz contínua (1 s + transição manual 2,5 s +
    piso noturno legível), teleporte trazendo o carro ou
    avisando, atalho com contexto de via, câmera Ombro
    mantendo avatar sem clipar. P2 e prova visual A56/desktop
    ficam p/ Refino 17/preview. Detalhe em
    `docs/REFINO-16.md`; sem deploy até palavra do dono para
    preview único 11+12+13+14+15+16.

17. **Refino 17 (26/12, dono mandou continuar local)**: fila
    explícita P1/P2 do preview 9+10 corrigida na causa.
    P1: detalhe de fragmento do chão (manchas 3 escalas, lote
    genérico girado, copa/canal de mangue, corrente de água)
    sem draw novo, hillshade do gradiente MDT, saia com 10
    anéis densos + jitter tangencial anti-listra (eixo:
    33.912 tris), mar com piso de ondulação/corrente/glitter
    na aérea — sem inventar geografia/cor fora do recorte.
    P2: HUD que cabe por construção (`hudTopLayout`, medido
    320–1024 px com safe-area) e botão esquerdo dentro da
    safe-area; chips com distância/estado ativo e minimapa
    com norte/escala/rumo consistentes; rótulo com oclusão
    por parede real (desbota, perde prioridade) e teto a pé
    10/16; fachada/telhado sem clone (eixo: 10.165
    assinaturas/10.313 prédios, fase de ritmo, jitter largo);
    carro NPC deformado não-boxy (corpo 272/cabine 224 tris);
    avatar com movimento secundário defasado e sombra não
    mais sobrescrita a 0,62; atalho pousa com tráfego/
    pedestre reposicionados (24–95/15–72 m) e placa já
    selecionada; busca própria ranqueada com sugestões e
    Enter que resolve ou avisa. Detalhe em
    `docs/REFINO-17.md`; sem deploy até palavra do dono para
    preview único 11+12+13+14+15+16+17. Próximo salto real
    continua orto/foto/Mapillary + prova A56/desktop.

18. **Refino 18 (26/12, teste desktop 1920×959 sem FPS
    mensurável)**: medidor real opcional (`src/perf-meter.ts`,
    delta bruto de rAF sem clamp, FPS médio/ms por quadro dos
    últimos ~2 s, pior janela de 500 ms e 1% low nos ~10 s só
    com base mínima, por cena a pé/carro/aérea/interior, heap
    JS só rotulado onde `performance.memory` existe; painel ou
    `?fps=1`, nasce desligado; qualidade adaptativa lê o delta
    bruto). Defeitos desktop na causa: spawn inicial provado
    (avatar fora de telhado, carro alcançável por anéis de pose
    segura ≤60 m, `spawnProof` em stats), banner com prazo
    duro de 18 s e aviso que não ressuscita, total de
    construções rotulado enquanto entorno entra, painel/
    minimapa/atalhos sem corte em 1920×959, botão que diz a
    ação ("Abrir vista aérea"/"Voltar a pé"), noite mais
    legível com poça de poste em queda radial sem disco, mar
    menos turquesa/sem faixa dura e área côncava triangulada
    sem laje flutuante, núcleo desktop menor + preload do
    relevo 4.1. Detalhe em `docs/REFINO-18.md`; sem deploy até
    palavra do dono para preview único 11..18 — é nele, no
    A56 e no desktop que o FPS real se mede.

19. **Refino 19 (26/12, dono mandou continuar local)**: Centro
    Histórico como vertical slice jogável/reconhecível por
    associação estrita ao dado nomeado (Alto da Sé, Quatro
    Cantos, Amparo, São Bento, São Francisco, Mercado da
    Ribeira e ladeiras associáveis por POI/planta/rua real +
    declividade medida) — núcleo puro `src/historic-core.ts` +
    builder fundido `src/historic.ts` em segundo plano (2
    draws, teto 2.600 tris/48 colisores por nó e 18.000
    globais, peça só em ponto provado fora de pista/planta):
    placa turística marrom lisa, banco, floreira com
    bougainvillea, banca genérica de toldo sem produto/preço,
    palmeira/mureta de adro, colunata/plataforma do mercado
    só com frente/recuo comprovados e corrimão só em ladeira
    íngreme medida. Pouso com contexto do lugar no HUD e rumo
    p/ marco/porta/rua/morro acima. Interior histórico
    genérico só com POI+planta fortes (igreja com balcão de
    visitante, mercado com bancas genéricas, ateliê do Amparo
    com cavaletes lisos), categoria `marketplace` enterable e
    ponto de presença no balcão em todo interior genérico —
    presença sempre desativada sem aceite (comércio sem
    catálogo/preço, repartição demonstrativa sem vínculo,
    cultura sem visitação/ingresso/horário afirmados). Eixo
    local medido: 0 nó/0 tri/0 draw inventados (base completa
    ausente aqui) e 10 ladeiras reais medidas sem virarem
    Centro Histórico; sintético declarado: 7 nós, 108 peças,
    3.746 tris/2 draws/107 colisores, 0 peça em pista/planta.
    Detalhe em `docs/REFINO-19.md`; sem deploy até palavra do
    dono para preview único 11..19 — é nele, no A56 e no
    desktop que o slice se prova nos lugares reais.

20. **Refino 20 (26/12, dono mandou continuar local)**:
    desempenho e vida por orçamento de cena — núcleo puro
    `src/scene-budget.ts` (cena a pé/carro/aérea/interior ×
    degrau × toque/desktop declaram tetos de draws/triângulos,
    fatias de streaming/background em ms, agentes, rótulos,
    vozes e caixa de sombra; toque q1 a pé 4+2,5 ms contra
    10 ms potenciais de antes) e governador sobre o snapshot
    do medidor do Refino 18 (FPS médio + 1% low/pior janela +
    pressão, sustentação/cooldown/graça de troca de cena/piso
    do aparelho, manual soberano, sem amostras segura
    "medindo" — nenhum FPS/heap de aparelho afirmado).
    Streaming priorizado por distância+rumo/cena (full perto,
    impostor na aérea afastada, downgrade por último) e fila
    de background reordenada pelo foco atual (antes só boot);
    sombra externa desliga no interior e caixa encolhe no
    degrau econômico. Vida sob teto da cena com tick distante
    15/12 Hz (perto/atravessando todo quadro), frenagem NPC
    por velocidade, travessia esperando o jogador, pisca-
    alerta genérico em retenção longa e reativação sem pop.
    Som com pan/abafamento do murmúrio por proximidade,
    snapshot 10 Hz/ambience 15 Hz. HUD derivado da viewport
    (`hudLayout20`, cabe 320–1920 px + paisagem + safe-area),
    avatar com olhar/respiração secundários dentro do rig.
    Eixo real medido: vida a pé 25/36 dentro do teto 34/52,
    interior 10/16 no teto, 16 draws/89.984 tris instanciados.
    Detalhe em `docs/REFINO-20.md`; sem deploy até palavra do
    dono para preview único 11..20 — é nele, no A56 e no
    desktop que orçamento × FPS real se calibra.
21. **Refino 21 (26/12, dono mandou continuar local)**:
    preparação de presença comercial/serviço — núcleo puro
    `src/presence21.ts` com a escada mapeado→presença→
    conectado→experiência só como modelo local e aceite
    registrado como pré-condição dura (integração/conteúdo
    recusados sem ele; aceite sozinho não conecta; evidência
    externa referenciada e não guardada; legado 16/19 adaptado
    sem promoção). Painel mínimo no ponto: chips dos estados,
    prévia ordenada do que falta (aceite→integração→conteúdo
    por tipo) e demonstração local desligada por padrão, sem
    rede/storage/cadastro — ligar a demo não é aceite nem
    conexão e o painel nunca registra aceite. Balcão coerente
    (prompt/botão "Balcão", fala demo desligada/ligada rotulada,
    sem catálogo/preço/pedido/protocolo/agendamento reais;
    mesmo no modelo completo nenhuma transação é executada).
    HUD `panelLayout21` cabe 320–1920 px + paisagem + safe-area,
    alvo 48 px, custo declarado 0 draw/0 rede/0 registro. Eixo
    real: 524 POIs mapeados com demo desligada (comércio 322,
    repartição 104, serviço 74, cultura 24), 64 combinações
    booleanas sem violação. Detalhe em `docs/REFINO-21.md`; sem
    deploy até palavra do dono para preview único 11..21 —
    ativar ponto real exige aceite/integração/conteúdo do
    responsável, fora da demo.
22. **Refino 22**: avatar/carro por partes dentro do limite GLB, marcha anti-deslize, mão/sombra/roupa, porta só reveal sem pivô, tráfego/NPC e câmera anti-clip matemáticos; integrado em stats/estado, prova visual pendente.
23. **Refino 23**: bairros só por match exato no dado carregado, acessibilidade contraste/legendas/movimento/alvos/tecla L e HUD sem corte; 7 bairros de Olinda sem presença inventada na base local do eixo.
24. **Refino 24**: regressão visual sintética/estrutural e orçamento por cena integrados em stats a cada 2 s, sem FPS inventado e sem baseline de pixel real.
Pacote acumulado 11..24: 57 arquivos (48 do Refino 21 + src/tools/docs dos Refinos 22, 23 e 24; index/main/style/roadmap já estavam no pacote).
25. **Refino 25**: clima simulado declarado (sol/nublado/chuva/vento), molhado, névoa/atrito ligados, maré só com base; não é previsão.
26. **Refino 26**: interiores por 6 tipologias, fila genérica demo, atendente honesto e rotas Dijkstra só no dado fornecido, sem ônibus inventado.
27. **Refino 27**: privacidade/moderação local sem conta/rede/storage/dado pessoal; ativação com aceite/autorização/conteúdo.
Pacote acumulado 11..27: 66 arquivos (57 do Refino 24 + src/tools/docs dos Refinos 25, 26 e 27; index/main/roadmap já estavam no pacote).
28. **Refino 28**: chuva/vento visual e sonoro simulados com orçamento por cena (máx. 3 draws), material molhado por superfície, poças/escoamento declarados sobre via real, vidro do carro com gotas/embaçamento contidos e interior preservado; sem afirmar clima real.
Pacote acumulado 11..28: 69 arquivos (66 do Refino 27 + src/tools/docs do Refino 28; index/main/style/ambience/gameplay/models/building-stream/roadmap já estavam no pacote).
29. **Refino 29**: grafo de rotas ligado às vias locais (cruzamento geométrico vira nó), UI a pé/carro entre pontos reais com distância/tempo estimado declarado e linha no mundo, sem ônibus inventado; interiores/fila/atendente refinados com presença desativada sem aceite.
Pacote acumulado 11..29: 72 arquivos (69 do Refino 28 + src/tools/docs do Refino 29; index/main/style/roadmap já estavam no pacote).
30. **Refino 30**: baseline de regressão estrutural/visual sintética com 7 assinaturas determinísticas e checklist de prova A56/desktop com medidor FPS no painel; modelo de relatório nasce vazio, sem FPS/heap inventados nem baseline de pixel real.
Pacote acumulado 11..30: 75 arquivos (72 do Refino 29 + src/tools/docs do Refino 30; index/main/style/roadmap já estavam no pacote).
31. **Refino 31**: navegação guiada sobre a rota real (manobras pela geometria, cartão-guia com seta/restante/bússola, minimapa com a mesma polilinha, chegada e recálculo honesto com histerese/cooldown só pelo grafo local; legenda acessível). Pacote acumulado 11..31: 78 arquivos.
32. **Refino 32**: vida urbana por horário/clima simulados dentro do teto da cena (densidade declarada, não contagem real), interiores por 6 tipologias com zonas/mobiliário/colisão/orientação e fila encenada só na demo, presença desativada sem aceite. Pacote acumulado 11..32: 81 arquivos.
33. **Refino 33**: memória/streaming com teto declarado (fixados spawn/rota/interior, evicção distante/menos usado, ordem spawn→rota→interior→perto) e prova sintética de 5 cenas críticas, sem afirmar FPS/heap. Pacote acumulado 11..33: 84 arquivos.
34. **Refino 34**: avatar/carro/NPCs/câmera dentro do limite GLB — impacto/empurrão por fórmula declarada (momento, restituição, atrito, severidade pelo delta-v do alvo), desvio de NPC, pose secundária, interior com volante/rolagem/FOV e câmera com folga/tremor contidos; sem dano/deformação/dedo/pivô inventados. Pacote acumulado 11..34: 87 arquivos.
35. **Refino 35**: fachadas/ruas/vegetação/mar/luz/materiais procedurais determinísticos com detalhe/teto por distância (336/500 assinaturas distintas na amostra), sem cor/fachada/espécie/mar reais inventados. Pacote acumulado 11..35: 90 arquivos.
36. **Refino 36**: som urbano/interior/clima por proximidade com abafamento e teto de vozes da cena, legendas acessíveis com prioridade/sem duplicar e mono/movimento reduzido; sem áudio de terceiros nem gravação do lugar. Pacote acumulado 11..36: 93 arquivos.
37. **Refino 37**: correções das provas locais 11..36 — teleporte com rajada de streaming do entorno + carro trazido com fallback provado (Encruzilhada não nasce vazia nem carro a km), horário manual por relógio real (10:00 clareia de verdade) e aérea com rajada de impostores + piso noturno legível, sem geografia inventada. Pacote acumulado 11..37: 96 arquivos.
38. **Refino 38**: pouso dos atalhos só em calçada/via de pedestre pavimentada desenhada, com contexto de prédios reais, câmera ao longo da rua e carro perto (Encruzilhada 22 m, Campo Grande/Arruda/Aflitos 15 m nas provas locais); noite legível na rua com hemisfério +22% dentro do teto de exposição. Pacote acumulado 11..38: 99 arquivos.
39. **Refino 39**: jornada detalhada do interior por 6 tipologias (zonas, visitante/atendente, folga/colisão, acessibilidade), fila física encenada só na demo (0,85 m, teto 8/12; desligada = vazia) e física/colisão por fórmula declarada (anti-túnel, parada por atrito, margem de porta), presença desativada sem aceite. Pacote acumulado 11..39: 102 arquivos.
40. **Refino 40**: Centro Histórico com a base completa local — 8 nós reais comprovados no dado (Alto da Sé, Quatro Cantos, Mercado da Ribeira, Amparo/Rua do Amparo, São Francisco, São Bento), 2.464 tris/2 draws/74 colisores, lacuna `ladeira` e duplicidades declaradas sem marco inventado. Pacote acumulado 11..40: 105 arquivos.
41. **Refino 41**: anéis/torus da manga removidos (faixa rente no avatar GLB e procedural) e chão urbano aberto mais escuro/gasto com detalhe de fragmento, sem inventar lote/uso/cor real. Pacote acumulado 11..41: 108 arquivos.
42. **Refino 42**: marcha/braço junto ao corpo, NPC cede por TTC, câmera dentro da folga livre, som/legenda com ducking/prioridade; sem dedo/porta inventados. Pacote acumulado 11..42: 111 arquivos.
43. **Refino 43**: bairros de Olinda só por nome exato no dado — Varadouro e Peixinhos comprovados com atalho; Bairro Novo/Casa Caiada/Rio Doce/Jardim Atlântico/Fragoso lacuna declarada no recorte, sem spawn inventado. Pacote acumulado 11..43: 114 arquivos.
44. **Refino 44**: correções da análise visual do preview 11..43 — teleporte/aérea sem rajada que trava (≤14/16 ms síncronos, fatias 2,5+3 ms/quadro, impostor fatiado perto primeiro), pill FPS de uma linha fora dos controles, rota fina no chão com oclusão e anel plano, pouso provado fora de copa/beco/lote com contexto correto, interação porta×carro pelo alvo mais perto/na frente, unstick, mapa inteiro com mar e saia densa, busca sem duplicar, interior genérico mobiliado sem rótulo externo dentro, capô visível/farol discreto/cluster vivo igual ao HUD, pino/NPC sem tampar a câmera, aérea noturna com lift aplicado. Build OK, auditorias eixo/fix/refino2–44 verdes (8 e 17 atualizadas p/ regra nova), prova headless local sem screenshot (captura travou; stats em docs/provas-local-11-44/). Pacote acumulado 11..44: 117 arquivos.
45. **Refino 45**: defeitos do teste real no A56 do preview 44 (a pé 20–21 FPS, aérea 8–9 FPS medidos pelo dono) — causa do oval gigante da pill FPS no carro corrigida (especificidade do bottom antigo; altura fixa 28 px/bottom auto em todo modo, sem cobrir prompt), aérea econômica no toque (sem sombra, pixelRatio ≤0,85→0,65, full ≤220→110 m), saída do carro preferindo calçada provada, placa Seu carro menor/some perto, chips sem fade, ações longe da borda e interior proporcional (olho recuado, FOV 76°, braços finos). Pacote acumulado 11..45: 120 arquivos. FPS novo só o A56 confirma; sem deploy até palavra dele.
46. **Refino 46**: verificação visual completa do preview 44 (45 atalhos/orla/interiores, fotos reais/Maps só referência declarada) — pouso com veto duro planta/lote/meio-de-via/copa provado nos 45 atalhos sobre dados reais, porta em calçada provada, praia beach OSM, marcos por tipologia onde POI/planta comprovam (Alto da Sé/São Bento/São Francisco/Ribeira/Encruzilhada/Campo Grande/Varadouro/orla), alias São Bento, Entrar com alvo nomeado, saída fora da moldura, velocímetro sem duplicar; norte e estádio/canal do Arruda lacunas declaradas. Pacote acumulado 11..46: 123 arquivos.
47. **Refino 47**: verificação visual do preview 45+46 — pouso com câmera/vista/água no veredito (câmera em parede vetada, folga ≥1,6 m, enquadrar o marco 16–55 m), praia só areia seca (del Chifre fora do mar, carro com anéis até 180 m), contexto do atalho clicado sem troca de bairro, Entrar em pill larga legível, orçamento perf47 (aérea toque ≤0,72/full ≤150 m), orla com calçadão largo/enrocamento 2 fileiras e P2 rosa/marcações contidos; prova visual local dos pousos P0 em docs/provas-local-11-47/. Norte segue lacuna sem recorte novo. Pacote acumulado 11..47: 126 arquivos.
48. **Refino 48**: verificação visual do preview 47 — pouso de enterable na porta (≤6,5 m, Entrar acionável; antes 20–78 m sem Entrar), câmera do interior nasce dentro olhando o balcão (fim da tela marrom), FPS numérico em cena lenta (≥3 quadros reais; antes "medindo…" p/ sempre), orla seca com calçadão 5,2 m/enrocamento 3 fileiras, busca sem duplicar mesmo lugar, pill do carro clicável, ETA único painel×guia e orçamento perf48 contido. Prova visual local em docs/provas-local-11-48/. Pacote acumulado 11..48: 129 arquivos.
49. **Refino 49**: verificação visual do preview 48 — câmera interior provada dentro da planta longe da parede (fim Mercado marrom/Misericórdia cinza), interior nunca vazio, carro em subpassos anti-túnel com impacto zerando aceleração e sem acelerar sem comando, orla só com mar visível/sem beco, pouso na porta dentro do raio do Entrar, orçamento perf49 aérea/chuva, HUD em faixas sem sobrepor e picos do mapa clampados. Prova visual local em docs/provas-local-11-49/. Pacote acumulado 11..49: 132 arquivos.
50. **Refino 50**: verificação visual do preview 49 — chip do carro clicável de verdade (causa: pointer-events:none) pousando junto ao carro com Entrar acionável, faixas HUD próprias sem sobrepor, interior com balcão/atendente no enquadramento inicial (foco no veredito da câmera), Praia dos Milagres na areia com mar visível (causa: casava com enterable "Milagres" a 117 m), letreiro sem espelhar, câmera colada gira p/ yaw livre e perf50 heap contido. Prova visual local em docs/provas-local-11-50/. Pacote acumulado 11..50: 135 arquivos.
51. **Refino 51**: teste A56 do preview 50 (aérea 8,6–14 FPS 1% 4–6, placa clara ao sul, interior clone/gigante, chips cortados, cockpit pilar/braços) — orçamento aéreo com teto em base/mid/detail/full + fatia síncrona ≤0,6 ms, disco distante desbota p/ estuário escuro sem branco, câmera interior atrás recuada (frente/clone vetada), atendente de uniforme saturado nunca clone, mobiliário de madeira/folhagem/quadros emoldurados, chips com rolagem indicada, pilar fino/braços proporcionais/tela integrada e spawn na calçada. Prova visual local em docs/provas-local-11-51/. Pacote acumulado 11..51: 138 arquivos.
