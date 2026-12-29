#!/usr/bin/env python3
"""Auditoria Refino 15: interiores de repartições públicas.

Mede com o código embarcado (esbuild + Node) sobre os dados
locais do eixo: quantos POIs públicos associam a planta/porta por
tipo, quantos são elegíveis ao interior detalhado e por que os
demais são recusados, tetos de tris/draws/colisores/NPCs de todos
os interiores elegíveis construídos, circulação spawn→corredor
(BFS com a colisão real) e cenários sintéticos de
porta/divisória/balcão/saída. Base/orla ausentes neste ambiente:
contagens são só do eixo local. Nada de FPS/heap inventados.
Fonte OSM/PE3D local; interior é tipologia declarada, sem nome de
órgão/marca/logotipo.
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
src = {name: (ROOT / "src" / name).read_text(encoding="utf-8")
       for name in ["main.ts", "gameplay.ts", "physics.ts",
                    "public-interior.ts", "ambience.ts"]}
fails = []


def check(cond, msg):
    print(("OK  " if cond else "FAIL"), msg)
    if not cond:
        fails.append(msg)


ENTRY = r"""
import fs from "node:fs";
const ctxStub = () => ({
  createRadialGradient: () => ({ addColorStop: () => {} }),
  fillRect: () => {}, fillText: () => {},
  measureText: () => ({ width: 10 }),
  fillStyle: "", font: "", textAlign: "", textBaseline: "",
  strokeStyle: "", lineWidth: 1, setLineDash: () => {},
  beginPath: () => {}, moveTo: () => {}, lineTo: () => {},
  stroke: () => {}, clearRect: () => {}, save: () => {},
  restore: () => {}, translate: () => {}, rotate: () => {},
  bezierCurveTo: () => {}, closePath: () => {}, fill: () => {},
});
globalThis.document = {
  querySelector: () => null,
  body: { appendChild: () => {}, classList: { contains: () => false } },
  createElement: () => ({ width: 0, height: 0, getContext: ctxStub }),
};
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
const { CollisionWorld, buildEnterables, buildInterior, pointInPolygon } =
  await import("./src/gameplay.ts");
const { buildPublicInterior, assessPublicInterior, PUBLIC_INTERIOR_CAPS } =
  await import("./src/public-interior.ts");
const { doorPhysics, AVATAR_HEIGHT, AVATAR_STEP_MAX } =
  await import("./src/physics.ts");

const out = { caps: PUBLIC_INTERIOR_CAPS };
const cw = new CollisionWorld(w.buildings, w.roads);
const ents = buildEnterables(
  [...w.pois, ...w.landmarks.map((l) => ({ ...l, landmark: true }))],
  cw, w.roads, heightAt);
out.enterables = ents.length;
out.pois = w.pois.length;

const types = ["escola", "saude", "reparticao", "cultura"];
out.byType = {};
for (const ty of types) {
  const rows = ents.filter((e) => e.publicInterior?.type === ty);
  const reasons = {};
  for (const e of rows) {
    for (const r of e.publicInterior.reasons) {
      reasons[r] = (reasons[r] ?? 0) + 1;
    }
  }
  out.byType[ty] = {
    total: rows.length,
    eligible: rows.filter((e) => e.publicInterior.eligible).length,
    reasons,
  };
}

