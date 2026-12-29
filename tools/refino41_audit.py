#!/usr/bin/env python3
import json,subprocess,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
ENTRY='''
const r=await import(process.argv[2]+"/src/refino41.ts");
console.log(JSON.stringify({hem:r.SLEEVE_HEM41,pal:r.GROUND_PALETTE41,
 near:r.openGroundDetail41(60),far:r.openGroundDetail41(3000),
 ok:r.sleeveHemVerdict41(0.002),bad:r.sleeveHemVerdict41(0.02)}));
'''
with tempfile.TemporaryDirectory() as td:
 e=Path(td)/"e.ts";b=Path(td)/"b.mjs";e.write_text(ENTRY)
 subprocess.run([str(ROOT/"node_modules/.bin/esbuild"),str(e),"--bundle","--platform=node","--format=esm",f"--outfile={b}"],check=True,capture_output=True,text=True)
 m=json.loads(subprocess.run(["node",str(b),str(ROOT)],check=True,capture_output=True,text=True).stdout)
fails=[];checks=0
def check(c,msg):
 global checks;checks+=1;print(("OK  " if c else "FAIL"),msg)
 if not c:fails.append(msg)
models=(ROOT/"src/models.ts").read_text();game=(ROOT/"src/gameplay.ts").read_text();main=(ROOT/"src/main.ts").read_text()
check(m["hem"]["torusRemoved"] and m["ok"] and not m["bad"],"barra rente sem anel saliente")
check("TorusGeometry(0.061, 0.011" not in models and "CylinderGeometry(0.058, 0.056" in models,"avatar GLB sem torus da manga")
check("TorusGeometry(0.0625" not in game,"NPC/procedural sem anel da manga")
check(m["pal"]["urban"]<0x96917f,"paleta urbana mais escura que bege anterior")
check(m["near"]["lotContrast"]>m["far"]["lotContrast"],"detalhe de lote desbota longe")
check("GROUND_PALETTE41" in main and "refino41" in main,"runtime liga paleta/stats 41")
print(f"\n{checks} checagens, {len(fails)} falhas");sys.exit(1 if fails else 0)
