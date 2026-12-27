# Refino 26 — interiores por tipologia, fila e rotas

Local, sem push/deploy/merge. Núcleo puro `src/refino26.ts`, exposto em
`__olindaStats.refino26`, sobre interiores 15/16/19 e presença 21.

- Seis tipologias detalhadas (comércio, serviço, repartição, saúde,
  escola, cultura): zonas, mobiliário genérico, acessibilidade e zonas
  de colisão. Presença nasce desativada; sem catálogo/preço/protocolo/
  horário inventados.
- Fila/senha genérica só na demonstração local habilitada; desligada,
  não emite senha. Atendente rotula ponto não ativado honestamente.
- Rotas a pé/carro por Dijkstra somente sobre nós/arestas fornecidos
  pelo dado, com distância e ruas nomeadas quando presentes. Sem
  aresta, sem rota; sem linha/horário/ponto de ônibus inventados.
- Auditoria `tools/refino26_audit.py`: 8 checagens OK.
- Limite: ligar rota ao grafo completo de vias e à UI de destino exige
  prova no preview com base completa; planta interna real segue ausente.
