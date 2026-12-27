#!/usr/bin/env python3
import json,subprocess,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
ENTRY='''
import fs from "node:fs";
const r=await import(process.argv[2]+"/src/refino43.ts");
let places=[];
for(const f of ["olinda-sitio-historico","olinda-orla-salgadinho","recife-eixo-encruzilhada-arruda"]){
 const d=JSON.parse(fs.readFileSync(process.argv[2]+"/public/data/"+f+".json","utf8"));
 places.push(...(d.landmarks??[]));}
console.log(JSON.stringify({cov:r.neighborhoodCoverage43(places),
 empty:r.neighborhoodCoverage43([]),
 fake:r.neighborhoodCoverage43([{name:"Fragoso Lanches",x:0,z:0}])}));
'''
with tempfile.TemporaryDirectory() as td:
 e=Path(td)/"e.ts";b=Path(td)/"b.mjs";e.write_text(ENTRY)
 subprocess.run([str(ROOT/"node_modules/.bin/esbuild"),str(e),"--bundle","--platform=node","--format=esm",f"--outfile={b}"],check=True,capture_output=True,text=True)
 m=json.loads(subprocess.run(["node",str(b),str(ROOT)],check=True,capture_output=True,text=True).stdout)
print("presentes:",m["cov"]["present"],"ausentes:",m["cov"]["missing"])
fails=[];checks=0
def check(c,msg):
 global checks;checks+=1;print(("OK  " if c else "FAIL"),msg)
 if not c:fails.append(msg)
names=[p["name"] for p in m["cov"]["present"]]
check("Varadouro" in names and "Peixinhos" in names,"Varadouro/Peixinhos comprovados no dado")
check(len(names)+len(m["cov"]["missing"])==7,"7 bairros: presente ou lacuna declarada")
check(m["empty"]["present"]==[] and len(m["empty"]["missing"])==7,"sem dado: nenhum spawn inventado")
check(m["fake"]["present"]==[],"nome de comércio não vira bairro")
check("refino43" in (ROOT/"src/main.ts").read_text(),"runtime liga stats 43")
print(f"\n{checks} checagens, {len(fails)} falhas");sys.exit(1 if fails else 0)
