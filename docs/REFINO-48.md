# Refino 48 — verificação visual Refino 47 corrigida na causa

Local, sem push/deploy/merge. Evidência: verificação dos
45 atalhos no preview Refino 47 (27/12/2026).

## P0
- **Interior marrom vazio / repartições inalcançáveis**: pouso
  de enterable usava enquadramento de marco (ideal ~30 m, veto
  <11 m) e nascia a 20–78 m da porta, sem Entrar. Agora
  `doorLanding48`: pouso ≤6,5 m da porta em calçada provada,
  Entrar acionável (raio 6,5 m), fallback fora da fachada só
  se livre. Câmera do interior **nasce dentro**, atrás do
  avatar olhando p/ o balcão — o lerp de fora atravessava a
  fachada e a tela ficava marrom. Sair já nasce com câmera
  fora. Interior mobiliado por tipologia, balcão/atendente
  genérico, presença desativada sem aceite, demo desligada.
- **Pill FPS "medindo…" p/ sempre**: medidor exigia 10 quadros
  em 2 s e descartava quadro >1 s — cena lenta nunca entregava
  número. Agora ≥3 quadros reais na janela de 10 s entregam
  FPS honesto; aba oculta não conta. Pill curta sem sobrepor.
- **Praia del Chifre carro a 338 m**: pose do carro com veto
  de inclinação/cruzamento/calçada (`carPose48`); sem vaga
  segura perto, carro fica na via real mais perto declarada —
  nunca inventado na areia/mar.

## P1
- Câmera em parede recorrente: pouso na porta com câmera
  provada + câmera interior/exterior sem lerp pela fachada.
- Orla: calçadão 5,2 m + enrocamento em 3 fileiras só onde
  `beach` OSM comprova e cota seca >0,4 m — nada flutuando
  no mar, bloco em cor de pedra gasta.
- Carga/desempenho: `perfBudget48` mais contido no desktop e
  toque (full/detail/pixelRatio menores, aérea sem sombra).
  Nenhum FPS de A56 afirmado.

## P2
- Busca sem duplicar mesmo lugar com nome variante
  (`dedupeSearch48`: Marco/Ponto/Igreja a poucos metros = 1).
- Pill "Seu carro" clicável: pousa junto ao carro.
- ETA guia = mesma velocidade declarada do painel.

## Lacunas declaradas
- Bairro Novo, Casa Caiada, Rio Doce, Jardim Atlântico e
  Fragoso seguem sem recorte novo — nada inventado.
- Sensação/FPS reais só preview + A56 com palavra dele.

## Validação
Build OK (60 módulos). Bateria eixo/fix/refino3–48 verde
(auditorias 18/46/47 atualizadas p/ regra nova mais forte;
`refino2_audit` é medição longa, estourou o timeout de 60 s
da bateria sem falha assertiva). `refino48_audit`: 18/18.
Prova visual local em `docs/provas-local-11-48/` (390×844,
headless SwiftShader): Prefeitura porta a 5 m com
"Entrar ▸ porta", interior alcançado (`inside=Prefeitura de
Olinda`, painel presença desativada sem aceite), Ponto de
Parada porta a 3 m avatar visível fora da árvore e pill
numérica "0,3 FPS" — número do headless lento, NÃO do A56.
Ressalva: interior na captura ainda com avatar grande e
saguão pouco mobiliado no enquadramento; câmera diagonal
interna aplicada depois da captura, sem nova prova.
Pacote acumulado 11..48: **129 arquivos** (126 + src/tools/
docs do 48; main/style/refino46/perf-meter já estavam).
Novo preview só com palavra específica de Clodoaldo.
