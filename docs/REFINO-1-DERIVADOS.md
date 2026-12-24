# Refino 1 — edificações derivadas do LiDAR PE3D (auditoria polígono a polígono)

Gerado por `tools/refino_derivados.py` em 2026-12-24.
Só `develop`/preview; `main`/produção intocados. Pixel-perfect é meta
direcional, não promessa: o que entra é o que a fonte livre sustenta,
com método e limite declarados por prédio (`hSrc`/`src` nos dados).

## Por que faltava edificação (medido)

A planta OSM cobre só parte do tecido construído fora do núcleo
histórico. Comparando planta OSM × nDSM (MDE−MDT) do PE3D na grade de
2 m do bbox da Fase 4.1: candidato a edificação fora de planta/via/
área de exclusão = **3557932 m²**. Em Peixinhos/Jardim
Brasil a área candidata é ~18× a área de planta OSM do recorte —
rua existe no OSM, casa não. É o buraco que o dono viu.

## Auditoria por trecho (recortes declarados, sobrepostos)

| Trecho | Cobertura PE3D | Planta OSM (m²) | Candidato nDSM (m²) | Derivados novos |
|---|---:|---:|---:|---:|
| Rio Doce sul / Casa Caiada norte | 100.0% | 265260 | 497560 | 2905 |
| Casa Caiada / Bairro Novo | 91.9% | 245324 | 44876 | 265 |
| Entorno do Sítio Histórico (fora do raio de exclusão) | 100.0% | 489168 | 514696 | 3063 |
| Peixinhos / Jardim Brasil (oeste) | 100.0% | 87372 | 1593672 | 7505 |
| Salgadinho / Varadouro (faixa central, folhas novas) | 63.6% | 348796 | 1216844 | 6688 |
| Sul do bbox (divisa com Recife) | 54.2% | 196284 | 118532 | 707 |

## O que entrou

- **18621 prédios derivados** (`src=pe3d-ndsm`,
  `hSrc=pe3d-derivado`, id negativo sequencial a partir de -900001):
  planta = contorno do segmento nDSM simplificado, altura = p90 do
  nDSM (medida LiDAR), base = mediana do MDT. Render como volume
  simples (parede + telhado, sem detalhe de fachada) para caber no
  orçamento do celular; cor de parede da paleta moderna existente.
- **Cor de telhado medida** na ortoimagem PE3D (mediana RGB não-verde
  dentro da planta, campo `roof`): 3137 prédios OSM da Fase 4.1
  e 7817 derivados, onde a orto cobre (folhas
  SC-25-V-A-III-1-NE-A-II, SC-25-V-A-III-1-NE-A-III, SC-25-V-A-III-1-NE-C-I, SC-25-V-A-III-1-NO-B-IV, SC-25-V-A-III-1-NO-D-II). Orto é consulta de cor média — nenhum raster
  ou textura entra no produto.
- Total de prédios: **11883 → 30504**.
  Altura medida: prédios OSM 4.1 com `hSrc=pe3d` =
  4498 (inalterado) + 18621 derivados com altura
  p90 LiDAR; estimados declarados seguem os mesmos da Fase 4.1.
- Rejeitados pelo filtro: {'area<30m2': 1185, 'preenchimento<0,30': 114} (área, preenchimento ou
  altura fora do critério — não viram prédio).

## Método (resumo; detalhe no cabeçalho da ferramenta)

Grade 2 m; candidato nDSM 2,5..70 m fora de planta OSM dilatada, via,
área de exclusão (água/praia/parque/mata/cemitério/quadra), núcleo
histórico (raio 650 m dos Quatro Cantos) e pixel
verde de orto (vegetação). Massas geminadas separadas por watershed
sobre distância à borda (marcadores ≥3 m, janela 10 m). Segmento
30..6.000 m², preenchimento ≥0,30, p90 ≥2,5 m. Resíduo da conversão
afim local→UTM nesta grade: 0.093 m.

## Limites honestos

- **Faixa central coberta nesta rodada**: as folhas da fileira
  lat ≈−8,042..−8,020 (NE-A-III Salgadinho/Varadouro/orla, NO-B-IV
  Encruzilhada/Arruda/Aflitos, NO-B-III Casa Amarela/Casa Forte)
  entraram no acervo em 24/12/2026 — Salgadinho/Varadouro agora têm
  derivado e altura medida. Pendência restante da fileira: orto da
  NO-B-III (1464), aparentemente inexistente no portal; sem orto não
  há cor de telhado medida nem veto de vegetação ali (fora deste bbox).
  Próximo eixo Encruzilhada/Campo Grande/Arruda/Aflitos: MDT+MDE da
  NO-B-IV já baixados; falta 1 query OSM do recorte a oeste de
  lon −34,878 e rodar o pipeline — dado não bloqueia mais.
- Segmento watershed ≈ unidade edificada, **não lote cadastral**:
  casa geminada pode fundir/dividir errado; planta tem resolução de
  2 m e simplificação de 1,2 m. Árvore alta fora de área de exclusão e
  sem orto para vetar pode virar volume baixo — mitigado por área/
  preenchimento/altura, não eliminado.
- Prédio mais novo que o voo LiDAR não aparece; demolido depois do voo
  aparece. Data do voo: não consta no acervo local (não afirmada).
- Cor de telhado é média da orto (sombra/árvore sobre o telhado
  contaminam); parede continua paleta, não medição casa a casa —
  fachada por imóvel exige foto livre/Mapillary ou referência visual
  conferida trecho a trecho (lista em `docs/REFINO-1-REFERENCIA.md`).
- Google Maps/Street View: referência visual apenas, por decisão do
  dono; nenhuma imagem/geometria/textura do Google entra no produto.

## Como rodar de novo

```sh
python3 tools/refino_derivados.py   # idempotente sobre o JSON 4.1
```
