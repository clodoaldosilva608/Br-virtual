#!/usr/bin/env python3
"""Eixo Encruzilhada/Campo Grande/Arruda/Aflitos — camada de expansão.

Gera, sem tocar nos arquivos da Fase 4.1/Sítio Histórico:
  - public/data/recife-eixo-encruzilhada-arruda.json (só faixa oeste nova)
  - public/data/terrain-eixo.json (bbox completo, grade retangular ~13 m)
  - public/data/tiles-eixo-manifest.json
  - docs/EIXO-DADOS.md

OSM via Overpass em 8 faixas de latitude com cache próprio em data/raw/
(dedupe por tipo+id entre faixas; 429 = parada dura). PE3D MDT/MDE de
data/raw/pe3d/ (gitignored): base=mediana MDT, altura=p90(MDE-MDT),
hSrc declarado. Dedupe contra Sítio Histórico/Fase 4.1 só quando esses
arquivos existem localmente e é geométrico: objeto cortado na costura
lon -34.878 mantém o trecho oeste mesmo com o mesmo id OSM do trecho
leste já publicado; o runtime também deduplica por id+geometria.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import warnings
from collections import Counter
from datetime import date
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pe3d_tiles as P  # noqa: E402

REPO = Path(__file__).resolve().parent.parent
FULL_BBOX = (-8.048, -34.905, -8.004, -34.838)   # S, W, N, E
WEST_BBOX = (-8.048, -34.905, -8.004, -34.878)   # faixa nova
BANDS = [(-8.048, -8.0425), (-8.0425, -8.037), (-8.037, -8.0315),
         (-8.0315, -8.026), (-8.026, -8.0205), (-8.0205, -8.015),
         (-8.015, -8.0095), (-8.0095, -8.004)]
ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]
USER_AGENT = "OlindaVirtual/eixo (pipeline de dados; GitHub clodoaldosilva608)"
EXISTING_FILES = ["olinda-sitio-historico.json", "olinda-orla-salgadinho.json"]
CHECKS = [
    ("Campo Grande (relação OSM 4274836)", -8.030157, -34.879637),
    ("Encruzilhada (relação OSM 4263965)", -8.035042, -34.890686),
    ("Arruda (relação OSM 4274835)", -8.023882, -34.889379),
    ("Aflitos (relação OSM 4263447)", -8.040296, -34.895895),
    ("Quatro Cantos", -8.0147051, -34.8527961),
    ("Marco Zero", -8.0629, -34.87151),
]


def band_queries(south: float, north: float) -> dict[str, str]:
    bb = f"({south},{WEST_BBOX[1]},{north},{WEST_BBOX[3]})"
    areas = [
        f'way["leisure"~"^(park|pitch|garden|nature_reserve|swimming_pool|'
        f'fitness_station|common)$"]{bb};',
        f'relation["leisure"~"^(park|pitch|garden|nature_reserve|'
        f'swimming_pool|common)$"]{bb};',
        f'way["natural"~"^(beach|wood|water|grassland|scrub|cliff|'
        f'tree_row)$"]{bb};',
        f'relation["natural"~"^(beach|wood|water|grassland)$"]{bb};',
        f'way["landuse"~"^(grass|forest|cemetery|residential|industrial|'
        f'brownfield|construction|military|meadow|recreation_ground|'
        f'village_green)$"]{bb};',
        f'relation["landuse"~"^(grass|forest|cemetery|residential|'
        f'industrial|military|meadow|recreation_ground)$"]{bb};',
    ]
    pois = []
    for key in ("amenity", "shop", "tourism", "leisure", "historic",
                "office", "healthcare"):
        pois.append(f'node["{key}"]{bb};')
        pois.append(f'way["{key}"]{bb};')
    pois.append(f'node["place"~"^(suburb|neighbourhood|quarter)$"]{bb};')
    pois.append(f'node["natural"="beach"]{bb};')
    groups = {
        "buildings": [f'way["building"]{bb};',
                      f'relation["building"]{bb};'],
        "roads": [f'way["highway"]{bb};'],
        "areas": areas,
        "pois": pois,
    }
    return {name: "[out:json][timeout:180];\n(\n" + "\n".join(parts) +
            "\n);\nout geom;" for name, parts in groups.items()}


def fetch_query(cache: Path, query: str, label: str,
                refresh: bool) -> dict:
    if cache.exists() and not refresh:
        print(f"OSM {label}: cache {cache} ({cache.stat().st_size} bytes)")
        return json.loads(cache.read_text())
    last = None
    for endpoint in ENDPOINTS:
        print(f"OSM {label}: {endpoint}")
        req = urllib.request.Request(
            endpoint,
            data=urllib.parse.urlencode({"data": query}).encode(),
            headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=300) as resp:
                raw = resp.read()
        except urllib.error.HTTPError as exc:
            if exc.code == 429:
                raise SystemExit(
                    "Overpass respondeu 429 (rate limit): parada dura, "
                    "sem nova tentativa. Rode de novo mais tarde; as "
                    "consultas já em cache são reaproveitadas.")
            last = f"{endpoint}: HTTP {exc.code}"
            print(f"  falhou ({last})")
            continue
        except Exception as exc:
            last = f"{endpoint}: {exc}"
            print(f"  falhou ({last})")
            continue
        cache.parent.mkdir(parents=True, exist_ok=True)
        cache.write_bytes(raw)
        print(f"  ok: {len(raw)} bytes -> {cache}")
        return json.loads(raw)
    raise SystemExit(f"Overpass falhou em {label}: {last}")


def fetch_band(south: float, north: float, refresh: bool) -> dict:
    elements: dict[tuple[str, int], dict] = {}
    bases = []
    for name, query in band_queries(south, north).items():
        cache = REPO / f"data/raw/osm-eixo-{south:.4f}-{north:.4f}-{name}.json"
        data = fetch_query(cache, query,
                           f"faixa {south}..{north} {name}", refresh)
        bases.append(data.get("osm3s", {}).get("timestamp_osm_base"))
        for el in data.get("elements", []):
            key = (el["type"], el["id"])
            old = elements.get(key)
            if old is None or len(json.dumps(el)) > len(json.dumps(old)):
                elements[key] = el
        time.sleep(1)
    return {"osm3s": {"timestamp_osm_base": bases},
            "elements": list(elements.values())}


def fetch_osm(refresh: bool) -> tuple[list, dict]:
    merged: dict[tuple[str, int], dict] = {}
    bases, sources = [], []
    for i, (south, north) in enumerate(BANDS):
        data = fetch_band(south, north, refresh)
        bases.append(data.get("osm3s", {}).get("timestamp_osm_base"))
        sources.append(f"faixa {south}..{north}")
        for el in data.get("elements", []):
            key = (el["type"], el["id"])
            old = merged.get(key)
            # Entre faixas, fica a geometria mais completa.
            if old is None or len(json.dumps(el)) > len(json.dumps(old)):
                merged[key] = el
        if i < len(BANDS) - 1:
            time.sleep(2)
    elements = list(merged.values())
    cache = REPO / "data/raw/osm-eixo.json"
    cache.write_text(json.dumps(
        {"osm3s": {"timestamp_osm_base": bases}, "elements": elements},
        ensure_ascii=False))
    print(f"OSM eixo: {len(elements)} elementos deduplicados por tipo+id; "
          f"bases {bases}; cache {cache} ({cache.stat().st_size} bytes)")
    return elements, {"bases": bases, "bands": sources,
                      "cacheBytes": cache.stat().st_size}


def load_existing() -> tuple[dict, list[str], list[str]]:
    """Ids/geometrias já publicados, quando os arquivos existem aqui."""
    found, missing = [], []
    buildings: dict[int, list] = {}
    roads: dict[int, list] = {}
    poi_ids, landmark_names, area_keys = set(), set(), set()
    for name in EXISTING_FILES:
        path = REPO / "public/data" / name
        if not path.exists():
            missing.append(name)
            continue
        found.append(name)
        world = json.loads(path.read_text())
        for b in world.get("buildings", []):
            buildings.setdefault(b["id"], []).append(b["polygon"])
        for r in world.get("roads", []):
            roads.setdefault(r["id"], []).append(r["points"])
        poi_ids |= {p["id"] for p in world.get("pois", [])}
        landmark_names |= {l["name"] for l in world.get("landmarks", [])}
        for a in world.get("areas", []):
            cx = sum(p[0] for p in a["polygon"]) / len(a["polygon"])
            cz = sum(p[1] for p in a["polygon"]) / len(a["polygon"])
            area_keys.add((a["kind"], a["name"],
                           round(cx / 25), round(cz / 25)))
    return ({"buildings": buildings, "roads": roads, "pois": poi_ids,
             "landmarks": landmark_names, "areas": area_keys},
            found, missing)


def centroid(poly) -> tuple[float, float]:
    return (sum(p[0] for p in poly) / len(poly),
            sum(p[1] for p in poly) / len(poly))


def same_geometry(new_poly, existing_polys) -> bool:
    """Mesmo objeto já publicado (não apenas mesmo id cortado na costura)."""
    if not existing_polys:
        return False
    ncx, ncz = centroid(new_poly)
    for poly in existing_polys:
        cx, cz = centroid(poly)
        if math.hypot(ncx - cx, ncz - cz) < 2.0:
            return True
    return False


def build_terrain(sheets) -> tuple[dict, dict]:
    min_x, max_z = P.latlon_to_local(FULL_BBOX[0], FULL_BBOX[1])
    max_x, min_z = P.latlon_to_local(FULL_BBOX[2], FULL_BBOX[3])
    grid_x = int(round((max_x - min_x) / 13.0)) + 1
    grid_y = int(round((max_z - min_z) / 13.0)) + 1
    xs = np.linspace(min_x, max_x, grid_x)
    zs = np.linspace(min_z, max_z, grid_y)
    heights = np.empty(grid_x * grid_y, dtype=np.float64)
    nodata = 0
    offs = np.arange(-6, 7, 3, dtype=np.float64)
    for row, z in enumerate(zs):
        lat_row = P.ORIGIN_LAT - z / P.M_PER_DEG_LAT
        es = np.empty(grid_x); ns = np.empty(grid_x)
        for col, x in enumerate(xs):
            es[col], ns[col] = P.latlon_to_utm(
                lat_row, P.ORIGIN_LON + x / P.M_PER_DEG_LON)
        samples = [P.sample_raster(sheets["MDT"], es + de, ns + dn)
                   for de in offs for dn in offs]
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)
            med = np.nanmedian(np.vstack(samples), axis=0)
        nodata += int(np.isnan(med).sum())
        heights[row * grid_x:(row + 1) * grid_x] = med
    grid = heights.reshape(grid_y, grid_x)
    filled = np.isnan(grid)
    if filled.all():
        grid[:] = P.SEA_FILL
    elif filled.any():
        def diffuse(arr, fixed, iters):
            for _ in range(iters):
                pad = np.pad(arr, 1, mode="edge")
                avg = 0.25 * (pad[:-2, 1:-1] + pad[2:, 1:-1] +
                              pad[1:-1, :-2] + pad[1:-1, 2:])
                arr = np.where(fixed, arr, avg)
            return arr
        fixed = ~filled
        work = np.where(filled, float(np.nanmean(grid)), grid)
        cg_y, cg_x = (grid_y + 3) // 4, (grid_x + 3) // 4
        coarse = np.zeros((cg_y, cg_x)); cfixed = np.zeros_like(coarse, bool)
        for i in range(cg_y):
            for j in range(cg_x):
                block = grid[i*4:(i+1)*4, j*4:(j+1)*4]
                if np.isfinite(block).any():
                    coarse[i, j] = float(np.nanmean(block)); cfixed[i, j] = True
                else:
                    coarse[i, j] = float(np.nanmean(grid))
        coarse = diffuse(coarse, cfixed, 3000)
        up = np.kron(coarse, np.ones((4, 4)))[:grid_y, :grid_x]
        work = diffuse(np.where(fixed, work, up), fixed, 600)
        grid = work
        heights = grid.ravel()
    terrain = {"grid": grid_x, "gridX": grid_x, "gridY": grid_y,
               "minX": P.r1(min_x), "maxX": P.r1(max_x),
               "minZ": P.r1(min_z), "maxZ": P.r1(max_z),
               "heights": [P.r1(v) for v in heights]}
    info = {"gridX": grid_x, "gridY": grid_y,
            "spacingXM": round((max_x - min_x) / (grid_x - 1), 2),
            "spacingZM": round((max_z - min_z) / (grid_y - 1), 2),
            "nodataPoints": nodata, "totalPoints": grid_x * grid_y}
    print(f"Terreno eixo: {grid_x}x{grid_y}, dx={info['spacingXM']} m "
          f"dz={info['spacingZM']} m, nodata {nodata}/{grid_x*grid_y}")
    return terrain, info


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--pe3d-dir", default=os.environ.get("PE3D_DIR"))
    ap.add_argument("--refresh-osm", action="store_true")
    args = ap.parse_args()
    pe3d_dir = Path(args.pe3d_dir).resolve() if args.pe3d_dir else \
        (REPO / "data/raw/pe3d").resolve()
    if not pe3d_dir.is_dir():
        raise SystemExit(f"Diretório PE3D não existe: {pe3d_dir}")

    existing, found_files, missing_files = load_existing()
    print(f"Dedupe contra existentes: encontrados={found_files} "
          f"ausentes={missing_files}")
    elements, osm_info = fetch_osm(args.refresh_osm)

    corners = [P.latlon_to_utm(lat, lon)
               for lat in (FULL_BBOX[0], FULL_BBOX[2])
               for lon in (FULL_BBOX[1], FULL_BBOX[3])]
    window = (min(c[0] for c in corners) - 100,
              min(c[1] for c in corners) - 100,
              max(c[0] for c in corners) + 100,
              max(c[1] for c in corners) + 100)
    sheets, pe3d_sheets = P.load_pe3d(pe3d_dir, window)
    print(f"PE3D folhas MDT na janela: {pe3d_sheets}")
    terrain, terrain_info = build_terrain(sheets)
    t = terrain
    dx = (t["maxX"] - t["minX"]) / (t["gridX"] - 1)
    dz = (t["maxZ"] - t["minZ"]) / (t["gridY"] - 1)

    def terrain_at(x, z):
        col = min(t["gridX"] - 1, max(0, round((x - t["minX"]) / dx)))
        row = min(t["gridY"] - 1, max(0, round((z - t["minZ"]) / dz)))
        return float(t["heights"][row * t["gridX"] + col])

    # Clip/classificação só da faixa oeste nova.
    P.BBOX = WEST_BBOX
    buildings, roads, areas, pois, landmarks = [], [], [], [], []
    seen_area_keys = set(existing["areas"])
    stats = Counter()

    def add_poi(el, tags, lat, lon):
        name = tags.get("name")
        if not name or not (WEST_BBOX[0] <= lat <= WEST_BBOX[2]
                            and WEST_BBOX[1] <= lon <= WEST_BBOX[3]):
            return
        category = group = None
        for key in ("amenity", "tourism", "leisure", "historic",
                    "healthcare", "office", "shop"):
            val = tags.get(key)
            if not val:
                continue
            if key == "shop":
                category, group = val, "comercio"
            elif key == "office":
                category = val
                group = "publico" if val == "government" else "servicos"
            elif val in P.POI_GROUPS:
                category, group = val, P.POI_GROUPS[val]
            if category:
                break
        if not category:
            return
        poi_id = f"osm-{el['type']}-{el['id']}"
        if poi_id in existing["pois"] or \
                any(p["id"] == poi_id for p in pois):
            stats["pois_dedupe"] += 1
            return
        x, z = P.latlon_to_local(lat, lon)
        y = P.sample_latlon(sheets["MDT"], lat, lon)
        poi = {"id": poi_id, "name": name, "category": category,
               "group": group, "x": P.r1(x),
               "y": P.r1(y if y is not None else terrain_at(x, z)),
               "z": P.r1(z), "lat": round(lat, 7), "lon": round(lon, 7)}
        if tags.get("addr:street"):
            poi["address"] = (f"{tags['addr:street']}, "
                              f"{tags['addr:housenumber']}"
                              if tags.get("addr:housenumber")
                              else tags["addr:street"])
        if tags.get("phone") or tags.get("contact:phone"):
            poi["phone"] = tags.get("phone") or tags.get("contact:phone")
        if tags.get("opening_hours"):
            poi["openingHours"] = tags["opening_hours"]
        if tags.get("website") or tags.get("contact:website"):
            poi["website"] = tags.get("website") or tags.get("contact:website")
        pois.append(poi)

    def measure_building(pts_latlon):
        utm = [P.latlon_to_utm(lat, lon) for lat, lon in pts_latlon]
        es_v = np.array([p[0] for p in utm]); ns_v = np.array([p[1] for p in utm])
        area = P.polygon_area_m2(pts_latlon)
        step = min(5.0, max(1.0, math.sqrt(max(area, 1.0) / 225.0)))
        gx = np.arange(es_v.min() + step / 2, es_v.max(), step)
        gy = np.arange(ns_v.min() + step / 2, ns_v.max(), step)
        if len(gx) == 0 or len(gy) == 0:
            gx = np.array([es_v.mean()]); gy = np.array([ns_v.mean()])
        xx, yy = np.meshgrid(gx, gy)
        px, py = xx.ravel(), yy.ravel()
        inside = np.zeros(len(px), dtype=bool)
        j = len(utm) - 1
        for i in range(len(utm)):
            xi, yi = utm[i]; xj, yj = utm[j]
            if yi != yj:
                inside ^= ((yi > py) != (yj > py)) & \
                    (px < (xj - xi) * (py - yi) / (yj - yi) + xi)
            j = i
        if not inside.any():
            px = np.array([es_v.mean()]); py = np.array([ns_v.mean()])
            inside = np.array([True])
        mdt = P.sample_raster(sheets["MDT"], px[inside], py[inside])
        mde = P.sample_raster(sheets["MDE"], px[inside], py[inside])
        valid_mdt = mdt[~np.isnan(mdt)]
        base = float(np.median(valid_mdt)) if len(valid_mdt) else None
        pair = (~np.isnan(mdt)) & (~np.isnan(mde))
        height = None
        if pair.sum() >= 4:
            p90 = float(np.percentile(mde[pair] - mdt[pair], 90))
            if p90 >= 1.0:
                height = min(120.0, max(2.5, p90))
        return base, height

    def fallback_height(tags):
        for key in ("height", "building:height"):
            raw = (tags.get(key) or "").replace(",", ".").split()[0:1]
            if raw:
                try:
                    return min(120.0, max(2.5, float(raw[0].rstrip("m"))))
                except ValueError:
                    pass
        levels = tags.get("building:levels")
        if levels:
            try:
                return min(120.0, max(2.5, float(levels) * 3.0))
            except ValueError:
                pass
        return 7.0

    for el in elements:
        tags = el.get("tags") or {}
        etype, eid = el["type"], el["id"]
        if "building" in tags and tags["building"] != "no":
            rings = (P.outer_rings(el) if etype == "relation"
                     else [P.ring_of_way(el)])
            rings = [r for r in rings if len(r) >= 3]
            if rings:
                ring = P.clip_ring_bbox(max(rings, key=P.polygon_area_m2))
                if len(ring) >= 3:
                    poly = [[P.r1(x), P.r1(z)] for x, z in
                            (P.latlon_to_local(lat, lon) for lat, lon in ring)]
                    if same_geometry(poly, existing["buildings"].get(eid)):
                        stats["buildings_dedupe"] += 1
                    else:
                        if eid in existing["buildings"]:
                            stats["buildings_costura_mesmo_id"] += 1
                        base, height = measure_building(ring)
                        cx, cz = centroid(poly)
                        if base is None:
                            base = terrain_at(cx, cz)
                            stats["buildings_base_terreno"] += 1
                        b = {"id": eid, "name": None,
                             "kind": tags["building"],
                             "height": P.r1(height if height is not None
                                            else fallback_height(tags)),
                             "base": P.r1(base), "polygon": poly,
                             "hSrc": "pe3d" if height is not None
                             else "estimado"}
                        buildings.append(b)
                        stats[f"hSrc_{b['hSrc']}"] += 1
            if tags.get("name") and any(k in tags for k in
                    ("amenity", "shop", "tourism", "leisure", "historic",
                     "office", "healthcare")) and rings:
                add_poi(el, tags, *P.centroid_latlon(
                    max(rings, key=P.polygon_area_m2)))
            continue
        if etype == "way" and "highway" in tags:
            kind = tags["highway"]
            if kind in P.ROAD_SKIP:
                stats["roads_skip"] += 1
                continue
            geom = P.clip_line_bbox(
                [(p["lat"], p["lon"]) for p in el.get("geometry") or []])
            if len(geom) < 2:
                stats["roads_fora_do_bbox"] += 1
                continue
            local = [P.latlon_to_local(lat, lon) for lat, lon in geom]
            if same_geometry(local, existing["roads"].get(eid)):
                stats["roads_dedupe"] += 1
                continue
            if eid in existing["roads"]:
                stats["roads_costura_mesmo_id"] += 1
            utm = [P.latlon_to_utm(lat, lon) for lat, lon in geom]
            ys = P.sample_raster(sheets["MDT"],
                                 np.array([p[0] for p in utm]),
                                 np.array([p[1] for p in utm]))
            points = []
            for i, (x, z) in enumerate(local):
                y = ys[i] if not math.isnan(ys[i]) else terrain_at(x, z)
                if math.isnan(ys[i]):
                    stats["road_points_sem_mdt"] += 1
                points.append([P.r1(x), P.r1(y), P.r1(z)])
            roads.append({"id": eid, "name": tags.get("name"), "kind": kind,
                          "width": P.ROAD_WIDTH.get(kind, 5.5),
                          "points": points})
            continue
        area_kind = None
        for key in ("leisure", "natural", "landuse"):
            if (key, tags.get(key)) in P.AREA_KIND:
                area_kind = P.AREA_KIND[(key, tags[key])]
                break
        if area_kind and etype in ("way", "relation"):
            rings = (P.outer_rings(el) if etype == "relation"
                     else [P.ring_of_way(el)])
            for ring in [P.clip_ring_bbox(r) for r in rings if len(r) >= 3]:
                if len(ring) < 3:
                    continue
                poly = [[P.r1(x), P.r1(z)] for x, z in
                        (P.latlon_to_local(lat, lon) for lat, lon in ring)]
                cx, cz = centroid(poly)
                key = (area_kind, tags.get("name"),
                       round(cx / 25), round(cz / 25))
                if key in seen_area_keys:
                    stats["areas_dedupe"] += 1
                    continue
                seen_area_keys.add(key)
                clat, clon = P.centroid_latlon(ring)
                base = P.sample_latlon(sheets["MDT"], clat, clon)
                areas.append({"name": tags.get("name"), "kind": area_kind,
                              "base": P.r1(base if base is not None
                                           else terrain_at(cx, cz)),
                              "polygon": poly})
        if any(k in tags for k in ("amenity", "shop", "tourism", "leisure",
                                   "historic", "office", "healthcare")):
            if etype == "node":
                add_poi(el, tags, el["lat"], el["lon"])
            elif etype == "way":
                ring = P.ring_of_way(el)
                if len(ring) >= 3:
                    add_poi(el, tags, *P.centroid_latlon(ring))
        lm_name = tags.get("name")
        if lm_name and lm_name not in existing["landmarks"]:
            lat = lon = None
            if etype == "node" and (tags.get("place") in
                    ("suburb", "neighbourhood", "quarter")
                    or tags.get("natural") == "beach"):
                lat, lon = el["lat"], el["lon"]
            elif etype in ("way", "relation") \
                    and tags.get("natural") == "beach":
                rings = (P.outer_rings(el) if etype == "relation"
                         else [P.ring_of_way(el)])
                rings = [r for r in rings if len(r) >= 3]
                if rings:
                    lat, lon = P.centroid_latlon(
                        max(rings, key=P.polygon_area_m2))
            if lat is not None and WEST_BBOX[0] <= lat <= WEST_BBOX[2] \
                    and WEST_BBOX[1] <= lon <= WEST_BBOX[3] and not any(
                    l["name"] == lm_name for l in landmarks):
                x, z = P.latlon_to_local(lat, lon)
                y = P.sample_latlon(sheets["MDT"], lat, lon)
                landmarks.append({
                    "name": lm_name, "x": P.r1(x),
                    "y": P.r1(y if y is not None else terrain_at(x, z)),
                    "z": P.r1(z), "lat": round(lat, 7),
                    "lon": round(lon, 7)})

    checks = []
    for name, lat, lon in CHECKS:
        e, n = P.latlon_to_utm(lat, lon)
        lat2, lon2 = P.utm_to_latlon(e, n)
        x, z = P.latlon_to_local(lat, lon)
        mdt = P.sample_latlon(sheets["MDT"], lat, lon)
        checks.append({
            "name": name, "lat": lat, "lon": lon,
            "utmE": round(e, 2), "utmN": round(n, 2),
            "localX": P.r1(x), "localZ": P.r1(z),
            "errRoundtripUtmM": round(math.hypot(
                (lat2 - lat) * P.M_PER_DEG_LAT,
                (lon2 - lon) * P.M_PER_DEG_LON), 6),
            "mdtM": None if mdt is None else P.r1(mdt)})

    tile_map = {}
    def tile_add(x, z, field):
        tx, tz = math.floor(x / P.TILE), math.floor(z / P.TILE)
        tile = tile_map.setdefault((tx, tz), {
            "id": f"tile_{tx}_{tz}", "tx": tx, "tz": tz,
            "bbox": [tx * P.TILE, tz * P.TILE,
                     (tx + 1) * P.TILE, (tz + 1) * P.TILE],
            "center": [tx * P.TILE + P.TILE / 2, tz * P.TILE + P.TILE / 2],
            "buildings": 0, "roads": 0, "areas": 0,
            "dataFile": "recife-eixo-encruzilhada-arruda.json"})
        tile[field] += 1
    for b in buildings:
        tile_add(*centroid(b["polygon"]), "buildings")
    for r in roads:
        tile_add(sum(p[0] for p in r["points"]) / len(r["points"]),
                 sum(p[2] for p in r["points"]) / len(r["points"]), "roads")
    for a in areas:
        tile_add(*centroid(a["polygon"]), "areas")
    tiles = [tile_map[k] for k in sorted(tile_map)]

    n_pe3d, n_est = stats["hSrc_pe3d"], stats["hSrc_estimado"]
    dedupe_note = (
        f"Dedupe geométrico contra {found_files}; ausentes neste "
        f"ambiente: {missing_files}. Sem esses arquivos não houve "
        "dedupe de pipeline contra eles; o runtime deduplica por "
        "id+geometria ao mesclar as camadas."
        if missing_files else
        f"Dedupe geométrico contra {found_files}.")
    world = {
        "meta": {
            "title": "Olinda Virtual — eixo Encruzilhada/Campo Grande/"
                     "Arruda/Aflitos (faixa oeste)",
            "bbox": list(FULL_BBOX), "layerBbox": list(WEST_BBOX),
            "origin": {"lat": P.ORIGIN_LAT, "lon": P.ORIGIN_LON},
            "scale": "1 unidade = 1 metro",
            "osmBaseTimestamps": osm_info["bases"],
            "attribution": P.ATTRIBUTION,
            "terrainFile": "terrain-eixo.json",
            "pe3d": {"sheets": pe3d_sheets,
                     "note": "base=mediana MDT na planta; "
                             "height=p90(MDE-MDT) clamp 2,5..120 m onde "
                             "hSrc=pe3d; hSrc=estimado = tag "
                             "height/levels do OSM ou 7,0 m."},
            "stats": {
                "buildings": len(buildings), "roads": len(roads),
                "areas": len(areas), "pois": len(pois),
                "landmarks": len(landmarks),
                "namedRoads": sum(1 for r in roads if r["name"]),
                "heightsPe3d": n_pe3d, "heightsEstimated": n_est,
                "dedupe": {
                    "buildings": stats["buildings_dedupe"],
                    "roads": stats["roads_dedupe"],
                    "pois": stats["pois_dedupe"],
                    "areas": stats["areas_dedupe"],
                    "buildingsCosturaMesmoId":
                        stats["buildings_costura_mesmo_id"],
                    "roadsCosturaMesmoId": stats["roads_costura_mesmo_id"],
                    "existingFilesFound": found_files,
                    "existingFilesMissing": missing_files,
                    "note": dedupe_note},
                "poisByGroup": dict(Counter(p["group"] for p in pois)),
                "areasByKind": dict(Counter(a["kind"] for a in areas)),
                "roadsByKind": dict(Counter(r["kind"] for r in roads)),
            },
        },
        # Terreno válido vai no arquivo próprio; não duplicado aqui
        # para não inflar o JSON que o celular baixa na abertura.
        "terrain": None,
        "buildings": buildings, "roads": roads, "areas": areas,
        "pois": pois, "landmarks": landmarks,
    }
    manifest = {
        "meta": {
            "title": "Olinda Virtual — tiles do eixo Encruzilhada/Arruda",
            "tileSizeM": P.TILE, "bboxLatLon": list(FULL_BBOX),
            "layerBboxLatLon": list(WEST_BBOX),
            "origin": {"lat": P.ORIGIN_LAT, "lon": P.ORIGIN_LON,
                       "x": "leste (m)", "z": "sul (m)"},
            "terrain": {"file": "terrain-eixo.json", **terrain_info,
                        "nodataTreatment": "interpolação harmônica "
                        "(Laplace) das bordas válidas; canto sudeste "
                        "oceânico sem quadrícula PE3D = nodata/mar "
                        "declarado, não medição",
                        "order": "row-major norte->sul"},
            "pe3dSheets": pe3d_sheets,
            "osmBaseTimestamps": osm_info["bases"],
            "attribution": P.ATTRIBUTION,
            "checks": checks,
            "counts": {"tiles": len(tiles), "buildings": len(buildings),
                       "roads": len(roads), "areas": len(areas)},
        },
        "tiles": tiles,
    }
    out_dir = REPO / "public/data"
    out_dir.mkdir(parents=True, exist_ok=True)
    files = {}
    for fname, payload in [
            ("recife-eixo-encruzilhada-arruda.json", world),
            ("terrain-eixo.json", terrain),
            ("tiles-eixo-manifest.json", manifest)]:
        path = out_dir / fname
        path.write_text(json.dumps(payload, ensure_ascii=False,
                                   separators=(",", ":")))
        files[fname] = path.stat().st_size
        print(f"gerado {path} ({files[fname]} bytes)")

    pct = 100.0 * n_pe3d / len(buildings) if buildings else 0.0
    report = f"""# Eixo Encruzilhada/Campo Grande/Arruda/Aflitos — dados gerados

