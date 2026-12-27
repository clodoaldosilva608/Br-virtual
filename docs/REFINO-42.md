# Refino 42 — avatar/carro/NPC/câmera/tráfego/som

Local, sem push/deploy/merge. Núcleo `src/refino42.ts`,
stats `__olindaStats.refino42`.

- Marcha: balanço de braço por velocidade e braço mais junto
  ao corpo (some o vão que destacava a manga); só juntas do
  rig existente, sem dedo/mão/porta inventados.
- NPC cede por tempo até colisão (parar/desviar/seguir),
  câmera nunca além da folga livre com atraso/FOV contidos,
  som com ducking e legenda de impacto priorizada.
- Auditoria `tools/refino42_audit.py`: 6 checagens.
- Pacote acumulado 11..42: **111 arquivos**.
