#!/usr/bin/env python3
"""Converte OpenStreetMap + elevação real no arquivo do mundo 3D.

Entrada : data/raw/olinda-sitio-historico-overpass.json
Saída   : public/data/olinda-sitio-historico.json

O sistema de coordenadas do jogo é local e métrico (escala 1:1):
  x = leste, z = sul, y = altitude em metros.
A origem é o centro do recorte. Assim, 1 unidade do Three.js = 1 metro.

Fontes:
  - Ruas, construções e pontos: © OpenStreetMap contributors (ODbL 1.0)
  - Terreno: MDT do PE3D/APAC (LiDAR 1 m) onde há cobertura;
    Terrain Tiles/SRTM só como fallback fora do acervo.
  - Altura real de prédios (onde há cobertura): PE3D/APAC — LiDAR de
    Pernambuco (MDE-MDT), ver tools/pe3d_heights.py e
    docs/FONTES_DE_DADOS.md. Sem cobertura, altura estimada por tipo.
"""
from __future__ import annotations

import io
import json
import math
import re
import urllib.request
from collections import Counter
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw" / "olinda-sitio-historico-overpass.json"
TILE_CACHE = ROOT / "data" / "raw" / "terrain-tiles"
OUTPUT = ROOT / "public" / "data" / "olinda-sitio-historico.json"

BBOX = (-8.0240, -34.8630, -8.0040, -34.8420)  # S, W, N, E
ORIGIN_LAT = (BBOX[0] + BBOX[2]) / 2
ORIGIN_LON = (BBOX[1] + BBOX[3]) / 2
METERS_PER_DEG_LAT = 110_574.0
METERS_PER_DEG_LON = 111_320.0 * math.cos(math.radians(ORIGIN_LAT))
GRID = 161  # 161 x 161 amostras de terreno (~14 m entre pontos)

ROAD_WIDTHS = {
    "trunk": 14, "primary": 12, "secondary": 10, "tertiary": 8,
    "residential": 6.5, "living_street": 5.5, "unclassified": 6,
    "service": 4.5, "pedestrian": 5, "footway": 2.2, "path": 1.8,
    "steps": 2.4, "cycleway": 2.4, "busway": 7,
    "primary_link": 7, "secondary_link": 7, "trunk_link": 7,
}

# Pontos de referência conferidos nos próprios nós/elementos do OSM.
LANDMARKS = [
    ("Alto da Sé", -8.0129859, -34.8519795),
    ("Quatro Cantos", -8.0147051, -34.8527961),
    ("Mercado da Ribeira", -8.0156244, -34.8526358),
    ("Casa dos Bonecos Gigantes", -8.0128431, -34.8508863),
    ("Igreja do Carmo", -8.0173945, -34.8492220),
    ("Prefeitura de Olinda", -8.0183091, -34.8523874),
    ("Mercado Eufrásio Barbosa", -8.0201195, -34.8535022),
]


def project(lat: float, lon: float) -> tuple[float, float]:
    return (
        (lon - ORIGIN_LON) * METERS_PER_DEG_LON,
        -(lat - ORIGIN_LAT) * METERS_PER_DEG_LAT,
    )


