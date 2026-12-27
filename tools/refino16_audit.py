#!/usr/bin/env python3
"""Auditoria Refino 16: realismo restante + fundação de presença.

Mede com o código embarcado (esbuild + Node) sobre os dados
locais do eixo: P3 casa/conjunto e P4 torre planejados p/ todos
os prédios (tetos, avanço sem invadir calçada/pista, diversidade
de assinatura sem clone), orla/rio/mangue só onde área OSM
comprova, interiores comerciais genéricos elegíveis construídos
(presença desativada, caixa vazio), estados de presença sem
aceite, e os P0/P1 provados no preview 9+10 (spawn do carro com
corredor de saída, luz contínua/noite legível, câmera Ombro).
Base/orla ausentes neste ambiente: contagens são só do eixo
local. Nada de FPS/heap inventados, sem marca/catálogo/preço.
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
src = {name: (ROOT / "src" / name).read_text(encoding="utf-8")
       for name in ["main.ts", "gameplay.ts", "buildings.ts",
                    "urban-core.ts", "shore.ts", "commerce-interior.ts",
                    "public-interior.ts", "ambience.ts", "daylight.ts",
                    "materials.ts", "building-stream.ts"]}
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
  ellipse: () => {}, arc: () => {},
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
const core = await import("./src/urban-core.ts");
const { CollisionWorld, buildEnterables, buildInterior,
  findSafeCarSpawn, pointInPolygon } = await import("./src/gameplay.ts");
const { daylightState, daylightPaletteProbe } =
  await import("./src/daylight.ts");
const { AVATAR_HEIGHT, AVATAR_STEP_MAX } = await import("./src/physics.ts");

const out = { caps: core.REFINO16_CAPS };

// --- P3/P4: planeja TODOS os prédios do eixo. Fachada = aresta
// mais perto de segmento de via; porta no meio (aproximação
// declarada da auditoria; no jogo vem do ritmo de vãos).
const roadSegs = [];
for (const road of w.roads) {
  for (let i = 0; i + 1 < road.points.length; i++) {
    roadSegs.push([road.points[i][0], road.points[i][2],
      road.points[i + 1][0], road.points[i + 1][2]]);
  }
}
const segGrid = new Map();
roadSegs.forEach((s, idx) => {
  const key = Math.floor(s[0] / 60) + "," + Math.floor(s[1] / 60);
  const list = segGrid.get(key) ?? [];
  list.push(idx);
  segGrid.set(key, list);
});
const distToRoadSeg = (x, z) => {
  let best = Infinity;
  const cx = Math.floor(x / 60), cz = Math.floor(z / 60);
  for (let gx = cx - 2; gx <= cx + 2; gx++) {
    for (let gz = cz - 2; gz <= cz + 2; gz++) {
      for (const idx of segGrid.get(gx + "," + gz) ?? []) {
        const [ax, az, bx, bz] = roadSegs[idx];
        const dx = bx - ax, dz = bz - az;
        const len2 = dx * dx + dz * dz || 1;
        const tt = Math.max(0, Math.min(1,
          ((x - ax) * dx + (z - az) * dz) / len2));
        best = Math.min(best,
          Math.hypot(x - ax - dx * tt, z - az - dz * tt));
      }
    }
  }
  return best;
};
const byClass = {};
const signatures = {};
let invasion = 0, roofOutside = 0, maxTris = {}; const invasionKinds = {};
for (const b of w.buildings) {
  const poly = b.polygon;
  const centroid = [
    poly.reduce((s, p) => s + p[0], 0) / poly.length,
    poly.reduce((s, p) => s + p[1], 0) / poly.length,
  ];
  let front = null;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], c = poly[(i + 1) % poly.length];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (len < 2.4) continue;
    const mid = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
    const d = distToRoadSeg(mid[0], mid[1]);
    if (!front || d < front.d - 2 ||
        (Math.abs(d - front.d) <= 2 && len > front.len)) {
      const tangent = [(c[0] - a[0]) / len, (c[1] - a[1]) / len];
      let normal = [tangent[1], -tangent[0]];
      if ((mid[0] - centroid[0]) * normal[0] +
          (mid[1] - centroid[1]) * normal[1] < 0) {
        normal = [-normal[0], -normal[1]];
      }
      front = { a, tangent, normal, len, mid, d };
    }
  }
  if (!front) continue;
  const wallTop = b.base + Math.max(1.8, b.height - 0.4);
  const plan = core.planBuilding16(b, {
    a: front.a, tangent: front.tangent, normal: front.normal,
    length: front.len, doorAlong: front.len / 2,
    frontDist: front.d, centroid, wallTop,
    roofForm: b.height >= 12 ? "flat" : "hip",
    balcony: 0,
  });
  const row = byClass[plan.cls] ??= { n: 0, withPieces: 0, tris: 0 };
  row.n++;
  if (plan.pieces.length) row.withPieces++;
  row.tris += plan.tris;
  maxTris[plan.cls] = Math.max(maxTris[plan.cls] ?? 0, plan.tris);
  if (plan.cls === "casa") {
    signatures[plan.signature] = (signatures[plan.signature] ?? 0) + 1;
  }
  // Invasão: avanço p/ fora deixa >= 5,6 m até o eixo da via,
  // exceto gradil julieta rente (<= 0,2 m) e AC (0,34 m).
  for (const piece of plan.pieces) {
    const advance = piece.v + piece.halfV;
    if (advance > 0.4 && front.d - advance < 5.55) {
      invasion++;
      invasionKinds[piece.kind] = (invasionKinds[piece.kind] ?? 0) + 1;
    }
    if (piece.v < -0.2) {
      const x = front.a[0] + front.tangent[0] * piece.u +
        front.normal[0] * piece.v;
      const z = front.a[1] + front.tangent[1] * piece.u +
        front.normal[1] * piece.v;
      if (core.signedDistToPolygon16(x, z, poly) < 0) roofOutside++;
    }
  }
}
out.byClass = byClass;
out.maxTris = maxTris;
out.invasion = invasion; out.invasionKinds = invasionKinds;
out.roofOutside = roofOutside;
const sigValues = Object.values(signatures);
out.signatures = {
  distinct: sigValues.length,
  maxShare: Math.max(...sigValues) / (byClass.casa?.n ?? 1),
};

// --- Orla/rio/mangue no eixo (água comprovada; praia/mangue
// ausentes neste recorte — contagem honesta, sem inventar).
const shore = core.planShore16(w.areas, w.roads, w.buildings, heightAt);
out.shore = {
  tris: shore.tris, colliders: shore.colliders,
  counts: shore.counts, areasSeen: shore.areasSeen,
  pieces: shore.pieces.length,
};
// Sintético praia/mangue: área comprovada gera areia molhada,
// espuma, raiz e mobiliário fora da pista.
const synthAreas = [
  { name: null, kind: "beach", base: 1,
    polygon: [[0, 0], [120, 0], [120, 26], [0, 26]] },
  { name: null, kind: "mangrove", base: 0.6,
    polygon: [[0, 60], [110, 60], [110, 110], [0, 110]] },
  { name: null, kind: "water", base: 0.4,
    polygon: [[0, 140], [220, 140], [220, 210], [0, 210]] },
];
const synthRoads = [{ kind: "residential", width: 7,
  points: [[-10, 0, 34.5], [130, 0, 34.5]] }];
const synthShore = core.planShore16(synthAreas, synthRoads, [],
  () => 1);
out.synthShore = {
  tris: synthShore.tris, counts: synthShore.counts,
  areasSeen: synthShore.areasSeen,
};

// --- Comércio: enterables do eixo, elegíveis construídos.
const cw = new CollisionWorld(w.buildings, w.roads);
const ents = buildEnterables(
  [...w.pois, ...w.landmarks.map((l) => ({ ...l, landmark: true }))],
  cw, w.roads, heightAt);
out.enterables = ents.length;
out.publicEligible = ents.filter(
  (e) => e.publicInterior?.eligible).length;
out.commerceByType = {};
for (const ty of ["loja", "mercado", "restaurante", "servico"]) {
  const rows = ents.filter((e) => e.commerceInterior?.type === ty);
  const reasons = {};
  for (const e of rows) {
    for (const r of e.commerceInterior.reasons) {
      reasons[r] = (reasons[r] ?? 0) + 1;
    }
  }
  out.commerceByType[ty] = {
    total: rows.length,
    eligible: rows.filter((e) => e.commerceInterior.eligible).length,
    reasons,
  };
}
let built = 0, pathOk = 0, presenceOff = 0;
const cmax = { triangles: 0, draws: 0, colliders: 0, npcs: 0 };
const zonesAll = new Set(), signsAll = new Set();
for (const e of ents.filter((x) => x.commerceInterior?.eligible)) {
  const g = buildInterior(e);
  const st = g.userData.commerceInterior;
  built++;
  cmax.triangles = Math.max(cmax.triangles, st.triangles);
  cmax.draws = Math.max(cmax.draws, st.draws);
  cmax.colliders = Math.max(cmax.colliders, st.colliders);
  cmax.npcs = Math.max(cmax.npcs, st.npcs);
  st.zones.forEach((z) => zonesAll.add(z));
  st.signs.forEach((z) => signsAll.add(z));
  if (g.userData.presence.state === "desativado" &&
      !g.userData.presence.consentRecorded &&
      !g.userData.presence.catalogProvided) presenceOff++;
  // Circulação spawn -> ponto de presença (BFS, colisão real).
  const phys = g.userData.interiorPhysics;
  const floorY = g.userData.floorY;
  const spawn = g.userData.spawn;
  const target = g.userData.presencePoint;
  const cell = 0.4, seen = new Set(["0,0"]);
  const queue = [[spawn.x, spawn.z]];
  let reached = false;
  while (queue.length && !reached) {
    const [x, z] = queue.shift();
    if (Math.hypot(x - target.x, z - target.z) <= target.radius) {
      reached = true;
      break;
    }
    for (const [dx, dz] of [[cell, 0], [-cell, 0], [0, cell], [0, -cell]]) {
      const nx = x + dx, nz = z + dz;
      const key = Math.round((nx - spawn.x) / cell) + "," +
        Math.round((nz - spawn.z) / cell);
      if (seen.has(key)) continue;
      seen.add(key);
      if (!pointInPolygon(nx, nz, e.polygon)) continue;
      if (phys.clearance(nx, nz, floorY, AVATAR_HEIGHT,
          AVATAR_STEP_MAX, 0.5) < 0.42) continue;
      queue.push([nx, nz]);
    }
  }
  if (reached) pathOk++;
}
out.commerceBuilt = built;
out.commerceMax = cmax;
out.commercePathOk = pathOk;
out.commercePresenceOff = presenceOff;
out.commerceZones = [...zonesAll];
out.commerceSigns = [...signsAll];

// --- Presença: sem aceite não ativa; mensagem honesta.
let presence = core.initialPresence("comercio");
const directActivate = core.transitionPresence(presence, "registrar-aceite");
presence = core.transitionPresence(presence, "solicitar-aceite");
const pendingMsg = core.presenceMessage(presence);
presence = core.transitionPresence(presence, "registrar-aceite");
const activeNoCatalog = core.presenceMessage(presence);
const reparticao = core.initialPresence("reparticao");
out.presence = {
  directActivateState: directActivate.state,
  pendingMsg, activeState: presence.state, activeNoCatalog,
  reparticaoMsgs: ["informacao", "protocolo", "agendamento"]
    .map((f) => core.presenceMessage(reparticao, f)),
};

// --- P0 carro: rua larga x beco diagonal com parede.
const wall = (id, x0, z0, x1, z1) => ({
  id, name: null, kind: "yes", height: 6, base: 0,
  polygon: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]],
});
const carWorld = new CollisionWorld([
  wall(1, -40, 7, 40, 20), wall(2, -40, -20, 40, -7),
  wall(3, 46, -20, 60, 20),
], []);
const carPose = findSafeCarSpawn(carWorld, [
  { ax: -35, az: 0, bx: 35, bz: 0, half: 3.6 },
  { ax: 30, az: -14, bx: 44, bz: 12, half: 2.2 },
], 8, 3, 0, 0);
out.carPose = carPose && {
  x: carPose.x, z: carPose.z, yaw: carPose.yaw, safe: carPose.safe,
  footprint: carPose.footprintClearance,
  drive: carPose.driveClearance, forward: carPose.forwardClearance,
  exitSafe: carPose.exit.safe,
  angleToStreet: Math.abs(Math.cos(carPose.yaw)),
};

// --- P0 luz: continuidade da paleta + noite legível.
let maxLightStep = 0, maxExposureStep = 0;
let prev = daylightPaletteProbe(-18);
for (let e = -17.75; e <= 35; e += 0.25) {
  const cur = daylightPaletteProbe(e);
  maxLightStep = Math.max(maxLightStep,
    Math.abs(cur.lightIntensity - prev.lightIntensity));
  maxExposureStep = Math.max(maxExposureStep,
    Math.abs(cur.exposure - prev.exposure));
  prev = cur;
}
const night = daylightPaletteProbe(-18);
let maxNightStep = 0, prevNight = null;
for (let minute = 0; minute <= 240; minute += 0.1) {
  const st = daylightState(16 + minute / 60, new Date(2026, 11, 26));
  if (prevNight !== null) {
    maxNightStep = Math.max(maxNightStep,
      Math.abs(st.night - prevNight));
  }
  prevNight = st.night;
}
out.daylight = { maxLightStep, maxExposureStep, night, maxNightStep };

// --- P1 câmera Ombro.
out.shoulder = [0.55, 1.5, 2.5, 3.8].map((d) => ({
  dist: d, ...core.shoulderCameraFrame(d),
}));
console.log(JSON.stringify(out));
"""


