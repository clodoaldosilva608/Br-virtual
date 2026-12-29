#!/usr/bin/env python3
"""Refino 46: pouso provado nos 45 atalhos sobre dados reais
(OSM/PE3D locais) + núcleo/marcos. Sem FPS de aparelho."""
import json, math, subprocess, sys, tempfile
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
files = ["olinda-sitio-historico.json", "olinda-orla-salgadinho.json",
         "recife-eixo-encruzilhada-arruda.json"]
world = {"buildings": [], "roads": [], "areas": [], "pois": [],
         "landmarks": []}
seen = set()
for f in files:
    d = json.loads((ROOT / "public/data" / f).read_text())
    for k in world:
        for x in d[k]:
            key = (k, x.get("id"), x.get("name"),
                   round(x.get("x", 0), 1), round(x.get("z", 0), 1))
            if key in seen and k in ("pois", "landmarks"):
                continue
            seen.add(key); world[k].append(x)
# grade de prédios/áreas p/ veto rápido
def grid(items, cell=60):
    g = {}
    for it in items:
        xs = [p[0] for p in it["polygon"]]; zs = [p[1] for p in it["polygon"]]
        it["_bb"] = (min(xs), min(zs), max(xs), max(zs))
        for cx in range(int(min(xs)//cell), int(max(xs)//cell)+1):
            for cz in range(int(min(zs)//cell), int(max(zs)//cell)+1):
                g.setdefault((cx, cz), []).append(it)
    return g
BG = grid(world["buildings"]); AG = grid(
    [a for a in world["areas"] if a["kind"] not in ("beach", "water")])
def in_poly(x, z, poly):
    inside = False; j = len(poly) - 1
    for i in range(len(poly)):
        xi, zi = poly[i]; xj, zj = poly[j]
        if (zi > z) != (zj > z) and x < (xj-xi)*(z-zi)/(zj-zi)+xi:
            inside = not inside
        j = i
    return inside
def hit(g, x, z):
    for it in g.get((int(x//60), int(z//60)), []):
        bb = it["_bb"]
        if bb[0] <= x <= bb[2] and bb[1] <= z <= bb[3] and \
                in_poly(x, z, it["polygon"]):
            return True
    return False
PED = {"footway", "path", "steps", "pedestrian", "cycleway"}
MAJOR = {"primary", "primary_link", "secondary", "secondary_link",
         "tertiary", "trunk", "trunk_link", "busway"}
segs = []
for r in world["roads"]:
    half = r["width"] / 2
    walk = 0 if r["kind"] in PED or r["kind"] == "service" else \
        2.3 if r["kind"] in MAJOR else 1.5
    pts = r["points"]
    for i in range(len(pts) - 1):
        segs.append((pts[i][0], pts[i][2], pts[i+1][0], pts[i+1][2],
                     half, walk, r["kind"] in PED, bool(r.get("name"))))
def clearance(x, z):
    if hit(BG, x, z): return 0
    for r in (1.2, 2.2, 3.2):
        for i in range(8):
            a = i / 8 * math.pi * 2
            if hit(BG, x + math.cos(a)*r, z + math.sin(a)*r):
                return r - 0.6
    return 3.2
def road_center(x, z):
    best, half = 1e9, 0
    for ax, az, bx, bz, h, w, ped, named in segs:
        if ped: continue
        dx, dz = bx-ax, bz-az; l2 = dx*dx+dz*dz or 1
        t = max(0, min(1, ((x-ax)*dx+(z-az)*dz)/l2))
        d = math.hypot(x-ax-dx*t, z-az-dz*t)
        if d < best: best, half = d, h
    return best, half
landmarks = {}
for l in world["landmarks"]:
    landmarks.setdefault(l["name"], l)
results = {}
for name, place in sorted(landmarks.items()):
    x, z = place["x"], place["z"]; best = None
    for ax, az, bx, bz, half, walk, ped, named in segs:
        dx, dz = bx-ax, bz-az; l2 = dx*dx+dz*dz
        if l2 < 9: continue
        length = math.sqrt(l2); ux, uz = dx/length, dz/length
        nx, nz = -uz, ux
        t0 = max(0, min(1, ((x-ax)*dx+(z-az)*dz)/l2))
        if math.hypot(x-ax-dx*t0, z-az-dz*t0) > 300: continue
        offsets = [0] if ped else [
            s*(half+min(e, max(0.55, walk-0.2)))
            for s in (1, -1) for e in (0.65, 1.05)]
        for along in (0, -9, 9, -18, 18, -30, 30):
            t = max(0, min(1, t0+along/length))
            px, pz = ax+dx*t, az+dz*t
            for off in offsets:
                cx, cz = px+nx*off, pz+nz*off
                if hit(BG, cx, cz) or hit(AG, cx, cz): continue
                if clearance(cx, cz) < 1.15: continue
                # meio da via: eixo do próprio segmento
                if not ped and abs(off) < half - 0.25: continue
                dist = math.hypot(cx-x, cz-z)
                score = 100 - min(70, dist*0.55) + (8 if named else 0)
                if not best or score > best[0]:
                    best = (score, cx, cz, dist)
    if not best:  # praia provada por área beach OSM
        for a in world["areas"]:
            if a["kind"] != "beach":
                continue
            for gx in range(-120, 121, 4):
                for gz in range(-120, 121, 4):
                    cx, cz = x+gx, z+gz
                    if in_poly(cx, cz, a["polygon"]) and \
                            not hit(BG, cx, cz) and clearance(cx, cz) >= 1.15:
                        dist = math.hypot(gx, gz)
                        if not best or dist < best[3]:
                            best = (100-dist, cx, cz, dist)
    results[name] = best
fails = []; checks = 0
def check(c, msg):
    global checks; checks += 1
    print(("OK  " if c else "FAIL"), msg)
    if not c: fails.append(msg)
check(len(landmarks) == 45, f"45 atalhos reais ({len(landmarks)})")
bad = [n for n, b in results.items() if not b]
check(not bad, f"todos com pouso provado; sem pouso: {bad}")
for n in ("Sítio Novo", "Graças", "Jardim Brasil", "Torreão",
          "Água Fria", "Quatro Cantos", "Salgadinho", "Guadalupe",
          "Prefeitura de Olinda", "Porto da Madeira", "Varadouro",
          "Praia dos Milagres", "Mercado da Ribeira"):
    b = results.get(n)
    check(bool(b) and not hit(BG, b[1], b[2]) and not hit(AG, b[1], b[2]),
          f"{n}: pouso fora de planta/lote ({round(b[3]) if b else '-'} m)")
ENTRY = '''
import fs from "node:fs";
const r = await import(process.argv[2] + "/src/refino46.ts");
const main = fs.readFileSync(process.argv[2] + "/src/main.ts", "utf8");
const world = {pois:[],landmarks:[],buildings:[],areas:[]};
for (const f of ["olinda-sitio-historico.json","olinda-orla-salgadinho.json","recife-eixo-encruzilhada-arruda.json"]) {
  const d = JSON.parse(fs.readFileSync(process.argv[2]+"/public/data/"+f,"utf8"));
  for (const k of Object.keys(world)) world[k].push(...d[k]);
}
const marks = r.buildLandmarks46(world, () => 2) // Refino 48: orla só acima da água;
console.log(JSON.stringify({
  veto: r.landingVerdict46({paved:true,inBuilding:true,inLotOrGreen:false,roadCenterDistM:9,roadHalfM:3,clearanceM:3,distToPlaceM:5,namedRoad:true,walkM:2}),
  ok: r.landingVerdict46({paved:true,inBuilding:false,inLotOrGreen:false,roadCenterDistM:4,roadHalfM:3,clearanceM:3,distToPlaceM:5,namedRoad:true,walkM:2}),
  alias: r.searchAlias46("Convento São Bento"),
  label: r.interactLabel46({doorName:"Mercado da Ribeira",doorDistM:3,carDistM:7,nearCar:true}),
  marks: marks.userData.refino46, north: r.NORTH_GAP46,
  src: { landing: main.includes("landingVerdict47({"),
    door: main.includes("porta-entrar-acionavel48"),
    alias: main.includes("searchAlias46(poi.name)"),
    label: main.includes("interactLabel47({"),
    marks: main.includes("buildLandmarks46(world, heightAt)"),
    exit: main.includes("[2.6, 3.4, 4.2, 5.2]"),
    speed: main.includes('carCam === "interior" ? "none"') },
}));
'''
with tempfile.TemporaryDirectory() as td:
    e = Path(td)/"e.ts"; b = Path(td)/"b.mjs"; e.write_text(ENTRY)
    subprocess.run([str(ROOT/"node_modules/.bin/esbuild"), str(e),
                    "--bundle", "--platform=node", "--format=esm",
                    f"--outfile={b}"], check=True,
                   capture_output=True, text=True)
    m = json.loads(subprocess.run(["node", str(b), str(ROOT)],
                   check=True, capture_output=True, text=True).stdout)
check(not m["veto"]["accept"] and m["ok"]["accept"], "veto planta / aceita calçada")
check("São Bento" in m["alias"], "alias São Bento provado")
check(m["label"]["target"] == "porta", "Entrar mira porta, não carro")
built = m["marks"]["built"]
for k in ("alto-da-se", "sao-bento", "sao-francisco",
          "mercado-ribeira", "mercado-encruzilhada", "varadouro-casaroes-genericos"):
    check(k in built, f"marco construído: {k}")
check(any(k.startswith("orla-beach-osm") for k in built), "orla só beach OSM")
check(len(m["north"]) == 5, "norte lacuna declarada (5 bairros)")
for k, v in m["src"].items():
    check(v is True, f"runtime ligado: {k}")
print(f"\n{checks} checagens, {len(fails)} falhas")
sys.exit(1 if fails else 0)
