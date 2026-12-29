#!/usr/bin/env python3
"""Auditoria do Refino 38: pouso pavimentado + noite legível."""
import json, subprocess, sys, tempfile
from pathlib import Path
from types import SimpleNamespace
ROOT = Path(__file__).resolve().parents[1]
ENTRY = r"""
const r = await import(process.argv[2] + "/src/refino38.ts");
const base = { halfM: 3.5, walkM: 1.5, pedestrian: false,
  namedRoad: true, clearanceM: 2.2, distToPlaceM: 40, buildingsNear: 4 };
const calcada = r.landingVerdict38({ ...base, lateralM: 4.4 });
const lote = r.landingVerdict38({ ...base, lateralM: 9 });
const pista = r.landingVerdict38({ ...base, lateralM: 1 });
const meioFio = r.landingVerdict38({ ...base, lateralM: 3.6 });
const ped = r.landingVerdict38({ ...base, pedestrian: true,
  halfM: 1.2, walkM: 0, lateralM: 0 });
const pedFora = r.landingVerdict38({ ...base, pedestrian: true,
  halfM: 1.2, walkM: 0, lateralM: 3 });
const loteAberto = r.landingVerdict38({ ...base, lateralM: 4.4,
  clearanceM: 4, buildingsNear: 0, namedRoad: false });
const yaw = r.landingFaceYaw38({ dirX: 1, dirZ: 0, toPlaceX: 10, toPlaceZ: 0 });
const yawInv = r.landingFaceYaw38({ dirX: 1, dirZ: 0, toPlaceX: -10, toPlaceZ: 0 });
const night = r.nightLegibility38(1);
const day = r.nightLegibility38(0);
console.log(JSON.stringify({ calcada, lote, pista, meioFio, ped,
  pedFora, loteAberto, yaw, yawInv, night, day }));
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

check(m.calcada.paved and m.calcada.surface == "calcada",
  "calçada desenhada é pouso pavimentado")
check(not m.lote.paved, "lote/área aberta recusado (defeito 11-37)")
check(not m.pista.paved, "meio da pista de carro recusado")
check(not m.meioFio.paved, "meio-fio/pista não vira calçada")
check(m.ped.paved and m.ped.surface == "via-pedestre",
  "via de pedestre do dado é pouso")
check(not m.pedFora.paved, "fora da via de pedestre recusado")
check(m.calcada.score > m.loteAberto.score,
  "contexto urbano vence folga aberta sem nome/prédio")
check(abs(m.yaw + 1.5708) < 0.001 and abs(m.yawInv - 1.5708) < 0.001,
  "rumo olha ao longo da rua no sentido do lugar")
check(m.night.hemiScale > 1.15 and m.night.exposureCap <= 1.15,
  "noite sobe hemisfério dentro do teto de exposição auditado")
check(m.day.hemiScale == 1, "de dia o piso noturno não altera nada")
main = (ROOT / "src/main.ts").read_text()
check("landingVerdict38" in main and "nightLegibility38" in main
  and "refino38" in main,
  "runtime liga pouso pavimentado/noite/stats do Refino 38")
check("consider(x, z, 26)" not in main,
  "ponto original em lote não ganha mais bônus de pouso")
print(f"\n{checks} checagens, {len(fails)} falhas")
sys.exit(1 if fails else 0)
