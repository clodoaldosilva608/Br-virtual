#!/usr/bin/env python3
"""Refino 48: porta/FPS/busca/ETA/carro/perf + runtime ligado."""
import json, subprocess, sys, tempfile
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
ENTRY = '''
import fs from "node:fs";
const r = await import(process.argv[2] + "/src/refino48.ts");
const perf = await import(process.argv[2] + "/src/perf-meter.ts");
const main = fs.readFileSync(process.argv[2] + "/src/main.ts", "utf8");
const css = fs.readFileSync(process.argv[2] + "/src/style.css", "utf8");
const meter = new perf.PerfMeter();
let t = 0; meter.sample(t);
for (let i = 0; i < 8; i++) { t += 400; meter.sample(t); }
const snap = meter.snapshot("a pé", t, null);
const norm = (s) => s.normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").toLowerCase();
console.log(JSON.stringify({
  door: r.doorLanding48({doorDistM:3.8,inBuilding:false,
    inLotOrGreen:false,inWater:false,clearanceM:2,
    cameraInBuilding:false,cameraClearM:8,paved:true}),
  doorFar: r.doorLanding48({doorDistM:78,inBuilding:false,
    inLotOrGreen:false,inWater:false,clearanceM:2,
    cameraInBuilding:false,cameraClearM:8,paved:true}),
  fpsSlow: r.fpsFromSamples48([400,420,380,410]),
  fpsNone: r.fpsFromSamples48([16,16]),
  meterFps: snap.fpsAvg,
  dedupe: r.dedupeSearch48([
    {name:"Prefeitura de Olinda",x:0,z:0},
    {name:"Marco Prefeitura",x:8,z:5},
    {name:"São Bento",x:100,z:100},
    {name:"Igreja São Bento",x:104,z:102},
    {name:"Arruda",x:900,z:900}], norm).map(e=>e.name),
  etaCar: r.routeEtaMin48(212,"carro"),
  etaFoot: r.routeEtaMin48(460,"pe"),
  carSlope: r.carPose48({safe:true,distM:20,slopeM:1.2,
    nearCrossing:false,onSidewalk:false}),
  carOk: r.carPose48({safe:true,distM:20,slopeM:0.1,
    nearCrossing:false,onSidewalk:false}),
  perf: r.perfBudget48(true,true,1),
  src: {
    door: main.includes("doorLanding48({"),
    doorMode: main.includes("porta-entrar-acionavel48"),
    fpsVisible: main.includes("quadro lento conta"),
    dedupe: main.includes("dedupeSearch48("),
    eta: main.includes("mesma velocidade declarada"),
    interiorCam: main.includes("câmera interior PROVADA"),
    carChip: main.includes("clique morto era pointer-events:none"),
    perf48: main.includes("perfBudget51(coarsePointer"),
    pill: css.includes("Refino 48: pill FPS"),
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
check(m["door"]["accept"] and m["door"]["actionable"],"pouso na porta acionável")
check(not m["doorFar"]["accept"],"porta a 78 m vetada")
check(m["fpsSlow"] and 2 < m["fpsSlow"] < 3,"FPS lento numérico")
check(m["fpsNone"] is None,"sem amostras sem número inventado")
check(m["meterFps"] and 2 < m["meterFps"] < 3,"medidor entrega FPS em cena lenta")
check(m["dedupe"]==["Prefeitura de Olinda","São Bento","Arruda"],
      "busca sem duplicar mesmo lugar")
check(m["etaCar"]==1 and m["etaFoot"]==6,"ETA declarado único")
check(not m["carSlope"]["accept"] and m["carOk"]["accept"],
      "carro inclinado vetado, plano aceito")
check(m["perf"]["pixelRatioMax"]<=0.62 and not m["perf"]["shadow"],
      "aérea toque contida")
for k,v in m["src"].items(): check(v is True,f"runtime ligado: {k}")
print(f"\n{checks} checagens, {len(fails)} falhas")
sys.exit(1 if fails else 0)
