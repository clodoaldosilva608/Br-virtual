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
