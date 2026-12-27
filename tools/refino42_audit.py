#!/usr/bin/env python3
import json,subprocess,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
ENTRY='''
const r=await import(process.argv[2]+"/src/refino42.ts");
console.log(JSON.stringify({idle:r.gait42(0),run:r.gait42(5),
 stop:r.npcYield42({distM:1,closingMps:2}),yield:r.npcYield42({distM:4,closingMps:1.4}),
 go:r.npcYield42({distM:20,closingMps:1}),cam:r.camera42({desiredDistM:6,freeDistM:2.5,speedMps:10}),
 snd:r.soundCaption42({captions:true,interior:false,impact:true})}));
'''
with tempfile.TemporaryDirectory() as td:
 e=Path(td)/"e.ts";b=Path(td)/"b.mjs";e.write_text(ENTRY)
 subprocess.run([str(ROOT/"node_modules/.bin/esbuild"),str(e),"--bundle","--platform=node","--format=esm",f"--outfile={b}"],check=True,capture_output=True,text=True)
 m=json.loads(subprocess.run(["node",str(b),str(ROOT)],check=True,capture_output=True,text=True).stdout)
fails=[];checks=0
def check(c,msg):
 global checks;checks+=1;print(("OK  " if c else "FAIL"),msg)
 if not c:fails.append(msg)
check(m["run"]["armSwingRad"]>m["idle"]["armSwingRad"],"marcha cresce com velocidade")
check(m["idle"]["armOutRad"]<=0.10,"braço junto ao corpo")
check(m["stop"]["action"]=="parar" and m["yield"]["action"]=="desviar" and m["go"]["action"]=="seguir","NPC para/desvia/segue por TTC")
check(m["cam"]["distM"]==2.5 and m["cam"]["fovBoostDeg"]<=7,"câmera nunca além da folga livre")
check(m["snd"]["caption"] and m["snd"]["duck01"]<1,"legenda impacto + ducking")
check("refino42" in (ROOT/"src/main.ts").read_text(),"runtime liga stats 42")
print(f"\n{checks} checagens, {len(fails)} falhas");sys.exit(1 if fails else 0)
