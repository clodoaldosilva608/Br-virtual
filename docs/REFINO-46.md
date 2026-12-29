# Refino 46 — verificação visual completa (45 atalhos/orla/interiores)

Local, sem push/deploy/merge. Evidência: verificação somente
leitura do preview Refino 44 em 27/12/2026, todos os 45
atalhos, orla, 3 interiores e comparação com fotos reais/
Google Maps **somente como referência visual declarada** —
nada extraído como dado, imagem, geometria ou textura.

## P0 corrigido na causa
- **Pouso dentro de planta/lote/meio da via**: candidato só na
  projeção do ponto, veto de verde de só 5 kinds, cruzamento
  virando meio da via e porta contornando o pouso provado.
  Agora candidatos ao longo da via (±30 m), veto duro de
  planta, qualquer área (exceto praia/água), eixo de qualquer
  via perto e folga <1,15 m (`landingVerdict46`); porta pousa
  em calçada provada mirando a porta; sem candidato, nunca o
  ponto cru. Praia com área `beach` OSM pousa na areia provada
  (Praia del Chifre). **Auditoria sobre dados reais: os 45
  atalhos têm pouso provado** fora de planta/lote.
- **Marcos**: tipologia genérica sem marca onde POI/planta
  reais comprovam — Alto da Sé (2 torres/mirante/letreiro de
  blocos sem texto), São Bento e São Francisco (planta church
  nomeada), Mercado da Ribeira (frontão/colunata/pátio de
  pedra/bancas sem produto), Mercado da Encruzilhada, igreja
  genérica de Campo Grande, casarões do Varadouro e orla só
  onde área `beach` OSM comprova (calçadão/enrocamento/
  espigão genérico/coqueiro, teto rígido).
- **São Bento na busca**: POI/planta "Convento São Bento"
  existem; alias provado "São Bento"/"Mosteiro de São Bento".
- **Desempenho**: orçamento 46 (rótulos/pins/streaming
  contidos) sobre o 45; nenhum FPS novo afirmado.

## P1/P2
- Botão Entrar diz o alvo ("Entrar · Mercado da Ribeira" ×
  "Entrar · carro"); porta perto vence o carro.
- Saída do interior a ≥2,6 m da fachada (fora da moldura).
- Velocímetro HUD some na câmera interior (cluster vivo basta).
- Interior genérico já mobiliado por tipologia (44) mantido;
  presença desativada sem aceite, sem órgão/catálogo/preço.

## Lacunas declaradas (não inventadas)
- Bairro Novo, Casa Caiada, Rio Doce, Jardim Atlântico e
  Fragoso: sem landmark de bairro no recorte carregado —
  expandir exige novo recorte OSM/PE3D conferido.
- Estádio/canal do Arruda: sem área/POI nomeado no recorte
  para o marco; não nasceu geometria inventada.
- Cor/fachada imóvel a imóvel, fiação/postes detalhados,
  feira com produtos e interior real de repartição dependem
  de ortoimagem/fotos próprias/Mapillary e aceite/autorização.
- Árvores cone/cúbicas, slabs brancos e placa azul gigante:
  leitura final só no preview/A56; sem prova visual local
  nesta rodada se a captura headless não fechar.

## Validação
Build e bateria registrados no relatório da rodada;
`refino46_audit` prova pouso dos 45 atalhos sobre os dados
reais locais + marcos construídos + runtime ligado.
Pacote acumulado 11..46: **123 arquivos** (120 + src/tools/
docs do 46; main/roadmap já estavam no pacote).
Novo preview só com palavra específica de Clodoaldo.
