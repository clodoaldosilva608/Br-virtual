#!/usr/bin/env python3
"""Refino 50: interior/chip/orla/câmera/perf + runtime ligado."""
import json, subprocess, sys, tempfile
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
ENTRY = '''
import fs from "node:fs";
const r = await import(process.argv[2] + "/src/refino50.ts");
const main = fs.readFileSync(process.argv[2] + "/src/main.ts", "utf8");
const game = fs.readFileSync(process.argv[2] + "/src/gameplay.ts", "utf8");
const css = fs.readFileSync(process.argv[2] + "/src/style.css", "utf8");
console.log(JSON.stringify({
  frameGood: r.interiorFrameScore50({distM:4.4,clearM:2,focalAlign01:0.95,focalDistM:7,blocked:false}),
  frameWall: r.interiorFrameScore50({distM:4.4,clearM:2,focalAlign01:0.05,focalDistM:7,blocked:false}),
  carOk: r.carTeleport50({distToCarM:2.2,clearM:1,inBuilding:false}),
  carFar: r.carTeleport50({distToCarM:36,clearM:2,inBuilding:false}),
  shoreFar: r.shoreLanding50({distM:150,dry:true,seaVisible:true,clearM:3,cameraClearM:8}),
  shoreBeco: r.shoreLanding50({distM:117,dry:true,seaVisible:false,clearM:0.5,cameraClearM:1}),
  esc: r.cameraEscape50(1.1, 14), noEsc: r.cameraEscape50(10, 14),
  perf: r.perfBudget50(true,true,true,1), hud: r.HUD50,
  src: {
    chipClick: main.includes("goToCar50") && css.includes("#car-chip{pointer-events:auto"),
    chipBand: css.includes("214px") && css.includes("262px"),
    focal: main.includes("interiorFrameScore51(") && game.includes("focalPoint"),
    sign: game.includes("nunca espelhado"),
    shore: main.includes("shoreLanding50({") && main.includes("olhando p/ o mar"),
    escape: main.includes("cameraEscape50(dist"),
    perf: main.includes("perfBudget51(coarsePointer"), // Refino 51 sucedeu
    panels: game.includes("Painéis coloridos genéricos"),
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
check(m["frameGood"]>0,"balcão no quadro aceito")
check(m["frameWall"] is None or m["frameWall"]<0,"parede bege (foco fora) vetada")
check(m["carOk"]["accept"],"pouso junto ao carro aceito")
check(not m["carFar"]["accept"],"pouso a 36 m do carro vetado")
check(m["shoreFar"]["accept"],"areia seca c/ mar a 150 m aceita")
check(not m["shoreBeco"]["accept"],"beco 117 m sem mar vetado")
check(m["esc"]["escape"] and not m["noEsc"]["escape"],"câmera colada gira, livre fica")
check(m["perf"]["pixelRatioMax"]<=0.5 and m["perf"]["labelCap"]<=6,"heap/FPS contidos")
check(m["hud"]["carChipTopPx"]<m["hud"]["guideTopPx"],"chip acima do guia")
for k,v in m["src"].items(): check(v is True,f"runtime ligado: {k}")
print(f"\n{checks} checagens, {len(fails)} falhas")
sys.exit(1 if fails else 0)
