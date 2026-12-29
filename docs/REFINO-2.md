# Refino 2 — bairro por bairro (24/12/2026)

Pedido do dono no A56 (produção rodando, 30.504 construções, vista
aérea): "precisa de muito refinamento e pixelacao pois existem
desníveis e muitos locais nao é possivel entrar quero que vc faça um
refino bairro por bairro". Esta rodada vai só na `develop`/preview —
merge e produção só com nova palavra dele. Um deploy por vez, 100%
Free, Google Maps/Street View só como referência visual (nada
extraído; fontes OSM + PE3D).

Método: auditoria numérica reproduzível em
`tools/refino2_audit.py` sobre os dados que o jogo carrega (OSM +
derivados nDSM do Refino 1 + terreno 4.1, grade de ~12,7 × 14,0 m),
antes medido e depois simulado com as mesmas regras do runtime;
rotas spawn→marco no grafo de vias OSM com aresta bloqueada quando a
amostra (a cada ~5 m, raio pé 0,45 m / carro 0,85 m) cai dentro de
footprint com colisão. Capturas desktop+mobile antes/depois por
bairro em `workspace/olinda-virtual-provas/refino2/` (Chromium
headless + SwiftShader, `?shot=1`, mesmo enquadramento; FPS do A56
não medido aqui e não inventado).

## Causas medidas

1. **Desnível transversal da pista.** Cada canto da fita da rua
   amostava o terreno cru: a pista inclinava de lado com o morro.
   Desnível borda-a-borda p90: Sítio Histórico 0,98 m, Bairro
   Novo/Casa Caiada 1,05 m, Rio Doce/Jardim Atlântico 0,84 m,
   Peixinhos/Jardim Brasil 0,13 m, Salgadinho/Varadouro 0,31 m
   (máx. 2,2–3,0 m). O greide serrava na grade de 13 m (máx. 47%
   no Sítio Histórico) e a superfície pisável era terreno + degrau
   fixo (0,34/0,48 m), com degrau invisível de meio-fio.
2. **Soleira no ar em Salgadinho/Varadouro.** A base de parte dos
   prédios do arquivo do Sítio Histórico foi medida contra a grade
   antiga; com o terreno expandido, 436 prédios ficaram com base
   >1 m fora do terreno. Em Salgadinho/Varadouro: flutuação p90
   3,12 m, máx. 7,91 m (a parede descia até o terreno, mas
   porta/interior nasciam metros acima da rua).
3. **Passagem pública bloqueada.** Arestas do grafo de vias
   bloqueadas por colisão: 119/11.258 a pé e 308/11.258 de carro —
   derivado nDSM sobre rua/beco e footprint OSM sobre beco de
   pedestre viravam parede invisível. (Eixo de via dentro de
   footprint é raro, ≤0,07% das amostras por bairro; o bloqueio
   vinha da margem do círculo do avatar/carro encostando na planta
   vizinha ao eixo.)
4. **Pixelação.** Celular sem MSAA, anisotropia 2, texturas de piso
   512 px para tile de 3,4 m (~150 px/m de perto).
5. **UI da vista aérea.** "Descer aqui" branco sobre branco: a regra
   `#aerial-bar button` (especificidade 1,0,1) vencia `#aerial-drop`
   (1,0,0) no fundo, mantendo o texto branco. Card do HUD grande
   cobrindo o mapa mobile, faixa de ajuda cortada atrás do card e
   atribuição cortada atrás da barra de ações (prova na captura
   `antes-a-sitio-historico-mobile.png`).

## Correções (runtime, valem para todos os bairros)

- **Perfil longitudinal próprio da via** (`roadGradePoints` em
  `src/streets.ts`): cota do eixo subdividida a ≤6 m, greide
  suavizado em janela de ~24–36 m, teto de greide 35%, desvio do
  terreno do eixo ≤1,2 m. **Seção transversal plana** com
  abaulamento de 2% (calçada 1%): desnível borda-a-borda nominal
  0 (eixo→borda ≤0,13 m), contra p90 de 0,84–1,05 m nos bairros de
  morro. **Saia/talude** na borda externa fecha a diferença para o
  terreno ao lado (0,7 m para fora), sem fresta flutuante nem rua
  cortando o morro. Faixa de pedestre e marcações sobre o perfil.
- **Superfície pisável sobre o mesmo perfil** (`surfaceY` no
  `src/main.ts`): pé e roda seguem o desenho, meio-fio vira rampa
  de 0,9 m em vez de degrau, borda externa desce pela saia até o
  terreno. Avatar/carro param de flutuar/afundar na transversal.
- **Reassentamento da soleira**: base fora da faixa do terreno da
  planta inteira (folga 0,55 m) desce/sobe para o percentil 40 do
  terreno na planta, preservando a altura medida acima do solo.
  Em ladeira, base entre os extremos não se toca.
- **Corredores públicos de passagem** (`CollisionWorld` em
  `src/gameplay.ts`): dentro do corredor da via (pista+calçada),
  colisão de derivado nDSM é ignorada em qualquer via; footprint
  OSM só é ignorado em via de pedestre (footway/path/steps/
  pedestrian/cycleway — o beco real). Fora do corredor a parede
  continua: casa real cruzada por via comum do OSM não vira
  passagem de carro. Não há cerca/muro procedural no mundo
  (verificado no código); o bloqueio era footprint mesmo.
