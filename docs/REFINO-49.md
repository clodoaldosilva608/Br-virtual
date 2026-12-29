# Refino 49 — verificação visual Refino 48 corrigida na causa

Local, sem push/deploy/merge. Evidência: verificação do
preview Refino 48 (27/12/2026).

## P0
- **Interior Mercado marrom/preto e Misericórdia cinza vazio**:
  causa — câmera do loop recalculada atrás do avatar encostava
  na parede da porta. Agora `interiorCamScore49`: busca anel
  ao redor do avatar dentro da planta, folga de parede/móvel,
  distância ≥3,2 m (avatar não tampa balcão); `camYaw/dist`
  nascem do ponto provado. Câmera fora da planta salta p/ o
  ponto provado, sem lerp atravessando parede. Interior com
  <4 móveis ganha balcão+espera compactos e luz mais forte —
  nunca caixa vazia. Presença desativada sem aceite. Causa raiz provada na captura: malha externa DoubleSide do prédio tampava o interior — ao entrar, mundo externo some (interior tem piso/paredes/teto próprios) e volta ao sair.
- **Câmera em parede/árvore em pousos/saídas**: pouso na porta
  penaliza >3,8 m (dentro do raio do Entrar), câmera interior
  provada e snap sem atravessar parede.
- **Carro atravessa parede e acelera sem comando**: subpassos
  anti-túnel ≤0,28 m/passo (`carSubsteps49`), impacto zera
  componente normal **e aceleração** (`carImpact49`), impacto
  duro corta velocidade e para o passo; sem gás, velocidade
  não sobe sozinha. Direção controlada em rua a provar no
  preview/A56.

## P1
- Orla: `shoreLanding49` veta beco/sem mar/longe — só areia
  seca, mar visível, folga de parede e câmera livre.
- Prefeitura/São Francisco vazios: fallback mobiliado acima.
- Prefeitura pouso longe do Entrar: penalidade >3,8 m.
- FPS aérea/chuva: `perfBudget49` mais contido (pixelRatio,
  raios, sombra fora em aérea/chuva). Sem FPS de A56 afirmado.

## P2
- Pill FPS/aviso/guia em faixas próprias (104/142/188 px),
  guia some com painel aberto.
- Picos do mapa: apron clampado a 42 m (`MAP49`), relevo
  jogável intacto.
- Avatar grande no interior: câmera ≥3,2 m provada.

## Lacunas declaradas
- Bairro Novo, Casa Caiada, Rio Doce, Jardim Atlântico e
  Fragoso seguem sem recorte novo — nada inventado.
- Sensação/FPS/direção reais só preview + A56 com palavra dele.

## Validação
Build OK (61 módulos). `refino49_audit` 19/19; auditoria 48
atualizada p/ regra nova mais forte. Prova visual local em
`docs/provas-local-11-49/` (390×844, headless SwiftShader —
FPS da captura NÃO é do A56): Mercado com avatar+balcão e Misericórdia com avatar/piso/parede visíveis, pill numérica do headless; mobiliário da Misericórdia fora do enquadramento da captura.
Pacote acumulado 11..49: **132 arquivos** (129 + src/tools/
docs do 49; main/gameplay/style/roadmap já estavam).
Alterados/novos do 49: `src/refino49.ts`, `src/main.ts`,
`src/gameplay.ts`, `src/style.css`, `tools/refino49_audit.py`,
`tools/refino48_audit.py`, `docs/REFINO-49.md`,
`docs/REALISMO-ROADMAP.md`.
Novo preview só com palavra específica de Clodoaldo.
