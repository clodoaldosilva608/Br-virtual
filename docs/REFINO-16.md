# Refino 16 — realismo restante + fundação de presença urbana

Local, sem push/deploy/merge, sobre Refinos 11+12+13+14+15
validados. Só fonte livre local/OSM/PE3D: sem cor/fachada/foto
real inventada, sem marca/logotipo, sem nome de edifício ou de
estabelecimento, sem catálogo/preço/pedido. Base completa e
orla ausentes neste ambiente: medições são do eixo local
Encruzilhada/Campo Grande/Arruda/Aflitos + sintéticos declarados.
FPS/heap não medidos (sem inventar); desempenho por tetos.

## Visão do dono incorporada (“Criar Olinda no FiveM”)

Não é só mapa: plataforma/infraestrutura digital urbana e
digital twin progressivo reconhecível — Centro Histórico →
Olinda → Recife → RMR → PE → Brasil, dados reais GIS/OSM/
públicos, streaming/LOD, comércios reais só ativados com
aceite (catálogo/carrinho/pedido/entrega/painel do comerciante
são visão futura, não inventados agora), repartições com
setor/balcão/atendente humano/IA/híbrido e
protocolo/agendamento/informação sem vínculo oficial sem
autorização, núcleo independente do motor.

Fronteiras do núcleo (`src/urban-core.ts`, puro, sem
THREE/DOM/rede — adaptadores em buildings/shore/
commerce-interior/public-interior/gameplay/main):

1. **Dados reais** OSM/PE3D (planta, altura, POI, via, área).
2. **Simulação** física/colisão do Refino 14.
3. **Interação** porta/soleira/balcão/ponto de presença.
4. **Presença** desativado → aguardando-aceite → ativado só
   registrando aceite de quem responde pelo ponto; sem aceite
   não há catálogo, preço, pedido, protocolo nem agendamento
   real. Ativado sem catálogo fornecido também não vende nada.

## P3 — miolo residencial (casa baixa/conjunto)

Planejador puro por fachada real + distância à via + quarteirão
(célula 112 m): calçada do lote/soleira transponível só com
recuo provado, floreira/arbusto/árvore de quintal, caixa de
correio genérica sem nome/número, varanda com laje/gradil ou
gradil julieta rente (sem duplicar sacada existente), AC
genérico alto sem marca, caixa d'água/antena genéricas dentro
da planta com margem da borda, terraço/pergolado em laje
baixa, conjunto com embasamento e bicicletário genérico.
Guarda geral de não-invasão: avanço > 0,4 m só com ≥ 5,6 m
livres até o eixo da via. Peças nos builders fundidos
existentes: 0 draw novo; colisor só onde há desenho sólido.

Medido no eixo (10.313 prédios; porta no meio da fachada na
auditoria, aproximação declarada): casa 6.842/7.194 com peças
(máx 154 tris, teto 300), conjunto 403/403 (máx 176, teto
360), 120 assinaturas distintas de casa, maior fatia 5,5%
(sem clone), 0 invasão de calçada/pista, 0 peça de topo fora
da planta. Derivados nDSM com teto ×0,62.

## P4 — torres

Embasamento, pilotis/garagem genérica escura com grade só com
recuo provado, varandas amostradas por pavimento/baia (ou
julieta rente sem recuo), esquadria/montantes, brise contido,
casa de máquinas/caixa d'água de topo/mastro dentro da planta,
sombra de contato no recuo, vento contido no som por exposição
em altura. Sem nome de edifício. Medido: torre 492/492 com
peças, máx 494 tris (teto 560).

## Orla/rio/mangue/estuário

Só onde área OSM comprova água/praia/mangue/wetland — nenhuma
geografia inventada fora do recorte. Água: margem de lama +
espuma fina; praia: areia molhada + espuma; mangue: canal de
lama, raiz/tronco/copa dentro da área com margem de
borda/via/prédio; barco genérico só em água ≥ 7.000 m² com
≥ 13 m de margem e longe da via (máx 6); banco/balizador só
no lado de terra, fora de água/prédio/pista, junto a via real.
2 draws fundidos, em segundo plano (não bloqueia carregamento
cedo), colisores registrados.

Medido no eixo (só 15 áreas `water` — rio/canal; praia/mangue
ausentes neste recorte): 444 peças, 1.816 tris (teto 9.000),
116 colisores, 164 margem-lama + 164 espuma, 2 barcos, 36
bancos/balizadores. Sintético praia+mangue+água larga:
areia molhada/espuma/raiz/canal/barco/banco presentes,
1.128 tris.

## Interior comercial genérico + repartição

