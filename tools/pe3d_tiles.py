#!/usr/bin/env python3
"""
Fase 4.1 do Olinda Virtual — eixo Salgadinho + orla de Olinda.

Pipeline reproduzível (100% Free, sem rasterio/pyproj):
  1. Lê os zips MDT/MDE do PE3D (LiDAR, UTM 25S, float32 1 m, nodata -9999)
     de um diretório local (nunca commitar os rasters; data/raw/ é gitignored).
  2. Baixa o OSM do bbox de expansão via Overpass (UMA query, User-Agent
     identificado, cache em data/raw/osm-4-1.json; 429 = parar e reportar).
  3. Gera, no MESMO schema de public/data/olinda-sitio-historico.json:
       - public/data/olinda-orla-salgadinho.json  (só o novo, dedupe por id OSM)
       - public/data/terrain-4-1.json             (grade MDT do bbox inteiro)
       - public/data/tiles-4-1-manifest.json      (tiles 256 m + metadados)
       - docs/FASE-4-1-DADOS.md                   (relatório numérico PT-BR)

Conversões implementadas aqui (transverse Mercator, série de Snyder):
  lat/lon (SIRGAS2000/WGS84) <-> UTM 25S (MC -33°, k0=0.9996, FE=500000,
  FN=10000000) e lat/lon <-> metros locais do mundo atual (origem
  lat -8.014, lon -34.8525; x=leste, z=sul), usando os metros-por-grau
  WGS84 na latitude da origem — a mesma convenção que reproduz os
  landmarks do mundo atual (resíduo medido e reportado).

Uso:
  python3 tools/pe3d_tiles.py [--pe3d-dir DIR] [--refresh-osm]
  PE3D_DIR=/caminho/para/pe3d python3 tools/pe3d_tiles.py

Default do PE3D: $PE3D_DIR, senão data/raw/pe3d do repo se existir,
senão ../../olinda-virtual-pe3d/data/raw/pe3d (relativo a tools/).
Dependências: numpy + Pillow (leitura do .tif float32).
"""
from __future__ import annotations

import argparse
import io
import json
import math
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from collections import Counter
from datetime import date
from pathlib import Path

import numpy as np
from PIL import Image

# ---------------------------------------------------------------- constantes
REPO = Path(__file__).resolve().parent.parent
# Bbox de expansão 4.1: lat sul..norte, lon oeste..leste (proposto na tarefa;
# cobre Salgadinho -8.0249,-34.8644, Varadouro, orla Bairro Novo/Casa
# Caiada/Rio Doce sul e Peixinhos norte, e contém o bbox atual inteiro).
BBOX = (-8.048, -34.878, -8.004, -34.838)  # south, west, north, east
ORIGIN_LAT, ORIGIN_LON = -8.014, -34.8525
TERRAIN_GRID = 349            # dx≈12,7 m, dz≈14,0 m no bbox (grade quadrada)
SEA_FILL = -1.5               # nodata/mar no terreno (valor baixo declarado)
TILE = 256.0
USER_AGENT = "OlindaVirtual/4.1 (pipeline de dados; contato via repo local)"
OVERPASS_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.nchc.org.tw/api/interpreter",
]

# Larguras por classe: as do mundo atual (inspecionadas em
# olinda-sitio-historico.json); classes novas marcadas com * são extensão
# declarada no mesmo padrão.
ROAD_WIDTH = {
    "motorway": 16.0,      # *
    "trunk": 14.0, "primary": 12.0, "secondary": 10.0, "tertiary": 8.0,
    "busway": 7.0, "primary_link": 7.0, "secondary_link": 7.0,
    "trunk_link": 7.0, "tertiary_link": 7.0, "motorway_link": 7.0,  # *
    "residential": 6.5, "unclassified": 6.0, "living_street": 5.5,
    "pedestrian": 5.0, "service": 4.5, "track": 3.0,  # *
    "steps": 2.4, "cycleway": 2.4, "footway": 2.2, "path": 1.8,
    "corridor": 2.0,       # *
    "construction": 6.0, "raceway": 8.0, "services": 6.0,  # *
}
ROAD_SKIP = {"proposed", "abandoned", "planned", "razed", "demolished"}

# Áreas: tag OSM -> kind do schema atual.
AREA_KIND = {
    ("leisure", "park"): "park", ("leisure", "pitch"): "pitch",
    ("leisure", "garden"): "garden",
    ("leisure", "nature_reserve"): "nature_reserve",
    ("leisure", "swimming_pool"): "swimming_pool",
    ("leisure", "fitness_station"): "fitness_station",
    ("leisure", "common"): "grass",
    ("natural", "beach"): "beach", ("natural", "wood"): "wood",
    ("natural", "water"): "water", ("natural", "grassland"): "grass",
    ("natural", "scrub"): "wood", ("natural", "cliff"): "cliff",
    ("natural", "tree_row"): "tree_row",
    ("landuse", "grass"): "grass", ("landuse", "forest"): "forest",
    ("landuse", "cemetery"): "cemetery",
    ("landuse", "residential"): "residential",
    ("landuse", "industrial"): "industrial",
    ("landuse", "brownfield"): "brownfield",
    ("landuse", "construction"): "construction",
    ("landuse", "military"): "military",
    ("landuse", "meadow"): "grass",
    ("landuse", "recreation_ground"): "park",
    ("landuse", "village_green"): "grass",
}

# POIs nomeados relevantes: categoria (valor da tag) -> grupo do schema atual.
POI_GROUPS = {}
for _g, _cats in {
    "alimentacao": "restaurant cafe bar pub fast_food ice_cream food_court "
                   "nightclub bbq biergarten".split(),
    "comercio": "fuel marketplace bank".split(),
    "publico": "townhall government police fire_station library "
               "community_centre social_facility post_office courthouse "
               "public_bookcase bus_station ferry_terminal school "
               "university college kindergarten".split(),
    "religiao": ["place_of_worship"],
    "saude": "clinic hospital pharmacy dentist doctors".split(),
    "cultura_turismo": "museum gallery attraction viewpoint information "
                       "artwork zoo theme_park aquarium castle monument "
                       "memorial fort ruins archaeological_site church "
                       "theatre cinema arts_centre".split(),
    "hospedagem": "hotel hostel guest_house motel apartment chalet".split(),
    "lazer": "park beach_resort marina stadium sports_centre fitness_centre "
             "nature_reserve water_park".split(),
    "servicos": "office company".split(),
}.items():
    for _c in _cats:
        POI_GROUPS[_c] = _g

