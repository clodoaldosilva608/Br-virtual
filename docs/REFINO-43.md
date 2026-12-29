# Refino 43 — bairros de Olinda na base completa local

Local, sem push/deploy/merge. Núcleo `src/refino43.ts`,
stats `__olindaStats.refino43`.

- Comprovados por nome exato + coordenada no dado carregado:
  **Varadouro** (-184,3; 568,2) e **Peixinhos**
  (-2.158,5; -25,4), com atalhos provados em
  `docs/provas-local-11-41-43/`.
- Lacuna declarada no recorte carregado: Bairro Novo, Casa
  Caiada, Rio Doce, Jardim Atlântico e Fragoso — sem centro,
  spawn ou atalho inventados (nome de comércio não conta).
  Expandir exige novo recorte com fonte livre (OSM/PE3D).
- Auditoria `tools/refino43_audit.py`: 5 checagens.
- Pacote acumulado 11..43: **114 arquivos** (105 + src/tools/
  docs dos Refinos 41, 42 e 43; main/models/gameplay/roadmap
  já estavam no pacote). Screenshots fora do pacote.
