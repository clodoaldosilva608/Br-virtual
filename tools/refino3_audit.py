#!/usr/bin/env python3
"""Refino 3 — auditoria poligono por poligono (camadas do mundo).

Mede sobre os dados que o jogo carrega (OSM + derivados nDSM PE3D +
terreno 4.1), sem rede: terreno/mar/praia, areas por tipo (incl. as
que o runtime nao desenhava), vias por classe e material atribuido,
predios OSM x derivados (altura forcada, cor de telhado medida,
fachada detalhada x chapada), marcos/rotulos e contagens por bairro.
Uso: python3 tools/refino3_audit.py [--json saida.json]
Coordenadas em metros locais (origem -8.014,-34.8525; z sul).
"""
import json, math, sys
from collections import Counter, defaultdict

ROOT = __file__.rsplit("/tools/", 1)[0]

def load(p):
    with open(f"{ROOT}/{p}", encoding="utf-8") as f:
        return json.load(f)

sitio = load("public/data/olinda-sitio-historico.json")
orla = load("public/data/olinda-orla-salgadinho.json")
t = load("public/data/terrain-4-1.json")
derived = []
for i in range(1, 5):
    derived += load(f"public/data/derivados-refino1-{i}.json")["buildings"]

bids = {b["id"] for b in sitio["buildings"]}
osm = sitio["buildings"] + [b for b in orla["buildings"] if b["id"] not in bids]
rids = {r["id"] for r in sitio["roads"]}
roads = sitio["roads"] + [r for r in orla["roads"] if r["id"] not in rids]
areas = sitio["areas"] + orla["areas"]
landmarks = sitio["landmarks"] + [
    l for l in orla["landmarks"]
    if l["name"] not in {x["name"] for x in sitio["landmarks"]}]

g = t["grid"]
def height_at(x, z):
    fx = min(1, max(0, (x - t["minX"]) / (t["maxX"] - t["minX"]))) * (g - 1)
    fy = min(1, max(0, (z - t["minZ"]) / (t["maxZ"] - t["minZ"]))) * (g - 1)
    x0 = min(g - 2, int(fx)); y0 = min(g - 2, int(fy))
    dx, dy = fx - x0, fy - y0
    i = y0 * g + x0; h = t["heights"]
    return (h[i] * (1 - dx) * (1 - dy) + h[i + 1] * dx * (1 - dy) +
            h[i + g] * (1 - dx) * dy + h[i + g + 1] * dx * dy)

def centroid(b):
    p = b["polygon"]
    return (sum(q[0] for q in p) / len(p), sum(q[1] for q in p) / len(p))

def poly_area(p):
    return abs(sum(p[i][0] * p[(i + 1) % len(p)][1] -
                   p[(i + 1) % len(p)][0] * p[i][1]
                   for i in range(len(p)))) / 2

def quantile(values, q):
    s = sorted(values)
    return s[min(len(s) - 1, int(q * len(s)))] if s else None

out = {}

# --- Terreno / mar / praia -------------------------------------------
h = t["heights"]
out["terrain"] = {
    "grid": g,
    "bbox_m": [round(t["maxX"] - t["minX"]), round(t["maxZ"] - t["minZ"])],
    "cell_m": [round((t["maxX"] - t["minX"]) / (g - 1), 1),
               round((t["maxZ"] - t["minZ"]) / (g - 1), 1)],
    "cells": len(h),
    "below_ocean_0.25_pct": round(100 * sum(1 for v in h if v < 0.25) / len(h), 1),
    "sand_color_below_1.2_pct": round(100 * sum(1 for v in h if v < 1.2) / len(h), 1),
    "above_38m_pct": round(100 * sum(1 for v in h if v > 38) / len(h), 1),
    "height_min_max": [round(min(h), 1), round(max(h), 1)],
}
# Terra firme baixa sob o plano do mar antigo (y=0,25, x>-1700):
# celula com predio a <60 m e terreno <0,25 = chao de bairro virando mar.
built_cells = set()
for b in osm + derived:
    cx, cz = centroid(b)
    built_cells.add((round(cx / 60), round(cz / 60)))
flooded = 0; low_built = 0
for r in range(g):
    z = t["minZ"] + r * (t["maxZ"] - t["minZ"]) / (g - 1)
    for c in range(g):
        x = t["minX"] + c * (t["maxX"] - t["minX"]) / (g - 1)
        if h[r * g + c] >= 0.25 or x <= -1700:
            continue
        if (round(x / 60), round(z / 60)) in built_cells:
            flooded += 1
        if h[r * g + c] < 1.2:
            low_built += 1
out["terrain"]["built_cells_under_old_ocean_plane"] = flooded

# --- Areas por tipo ----------------------------------------------------
# Paleta do runtime ANTES do Refino 3 (buildAreas em src/main.ts):
drawn_before = {"park", "garden", "wood", "forest", "grass", "beach",
                "water", "pitch", "cemetery", "swimming_pool",
                "nature_reserve", "tree_row"}
area_stats = {}
for kind in sorted({a["kind"] for a in areas}):
    sel = [a for a in areas if a["kind"] == kind]
    area_stats[kind] = {
        "count": len(sel),
        "area_km2": round(sum(poly_area(a["polygon"]) for a in sel) / 1e6, 3),
        "drawn_before_refino3": kind in drawn_before,
    }
out["areas"] = area_stats
out["areas"]["_undrawn_km2_before"] = round(sum(
    v["area_km2"] for k, v in area_stats.items()
    if not v["drawn_before_refino3"]), 3)

# --- Vias: classe, km e material atribuido ----------------------------
PEDESTRIAN = {"footway", "path", "steps", "pedestrian", "cycleway"}
MAJOR = {"primary", "primary_link", "secondary", "secondary_link",
         "tertiary", "trunk", "trunk_link", "busway"}
