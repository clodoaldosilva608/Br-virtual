#!/usr/bin/env python3
"""Auditoria do Refino 37: defeitos das provas locais 11..36."""
import json, subprocess, sys, tempfile
from pathlib import Path
from types import SimpleNamespace
ROOT = Path(__file__).resolve().parents[1]
ENTRY = r"""
const r = await import(process.argv[2] + "/src/refino37.ts");
// Noite 23,9 -> manhã 10:00 pelo relógio real.
const tr = r.startTransition37(23.9, 10, 1000);
const mid = r.transitionHour37(tr, 2250);
const end = r.transitionHour37(tr, 3500);
const late = r.transitionHour37(tr, 999999);
const none = r.startTransition37(10, 10.01, 0);
const tele = r.streamBoost37("teleporte");
const aerea = r.streamBoost37("aerea");
const nenhum = r.streamBoost37("nenhum");
const strict = r.acceptCarPose37({safe:true,footprintClearance:0.4,
  driveClearance:0.3,forwardClearance:0.3,exitSafe:true,distM:20});
const fallback = r.acceptCarPose37({safe:false,footprintClearance:0.25,
  driveClearance:0.15,forwardClearance:0.2,exitSafe:true,distM:35});
const wall = r.acceptCarPose37({safe:false,footprintClearance:0.05,
  driveClearance:0.15,forwardClearance:0.2,exitSafe:true,distM:20});
const far = r.acceptCarPose37({safe:true,footprintClearance:0.4,
  driveClearance:0.3,forwardClearance:0.3,exitSafe:true,distM:4882});
const noExit = r.acceptCarPose37({safe:false,footprintClearance:0.3,
  driveClearance:0.2,forwardClearance:0.2,exitSafe:false,distM:20});
const lift = r.aerialNightLift37(1);
const liftDay = r.aerialNightLift37(0);
console.log(JSON.stringify({tr,mid,end,late,none,tele,aerea,nenhum,
  strict,fallback,wall,far,noExit,lift,liftDay}));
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

check(m.tr is not None and abs(m.tr.delta - 10.1) < 0.01,
  "transição noite->10h pelo caminho curto do relógio")
check(0 < m.mid.k < 1 and not m.mid.done,
  "meio da transição ainda animando")
check(m.end.done and abs(m.end.hour - 10) < 1e-9,
  "aos 2,5 s de relógio a hora manual vale (10:00 exato)")
check(m.late.done and abs(m.late.hour - 10) < 1e-9,
  "quadro tardio não passa da hora escolhida")
check(m.none is None, "diferença mínima não anima à toa")
check(m.tele.burstBackgroundMs > 0 and m.tele.burstStreamMs > 0
  and m.tele.windowMs >= 4000,
  "teleporte tem rajada + janela de streaming")
check(m.aerea.burstStreamMs >= m.tele.burstStreamMs
  and m.aerea.windowMs >= 6000,
  "aérea tem rajada de impostores maior")
check(m.nenhum.burstStreamMs == 0 and m.nenhum.windowMs == 0,
  "sem rajada fora de teleporte/aérea")
check(m.strict.accept and m.strict.via == "estrita",
  "pose estrita aceita")
check(m.fallback.accept and m.fallback.via == "fallback",
  "fallback provado traz o carro perto")
check(not m.wall.accept, "pose encostada na parede recusada")
check(not m.far.accept, "pose a km recusada (chip 4882 m não repete)")
check(not m.noExit.accept, "sem saída segura recusada")
check(m.lift.hemiScale > 1 and m.lift.exposureAdd > 0
  and "sem inventar" in m.lift.note or "nenhum" in m.lift.note,
  "piso noturno da aérea sobe contido e declarado")
check(m.liftDay.hemiScale == 1 and m.liftDay.exposureAdd == 0,
  "de dia o piso noturno não altera nada")
main = (ROOT / "src/main.ts").read_text()
check("transitionHour37" in main and "burstStreaming37" in main
  and "acceptCarPose37" in main and "refino37" in main,
  "runtime liga transição/rajada/carro/stats do Refino 37")
gameplay = (ROOT / "src/gameplay.ts").read_text()
check(">= 5)" in gameplay and ">= 14)" not in gameplay,
  "segmento de via subdividido (≤6 m) não zera pose do carro")
check("daylightTransition.t += dt" not in main,
  "transição não depende mais de dt de quadro")

print(f"\n{checks} checagens, {len(fails)} falhas")
sys.exit(1 if fails else 0)