Gerado por `tools/eixo_tiles.py` em {date.today().isoformat()}.
Bbox completo lat {FULL_BBOX[0]}..{FULL_BBOX[2]}, lon
{FULL_BBOX[1]}..{FULL_BBOX[3]}; camada só da faixa oeste nova lon
{WEST_BBOX[1]}..{WEST_BBOX[3]}. Origem local lat {P.ORIGIN_LAT}, lon
{P.ORIGIN_LON} (x=leste, z=sul, 1 unidade = 1 m). Bases OSM por faixa:
{osm_info['bases']}.

## Números medidos nesta geração

| Item | Valor |
|---|---:|
| Prédios OSM da faixa oeste | {len(buildings)} |
| Altura medida PE3D (`hSrc=pe3d`) | {n_pe3d} ({pct:.1f}%) |
| Altura estimada declarada (`hSrc=estimado`) | {n_est} |
| Vias | {len(roads)} ({sum(1 for r in roads if r['name'])} nomeadas) |
| Áreas | {len(areas)} |
| POIs nomeados | {len(pois)} |
| Landmarks | {len(landmarks)} |
| Tiles 256 m com objeto | {len(tiles)} |
| Terreno | grade retangular {terrain_info['gridX']}×{terrain_info['gridY']}, dx={terrain_info['spacingXM']} m, dz={terrain_info['spacingZM']} m |
| Nodata do terreno | {terrain_info['nodataPoints']}/{terrain_info['totalPoints']} pontos |
| Folhas PE3D usadas | {', '.join(pe3d_sheets)} |