HIST = (-33, 78, 720)
def road_len(r):
    return sum(math.hypot(r["points"][i + 1][0] - r["points"][i][0],
                          r["points"][i + 1][2] - r["points"][i][2])
               for i in range(len(r["points"]) - 1))
mat_km = Counter(); kind_km = Counter()
for r in roads:
    km = road_len(r) / 1000
    kind_km[r["kind"]] += km
    # Material por trecho (aprox. pelo ponto medio de cada segmento):
    for i in range(len(r["points"]) - 1):
        mx = (r["points"][i][0] + r["points"][i + 1][0]) / 2
        mz = (r["points"][i][2] + r["points"][i + 1][2]) / 2
        seg = math.hypot(r["points"][i + 1][0] - r["points"][i][0],
                         r["points"][i + 1][2] - r["points"][i][2]) / 1000
        historic = math.hypot(mx - HIST[0], mz - HIST[1]) < HIST[2]
        if r["kind"] in PEDESTRIAN:
            mat = "path-dirt"  # antes: terra ate no Sitio Historico
        elif historic and r["kind"] not in MAJOR:
            mat = "cobble"
        else:
            mat = "asphalt"
        mat_km[mat] += seg
        if r["kind"] in PEDESTRIAN and historic:
            mat_km["path-dirt-inside-historic"] += seg
out["roads"] = {
    "count": len(roads),
    "total_km": round(sum(kind_km.values()), 1),
    "km_by_kind": {k: round(v, 1) for k, v in kind_km.most_common()},
    "km_by_material_before": {k: round(v, 2) for k, v in mat_km.most_common()},
    "widths_by_kind": {k: sorted({r["width"] for r in roads if r["kind"] == k})
                       for k in kind_km},
}

# --- Predios ------------------------------------------------------------
def building_stats(buildings, label):
    heights = [b["height"] for b in buildings]
    hist = [b for b in buildings
            if math.hypot(centroid(b)[0] - HIST[0],
                          centroid(b)[1] - HIST[1]) < HIST[2]]
    return {
        "count": len(buildings),
        "height_median": round(quantile(heights, 0.5), 1),
        "height_p90": round(quantile(heights, 0.9), 1),
        "height_max": round(max(heights), 1),
        "roof_color_measured": sum(1 for b in buildings if b.get("roof")),
        "in_historic_radius": len(hist),
        "historic_forced_to_7.6m": sum(1 for b in hist if b["height"] < 7.6),
        "footprint_median_m2": round(quantile(
            [poly_area(b["polygon"]) for b in buildings], 0.5)),
        "footprint_under_12m2": sum(
            1 for b in buildings if poly_area(b["polygon"]) < 12),
        "avg_polygon_vertices": round(
            sum(len(b["polygon"]) for b in buildings) / len(buildings), 2),
    }
out["buildings_osm"] = building_stats(osm, "osm")
out["buildings_osm"]["hSrc"] = dict(Counter(b.get("hSrc") for b in osm))
out["buildings_osm"]["churches"] = sum(1 for b in osm if b["kind"] == "church")
out["buildings_derived_ndsm"] = building_stats(derived, "derived")
out["buildings_derived_ndsm"]["facade_detail_before"] = 0  # src=pe3d-ndsm pula
out["buildings_total"] = len(osm) + len(derived)
# Derivados colados na borda do bbox (artefato de quadrícula):
edge = sum(1 for b in derived
           if min(p[0] for p in b["polygon"]) < t["minX"] + 30 or
           max(p[0] for p in b["polygon"]) > t["maxX"] - 30 or
           min(p[1] for p in b["polygon"]) < t["minZ"] + 30 or
           max(p[1] for p in b["polygon"]) > t["maxZ"] - 30)
out["buildings_derived_ndsm"]["touching_bbox_edge_30m"] = edge
out["buildings_derived_ndsm"]["height_over_25m"] = sum(
    1 for b in derived if b["height"] > 25)

# --- Marcos / rotulos ----------------------------------------------------
out["landmarks"] = {"count": len(landmarks),
                    "names": [l["name"] for l in landmarks]}

# --- Bairros (mesmos centros/raios do Refino 2) -------------------------
bairros = {
    "a_sitio_historico": (-33, 78, 650),
    "b_bairro_novo_casa_caiada": (780, -980, 650),
    "c_rio_doce_franja_sul": (700, -1080, 650),
    "d_peixinhos_jardim_brasil": (-1950, -500, 800),
    "e_salgadinho_varadouro": (-800, 950, 850),
}
out["bairros"] = {}
for name, (cx, cz, radius) in bairros.items():
    def inside(x, z):
        return math.hypot(x - cx, z - cz) < radius
    out["bairros"][name] = {
        "osm_buildings": sum(1 for b in osm if inside(*centroid(b))),
        "derived_buildings": sum(1 for b in derived if inside(*centroid(b))),
        "roads_km": round(sum(
            road_len(r) / 1000 for r in roads
            if inside(r["points"][len(r["points"]) // 2][0],
                      r["points"][len(r["points"]) // 2][2])), 1),
        "green_areas": sum(
            1 for a in areas
            if a["kind"] in {"park", "garden", "wood", "forest", "grass",
                             "nature_reserve", "tree_row"}
            and inside(sum(p[0] for p in a["polygon"]) / len(a["polygon"]),
                       sum(p[1] for p in a["polygon"]) / len(a["polygon"]))),
    }

print(json.dumps(out, ensure_ascii=False, indent=1))
if "--json" in sys.argv:
    with open(sys.argv[sys.argv.index("--json") + 1], "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