ATTRIBUTION = [
    "© OpenStreetMap contributors — ODbL 1.0 (openstreetmap.org/copyright)",
    "Terreno e altura de prédios (hSrc=pe3d): PE3D — Pernambuco "
    "Tridimensional; citação obrigatória ao Governo de Pernambuco e à "
    "Secretaria de Desenvolvimento Econômico (MDT e MDE LiDAR)",
]

# ------------------------------------------------- projeção / conversões
A = 6378137.0                       # WGS84 (SIRGAS2000/GRS80 difere < 1 mm aqui)
F = 1.0 / 298.257223563
E2 = F * (2 - F)
K0, FE, FN = 0.9996, 500000.0, 10000000.0
LON0_UTM = -33.0                    # meridiano central da zona 25S


def latlon_to_utm(lat: float, lon: float) -> tuple[float, float]:
    phi, lam = math.radians(lat), math.radians(lon - LON0_UTM)
    ep2 = E2 / (1 - E2)
    n = A / math.sqrt(1 - E2 * math.sin(phi) ** 2)
    t = math.tan(phi) ** 2
    c = ep2 * math.cos(phi) ** 2
    a_ = lam * math.cos(phi)
    m = A * ((1 - E2 / 4 - 3 * E2 ** 2 / 64 - 5 * E2 ** 3 / 256) * phi
             - (3 * E2 / 8 + 3 * E2 ** 2 / 32 + 45 * E2 ** 3 / 1024)
             * math.sin(2 * phi)
             + (15 * E2 ** 2 / 256 + 45 * E2 ** 3 / 1024)
             * math.sin(4 * phi)
             - (35 * E2 ** 3 / 3072) * math.sin(6 * phi))
    e = FE + K0 * n * (a_ + (1 - t + c) * a_ ** 3 / 6
                       + (5 - 18 * t + t ** 2 + 72 * c - 58 * ep2)
                       * a_ ** 5 / 120)
    nn = FN + K0 * (m + n * math.tan(phi) * (
        a_ ** 2 / 2 + (5 - t + 9 * c + 4 * c ** 2) * a_ ** 4 / 24
        + (61 - 58 * t + t ** 2 + 600 * c - 330 * ep2) * a_ ** 6 / 720))
    return e, nn


def utm_to_latlon(e: float, nn: float) -> tuple[float, float]:
    ep2 = E2 / (1 - E2)
    m = (nn - FN) / K0
    mu = m / (A * (1 - E2 / 4 - 3 * E2 ** 2 / 64 - 5 * E2 ** 3 / 256))
    e1 = (1 - math.sqrt(1 - E2)) / (1 + math.sqrt(1 - E2))
    phi1 = (mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * math.sin(2 * mu)
            + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * math.sin(4 * mu)
            + (151 * e1 ** 3 / 96) * math.sin(6 * mu)
            + (1097 * e1 ** 4 / 512) * math.sin(8 * mu))
    n1 = A / math.sqrt(1 - E2 * math.sin(phi1) ** 2)
    r1 = A * (1 - E2) / (1 - E2 * math.sin(phi1) ** 2) ** 1.5
    t1 = math.tan(phi1) ** 2
    c1 = ep2 * math.cos(phi1) ** 2
    d = (e - FE) / (n1 * K0)
    lat = phi1 - (n1 * math.tan(phi1) / r1) * (
        d ** 2 / 2 - (5 + 3 * t1 + 10 * c1 - 4 * c1 ** 2 - 9 * ep2)
        * d ** 4 / 24
        + (61 + 90 * t1 + 298 * c1 + 45 * t1 ** 2 - 252 * ep2
           - 3 * c1 ** 2) * d ** 6 / 720)
    lon = math.radians(LON0_UTM) + (
        d - (1 + 2 * t1 + c1) * d ** 3 / 6
        + (5 - 2 * c1 + 28 * t1 - 8 * c1 ** 2 + 8 * ep2 + 24 * t1 ** 2)
        * d ** 5 / 120) / math.cos(phi1)
    return math.degrees(lat), math.degrees(lon)


_phi0 = math.radians(ORIGIN_LAT)
M_PER_DEG_LON = (math.pi / 180 * A * math.cos(_phi0)
                 / math.sqrt(1 - E2 * math.sin(_phi0) ** 2))
M_PER_DEG_LAT = (math.pi / 180 * A * (1 - E2)
                 / (1 - E2 * math.sin(_phi0) ** 2) ** 1.5)


def latlon_to_local(lat: float, lon: float) -> tuple[float, float]:
    return ((lon - ORIGIN_LON) * M_PER_DEG_LON,
            (ORIGIN_LAT - lat) * M_PER_DEG_LAT)


def local_to_latlon(x: float, z: float) -> tuple[float, float]:
    return (ORIGIN_LAT - z / M_PER_DEG_LAT,
            ORIGIN_LON + x / M_PER_DEG_LON)


def r1(v: float) -> float:
    return round(float(v), 1)


# ------------------------------------------------------------------- PE3D
class Sheet:
    """Uma folha MDT ou MDE recortada à janela de interesse (UTM)."""

    def __init__(self, name, arr, e0, n0):
        self.name, self.arr, self.e0, self.n0 = name, arr, e0, n0
        self.h, self.w = arr.shape

    def sample(self, es, ns, out):
        col = np.floor(es - self.e0 + 0.5).astype(np.int64)
        row = np.floor(self.n0 - ns + 0.5).astype(np.int64)
        ok = (np.isnan(out) & (col >= 0) & (col < self.w)
              & (row >= 0) & (row < self.h))
        if ok.any():
            vals = self.arr[row[ok], col[ok]].astype(np.float64)
            vals[vals <= -9000] = np.nan
            out[ok] = vals


