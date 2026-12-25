# Eixo Encruzilhada/Arruda — derivados nDSM PE3D

Gerado por `tools/eixo_derivados.py` em 2026-12-25.
Faixa oeste lon -34.905..-34.878, lat
-8.048..-8.004. Método do Refino 1 restrito à faixa:
grade 2 m, nDSM=MDE−MDT, candidato 2,5..70 m fora de planta OSM
dilatada/via/área de exclusão, watershed por distância à borda,
segmento 30..6.000 m², preenchimento ≥0,30, altura p90 do nDSM,
base mediana do MDT. Resíduo afim local→UTM: 0.083 m.
Cobertura PE3D da grade: 100.0%.

| Trecho | Cobertura PE3D | Planta OSM (m²) | Candidato nDSM (m²) | Derivados |
|---|---:|---:|---:|---:|
| Arruda / Fundão / Água Fria | 100.0% | 202240 | 4031976 | 20038 |
| Encruzilhada / Campo Grande / Hipódromo / Rosarinho | 100.0% | 581512 | 1941068 | 9102 |
| Aflitos / Espinheiro / Graças (borda sul) | 100.0% | 628660 | 710608 | 3493 |

**32633 derivados** (`src=pe3d-ndsm`, `hSrc=pe3d-derivado`,
ids a partir de -1100001) em derivados-eixo-1.json, derivados-eixo-2.json, derivados-eixo-3.json, derivados-eixo-4.json, derivados-eixo-5.json, derivados-eixo-6.json, derivados-eixo-7.json, derivados-eixo-8.json, derivados-eixo-9.json,
carregados em segundo plano pelo runtime depois do primeiro frame.
Rejeitados: {'area<30m2': 1815, 'preenchimento<0,30': 179}.

## Limites honestos

- Sem ortoimagem PE3D local nesta rodada: não há veto de vegetação nem
  cor de telhado medida; árvore alta fora de área de exclusão pode virar
  volume baixo. Mitigado por área/preenchimento/altura, não eliminado.
- Máscaras de prédio/via/área do Sítio Histórico e da Fase 4.1:
  encontradas []; ausentes neste ambiente ['olinda-sitio-historico.json', 'olinda-orla-salgadinho.json']. Sem elas, a
  costura leste pode gerar derivado encostado na divisa que, no ambiente
  completo, seria mascarado — conferir na prova do preview.
- Segmento watershed ≈ unidade edificada, não lote cadastral. Prédio
  mais novo que o voo LiDAR não aparece; demolido depois do voo aparece.
- Google só referência visual declarada; nada extraído.
