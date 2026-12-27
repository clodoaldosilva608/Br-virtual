#!/usr/bin/env python3
"""Auditoria do Refino 35: procedural com menos repetição."""
import json, subprocess, sys, tempfile
from pathlib import Path
from types import SimpleNamespace
ROOT = Path(__file__).resolve().parents[1]
ENTRY = r"""
const r = await import(process.argv[2] + "/src/refino35.ts");
const a=r.facadeVariant35({seed:42,use:"residencial",floors:2,distanceM:60});
const a2=r.facadeVariant35({seed:42,use:"residencial",floors:2,distanceM:60});
const far=r.facadeVariant35({seed:42,use:"residencial",floors:2,distanceM:3000});
const shop=r.facadeVariant35({seed:7,use:"comercio",floors:1,distanceM:60});
const sigs=Array.from({length:500},(_,i)=>
  r.facadeVariant35({seed:i+1,use:"residencial",floors:2,distanceM:60}).signature);
const rep=r.repetition35(sigs);
const street=r.streetVariant35(9,"paralelepipedo");
const vegDry=r.vegetationVariant35(3,false);
const vegWet=r.vegetationVariant35(3,true);
const seaCalm=r.seaLight35({wind01:0.1,sunElevationDeg:50,wet01:0});
const seaWind=r.seaLight35({wind01:0.9,sunElevationDeg:8,wet01:0.9});
console.log(JSON.stringify({a,a2,far,shop,rep,street,vegDry,vegWet,
  seaCalm,seaWind,details:[r.detailFor35(50,1),r.detailFor35(400,1),r.detailFor35(2000,1)]}));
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

check(m.a.signature == m.a2.signature and m.a.hueDeg == m.a2.hueDeg,
  "fachada procedural determinística por semente")
check(m.details == ["completo","medio","impostor"], "detalhe cai com a distância")
check(m.a.extraTrianglesCap == 384 and m.far.extraTrianglesCap == 0,
  "teto de triângulos por detalhe respeitado")
check(m.rep.total == 500 and m.rep.distinctRatio01 > 0.55,
  f"repetição baixa na amostra (distintas {m.rep.distinct}/500)")
check(0 <= m.a.hueDeg < 360 and 2 <= m.a.windowCols <= 6,
  "paleta/vãos dentro do declarado")
check(m.street.wear01 >= 0 and m.street.roughness01 <= 1,
  "rua com desgaste procedural contido")
check(m.vegDry.trianglesCap <= 648 and m.vegWet.heightM > 0,
  "vegetação genérica com teto de triângulos")
check(m.seaWind.waveHeightM > m.seaCalm.waveHeightM
  and m.seaWind.foam01 > m.seaCalm.foam01, "mar responde ao vento simulado")
check(m.seaCalm.colorTempK > m.seaWind.colorTempK,
  "luz esfria/esquenta com a elevação do sol")
check(m.seaWind.materialRoughness01 < m.seaCalm.materialRoughness01,
  "material molhado fica menos áspero")
check("não a" in m.a.note and "sem sensor" in m.seaCalm.note,
  "procedural declarado, sem cor/mar reais inventados")
main=(ROOT/"src/main.ts").read_text()
check("facadeVariant35" in main and "repetition35" in main and "seaLight35" in main,
  "runtime expõe Refino 35 em stats")

print(f"\n{checks} checagens, {len(fails)} falhas")
sys.exit(1 if fails else 0)
