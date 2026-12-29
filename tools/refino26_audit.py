#!/usr/bin/env python3
import json,subprocess,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
ENTRY=r"""
const r=await import(process.argv[2]+"/src/refino26.ts");
const kinds=["comercio","servico","reparticao","saude","escola","cultura"];
let q=r.initialQueue26(false); const off=r.takeTicket26(q);
q=r.initialQueue26(true); const t=r.takeTicket26(q); q=r.callNext26(t.queue);
const nodes=[{id:"a",x:0,z:0},{id:"b",x:30,z:40},{id:"c",x:30,z:0}];
const edges=[{a:"a",b:"b",name:"Rua Um",walk:false},{a:"a",b:"c",name:"Rua Dois",car:false},{a:"c",b:"b",name:"Rua Três",car:false}];
console.log(JSON.stringify({plans:kinds.map(r.interiorPlan26),off,t,q,walk:r.findRoute26(nodes,edges,"a","b","pe"),car:r.findRoute26(nodes,edges,"a","b","carro"),none:r.findRoute26(nodes,[],"a","b","pe"),line:r.attendantLine26("reparticao",false)}));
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

check(len(m.plans)==6 and all(not p.presenceEnabled and not p.inventedCatalog for p in m.plans),"6 tipologias, presença desligada")
check(all(p.zones and p.collisionZones and p.accessibility for p in m.plans),"zonas/colisão/acessibilidade")
check(m.off.ticket is None,"fila desligada não emite senha")
check(m.t.ticket=="A001" and m.q.serving==1,"senha genérica e chamada")
check(m.walk.found and m.walk.distanceM==70 and m.walk.streets==["Rua Dois","Rua Três"],"rota a pé Dijkstra 70m")
check(m.car.found and m.car.distanceM==50,"rota carro respeita arestas")
check(not m.none.found,"sem aresta, sem rota inventada")
check("não foi ativado" in m.line,"atendente honesto sem aceite")

print(f"\n{checks} checagens, {len(fails)} falhas")
sys.exit(1 if fails else 0)
