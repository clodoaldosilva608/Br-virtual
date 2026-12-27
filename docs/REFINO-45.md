# Refino 45 — defeitos do teste real no A56 (preview Refino 44)

Local, sem push/deploy/merge. Evidência do dono em 27/12/2026:
a pé **21 FPS · 1% 17** e **20 FPS · 1% 15**; vista aérea/mapa
**8–9 FPS**. Nenhum FPS novo é afirmado.

## Causas corrigidas
- **Oval gigante no carro**: regra antiga
  `body.car-mode #perf-meter{bottom:150px}` tinha especificidade
  maior que o `bottom:auto` do Refino 44; top+bottom esticavam
  a pill pela tela. Agora altura fixa de 28 px, `bottom:auto
  !important`, topo-esquerda em todo modo/viewport, sem cobrir
  prompt/controles.
- **Aérea 8–9 FPS no toque**: sombra externa desligada na
  aérea, pixelRatio ≤0,85→0,65 por degrau, full ≤220→110 m,
  detail contido; perfil restaurado ao sair. Meta declarada.
- **Meio da via**: sair do carro prefere calçada provada a
  ≤16 m; placa "Seu carro" menor (0,44), mais baixa e some
  a <10 m; chips sem fade/corte (rolagem inteira); ações
  afastadas da borda direita (botão flutuante cobria Câmera).
- **Interior**: olho recuado (z −0,36), FOV retrato até 76°,
  pitch que sobe cluster/volante acima dos controles e
  braços/mangas mais finos (0,026/0,034 m).

## Validação
`npm run build` OK (57 módulos); `refino45_audit` 15/15; bateria eixo/fix/refino2–45 verde (refino8 atualizada p/ INTERIOR45). Screenshot local não capturado nesta rodada. Pacote acumulado
11..45: **120 arquivos** (117 + src/tools/docs do 45).
Novo preview só com palavra específica de Clodoaldo; FPS da
aérea/pill/interior só o A56 confirma.
