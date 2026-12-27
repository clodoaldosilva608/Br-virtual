#!/usr/bin/env python3
"""Auditoria do Refino 32: vida urbana e interiores."""
import json, subprocess, sys, tempfile
from pathlib import Path
from types import SimpleNamespace
ROOT = Path(__file__).resolve().parents[1]
ENTRY = r"""
const r = await import(process.argv[2] + "/src/refino32.ts");
const kinds=["comercio","servico","reparticao","saude","escola","cultura"];
console.log(JSON.stringify({
  night:r.hourDensity32(3), morning:r.hourDensity32(8), noon:r.hourDensity32(12.5),
  evening:r.hourDensity32(18), late:r.hourDensity32(23),
  sunnyNoon:r.urbanLife32({hour:12.5,weather:"sol",budgetCars:34,budgetPeds:52}),
  rainNoon:r.urbanLife32({hour:12.5,weather:"chuva-forte",budgetCars:34,budgetPeds:52}),
  nightLife:r.urbanLife32({hour:3,weather:"sol",budgetCars:34,budgetPeds:52}),
  interior:r.urbanLife32({hour:12.5,weather:"sol",budgetCars:34,budgetPeds:52,interior:true}),
  queueOff:r.queueScene32({kind:"reparticao",hour:10,weather:"sol",demoEnabled:false,waiting:5,serving:1}),
  queueOn:r.queueScene32({kind:"reparticao",hour:10,weather:"chuva-forte",demoEnabled:true,waiting:5,serving:2}),
  details:kinds.map(k=>r.interiorDetail32(k)),
}));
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

check(m.morning.traffic01 > m.night.traffic01 and m.evening.traffic01 > m.late.traffic01,
  "tráfego simulado tem picos manhã/fim de tarde declarados")
check(m.noon.pedestrian01 > m.night.pedestrian01, "pedestre simulado maior ao meio-dia que de madrugada")
check(m.rainNoon.pedestrianScale < m.sunnyNoon.pedestrianScale
  and m.rainNoon.shelterSeek01 > 0.8, "chuva forte esvazia calçada e busca abrigo (simulação)")
check(m.sunnyNoon.suggestedCaps.maxCars <= 34 and m.sunnyNoon.suggestedCaps.maxPeds <= 52,
  "densidade nunca ultrapassa o teto da cena")
check(m.nightLife.suggestedCaps.maxPeds < m.sunnyNoon.suggestedCaps.maxPeds,
  "madrugada simulada reduz agentes")
check(m.interior.suggestedCaps.maxPeds <= m.sunnyNoon.suggestedCaps.maxPeds,
  "interior reduz agentes externos")
check(m.sunnyNoon.simulated and "não é contagem real" in m.sunnyNoon.note,
  "densidade declarada como simulação, não contagem real")
check(m.queueOff.visiblePeople == 0 and not m.queueOff.presenceEnabled
  and "sem aceite" in m.queueOff.attendantLine, "sem demo/aceite não há fila encenada")
check(m.queueOn.visiblePeople > 0 and not m.queueOn.ticketIssued
  and "Demonstração local" in m.queueOn.attendantLine,
  "fila demo coerente sem emitir senha real")
check(len(m.details) == 6 and all(len(d.zones) >= 4 for d in m.details),
  "seis tipologias com zonas detalhadas")
check(all(all(z.collision and z.furniture for z in d.zones) for d in m.details),
  "toda zona tem mobiliário genérico e colisão declarada")
check(all(not d.presenceEnabled and not d.inventedCatalog for d in m.details),
  "presença desativada e sem catálogo inventado nas seis tipologias")
check(any("guichê" in z.name for d in m.details if d.kind=="reparticao" for z in d.zones),
  "repartição tem guichês genéricos sem vínculo oficial")
check(all(d.accessibility and d.wayfinding and d.attendantPost for d in m.details),
  "acessibilidade, orientação e posto do atendente em todas")
main=(ROOT/"src/main.ts").read_text(); index=(ROOT/"index.html").read_text()
check("urbanLife32" in main and "interiorDetail32" in main and "queueScene32" in main,
  "runtime liga vida urbana e detalhe de interior/fila")
check("interior-detail32" in index, "painel do ponto mostra detalhe/fila simulada")

print(f"\n{checks} checagens, {len(fails)} falhas")
sys.exit(1 if fails else 0)