// Constrói TODOS os elegíveis do eixo e mede tetos + circulação.
let built = 0, pathOk = 0;
const max = { triangles: 0, draws: 0, colliders: 0, npcs: 0 };
let roomsMin = Infinity, coreSigns = 0, zonesAll = new Set();
let attendantMeshes = 0, lightsMax = 0;
for (const e of ents.filter((e) => e.publicInterior?.eligible)) {
  const g = buildInterior(e);
  const st = g.userData.publicInterior;
  built++;
  max.triangles = Math.max(max.triangles, st.triangles);
  max.draws = Math.max(max.draws, st.draws);
  max.colliders = Math.max(max.colliders, st.colliders);
  max.npcs = Math.max(max.npcs, st.npcs);
  roomsMin = Math.min(roomsMin, st.rooms);
  if (["Recepção", "Senha", "Saída"].every((s) => st.signs.includes(s))) {
    coreSigns++;
  }
  st.zones.forEach((z) => zonesAll.add(z));
  let meshes = 0, lights = 0;
  g.traverse((o) => {
    if (o.isMesh) meshes++;
    if (o.isPointLight) lights++;
  });
  attendantMeshes = Math.max(attendantMeshes, meshes - st.draws);
  lightsMax = Math.max(lightsMax, lights);
  // Circulação: BFS do spawn com a colisão real até o fundo do
  // corredor que a planta permite (raio da porta dentro do
  // footprint, layout contido a 23 m).
  const phys = g.userData.interiorPhysics;
  const floorY = g.userData.floorY;
  const spawn = g.userData.spawn;
  const ux = -e.outward[0], uz = -e.outward[1];
  const D = Math.min(e.publicInterior.depth, 23);
  let ray = 0;
  for (let u = 0.5; u < D; u += 0.25) {
    if (pointInPolygon(e.facade[0] + ux * u, e.facade[1] + uz * u,
        e.polygon)) ray = u;
    else break;
  }
  const cell = 0.4, seen = new Set(["0,0"]);
  const queue = [[spawn.x, spawn.z]];
  let maxU = 0, cells = 0;
  while (queue.length) {
    const [x, z] = queue.shift();
    cells++;
    maxU = Math.max(maxU, (x - e.facade[0]) * ux + (z - e.facade[1]) * uz);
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
  if (maxU >= Math.min(ray, D) - 1.2 && cells > 40) pathOk++;
}
out.built = built;
out.max = max;
out.roomsMin = roomsMin;
out.coreSigns = coreSigns;
out.zones = [...zonesAll];
out.pathOk = pathOk;
out.attendantMeshes = attendantMeshes;
out.lightsMax = lightsMax;

// --- Sintético: planta retangular 18x12 m, porta no meio da frente
// (fachada em z=0, exterior -z, interior +z). Cada tipologia.
out.synthetic = {};
for (const ty of types) {
  const polygon = [[-9, 0], [9, 0], [9, 18], [-9, 18]];
  const physics = doorPhysics(0.16, 0.0, true);
  const assessment = assessPublicInterior({
    place: { category: ty === "escola" ? "school"
      : ty === "saude" ? "clinic"
      : ty === "reparticao" ? "government" : "library", x: 0, z: 9 },
    polygon, facade: [0, 0], outward: [0, -1],
    roadDistance: 6, roadFacing: 1, physics,
  });
  const g = buildPublicInterior({
    type: ty, polygon, base: 0, height: 4.2,
    facade: [0, 0], outward: [0, -1], physics, seed: 42,
  });
  const phys = g.userData.interiorPhysics;
  const floorY = g.userData.floorY;
  const spawn = g.userData.spawn;
  const resolve = (x, z, px, pz) => {
    const pos = { x, z };
    const c = phys.resolveSwept(pos, px, pz, 0.45, floorY,
      AVATAR_HEIGHT, AVATAR_STEP_MAX);
    return { x: pos.x, z: pos.z, hit: c.hit };
  };
  out.synthetic[ty] = {
    eligible: assessment.eligible,
    stats: g.userData.publicInterior,
    spawn,
    spawnClearance: phys.clearance(spawn.x, spawn.z, floorY,
      AVATAR_HEIGHT, AVATAR_STEP_MAX, 2),
    // Corredor livre da porta ao fundo (amostras a cada 1 m).
    corridorMinClearance: Math.min(...Array.from({ length: 15 },
      (_, i) => phys.clearance(0, 1.5 + i, floorY,
        AVATAR_HEIGHT, AVATAR_STEP_MAX, 2))),
    // Divisória lateral sólida: atravessar em z=8 de x=0 p/ x=3
    // (fora do vão) tem de parar antes da parede (x=1,05).
    partition: resolve(3, 8, 0, 8),
    // Vão de porta da sala: em z do centro da 1ª sala passa.
    doorGap: resolve(2.2, 6.9, 0, 6.9),
    // Balcão sólido: empurrar contra o balcão lateral não atravessa.
    counter: resolve(-2.4, 4.7, -2.4, 2.4),
    // Câmera: segmento foco->atrás da divisória é bloqueado;
    // ao longo do corredor, livre.
    cameraBlocked: phys.segmentBlocked(0, 8, 3, 8, floorY,
      AVATAR_HEIGHT, AVATAR_STEP_MAX, 0.2),
    cameraCorridorFree: !phys.segmentBlocked(0, 2, 0, 12, floorY,
      AVATAR_HEIGHT, AVATAR_STEP_MAX, 0.2),
  };
}

// Recusas honestas: sem categoria pública, planta pequena, POI
// longe da planta, soleira alta — nada de interior inventado.
out.refusals = {
  private: assessPublicInterior({
    place: { category: "pharmacy", x: 0, z: 9 },
    polygon: [[-9, 0], [9, 0], [9, 18], [-9, 18]],
    facade: [0, 0], outward: [0, -1],
    roadDistance: 6, roadFacing: 1, physics: doorPhysics(0.16, 0, true),
  }),
  small: assessPublicInterior({
    place: { category: "school", x: 0, z: 2 },
    polygon: [[-2, 0], [2, 0], [2, 4], [-2, 4]],
    facade: [0, 0], outward: [0, -1],
    roadDistance: 6, roadFacing: 1, physics: doorPhysics(0.16, 0, true),
  })?.reasons,
  farPoi: assessPublicInterior({
    place: { category: "hospital", x: 40, z: 9 },
    polygon: [[-9, 0], [9, 0], [9, 18], [-9, 18]],
    facade: [0, 0], outward: [0, -1],
    roadDistance: 6, roadFacing: 1, physics: doorPhysics(0.16, 0, true),
  })?.reasons,
  highStep: assessPublicInterior({
    place: { category: "government", x: 0, z: 9 },
    polygon: [[-9, 0], [9, 0], [9, 18], [-9, 18]],
    facade: [0, 0], outward: [0, -1],
    roadDistance: 6, roadFacing: 1,
    physics: doorPhysics(1.2, 0, true),
  })?.reasons,
};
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
            capture_output=True, text=True, timeout=180)
        if proc.returncode != 0:
            print(proc.stdout)
            print(proc.stderr, file=sys.stderr)
            raise SystemExit(1)
        return json.loads(proc.stdout.strip().splitlines()[-1])


