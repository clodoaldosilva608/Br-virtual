#!/usr/bin/env python3
"""Refino 49: interior/carro/orla/perf/HUD + runtime ligado."""
import json, subprocess, sys, tempfile
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
ENTRY = '''
import fs from "node:fs";
const r = await import(process.argv[2] + "/src/refino49.ts");
const main = fs.readFileSync(process.argv[2] + "/src/main.ts", "utf8");
const game = fs.readFileSync(process.argv[2] + "/src/gameplay.ts", "utf8");
const css = fs.readFileSync(process.argv[2] + "/src/style.css", "utf8");
console.log(JSON.stringify({
  camGood: r.interiorCamScore49({distM:4.4,clearM:2,behind01:0.7,side01:0.7,blocked:false}),
  camWall: r.interiorCamScore49({distM:4.4,clearM:0.2,behind01:1,side01:0,blocked:false}),
  camClose: r.interiorCamScore49({distM:1,clearM:2,behind01:1,side01:0,blocked:false}),
  stepsFast: r.carSubsteps49(12, 0.2), stepsSlow: r.carSubsteps49(2, 0.016),
  impact: r.carImpact49(8, 0, -1, 0, 0.4),
  shoreOk: r.shoreLanding49({distM:30,dry:true,seaVisible:true,clearM:3,cameraClearM:8}),
  shoreBeco: r.shoreLanding49({distM:117,dry:true,seaVisible:false,clearM:0.5,cameraClearM:1}),
  perf: r.perfBudget49(true,true,true,1),
  src: {
    cam49: main.includes("câmera interior PROVADA"),
    snap49: main.includes("salta p/ o ponto provado"),
    sub49: main.includes("carSubsteps49("),
    impact49: main.includes("carImpact49("),
    noGas49: main.includes("sem comando não acelera"),
    shore49: main.includes("shoreLanding50({"),
    perf49: main.includes("perfBudget50(coarsePointer"),
    door49: main.includes("pouso dentro do raio do Entrar"),
    furn49: game.includes("interior nunca vazio"),
    hud49: css.includes("Refino 49: pill FPS"),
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
check(m["camGood"]>0,"câmera interior provada aceita")
check(m["camWall"] is None or m["camWall"]<0,"câmera encostada em parede vetada")
check(m["camClose"] is None or m["camClose"]<0,"avatar gigante (câmera perto) vetado")
check(m["stepsFast"]>=8,"subpassos anti-túnel em FPS baixo")
check(m["stepsSlow"]==1,"passo único em velocidade baixa")
check(abs(m["impact"]["vx"])<0.01 and m["impact"]["accel"]==0 and m["impact"]["hard"],
      "impacto zera normal e aceleração")
check(m["shoreOk"]["accept"],"orla seca com mar visível aceita")
check(not m["shoreBeco"]["accept"],"beco 117 m sem mar vetado")
check(m["perf"]["pixelRatioMax"]<=0.55 and not m["perf"]["shadow"],
      "aérea/chuva contidas")
for k,v in m["src"].items(): check(v is True,f"runtime ligado: {k}")
print(f"\n{checks} checagens, {len(fails)} falhas")
sys.exit(1 if fails else 0)
