#!/usr/bin/env python3
"""Derivados nDSM PE3D da faixa oeste do eixo Encruzilhada/Arruda.

Mesmo método declarado do Refino 1 (tools/refino_derivados.py), restrito
à faixa nova lon -34.905..-34.878: grade 2 m, nDSM=MDE-MDT, candidato
2,5..70 m fora de planta OSM/via/área de exclusão, watershed por
distância à borda, segmento 30..6.000 m², preenchimento ≥0,30,
altura p90 do nDSM. Sem ortoimagem local nesta rodada: não há veto de
vegetação nem cor de telhado medida — declarado, árvore alta pode virar
volume baixo. Máscaras do Sítio Histórico/Fase 4.1 só entram se esses
arquivos existirem localmente; a ausência é registrada no relatório.

Saídas: public/data/derivados-eixo-*.json (chunks ~1,5 MB, carregados
em segundo plano pelo runtime) + bloco meta.stats.eixo na camada do
eixo + docs/EIXO-DERIVADOS.md. Idempotente.
"""
from __future__ import annotations

import heapq
import json
import os
import sys
from collections import Counter
from datetime import date
from pathlib import Path

import numpy as np
from scipy import ndimage

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pe3d_tiles as P  # noqa: E402
from refino_derivados import (  # noqa: E402
    EXCLUDE_AREAS, boundary_polygon, raster_polygon, raster_road, simplify)

REPO = Path(__file__).resolve().parent.parent
WEST_BBOX = (-8.048, -34.905, -8.004, -34.878)
STEP = 2.0
ZONES = [
    ("Arruda / Fundão / Água Fria", (-8.026, -34.905, -8.004, -34.878)),
    ("Encruzilhada / Campo Grande / Hipódromo / Rosarinho",
     (-8.040, -34.905, -8.026, -34.878)),
    ("Aflitos / Espinheiro / Graças (borda sul)",
     (-8.048, -34.905, -8.040, -34.878)),
]
EXISTING_FILES = ["olinda-sitio-historico.json",
                  "olinda-orla-salgadinho.json"]


