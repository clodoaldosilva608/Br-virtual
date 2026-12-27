# Refino 25 — clima simulado de Recife/Olinda

Local, sem push/deploy/merge. Núcleo puro `src/refino25.ts`, seletor
“Clima (simulação)” no painel e estado em `__olindaStats.refino25`.

- Presets declarados: sol, nublado, chuva fraca, chuva forte e vento
  costeiro. **Não é previsão nem observação real**; sem rede/sensor.
- Molhado sobe na chuva e seca devagar; efeitos declarados em sol,
  névoa (ligada no runtime), exposição, roughness/poças, áudio de
  chuva/vento, velocidade/headway do tráfego, pedestres, atrito e
  distância de frenagem. Atrito molhado ligado ao carro; interior
  preservado.
- Maré apenas visual e só quando o chamador provar base disponível;
  sem tábua de maré real afirmada.
- Auditoria `tools/refino25_audit.py`: 8 checagens OK.
- Limite: chuva visual por partículas, material molhado por objeto e
  som dedicado ainda dependem de prova visual/auditiva no preview.