def load_pe3d(pe3d_dir: Path, utm_window):
    """Carrega só as folhas MDT/MDE que intersectam a janela UTM."""
    e_min, n_min, e_max, n_max = utm_window
    sheets = {"MDT": [], "MDE": []}
    used = []
    for kind in ("MDT", "MDE"):
        for zpath in sorted(pe3d_dir.glob(f"{kind}-*.zip")):
            with zipfile.ZipFile(zpath) as zf:
                names = zf.namelist()
                tfw = [n for n in names if n.endswith(".tfw")][0]
                tif = [n for n in names if n.endswith(".tif")][0]
                v = zf.read(tfw).decode().split()
                px, e0, n0 = float(v[0]), float(v[4]), float(v[5])
                with Image.open(io.BytesIO(zf.read(tif))) as im:
                    w, h = im.size
                    # janela de pixels que intersecta o interesse (+ margem)
                    c0 = max(0, int(math.floor((e_min - e0) / px)))
                    c1 = min(w, int(math.ceil((e_max - e0) / px)) + 1)
                    r0 = max(0, int(math.floor((n0 - n_max) / px)))
                    r1_ = min(h, int(math.ceil((n0 - n_min) / px)) + 1)
                    if c1 <= c0 or r1_ <= r0:
                        continue
                    arr = np.array(im, dtype=np.float32)[r0:r1_, c0:c1].copy()
            sheets[kind].append(Sheet(
                zpath.stem[len(kind) + 1:], arr,
                e0 + c0 * px, n0 - r0 * px))
            if kind == "MDT":
                used.append(zpath.stem[len(kind) + 1:])
    if not sheets["MDT"] or not sheets["MDE"]:
        raise SystemExit(f"PE3D sem folhas MDT/MDE na janela em {pe3d_dir}")
    return sheets, sorted(used)


def sample_raster(sheets, es, ns):
    out = np.full(np.shape(es), np.nan, dtype=np.float64)
    for sh in sheets:
        sh.sample(np.asarray(es, dtype=np.float64),
                  np.asarray(ns, dtype=np.float64), out)
    return out


def sample_latlon(sheets, lat, lon):
    e, n = latlon_to_utm(lat, lon)
    v = sample_raster(sheets, np.array([e]), np.array([n]))[0]
    return None if math.isnan(v) else float(v)


# ------------------------------------------------------------------- OSM
def overpass_query() -> str:
    s, w, n, e = BBOX
    bb = f"({s},{w},{n},{e})"
    parts = [
        f'way["building"]{bb};', f'relation["building"]{bb};',
        f'way["highway"]{bb};',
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
    for key in ("amenity", "shop", "tourism", "leisure", "historic",
                "office", "healthcare"):
        parts.append(f'node["{key}"]{bb};')
        parts.append(f'way["{key}"]{bb};')
    parts.append(f'node["place"~"^(suburb|neighbourhood|quarter)$"]{bb};')
    parts.append(f'node["natural"="beach"]{bb};')
    return "[out:json][timeout:180];\n(\n" + "\n".join(parts) + "\n);\nout geom;"


def fetch_osm(cache: Path, refresh: bool):
    if cache.exists() and not refresh:
        print(f"OSM: cache {cache} ({cache.stat().st_size} bytes)")
        return json.loads(cache.read_text()), "cache local"
    query = overpass_query()
    last_err = None
    for endpoint in OVERPASS_ENDPOINTS:
        print(f"OSM: Overpass {endpoint} (uma query, bbox {BBOX})")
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
                    "sem nova tentativa. Rode de novo mais tarde.")
            last_err = f"{endpoint}: HTTP {exc.code}"
            print(f"  falhou ({last_err}); tentando próximo endpoint")
            continue
        except Exception as exc:  # rede/timeout: próximo endpoint público
            last_err = f"{endpoint}: {exc}"
            print(f"  falhou ({last_err}); tentando próximo endpoint")
            continue
        cache.parent.mkdir(parents=True, exist_ok=True)
        cache.write_bytes(raw)
        print(f"  ok: {len(raw)} bytes -> cache {cache}")
        return json.loads(raw), endpoint
    raise SystemExit(f"Overpass falhou em todos os endpoints: {last_err}")


def ring_of_way(el):
    geom = el.get("geometry") or []
    pts = [(g["lat"], g["lon"]) for g in geom]
    if len(pts) >= 2 and pts[0] == pts[-1]:
        pts = pts[:-1]
    return pts


def outer_rings(el):
    """Anéis externos de uma relação multipolygon (costura por pontas)."""
    chains = []
    for m in el.get("members", []):
        if m.get("type") != "way" or m.get("role") not in ("outer", "", None):
            continue
        pts = [(g["lat"], g["lon"]) for g in m.get("geometry", [])]
        if len(pts) >= 2:
            chains.append(pts)
    # costura cadeias que compartilham ponta (coords arredondadas a 7 casas)
    def key(p):
        return (round(p[0], 7), round(p[1], 7))
    merged = True
    while merged:
        merged = False
        for i in range(len(chains)):
            for j in range(len(chains)):
                if i == j:
                    continue
                a, b = chains[i], chains[j]
                if key(a[-1]) == key(b[0]):
                    chains[i] = a + b[1:]
                elif key(a[-1]) == key(b[-1]):
                    chains[i] = a + b[::-1][1:]
                elif key(a[0]) == key(b[-1]):
                    chains[i] = b + a[1:]
                elif key(a[0]) == key(b[0]):
                    chains[i] = b[::-1] + a[1:]
                else:
                    continue
                del chains[j]
                merged = True
                break
            if merged:
                break
    rings = []
    for pts in chains:
        if len(pts) >= 2 and key(pts[0]) == key(pts[-1]):
            pts = pts[:-1]
        if len(pts) >= 3:
            rings.append(pts)
    return rings


def centroid_latlon(pts):
    return (sum(p[0] for p in pts) / len(pts),
            sum(p[1] for p in pts) / len(pts))


def polygon_area_m2(pts_latlon):
    xy = [latlon_to_local(lat, lon) for lat, lon in pts_latlon]
    return abs(sum(xy[i][0] * xy[(i + 1) % len(xy)][1]
                   - xy[(i + 1) % len(xy)][0] * xy[i][1]
                   for i in range(len(xy)))) / 2


def clip_ring_bbox(ring):
    """Sutherland–Hodgman: recorta anel (lat,lon) ao bbox de expansão."""
    s_, w_, n_, e_ = BBOX
    poly = [(lon, lat) for lat, lon in ring]
    for inside, intersect in [
            (lambda p: p[0] >= w_,
             lambda a, b: (w_, a[1] + (b[1] - a[1]) * (w_ - a[0]) / (b[0] - a[0]))),
            (lambda p: p[0] <= e_,
             lambda a, b: (e_, a[1] + (b[1] - a[1]) * (e_ - a[0]) / (b[0] - a[0]))),
            (lambda p: p[1] >= s_,
             lambda a, b: (a[0] + (b[0] - a[0]) * (s_ - a[1]) / (b[1] - a[1]), s_)),
            (lambda p: p[1] <= n_,
             lambda a, b: (a[0] + (b[0] - a[0]) * (n_ - a[1]) / (b[1] - a[1]), n_))]:
        if not poly:
            break
        out = []
        prev = poly[-1]
        for cur in poly:
            if inside(cur):
                if not inside(prev):
                    out.append(intersect(prev, cur))
                out.append(cur)
            elif inside(prev):
                out.append(intersect(prev, cur))
            prev = cur
        poly = out
    return [(lat, lon) for lon, lat in poly]