Landmarks: {', '.join(l['name'] for l in landmarks) or '(nenhum)'}.

Tamanhos: {', '.join(f'`{k}` {v} bytes' for k, v in files.items())}.

## Dedupe e costura

{dedupe_note}
Descartados por já existirem com a mesma geometria: prédios
{stats['buildings_dedupe']}, vias {stats['roads_dedupe']}, POIs
{stats['pois_dedupe']}, áreas {stats['areas_dedupe']}. Mantidos por
serem trecho oeste de objeto cortado na costura com o mesmo id OSM:
prédios {stats['buildings_costura_mesmo_id']}, vias
{stats['roads_costura_mesmo_id']}.

## Método e limites

- OSM Overpass em 8 faixas de latitude, cache em `data/raw/osm-eixo*.json`,
  dedupe por tipo+id entre faixas; 429 = parada dura.
- Prédio: base = mediana MDT na planta; altura = p90(MDE−MDT), clamp
  2,5..120 m, `hSrc=pe3d` com ≥4 amostras e p90 ≥1,0 m; senão estimado
  declarado (tag height/levels ou 7,0 m). Nome de prédio do OSM não entra.
- Via: y = MDT amostrado ({stats['road_points_sem_mdt']} pontos sem MDT
  usaram o terreno expandido); largura por classe igual ao mundo atual.
