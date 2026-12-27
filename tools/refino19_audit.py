#!/usr/bin/env python3
"""Auditoria Refino 19: Centro Histórico como vertical slice.

Medições reais dos dados locais do eixo (Encruzilhada/Campo
Grande/Arruda/Aflitos — a base completa de Olinda NÃO está neste
ambiente): classificação estrita sobre todos os landmarks/POIs/
vias/prédios nomeados, declividade medida das ladeiras reais do
eixo e prova de que nenhum nó/peça histórica é inventado onde o
dado não nomeia o lugar. O slice em si (Alto da Sé, Quatro
Cantos, Amparo, São Bento, São Francisco, Mercado da Ribeira,
ladeira) é provado em mundo sintético declarado com o código
embarcado: associação, tetos, peça fora de pista/planta,
interior genérico com balcão/presença desativada e rumo de
pouso. FPS/heap não medidos; custo por tetos.
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
src = {name: (ROOT / "src" / name).read_text(encoding="utf-8")
       for name in ["main.ts", "gameplay.ts", "historic.ts",
                    "historic-core.ts", "urban-core.ts"]}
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
const core = await import("./src/historic-core.ts");
const { buildHistoric19 } = await import("./src/historic.ts");
const { CollisionWorld, buildEnterables, buildInterior } =
  await import("./src/gameplay.ts");
const urban = await import("./src/urban-core.ts");
const out = { caps: core.REFINO19_CAPS };

// --- Eixo real: classificação estrita sobre tudo que tem nome.
const places = [...w.landmarks.map((l) => ({ ...l, landmark: true })),
  ...w.pois];
out.eixo = {
  landmarks: w.landmarks.length, pois: w.pois.length,
  roads: w.roads.length, buildings: w.buildings.length,
  classifiedPlaces: places
    .map((p) => core.classifyHistoricPlace(p)).filter(Boolean).length,
  classifiedRoads: w.roads
    .map((r) => core.classifyHistoricRoad(r.name)).filter(Boolean).length,
  nodes: core.findHistoricNodes(places, w.roads).length,
};
const ladeiras = w.roads.filter((r) => core.isLadeiraRoadName(r.name));
out.eixo.ladeiraRoads = ladeiras.length;
out.eixo.ladeiraNames = [...new Set(ladeiras.map((r) => r.name))];
out.eixo.ladeiraSlopes = ladeiras.map((r) => {
  const s = core.roadSlope(r.points);
  return { name: r.name, lengthM: Math.round(s.lengthM),
    gradePct: Math.round(s.gradePct * 10) / 10,
    maxGradePct: Math.round(s.maxGradePct * 10) / 10 };
});
const eixoGroup = buildHistoric19(w, heightAt);
out.eixo.built = eixoGroup.userData.refino19;
out.eixo.draws = eixoGroup.children.length;
// Falsos amigos reais do eixo: via não é mosteiro, POI com
// "Francisco" no nome não é o convento.
out.falseFriends = {
  ruaSaoBento: core.classifyHistoricPlace({ name: "Rua São Bento" }),
  poiFrancisco: core.classifyHistoricPlace(
    { name: "Creche Professor Francisco do Amaral Lopes" }),
  ladeiraPedra: core.classifyHistoricRoad("Rua Ladeira de Pedra"),
};

// --- Mundo sintético declarado do slice (geometria de teste,
// não é Olinda): um nó de cada tipo com planta/via associáveis.
const rect = (id, name, kind, x0, z0, x1, z1, height = 9) => ({
  id, name, kind, height, base: 10,
  polygon: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]],
});
const road = (id, name, kind, width, points) =>
  ({ id, name, kind, width, points });
const synBuildings = [
  rect(1, "Catedral da Sé", "church", -18, -32, 18, -12, 14),
  rect(2, null, "yes", 262, -34, 288, -10),
  rect(3, null, "yes", 312, -34, 338, -10),
  rect(4, null, "yes", 262, 10, 288, 34),
  rect(5, null, "yes", 312, 10, 338, 34),
  rect(6, null, "yes", 574, -28, 626, -9),
  rect(7, "Mosteiro de São Bento", "church", 878, -27, 922, 3, 13),
  rect(8, "Convento de São Francisco", "church", 1178, -27, 1222, 3, 12),
  rect(9, "Mercado da Ribeira", "retail", 1472, -26, 1528, 2, 7),
  rect(10, null, "yes", 1790, -34, 1840, -12),
];
const synRoads = [
  road(1, "Alto da Sé", "residential", 7,
    [[-60, 10, 16], [60, 10, 16]]),
  road(2, "Rua do Amparo", "residential", 6,
    [[240, 10, 0], [360, 10, 0]]),
  road(3, "Rua Prudente de Morais", "residential", 6,
    [[300, 10, -60], [300, 10, 60]]),
  road(4, "Rua do Amparo", "residential", 6,
    [[540, 10, 12], [660, 10, 12]]),
  road(5, null, "residential", 7, [[840, 10, 18], [960, 10, 18]]),
  road(6, null, "residential", 7, [[1140, 10, 18], [1260, 10, 18]]),
  road(7, null, "residential", 8, [[1420, 10, 18], [1580, 10, 18]]),
  road(8, "Ladeira da Misericórdia", "residential", 6,
    [[1760, 10, 24], [1830, 17, 8], [1900, 24, -8]]),
];
const synLandmarks = [
  { name: "Alto da Sé", x: 0, y: 10, z: 0 },
  { name: "Quatro Cantos", x: 300, y: 10, z: 0 },
  { name: "Amparo", x: 600, y: 10, z: 0 },
];
const synPois = [
  { id: "p1", name: "Mosteiro de São Bento",
    category: "place_of_worship", x: 900, y: 10, z: -12 },
  { id: "p2", name: "Convento de São Francisco",
    category: "place_of_worship", x: 1200, y: 10, z: -12 },
  { id: "p3", name: "Mercado da Ribeira",
    category: "marketplace", x: 1500, y: 10, z: -12 },
  { id: "p4", name: "Ateliê genérico do Amparo",
    category: "handicraft", x: 600, y: 10, z: -18 },
];
const synHeight = (x) => x > 1700 ? 10 + (x - 1760) * 0.1 : 10;
const synWorld = { buildings: synBuildings, roads: synRoads,
  pois: synPois, landmarks: synLandmarks };
out.synNodes = core.findHistoricNodes(
  [...synLandmarks.map((l) => ({ ...l, landmark: true })), ...synPois],
  synRoads).map((n) => ({ kind: n.kind, name: n.name, source: n.source,
    slopePct: n.slope ? Math.round(n.slope.maxGradePct * 10) / 10 : null }));
const synGroup = buildHistoric19(synWorld, synHeight);
out.syn = synGroup.userData.refino19;
out.synDraws = synGroup.children.length;
// Peça fora de pista e fora de planta (centro da peça).
const inPoly = (x, z, poly) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi)
      inside = !inside;
  }
  return inside;
};
const segDist = (x, z, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz || 1;
  const tt = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2));
  return Math.hypot(x - ax - dx * tt, z - az - dz * tt);
};
out.synPiecesOnRoad = out.syn.pieces.filter((piece) =>
  synRoads.some((r) => r.points.some((pt, i) =>
    i + 1 < r.points.length &&
    segDist(piece.x, piece.z, pt[0], pt[2],
      r.points[i + 1][0], r.points[i + 1][2]) < r.width / 2))).length;
out.synPiecesInBuilding = out.syn.pieces.filter((piece) =>
  synBuildings.some((b) => inPoly(piece.x, piece.z, b.polygon))).length;

// Plano sem recuo: nada nasce em calçada estreita.
out.narrowPlan = core.planHistoricDressing({
  kind: "alto-da-se", frontageM: 36, clearanceM: 0.8, slopePct: 0 });
out.roomyPlan = core.planHistoricDressing({
  kind: "mercado-ribeira", frontageM: 56, clearanceM: 4, slopePct: 0 });

// Rumo de pouso: frente do avatar = (sin yaw, cos yaw).
const yawTo = (kind, extra = {}) => core.historicSpawnYaw({
  kind, fromX: 0, fromZ: 10, nodeX: 0, nodeZ: 0, ...extra });
out.spawnYaw = {
  marco: yawTo("quatro-cantos"),
  ladeira: yawTo("ladeira", { uphillDir: [1, 0] }),
  rua: yawTo("amparo", { roadDir: [0, 1] }),
};

// Interior histórico genérico + presença no balcão.
const collision = new CollisionWorld(synBuildings, synRoads);
const enterables = buildEnterables(
  [...synPois, ...synLandmarks.map((l) => ({ ...l, landmark: true }))],
  collision, synRoads, synHeight);
out.enterables = enterables.map((e) => {
  const group = buildInterior(e);
  return {
    name: e.place.name, kind: e.kind,
    historic: e.historic
      ? { kind: e.historic.kind, eligible: e.historic.eligible,
          reasons: e.historic.reasons } : null,
    presence: group.userData.presence ?? null,
    presencePoint: Boolean(group.userData.presencePoint),
    attendant: Boolean(group.userData.attendant),
    obstacles: (group.userData.obstacles ?? []).length,
    children: group.children.length,
  };
});
out.culturaMsg = urban.presenceMessage(urban.initialPresence("cultura"));
out.contexts = ["alto-da-se", "quatro-cantos", "amparo", "sao-bento",
  "sao-francisco", "mercado-ribeira", "ladeira"]
  .map((kind) => ({ kind, ...core.historicContext(kind) }));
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
            capture_output=True, text=True, timeout=180)
        if proc.returncode != 0:
            print(proc.stdout)
            print(proc.stderr, file=sys.stderr)
            raise SystemExit(1)
        return json.loads(proc.stdout.strip().splitlines()[-1])


print("== Eixo real (base de Olinda ausente neste ambiente) ==")
m = run_sim()
print(json.dumps(m["eixo"], indent=1, ensure_ascii=False))
check(m["eixo"]["nodes"] == 0 and m["eixo"]["classifiedPlaces"] == 0
      and m["eixo"]["classifiedRoads"] == 0,
      "eixo sem nó histórico nomeado: 0 nó inventado "
      f"({m['eixo']['landmarks']} landmarks, {m['eixo']['pois']} POIs, "
      f"{m['eixo']['roads']} vias, {m['eixo']['buildings']} prédios)")
check(m["eixo"]["built"]["tris"] == 0 and m["eixo"]["draws"] == 0,
      "builder no eixo: 0 tri / 0 draw (nada nasce sem associação)")
check(m["eixo"]["ladeiraRoads"] > 0 and
      all(s["maxGradePct"] > 0 for s in m["eixo"]["ladeiraSlopes"]),
      f"ladeiras reais do eixo medidas: {m['eixo']['ladeiraRoads']} vias "
      f"{m['eixo']['ladeiraNames']}, declividades "
      f"{[s['maxGradePct'] for s in m['eixo']['ladeiraSlopes']]}% "
      "(medição, sem virar Centro Histórico)")
check(m["falseFriends"] == {"ruaSaoBento": None, "poiFrancisco": None,
                            "ladeiraPedra": None},
      f"falsos amigos recusados: {m['falseFriends']}")

print("== Slice sintético declarado ==")
print(json.dumps(m["synNodes"], indent=1, ensure_ascii=False))
kinds = {n["kind"] for n in m["synNodes"]}
check(kinds == {"alto-da-se", "quatro-cantos", "amparo", "sao-bento",
                "sao-francisco", "mercado-ribeira", "ladeira"},
      f"7 tipos de nó associados por nome real: {sorted(kinds)}")
print(json.dumps(m["syn"]["nodes"], indent=1, ensure_ascii=False))
check(m["syn"]["tris"] > 0 and m["syn"]["tris"] <= m["caps"]["globalTris"]
      and m["synDraws"] <= m["caps"]["draws"],
      f"slice fundido: {m['syn']['tris']} tris "
      f"(teto {m['caps']['globalTris']}), {m['synDraws']} draws, "
      f"{m['syn']['colliders']} colisores, "
      f"{len(m['syn']['pieces'])} peças")
check(all(n["placed"] > 0 for n in m["syn"]["nodes"]),
      "todo nó sintético ganhou mobiliário/placa/vegetação provados")
piece_kinds = {p["kind"] for p in m["syn"]["pieces"]}
check({"placa-turistica", "banco", "floreira-bougainvillea",
       "banca-generica", "palmeira", "mureta-adro", "coluna-mercado",
       "corrimao-ladeira"} <= piece_kinds,
      f"tipologia do dossiê presente: {sorted(piece_kinds)}")
check(m["synPiecesOnRoad"] == 0 and m["synPiecesInBuilding"] == 0,
      "nenhuma peça sobre pista nem dentro de planta "
      f"(pista {m['synPiecesOnRoad']}, planta {m['synPiecesInBuilding']})")
check(m["narrowPlan"]["stalls"] == 0 and m["narrowPlan"]["signs"] == 0
      and m["narrowPlan"]["tris"] == 0,
      f"sem recuo comprovado nada nasce: {m['narrowPlan']['reasons']}")
check(m["roomyPlan"]["columns"] > 0 and
      m["roomyPlan"]["tris"] <= m["caps"]["perNodeTris"],
      f"mercado com frente/recuo: {m['roomyPlan']['columns']} colunas, "
      f"{m['roomyPlan']['stalls']} bancas, {m['roomyPlan']['tris']} tris "
      f"(teto/nó {m['caps']['perNodeTris']})")
import math
check(abs(m["spawnYaw"]["marco"] - math.pi) < 0.01,
      "pouso no marco nasce olhando p/ o marco (yaw π vindo do sul)")
check(abs(m["spawnYaw"]["ladeira"] - math.pi / 2) < 0.01,
      "pouso na ladeira nasce olhando morro acima")
check(abs(abs(m["spawnYaw"]["rua"]) - math.pi) < 0.01,
      "pouso no Amparo nasce ao longo da rua, sentido do nó")

print("== Interior histórico + balcão ==")
print(json.dumps(m["enterables"], indent=1, ensure_ascii=False))
hist = [e for e in m["enterables"] if e["historic"]]
check(len(hist) >= 3 and all(e["historic"]["eligible"] for e in hist),
      f"interiores históricos elegíveis por POI+planta: "
      f"{[(e['name'], e['historic']['kind']) for e in hist]}")
check(all(e["presence"] and e["presence"]["state"] == "desativado"
          and not e["presence"]["consentRecorded"]
          and e["presencePoint"] and e["attendant"]
          for e in m["enterables"]),
      "todo interior tem atendente + ponto de presença DESATIVADO "
      "(sem aceite/catálogo/preço/vínculo)")
check("sem vínculo" in m["culturaMsg"] and "aceite" in m["culturaMsg"],
      f"presença cultural honesta: {m['culturaMsg'][:80]}…")
check(all(c["context"] for c in m["contexts"]),
      "contexto de pouso p/ os 7 tipos de nó")

print("== Integração/regressão ==")
for token in ["buildHistoric19", "findHistoricNodes",
              "historicSpawnYaw", "historicContext", "refino19",
              "backgroundBuildQueue"]:
    check(token in src["main.ts"], f"main integra: {token}")
for token in ["classifyHistoricPlace", "assessHistoricInterior",
              "presencePoint", "marketplace"]:
    check(token in src["gameplay.ts"], f"gameplay integra: {token}")
for token in ["stepCharacter", "avenuePairAt", "landmarkPlanner",
              "findSafeCarSpawn", "rankSearchCandidates", "PerfMeter",
              "presenceMessage"]:
    check(token in src["main.ts"], f"preservado: {token}")
check("cultura" in src["urban-core.ts"],
      "presença cultural no núcleo urbano")

if fails:
    print("FALHAS:", fails)
    sys.exit(1)
print("OK")
