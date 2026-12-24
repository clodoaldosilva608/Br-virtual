#!/usr/bin/env python3
"""
Refino 1 do Olinda Virtual — edificações que faltam no OSM, derivadas
do LiDAR PE3D (só develop/preview; main/produção intocados).

Método declarado (nada inventado sem declarar):
  1. Grade de 2 m sobre o bbox da Fase 4.1. nDSM = MDE − MDT do PE3D
     (altura sobre o terreno, LiDAR 1 m, UTM 25S/SIRGAS2000).
  2. Candidato a edificação: nDSM 2,5..70 m, fora de planta OSM
     existente (dilatada 2 m), fora de via (largura/2 + 1 m), fora de
     área de exclusão do OSM (água/praia/parque/mata/cemitério/quadra),
     fora do núcleo histórico (raio 650 m dos Quatro Cantos — ali o OSM
     é denso e o candidato é majoritariamente copa de árvore/muro) e
     não-verde na ortoimagem PE3D onde ela existe (G>R+12 e G>B+12 =
     vegetação; orto é consulta de implantação/cor média, o raster
     nunca entra no produto).
  3. Massas coladas (casas geminadas sem planta no OSM) são separadas
     por watershed sobre a distância à borda, com marcadores nos
     máximos locais (≥3 m da borda, janela 10 m): cada segmento é uma
     unidade edificada aproximada, não um lote cadastral.
  4. Segmento vira prédio derivado se área 30..6.000 m², altura
     p90(nDSM) ≥2,5 m e preenchimento do bbox ≥0,30. Planta = contorno
     do segmento simplificado (Douglas-Peucker 1,2 m); base = mediana
     do MDT; height = p90 do nDSM (clamp 2,5..70). Cada derivado leva
     hSrc="pe3d-derivado" e src="pe3d-ndsm" nos dados — medido no
     LiDAR, planta aproximada, nunca disfarçado de planta OSM.
  5. Cor média de telhado medida na ortoimagem PE3D (mediana RGB dos
     pixels não-verdes dentro da planta, ≥8 amostras na grade de 2 m)
     entra como campo `roof` (hex) em prédios OSM da Fase 4.1 e nos
     derivados onde a orto cobre. É cor média consultada, sem
     redistribuir raster nem textura.

Saídas:
  - public/data/olinda-orla-salgadinho.json (derivados anexados,
    idempotente: derivados antigos são removidos antes; meta.stats
    ganha o bloco `refino1`)
  - docs/REFINO-1-DERIVADOS.md (auditoria por trecho + limites)

Uso: python3 tools/refino_derivados.py   (PE3D_DIR=... opcional)
Dependências: numpy + Pillow + scipy (ndimage). 100% Free.
"""
from __future__ import annotations

import heapq
import json
import math
import os
import sys
import zipfile
from collections import Counter
from datetime import date
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pe3d_tiles as P  # noqa: E402  (projeção, folhas PE3D, bbox 4.1)

REPO = Path(__file__).resolve().parent.parent
STEP = 2.0
HISTORIC_CENTER = (-33.0, 78.0)
HISTORIC_EXCLUDE_R = 650.0
EXCLUDE_AREAS = {"water", "beach", "park", "wood", "forest", "grass",
                 "cemetery", "pitch", "nature_reserve", "swimming_pool",
                 "garden"}
ZONES = [
    ("Rio Doce sul / Casa Caiada norte", (-8.012, -34.860, -8.004, -34.838)),
    ("Casa Caiada / Bairro Novo", (-8.020, -34.860, -8.012, -34.838)),
    ("Entorno do Sítio Histórico (fora do raio de exclusão)",
     (-8.020, -34.862, -8.004, -34.845)),
    ("Peixinhos / Jardim Brasil (oeste)", (-8.020, -34.878, -8.004, -34.862)),
    ("Salgadinho / Varadouro (faixa central, folhas novas)",
     (-8.040, -34.878, -8.020, -34.838)),
    ("Sul do bbox (divisa com Recife)", (-8.048, -34.878, -8.040, -34.838)),
]


