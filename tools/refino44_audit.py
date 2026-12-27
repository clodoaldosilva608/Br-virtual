#!/usr/bin/env python3
"""Refino 44 — auditoria dos defeitos da análise 11..43.

Sintética/declarada: prova tetos e decisões do núcleo puro e
a ligação no runtime. Não mede FPS/heap de aparelho nenhum.
"""
import json, subprocess, sys, tempfile
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
ENTRY = """
import fs from "node:fs";
const r = await import(process.argv[2] + "/src/refino44.ts");
const r37 = await import(process.argv[2] + "/src/refino37.ts");
const main = fs.readFileSync(process.argv[2] + "/src/main.ts", "utf8");
const css = fs.readFileSync(process.argv[2] + "/src/style.css", "utf8");
const gp = fs.readFileSync(process.argv[2] + "/src/gameplay.ts", "utf8");
const bs = fs.readFileSync(process.argv[2] + "/src/building-stream.ts", "utf8");
const pill = [320, 360, 390, 540].map((w) => r.perfPill44(w, 1170));
const land = (over) => r.landingScore44({ paved: true, clearanceM: 2,
  buildingsNear: 3, inGreenArea: false, alley: false,
  distToPlaceM: 40, namedRoad: true, walkM: 2, ...over });
console.log(JSON.stringify({
  tele: r.streamPlan44("teleporte"), aerial: r.streamPlan44("aerea"),
  boost: r37.streamBoost37("teleporte"), batch: r.BATCH44,
  pill, pillLand: r.perfPill44(1280, 599),
  route: r.ROUTE44, pin: r.PIN44, car: r.CAR44,
  doorNear: r.interactChoice44([
    { kind: "porta", distM: 2, facing: 1, reachable: true },
    { kind: "carro", distM: 3.5, facing: 0, reachable: true }]).kind,
  carNear: r.interactChoice44([
    { kind: "porta", distM: 4.2, facing: 0, reachable: true },
    { kind: "carro", distM: 1.8, facing: 1, reachable: true }]).kind,
  doorFront: r.interactChoice44([
    { kind: "porta", distM: 3.4, facing: 1, reachable: true },
    { kind: "carro", distM: 2.8, facing: -1, reachable: true }]).kind,
  none: r.interactChoice44([
    { kind: "porta", distM: 30, facing: 0, reachable: true },
    { kind: "carro", distM: 25, facing: 0, reachable: true }]).kind,
  landOk: land({}), landGreen: land({ inGreenArea: true }),
  landAlley: land({ alley: true }), landDirt: land({ paved: false }),
  landTight: land({ clearanceM: 0.6 }),
  unstick: [1.5, 1.6, 3].map((t) => r.unstick44(
    { stuckSeconds: t, tryingToMove: true, heightDeltaM: 0 }).shouldUnstick),
  map: r.wholeMapFrame44({ minX: -3500, maxX: 3500, minZ: -2500,
    maxZ: 2500, aspect: 0.46 }),
  dedupe: r.dedupeSearch44(
    ["Mercado da Ribeira", "mercado da ribeira",
     "Casa dos Bonecos", "Casa dos Bonecos "].map((name) => ({ name })),
    (x) => x.trim().toLowerCase()).map((e) => e.name),
  speed: [r.speedKmh44(0), r.speedKmh44(5.5), r.speedKmh44(-3.4)],
  nearCam: [r.nearCameraFade44(1), r.nearCameraFade44(3), r.nearCameraFade44(9)],
  src: {
    routeDepth: main.includes("depthTest: ROUTE44.depthTest"),
    routeRing: main.includes("RingGeometry"),
    guideClear: main.includes("clearGuide44"),
    context: main.includes("contextPlace44"),
    greenVeto: main.includes("landingScore44") && main.includes("surfaceAreas"),
    unstickWired: main.includes("stuck44Seconds"),
    pillShort: main.includes("pill44"),
    labelsInside: main.includes("showLabels && !inside"),
    carFrame: main.includes("camYaw += diff * 0.72"),
    aerialLift: main.includes("aerialNightLift37(daylight.night)"),
    needle: gp.includes("setSpeedKmh") && main.includes("car.setSpeedKmh"),
    pinNear: gp.includes("camD < 7"),
    impostorBatched: bs.includes("pendingImpostorOffset"),
    cssPill: css.includes("body.panel-open #perf-meter"),
    cssGuide: css.includes("#route-guide31{top:calc(150px"),
  },
}));
"""
with tempfile.TemporaryDirectory() as td:
    e = Path(td) / "e.ts"; b = Path(td) / "b.mjs"; e.write_text(ENTRY)
    subprocess.run([str(ROOT / "node_modules/.bin/esbuild"), str(e),
                    "--bundle", "--platform=node", "--format=esm",
                    f"--outfile={b}"], check=True, capture_output=True, text=True)
    m = json.loads(subprocess.run(["node", str(b), str(ROOT)],
                                  check=True, capture_output=True, text=True).stdout)
