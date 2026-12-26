# Correções dos screenshots do A56 — 25/12/2026 (local, sem push/deploy)

Autorizadas pelo dono ("Corrige avatar, câmera interior e controles
agora"). Push entra junto do deploy completo do eixo agendado para
26/12/2026 ~12:40 BRT, um deploy só. Produção intocada.

1. **Avatar flutuando/sem sombra** — causas: `surfaceY` tomava a
   superfície mais alta entre todas as vias cujo alcance nominal
   cobria o ponto (greide de rua vizinha levantava os pés acima do
   piso desenhado) e o seguimento do piso era suavizado por lerp
   (flutuava descendo ladeira, afundava subindo). Correção: vale a
   fita mais perto (desempate pela mais alta no cruzamento), alcance
   da saia 0,45 m, `grounded` assenta `y=floorY` exato (pulo segue
   físico), blob de contato do avatar 1,18 m/opacidade 0,55 e do
   carro 2,35×4,6 m/0,60 (GLB e procedural).
2. **Câmera interior com clipping** — olho entre os antebraços
   (1,29/-0,30), FOV retrato 70° e olhar até -31° para baixo dentro
   do console. Correção: olho (0,38/1,33/-0,12), alvo -0,72/9 m,
   FOV 64° retrato/60° paisagem, near 0,05, olhar limitado a
   ±0,95 rad horizontal e -0,26..0,30 vertical.
3. **Controles mobile** — freio de mão centrado sobrepunha pedais
   (28 px em 360 px CSS, 5 px em 390 px). Correção: direção 56 px,
   freio de mão 60 px, pedais 62×76/88 px, margens 8 px —
   sobreposição 0 px em 360/390/540 px (`tools/fix_audit.py`).
   Card de instruções menor (máx. 340 px) e temporário: some em
   6 s ou no primeiro toque; prompt de interação segue permanente.
   Fileira de atalhos sem máscara na esquerda (1º item inteiro).
4. **Atalhos do eixo** — pouso na calçada da rua real mais perto
   quando o centroide está a >6 m de via: Encruzilhada→Av. Beberibe
   (25,9 m), Campo Grande→Rua Manuel de Barros Lima (37,6 m),
   Arruda→Rua José Austregésilo (22,8 m), Aflitos→Rua Carneiro
   Vilela (64,2 m), medidos em `tools/fix_audit.py`.

Validação: `npm run build` e `tools/eixo_validate.py` OK. Mundo
completo não abre local (dados base e `public/models/*.b64`
ausentes neste ambiente): assentamento visual, câmera interior e
controles só o preview completo + A56 do dono provam. FPS/heap não
medidos.