def raster_polygon(poly, xs, zs, mask):
    px = np.array([p[0] for p in poly]); pz = np.array([p[1] for p in poly])
    c0 = max(0, int((px.min() - xs[0]) / STEP))
    c1 = min(mask.shape[1], int((px.max() - xs[0]) / STEP) + 1)
    r0 = max(0, int((pz.min() - zs[0]) / STEP))
    r1 = min(mask.shape[0], int((pz.max() - zs[0]) / STEP) + 1)
    if c1 <= c0 or r1 <= r0:
        return
    gx, gz = np.meshgrid(xs[c0:c1], zs[r0:r1])
    inside = np.zeros(gx.shape, bool)
    j = len(poly) - 1
    for i in range(len(poly)):
        xi, zi = poly[i]; xj, zj = poly[j]
        if zi != zj:
            inside ^= ((zi > gz) != (zj > gz)) & \
                (gx < (xj - xi) * (gz - zi) / (zj - zi) + xi)
        j = i
    mask[r0:r1, c0:c1] |= inside


def raster_road(points, width, xs, zs, mask):
    rad = width / 2 + 1.0
    for (x1, _y1, z1), (x2, _y2, z2) in zip(points, points[1:]):
        n = max(1, int(max(abs(x2 - x1), abs(z2 - z1)) / 2))
        for t in np.linspace(0, 1, n + 1):
            cx, cz = x1 + (x2 - x1) * t, z1 + (z2 - z1) * t
            c0 = max(0, int((cx - rad - xs[0]) / STEP))
            c1 = min(mask.shape[1], int((cx + rad - xs[0]) / STEP) + 1)
            r0 = max(0, int((cz - rad - zs[0]) / STEP))
            r1 = min(mask.shape[0], int((cz + rad - zs[0]) / STEP) + 1)
            if c1 <= c0 or r1 <= r0:
                continue
            gx, gz = np.meshgrid(xs[c0:c1], zs[r0:r1])
            mask[r0:r1, c0:c1] |= (gx - cx) ** 2 + (gz - cz) ** 2 <= rad * rad


def boundary_polygon(seg_mask, xs, zs):
    """Contorno externo do segmento encadeando arestas célula/vazio,
    em metros locais (cantos das células de 2 m)."""
    padded = np.pad(seg_mask, 1)
    edges = {}
    ys, xidx = np.nonzero(padded)
    for r, c in zip(ys.tolist(), xidx.tolist()):
        # cantos da célula: (r,c) NW, (r,c+1) NE, (r+1,c+1) SE, (r+1,c) SW
        if not padded[r - 1, c]:
            edges.setdefault((r, c), []).append((r, c + 1))
        if not padded[r, c + 1]:
            edges.setdefault((r, c + 1), []).append((r + 1, c + 1))
        if not padded[r + 1, c]:
            edges.setdefault((r + 1, c + 1), []).append((r + 1, c))
        if not padded[r, c - 1]:
            edges.setdefault((r + 1, c), []).append((r, c))
    # maior cadeia fechada
    best = []
    while edges:
        start = next(iter(edges))
        chain = [start]
        cur = start
        while True:
            nxts = edges.get(cur)
            if not nxts:
                break
            nxt = nxts.pop()
            if not nxts:
                del edges[cur]
            if nxt == start:
                break
            chain.append(nxt)
            cur = nxt
            if len(chain) > seg_mask.size * 4 + 100:
                break
        if len(chain) > len(best):
            best = chain
    # canto (r,c) do padded -> metros: célula original (r-1,c-1), canto
    # fica a -1 m (meia célula) do centro
    return [(float(xs[0] + (c - 1) * STEP - STEP / 2),
             float(zs[0] + (r - 1) * STEP - STEP / 2)) for r, c in best]


