#!/usr/bin/env python3
"""Auditoria do Refino 34: avatar/carro/NPC/câmera/impacto."""
import json, subprocess, sys, tempfile
from pathlib import Path
from types import SimpleNamespace
ROOT = Path(__file__).resolve().parents[1]
ENTRY = r"""
const r = await import(process.argv[2] + "/src/refino34.ts");
const slow=r.impact34({massKg:1080,speedKmh:10,targetMassKg:75,friction01:0.7});
const fast=r.impact34({massKg:1080,speedKmh:50,targetMassKg:75,friction01:0.7});
const wet=r.impact34({massKg:1080,speedKmh:50,targetMassKg:75,friction01:0.25});
const glance=r.impact34({massKg:1080,speedKmh:50,targetMassKg:75,friction01:0.7,angleDeg:80});
const carCar=r.impact34({massKg:1080,speedKmh:50,targetMassKg:1080,friction01:0.7});
const npcNear=r.npcPush34({approachSpeedKmh:40,distanceM:5,side:-1});
const npcFar=r.npcPush34({approachSpeedKmh:40,distanceM:40,side:1});
const poseWalk=r.avatarPose34({speedMps:1.4,turnRateRadS:0.5,grounded:true,lookYawDeg:90});
const poseRun=r.avatarPose34({speedMps:5,turnRateRadS:-1,grounded:false});
const interior=r.carInterior34({speedKmh:80,steer01:0.5,accelMps2:2,lateralMps2:3,surfaceRough01:0.8});
const interiorStop=r.carInterior34({speedKmh:0,steer01:0,accelMps2:0,lateralMps2:0});
const cam=r.camera34({speedMps:10,shakeM:0.08,dtS:0.05,clearanceM:2,desiredDistanceM:6});
console.log(JSON.stringify({slow,fast,wet,glance,carCar,npcNear,npcFar,
  poseWalk,poseRun,interior,interiorStop,cam}));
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

check(m.fast.deltaVKmh > m.slow.deltaVKmh > 0, "impacto cresce com a velocidade")
check(m.wet.pushDistanceM > m.fast.pushDistanceM, "piso molhado empurra mais longe")
check(m.glance.deltaVKmh < m.fast.deltaVKmh, "impacto de raspão transfere menos")
check(m.carCar.deltaVKmh > m.fast.deltaVKmh, "alvo pesado devolve mais delta-v")
check(m.fast.severity in ("moderado","forte") and m.slow.severity in ("toque","leve"),
  "severidade declarada acompanha delta-v")
check(0 < m.fast.cameraShakeM <= 0.09 and m.fast.soundCue01 <= 1,
  "tremor/som de impacto contidos")
check(m.npcNear.stepAsideM > m.npcFar.stepAsideM and m.npcNear.direction == -1,
  "NPC desvia mais de perto, para o lado certo")
check(abs(m.poseWalk.headYawDeg) <= 55 and m.poseRun.armSwingDeg > m.poseWalk.armSwingDeg,
  "cabeça limitada e braço acompanha a marcha")
check(m.poseWalk.leanDeg > 0 and m.poseRun.leanDeg < 0 and m.poseRun.crouchM > 0,
  "inclinação na curva e agachamento no ar")
check(m.interior.wheelAngleDeg == 68 or m.interior.wheelAngleDeg == 67,
  "volante acompanha o esterço declarado")
check(m.interior.fovDeg > m.interiorStop.fovDeg and m.interior.mirrorVibrationM > 0,
  "FOV/vibração crescem com velocidade e rugosidade")
check(m.cam.distanceM == 2 and m.cam.shakeM < 0.08 and m.cam.nearGuardM == 0.05,
  "câmera respeita folga e tremor decai")
check("casca única" in m.fast.note and "sem osso" in m.poseWalk.note,
  "limite honesto do GLB declarado")
main=(ROOT/"src/main.ts").read_text()
check("impact34" in main and "avatarPose34" in main and "carInterior34" in main,
  "runtime expõe Refino 34 em stats")

print(f"\n{checks} checagens, {len(fails)} falhas")
sys.exit(1 if fails else 0)
