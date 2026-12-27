#!/usr/bin/env python3
"""Auditoria Refino 20: desempenho e vida por orçamento de cena.

Prova com o código embarcado (esbuild+Node): tabela de orçamento
por cena/degrau/aparelho monótona e com fatias menores que as
antigas no toque, governador sobre o medidor FPS do Refino 18
(simulação sintética declarada de timestamps — NÃO é FPS de
aparelho), prioridade de streaming por rumo/cena, HUD que cabe
nas larguras representativas, vida no eixo real sob o teto do
orçamento (agentes/áudio/draws instanciados medidos nos dados
locais) e luz/material coerentes por sonda. FPS/heap reais
seguem não medidos: provam no preview/A56/desktop com ?fps=1.
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
src = {name: (ROOT / "src" / name).read_text(encoding="utf-8")
       for name in ["main.ts", "life.ts", "ambience.ts",
                    "building-stream.ts", "scene-budget.ts",
                    "style.css", "models.ts", "gameplay.ts"]}
fails = []


def check(cond, msg):
    print(("OK  " if cond else "FAIL"), msg)
    if not cond:
        fails.append(msg)


ENTRY = r"""
import fs from "node:fs";
const ctxStub = () => ({
  createRadialGradient: () => ({ addColorStop: () => {} }),
  createLinearGradient: () => ({ addColorStop: () => {} }),
  fillRect: () => {}, fillText: () => {},
  measureText: () => ({ width: 10 }),
  fillStyle: "", font: "", textAlign: "", textBaseline: "",
  strokeStyle: "", lineWidth: 1, setLineDash: () => {},
  beginPath: () => {}, moveTo: () => {}, lineTo: () => {},
  stroke: () => {}, clearRect: () => {}, save: () => {},
  restore: () => {}, translate: () => {}, rotate: () => {},
  bezierCurveTo: () => {}, closePath: () => {}, fill: () => {},
  ellipse: () => {}, arc: () => {}, roundRect: () => {},
  getImageData: () => ({ data: new Uint8ClampedArray(256 * 256 * 4) }),
  putImageData: () => {}, drawImage: () => {},
  createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
});
globalThis.document = {
  querySelector: () => null,
  body: { appendChild: () => {}, classList: { contains: () => false } },
  createElement: () => ({ width: 0, height: 0, getContext: ctxStub }),
};
globalThis.window = { matchMedia: () => ({ matches: false }) };
const root = process.argv[2];
const w = JSON.parse(fs.readFileSync(
  root + "/public/data/recife-eixo-encruzilhada-arruda.json", "utf8"));
const t = JSON.parse(fs.readFileSync(
  root + "/public/data/terrain-eixo.json", "utf8"));
const heightAt = (x, z) => {
  const gx = t.gridX, gy = t.gridY;
  const fx = Math.max(0, Math.min(1, (x - t.minX) / (t.maxX - t.minX))) * (gx - 1);
  const fy = Math.max(0, Math.min(1, (z - t.minZ) / (t.maxZ - t.minZ))) * (gy - 1);
  const x0 = Math.min(gx - 2, Math.floor(fx));
  const y0 = Math.min(gy - 2, Math.floor(fy));
  const dx = fx - x0, dy = fy - y0, i = y0 * gx + x0;
  return t.heights[i] * (1 - dx) * (1 - dy) + t.heights[i + 1] * dx * (1 - dy) +
    t.heights[i + gx] * (1 - dx) * dy + t.heights[i + gx + 1] * dx * dy;
};
const sb = await import("./src/scene-budget.ts");
const { PerfMeter } = await import("./src/perf-meter.ts");
const { buildLife, LIFE_CAPS } = await import("./src/life.ts");
const { CollisionWorld } = await import("./src/gameplay.ts");
const { daylightPaletteProbe } = await import("./src/daylight.ts");
const { PBR_PRESETS } = await import("./src/materials.ts");
const out = { caps: sb.REFINO20_CAPS, lifeCaps: LIFE_CAPS };