print("== Dados locais do eixo (código embarcado) ==")
m = run_sim()
print(json.dumps({k: m[k] for k in
                  ["enterables", "pois", "byType", "built", "max",
                   "roomsMin", "coreSigns", "zones", "pathOk",
                   "attendantMeshes", "lightsMax"]},
                 indent=1, ensure_ascii=False))
# Refino 19: categoria OSM marketplace virou enterable
# (Mercado da Ribeira/Encruzilhada): 234 -> 235 no eixo.
check(m["enterables"] == 235 and m["pois"] == 524,
      f"enterables={m['enterables']} de {m['pois']} POIs do eixo")
expected = {"escola": (32, 19), "saude": (25, 23),
            "reparticao": (11, 10), "cultura": (5, 3)}
for ty, (total, eligible) in expected.items():
    row = m["byType"][ty]
    check(row["total"] == total and row["eligible"] == eligible,
          f"{ty}: {eligible}/{total} elegíveis ao detalhe "
          f"(recusas {row['reasons']})")
check(m["built"] == 55, f"interiores construídos medidos: {m['built']}")
caps = m["caps"]
check(m["max"]["triangles"] <= caps["triangles"]
      and m["max"]["draws"] <= caps["draws"]
      and m["max"]["colliders"] <= caps["colliders"]
      and m["max"]["npcs"] <= caps["npcs"],
      f"tetos medidos: máx {m['max']['triangles']} tris, "
      f"{m['max']['draws']} draws do interior, "
      f"{m['max']['colliders']} colisores, {m['max']['npcs']} NPCs "
      f"(tetos {caps})")
