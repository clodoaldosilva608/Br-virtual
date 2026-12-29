#!/usr/bin/env python3
"""Auditoria do Refino 39: interiores/fila/física declarados."""
import json, subprocess, sys, tempfile
from pathlib import Path
from types import SimpleNamespace
ROOT = Path(__file__).resolve().parents[1]
ENTRY = r"""
const r = await import(process.argv[2] + "/src/refino39.ts");
const kinds = ["comercio","servico","reparticao","saude","escola","cultura"];
const journeys = kinds.map((k) => r.interiorJourney39(k));
const queueOff = r.queuePositions39({ demoEnabled: false, waiting: 5 });
const queueOn = r.queuePositions39({ demoEnabled: true, waiting: 20 });
const sweptFast = r.sweptSteps39({ speedMps: 50/3.6, dtS: 0.05, radiusM: 0.45 });
const sweptSlow = r.sweptSteps39({ speedMps: 1.4, dtS: 0.016, radiusM: 0.45 });
const stopDry = r.stoppingDistance39({ speedKmh: 50, friction01: 0.8 });
const stopWet = r.stoppingDistance39({ speedKmh: 50, friction01: 0.4 });
const doorOk = r.doorClearance39({ doorWidthM: 0.9, agentRadiusM: 0.32 });
const doorNarrow = r.doorClearance39({ doorWidthM: 0.6, agentRadiusM: 0.32 });
console.log(JSON.stringify({ journeys, queueOff, queueOn, sweptFast,
  sweptSlow, stopDry, stopWet, doorOk, doorNarrow }));
"""
def ns(v):
    if isinstance(v, dict): return SimpleNamespace(**{k: ns(x) for k, x in v.items()})
    if isinstance(v, list): return [ns(x) for x in v]
    return v
with tempfile.TemporaryDirectory() as td:
    entry = Path(td) / "entry.ts"; bundle = Path(td) / "bundle.mjs"
    entry.write_text(ENTRY)
    subprocess.run([str(ROOT / "node_modules/.bin/esbuild"), str(entry),
                    "--bundle", "--platform=node", "--format=esm",
                    f"--outfile={bundle}"],
                   check=True, capture_output=True, text=True)
    output = subprocess.run(["node", str(bundle), str(ROOT)],
                            check=True, capture_output=True, text=True).stdout
m = ns(json.loads(output)); fails = []; checks = 0
def check(c, msg):
    global checks; checks += 1
    print(("OK  " if c else "FAIL"), msg)
    if not c: fails.append(msg)

check(len(m.journeys) == 6 and all(len(j.steps) >= 4 for j in m.journeys),
  "seis tipologias com jornada detalhada por zonas")
check(all(j.presenceEnabled is False and j.inventedCatalog is False
  for j in m.journeys),
  "presença desativada e sem catálogo inventado em todas")
check(all(all(s.clearanceM >= 1.0 and s.collision for s in j.steps)
  for j in m.journeys),
  "folga/colisão declaradas em cada zona")
rep = [j for j in m.journeys if j.kind == "reparticao"][0]
check("autorização" in rep.note and len(rep.steps) == 5,
  "repartição exige autorização oficial, sem vínculo fingido")
check(m.queueOff.positionsM == [], "demo desligada: fila vazia, sem senha")
check(len(m.queueOn.positionsM) == 8
  and abs(m.queueOn.positionsM[1] - m.queueOn.positionsM[0] - 0.85) < 1e-9,
  "fila demo com teto e espaçamento físico de 0,85 m")
check(m.sweptFast.steps > 1 and m.sweptFast.stepM <= 0.225 + 1e-9,
  "anti-túnel a 50 km/h: subpasso ≤ raio/2")
check(m.sweptSlow.steps == 1, "andar devagar não paga subpasso à toa")
check(m.stopWet.distanceM > m.stopDry.distanceM > 0,
  "molhado para mais longe que seco (atrito declarado)")
check(m.doorOk.clear and not m.doorNarrow.clear,
  "porta com margem passa; estreita não é forçada")
main = (ROOT / "src/main.ts").read_text()
check("interiorJourney39" in main and "queuePositions39" in main
  and "refino39" in main,
  "runtime liga jornada/fila/física/stats do Refino 39")
print(f"\n{checks} checagens, {len(fails)} falhas")
sys.exit(1 if fails else 0)
