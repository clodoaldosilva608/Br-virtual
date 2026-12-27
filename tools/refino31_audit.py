#!/usr/bin/env python3
"""Auditoria do Refino 31: navegação guiada."""
import json, subprocess, sys, tempfile
from pathlib import Path
from types import SimpleNamespace
ROOT = Path(__file__).resolve().parents[1]
ENTRY = r"""
import { readFileSync } from "node:fs";
const r = await import(process.argv[2] + "/src/refino31.ts");
const r29 = await import(process.argv[2] + "/src/refino29.ts");
// Rota em L: norte 200 m, depois leste 200 m (x leste, z sul).
const guide = r.buildRouteGuide31(
  [{x:0,z:0},{x:0,z:-200},{x:200,z:-200}], "pe", "Destino Teste");
const start = r.advanceGuide31(guide, {x:0,z:0}, {headingDeg:0, nowMs:0});
const mid = r.advanceGuide31(guide, {x:0,z:-150}, {headingDeg:0, previousProgressM:150, nowMs:1000});
const turned = r.advanceGuide31(guide, {x:100,z:-200}, {headingDeg:90, previousProgressM:300, nowMs:2000});
const arrived = r.advanceGuide31(guide, {x:195,z:-198}, {headingDeg:90, previousProgressM:390, nowMs:3000});
const offBrief = r.advanceGuide31(guide, {x:80,z:-100}, {headingDeg:0, previousProgressM:100, offRouteSinceMs:0, nowMs:2000});
const offSustained = r.advanceGuide31(guide, {x:80,z:-100}, {headingDeg:0, previousProgressM:100, offRouteSinceMs:0, nowMs:5000});
const offCooldown = r.advanceGuide31(guide, {x:80,z:-100}, {headingDeg:0, previousProgressM:100, offRouteSinceMs:0, nowMs:5000, lastRecalculateMs:4000});
const eixo = JSON.parse(readFileSync(process.argv[2]+"/public/data/recife-eixo-encruzilhada-arruda.json","utf8"));
const graph = r29.buildRouteGraph29(eixo.roads);
const byName = Object.fromEntries(eixo.landmarks.map(p=>[p.name,p]));
const route = r29.findRoute29(graph, byName["Encruzilhada"], byName["Campo Grande"], "pe");
const realGuide = r.buildRouteGuide31(route.points, "pe", "Campo Grande");
const layouts = [[320,640],[360,800],[390,844],[540,1170],[844,390],[1920,959]]
  .map(([w,h])=>r.guideHudLayout31(w,h,{largeTargets:true}));
console.log(JSON.stringify({guide,start,mid,turned,arrived,offBrief,offSustained,offCooldown,
  real:{found:route.found,totalM:realGuide?.totalM,maneuvers:realGuide?.maneuvers.length,
    kinds:realGuide?.maneuvers.map(m=>m.kind)},
  layouts, cardinals:[0,45,90,180,270].map(r.cardinal31),
  minimap:r.minimapRoutePoints31(guide,(x,z)=>({px:x/2,py:z/2})),
  none:r.advanceGuide31(null,{x:0,z:0}), empty:r.buildRouteGuide31([{x:0,z:0}],"pe")}));
"""
def ns(v):
    if isinstance(v, dict): return SimpleNamespace(**{k: ns(x) for k,x in v.items()})
    if isinstance(v, list): return [ns(x) for x in v]
    return v
with tempfile.TemporaryDirectory() as td:
    entry=Path(td)/"entry.ts"; bundle=Path(td)/"bundle.mjs"
    entry.write_text(ENTRY)
    subprocess.run([str(ROOT/"node_modules/.bin/esbuild"),str(entry),"--bundle","--platform=node","--format=esm",f"--outfile={bundle}"],check=True,capture_output=True,text=True)
    output=subprocess.run(["node",str(bundle),str(ROOT)],check=True,capture_output=True,text=True).stdout
m=ns(json.loads(output)); fails=[]; checks=0
def check(c,msg):
    global checks; checks+=1
    print(("OK  " if c else "FAIL"),msg)
    if not c: fails.append(msg)

check(m.guide.totalM == 400 and m.guide.maneuvers[0].kind == "partida"
  and m.guide.maneuvers[-1].kind == "chegada", "guia em L: 400 m, partida e chegada")
check(any(x.kind == "direita" for x in m.guide.maneuvers),
  "curva norte->leste vira manobra à direita pela geometria")
check(m.start.status == "seguindo" and m.start.remainingM == 400
  and m.start.cardinal == "N", "partida seguindo p/ norte com restante total")
check("Vire à direita" in m.mid.instruction and m.mid.distanceToManeuverM == 50,
  "passo anuncia manobra e distância até ela")
check(m.turned.progressM == 300 and m.turned.remainingM == 100
  and m.turned.cardinal == "L", "progresso/restante/bússola coerentes após a curva")
check(m.arrived.status == "chegou" and "Você chegou" in m.arrived.instruction,
  "chegada dentro do raio declarado encerra o guia")
check(m.offBrief.status == "fora-da-rota" and not m.offBrief.shouldRecalculate,
  "desvio breve não recalcula (histerese)")
check(m.offSustained.shouldRecalculate and "vias locais" in m.offSustained.recalculateReason,
  "desvio sustentado pede recálculo só pelo grafo local")
check(not m.offCooldown.shouldRecalculate, "cooldown impede recálculo em loop")
check(m.real.found and m.real.totalM > 500 and m.real.maneuvers >= 2,
  f"rota real Encruzilhada->Campo Grande guiada: {m.real.totalM} m, {m.real.maneuvers} manobras")
check(all(x.fits and x.widthPx <= 380 for x in m.layouts),
  "cartão-guia cabe sem corte 320px..desktop e paisagem")
check(m.cardinals == ["N","NE","L","S","O"], "bússola cardinal coerente (x leste, z sul)")
check(len(m.minimap) >= 2 and m.minimap[-1].px == 100,
  "polilinha do minimapa usa a mesma rota/destino")
check(m.none.status == "sem-rota" and m.empty is None,
  "sem rota/ponto único não inventa guia")
check("estimativa declarada" in m.mid.caption, "legenda acessível declara estimativa")
main=(ROOT/"src/main.ts").read_text(); index=(ROOT/"index.html").read_text(); css=(ROOT/"src/style.css").read_text()
check("advanceGuide31" in main and "calculateRoute29(true)" in main
  and "routeGuide31" in main, "runtime liga guia, recálculo e minimapa")
check("route-guide31" in index and "aria-live" in index, "cartão-guia acessível no HUD")
check("#route-guide31" in css and "max-width:calc(100vw - 16px)" in css,
  "CSS do guia contido na viewport")

print(f"\n{checks} checagens, {len(fails)} falhas")
sys.exit(1 if fails else 0)
