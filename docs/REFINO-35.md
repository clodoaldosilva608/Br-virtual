# Refino 35 — fachadas/ruas/vegetação/mar/luz/materiais

Local, sem push/deploy/merge, sobre Refinos 11..34.
Núcleo puro `src/refino35.ts`, exposto em
`__olindaStats.refino35`.

- Fachada procedural determinística por semente e uso:
  matiz/saturação/luminosidade declarados, ritmo de vãos,
  marquise comercial, varanda, platibanda e idade aparente
  inferida. Detalhe por distância/qualidade (completo ≤
  70–220 m, médio, impostor) com teto de triângulos extras
  384/128/0. **Não é a cor/fachada real do imóvel.**
- Repetição medida na auditoria: **336 assinaturas distintas
  em 500** fachadas residenciais da amostra (67,2%).
- Rua com desgaste/remendo/aspereza procedurais por trecho,
  sem levantamento real do pavimento.
- Vegetação por forma genérica e contexto (copa larga,
  coqueiro, mangue perto de água, arbusto), altura/copa/
  balanço variados e teto de triângulos por forma; espécie
  real não é afirmada.
- Mar/luz simulados: altura de onda e espuma pelo vento,
  especular e temperatura de cor pela elevação do sol,
  aspereza do material caindo com o molhado. Sem sensor,
  tábua de maré ou observação real.

## Validação

- `npm run build` OK (48 módulos; aviso conhecido do chunk
  Three acima de 500 kB).
- `tools/refino35_audit.py`: **12 checagens, 0 falhas**.

## Limitações e fonte que falta

Cor/fachada imóvel a imóvel, espécie da árvore e estado do
mar dependem de ortoimagem PE3D, fotos próprias/Mapillary
conferidos e fonte de maré/clima autorizada. Leitura visual
só preview único + A56/desktop.

## Pacote exato acumulado 11..35 — 90 arquivos

Os 87 do Refino 34 mais `src/refino35.ts`,
`tools/refino35_audit.py` e `docs/REFINO-35.md`.
`src/main.ts` alterado, já estava no pacote.