// --- Tabela de orçamento por cena/degrau/aparelho.
out.budgets = {};
for (const scene of ["pe", "carro", "aerea", "interior"]) {
  out.budgets[scene] = [0, 1, 2, 3].map((step) => ({
    touch: sb.sceneBudget(scene, step, "touch"),
    desktop: sb.sceneBudget(scene, step, "desktop"),
  }));
}
out.pressure = {
  atCap: sb.budgetPressure(sb.sceneBudget("pe", 1, "touch"), 760, 2100000),
  over: sb.budgetPressure(sb.sceneBudget("pe", 1, "touch"), 1200, 3000000),
  under: sb.budgetPressure(sb.sceneBudget("pe", 1, "touch"), 300, 800000),
};

// --- Governador: simulação sintética declarada (timestamps
// inventados p/ provar a regra; não é medição de aparelho).
const feed = (meter, fps, seconds, startMs) => {
  const stepMs = 1000 / fps;
  let stamp = startMs;
  const frames = Math.round(fps * seconds);
  for (let i = 0; i < frames; i++) { stamp += stepMs; meter.sample(stamp); }
  return stamp;
};
const govern = (gov, meter, stamp, scene, step, dt = 0.5) => {
  const snap = meter.snapshot(scene, stamp, null);
  return gov.update({
    scene, step, floorStep: 1, device: "touch",
    fpsAvg: snap.fpsAvg, fpsOnePercentLow: snap.fpsOnePercentLow,
    fpsWorstWindow: snap.fpsWorstWindow, frames: snap.frames,
    draws: 500, triangles: 900000, dtSeconds: dt,
  });
};
out.governor = {};
{
  // Sem amostras: segura dizendo "medindo", sem número inventado.
  const gov = new sb.SceneBudgetGovernor();
  const meter = new PerfMeter();
  out.governor.noSamples = govern(gov, meter, 0, "pe", 1);
  // 20 FPS sintético sustentado: desce após a sustentação.
  let stamp = feed(meter, 20, 4, 0);
  const decisions = [];
  for (let i = 0; i < 8; i++) {
    stamp = feed(meter, 20, 0.5, stamp);
    decisions.push(govern(gov, meter, stamp, "pe", 1));
  }
  out.governor.weak = decisions.map((d) => `${d.action}:${d.reason}`);
  out.governor.weakDown = decisions.find((d) => d.action === "down");
  // Cooldown: logo após descer, não desce de novo no mesmo fôlego.
  stamp = feed(meter, 20, 0.5, stamp);
  out.governor.cooldown = govern(gov, meter, stamp, "pe", 2);
}
{
  // Troca de cena: graça segura o hitch, depois desce se persistir.
  const gov = new sb.SceneBudgetGovernor();
  const meter = new PerfMeter();
  let stamp = feed(meter, 60, 3, 0);
  govern(gov, meter, stamp, "pe", 1);
  stamp = feed(meter, 20, 3, stamp);
  const grace = [];
  for (let i = 0; i < 4; i++) {
    stamp = feed(meter, 20, 0.5, stamp);
    grace.push(govern(gov, meter, stamp, "interior", 1));
  }
  out.governor.grace = grace.map((d) => `${d.action}:${d.reason}`);
  let last = grace[grace.length - 1];
  for (let i = 0; i < 8 && last.action === "hold"; i++) {
    stamp = feed(meter, 20, 0.5, stamp);
    last = govern(gov, meter, stamp, "interior", 1);
  }
  out.governor.afterGrace = last;
}
{
  // 60 FPS sintético sustentado sobe um degrau; no piso, segura.
  const gov = new sb.SceneBudgetGovernor();
  const meter = new PerfMeter();
  let stamp = feed(meter, 60, 3, 0);
  let last = govern(gov, meter, stamp, "pe", 2);
  for (let i = 0; i < 30 && last.action === "hold"; i++) {
    stamp = feed(meter, 60, 0.5, stamp);
    last = govern(gov, meter, stamp, "pe", 2);
  }
  out.governor.up = last;
  const govFloor = new sb.SceneBudgetGovernor();
  const meterFloor = new PerfMeter();
  stamp = feed(meterFloor, 60, 3, 0);
  let floor = govern(govFloor, meterFloor, stamp, "pe", 1);
  for (let i = 0; i < 30; i++) {
    stamp = feed(meterFloor, 60, 0.5, stamp);
    floor = govern(govFloor, meterFloor, stamp, "pe", 1);
  }
  out.governor.floor = floor;
}