def run_sim():
    with tempfile.TemporaryDirectory() as tmp:
        entry = Path(tmp) / "entry.ts"
        entry.write_text(ENTRY.replace("./src/", f"{ROOT}/src/"),
                         encoding="utf-8")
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


print("== P3/P4 nos dados locais do eixo ==")
m = run_sim()
print(json.dumps({k: m[k] for k in
                  ["byClass", "maxTris", "signatures", "invasionKinds", "shore",
                   "synthShore", "commerceByType", "commerceBuilt",
                   "commerceMax", "carPose", "daylight", "shoulder"]},
                 indent=1, ensure_ascii=False))
caps = m["caps"]
for cls, cap in [("casa", caps["casaTris"]),
                 ("conjunto", caps["conjuntoTris"]),
                 ("torre", caps["torreTris"])]:
    row = m["byClass"].get(cls, {"n": 0, "withPieces": 0})
    check(row["n"] > 0 and row["withPieces"] > row["n"] * 0.5,
          f"{cls}: {row['withPieces']}/{row['n']} com peças Refino 16")
    check(m["maxTris"].get(cls, 0) <= cap,
          f"{cls}: máx {m['maxTris'].get(cls, 0)} tris (teto {cap})")
check(m["invasion"] == 0,
      f"nenhuma peça invadindo calçada/pista (invasões={m['invasion']})")
