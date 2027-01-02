#!/usr/bin/env python3
"""Refino 51: A56 aérea/interior/chips/cockpit/spawn + runtime."""
import json, subprocess, sys, tempfile
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
ENTRY = '''
import fs from "node:fs";
const r = await import(process.argv[2] + "/src/refino51.ts");
const main = fs.readFileSync(process.argv[2] + "/src/main.ts", "utf8");
const game = fs.readFileSync(process.argv[2] + "/src/gameplay.ts", "utf8");
const css = fs.readFileSync(process.argv[2] + "/src/style.css", "utf8");
const day = fs.readFileSync(process.argv[2] + "/src/daylight.ts", "utf8");
console.log(JSON.stringify({
  perf: r.perfBudget51(true,true,false,1),
  perfGround: r.perfBudget51(true,false,false,1),
  disc: r.DISC51,
  frameBehind: r.interiorFrameScore51({distM:5.4,clearM:2,focalAlign01:0.95,behindAlign01:0.9,focalDistM:8,blocked:false}),
  frameFront: r.interiorFrameScore51({distM:5.4,clearM:2,focalAlign01:0.95,behindAlign01:-0.9,focalDistM:8,blocked:false}),
  frameClose: r.interiorFrameScore51({distM:3,clearM:2,focalAlign01:0.95,behindAlign01:0.9,focalDistM:8,blocked:false}),
  styles: ["publico","igreja","mercado","restaurante"].map(k=>r.attendantStyle51(k)),
  spawnRoad: r.sidewalkSpawn51({lateralM:0,halfM:3,walkM:1.5,pedestrian:false,inBuilding:false}),
  spawnWalk: r.sidewalkSpawn51({lateralM:3.8,halfM:3,walkM:1.5,pedestrian:false,inBuilding:false}),
  cockpit: r.COCKPIT51, chips: r.CHIPS51,
  src: {
    perf: main.includes("perfBudget51(coarsePointer") && main.includes("budget47.baseRadiusM"),
    stream: main.includes("Math.min(0.6,") && main.includes("Math.min(0.5,"),
    disc: main.includes("estuário ESCURO") && day.includes("0x24382f"),
    frame: game.includes("interiorFrameScore51(") && main.includes("interiorCamera55("),
    attendant: game.includes("attendantStyle51") && !game.includes("shirt: 0xe8edf2"),
    furniture: game.includes("assento madeira") && game.includes("planta de vaso removida"),
    sign: game.includes("letreiro mais baixo"),
    cockpit: game.includes("COCKPIT51.pillarXM") && game.includes("berço da tela"),
    spawn: main.includes("spawn inicial na calçada"),
    chips: css.includes("Refino 51: chips") && css.includes("scroll-snap"),
  },
}));
'''
fails=[]; checks=0
def check(c,msg):
    global checks; checks+=1
    print(("OK  " if c else "FAIL"),msg)
    if not c: fails.append(msg)
with tempfile.TemporaryDirectory() as td:
    e=Path(td)/"e.ts"; b=Path(td)/"b.mjs"; e.write_text(ENTRY)
    subprocess.run([str(ROOT/"node_modules/.bin/esbuild"),str(e),
        "--bundle","--platform=node","--format=esm",
        f"--outfile={b}"],check=True,capture_output=True,text=True)
    m=json.loads(subprocess.run(["node",str(b),str(ROOT)],
        check=True,capture_output=True,text=True).stdout)
check(m["perf"]["pixelRatioMax"]<=0.38 and m["perf"]["baseRadiusM"]<=820
      and m["perf"]["midRadiusM"]<=360 and not m["perf"]["shadow"],
      "aérea toque: pixelRatio/base/mid contidos, sem sombra")
check(m["perf"]["streamMs"]<=0.6 and m["perf"]["backgroundMs"]<=0.5,
      "fatia síncrona curta (1% low)")
check(m["disc"]["hazeLuminanceCap"]<=0.2,"fade sul escuro, sem branco")
check(m["frameBehind"]>0,"câmera atrás recuada aceita")
check(m["frameFront"] is None or m["frameFront"]<0,"câmera de frente (clone) vetada")
check(m["frameClose"] is None or m["frameClose"]<0,"câmera perto demais vetada")
check(all(s["shirt"] not in (0xe8edf2,0xf3ead8,0xf7f3e8,0xefe9dd)
          for s in m["styles"]),"atendente nunca off-white/clone")
check(not m["spawnRoad"]["accept"] and m["spawnWalk"]["accept"],
      "spawn meio da via vetado, calçada aceita")
check(m["cockpit"]["pillarWidthM"]<=0.025 and m["cockpit"]["armRadiusM"]<=0.022,
      "pilar/braços finos")
check(m["chips"]["scrollHint"],"chips com indicação de rolagem")
for k,v in m["src"].items(): check(v is True,f"runtime ligado: {k}")
print(f"\n{checks} checagens, {len(fails)} falhas")
sys.exit(1 if fails else 0)