// --- Prioridade de streaming.
out.scores = {
  fullNear: sb.streamTaskScore({ kind: "full", dist: 120, scene: "pe" }),
  impostorFar: sb.streamTaskScore(
    { kind: "impostor", dist: 600, scene: "pe" }),
  downgradeNear: sb.streamTaskScore(
    { kind: "downgrade", dist: 60, scene: "pe" }),
  ahead: sb.streamTaskScore(
    { kind: "full", dist: 300, aheadDot: 1, scene: "carro" }),
  behind: sb.streamTaskScore(
    { kind: "full", dist: 300, aheadDot: -1, scene: "carro" }),
  aerialFull: sb.streamTaskScore(
    { kind: "full", dist: 300, scene: "aerea", aerialDist: 1600 }),
  aerialImpostor: sb.streamTaskScore(
    { kind: "impostor", dist: 300, scene: "aerea", aerialDist: 1600 }),
  interiorFar: sb.streamTaskScore(
    { kind: "full", dist: 500, scene: "interior" }),
  groundFar: sb.streamTaskScore({ kind: "full", dist: 500, scene: "pe" }),
};

// --- HUD nas larguras representativas (+ safe-area).
out.hud = [[320, 640], [360, 740], [390, 844], [540, 960],
  [760, 1024], [844, 390], [1024, 768], [1280, 800], [1920, 959]]
  .map(([vw, vh]) => ({ vw, vh, plain: sb.hudLayout20(vw, vh),
    safe: sb.hudLayout20(vw, vh, 24, 24) }));

// --- Luz/material coerentes por sonda (sem aplicar nada).
out.daylight = [];
for (let elev = -18; elev <= 35; elev += 1) {
  out.daylight.push({ elev, ...daylightPaletteProbe(elev) });
}
out.pbr = Object.fromEntries(Object.entries(PBR_PRESETS)
  .map(([name, preset]) => [name, preset]));

// --- Vida no eixo real sob orçamento (dados locais).
const collision = new CollisionWorld(w.buildings, w.roads);
const focus = w.landmarks[0];
const life = buildLife(
  w.roads, heightAt,
  (x, z) => collision.buildingAt(x, z) !== null,
  () => null, { x: focus.x, z: focus.z },
);
const budgetPe = sb.sceneBudget("pe", 1, "touch");
const budgetInterior = sb.sceneBudget("interior", 1, "touch");
const t0 = performance.now();
for (let i = 0; i < 60; i++) {
  life.update(1 / 60, focus.x, focus.z,
    [{ x: focus.x, z: focus.z, radius: 0.45, vx: 1, vz: 0 }],
    10, i / 60,
    { maxCars: budgetPe.lifeCars, maxPeds: budgetPe.lifePeds });
}
out.lifeMs60FramesNode = Math.round((performance.now() - t0) * 10) / 10;
out.lifePe = { counts: life.counts, active: { ...life.active },
  budget: { cars: budgetPe.lifeCars, peds: budgetPe.lifePeds } };
for (let i = 0; i < 30; i++) {
  life.update(1 / 60, focus.x, focus.z, [], 10, 1 + i / 60,
    { maxCars: budgetInterior.lifeCars,
      maxPeds: budgetInterior.lifePeds });
}
out.lifeInterior = { active: { ...life.active },
  budget: { cars: budgetInterior.lifeCars,
    peds: budgetInterior.lifePeds } };
const snap = life.audioSnapshot(focus.x, focus.z, 0);
out.audio = {
  voices: snap.voices.map((v) => ({
    distance: Math.round(v.distance), speed: Math.round(v.speed * 10) / 10,
    pan: Math.round(v.pan * 100) / 100 })),
  pedestrianLevel: Math.round(snap.pedestrianLevel * 1000) / 1000,
  pedestrianPan: Math.round(snap.pedestrianPan * 1000) / 1000,
  nearestPedestrian: Math.round(snap.nearestPedestrian * 10) / 10,
};
let instancedDraws = 0;
let instancedTris = 0;
life.group.traverse((obj) => {
  if (obj.isInstancedMesh && obj.geometry) {
    instancedDraws++;
    const geo = obj.geometry;
    instancedTris += obj.count *
      ((geo.index ? geo.index.count : geo.attributes.position.count) / 3);
  }
});
out.lifeDraws = { instancedDraws, instancedTris: Math.round(instancedTris) };
out.eixo = { roads: w.roads.length, buildings: w.buildings.length,
  landmarks: w.landmarks.length, pois: w.pois.length };
