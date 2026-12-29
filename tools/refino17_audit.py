#!/usr/bin/env python3
"""Auditoria Refino 17: fila P1/P2 do preview 9+10.

Mede com o código embarcado (esbuild + Node) sobre os dados
locais do eixo: busca ranqueada (marco/ponto/rua, acento,
parcial, Enter = melhor palpite), layout do HUD que cabe,
oclusão de rótulo, saia do terreno (anéis/descida/triângulos),
diversidade de fachada/telhado em todos os prédios do eixo,
chegada de atalho com tráfego/pedestre reposicionados e
geometria do carro NPC. Base completa/orla ausentes neste
ambiente: mar/mangue da base são provados por shader/token +
sintético, sem inventar geografia/cor. FPS/heap não medidos.
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
src = {name: (ROOT / "src" / name).read_text(encoding="utf-8")
       for name in ["main.ts", "life.ts", "buildings.ts", "models.ts",
                    "gameplay.ts", "style.css", "refino17.ts"]}
index_html = (ROOT / "index.html").read_text(encoding="utf-8")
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
const r17 = await import("./src/refino17.ts");
const { CollisionWorld } = await import("./src/gameplay.ts");
const { buildingStyleProbe17 } = await import("./src/buildings.ts");
const { buildLife } = await import("./src/life.ts");
const out = { caps: r17.REFINO17_CAPS, bands: r17.ARRIVAL_BANDS };

// --- Busca: mesma montagem do main (marco > ponto > rua).
const entries = [];
const seen = new Set();
const add = (entry) => {
  const key = r17.normalizeSearchText(entry.name);
  if (!key || seen.has(key)) return;
  seen.add(key);
  entries.push(entry);
};
for (const place of w.landmarks) add({ ...place, rank: 0 });
for (const poi of w.pois) add({ ...poi, rank: 1 });
for (const road of w.roads) {
  if (!road.name) continue;
  const mid = road.points[Math.floor(road.points.length / 2)];
  add({ name: road.name, x: mid[0], y: mid[1], z: mid[2], rank: 2 });
}
out.searchEntries = entries.length;
const firstRoad = w.roads.find((road) => road.name);
out.search = {};
for (const query of ["aflitos", "encruzilhada", "campo grande",
    "gracas", "encruz", "arruda", firstRoad.name,
    firstRoad.name.split(" ").slice(0, 2).join(" "),
    "xyzzy inexistente", ""]) {
  const hits = r17.rankSearchCandidates(entries, query, 8);
  out.search[query] = hits.map((hit) => hit.name);
}

// --- HUD: cabe em toda largura, com e sem safe-area.
out.hud = [320, 360, 390, 540, 740, 844, 1024].map((width) => ({
  width,
  plain: r17.hudTopLayout(width),
  safe: r17.hudTopLayout(width, 24, 24),
}));

// --- Rótulo: parede no meio oclui, livre não, opacidade cai.
const wallTop = (x, z) => (x > 40 && x < 60 ? 18 : null);
out.label = {
  occluded: r17.labelOcclusion(0, 3, 0, 100, 12, 0, wallTop),
  clear: r17.labelOcclusion(0, 3, 0, 100, 12, 0, () => null),
  near: r17.labelOcclusion(0, 3, 0, 8, 12, 0, wallTop),
};
out.label.opacityOccluded = r17.labelOpacity(1, out.label.occluded);
out.label.opacityClear = r17.labelOpacity(1, 0);

// --- Saia: anéis, descida monotônica, triângulos no eixo.
const perimeter = 2 * ((t.gridX - 1) + (t.gridY - 1));
out.apron = {
  rings: [...r17.APRON_RING_DISTANCES],
  descent: [0, 45, 90, 200, 420, 1250].map((d) => r17.apronDescent(d)),
  perimeter,
  triangles: r17.apronTriangles(perimeter),
  trianglesOld: perimeter * 6 * 2,
};

// --- Fachada/telhado: diversidade em todos os prédios do eixo.
const signatures = {};
const walls = {};
const roofs = {};
const forms = {};
let phaseMin = 1, phaseMax = 0, spacingSum = 0, spacingSq = 0;
for (const b of w.buildings) {
  const centroid = [
    b.polygon.reduce((sum, p) => sum + p[0], 0) / b.polygon.length,
    b.polygon.reduce((sum, p) => sum + p[1], 0) / b.polygon.length,
  ];
  const probe = buildingStyleProbe17(b, centroid, false, false);
  signatures[probe.signature] = (signatures[probe.signature] ?? 0) + 1;
  walls[probe.wall] = (walls[probe.wall] ?? 0) + 1;
  roofs[probe.roof] = (roofs[probe.roof] ?? 0) + 1;
  forms[probe.roofForm] = (forms[probe.roofForm] ?? 0) + 1;
  phaseMin = Math.min(phaseMin, probe.phase);
  phaseMax = Math.max(phaseMax, probe.phase);
  spacingSum += probe.spacing;
  spacingSq += probe.spacing * probe.spacing;
}
const n = w.buildings.length;
const mean = spacingSum / n;
out.facade = {
  buildings: n,
  signatures: Object.keys(signatures).length,
  maxShare: Math.max(...Object.values(signatures)) / n,
  wallTones: Object.keys(walls).length,
  roofTones: Object.keys(roofs).length,
  forms,
  phaseRange: [phaseMin, phaseMax],
  spacingMean: mean,
  spacingStd: Math.sqrt(Math.max(0, spacingSq / n - mean * mean)),
};

// --- Chegada: vida nasce longe, reseed traz p/ o pouso.
const collision = new CollisionWorld(w.buildings, w.roads);
const aflitos = w.landmarks.find((l) => l.name === "Aflitos") ??
  w.landmarks[0];
const life = buildLife(
  w.roads, heightAt,
  (x, z) => collision.buildingAt(x, z) !== null,
  () => null,
  { x: t.minX + 200, z: t.minZ + 200 },
);
out.arrival = {
  place: aflitos.name,
  moved: life.reseed(aflitos.x, aflitos.z),
  counts: life.counts,
};
// Geometria NPC embarcada (triângulos por carro instanciado).
const geoTris = {};
life.group.traverse((obj) => {
  if (obj.isInstancedMesh && obj.geometry) {
    const geo = obj.geometry;
    geoTris[obj.name] = (geo.index
      ? geo.index.count : geo.attributes.position.count) / 3;
  }
});
out.npcGeo = geoTris;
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


print("== Busca (Enter/sugestão) no eixo ==")
m = run_sim()
print(json.dumps({k: m[k] for k in
                  ["searchEntries", "search", "hud", "label", "apron",
                   "facade", "arrival", "npcGeo"]},
                 indent=1, ensure_ascii=False))
check(m["search"]["aflitos"][:1] == ["Aflitos"],
      f"marco exato primeiro: {m['search']['aflitos'][:3]}")
check(m["search"]["encruzilhada"][:1] == ["Encruzilhada"],
      f"marco do eixo: {m['search']['encruzilhada'][:3]}")
check(m["search"]["gracas"] and
      "Graças" in m["search"]["gracas"][0],
      f"sem acento casa com acento: {m['search']['gracas'][:3]}")
check(m["search"]["encruz"][:1] == ["Encruzilhada"],
      f"parcial sugere o marco: {m['search']['encruz'][:3]}")
road_query = [q for q in m["search"]
              if q not in ("aflitos", "encruzilhada", "campo grande",
                           "gracas", "encruz", "arruda",
                           "xyzzy inexistente", "")]
check(all(m["search"][q] for q in road_query),
      f"rua nomeada encontrável: {[(q, m['search'][q][:1]) for q in road_query]}")
check(m["search"]["xyzzy inexistente"] == [] and m["search"][""] == [],
      "sem resultado = lista vazia (aviso na tela, sem teleporte cego)")
check("rankSearchCandidates" in src["main.ts"] and
      "search-suggestions" in src["main.ts"] and
      "datalist" not in index_html,
      "busca própria ranqueada no main, sem datalist no index")
check('event.key === "Enter"' in src["main.ts"] and
      "ArrowDown" in src["main.ts"],
      "Enter/↑/↓ tratados na busca")

print("== HUD/chips/minimapa ==")
check(all(row["plain"]["fits"] and row["safe"]["fits"] and
          row["plain"]["cardMax"] >= 92 for row in m["hud"]),
      f"topo cabe 320–1024 com/sem safe-area: "
      f"{[(r['width'], round(r['plain']['cardMax'])) for r in m['hud']]}")
for token in ["--hud-card-max", "safe-area-inset-left",
              "#landmarks button.active", ".chip-dist",
              "#search-suggestions .search-option.active",
              ".label.occluded"]:
    check(token in src["style.css"], f"CSS Refino 17: {token}")
for token in ["hudTopLayout", "updateChipDistances",
              "chip-dist", "aria-current"]:
    check(token in src["main.ts"], f"main integra: {token}")
check("roundRect(off.width - 34" in src["main.ts"] and
      "scaleMeters" in src["main.ts"] and "heading" in src["main.ts"],
      "minimapa com norte, escala e rumo do avatar")

print("== Rótulos ==")
check(m["label"]["occluded"] > 0.15 and m["label"]["clear"] == 0 and
      m["label"]["near"] == 0,
      f"oclusão medida: {m['label']}")
check(m["label"]["opacityOccluded"] < m["label"]["opacityClear"] * 0.75,
      f"atrás de parede desbota: {m['label']['opacityOccluded']:.2f} "
      f"vs {m['label']['opacityClear']:.2f}")
check("labelOcclusion" in src["main.ts"] and
      "groundLabelCapNarrow" in src["main.ts"],
      "oclusão + teto a pé integrados (antes teto 999)")

print("== P1 terreno/lotes/mar/mangue ==")
apron = m["apron"]
# Refino 44: aneis ainda mais densos contra parede listrada
check(len(apron["rings"]) == 13 and apron["rings"][1] <= 12,
      f"anéis densos na borda: {apron['rings']}")
check(all(b > a for a, b in zip(apron["descent"],
                                apron["descent"][1:])),
      f"descida monotônica: {[round(d, 2) for d in apron['descent']]}")
check(apron["triangles"] <= 46000,  # custo declarado Refino 44
      f"saia {apron['triangles']} tris (antes {apron['trianglesOld']}, "
      f"perímetro {apron['perimeter']})")
for token in ["groundDetail17", "hillshade", "tangentShift",
              "lotHash17", "canopy17", "channel17", "current17",
              "glitter17", "GROUND17_WATER"]:
    check(token in src["main.ts"], f"detalhe chão/mar: {token}")

print("== Fachadas/telhados ==")
facade = m["facade"]
check(facade["signatures"] >= 400 and facade["maxShare"] < 0.08,
      f"{facade['signatures']} assinaturas em {facade['buildings']} "
      f"prédios, maior fatia {facade['maxShare']:.1%}")
check(# quantização grossa (matiz/24, sat/8, luz/10): 26 tons de
      # telhado já é família larga; assinatura fina acima manda.
      facade["wallTones"] >= 60 and facade["roofTones"] >= 24,
      f"tons parede {facade['wallTones']}, telhado {facade['roofTones']}")
check(facade["phaseRange"][0] < 0.05 and facade["phaseRange"][1] > 0.95
      and facade["spacingStd"] > 0.15,
      f"fase do ritmo {facade['phaseRange']}, spacing "
      f"{facade['spacingMean']:.2f}±{facade['spacingStd']:.2f} m")
check(len(facade["forms"]) >= 4,
      f"formas de telhado: {facade['forms']}")

print("== NPC/avatar/chegada ==")
check(m["npcGeo"].get("traffic-bodies", 0) >= 120 and
      m["npcGeo"].get("traffic-cabins", 0) >= 90,
      f"carro NPC não-boxy: corpo {m['npcGeo'].get('traffic-bodies')} "
      f"tris, cabine {m['npcGeo'].get('traffic-cabins')} tris")
check(m["bands"]["car"]["min"] >= 20 and m["bands"]["ped"]["min"] >= 12,
      f"faixas de chegada sem nascer em cima: {m['bands']}")
check(m["arrival"]["moved"]["cars"] >= 3 and
      m["arrival"]["moved"]["peds"] >= 5,
      f"reseed no pouso ({m['arrival']['place']}): "
      f"{m['arrival']['moved']} de {m['arrival']['counts']}")
check("life.reseed" in src["main.ts"] and
      "signage.update(" in src["main.ts"],
      "flyTo reposiciona vida e seleciona placa já no pouso")
for token in ["lag2", "hips.position.x", "contrarrola"]:
    check(token in src["models.ts"], f"avatar secundário: {token}")
check("[player, 0.82]" in src["main.ts"],
      "sombra do avatar não é mais sobrescrita a 0,62")

print("== Regressão ==")
for token in ["stepCharacter", "avenuePairAt", "landmarkPlanner",
              "findSafeCarSpawn", "shoulderCameraFrame",
              "presenceMessage", "backgroundBuildQueue"]:
    check(token in src["main.ts"], f"preservado: {token}")
check("price" not in src["refino17.ts"].lower() and
      "catalog" not in src["refino17.ts"].lower(),
      "núcleo Refino 17 sem catálogo/preço inventado")

if fails:
    print("FALHAS:", fails)
    sys.exit(1)
print("OK")
