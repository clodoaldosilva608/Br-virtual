#!/usr/bin/env python3
import json,subprocess,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
ENTRY=r"""
const r=await import(process.argv[2]+"/src/refino25.ts");
let s=r.initialWeather25("chuva-forte"); for(let i=0;i<200;i++) s=r.advanceWeather25(s,1);
let dry=r.setWeather25("sol",s); for(let i=0;i<200;i++) dry=r.advanceWeather25(dry,1);
console.log(JSON.stringify({s,dry,fx:r.weatherEffects25(s),sol:r.weatherEffects25(r.initialWeather25("sol")),tide:r.weatherEffects25(s,{tideBaseAvailable:true,hour:6}),muWet:r.wetFriction25(.75,s,"asfalto"),muIn:r.wetFriction25(.72,s,"interior")}));
"""
with tempfile.TemporaryDirectory() as td:
 e=Path(td)/"e.ts"; b=Path(td)/"b.mjs"; e.write_text(ENTRY)
 subprocess.run([str(ROOT/"node_modules/.bin/esbuild"),str(e),"--bundle","--platform=node","--format=esm",f"--outfile={b}"],check=True,capture_output=True,text=True)
 out=subprocess.run(["node",str(b),str(ROOT)],check=True,capture_output=True,text=True).stdout
from types import SimpleNamespace
def ns(x):
 return SimpleNamespace(**{k:ns(v) for k,v in x.items()}) if isinstance(x,dict) else [ns(v) for v in x] if isinstance(x,list) else x
m=ns(json.loads(out)); fails=[]; checks=0
def check(c,msg):
 global checks; checks+=1; print(("OK  " if c else "FAIL"),msg)
 if not c: fails.append(msg)

check(m.s.simulated and "simulação" in m.s.label,"clima rotulado simulação")
check(m.s.wetness>.95,"chuva forte molha até ~1")
check(m.dry.wetness<m.s.wetness,"sol seca gradualmente")
check(m.fx.frictionScale<m.sol.frictionScale and m.fx.brakingDistanceScale>1,"chuva reduz atrito/aumenta frenagem")
check(m.fx.trafficSpeedScale<1 and m.fx.trafficHeadwayScale>1,"tráfego mais lento/distante")
check(m.fx.rainAudio01==1 and m.fx.puddle01>.9,"som de chuva e poças")
check(m.fx.tideVisualM is None and m.tide.tideVisualM is not None,"maré só com base provada")
check(m.muWet<.75 and m.muIn==.72,"atrito molhado fora, interior preservado")

print(f"\n{checks} checagens, {len(fails)} falhas")
sys.exit(1 if fails else 0)