check(m["lightsMax"] <= caps["lights"],
      f"luzes por interior: máx {m['lightsMax']}")
check(m["roomsMin"] >= 1,
      f"toda planta elegível tem ≥1 sala mobiliada (mín {m['roomsMin']})")
check(m["coreSigns"] == m["built"],
      f"placas Recepção/Senha/Saída em {m['coreSigns']}/{m['built']}")
for zone in ["recepcao", "espera", "corredor", "senha", "salas",
             "banheiros", "copa", "arquivo", "extintor"]:
    check(zone in m["zones"], f"zona presente no conjunto: {zone}")
check(m["pathOk"] == m["built"],
      f"circulação spawn→fundo do corredor livre em "
      f"{m['pathOk']}/{m['built']} (BFS com colisão real)")

print("== Sintético por tipologia (planta 18x12 m) ==")
for ty, row in m["synthetic"].items():
    st = row["stats"]
    check(row["eligible"] and st["rooms"] >= 2
          and st["npcs"] >= 2 and st["triangles"] <= caps["triangles"],
          f"{ty}: salas={st['rooms']} npcs={st['npcs']} "
          f"tris={st['triangles']} zonas={st['zones']}")
    check(row["spawnClearance"] >= 0.45
          and row["corridorMinClearance"] >= 0.85,
          f"{ty}: spawn livre ({row['spawnClearance']:.2f} m), "
          f"corredor folga mín {row['corridorMinClearance']:.2f} m")
    check(row["partition"]["x"] < 0.75,
          f"{ty}: divisória sólida para em x={row['partition']['x']:.2f} "
          "(sem atravessar parede)")
    check(row["doorGap"]["x"] > 1.6,
          f"{ty}: vão de porta da sala passa (x={row['doorGap']['x']:.2f})")
    check(row["counter"]["z"] < 4.4,
          f"{ty}: balcão sólido para em z={row['counter']['z']:.2f}")
    check(row["cameraBlocked"] and row["cameraCorridorFree"],
          f"{ty}: câmera bloqueada pela divisória, livre no corredor")

r = m["refusals"]
check(r["private"] is None,
      "farmácia (privado) não vira repartição pública")
check("planta<60m2" in r["small"],
      f"planta pequena recusada: {r['small']}")
check("poi-sem-planta-forte" in r["farPoi"],
      f"POI longe da planta recusado: {r['farPoi']}")
check("soleira-nao-transponivel" in r["highStep"],
      f"soleira alta recusada: {r['highStep']}")

print("== Integração (main/gameplay/ambience) ==")
for token in ["assessPublicInterior", "buildPublicInterior",
              "publicInterior", "kindergarten", "doctors"]:
    check(token in src["gameplay.ts"], f"gameplay integra: {token}")
for token in ["interiorPhysics", "resolveInteriorFurniture",
              "publicInteriors", "Retorno seguro",
              "segmentBlocked", "interior: inside"]:
    check(token in src["main.ts"], f"main integra: {token}")
for token in ["interior?: boolean", "queueChime", "indoor"]:
    check(token in src["ambience.ts"], f"ambience interior: {token}")
for token in ["PUBLIC_INTERIOR_CAPS", "Recepção", "Banheiros",
              "Saída", "tipologia"]:
    check(token in src["public-interior.ts"],
          f"public-interior: {token}")
check("createSign(e.place.name)" in src["gameplay.ts"]
      and "place.name" not in src["public-interior.ts"],
      "interior detalhado sem nome de órgão/marca (placa genérica)")
check("backgroundBuildQueue" in src["main.ts"]
      and "Entorno carregando em segundo plano" in src["main.ts"],
      "carregamento cedo/banner finito preservados (Refino 11)")
check("stepCharacter" in src["main.ts"]
      and "physicsBlocked" in src["main.ts"],
      "física do Refino 14 preservada")

if fails:
    print("FALHAS:", fails)
    sys.exit(1)
print("OK")