def main() -> None:
    pe3d_dir = Path(os.environ.get(
        "PE3D_DIR", REPO / "data/raw/pe3d")).resolve()
    if not pe3d_dir.is_dir():
        raise SystemExit(f"Diretório PE3D não existe: {pe3d_dir}")
    layer_path = REPO / "public/data/recife-eixo-encruzilhada-arruda.json"
    if not layer_path.exists():
        raise SystemExit("Camada do eixo ausente: rode tools/eixo_tiles.py")
    layer = json.loads(layer_path.read_text())
    worlds, found, missing = [layer], [], []
    for name in EXISTING_FILES:
        path = REPO / "public/data" / name
        if path.exists():
            worlds.append(json.loads(path.read_text()))
            found.append(name)
        else:
            missing.append(name)
    print(f"Máscaras existentes: encontrados={found} ausentes={missing}")

    corners = [P.latlon_to_utm(lat, lon)
               for lat in (WEST_BBOX[0], WEST_BBOX[2])
               for lon in (WEST_BBOX[1], WEST_BBOX[3])]
    window = (min(c[0] for c in corners) - 100,
              min(c[1] for c in corners) - 100,
              max(c[0] for c in corners) + 100,
              max(c[1] for c in corners) + 100)
    sheets, used = P.load_pe3d(pe3d_dir, window)
    print(f"PE3D folhas MDT na janela: {used}")

    fit = []
    for x, z in [(-5800, -1100), (-2800, -1100), (-5800, 3800),
                 (-2800, 3800), (-4300, 1300)]:
        lat, lon = P.local_to_latlon(x, z)
        e, n = P.latlon_to_utm(lat, lon)
        fit.append((x, z, e, n))
    amat = np.array([[p[0], p[1], 1] for p in fit], float)
    ce, *_ = np.linalg.lstsq(amat, [p[2] for p in fit], rcond=None)
    cn, *_ = np.linalg.lstsq(amat, [p[3] for p in fit], rcond=None)
    resid = max(np.abs(amat @ ce - [p[2] for p in fit]).max(),
                np.abs(amat @ cn - [p[3] for p in fit]).max())

    min_x, max_z = P.latlon_to_local(WEST_BBOX[0], WEST_BBOX[1])
    max_x, min_z = P.latlon_to_local(WEST_BBOX[2], WEST_BBOX[3])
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

    bmask = np.zeros(ndsm.shape, bool)
    rmask = np.zeros(ndsm.shape, bool)
    amask = np.zeros(ndsm.shape, bool)
    for wld in worlds:
        for b in wld.get("buildings", []):
            if b.get("src") != "pe3d-ndsm":
                raster_polygon(b["polygon"], xs, zs, bmask)
        for r in wld.get("roads", []):
            raster_road(r["points"], r["width"], xs, zs, rmask)
        for a in wld.get("areas", []):
            if a["kind"] in EXCLUDE_AREAS:
                raster_polygon(a["polygon"], xs, zs, amask)
    cand = valid & (ndsm >= 2.5) & (ndsm <= 70) & \
        ~ndimage.binary_dilation(bmask, iterations=1) & ~rmask & ~amask
    print(f"candidato: {cand.sum()} células ({cand.sum()*4} m²)")

    dist = ndimage.distance_transform_edt(cand)
    peaks = (dist == ndimage.maximum_filter(dist, size=5)) & \
        (dist >= 1.5) & cand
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
            if 0 <= ny < hgt and 0 <= nx < wid and cand[ny, nx] \
                    and lab[ny, nx] == 0:
                lab[ny, nx] = lbl
                heapq.heappush(heap, (-dist[ny, nx], ny, nx))
    print(f"marcadores {n_markers}, células rotuladas {(lab > 0).sum()}")

    derived, rejected = [], Counter()
    for idx, sl in enumerate(ndimage.find_objects(lab), start=1):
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
        p90 = float(np.percentile(ndsm[sl][seg], 90))
        if p90 < 2.5:
            rejected["p90<2,5m"] += 1
            continue
        base = float(np.median(mdt[sl][seg]))
        contour = boundary_polygon(seg, xs[sl[1]], zs[sl[0]])
        tol, poly = 1.2, simplify(contour, 1.2)
        while len(poly) > 28 and tol < 8:
            tol *= 1.6
            poly = simplify(contour, tol)
        if len(poly) < 4:
            rejected["poligono<4pts"] += 1
            continue
        derived.append({
            "id": -(1100000 + len(derived) + 1),
            "name": None, "kind": "yes",
            "height": P.r1(min(70.0, max(2.5, p90))),
            "base": P.r1(base),
            "polygon": [[P.r1(x), P.r1(z)] for x, z in poly],
            "hSrc": "pe3d-derivado", "src": "pe3d-ndsm",
        })
    print(f"derivados aceitos {len(derived)}, rejeitados {dict(rejected)}")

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
            "derivados": n_der})

    derived_files, chunk, chunk_bytes = [], [], 0
    def flush(items):
        name = f"derivados-eixo-{len(derived_files) + 1}.json"
        payload = {"meta": {"title": "Olinda Virtual — derivados do eixo "
                            "(nDSM PE3D)", "src": "pe3d-ndsm"},
                   "buildings": items}
        path = REPO / "public/data" / name
        path.write_text(json.dumps(payload, ensure_ascii=False,
                                   separators=(",", ":")))
        derived_files.append(name)
        print(f"gerado {path} ({path.stat().st_size} bytes, "
              f"{len(items)} prédios)")
    for b in derived:
        size = len(json.dumps(b, ensure_ascii=False))
        if chunk and chunk_bytes + size > 1_500_000:
            flush(chunk); chunk, chunk_bytes = [], 0
        chunk.append(b); chunk_bytes += size
    if chunk:
        flush(chunk)

    stats = layer["meta"].setdefault("stats", {})
    stats["eixo"] = {
        "gerado": date.today().isoformat(),
        "metodo": "nDSM=MDE-MDT PE3D grade 2m faixa oeste, watershed por "
                  "distância; sem orto local (sem veto de vegetação nem "
                  "cor de telhado medida); ver docs/EIXO-DERIVADOS.md",
        "derivadosNovos": len(derived),
        "rejeitados": dict(rejected),
        "derivedFiles": derived_files,
        "mascarasExistentesEncontradas": found,
        "mascarasExistentesAusentes": missing,
        "zonas": zone_rows,
    }
    layer_path.write_text(json.dumps(layer, ensure_ascii=False,
                                     separators=(",", ":")))
    print(f"camada atualizada {layer_path} ({layer_path.stat().st_size} bytes)")

    report = f"""# Eixo Encruzilhada/Arruda — derivados nDSM PE3D

Gerado por `tools/eixo_derivados.py` em {date.today().isoformat()}.
Faixa oeste lon {WEST_BBOX[1]}..{WEST_BBOX[3]}, lat
{WEST_BBOX[0]}..{WEST_BBOX[2]}. Método do Refino 1 restrito à faixa:
grade 2 m, nDSM=MDE−MDT, candidato 2,5..70 m fora de planta OSM
dilatada/via/área de exclusão, watershed por distância à borda,
segmento 30..6.000 m², preenchimento ≥0,30, altura p90 do nDSM,
base mediana do MDT. Resíduo afim local→UTM: {resid:.3f} m.
Cobertura PE3D da grade: {valid.mean():.1%}.

| Trecho | Cobertura PE3D | Planta OSM (m²) | Candidato nDSM (m²) | Derivados |
|---|---:|---:|---:|---:|
""" + "\n".join(
        f"| {z['trecho']} | {z['coberturaPe3dPct']}% | "
        f"{z['areaPlantaOsmM2']} | {z['areaCandidataM2']} | "
        f"{z['derivados']} |" for z in zone_rows) + f"""

**{len(derived)} derivados** (`src=pe3d-ndsm`, `hSrc=pe3d-derivado`,
ids a partir de -1100001) em {', '.join(derived_files) or '(nenhum arquivo)'},
carregados em segundo plano pelo runtime depois do primeiro frame.
Rejeitados: {dict(rejected)}.

## Limites honestos

- Sem ortoimagem PE3D local nesta rodada: não há veto de vegetação nem
  cor de telhado medida; árvore alta fora de área de exclusão pode virar
  volume baixo. Mitigado por área/preenchimento/altura, não eliminado.
- Máscaras de prédio/via/área do Sítio Histórico e da Fase 4.1:
  encontradas {found}; ausentes neste ambiente {missing}. Sem elas, a
  costura leste pode gerar derivado encostado na divisa que, no ambiente
  completo, seria mascarado — conferir na prova do preview.
- Segmento watershed ≈ unidade edificada, não lote cadastral. Prédio
  mais novo que o voo LiDAR não aparece; demolido depois do voo aparece.
- Google só referência visual declarada; nada extraído.
"""
    report_path = REPO / "docs/EIXO-DERIVADOS.md"
    report_path.write_text(report)
    print(f"gerado {report_path}")
    print(json.dumps(stats["eixo"], ensure_ascii=False))


if __name__ == "__main__":
    main()
