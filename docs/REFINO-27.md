# Refino 27 — segurança, moderação local e privacidade

Local, sem push/deploy/merge. Núcleo puro `src/refino27.ts`, exposto em
`__olindaStats.refino27`.

- Sem conta real, rede, storage, analytics, localização compartilhada
  ou dado pessoal neste núcleo; retenção de sessão efêmera.
- Denúncia local com redação de email/documento/telefone; nada é
  enviado nem gravado.
- Ativação exige aceite registrado + conteúdo conferido; repartição
  exige ainda autorização oficial. Nenhuma transação é executada.
- Auditoria `tools/refino27_audit.py`: 6 checagens OK.
- Limite: moderação real multiusuário, LGPD operacional, autenticação e
  backend seguro são etapa futura com decisão/contrato do dono.