fails = []; checks = 0
def check(c, msg):
    global checks; checks += 1
    print(("OK  " if c else "FAIL"), msg)
    if not c: fails.append(msg)

for name in ("tele", "aerial"):
    p = m[name]
    check(p["syncTotalMs"] <= 16, f"{name}: síncrono {p['syncTotalMs']}ms <= 16ms")
    check(p["backgroundMs"] + p["streamMs"] <= 5.5, f"{name}: fatia/quadro {p['backgroundMs']+p['streamMs']}ms")
check(m["boost"]["burstBackgroundMs"] + m["boost"]["burstStreamMs"] <= 16, "streamBoost37 ligado ao teto 44")
check(m["batch"]["roadsTouch"] <= 48 and m["batch"]["buildingTouch"] <= 12,
      "lotes de rua/prédio pequenos no toque")
for p in m["pill"] + [m["pillLand"]]:
    check(p["maxWidthPx"] <= 380 and p["oneLine"], f"pill {p['maxWidthPx']}px uma linha")
check(m["route"]["tubeRadiusM"] <= 0.1 and m["route"]["depthTest"] is True
      and m["route"]["ringRadiusM"] <= 0.55, "rota fina, no chão, com oclusão")
check(m["doorNear"] == "porta" and m["carNear"] == "carro"
      and m["doorFront"] == "porta" and m["none"] is None,
      "interação: alvo mais perto/na frente vence")
check(m["landOk"]["accept"] and not m["landGreen"]["accept"]
      and not m["landAlley"]["accept"] and not m["landDirt"]["accept"]
      and not m["landTight"]["accept"],
      "pouso recusa verde/beco/terra/aperto")
check(m["unstick"] == [False, True, True], "unstick só após 1,6s preso")
check(m["map"]["centerX"] > 0 and m["map"]["labelCapNarrow"] >= 10,
      "mapa inteiro deslocado p/ mar, mais rótulos")
check(m["dedupe"] == ["Mercado da Ribeira", "Casa dos Bonecos"],
      "busca sem sugestão duplicada")
check(m["speed"] == [0, 20, 12], "velocidade única HUD/cluster")
check(m["nearCam"][0]["visible"] is False and m["nearCam"][2]["scale"] == 1,
      "NPC/pino somem colados na câmera")
check(m["pin"]["scaleMax"] <= 1.5 and m["pin"]["radiusMaxM"] <= 720,
      "pino proporcional, sem cone gigante")
check(m["car"]["hoodEye"]["z"] < 0.8 and m["car"]["beamOpacityMax"] <= 0.05,
      "capô no quadro, farol sem cone sólido")
for k, v in m["src"].items():
    check(v is True, f"runtime ligado: {k}")
print(f"\n{checks} checagens, {len(fails)} falhas")
sys.exit(1 if fails else 0)
