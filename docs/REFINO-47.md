# Refino 47 — verificação visual 45+46 corrigida na causa

Local, sem push/deploy/merge. Evidência: verificação dos
45 atalhos no preview Refinos 45+46 (27/12/2026). A
auditoria de dado do 46 dizia pouso provado e a tela mostrou
dentro de parede/mar — neste refino, prova visual local dos
pousos P0 acompanha a auditoria.

## P0
- **Pouso/câmera**: avatar fora da planta com câmera dentro
  de parede/copa lia como "dentro de parede" (Alto da Sé,
  Graças, Torreão). `landingVerdict47` veta planta, lote,
  água, meio da via, encostado em parede/copa (folga <1,6 m),
  câmera em planta e câmera sem 3,2 m livres; candidatos ao
  longo da via até ±60 m.
- **Praia del Chifre no mar**: área `beach` OSM aceitava cota
  negativa. Agora só areia seca (cota >0,4 m, fora de área
  `water`); sem areia seca provada, cai p/ calçada provada.
  Carro: anéis de vaga até 180 m (não fica a 758 m se houver
  pose segura provada no caminho).
- **Entrar truncado/ambíguo**: botão vira pill larga legível
  ("Entrar ▸ porta" / "Entrar ▸ carro"), alvo completo no
  prompt/aria; genérico só sem alvo.
- **Desempenho**: `perfBudget47` manda em pixelRatio/radios
  (aérea toque ≤0,72, full ≤150 m, sem sombra aérea, pins/
  rótulos contidos). Heap ~1.078 MB e FPS 6–15/aérea 6–9
  foram daquele navegador; nenhum FPS de A56 afirmado.

## P1
- Pouso enquadra o marco: nasce olhando p/ o lugar, ideal
  16–55 m com vista livre (vista bloqueada perde 42 pontos);
  colado no marco não vence mais.
- Contexto do atalho clicado manda no rótulo até 320 m
  (`contextLabel47`): Aflitos não vira Espinheiro,
  Encruzilhada não vira Aflitos, etc.
- Orla discernível: calçadão largo (4,6 m) + enrocamento em
  2 fileiras, só onde área `beach` OSM comprova.

## P2
- Bougainvillea rosa contida (7% das árvores, cacho menor e
  dessaturado); marcação/zebra gasta (sem retângulo branco
  chapado).

## Lacunas declaradas
- Bairro Novo, Casa Caiada, Rio Doce, Jardim Atlântico e
  Fragoso: sem landmark de bairro no recorte; novo recorte
  OSM/PE3D não baixado nesta rodada — nada inventado.
- Interior/carro/noite/chuva/rota: prova local do que o
  headless alcançou em `docs/provas-local-11-47/`; sensação
  e FPS reais só preview + A56/desktop com palavra dele.

## Validação
Build, bateria de auditorias e `refino47_audit` (22
checagens) registrados no relatório da rodada; screenshots
locais dos pousos P0 em `docs/provas-local-11-47/` com
`stats.json` (player fora de planta, contexto, Entrar).
Pacote acumulado 11..47: **126 arquivos** (123 + src/tools/
docs do 47; main/style/streets/refino46 já estavam).
Novo preview só com palavra específica de Clodoaldo.
