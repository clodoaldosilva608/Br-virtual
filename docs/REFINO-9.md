# Refino 9 — defeitos provados corrigidos na causa

Base: preview do Refino 8, commit `28d74b7`. Trabalho local, sem
push/deploy/merge e sem tocar `main`/produção. Aguardando teste do
dono no A56 e palavra para próximo preview.

## Interior, HUD e interação

- Controles do carro viraram uma fileira flex com margens seguras:
  345,8 px em 360, 369,7 px em 390, 400 px em 540 e 342 px em
  paisagem; **Acelerar inteiro**, sem sobreposição.
- Cluster reposicionado e números redimensionados; coluna de direção
  fora do mostrador; volante inteiro em retrato/paisagem; mãos com
  palma/dedos/polegar em vez de blocos.
- Botão **Entrar** nunca é clique morto: fora da zona, guia explica
  distância/direção ou obstáculo e pisca o chip do carro.
- Spawn usa footprint inteiro do carro e exige saída segura; saída
  escolhe ponto livre com folga, sem espremer entre parede e lataria.
- Capô, tampa/vidro traseiro e núcleo da cabine fechados: sem estepe
  ou motor expostos na vista externa e sem logotipo.
- Select Horário sem truncar; streaming fora dos créditos.

## Rótulos, noite, pés e sombra

- Seu carro: placa 3D **ou** pill do HUD, nunca os dois.
- Dedupe semântico e cluster Milagres/Praia dos Milagres; ponto
  específico ganha do bairro; colisão com respiro e margem de 10 px.
- Noite com piso de luz maior, postes/janelas/faróis reforçados sem
  lavar a cena e sem luz nova.
- `surfaceY` espelha a fita desenhada: corrige pé até 0,252 m abaixo
  do pavimento em avenida larga e blob de sombra enterrado; caixa de
  sombra segue avatar/carro.

## Procedural e placas

- Cumeeira por retângulo envolvente mínimo e recolhida em planta
  côncava; pirâmide só pequena; altura p90 do telhado 3,1→2,35 m;
  cumeeira-quase-ápice nos dados do eixo: 13.606→0.
- Lateral cega virou esparsa; tetos de vãos maiores; prédio alto com
  pilastras/cinta; piso de luminosidade contra bloco escuro; muro e
  sebe dentro do lote.
- Saia/talude e mancha verde recortados pelo vão livre real, sem
  cunhas sobre rua/calçada.
- Placas de nome 0,42 m, duas linhas para nome longo, contraste e
  prioridade por proximidade; genéricas 0,90 m.

## Validação e arquivos

`npm run build` passou. Auditorias `eixo_validate`, `fix_audit` e
`refino4`–`refino9_audit` passaram.

Arquivos: `index.html`, `src/main.ts`, `src/gameplay.ts`,
`src/models.ts`, `src/style.css`, `src/daylight.ts`,
`src/buildings.ts`, `src/streets.ts`, `src/signage.ts`,
`tools/refino9_audit.py`, `docs/REFINO-9.md`,
`docs/REALISMO-ROADMAP.md`.

## Limitações

Mundo completo/GLBs não abrem localmente neste ambiente; interior,
mãos, spawn/saída, rótulos, noite, telhados, lote vazio e placas só
preview + A56 provam. FPS/heap não medidos nem inventados. Cor real
de fachada e lote sem edificação seguem dependendo de
ortoimagem/foto/Mapillary e da camada de terreno/áreas.