def clip_line_bbox(pts):
    """Recorta polilinha (lat,lon) ao bbox; devolve o maior trecho contínuo."""
    s_, w_, n_, e_ = BBOX
    def inside(p):
        return s_ <= p[0] <= n_ and w_ <= p[1] <= e_
    def cut(a, b):
        # ponto de cruzamento do segmento a->b com a borda do bbox
        t_best = 1.0
        for axis, lo, hi in ((0, s_, n_), (1, w_, e_)):
            d = b[axis] - a[axis]
            if d == 0:
                continue
            for bound in (lo, hi):
                t = (bound - a[axis]) / d
                if 0 <= t <= 1:
                    q = (a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]))
                    if s_ - 1e-9 <= q[0] <= n_ + 1e-9 and \
                            w_ - 1e-9 <= q[1] <= e_ + 1e-9:
                        t_best = min(t_best, t)
        return (a[0] + t_best * (b[0] - a[0]),
                a[1] + t_best * (b[1] - a[1]))
    segments, cur = [], []
    for i, p in enumerate(pts):
        if inside(p):
            if not cur and i > 0 and not inside(pts[i - 1]):
                cur.append(cut(pts[i - 1], p))
            cur.append(p)
        else:
            if cur:
                cur.append(cut(pts[i - 1], p))
                segments.append(cur); cur = []
    if cur:
        segments.append(cur)
    segments = [seg for seg in segments if len(seg) >= 2]
    return max(segments, key=len) if segments else []


