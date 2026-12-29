#!/usr/bin/env python3
"""Auditoria do Refino 36: som por proximidade e legendas."""
import json, subprocess, sys, tempfile
from pathlib import Path
from types import SimpleNamespace
ROOT = Path(__file__).resolve().parents[1]
ENTRY = r"""
const r = await import(process.argv[2] + "/src/refino36.ts");
const sources=[
  {id:"carro-perto",kind:"trafego",distanceM:10,pan01:-0.5},
  {id:"carro-longe",kind:"trafego",distanceM:80,pan01:0.5},
  {id:"chuva",kind:"chuva",distanceM:0,baseGain01:0.9},
  {id:"vozes",kind:"murmurio",distanceM:8},
  {id:"sala",kind:"interior",distanceM:3},
  {id:"batida",kind:"impacto",distanceM:15},
];
const street=r.mixSounds36(sources,{inside:false,inCar:false,maxVoices:8});
const inside=r.mixSounds36(sources,{inside:true,inCar:false,maxVoices:8});
const capped=r.mixSounds36(sources,{inside:false,inCar:false,maxVoices:2});
const captions=r.captionQueue36(
  street.voices.map(v=>({kind:v.kind,gain01:v.gain01})),true);
const captionsOff=r.captionQueue36(
  street.voices.map(v=>({kind:v.kind,gain01:v.gain01})),false);
const access=r.soundAccess36({captions:true,mono:true,reducedMotion:true});
console.log(JSON.stringify({street,inside,capped,captions,captionsOff,access}));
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
def gain(mix,vid):
    return next((v.gain01 for v in mix.voices if v.id==vid),0)
def lowpass(mix,vid):
    return next((v.lowpassHz for v in mix.voices if v.id==vid),0)

check(gain(m.street,"carro-perto") > gain(m.street,"carro-longe") > 0,
  "ganho cai com a distância")
check(gain(m.inside,"carro-perto") < gain(m.street,"carro-perto"),
  "interior abafa o tráfego de fora")
check(lowpass(m.inside,"carro-perto") < lowpass(m.street,"carro-perto"),
  "lowpass menor dentro do ambiente")
check(len(m.capped.voices) == 2 and m.capped.dropped >= 1,
  "teto de vozes corta as mais fracas")
check(m.street.voices[0].gain01 >= m.street.voices[-1].gain01,
  "vozes ordenadas da mais forte para a mais fraca")
check(1 <= len(m.captions) <= 3 and m.captions[0].priority == 3,
  "legenda de impacto tem prioridade")
check(len({c.text for c in m.captions}) == len(m.captions),
  "legendas sem duplicar")
check(m.captionsOff == [], "legendas desligadas não geram fila")
check(m.access.panScale01 == 0 and m.access.shakeScale01 == 0.25,
  "mono e movimento reduzido respeitados")
check("sem gravação" in m.street.note and "nada é gravado" in m.access.note,
  "som simulado e privacidade declarados")
main=(ROOT/"src/main.ts").read_text()
check("mixSounds36" in main and "captionQueue36" in main,
  "runtime expõe Refino 36 em stats")

print(f"\n{checks} checagens, {len(fails)} falhas")
sys.exit(1 if fails else 0)
