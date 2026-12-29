# Refino 40 — Centro Histórico com a base completa local

Local, sem push/deploy/merge, sobre Refinos 11..39.
Núcleo puro `src/refino40.ts`, exposto em
`__olindaStats.refino40`. A base completa agora está presente
localmente em `public/data/` (assets copiados do clone da
`develop` pública em 26/12/2026, sem sobrescrever o eixo).

## Base conferida localmente

- `olinda-sitio-historico.json`: 7.222 prédios, 854 vias,
  156 áreas, 239 POIs, 7 landmarks (Alto da Sé, Quatro
  Cantos, Mercado da Ribeira, Casa dos Bonecos Gigantes,
  Igreja do Carmo, Prefeitura de Olinda, Mercado Eufrásio
  Barbosa). POIs nomeados incluem Convento e Igreja de São
  Francisco e Convento São Bento; vias incluem Rua do
  Amparo, Ladeira da Misericordia e Rua Ladeira da Sé.
- `olinda-orla-salgadinho.json`: 4.661 prédios, 1.475 vias,
  237 áreas, 118 POIs, 17 landmarks.
- `recife-eixo-encruzilhada-arruda.json`: 10.313 prédios,
  3.045 vias, 370 áreas, 524 POIs, 21 landmarks.
- Derivados eixo 1–9, derivados-refino1 1–4, terrenos e
  manifestos presentes.

## O que mudou

- `historicCoverage40(nodes)`: total, por tipo, por fonte,
  presentes, ausentes e nota de lacuna declarada — marco sem
  comprovação no dado não é inventado.
- `historicVisit40(kind)`: contexto genérico de visita por
  tipo (alto-da-se, quatro-cantos, amparo, sao-bento,
  sao-francisco, mercado-ribeira, ladeira), sempre
  `presenceEnabled:false`, sem ingresso/horário/catálogo/
  vínculo oficial.
- Stats `__olindaStats.refino40` com cobertura, visitas,
  builder histórico e nota.

## Cobertura real medida

8 nós históricos encontrados no dado local: Alto da Sé
(landmark e POI), Quatro Cantos (landmark), Mercado da
Ribeira (landmark), Amparo (landmark), Convento e Igreja de
São Francisco (POI), Convento São Bento (POI) e Rua do
Amparo (via, declividade 8,9%). Builder: 2.464 triângulos,
2 draws, 74 colisores.

Lacunas honestas, declaradas e não inventadas:

- Tipo `ladeira` sem nó próprio nesta associação, apesar de
  Ladeira da Misericordia/Rua Ladeira da Sé existirem no
  dado — o classificador atual não gerou o nó.
- Duplicidade Alto da Sé (landmark+POI) e Amparo
  (landmark+via) nos nós atuais; dedupe perfeito não é
  afirmado.

## Prova local

Screenshots reais em `docs/provas-local-11-39-40/` (mobile
540×1170, headless SwiftShader, stats em `stats.json`; único
erro: 404 de favicon):

- `01-alto-da-se-dia.png` — pouso em calçada da Rua Bispo
  Coutinho, 10 m do Alto da Sé, carro a 6 m; paralelepípedo,
  vista sobre o casario e o mar, rótulos Mercado da Ribeira/
  Quatro Cantos legíveis.
- `02-mercado-ribeira-dia.png` — 14 m do Mercado da Ribeira,
  carro a 7 m; colunas/banco genéricos do builder histórico
  no enquadramento. Limitação: o chão lê verde/aberto na
  captura, apesar do pouso provado em calçada pelos stats.
- `03-quatro-cantos-dia.png` — calçada da Rua Prudente de
  Morais, 4 m do lugar, carro a 6 m.

Enquadramento do marco no headless é limitação declarada;
leitura final só preview + A56/desktop provam.

## Validação

- `npm run build` OK (aviso conhecido do chunk Three).
- Auditoria nova `tools/refino40_audit.py`: 6 checagens,
  0 falhas, carregando as três camadas reais e reproduzindo
  a entrada do runtime.
- FPS/heap não medidos nem inventados.

## Pacote

Acumulado 11..40: **105 arquivos** (102 do Refino 39 +
`src/refino40.ts`, `tools/refino40_audit.py`,
`docs/REFINO-40.md`; `src/main.ts` e roadmap já estavam).
Screenshots de prova não entram no pacote. Sem push/deploy/
merge: preview único 11..40 só com palavra específica do dono.