check(m["roofOutside"] == 0,
      f"peça de topo dentro da planta (fora={m['roofOutside']})")
check(m["signatures"]["distinct"] >= 12 and
      m["signatures"]["maxShare"] < 0.45,
      f"variação sem clone: {m['signatures']['distinct']} assinaturas, "
      f"maior fatia {m['signatures']['maxShare']:.1%} das casas")

print("== Orla/rio/mangue ==")
check(m["shore"]["tris"] <= caps["shoreTris"] and
      m["shore"]["pieces"] > 0,
      f"eixo: {m['shore']['pieces']} peças, {m['shore']['tris']} tris "
      f"(teto {caps['shoreTris']}), áreas {m['shore']['areasSeen']}")
check(m["shore"]["counts"].get("espuma-margem", 0) > 0 and
      m["shore"]["counts"].get("margem-lama", 0) > 0,
      f"espuma+lama de margem no rio/canal: {m['shore']['counts']}")
for kind in ["areia-molhada", "espuma-praia", "mangue-raiz",
             "canal-lama", "barco-casco", "banco-margem"]:
    check(m["synthShore"]["counts"].get(kind, 0) > 0,
          f"sintético praia/mangue/água larga: {kind}="
          f"{m['synthShore']['counts'].get(kind, 0)}")