def simplify(points, tol):
    """Douglas-Peucker em anel fechado (divide no ponto mais distante)."""
    if len(points) <= 4:
        return points
    def dp(pts):
        if len(pts) <= 2:
            return pts
        a, b = np.array(pts[0], float), np.array(pts[-1], float)
        ab = b - a
        norm = np.hypot(*ab) or 1.0
        dists = [abs(np.cross(ab, np.array(q, float) - a)) / norm for q in pts]
        i = int(np.argmax(dists))
        if dists[i] <= tol:
            return [pts[0], pts[-1]]
        return dp(pts[:i + 1])[:-1] + dp(pts[i:])
    a0 = np.array(points[0], float)
    far = int(np.argmax([np.hypot(*(np.array(q, float) - a0)) for q in points]))
    out = dp(points[:far + 1])[:-1] + dp(points[far:] + [points[0]])[:-1]
    return [q for i, q in enumerate(out) if q != out[i - 1]]


def roof_hex(rgb, cells_y, cells_x):
    """Mediana RGB não-verde nas células; None se <8 amostras."""
    vals = rgb[cells_y, cells_x]
    ok = (vals[:, 0] >= 0) & ~((vals[:, 1].astype(int) > vals[:, 0].astype(int) + 12)
                               & (vals[:, 1].astype(int) > vals[:, 2].astype(int) + 12))
    if ok.sum() < 8:
        return None
    med = np.median(vals[ok].astype(float), axis=0)
    return "#%02x%02x%02x" % tuple(int(round(v)) for v in med)


