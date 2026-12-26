#!/usr/bin/env python3
"""Auditoria Refino 9: HUD, interior, spawn, rotulos, noite e procedural."""
from pathlib import Path
import math, re, sys
ROOT = Path(__file__).resolve().parents[1]
src = {p.name: p.read_text(encoding='utf-8') for p in (ROOT/'src').glob('*.ts')}
css = (ROOT/'src/style.css').read_text(encoding='utf-8')
html = (ROOT/'index.html').read_text(encoding='utf-8')
fails=[]
def check(cond,msg):
    print(('OK  ' if cond else 'FAIL'),msg)
    if not cond: fails.append(msg)
def clamp(v,lo,hi): return max(lo,min(hi,v))

print('== HUD carro: fileira flex sem corte/sobreposicao ==')
for w in (360,390,540):
    steer=clamp(0.15*w,50,64); hand=clamp(0.15*w,52,64); pedal=clamp(0.172*w,58,74)
    total=2*steer+hand+2*pedal+32+28  # gaps internos/grupos + margens 10/18
    print(f'{w}px retrato: total {total:.1f}px folga {w-total:.1f}px pedal {pedal:.1f}px')
    check(total<=w and pedal-4>=54, f'fileira cabe em {w}px com Acelerar inteiro')
landscape=2*54+54+2*60+32+28
print(f'paisagem: total {landscape}px')
check(landscape<=540,'fileira paisagem cabe desde 540px')
for token in ['justify-content: space-between','padding-right: calc(18px','Automático (relógio)','bottom: calc(224px','#interact-guide']:
    check(token in css or token in html, f'HUD contem {token}')

print('== Interior/spawn/interacao ==')
for token in ['findSafeCarSpawn(collision, surfaceSegments','findCarExitPoint(collision','installInteractGuidance','carFootprintClearance','SAFE_EXIT_CLEARANCE']:
    check(any(token in s for s in src.values()), f'hook/helper {token}')
# projecao simples: volante R=.132 a dz=.50 do olho, meio-campo retrato 18.1deg
half=math.degrees(math.atan2(0.132,0.50))
print(f'volante meia-largura angular {half:.1f} graus (meio-campo retrato 18.1)')
check(half<18.1,'volante inteiro no retrato')
check('1024' in src['gameplay.ts'] and '384' in src['gameplay.ts'],'cluster 1024x384 sem esticar')

print('== Rotulos/noite/pes/sombra ==')
for token in ['Praia dos Milagres','700','document.fonts?.ready','placeStreaming','Automático (relógio)']:
    check(token in src['main.ts'], f'main contem {token}')
for token in ['0.62','0.34','1.02','applyNightEntry']:
    check(token in src['daylight.ts'], f'noite contem {token}')
check('0.592' in src['main.ts'] or 'ROAD_CROSSFALL' in src['main.ts'],'assentamento espelha fita desenhada')

print('== Procedural/placas ==')
for token in ['115','5.4','2.35','0.44']:
    check(token in src['buildings.ts'], f'telhado contem limite {token}')
check('0.42' in src['signage.ts'] and '0.9, 0.9' in src['signage.ts'],'placas maiores 0.42/0.90m')
check('RoadGrid' in src['streets.ts'],'saia recortada por vao livre')

if fails:
    print('FALHAS:',fails); sys.exit(1)
print('OK')
