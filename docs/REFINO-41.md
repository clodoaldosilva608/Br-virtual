# Refino 41 — anéis nos braços + chão aberto

Local, sem push/deploy/merge, sobre Refinos 11..40.
Núcleo puro `src/refino41.ts`, stats `__olindaStats.refino41`.

- Causa dos anéis: barra da manga do avatar GLB era torus
  branco saliente (raio 0,061 + tubo 0,011) desalinhado do
  braço. Vira faixa cilíndrica rente (0,058/0,056 m, saliência
  declarada 2 mm) com costura rente; idem no avatar
  procedural/NPC (`src/gameplay.ts`).
- Chão urbano aberto (Arruda bege, Mercado da Ribeira verde
  chapado): paleta urbana/quintal/grama mais escura e gasta
  (`GROUND_PALETTE41`) e detalhe de fragmento mais forte
  (mancha/lote/fino), desbotando com a distância. Textura
  genérica declarada: não inventa lote, divisa, uso do solo,
  pavimentação nem cor real sem ortoimagem/foto.
- Prova: `docs/provas-local-11-41-43/` (avatar, Arruda,
  Mercado). Auditoria `tools/refino41_audit.py`: 6 checagens.
- Pacote acumulado 11..41: **108 arquivos**.
