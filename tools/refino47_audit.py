#!/usr/bin/env python3
"""Refino 47: veredito pouso/câmera/água/contexto/Entrar/perf
+ runtime ligado. Prova visual é screenshot separado."""
import json, subprocess, sys, tempfile
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
ENTRY = '''
import fs from "node:fs";
const r = await import(process.argv[2] + "/src/refino47.ts");
const main = fs.readFileSync(process.argv[2] + "/src/main.ts", "utf8");
const css = fs.readFileSync(process.argv[2] + "/src/style.css", "utf8");
const base = {paved:true,inBuilding:false,inLotOrGreen:false,
  inWater:false,terrainY:4,roadCenterDistM:5,roadHalfM:3,
  clearanceM:2.6,cameraInBuilding:false,cameraClearM:16,
  viewBlocked:false,distToPlaceM:30,namedRoad:true,walkM:2};
console.log(JSON.stringify({
  ok: r.landingVerdict47(base),
  wall: r.landingVerdict47({...base,inBuilding:true}),
  camWall: r.landingVerdict47({...base,cameraInBuilding:true}),
  encostado: r.landingVerdict47({...base,clearanceM:0.8}),
  sea: r.landingVerdict47({...base,paved:false,beachProved:true,
    terrainY:-0.5,inWater:true}),
  dryBeach: r.landingVerdict47({...base,paved:false,
    beachProved:true,terrainY:1.8}),
  close: r.landingVerdict47({...base,distToPlaceM:4}).score,
  framed: r.landingVerdict47(base).score,
  ctx: r.contextLabel47({shortcutName:"Aflitos",
    shortcutDistM:40,roadName:"Rua Carneiro Vilela"}),
  ctx2: r.contextLabel47({shortcutName:"Encruzilhada",
    shortcutDistM:40,roadName:null}),
  door: r.interactLabel47({doorName:"Mercado da Ribeira",
    doorDistM:3,carDistM:9,nearCar:true}),
  car: r.interactLabel47({doorName:null,doorDistM:99,
    carDistM:2,nearCar:true}),
  perf: r.perfBudget47(true,true,1),
  north: r.NORTH_GAP47,
  src: {
    verdict: main.includes("landingVerdict47({"),
    camera: main.includes("cameraCheck47"),
    water: main.includes("inWater47"),
    face: main.includes("nasce olhando p/ o marco"),
    ctx: main.includes("contextLabel47({"),
    label: main.includes("interactLabel47({"),
    perf: main.includes("perfBudget47(coarsePointer"),
    carRings: main.includes("104, 138, 180"),
    pill: css.includes("#btn-interact") &&
      css.includes("white-space: nowrap"),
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
check(m["ok"]["accept"],"calçada enquadrada aceita")
check(not m["wall"]["accept"],"dentro de planta vetado")
check(not m["camWall"]["accept"],"câmera em parede vetada")
check(not m["encostado"]["accept"],"encostado em parede vetado")
check(not m["sea"]["accept"],"praia no mar vetada")
check(m["dryBeach"]["accept"],"areia seca aceita")
check(m["close"] is None or m["framed"]>m["close"],"enquadrar marco vence colado")
check(m["ctx"].startswith("Aflitos"),"contexto Aflitos não troca")
check(m["ctx2"]=="Encruzilhada","contexto Encruzilhada")
check(m["door"]["target"]=="porta" and len(m["door"]["button"])<=16,
      "Entrar porta curto/legível")
check(m["car"]["target"]=="carro","Entrar carro nomeado")
check(m["perf"]["pixelRatioMax"]<=0.72 and not m["perf"]["shadow"],
      "aérea toque contida")
check(len(m["north"])==5,"norte lacuna declarada")
for k,v in m["src"].items(): check(v is True,f"runtime ligado: {k}")
print(f"\n{checks} checagens, {len(fails)} falhas")
sys.exit(1 if fails else 0)