- Terreno: mediana MDT em janela 15×15 m; nodata por interpolação
  harmônica declarada. O canto sudeste oceânico sem quadrícula PE3D é
  nodata/mar, não medição. {stats['buildings_base_terreno']} prédios
  usaram base do terreno por falta de MDT na planta.
- Derivados nDSM: ver `tools/eixo_derivados.py` e o bloco
  `meta.stats.eixo` da camada quando gerados.
- Atribuições: OSM ODbL 1.0; PE3D com citação ao Governo de Pernambuco
  e à Secretaria de Desenvolvimento Econômico. Google só referência
  visual declarada; nada extraído.

## Conferências de conversão

| Ponto | UTM E | UTM N | local x/z | erro volta UTM | MDT |
|---|---:|---:|---:|---:|---:|
""" + "\n".join(
        f"| {c['name']} | {c['utmE']} | {c['utmN']} | "
        f"{c['localX']} / {c['localZ']} | {c['errRoundtripUtmM']} m | "
        f"{'sem cobertura' if c['mdtM'] is None else str(c['mdtM']) + ' m'} |"
        for c in checks) + """

## Como rodar de novo

```sh
python3 tools/eixo_tiles.py            # caches OSM em data/raw/
python3 tools/eixo_tiles.py --refresh-osm
python3 tools/eixo_derivados.py        # derivados nDSM em chunks
python3 tools/eixo_validate.py         # auditoria dos arquivos gerados
```

Rasters PE3D e caches OSM ficam em `data/raw/` (gitignored), nunca no repo.
"""
    report_path = REPO / "docs/EIXO-DADOS.md"
    report_path.write_text(report)
    print(f"gerado {report_path}")
    print(json.dumps({
        "buildings": len(buildings), "pe3d": n_pe3d, "estimado": n_est,
        "roads": len(roads), "areas": len(areas), "pois": len(pois),
        "landmarks": [l["name"] for l in landmarks], "tiles": len(tiles),
        "terrain": terrain_info, "files": files,
        "existingFound": found_files, "existingMissing": missing_files,
        "stats": dict(stats)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