check(m["synthShore"]["tris"] <= caps["shoreTris"],
      f"sintético orla dentro do teto: {m['synthShore']['tris']} tris")

print("== Interior comercial + presença ==")
# Refino 19: categoria OSM marketplace virou enterable
# (Mercado da Ribeira/Encruzilhada): 234 -> 235 no eixo.
check(m["enterables"] == 235 and m["publicEligible"] == 55,
      f"regressão Refino 15: {m['enterables']} enterables, "
      f"{m['publicEligible']} públicos elegíveis")
total_eligible = sum(r["eligible"]
                     for r in m["commerceByType"].values())
check(m["commerceBuilt"] == total_eligible and total_eligible >= 20,
      f"comerciais elegíveis construídos: {m['commerceBuilt']} "
      f"({m['commerceByType']})")
check(m["commerceMax"]["triangles"] <= caps["commerceTriangles"] and
      m["commerceMax"]["draws"] <= caps["commerceDraws"] and
      m["commerceMax"]["colliders"] <= caps["commerceColliders"] and
      m["commerceMax"]["npcs"] <= caps["commerceNpcs"],
      f"tetos comerciais medidos: {m['commerceMax']} (tetos {caps})")
check(m["commercePathOk"] == m["commerceBuilt"],
      f"circulação spawn→balcão livre em "
      f"{m['commercePathOk']}/{m['commerceBuilt']}")