# ---------------------------------------------------------------- elevação
def tile_xy(lat: float, lon: float, zoom: int) -> tuple[float, float]:
    n = 2**zoom
    x = (lon + 180.0) / 360.0 * n
    lat_rad = math.radians(lat)
    y = (1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n
    return x, y


class Elevation:
    """Amostra elevação dos tiles Terrarium (RGB -> metros)."""

    def __init__(self, zoom: int = 15) -> None:
        self.zoom = zoom
        self.tiles: dict[tuple[int, int], Image.Image] = {}
        TILE_CACHE.mkdir(parents=True, exist_ok=True)

    def _tile(self, tx: int, ty: int) -> Image.Image:
        key = (tx, ty)
        if key not in self.tiles:
            path = TILE_CACHE / f"{self.zoom}-{tx}-{ty}.png"
            if not path.exists():
                url = (
                    "https://s3.amazonaws.com/elevation-tiles-prod/"
                    f"terrarium/{self.zoom}/{tx}/{ty}.png"
                )
                request = urllib.request.Request(
                    url, headers={"User-Agent": "olinda-virtual/0.1"}
                )
                with urllib.request.urlopen(request, timeout=60) as response:
                    path.write_bytes(response.read())
            self.tiles[key] = Image.open(io.BytesIO(path.read_bytes())).convert("RGB")
        return self.tiles[key]

    def sample(self, lat: float, lon: float) -> float:
        fx, fy = tile_xy(lat, lon, self.zoom)
        tx, ty = int(math.floor(fx)), int(math.floor(fy))
        px = min(255, max(0, int((fx - tx) * 256)))
        py = min(255, max(0, int((fy - ty) * 256)))
        r, g, b = self._tile(tx, ty).getpixel((px, py))
        return r * 256 + g + b / 256 - 32768


def build_terrain(elevation: Elevation, pe3d=None):
    """Grade do terreno: MDT/PE3D (1 m) onde há cobertura, SRTM fora.

    Devolve (alturas, height_at, stats). O MDT é bare-earth LiDAR;
    amostramos a mediana numa janela de ~15 m (espaçamento da grade)
    para muros/degraus de 1 m não virarem pico. Fora do acervo
    (mar, bordas), cai para o SRTM/Terrain Tiles.
    """
    south, west, north, east = BBOX
    heights: list[float] = []
    from_pe3d = 0
    for row in range(GRID):
        lat = north + (south - north) * row / (GRID - 1)
        for col in range(GRID):
            lon = west + (east - west) * col / (GRID - 1)
            value = pe3d.terrain_height(lat, lon) if pe3d else None
            if value is None:
                value = elevation.sample(lat, lon)
            else:
                from_pe3d += 1
            heights.append(max(-2.0, value))
    stats = {"gridPoints": GRID * GRID, "fromPe3d": from_pe3d,
             "fromSrtm": GRID * GRID - from_pe3d}

    # Suavização leve: costura MDT/SRTM e amacia degraus da grade.
    smooth = heights[:]
    for row in range(1, GRID - 1):
        for col in range(1, GRID - 1):
            i = row * GRID + col
            smooth[i] = (
                heights[i] * 4
                + heights[i - 1] + heights[i + 1]
                + heights[i - GRID] + heights[i + GRID]
            ) / 8

    def height_at(lat: float, lon: float) -> float:
        fx = (lon - west) / (east - west) * (GRID - 1)
        fy = (north - lat) / (north - south) * (GRID - 1)
        x0 = min(GRID - 2, max(0, int(math.floor(fx))))
        y0 = min(GRID - 2, max(0, int(math.floor(fy))))
        dx, dy = fx - x0, fy - y0
        i = y0 * GRID + x0
        return (
            smooth[i] * (1 - dx) * (1 - dy)
            + smooth[i + 1] * dx * (1 - dy)
            + smooth[i + GRID] * (1 - dx) * dy
            + smooth[i + GRID + 1] * dx * dy
        )

    return [round(h, 1) for h in smooth], height_at, stats


# ------------------------------------------------------------------- mundo
def parse_height(tags: dict) -> float:
    raw = str(tags.get("height", "")).replace(",", ".")
    match = re.search(r"[\d.]+", raw)
    if match:
        return max(2.5, min(60.0, float(match.group())))
    levels = tags.get("building:levels")
    if levels:
        try:
            return max(3.0, min(60.0, float(levels) * 3.0))
        except ValueError:
            pass
    kind = tags.get("building", "yes")
    if kind == "church" or tags.get("amenity") == "place_of_worship":
        return 14.0
    if kind in {"house", "residential"}:
        return 4.5
    # Casarão histórico típico de dois pavimentos. Altura estimada e
    # sinalizada como tal: o OSM raramente traz height nesta área.
    return 7.0


def clean_polygon(points: list[tuple[float, float]]) -> list[list[float]]:
    out: list[list[float]] = []
    for x, z in points:
        point = [round(x, 1), round(z, 1)]
        if not out or out[-1] != point:
            out.append(point)
    if len(out) > 1 and out[0] == out[-1]:
        out.pop()
    return out


def polygon_area(points: list[list[float]]) -> float:
    area = 0.0
    for i, (x, z) in enumerate(points):
        nx, nz = points[(i + 1) % len(points)]
        area += x * nz - nx * z
    return abs(area) / 2


def main() -> None:
    if not RAW.exists():
        raise SystemExit("Rode antes: python3 tools/fetch_osm.py")
    data = json.loads(RAW.read_text(encoding="utf-8"))
    elements = data.get("elements", [])

    # LiDAR PE3D (mosaico em data/raw/pe3d/, gitignored): alturas
    # reais (MDE-MDT) e terreno (MDT). Ausência não quebra o build:
    # alturas voltam a ser estimadas, terreno volta ao SRTM, e isso
    # é registrado no meta.
    pe3d = None
    try:
        from pe3d_heights import Pe3dHeights

        pe3d = Pe3dHeights()
        print(f"PE3D: {len(pe3d.sheets)} folhas no acervo (MDE+MDT, 1 m)")
    except Exception as error:  # noqa: BLE001 - build segue sem PE3D
        print(f"PE3D indisponível ({error}); alturas estimadas, terreno SRTM")

    elevation = Elevation()
    terrain, height_at, terrain_stats = build_terrain(elevation, pe3d)
    print(f"Terreno: {terrain_stats['fromPe3d']}/{terrain_stats['gridPoints']} "
          f"pontos do MDT/PE3D, {terrain_stats['fromSrtm']} do SRTM")

    buildings, roads, areas, pois = [], [], [], []
    seen_pois: set[tuple[str, int, int]] = set()

    def add_poi(name: str, category: str, lat: float, lon: float) -> None:
        x, z = project(lat, lon)
        key = (name.lower(), round(x / 25), round(z / 25))
        if key in seen_pois:
            return
        seen_pois.add(key)
        pois.append({
            "name": name, "category": category,
            "x": round(x, 1), "y": round(height_at(lat, lon), 1),
            "z": round(z, 1), "lat": lat, "lon": lon,
        })

    for element in elements:
        tags = element.get("tags", {}) or {}
        name = tags.get("name", "").strip()

        if element["type"] == "node":
            category = next(
                (tags[k] for k in ("amenity", "tourism", "shop", "historic", "leisure")
                 if k in tags),
                None,
            )
            if name and category and category != "bench":
                add_poi(name, category, element["lat"], element["lon"])
            continue

        geometries: list[list[dict]] = []
        if element.get("geometry"):
            geometries.append(element["geometry"])
        for member in element.get("members", []) or []:
            if member.get("geometry") and member.get("role") in {"outer", ""}:
                geometries.append(member["geometry"])

        for geometry in geometries:
            if len(geometry) < 2:
                continue
            latlon = [(p["lat"], p["lon"]) for p in geometry]
            projected = [project(lat, lon) for lat, lon in latlon]
            center_lat = sum(p[0] for p in latlon) / len(latlon)
            center_lon = sum(p[1] for p in latlon) / len(latlon)

            if "building" in tags:
                polygon = clean_polygon(projected)
                if len(polygon) >= 3 and polygon_area(polygon) >= 8:
                    height = parse_height(tags)
                    building = {
                        "id": element["id"],
                        "name": name or None,
                        "kind": tags.get("building", "yes"),
                        "height": height,
                        "base": round(height_at(center_lat, center_lon), 1),
                        "polygon": polygon,
                    }
                    if pe3d is not None:
                        is_church = building["kind"] == "church" or name.startswith(
                            ("Igreja", "Convento", "Mosteiro", "Catedral",
                             "Capela", "Santuário")
                        )
                        real = pe3d.height_for_polygon(
                            latlon, percentile=97.0 if is_church else 90.0
                        )
                        if real is not None:
                            building["height"] = real
                            # Ausência de hSrc = altura estimada.
                            building["hSrc"] = "pe3d"
                    buildings.append(building)
                    if name:
                        add_poi(name, tags.get("amenity") or tags.get("tourism")
                                or "building", center_lat, center_lon)
            elif "highway" in tags:
                kind = tags["highway"]
                roads.append({
                    "id": element["id"], "name": name or None, "kind": kind,
                    "width": ROAD_WIDTHS.get(kind, 5),
                    "points": [
                        [round(x, 1), round(height_at(lat, lon), 1), round(z, 1)]
                        for (lat, lon), (x, z) in zip(latlon, projected)
                    ],
                })
            elif any(k in tags for k in ("leisure", "natural", "landuse")):
                polygon = clean_polygon(projected)
                if len(polygon) >= 3 and polygon_area(polygon) >= 30:
                    kind = (tags.get("leisure") or tags.get("natural")
                            or tags.get("landuse"))
                    areas.append({
                        "name": name or None, "kind": kind,
                        "base": round(height_at(center_lat, center_lon), 1),
                        "polygon": polygon,
                    })
                    if name and kind in {"park", "garden"}:
                        add_poi(name, kind, center_lat, center_lon)

    landmarks = []
    for label, lat, lon in LANDMARKS:
        x, z = project(lat, lon)
        landmarks.append({
            "name": label, "x": round(x, 1),
            "y": round(height_at(lat, lon), 1), "z": round(z, 1),
            "lat": lat, "lon": lon,
        })

    min_x, min_z = project(BBOX[2], BBOX[1])
    max_x, max_z = project(BBOX[0], BBOX[3])
    world = {
        "meta": {
            "title": "Olinda Virtual — Sítio Histórico",
            "bbox": BBOX,
            "origin": {"lat": ORIGIN_LAT, "lon": ORIGIN_LON},
            "scale": "1 unidade = 1 metro",
            "osmBaseTimestamp": data.get("osm3s", {}).get("timestamp_osm_base"),
            "attribution": [
                "© OpenStreetMap contributors — ODbL 1.0 (openstreetmap.org/copyright)",
                "Terreno e altura de prédios (hSrc=pe3d): PE3D — Pernambuco Tridimensional/APAC, LiDAR (MDT e MDE-MDT)",
                "Elevação fora da cobertura PE3D: Terrain Tiles (Tilezen/Mapzen, AWS Open Data), incluindo SRTM/GMTED2010/ETOPO1",
            ],
            "pe3d": {
                "sheets": pe3d.sheet_codes if pe3d else [],
                "terrain": terrain_stats,
                "note": (
                    "Mosaico MDE+MDT do acervo local (data/raw/pe3d, "
                    "gitignored). Altura medida onde hSrc=pe3d; "
                    "terreno do MDT onde há cobertura, SRTM fora."
                ) if pe3d else "rasters ausentes em data/raw/pe3d",
            },
            "stats": {
                "buildings": len(buildings), "roads": len(roads),
                "areas": len(areas), "pois": len(pois),
                "namedRoads": len({r['name'] for r in roads if r['name']}),
                "heightsPe3d": sum(1 for b in buildings
                                   if b.get("hSrc") == "pe3d"),
                "heightsEstimated": sum(1 for b in buildings
                                        if b.get("hSrc") != "pe3d"),
            },
        },
        "terrain": {
            "grid": GRID, "minX": round(min_x, 1), "maxX": round(max_x, 1),
            "minZ": round(min_z, 1), "maxZ": round(max_z, 1),
            "heights": terrain,
        },
        "buildings": buildings,
        "roads": roads,
        "areas": areas,
        "pois": sorted(pois, key=lambda p: p["name"].lower()),
        "landmarks": landmarks,
    }

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(world, ensure_ascii=False, separators=(",", ":")),
                      encoding="utf-8")
    print(json.dumps(world["meta"]["stats"], ensure_ascii=False))
    print("Tipos de via:", Counter(r["kind"] for r in roads).most_common())
    print(f"Arquivo: {OUTPUT} ({OUTPUT.stat().st_size / 1e6:.2f} MB)")
    print(f"Terreno: altitude {min(terrain):.1f} m a {max(terrain):.1f} m")


if __name__ == "__main__":
    main()