- **Pixelação**: MSAA também no celular (pixelRatio segue ≤1,25 e
  o degrau adaptativo existente baixa a resolução se o FPS cair —
  trade-off declarado: custo de GPU por pixel sobe, resolução cai
  primeiro), anisotropia 2→4 (bump 1→2) em ruas/prédios/terreno,
  texturas de paralelepípedo/asfalto/calçada 512→1024 px
  (~300 px/m no tile; pedra do paralelepípedo fica ~12–21 cm,
  escala real). Heap: +3 texturas 1024 com mipmaps ≈ +17 MB de
  GPU, canvas transitório; heap JS do 1º frame segue na casa dos
  ~215 MB locais medidos no perf-fix (conferir na captura depois).
- **UI**: especificidade do "Descer aqui" corrigida (fundo azul,
  texto branco, hover laranja), card do HUD compacto na vista
  aérea (só título), painel oculto na vista aérea, barra de ações
  mobile em largura total acima da atribuição, atribuição em uma
  linha com reticências na vista aérea mobile.

## Checklist por bairro (antes → depois simulado)

### (a) Sítio Histórico/Quatro Cantos (r=650 m)
- [x] Transversal p90 0,98 m → 0 nominal; greide p90 12,2% →
  9,9%, máx. 47% → 35% (teto). Ladeira real continua ladeira.
- [x] Base OSM já assentada (p90 0,29 m, flutuação p90 0) — 0
  reassentados; sem derivados neste raio (exclusão do Refino 1).
- [x] Rota Quatro Cantos→Alto da Sé a pé e de carro: ok, 212 m
  antes e depois.
- [x] Capturas desktop+mobile antes/depois + rua (Quatro Cantos).

### (b) Bairro Novo/Casa Caiada (r=650 m)
- [x] Transversal p90 1,05 m → 0; greide p90 11,8% → 8,5%.
- [x] Reassentados: 1 OSM + 2 derivados; base×terreno p90 0,32 m.
- [x] Rota centro do bairro→Igreja do Carmo: 1.837 m → 1.791 m
  (passagem liberada encurta), ok a pé e de carro.
- [x] Capturas desktop+mobile antes/depois.

### (c) Rio Doce/Jardim Atlântico — só a franja sul está no mapa
- [!] O bairro de verdade fica ao norte do bbox atual (terreno
  termina em z=-1.106 m): esta rodada cobre a franja sul
  (r=650 m em torno de 700,-1080), não o bairro inteiro. Ampliar
  o mapa para o norte é fase própria (dados OSM+PE3D novos).
- [x] Na franja: transversal p90 0,84 m → 0; greide p90 12,4% →
  9,2%; reassentados 1 OSM + 2 derivados.
- [x] Rota franja→Bairro Novo/Casa Caiada: ok, 241 m.
- [x] Capturas desktop+mobile antes/depois da franja.

### (d) Peixinhos/Jardim Brasil (r=800 m)
- [x] Terreno plano: transversal p90 0,13 m → 0; greide p90
  1,2% → 0,9%. Bases já assentadas (derivados p90 0,12 m).
- [x] Rota Peixinhos→Jardim Brasil: ok, 1.295 m a pé e de carro.
- [x] Capturas desktop+mobile antes/depois.

### (e) Salgadinho/Varadouro (r=850 m)
- [x] **418 prédios OSM reassentados** (+1 derivado): flutuação
  p90 3,12 m → 0,02 m, máx. 7,91 m → 0,52 m; base×terreno p90
  3,19 m → 0,13 m. Porta/interior voltam para a cota da rua.
- [x] Transversal p90 0,31 m → 0; greide máx. 35,6% → 15,4%.
- [x] Rota Varadouro→Salgadinho: ok, 1.766 m a pé e de carro.
- [x] Capturas desktop+mobile antes/depois + rua (Salgadinho).

### Global
- Arestas bloqueadas no grafo inteiro: pé 119 → 76, carro
  308 → 163 (restante: footprint OSM sobre via comum — parede
  mantida de propósito; liberar exigiria conferir caso a caso se
  é erro de mapeamento ou casa real).
- Build verde; preview da `develop` no commit desta rodada
  (conferir URL/estado no relatório da rodada; cota recusada =
  parada dura declarada).

## Pendências declaradas

- Rio Doce/Jardim Atlântico inteiros: fora do bbox — fase de
  expansão norte (OSM + quadrículas PE3D), não diluída aqui.
- Conferência rua a rua contra Street View (referência visual)
  segue pendente do Refino 1; desnível de soleira imóvel a imóvel
  não tem fonte livre — o reassentamento usa o MDT na planta.
- FPS/heap no A56 real: só o dono mede; se o MSAA pesar, o degrau
  adaptativo baixa o pixelRatio antes de desligar sombra.
- 76/163 arestas ainda bloqueadas por footprint OSM em via comum:
  triagem caso a caso com foto/Mapillary antes de liberar.