# ------------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[1])
    ap.add_argument("--pe3d-dir", default=os.environ.get("PE3D_DIR"))
    ap.add_argument("--refresh-osm", action="store_true",
                    help="ignora o cache e baixa do Overpass de novo")
    args = ap.parse_args()

    if args.pe3d_dir:
        pe3d_dir = Path(args.pe3d_dir)
    elif (REPO / "data/raw/pe3d").is_dir():
        pe3d_dir = REPO / "data/raw/pe3d"
    else:
        pe3d_dir = (REPO / "tools/../../olinda-virtual-pe3d/data/raw/pe3d")
    pe3d_dir = pe3d_dir.resolve()
    if not pe3d_dir.is_dir():
        raise SystemExit(f"Diretório PE3D não existe: {pe3d_dir}")

    current = json.loads(
        (REPO / "public/data/olinda-sitio-historico.json").read_text())
    cur_building_ids = {b["id"] for b in current["buildings"]}
    cur_road_ids = {r["id"] for r in current["roads"]}
    cur_poi_ids = {p["id"] for p in current["pois"]}
    cur_landmark_names = {l["name"] for l in current["landmarks"]}
    cur_area_keys = set()
    for a in current["areas"]:
        cx = sum(p[0] for p in a["polygon"]) / len(a["polygon"])
        cz = sum(p[1] for p in a["polygon"]) / len(a["polygon"])
        cur_area_keys.add((a["kind"], a["name"], round(cx / 25), round(cz / 25)))

    osm, osm_source = fetch_osm(REPO / "data/raw/osm-4-1.json",
                                args.refresh_osm)
    elements = osm.get("elements", [])
    osm_ts = osm.get("osm3s", {}).get("timestamp_osm_base")
    print(f"OSM: {len(elements)} elementos (base {osm_ts}, fonte {osm_source})")

    # janela UTM do bbox + margem (inclui Marco Zero p/ conferência)
    corners = [latlon_to_utm(lat, lon)
               for lat in (BBOX[0], BBOX[2]) for lon in (BBOX[1], BBOX[3])]
    margin = 2500.0
    window = (min(c[0] for c in corners) - margin,
              min(c[1] for c in corners) - margin,
              max(c[0] for c in corners) + margin,
              max(c[1] for c in corners) + margin)
    sheets, pe3d_sheets = load_pe3d(pe3d_dir, window)
    print(f"PE3D: folhas MDT na janela: {pe3d_sheets}")

    # ------------------------------------------------ terreno expandido
    min_x, max_z = latlon_to_local(BBOX[0], BBOX[1])   # SO: x mín, z máx
    max_x, min_z = latlon_to_local(BBOX[2], BBOX[3])   # NE: x máx, z mín
    g = TERRAIN_GRID
    xs = np.linspace(min_x, max_x, g)
    zs = np.linspace(min_z, max_z, g)                  # norte -> sul
    heights = np.empty(g * g, dtype=np.float64)
    nodata_pts = 0
    import warnings
    # mediana local: janela 15x15 m, passo 3 m (25 amostras) por ponto
    offs = np.arange(-6, 7, 3, dtype=np.float64)
    for row, z in enumerate(zs):
        lat_row = ORIGIN_LAT - z / M_PER_DEG_LAT
        # UTM dos pontos da linha (conversão exata por ponto)
        es = np.empty(g); ns = np.empty(g)
        for col, x in enumerate(xs):
            es[col], ns[col] = latlon_to_utm(
                lat_row, ORIGIN_LON + x / M_PER_DEG_LON)
        samples = []
        for de in offs:
            for dn in offs:
                samples.append(sample_raster(sheets["MDT"], es + de, ns + dn))
        stack = np.vstack(samples)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)
            med = np.nanmedian(stack, axis=0)
        nodata_pts += int(np.isnan(med).sum())
        heights[row * g:(row + 1) * g] = med
    # Nodata tratado: o acervo PE3D local NÃO cobre uma faixa do bbox
    # (folhas entre as linhas A/C não baixadas) e o mar longe da costa é
    # nodata. Preenchimento harmônico (Laplace) a partir das bordas
    # válidas: no mar herda os valores MDT de mar (~-0,6 m); na faixa
    # sem folha interpola norte-sul (declarado, não é medição).
    grid_h = heights.reshape(g, g)
    filled_mask = np.isnan(grid_h)
    if filled_mask.all():
        grid_h[:] = SEA_FILL
    elif filled_mask.any():
        work = np.where(filled_mask, 0.0, grid_h)
        # chute inicial por média dos válidos + difusão multigrid simples:
        # resolve numa grade grossa (fator 4) e refina na fina.
        def diffuse(arr, fixed, iters):
            for _ in range(iters):
                pad = np.pad(arr, 1, mode="edge")
                avg = 0.25 * (pad[:-2, 1:-1] + pad[2:, 1:-1]
                              + pad[1:-1, :-2] + pad[1:-1, 2:])
                arr = np.where(fixed, arr, avg)
            return arr
        fixed = ~filled_mask
        work[filled_mask] = float(np.nanmean(grid_h))
        cg = (g + 3) // 4
        coarse = np.zeros((cg, cg)); cfixed = np.zeros((cg, cg), bool)
        for i in range(cg):
            for j in range(cg):
                block = grid_h[i*4:(i+1)*4, j*4:(j+1)*4]
                if np.isfinite(block).any():
                    coarse[i, j] = float(np.nanmean(block)); cfixed[i, j] = True
                else:
                    coarse[i, j] = float(np.nanmean(grid_h))
        coarse = diffuse(coarse, cfixed, 3000)
        up = np.kron(coarse, np.ones((4, 4)))[:g, :g]
        work = np.where(fixed, work, up)
        work = diffuse(work, fixed, 600)
        grid_h = work
        heights = grid_h.ravel()
    terrain = {
        "grid": g, "minX": r1(min_x), "maxX": r1(max_x),
        "minZ": r1(min_z), "maxZ": r1(max_z),
        "heights": [r1(v) for v in heights],
    }
    dx = (max_x - min_x) / (g - 1); dz = (max_z - min_z) / (g - 1)
    print(f"Terreno: grade {g}x{g}, dx={dx:.2f} m dz={dz:.2f} m, "
          f"nodata {nodata_pts}/{g*g} preenchido por interpolação "
          f"harmônica (faixa sem folha PE3D + mar)")

    def terrain_at(x, z):
        col = min(g - 1, max(0, round((x - min_x) / dx)))
        row = min(g - 1, max(0, round((z - min_z) / dz)))
        return float(heights[row * g + col])

    # ------------------------------------------------ classificação OSM
    buildings, roads, areas, pois, landmarks = [], [], [], [], []
    seen_area_keys = set(cur_area_keys)
    stats = Counter()

    def add_poi(el, tags, lat, lon):
        name = tags.get("name")
        if not name or not (BBOX[0] <= lat <= BBOX[2]
                            and BBOX[1] <= lon <= BBOX[3]):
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
            elif val in POI_GROUPS:
                category, group = val, POI_GROUPS[val]
            if category:
                break
        if not category:
            return
        poi_id = f"osm-{el['type']}-{el['id']}"
        if poi_id in cur_poi_ids:
            stats["pois_dedupe"] += 1
            return
        x, z = latlon_to_local(lat, lon)
        y = sample_latlon(sheets["MDT"], lat, lon)
        poi = {"id": poi_id, "name": name, "category": category,
               "group": group, "x": r1(x), "y": r1(y if y is not None
               else terrain_at(x, z)), "z": r1(z),
               "lat": round(lat, 7), "lon": round(lon, 7)}
        if tags.get("addr:street"):
            poi["address"] = (f"{tags['addr:street']}, "
                              f"{tags['addr:housenumber']}"
                              if tags.get("addr:housenumber")
                              else tags["addr:street"])
        if tags.get("phone") or tags.get("contact:phone"):
            poi["phone"] = tags.get("phone") or tags.get("contact:phone")
        if tags.get("opening_hours"):
            poi["openingHours"] = tags["opening_hours"]
        pois.append(poi)

    def measure_building(pts_latlon):
        """base=mediana MDT na planta; altura=p90(MDE-MDT). (base, altura|None)"""
        utm = [latlon_to_utm(lat, lon) for lat, lon in pts_latlon]
        es_v = np.array([p[0] for p in utm]); ns_v = np.array([p[1] for p in utm])
        area = polygon_area_m2(pts_latlon)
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
        if not inside.any():  # planta minúscula: centroide
            px = np.array([es_v.mean()]); py = np.array([ns_v.mean()])
            inside = np.array([True])
        mdt = sample_raster(sheets["MDT"], px[inside], py[inside])
        mde = sample_raster(sheets["MDE"], px[inside], py[inside])
        valid_mdt = mdt[~np.isnan(mdt)]
        base = float(np.median(valid_mdt)) if len(valid_mdt) else None
        pair = (~np.isnan(mdt)) & (~np.isnan(mde))
        height = None
        if pair.sum() >= 4:
            diff = mde[pair] - mdt[pair]
            p90 = float(np.percentile(diff, 90))
            if p90 >= 1.0:      # retorno real de telhado no LiDAR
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
        return 7.0   # mesmo estimado fixo do mundo atual

    for el in elements:
        tags = el.get("tags") or {}
        etype, eid = el["type"], el["id"]

        # ---- prédios (nome do OSM NÃO entra: marca não vira nome de prédio)
        if "building" in tags and tags["building"] != "no":
            if eid in cur_building_ids:
                stats["buildings_dedupe"] += 1
            else:
                rings = (outer_rings(el) if etype == "relation"
                         else [ring_of_way(el)])
                rings = [r for r in rings if len(r) >= 3]
                if rings:
                    ring = clip_ring_bbox(max(rings, key=polygon_area_m2))
                if rings and len(ring) >= 3:
                    base, height = measure_building(ring)
                    clat, clon = centroid_latlon(ring)
                    cx, cz = latlon_to_local(clat, clon)
                    if base is None:
                        base = terrain_at(cx, cz)
                        stats["buildings_base_terreno"] += 1
                    b = {"id": eid, "name": None,
                         "kind": tags["building"],
                         "height": r1(height if height is not None
                                      else fallback_height(tags)),
                         "base": r1(base),
                         "polygon": [[r1(x), r1(z)] for x, z in
                                     (latlon_to_local(lat, lon)
                                      for lat, lon in ring)],
                         "hSrc": "pe3d" if height is not None else "estimado"}
                    buildings.append(b)
                    stats[f"hSrc_{b['hSrc']}"] += 1
            # prédio nomeado também pode ser POI (ex.: mercado, igreja)
            if tags.get("name") and any(k in tags for k in
                    ("amenity", "shop", "tourism", "leisure", "historic",
                     "office", "healthcare")):
                rings = (outer_rings(el) if etype == "relation"
                         else [ring_of_way(el)])
                rings = [r for r in rings if len(r) >= 3]
                if rings:
                    add_poi(el, tags, *centroid_latlon(
                        max(rings, key=polygon_area_m2)))
            continue

        # ---- vias
        if etype == "way" and "highway" in tags:
            kind = tags["highway"]
            if kind in ROAD_SKIP:
                stats["roads_skip"] += 1
                continue
            if eid in cur_road_ids:
                stats["roads_dedupe"] += 1
                continue
            geom = [{"lat": lat, "lon": lon} for lat, lon in clip_line_bbox(
                [(p["lat"], p["lon"]) for p in el.get("geometry") or []])]
            if len(geom) < 2:
                stats["roads_fora_do_bbox"] += 1
                continue
            es = np.array([latlon_to_utm(p["lat"], p["lon"])[0] for p in geom])
            ns = np.array([latlon_to_utm(p["lat"], p["lon"])[1] for p in geom])
            ys = sample_raster(sheets["MDT"], es, ns)
            points = []
            for i, p in enumerate(geom):
                x, z = latlon_to_local(p["lat"], p["lon"])
                y = ys[i] if not math.isnan(ys[i]) else terrain_at(x, z)
                if math.isnan(ys[i]):
                    stats["road_points_sem_mdt"] += 1
                points.append([r1(x), r1(y), r1(z)])
            roads.append({"id": eid, "name": tags.get("name"), "kind": kind,
                          "width": ROAD_WIDTH.get(kind, 5.5),
                          "points": points})
            continue

        # ---- áreas
        area_kind = None
        for key in ("leisure", "natural", "landuse"):
            if (key, tags.get(key)) in AREA_KIND:
                area_kind = AREA_KIND[(key, tags[key])]
                break
        if area_kind and etype in ("way", "relation"):
            rings = (outer_rings(el) if etype == "relation"
                     else [ring_of_way(el)])
            for ring in [clip_ring_bbox(r) for r in rings if len(r) >= 3]:
                if len(ring) < 3:
                    continue
                poly = [[r1(x), r1(z)] for x, z in
                        (latlon_to_local(lat, lon) for lat, lon in ring)]
                cx = sum(p[0] for p in poly) / len(poly)
                cz = sum(p[1] for p in poly) / len(poly)
                key = (area_kind, tags.get("name"),
                       round(cx / 25), round(cz / 25))
                if key in seen_area_keys:
                    stats["areas_dedupe"] += 1
                    continue
                seen_area_keys.add(key)
                clat, clon = centroid_latlon(ring)
                base = sample_latlon(sheets["MDT"], clat, clon)
                areas.append({
                    "name": tags.get("name"), "kind": area_kind,
                    "base": r1(base if base is not None
                               else terrain_at(cx, cz)),
                    "polygon": poly})
            # parque/praia nomeados também são POI/landmark (abaixo)

        # ---- POIs nomeados (node ou way com centroide)
        if any(k in tags for k in ("amenity", "shop", "tourism", "leisure",
                                   "historic", "office", "healthcare")):
            if etype == "node":
                add_poi(el, tags, el["lat"], el["lon"])
            elif etype == "way":
                ring = ring_of_way(el)
                if len(ring) >= 3:
                    add_poi(el, tags, *centroid_latlon(ring))

        # ---- landmarks novos: bairro (place) e praia nomeada, só OSM real
        lm_name = tags.get("name")
        if lm_name and lm_name not in cur_landmark_names:
            lat = lon = None
            if etype == "node" and (tags.get("place") in
                    ("suburb", "neighbourhood", "quarter")
                    or tags.get("natural") == "beach"):
                lat, lon = el["lat"], el["lon"]
            elif etype in ("way", "relation") \
                    and tags.get("natural") == "beach":
                rings = (outer_rings(el) if etype == "relation"
                         else [ring_of_way(el)])
                rings = [r for r in rings if len(r) >= 3]
                if rings:
                    lat, lon = centroid_latlon(max(rings, key=polygon_area_m2))
            if lat is not None and BBOX[0] <= lat <= BBOX[2] \
                    and BBOX[1] <= lon <= BBOX[3] and not any(
                    l["name"] == lm_name for l in landmarks):
                x, z = latlon_to_local(lat, lon)
                y = sample_latlon(sheets["MDT"], lat, lon)
                landmarks.append({
                    "name": lm_name, "x": r1(x),
                    "y": r1(y if y is not None else terrain_at(x, z)),
                    "z": r1(z), "lat": round(lat, 7), "lon": round(lon, 7)})

    # ------------------------------------------------ conferências
    checks = []
    for name, lat, lon in [
            ("Quatro Cantos", -8.0147051, -34.8527961),
            ("Alto da Sé", -8.0129859, -34.8519795),
            ("Salgadinho (coord. do doc do corredor)", -8.0249, -34.8644),
            ("Marco Zero", -8.0629, -34.87151)]:
        e, n = latlon_to_utm(lat, lon)
        lat2, lon2 = utm_to_latlon(e, n)
        x, z = latlon_to_local(lat, lon)
        lat3, lon3 = local_to_latlon(x, z)
        err_utm = math.hypot((lat2 - lat) * M_PER_DEG_LAT,
                             (lon2 - lon) * M_PER_DEG_LON)
        err_local = math.hypot((lat3 - lat) * M_PER_DEG_LAT,
                               (lon3 - lon) * M_PER_DEG_LON)
        mdt = sample_latlon(sheets["MDT"], lat, lon)
        checks.append({"name": name, "lat": lat, "lon": lon,
                       "utmE": round(e, 2), "utmN": round(n, 2),
                       "localX": r1(x), "localZ": r1(z),
                       "errRoundtripUtmM": round(err_utm, 6),
                       "errRoundtripLocalM": round(err_local, 6),
                       "mdtM": None if mdt is None else r1(mdt)})
    # resíduo da convenção local contra os landmarks do mundo atual
    residuals = []
    for lm in current["landmarks"]:
        x, z = latlon_to_local(lm["lat"], lm["lon"])
        residuals.append(math.hypot(x - lm["x"], z - lm["z"]))
    max_residual = max(residuals) if residuals else None

    # ------------------------------------------------ tiles 256 m
    tile_map = {}

    def tile_add(x, z, field):
        tx, tz = math.floor(x / TILE), math.floor(z / TILE)
        t = tile_map.setdefault((tx, tz), {
            "id": f"tile_{tx}_{tz}", "tx": tx, "tz": tz,
            "bbox": [tx * TILE, tz * TILE, (tx + 1) * TILE, (tz + 1) * TILE],
            "center": [tx * TILE + TILE / 2, tz * TILE + TILE / 2],
            "buildings": 0, "roads": 0, "areas": 0,
            "dataFile": "olinda-orla-salgadinho.json"})
        t[field] += 1

    for b in buildings:
        tile_add(sum(p[0] for p in b["polygon"]) / len(b["polygon"]),
                 sum(p[1] for p in b["polygon"]) / len(b["polygon"]),
                 "buildings")
    for r in roads:
        tile_add(sum(p[0] for p in r["points"]) / len(r["points"]),
                 sum(p[2] for p in r["points"]) / len(r["points"]), "roads")
    for a in areas:
        tile_add(sum(p[0] for p in a["polygon"]) / len(a["polygon"]),
                 sum(p[1] for p in a["polygon"]) / len(a["polygon"]),
                 "areas")
    tiles = [tile_map[k] for k in sorted(tile_map)]

    # ------------------------------------------------ saída
    n_pe3d = stats["hSrc_pe3d"]; n_est = stats["hSrc_estimado"]
    world = {
        "meta": {
            "title": "Olinda Virtual — Fase 4.1 Salgadinho + orla de Olinda",
            "bbox": [BBOX[0], BBOX[1], BBOX[2], BBOX[3]],
            "origin": {"lat": ORIGIN_LAT, "lon": ORIGIN_LON},
            "scale": "1 unidade = 1 metro",
            "osmBaseTimestamp": osm_ts,
            "attribution": ATTRIBUTION,
            "pe3d": {
                "sheets": pe3d_sheets,
                "note": "Mosaico MDT+MDE do acervo local (data/raw/pe3d, "
                        "gitignored). base=mediana MDT na planta; "
                        "height=p90(MDE-MDT) clamp 2,5..120 m onde "
                        "hSrc=pe3d; hSrc=estimado = tag height/levels do "
                        "OSM ou 7,0 m (padrão do mundo atual). Nome de "
                        "prédio do OSM não entra (marca não vira nome).",
            },
            "stats": {
                "buildings": len(buildings), "roads": len(roads),
                "areas": len(areas), "pois": len(pois),
                "landmarks": len(landmarks),
                "namedRoads": sum(1 for r in roads if r["name"]),
                "heightsPe3d": n_pe3d, "heightsEstimated": n_est,
                "dedupeVsMundoAtual": {
                    "buildings": stats["buildings_dedupe"],
                    "roads": stats["roads_dedupe"],
                    "pois": stats["pois_dedupe"],
                    "areas": stats["areas_dedupe"]},
                "poisByGroup": dict(Counter(p["group"] for p in pois)),
                "areasByKind": dict(Counter(a["kind"] for a in areas)),
                "roadsByKind": dict(Counter(r["kind"] for r in roads)),
            },
        },
        # mesmo schema; o terreno válido da expansão é terrain-4-1.json,
        # repetido aqui para o arquivo ser um World completo sozinho
        "terrain": terrain,
        "buildings": buildings, "roads": roads, "areas": areas,
        "pois": pois, "landmarks": landmarks,
    }
    manifest = {
        "meta": {
            "title": "Olinda Virtual — tiles Fase 4.1 (Salgadinho + orla)",
            "tileSizeM": TILE,
            "tileIdRule": "tile_<tx>_<tz>, tx=floor(x/256), tz=floor(z/256) "
                          "em metros locais; contagem pelo centroide do "
                          "objeto; só tiles com objeto entram",
            "bboxLatLon": [BBOX[0], BBOX[1], BBOX[2], BBOX[3]],
            "origin": {"lat": ORIGIN_LAT, "lon": ORIGIN_LON,
                       "x": "leste (m)", "z": "sul (m)"},
            "projection": {
                "raster": "UTM zona 25S, SIRGAS2000 (tratado como WGS84; "
                          "diferença submilimétrica nesta escala)",
                "centralMeridianDeg": LON0_UTM, "k0": K0,
                "falseEasting": FE, "falseNorthing": FN,
                "conversion": "transverse Mercator (série de Snyder) "
                              "implementada em tools/pe3d_tiles.py, sem "
                              "pyproj; local = metros-por-grau WGS84 na "
                              "latitude da origem",
                "mPerDegLon": round(M_PER_DEG_LON, 2),
                "mPerDegLat": round(M_PER_DEG_LAT, 2),
                "checks": checks,
                "maxResidualVsLandmarksMundoAtualM":
                    None if max_residual is None else round(max_residual, 3),
            },
            "terrain": {"file": "terrain-4-1.json", "grid": g,
                        "spacingXM": round(dx, 2), "spacingZM": round(dz, 2),
                        "nodataPoints": nodata_pts,
                        "nodataTreatment": "interpolação harmônica (Laplace) das bordas válidas; mar herda MDT ~-0,6 m; faixa sem folha PE3D interpolada, não medida",
                        "order": "row-major norte->sul"},
            "pe3dSheets": pe3d_sheets,
            "osmBaseTimestamp": osm_ts,
            "attribution": ATTRIBUTION,
            "counts": {"tiles": len(tiles), "buildings": len(buildings),
                       "roads": len(roads), "areas": len(areas)},
        },
        "tiles": tiles,
    }

    out_dir = REPO / "public/data"
    files = {}
    for fname, payload in [
            ("olinda-orla-salgadinho.json", world),
            ("terrain-4-1.json", terrain),
            ("tiles-4-1-manifest.json", manifest)]:
        path = out_dir / fname
        path.write_text(json.dumps(payload, ensure_ascii=False,
                                   separators=(",", ":")))
        files[fname] = path.stat().st_size
        print(f"gerado {path} ({files[fname]} bytes)")

    pct = (100.0 * n_pe3d / len(buildings)) if buildings else 0.0
    report = f"""# Fase 4.1 — dados Salgadinho + orla de Olinda (gerado por tools/pe3d_tiles.py)

Gerado em {date.today().isoformat()} · bbox lat {BBOX[0]}..{BBOX[2]},
lon {BBOX[1]}..{BBOX[3]} (proposto, sem ajuste) · base OSM {osm_ts}
(fonte: {osm_source}) · origem local lat {ORIGIN_LAT}, lon {ORIGIN_LON}
(x=leste, z=sul, metros).

## Números medidos nesta geração

| Item | Valor |
|---|---|
| Prédios novos (dedupe por id OSM; {stats['buildings_dedupe']} já estavam no mundo atual) | {len(buildings)} |
| Altura medida PE3D (hSrc=pe3d) | {n_pe3d} ({pct:.1f}%) |
| Altura estimada (hSrc=estimado: tag height/levels do OSM ou 7,0 m) | {n_est} |
| Vias novas ({stats['roads_dedupe']} dedupe; {sum(1 for r in roads if r['name'])} nomeadas) | {len(roads)} |
| Áreas novas ({stats['areas_dedupe']} dedupe por kind/nome/centroide) | {len(areas)} |
| POIs nomeados novos ({stats['pois_dedupe']} dedupe) | {len(pois)} |
| Landmarks novos (bairro/praia do OSM) | {len(landmarks)} |
| Tiles 256 m com objeto | {len(tiles)} |
| Terreno | grade {g}×{g}, dx={dx:.2f} m, dz={dz:.2f} m, nodata {nodata_pts}/{g*g} pontos preenchidos por interpolação harmônica |
| Folhas PE3D usadas | {', '.join(pe3d_sheets)} |

Landmarks novos: {', '.join(l['name'] for l in landmarks) or '(nenhum)'}.

Tamanhos: """ + ", ".join(f"`{k}` {v} bytes" for k, v in files.items()) + f""".

## Conferência de conversão (lat/lon -> UTM 25S -> volta; lat/lon -> local -> volta)

| Ponto | UTM E | UTM N | local x/z | erro volta UTM | erro volta local | MDT amostrado |
|---|---|---|---|---|---|---|
""" + "\n".join(
        f"| {c['name']} ({c['lat']}, {c['lon']}) | {c['utmE']} | {c['utmN']} | "
        f"{c['localX']} / {c['localZ']} | {c['errRoundtripUtmM']} m | "
        f"{c['errRoundtripLocalM']} m | "
        f"{'sem cobertura' if c['mdtM'] is None else str(c['mdtM']) + ' m'} |"
        for c in checks) + f"""

Resíduo máximo da convenção local contra os {len(current['landmarks'])}
landmarks do mundo atual: {max_residual:.3f} m (arredondamento de 0,1 m
do arquivo atual).

## Método

- Prédio: `base` = mediana do MDT amostrado dentro da planta;
  `height` = p90(MDE−MDT) na planta, clamp 2,5..120 m, `hSrc=pe3d`
  quando há ≥4 amostras válidas e p90 ≥ 1,0 m; senão `hSrc=estimado`
  (tag `height`/`building:levels` do OSM, ou 7,0 m — estimado fixo do
  mundo atual). Nome do prédio no OSM não entra (`name: null`): marca
  comercial não vira nome de prédio; nome só em POI/landmark.
- Via: `y` de cada ponto = MDT amostrado ({stats['road_points_sem_mdt']}
  pontos sem MDT usaram o terreno expandido); `width` por classe igual
  ao mundo atual (classes novas: motorway 16, *_link 7, track 3,
  corridor 2, construction 6; desconhecida 5,5).
- Área: `base` = MDT no centroide (fallback terreno). Relação
  multipolygon: anéis externos costurados; prédio em relação usa o
  maior anel externo (pátio interno não é recortado).
- Terreno: mediana local do MDT (janela 15×15 m) na grade do bbox
  inteiro, row-major norte→sul; nodata preenchido por interpolação
  harmônica (Laplace) das bordas válidas — no mar herda os valores MDT
  de mar (~−0,6 m); na faixa sem folha interpola norte–sul.
- Tiles: 256 m alinhados à origem local, contagem pelo centroide.
- Geometria recortada ao bbox (planta/área por Sutherland–Hodgman;
  via pelo maior trecho contínuo dentro do bbox).

## Limites

- OSM incompleto fora do centro: planta/rua faltante ou desatualizada
  entra como está (ou não entra); altura estimada é declarada, nunca
  disfarçada de medida. Prédio mais novo que o voo LiDAR cai em
  estimado (p90 < 1,0 m).
- **Faixa sem folha PE3D no acervo local**: as folhas baixadas cobrem
  N 9.112.877–9.115.297 e N 9.108.267–9.110.688 (UTM 25S); entre elas
  (N ≈9.110.688–9.112.877, lat ≈−8,040..−8,020 — Salgadinho, Varadouro
  sul e orla Bairro Novo/Casa Caiada) não há MDT/MDE local, e falta
  também a folha do canto sudeste (E >296.868, N <9.110.688). Nessa
  faixa, terreno/base/y são interpolados e altura é estimada declarada
  ({stats['buildings_base_terreno']} prédios com base do terreno
  interpolado). Baixar as folhas dessas janelas no PE3D e rodar o
  pipeline de novo troca estimativa por medição sem mudar o schema.
- Ortoimagem PE3D não foi usada como raster nem como fonte de cor.
- Coastline do OSM não vira área (linha aberta); a praia entra como
  área `beach` onde o OSM tem polígono.
- Atribuições: OSM ODbL 1.0; PE3D com citação ao Governo de
  Pernambuco e à Secretaria de Desenvolvimento Econômico.

## Como rodar de novo

```sh
cd workspace/olinda-virtual-etapa2
python3 tools/pe3d_tiles.py            # usa cache data/raw/osm-4-1.json
python3 tools/pe3d_tiles.py --refresh-osm   # baixa do Overpass (1 query)
PE3D_DIR=/caminho/pe3d python3 tools/pe3d_tiles.py
```

Rasters PE3D e cache OSM ficam em `data/raw/` (gitignored), nunca no repo.
"""
    report_path = REPO / "docs/FASE-4-1-DADOS.md"
    report_path.write_text(report)
    print(f"gerado {report_path}")
    print(json.dumps({"buildings": len(buildings), "pe3d": n_pe3d,
                      "estimado": n_est, "roads": len(roads),
                      "areas": len(areas), "pois": len(pois),
                      "landmarks": [l["name"] for l in landmarks],
                      "tiles": len(tiles), "files": files,
                      "checks": checks}, ensure_ascii=False))


if __name__ == "__main__":
    main()