console.log(JSON.stringify(out));
"""


def run_sim():
    with tempfile.TemporaryDirectory() as tmp:
        entry = Path(tmp) / "entry.ts"
        entry.write_text(
            ENTRY.replace("./src/", f"{ROOT}/src/"), encoding="utf-8")
        bundle = Path(tmp) / "bundle.mjs"
        esbuild = ROOT / "node_modules/.bin/esbuild"
        subprocess.run(
            [str(esbuild), str(entry), "--bundle", "--platform=node",
             "--format=esm", f"--outfile={bundle}"],
            check=True, capture_output=True, text=True)
        proc = subprocess.run(
            ["node", str(bundle), str(ROOT)],
            capture_output=True, text=True, timeout=300)
        if proc.returncode != 0:
            print(proc.stdout)
            print(proc.stderr, file=sys.stderr)
            raise SystemExit(1)
        return json.loads(proc.stdout.strip().splitlines()[-1])


print("== Orçamento por cena (tetos declarados, não medição) ==")
m = run_sim()
for scene, rows in m["budgets"].items():
    print(scene, [(r["touch"]["streamMs"], r["touch"]["backgroundMs"],
                   r["touch"]["lifeCars"], r["touch"]["lifePeds"])
                  for r in rows])
mono_keys = ["maxDraws", "maxTriangles", "streamMs", "backgroundMs",
             "lifeCars", "lifePeds", "labelCap", "audioVoices",
             "shadowScale"]
for scene, rows in m["budgets"].items():
    for device in ("touch", "desktop"):
        for key in mono_keys:
            vals = [r[device][key] for r in rows]
            check(all(a >= b for a, b in zip(vals, vals[1:])),
                  f"{scene}/{device}/{key} monótono por degrau: {vals}")
pe_touch1 = m["budgets"]["pe"][1]["touch"]
check(pe_touch1["streamMs"] + pe_touch1["backgroundMs"] < 10,
      "toque degrau 1: stream+background "
      f"{pe_touch1['streamMs']}+{pe_touch1['backgroundMs']} ms < 10 ms "
      "potenciais de antes (5+5)")
check(m["budgets"]["interior"][1]["touch"]["lifeCars"] <
      pe_touch1["lifeCars"] and
      m["budgets"]["interior"][1]["touch"]["streamMs"] <
      pe_touch1["streamMs"],
      "interior pede menos rua/streaming que a pé no mesmo degrau")
check(abs(m["pressure"]["atCap"] - 1) < 0.01 and
      m["pressure"]["over"] > 1.25 and m["pressure"]["under"] < 0.6,
      f"pressão sobre o orçamento: {m['pressure']}")

print("== Governador sobre o medidor (sintético declarado) ==")
g = m["governor"]
print(json.dumps(g, indent=1, ensure_ascii=False))
check(g["noSamples"]["action"] == "hold" and
      g["noSamples"]["reason"] == "medindo",
      "sem amostras segura dizendo 'medindo' (sem FPS inventado)")
check(g["weakDown"] and g["weakDown"]["nextStep"] == 2,
      f"20 FPS sintético sustentado desce um degrau: {g['weak']}")
check(g["cooldown"]["action"] == "hold",
      "cooldown impede descer de novo no mesmo fôlego")
check(all(d.startswith("hold") for d in g["grace"][:3]),
      f"graça de troca de cena segura o hitch: {g['grace']}")
check(g["afterGrace"]["action"] == "down",
      "persistindo o FPS baixo após a graça, desce")
check(g["up"]["action"] == "up" and g["up"]["nextStep"] == 1,
      "60 FPS sintético sustentado sobe um degrau")
check(g["floor"]["action"] == "hold" and g["floor"]["nextStep"] == 1,
      "no piso do aparelho (toque q1) não sobe acima do teto")

print("== Prioridade de streaming ==")
print(m["scores"])
sc = m["scores"]
check(sc["fullNear"] < sc["impostorFar"] < sc["downgradeNear"],
      "full perto < impostor longe < downgrade (sempre último)")
check(sc["ahead"] < sc["behind"],
      "à frente do rumo entra antes de atrás (dirigindo/andar)")
check(sc["aerialImpostor"] < sc["aerialFull"],
      "aérea afastada: impostor antes de full (fachada sub-pixel)")
check(sc["interiorFar"] > sc["groundFar"],
      "interior adia streaming longe da porta")

print("== HUD larguras representativas ==")
for row in m["hud"]:
    print(row["vw"], "x", row["vh"], row["plain"], "safe", row["safe"])
    check(row["plain"]["fits"] and row["safe"]["fits"],
          f"HUD cabe em {row['vw']}x{row['vh']} (com e sem safe-area)")

print("== Luz/material ==")
dl = m["daylight"]
max_jump = max(abs(b["lightIntensity"] - a["lightIntensity"])
               for a, b in zip(dl, dl[1:]))
check(max_jump < 0.35,
      f"intensidade da luz sem salto por grau de elevação: "
      f"máx {max_jump:.3f}")
check(all(0.9 <= d["exposure"] <= 1.15 for d in dl),
      "exposição contida do amanhecer à noite (piso legível)")
check(all(0 <= p["roughDark"] < p["roughLight"] <= 1
          for p in m["pbr"].values()),
      f"presets PBR com faixa de roughness válida: {list(m['pbr'])}")

print("== Vida no eixo real sob orçamento ==")
print(m["eixo"], m["lifePe"], m["lifeInterior"], m["audio"],
      m["lifeDraws"], "60 quadros Node ms:", m["lifeMs60FramesNode"])
check(m["lifePe"]["active"]["movingCars"] <= m["lifePe"]["budget"]["cars"]
      and m["lifePe"]["active"]["pedestrians"] <=
      m["lifePe"]["budget"]["peds"],
      "agentes ativos a pé dentro do teto da cena (eixo real)")
check(m["lifeInterior"]["active"]["movingCars"] <=
      m["lifeInterior"]["budget"]["cars"] and
      m["lifeInterior"]["active"]["pedestrians"] <=
      m["lifeInterior"]["budget"]["peds"],
      "interior reduz agentes ativos ao teto da cena")
check(m["lifePe"]["counts"]["movingCars"] <= m["lifeCaps"]["movingCars"]
      and m["lifePe"]["counts"]["npcs"] <= m["lifeCaps"]["pedestrians"],
      "pools instanciados dentro dos tetos LIFE_CAPS")
check(-1 <= m["audio"]["pedestrianPan"] <= 1 and
      m["audio"]["nearestPedestrian"] > 0,
      "snapshot de áudio com pan/distância de pedestre medidos")
check(m["lifeDraws"]["instancedDraws"] > 0 and
      m["lifeDraws"]["instancedTris"] > 0,
      f"vida instanciada: {m['lifeDraws']['instancedDraws']} draws, "
      f"{m['lifeDraws']['instancedTris']} tris (teto, não FPS)")

print("== Integração/regressão ==")
for token in ["SceneBudgetGovernor", "sceneBudget", "hudLayout20",
              "currentBudget", "refino20", "backgroundBuildQueue"]:
    check(token in src["main.ts"], f"main integra: {token}")
for token in ["streamTaskScore", "queuedKinds"]:
    check(token in src["building-stream.ts"],
          f"building-stream integra: {token}")
for token in ["REFINO20_CAPS", "hazard", "pedestrianPan",
              "nearestPedestrian", "tickAccum"]:
    check(token in src["life.ts"], f"life integra: {token}")
for token in ["pedestrianPan", "nearestPedestrian", "murmurPanner"]:
    check(token in src["ambience.ts"], f"ambience integra: {token}")
for token in ["--r20-panel-w", "--r20-perf-max", "--r20-aerial-w"]:
    check(token in src["style.css"], f"style integra: {token}")
for token in ["buildHistoric19", "findHistoricNodes", "PerfMeter",
              "presenceMessage", "stepCharacter", "avenuePairAt",
              "landmarkPlanner", "rankSearchCandidates"]:
    check(token in src["main.ts"], f"preservado: {token}")

if fails:
    print("FALHAS:", fails)
    sys.exit(1)
print("OK")