Tipologia associável por categoria OSM real (loja/mercado/
restaurante/serviço) só com POI+planta fortes, frente p/ rua
e soleira transponível; sem nome/marca/catálogo. Balcão,
prateleiras com volumes sem rótulo e vãos vazios / mesas /
mesas de atendimento com monitor desligado, caixa vazio com
placa “Caixa desativado”, placas genéricas, espera, corredor
livre/piso tátil, NPCs genéricos + atendente, colisão
completa, constrói ao entrar e descarta ao sair. Ponto de
presença no balcão (E): mensagem honesta de presença
desativada sem aceite. Repartição do Refino 15 ganhou o mesmo
ponto: fluxo demonstrativo informação/protocolo/agendamento
declarado, sem vínculo oficial e sem dado pessoal.

Medido no eixo: 129 elegíveis construídos (loja 21/25,
mercado 11/12, restaurante 58/64, serviço 39/43; recusas por
POI sem planta forte/soleira/planta pequena), máx 2.348 tris
(teto 7.000), 5 draws (teto 8), 50 colisores (teto 160),
3 NPCs, circulação spawn→balcão 129/129, presença desativada
em 129/129. Regressão: 234 enterables, 55 públicos elegíveis.

## Materiais/luz/som

Presets PBR restantes adotados (telha, esquadria, terreno,
paralelepípedo, asfalto, calçada) nas faixas já usadas: 0 byte
de GPU e 0 draw a mais. Som por ambiente: orla pela superfície
física (areia/água/lama) além do mar por x, vento exposto em
altura/vista aérea contido, interior com murmúrio existente;
nenhum nó/arquivo novo.

## P0/P1 do preview 9+10 corrigidos na causa

- **Carro diagonal preso (P0)**: spawn exige segmento ≥ 14 m e
  meia-largura ≥ 2,1 m, footprint inteiro na pista, corredor
  de saída frente/ré provado (±2,8/±5,2 m), frente sem parede
  (forwardClearance), via larga preferida. Sintético: pose
  paralela à via, segura, ré/frente livres, saída segura.
  Quatro Cantos real não está nos dados locais — prova visual
  continua no preview/A56.
- **Dia→noite abrupta/noite escura (P0)**: automático refresca
  a cada 1 s (era 20 s), troca manual anima a hora em ~2,5 s,
  paradas de paleta em −1,5°/+2°, piso noturno legível
  (luz 0,74, hemisfério 0,42, exposição 1,07). Medido: degrau
  máx 0,079 de intensidade por 0,25° de elevação; Δnight máx
  0,003 por 6 s entre 16h–20h.
- **Atalho sem contexto/bairro errado (P1)**: pouso mostra
  “lugar · via real mais perto” no HUD de rua.
- **Teleporte abandona carro (P1)**: carro vem p/ pose segura
  provada perto do pouso; sem pose segura, fica e o guia avisa
  (pill mostra distância/direção).
- **Câmera Ombro (P1)**: distância 3,8 m, offset escala com a
  distância real, olhar mistura avatar→frente, segmento
  avatar→câmera também testado, margem maior. Sintético:
  offset 0,14→0,55 m e lookBlend 0→0,72 conforme distância.

## Fila explícita do Refino 17 (não fingido)

Desktop não testado; FPS/heap não medidos; Refinos 11–16 ainda
sem avaliação visual no A56. P1 restante: bordas/falésia verde
e lotes planos na aérea, mar/mangue chapados na base completa,
spawn de atalho com contexto visual completo (Quatro Cantos/
Alto da Sé fora dos dados locais). P2: HUD cortando
textos/botão esquerdo, chips/minimapa inconsistentes, rótulos
atravessando paredes/sobrepostos, fachadas/telhados repetidos,
carros boxy, avatar rígido/sombra fraca, atalhos sem
tráfego/pedestre/placa perceptível, busca Enter sem
sugestão/teleporte.

## Validação

`npm run build` OK (maior chunk do app ~156 kB; three
642 kB bruto/165 kB gzip, aviso conhecido). `eixo_validate`,
`fix_audit`, `refino4..refino16_audit` OK — medições acima de
`tools/refino16_audit.py` sobre o código embarcado.

## Pacote exato acumulado 11..16 (32 arquivos)

Os 27 do Refino 15 (`docs/REFINO-15.md`) mais:
`src/urban-core.ts`, `src/shore.ts`, `src/commerce-interior.ts`,
`tools/refino16_audit.py`, `docs/REFINO-16.md`. Alterados já
no pacote: `src/buildings.ts`, `src/gameplay.ts`, `src/main.ts`,
`src/public-interior.ts`, `src/daylight.ts`, `src/materials.ts`,
`src/ambience.ts`, `src/streets.ts`, `src/building-stream.ts`,
`docs/REALISMO-ROADMAP.md`.

## Limitações e fonte que falta

Cor/fachada imóvel a imóvel, uso detalhado, varanda/grade/
telhado reais, limite oficial de bairro, inventário de
mobiliário/sinalização, interior real e presença ativada
continuam impossíveis sem: orto PE3D, fotos próprias/
Mapillary, rig/modelos por partes p/ avatar/carro, inventário
OSM adicional e aceite real de comerciantes/órgãos. Próxima
prova: preview único 11..16 com palavra do dono + teste dele
no A56 (e desktop).
