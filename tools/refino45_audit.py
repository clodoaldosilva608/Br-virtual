#!/usr/bin/env python3
"""Refino 45: defeitos A56 do preview 44. Sintética, sem FPS novo."""
import json,subprocess,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
ENTRY='''
import fs from "node:fs";
const r=await import(process.argv[2]+"/src/refino45.ts");
const main=fs.readFileSync(process.argv[2]+"/src/main.ts","utf8");
const css=fs.readFileSync(process.argv[2]+"/src/style.css","utf8");
const gp=fs.readFileSync(process.argv[2]+"/src/gameplay.ts","utf8");
console.log(JSON.stringify({pill:r.PERF_PILL45,interior:r.INTERIOR45,
 sign:r.CAR_SIGN45,aerial:[0,1,2,3].map(s=>r.aerialBudget45(true,s)),
 desk:r.aerialBudget45(false,1),src:{
 cssFixed:css.includes("height:28px!important")&&css.includes("bottom:auto!important"),
 cssCar:css.includes("body.car-mode #perf-meter"),
 chips:css.includes("mask-image:none!important"),
 actions:css.includes("right:calc(52px"),
 aerialWired:main.includes("aerialBudget45(coarsePointer"),
 shadowOff:main.includes('mode !== "voar"'),
 exitSidewalk:main.includes("useSidewalk45"),
 signWired:main.includes("CAR_SIGN45.minDistM"),
 eyeWired:main.includes("INTERIOR45.eye"),
 armsThin:gp.includes("COCKPIT51.armRadiusM")&&!gp.includes("0.048, 12"),
}}));
'''
with tempfile.TemporaryDirectory() as td:
 e=Path(td)/"e.ts";b=Path(td)/"b.mjs";e.write_text(ENTRY)
 subprocess.run([str(ROOT/"node_modules/.bin/esbuild"),str(e),"--bundle","--platform=node","--format=esm",f"--outfile={b}"],check=True,capture_output=True,text=True)
 m=json.loads(subprocess.run(["node",str(b),str(ROOT)],check=True,capture_output=True,text=True).stdout)
fails=[];checks=0
def check(c,msg):
 global checks;checks+=1;print(("OK  " if c else "FAIL"),msg)
 if not c:fails.append(msg)
check(m["pill"]["heightPx"]==28 and m["pill"]["bottomAuto"],"pill altura fixa/bottom auto")
check(all(a["shadow"] is False and a["pixelRatioMax"]<=0.85 and a["fullRadiusM"]<=220 for a in m["aerial"]),"aérea toque sem sombra/resolução/full contidos")
check(m["aerial"][3]["pixelRatioMax"]<m["aerial"][0]["pixelRatioMax"],"aérea monotônica por degrau")
check(m["interior"]["eye"]["z"]<=-0.34 and m["interior"]["forearmRadiusM"]<=0.027,"interior olho recuado/braço fino")
check(m["sign"]["baseScale"]<=0.45 and m["sign"]["minDistM"]>=10,"placa menor e some perto")
for k,v in m["src"].items():check(v is True,f"runtime ligado: {k}")
print(f"\n{checks} checagens, {len(fails)} falhas");sys.exit(1 if fails else 0)
