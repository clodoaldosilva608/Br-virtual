#!/usr/bin/env python3
"""Auditoria do Refino 33: memória/streaming."""
import json, subprocess, sys, tempfile
from pathlib import Path
from types import SimpleNamespace
ROOT = Path(__file__).resolve().parents[1]
ENTRY = r"""
const r = await import(process.argv[2] + "/src/refino33.ts");
const MB=1048576;
const plan=r.planCache33([
  {id:"spawn",bytes:8*MB,lastUsedMs:100000,distanceM:0,pinned:true,kind:"tile"},
  {id:"rota",bytes:4*MB,lastUsedMs:100000,distanceM:0,pinned:true,kind:"route"},
  {id:"perto",bytes:10*MB,lastUsedMs:99000,distanceM:200,kind:"tile"},
  {id:"longe",bytes:40*MB,lastUsedMs:0,distanceM:6000,kind:"derived"},
  {id:"velho",bytes:20*MB,lastUsedMs:0,distanceM:800,kind:"texture"},
], 32*MB, 100000);
const pinnedOver=r.planCache33([
  {id:"a",bytes:50*MB,lastUsedMs:0,distanceM:0,pinned:true,kind:"tile"},
], 32*MB, 0);
const order=r.orderStreamTasks33([
  {id:"longe",kind:"far",distanceM:3000,bytes:6*MB},
  {id:"derivado",kind:"derived",distanceM:500,bytes:2*MB},
  {id:"rota",kind:"route",distanceM:900,bytes:2*MB},
  {id:"spawn",kind:"spawn",distanceM:0,bytes:2*MB},
  {id:"perto-frente",kind:"near",distanceM:400,bytes:2*MB,headingDot:1},
  {id:"perto-atras",kind:"near",distanceM:400,bytes:2*MB,headingDot:-1},
], 2);
const scenes=r.evaluateCriticalScenes33();
const broken=r.evaluateCriticalScenes33([{id:"x",title:"estourada",scene:"pe",draws:999,triangles:9999999,agents:999,labels:99,cacheBytes:999*MB,streamSliceMs:6}]);
console.log(JSON.stringify({plan,pinnedOver,
  ordered:order.ordered.map(t=>t.id),slice:order.thisSlice.map(t=>t.id),
  deferred:order.deferred.map(t=>t.id),scenes,broken,
  budgets:{peTouch:r.cacheBudget33("pe",1,true),peDesktop:r.cacheBudget33("pe",0,false),
    interiorMin:r.cacheBudget33("interior",3,true)}}));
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

check("spawn" in m.plan.keep and "rota" in m.plan.keep, "cache fixado (spawn/rota) nunca sai")
check("longe" in m.plan.evict and m.plan.keptBytes <= 32*1048576 and not m.plan.overBudget,
  "evicção do distante cabe no teto declarado")
check(m.pinnedOver.overBudget and "a" in m.pinnedOver.keep,
  "fixado acima do teto é declarado, não fingido")
check(m.ordered[:2] == ["spawn","rota"], "streaming prioriza spawn e rota")
check(m.ordered.index("perto-frente") < m.ordered.index("perto-atras"),
  "perto à frente entra antes de perto atrás")
check(m.slice and m.deferred and m.slice[0] == "spawn",
  "fatia de streaming respeita orçamento e adia o resto")
check(len(m.scenes) == 5 and all(s.status=="pass" for s in m.scenes),
  "cinco cenas críticas passam no orçamento sintético")
check(all(0 < s.pressure < 1 for s in m.scenes), "pressão sintética abaixo do teto")
check(m.broken[0].status=="fail" and len(m.broken[0].violations)>=4,
  "cena estourada reprova com violações nomeadas")
check(m.budgets.peDesktop > m.budgets.peTouch > m.budgets.interiorMin,
  "teto de cache por cena/degrau/toque coerente")
check(all("FPS/heap reais" in s.note for s in m.scenes),
  "prova sintética não afirma FPS/heap de aparelho")
main=(ROOT/"src/main.ts").read_text()
check("evaluateCriticalScenes33" in main and "cacheBudget33" in main
  and "planCache33" in main, "runtime expõe memória/streaming em stats")

print(f"\n{checks} checagens, {len(fails)} falhas")
sys.exit(1 if fails else 0)
