"""Auditoria das correcoes 25/12/2026 (avatar/camera/controles).

Sem mundo completo local (public/data base e public/models/*.b64
ausentes): amostra o terreno do eixo e as vias do eixo para os
atalhos, e mede caixas CSS dos controles do carro antes/depois.
Nao inventa FPS/heap; prova final e preview + A56 do dono.
"""
import json, math, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
world = json.loads((root/'public/data/recife-eixo-encruzilhada-arruda.json').read_text())
terr = json.loads((root/'public/data/terrain-eixo.json').read_text())

def height_at(x,z):
    gx,gy=terr['gridX'],terr['gridY']
    fx=min(1,max(0,(x-terr['minX'])/(terr['maxX']-terr['minX'])))*(gx-1)
    fy=min(1,max(0,(z-terr['minZ'])/(terr['maxZ']-terr['minZ'])))*(gy-1)
    x0=min(gx-2,int(fx)); y0=min(gy-2,int(fy)); dx,dy=fx-x0,fy-y0
    h=terr['heights']; i=y0*gx+x0
    return h[i]*(1-dx)*(1-dy)+h[i+1]*dx*(1-dy)+h[i+gx]*(1-dx)*dy+h[i+gx+1]*dx*dy

def nearest_road(x,z):
    best=None
    for r in world['roads']:
        if r['kind'] in ('footway','path','steps','pedestrian','cycleway'): continue
        pts=r['points']
        for a,b in zip(pts,pts[1:]):
            dx,dz=b[0]-a[0],b[2]-a[2]; l2=dx*dx+dz*dz
            if l2<16: continue
            t=min(1,max(0,((x-a[0])*dx+(z-a[2])*dz)/l2))
            px,pz=a[0]+dx*t,a[2]+dz*t
            d=math.hypot(x-px,z-pz)
            if best is None or d<best[0]: best=(d,px,pz,r.get('name'),r['width'])
    return best

print('== Atalhos do eixo: centroide -> rua real mais perto ==')
for name in ('Encruzilhada','Campo Grande','Arruda','Aflitos'):
    lm=next(l for l in world['landmarks'] if l['name']==name)
    d,px,pz,road,width=nearest_road(lm['x'],lm['z'])
    print(f"{name}: centroide=({lm['x']:.0f},{lm['z']:.0f}) terreno={height_at(lm['x'],lm['z']):.2f}m "
          f"rua={road or '(sem nome)'} dist={d:.1f}m pouso=({px:.0f},{pz:.0f}) terreno_pouso={height_at(px,pz):.2f}m")
print('Quatro Cantos (centro historico aprox. -33,78): terreno='
      f"{height_at(-33,78):.2f}m (vias base ausentes local; surfaceY nao amostravel aqui)")
print('Pes do avatar: origem do modelo y=0 (GLB recentrado -box.min.y; procedural idem),')
print('grounded agora assenta y=floorY exato -> offset dos pes = 0,00 m por construcao.')

print('\n== Controles do carro: caixas x (px CSS) antes -> depois ==')
def boxes(w, steer, gap_s, hand, pedal, gap_p, margin):
    steer_box=(margin, margin+2*steer+gap_s)
    hand_box=(w/2-hand/2, w/2+hand/2)
    pedals=(w-margin-(2*pedal+gap_p), w-margin)
    overlap=max(0,min(hand_box[1],pedals[1])-max(hand_box[0],pedals[0]))+ \
            max(0,min(steer_box[1],hand_box[1])-max(steer_box[0],hand_box[0]))
    return steer_box,hand_box,pedals,overlap
for w in (360,390,540):
    before=boxes(w,64,12,68,70,12,14)
    after=boxes(w,56,8,60,62,8,8)
    print(f"largura {w}: antes steer{before[0]} freioMao{before[1]} pedais{before[2]} sobreposicao={before[3]:.0f}px | "
          f"depois steer{after[0]} freioMao{after[1]} pedais{after[2]} sobreposicao={after[3]:.0f}px")
    assert after[3]==0

print('\n== Camera interior: olho antigo (0.38,1.29,-0.30) -> novo (0.38,1.33,-0.12) ==')
for label,eye in [('antes',(0.38,1.29,-0.30)),('depois',(0.38,1.33,-0.12))]:
    wheel=math.dist(eye,(0.38,0.95,0.34)); arm=math.dist(eye,(0.66,0.86,-0.18))
    dash=math.dist(eye,(0.38,1.01,0.60))
    print(f"{label}: dist volante={wheel:.2f}m raiz_braco={arm:.2f}m tampo_painel={dash:.2f}m")
print('OK')
