# Refino 56 — os 4 defeitos restantes

Aprovado por Clodoaldo em 30/12/2026 ("Refino 56: os 4
restantes"), após a revalidação do preview do Refino 55
fechar 5 de 9 itens na tela. Mesmo método do 55: causa medida
executando os geradores reais sobre `public/data`, correção na
origem, prova geométrica reproduzível (sondas
`tools/refino56_probe_a/b/c.ts`, auditoria
`tools/refino56_audit.py`). Entregue na `develop`; produção
só com aprovação dele após revalidação no preview.

## Item a item

1. **Alto da Sé: calçada flutuando sobre o verde** — causa
   provada: o residual não era talude curto, era borda **sem
   saia nenhuma**: o veto planta/via de um canto matava a saia
   do segmento inteiro (~6 m), justamente onde duas vias se
   cruzam com greides diferentes (Rua Saldanha Marinho y≈52,4
   sobre a Ladeira da Misericórdia ~2,5 m abaixo; Bispo
   Coutinho vão 1,45 m; escadaria vão 2,16 m). Correção:
   subdivisão em metades só onde o veto morde; veto total com
   vão >0,5 m fecha com saia de arrimo de terra escura até o
   terreno −0,25 m; tampa de arrimo nas pontas transversais;
   teto do talude 3,2 → 4,6 m onde há verde aberto. Prova
   (r=100 m): borda exposta >0,5 m sem aterro 49 arestas /
   191,5 m → **0**, vão máximo 2,16 m → **0**.
2. **Carmo: retalho flutuando em cunha** — mesma causa
   (Praça do Carmo sobre a Sigismundo, vão 0,74–0,85 m; Rua
   Dr. Justino Gonçalves vão 1,19 m sobre o paralelepípedo —
   a cunha do screenshot). Depois: borda exposta 119,5 m →
   **0**, talude íngreme suspenso 5 → **0 m²**. Quatro Cantos
   também zerou a borda exposta (270,6 m → 0) sem piorar.
   A área de arrimo sobe (parede de terra de propósito onde
   havia ponta suspensa); draws iguais, tris 339k → 373k.
3. **Encruzilhada: árvore desproporcional** — o fator `s`
   saturava o teto do 55 em praticamente toda árvore: copa de
   calçada sempre 4,83 m com base a ~2,4 m (altura do olho),
   casas a ≤150 m com mediana 6,55 m. Correção: faixa de `s`
   mais baixa + teto absoluto separado xz/y (calçada copa
   ≤3,6 m, perto de via ≤4,2 m, longe ≤5,3 m) e copa levantada
   +0,35/+0,20 m. Depois (≤120 m do pouso): copa máxima
   6,05 → **4,75 m**, topo 7,92 → **6,68 m**, n=29 (rua não
   pelada). **Palmeira** ganhou teto (xz 1,02/y 1,18): Milagres
   copa 11,86 → **7,89 m**, topo 13,77 → **10,13 m**; mangue
   idem (copa ≤6,86 m).
4. **Mercado da Ribeira: painéis pretos ao entrar** — não era
   a porta (marcador ocupa 0% da frustum). Eram os 3 quadros
   decorativos escuros + letreiro do interior genérico,
   comprimidos na planta pequena (27,6 m²) e caindo no meio da
   sala, entre câmera e avatar: ~22% da tela em paisagem,
   ~41% em retrato (raycast). Correção: quadros/letreiro
   rentes à parede do fundo real (centro a 0,34 m da aresta,
   cantos dentro da planta; sem aresta válida, não nasce);
   marcador de porta oculto dentro do interior. Depois:
   cobertura na frustum de entrada **0,0%** nos dois formatos.

Extras: prompt externo de entrada mostra distância
(`E ou botão: entrar em Mercado da Ribeira (porta a 3 m)`).
Telhados no spawn Quatro Cantos: sem resíduo — 103 prédios a
≤80 m, telhado full e impostor com **0,00 m²** fora da planta
e nenhum tile com full+impostor coexistindo; os 14 pares de
plantas OSM sobrepostas são o dado real dos casarões
geminados, não duplicação.

## Validação

Build verde. Auditorias: refino52 8/8, refino53 21/21,
refino54 14/14, refino55 25/25, refino56 (este) verdes;
sondas 56a 3/3, 56b 8/8, 56c 24/24. Expectativas de árvore
das auditorias 54/55 atualizadas para os novos tetos, no
mesmo padrão dos refinos anteriores.

## Restantes honestos

- Sem conferência visual no preview/aparelho (publicação e
  revalidação são do agente principal); prova aqui é
  geométrica/raycast, não screenshot.
- O arrimo escuro em desnível de esquina precisa do
  screenshot para confirmar que lê como muro/terra contida,
  principalmente nos Quatro Cantos (maior área de arrimo).
- Talude íngreme residual no Alto da Sé (168 m²) continua
  íngreme onde fachada/via limita o avanço, mas sempre
  encostado na borda — zero ponta exposta. Greides
  divergentes no cruzamento não foram harmonizados.
- Copa de calçada ainda encosta no teto xz com frequência
  (uniforme ~3,63 m; altura varia). Palmeira de adro e
  coqueiro do overlay não foram tocados — já proporcionais.
- Na Ribeira, quadros/letreiro ficam atrás da câmera de
  entrada (visíveis ao virar); a frustum de entrada é parede
  bege próxima + gôndolas — sala pequena real, sem painel
  preto. Vista aérea e FPS no aparelho seguem não provados.