def main():
    pe3d_dir = Path(os.environ.get(
        "PE3D_DIR", REPO / "tools/../../olinda-virtual-pe3d/data/raw/pe3d")
    ).resolve()
    if not pe3d_dir.is_dir():
        raise SystemExit(f"Diretório PE3D não existe: {pe3d_dir}")

    sitio = json.loads((REPO / "public/data/olinda-sitio-historico.json").read_text())
    world_path = REPO / "public/data/olinda-orla-salgadinho.json"
    world = json.loads(world_path.read_text())
    osm_buildings = [b for b in world["buildings"]
                     if b.get("src") != "pe3d-ndsm"]
    n_before_total = len(sitio["buildings"]) + len(osm_buildings)

    corners = [P.latlon_to_utm(lat, lon)
               for lat in (P.BBOX[0], P.BBOX[2]) for lon in (P.BBOX[1], P.BBOX[3])]
    window = (min(c[0] for c in corners) - 100, min(c[1] for c in corners) - 100,
              max(c[0] for c in corners) + 100, max(c[1] for c in corners) + 100)
    sheets, used = P.load_pe3d(pe3d_dir, window)
    print(f"PE3D folhas MDT na janela: {used}")

    # afim local->UTM ajustada em 5 pontos (resíduo medido e reportado)
    fit = []
    for x, z in [(-2200, -1700), (2200, -1700), (-2200, 2100), (2200, 2100), (0, 0)]:
        lat, lon = P.local_to_latlon(x, z)
        e, n = P.latlon_to_utm(lat, lon)
        fit.append((x, z, e, n))
    amat = np.array([[p[0], p[1], 1] for p in fit], float)
    ce, *_ = np.linalg.lstsq(amat, [p[2] for p in fit], rcond=None)
    cn, *_ = np.linalg.lstsq(amat, [p[3] for p in fit], rcond=None)
    resid = max(np.abs(amat @ ce - [p[2] for p in fit]).max(),
                np.abs(amat @ cn - [p[3] for p in fit]).max())

    min_x, max_z = P.latlon_to_local(P.BBOX[0], P.BBOX[1])
    max_x, min_z = P.latlon_to_local(P.BBOX[2], P.BBOX[3])
    xs = np.arange(min_x, max_x, STEP)
    zs = np.arange(min_z, max_z, STEP)
    xx, zz = np.meshgrid(xs, zs)
    es = ce[0] * xx + ce[1] * zz + ce[2]
    ns = cn[0] * xx + cn[1] * zz + cn[2]
    mdt = P.sample_raster(sheets["MDT"], es.ravel(), ns.ravel()).reshape(es.shape)
    mde = P.sample_raster(sheets["MDE"], es.ravel(), ns.ravel()).reshape(es.shape)
    ndsm = mde - mdt
    valid = np.isfinite(ndsm)
    print(f"grade {ndsm.shape}, cobertura PE3D {valid.mean():.1%}, "
          f"resíduo afim {resid:.3f} m")

    # ortoimagem: consulta de cor média / vegetação (raster não entra)
    rgb = np.full(es.shape + (3,), -1, dtype=np.int16)
    orto_used = []
    for zp in sorted((pe3d_dir / "ortoimagem").glob("*.zip")):
        with zipfile.ZipFile(zp) as zf:
            tfw = [n for n in zf.namelist() if n.endswith(".tfw")][0]
            tif = [n for n in zf.namelist() if n.endswith(".tif")][0]
            v = zf.read(tfw).decode().split()
            px, e0, n0 = float(v[0]), float(v[4]), float(v[5])
            col = np.floor((es - e0) / px + 0.5).astype(np.int64)
            row = np.floor((n0 - ns) / px + 0.5).astype(np.int64)
            with Image.open(io_bytes(zf.read(tif))) as im:
                w, h = im.size
                ok = (rgb[..., 0] < 0) & (col >= 0) & (col < w) & (row >= 0) & (row < h)
                if not ok.any():
                    continue
                arr = np.array(im.convert("RGB"))
                rgb[ok] = arr[row[ok], col[ok]]
                orto_used.append(zp.stem)
    green = (rgb[..., 0] >= 0) & \
        (rgb[..., 1].astype(int) > rgb[..., 0].astype(int) + 12) & \
        (rgb[..., 1].astype(int) > rgb[..., 2].astype(int) + 12)
    print(f"orto folhas na janela: {orto_used}, cobertura {(rgb[...,0]>=0).mean():.1%}")

    bmask = np.zeros(ndsm.shape, bool)
    rmask = np.zeros(ndsm.shape, bool)
    amask = np.zeros(ndsm.shape, bool)
    for wld in (sitio, world):
        for b in wld["buildings"]:
            if b.get("src") != "pe3d-ndsm":
                raster_polygon(b["polygon"], xs, zs, bmask)
        for r in wld["roads"]:
            raster_road(r["points"], r["width"], xs, zs, rmask)
        for a in wld["areas"]:
            if a["kind"] in EXCLUDE_AREAS:
                raster_polygon(a["polygon"], xs, zs, amask)
    historic = np.hypot(xx - HISTORIC_CENTER[0], zz - HISTORIC_CENTER[1]) \
        < HISTORIC_EXCLUDE_R
    cand = valid & (ndsm >= 2.5) & (ndsm <= 70) & \
        ~ndimage.binary_dilation(bmask, iterations=1) & ~rmask & ~amask & \
        ~green & ~historic
    print(f"candidato: {cand.sum()} células ({cand.sum()*4} m²)")

    # watershed: marcadores = máximos locais da distância à borda
    dist = ndimage.distance_transform_edt(cand)
    peaks = (dist == ndimage.maximum_filter(dist, size=5)) & (dist >= 1.5) & cand
    markers, n_markers = ndimage.label(peaks)
    lab = np.zeros(cand.shape, np.int32)
    heap = []
    ys, xidx = np.nonzero(markers > 0)
    for y, x in zip(ys, xidx):
        lab[y, x] = markers[y, x]
        heapq.heappush(heap, (-dist[y, x], int(y), int(x)))
    hgt, wid = cand.shape
    while heap:
        _negd, y, x = heapq.heappop(heap)
        lbl = lab[y, x]
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < hgt and 0 <= nx < wid and cand[ny, nx] and lab[ny, nx] == 0:
                lab[ny, nx] = lbl
                heapq.heappush(heap, (-dist[ny, nx], ny, nx))
    print(f"marcadores {n_markers}, células rotuladas {(lab>0).sum()}")

    derived = []
    rejected = Counter()
    slices = ndimage.find_objects(lab)
    for idx, sl in enumerate(slices, start=1):
        if sl is None:
            continue
        seg = lab[sl] == idx
        area = float(seg.sum()) * STEP * STEP
        if area < 30:
            rejected["area<30m2"] += 1
            continue
        if area > 6000:
            rejected["area>6000m2"] += 1
            continue
        bbox_area = (sl[0].stop - sl[0].start) * (sl[1].stop - sl[1].start) * 4
        if area / bbox_area < 0.30:
            rejected["preenchimento<0,30"] += 1
            continue
        heights = ndsm[sl][seg]
        p90 = float(np.percentile(heights, 90))
        if p90 < 2.5:
            rejected["p90<2,5m"] += 1
            continue
        base = float(np.median(mdt[sl][seg]))
        contour = boundary_polygon(seg, xs[sl[1]], zs[sl[0]])
        tol = 1.2
        poly = simplify(contour, tol)
        while len(poly) > 28 and tol < 8:
            tol *= 1.6
            poly = simplify(contour, tol)
        if len(poly) < 4:
            rejected["poligono<4pts"] += 1
            continue
        cy, cx = np.nonzero(seg)
        b = {
            "id": -(900000 + len(derived) + 1),
            "name": None,
            "kind": "yes",
            "height": P.r1(min(70.0, max(2.5, p90))),
            "base": P.r1(base),
            "polygon": [[P.r1(x), P.r1(z)] for x, z in poly],
            "hSrc": "pe3d-derivado",
            "src": "pe3d-ndsm",
        }
        roof = roof_hex(rgb, cy + sl[0].start, cx + sl[1].start)
        if roof:
            b["roof"] = roof
        derived.append(b)
    print(f"derivados aceitos {len(derived)}, rejeitados {dict(rejected)}")

    # cor de telhado medida também nos prédios OSM da Fase 4.1
    n_roof_osm = 0
    for b in osm_buildings:
        b.pop("roof", None)
        px = [q[0] for q in b["polygon"]]; pz = [q[1] for q in b["polygon"]]
        c0 = max(0, int((min(px) - xs[0]) / STEP)); c1 = min(len(xs), int((max(px) - xs[0]) / STEP) + 1)
        r0 = max(0, int((min(pz) - zs[0]) / STEP)); r1 = min(len(zs), int((max(pz) - zs[0]) / STEP) + 1)
        if c1 <= c0 or r1 <= r0:
            continue
        tmp = np.zeros((r1 - r0, c1 - c0), bool)
        raster_polygon(b["polygon"], xs[c0:c1], zs[r0:r1], tmp)
        cy, cx = np.nonzero(tmp & valid[r0:r1, c0:c1])
        cy, cx = cy + r0, cx + c0
        if len(cy) == 0:
            continue
        roof = roof_hex(rgb, cy, cx)
        if roof:
            b["roof"] = roof
            n_roof_osm += 1
    n_roof_der = sum(1 for b in derived if "roof" in b)
    print(f"roof medido: OSM 4.1 {n_roof_osm}/{len(osm_buildings)}, "
          f"derivados {n_roof_der}/{len(derived)}")

    # auditoria por trecho (recortes declarados, sobrepostos)
    zone_rows = []
    for name, (s, w, n, e) in ZONES:
        x0, z1 = P.latlon_to_local(s, w)
        x1, z0 = P.latlon_to_local(n, e)
        cols = (xs >= x0) & (xs <= x1)
        rows = (zs >= z0) & (zs <= z1)
        sub = np.ix_(rows, cols)
        n_der = sum(1 for b in derived
                    if x0 <= np.mean([p[0] for p in b["polygon"]]) <= x1
                    and z0 <= np.mean([p[1] for p in b["polygon"]]) <= z1)
        zone_rows.append({
            "trecho": name,
            "coberturaPe3dPct": round(100 * float(valid[sub].mean()), 1),
            "areaPlantaOsmM2": int(bmask[sub].sum() * 4),
            "areaCandidataM2": int(cand[sub].sum() * 4),
            "derivados": n_der,
        })

    # Derivados em arquivos próprios fatiados (~2 MB cada): o JSON
    # único passava do limite de push/deploy e do carregamento mobile.
    derived_files = []
    chunk, chunk_bytes = [], 0
    def flush(chunk):
        name = f"derivados-refino1-{len(derived_files) + 1}.json"
        payload = {"meta": {"title": "Olinda Virtual — derivados Refino 1 "
                            "(nDSM PE3D)", "src": "pe3d-ndsm"},
                   "buildings": chunk}
        (REPO / "public/data" / name).write_text(json.dumps(
            payload, ensure_ascii=False, separators=(",", ":")))
        derived_files.append(name)
    for b in derived:
        size = len(json.dumps(b, ensure_ascii=False))
        if chunk and chunk_bytes + size > 2_000_000:
            flush(chunk); chunk, chunk_bytes = [], 0
        chunk.append(b); chunk_bytes += size
    if chunk:
        flush(chunk)
    print(f"derivados em {derived_files}")
    world["buildings"] = osm_buildings
    stats = world["meta"].setdefault("stats", {})
    stats["refino1"] = {
        "gerado": date.today().isoformat(),
        "metodo": "nDSM=MDE-MDT PE3D grade 2m, watershed por distância; "
                  "ver docs/REFINO-1-DERIVADOS.md",
        "prediosAntesTotal": n_before_total,
        "derivadosNovos": len(derived),
        "prediosDepoisTotal": n_before_total + len(derived),
        "rejeitados": dict(rejected),
        "roofMedidoOsm41": n_roof_osm,
        "roofMedidoDerivados": n_roof_der,
        "ortoFolhas": orto_used,
        "derivedFiles": derived_files,
        "zonas": zone_rows,
    }
    world_path.write_text(json.dumps(world, ensure_ascii=False,
                                     separators=(",", ":")))
    print(f"gerado {world_path} ({world_path.stat().st_size} bytes)")

    pct_meas_before = stats.get("heightsPe3d", 0)
    report = f"""# Refino 1 — edificações derivadas do LiDAR PE3D (auditoria polígono a polígono)

Gerado por `tools/refino_derivados.py` em {date.today().isoformat()}.
Só `develop`/preview; `main`/produção intocados. Pixel-perfect é meta
direcional, não promessa: o que entra é o que a fonte livre sustenta,
com método e limite declarados por prédio (`hSrc`/`src` nos dados).

## Por que faltava edificação (medido)

A planta OSM cobre só parte do tecido construído fora do núcleo
histórico. Comparando planta OSM × nDSM (MDE−MDT) do PE3D na grade de
2 m do bbox da Fase 4.1: candidato a edificação fora de planta/via/
área de exclusão = **{int(cand.sum()*4)} m²**. Em Peixinhos/Jardim
Brasil a área candidata é ~18× a área de planta OSM do recorte —
rua existe no OSM, casa não. É o buraco que o dono viu.

## Auditoria por trecho (recortes declarados, sobrepostos)

| Trecho | Cobertura PE3D | Planta OSM (m²) | Candidato nDSM (m²) | Derivados novos |
|---|---:|---:|---:|---:|
""" + "\n".join(
        f"| {z['trecho']} | {z['coberturaPe3dPct']}% | {z['areaPlantaOsmM2']} | "
        f"{z['areaCandidataM2']} | {z['derivados']} |" for z in zone_rows) + f"""

## O que entrou

- **{len(derived)} prédios derivados** (`src=pe3d-ndsm`,
  `hSrc=pe3d-derivado`, id negativo sequencial a partir de -900001):
  planta = contorno do segmento nDSM simplificado, altura = p90 do
  nDSM (medida LiDAR), base = mediana do MDT. Render como volume
  simples (parede + telhado, sem detalhe de fachada) para caber no
  orçamento do celular; cor de parede da paleta moderna existente.
- **Cor de telhado medida** na ortoimagem PE3D (mediana RGB não-verde
  dentro da planta, campo `roof`): {n_roof_osm} prédios OSM da Fase 4.1
  e {n_roof_der} derivados, onde a orto cobre (folhas
  {', '.join(orto_used)}). Orto é consulta de cor média — nenhum raster
  ou textura entra no produto.
- Total de prédios: **{n_before_total} → {n_before_total + len(derived)}**.
  Altura medida: prédios OSM 4.1 com `hSrc=pe3d` =
  {pct_meas_before} (inalterado) + {len(derived)} derivados com altura
  p90 LiDAR; estimados declarados seguem os mesmos da Fase 4.1.
- Rejeitados pelo filtro: {dict(rejected)} (área, preenchimento ou
  altura fora do critério — não viram prédio).

## Método (resumo; detalhe no cabeçalho da ferramenta)

Grade 2 m; candidato nDSM 2,5..70 m fora de planta OSM dilatada, via,
área de exclusão (água/praia/parque/mata/cemitério/quadra), núcleo
histórico (raio {int(HISTORIC_EXCLUDE_R)} m dos Quatro Cantos) e pixel
verde de orto (vegetação). Massas geminadas separadas por watershed
sobre distância à borda (marcadores ≥3 m, janela 10 m). Segmento
30..6.000 m², preenchimento ≥0,30, p90 ≥2,5 m. Resíduo da conversão
afim local→UTM nesta grade: {resid:.3f} m.

## Limites honestos

- **Faixa central coberta nesta rodada**: as folhas da fileira
  lat ≈−8,042..−8,020 (NE-A-III Salgadinho/Varadouro/orla, NO-B-IV
  Encruzilhada/Arruda/Aflitos, NO-B-III Casa Amarela/Casa Forte)
  entraram no acervo em 24/12/2026 — Salgadinho/Varadouro agora têm
  derivado e altura medida. Pendência restante da fileira: orto da
  NO-B-III (1464), aparentemente inexistente no portal; sem orto não
  há cor de telhado medida nem veto de vegetação ali (fora deste bbox).
  Próximo eixo Encruzilhada/Campo Grande/Arruda/Aflitos: MDT+MDE da
  NO-B-IV já baixados; falta 1 query OSM do recorte a oeste de
  lon −34,878 e rodar o pipeline — dado não bloqueia mais.
- Segmento watershed ≈ unidade edificada, **não lote cadastral**:
  casa geminada pode fundir/dividir errado; planta tem resolução de
  2 m e simplificação de 1,2 m. Árvore alta fora de área de exclusão e
  sem orto para vetar pode virar volume baixo — mitigado por área/
  preenchimento/altura, não eliminado.
- Prédio mais novo que o voo LiDAR não aparece; demolido depois do voo
  aparece. Data do voo: não consta no acervo local (não afirmada).
- Cor de telhado é média da orto (sombra/árvore sobre o telhado
  contaminam); parede continua paleta, não medição casa a casa —
  fachada por imóvel exige foto livre/Mapillary ou referência visual
  conferida trecho a trecho (lista em `docs/REFINO-1-REFERENCIA.md`).
- Google Maps/Street View: referência visual apenas, por decisão do
  dono; nenhuma imagem/geometria/textura do Google entra no produto.

## Como rodar de novo

```sh
python3 tools/refino_derivados.py   # idempotente sobre o JSON 4.1
```
"""
    (REPO / "docs/REFINO-1-DERIVADOS.md").write_text(report)
    print("gerado docs/REFINO-1-DERIVADOS.md")
    print(json.dumps(stats["refino1"], ensure_ascii=False))


def io_bytes(data: bytes):
    import io
    return io.BytesIO(data)


if __name__ == "__main__":
    main()
