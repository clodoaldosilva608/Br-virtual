# Refino 29 — rotas nas vias locais, interiores/fila/atendente

Local, sem push/deploy/merge, sobre Refinos 11..28 validados.
Núcleo puro `src/refino29.ts`, ligado à UI e exposto em
`__olindaStats.refino29`.

## Rotas

- Grafo construído sob demanda só das polilinhas de via do dado
  local carregado e guardado em cache. Cruzamento geométrico
  entre vias vira nó mesmo sem vértice compartilhado; nenhuma
  rua é inventada.
- UI no painel: origem (minha posição/carro ou lugar buscado),
  destino por nome real, modo **A pé/De carro**, calcular/limpar.
  Linha da rota e marcadores de origem/destino no mundo (3 draws
  substituídos a cada cálculo).
- Resultado com distância total, distância pelas vias, acesso até
  a via declarado à parte, ruas do trajeto com distância, passos
  com direção genérica e **tempo estimado declarado** por classe
  de via (a pé 4,6 km/h; carro 10–32 km/h, ajustado pelo clima
  simulado). Sem linha, horário ou ponto de ônibus.
- Via exclusiva de pedestre não entra em rota de carro.
  Origem/destino longe de via ou componente desconectado retorna
  sem rota, sem caminho inventado.
- Medido no eixo local: **3.045 vias → 11.745 nós e 13.295
  arestas**; build do grafo em Node local ~0,14 s na auditoria
  (não é medição de A56). Rotas reais Encruzilhada→Campo Grande
  a pé e Arruda→Aflitos de carro encontradas no dado local.

## Interiores, fila e atendente

- Painel do ponto ganhou fluxo genérico por tipologia
  (comércio, serviço, repartição, saúde, escola, cultura),
  acessibilidade, privacidade e fala do atendente coerente com a
  demonstração local desligada/ligada.
- Fila refinada: pegar senha genérica, chamar próxima e concluir
  só com a demonstração local ligada; espera é estimativa da
  demo. Desligada, nenhuma senha é emitida. Nada é gravado,
  enviado ou registrado.
- Presença continua desativada sem aceite: sem catálogo, preço,
  pedido, protocolo, agendamento, ingresso ou vínculo oficial
  inventados. Repartição declara ausência de vínculo oficial.

## Validação

- `npm run build` OK.
- `tools/refino29_audit.py`: **20 checagens, 0 falhas**.
- Auditorias anteriores `eixo_validate`, `fix_audit` e
  `refino4`–`refino28_audit` OK na mesma rodada.
- FPS/heap reais não medidos nem inventados; rota desenhada,
  painel e fila só se provam no próximo preview + A56/desktop.

## Limitações e fonte que falta

- Recorte local sem `oneway`, `maxspeed`, ponte/túnel/camada,
  semáforo real nem restrição de conversão: rota é bidirecional
  no modelo e cruzamento geométrico pode não provar conversão
  legal/segura. Tempo não usa trânsito real.
- Base completa de Olinda ausente neste ambiente; grafo do eixo
  local é o medido aqui. Planta interna real segue ausente:
  interior é tipologia declarada dentro da planta existente.
- Ativação real exige aceite, integração e conteúdo conferido
  do responsável; repartição exige autorização oficial.

## Pacote exato acumulado 11..29 — 72 arquivos

Os 69 do Refino 28 mais `src/refino29.ts`,
`tools/refino29_audit.py` e `docs/REFINO-29.md`.
`index.html`, `src/main.ts`, `src/style.css` e
`docs/REALISMO-ROADMAP.md` foram alterados e já estavam no pacote.
Lista completa é a do `docs/REFINO-28.md` acrescida desses três.