check(m["commercePresenceOff"] == m["commerceBuilt"],
      "presença nasce desativada, sem aceite/catálogo, em todos")
for zone in ["balcao", "caixa-desativado", "espera", "corredor"]:
    check(zone in m["commerceZones"], f"zona comercial: {zone}")
for sign in ["Caixa desativado", "Atendimento", "Saída"]:
    check(sign in m["commerceSigns"], f"placa genérica: {sign}")
p = m["presence"]
check(p["directActivateState"] == "desativado",
      "sem solicitar+registrar aceite, não ativa")
check("desativada" in p["pendingMsg"] and
      "Sem catálogo" in p["pendingMsg"],
      f"mensagem sem aceite honesta: {p['pendingMsg'][:80]}…")
check(p["activeState"] == "ativado" and
      "catálogo ainda não" in p["activeNoCatalog"],
      "ativado com aceite mas sem catálogo fornecido não vende")
check(all("demonstrativ" in msg and "sem vínculo oficial" in msg
          for msg in p["reparticaoMsgs"]),
      "repartição: fluxo demonstrativo sem vínculo oficial")

print("== P0/P1 preview 9+10 ==")
car = m["carPose"]
check(car and car["safe"] and car["drive"] >= 0.22 and
      car["forward"] >= 0.3 and car["exitSafe"],
      f"carro alinhado com corredor frente/ré: {car}")
check(car and car["angleToStreet"] < 0.05,
      "yaw do carro paralelo à via (não diagonal)")
d = m["daylight"]
check(d["maxLightStep"] < 0.09 and d["maxExposureStep"] < 0.01,
      f"paleta contínua: degrau máx {d['maxLightStep']:.3f} "
      f"intensidade/0,25° de elevação")
check(d["night"]["hemiIntensity"] >= 0.4 and
      d["night"]["exposure"] >= 1.05 and
      d["night"]["lightIntensity"] >= 0.7,
      f"piso noturno legível: {d['night']}")
check(d["maxNightStep"] < 0.01,
      f"transição 16h→20h sem salto (Δnight/6s máx "
      f"{d['maxNightStep']:.3f})")
sh = m["shoulder"]
check(sh[0]["offset"] < sh[-1]["offset"] and
      sh[0]["lookBlend"] == 0 and sh[-1]["lookBlend"] > 0.6,
      f"Ombro mantém avatar: offset/olhar por distância {sh}")

print("== Integração/regressão ==")
for token in ["planBuilding16", "addRefino16", "refino16Stats"]:
    check(token in src["buildings.ts"], f"buildings integra: {token}")
for token in ["buildShore16", "presenceMessage", "shoulderCameraFrame",
              "findSafeCarSpawn", "commerceInteriorCounts",
              "startDaylightTransition", "backgroundBuildQueue",
              "Entorno carregando em segundo plano"]:
    check(token in src["main.ts"], f"main integra: {token}")
for token in ["assessCommerceInterior", "buildCommerceInterior",
              "commerceInterior"]:
    check(token in src["gameplay.ts"], f"gameplay integra: {token}")
for token in ["initialPresence", "presencePoint"]:
    check(token in src["public-interior.ts"],
          f"repartição presença: {token}")
for token in ["shoreProximity", "windExposure"]:
    check(token in src["ambience.ts"], f"ambience orla/vento: {token}")
for token in ["telha", "esquadria", "terreno", "paralelepipedo"]:
    check(token in src["materials.ts"], f"PBR preset adotado: {token}")
check("place.name" not in src["commerce-interior.ts"] and
      "price" not in src["commerce-interior.ts"].lower(),
      "interior comercial sem nome de estabelecimento/preço")
check("stepCharacter" in src["main.ts"] and
      "avenuePairAt" in src["main.ts"] and
      "landmarkPlanner" in src["main.ts"],
      "física/avenidas/marcos preservados")

if fails:
    print("FALHAS:", fails)
    sys.exit(1)
print("OK")
