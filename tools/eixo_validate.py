#!/usr/bin/env python3
"""Auditoria numérica dos arquivos gerados do eixo (somente leitura)."""
from __future__ import annotations

import json
import math
from collections import Counter
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
DATA = REPO / "public/data"


def load(name):
    path = DATA / name
    if not path.exists():
        print(f"AUSENTE {name}")
        return None, 0
    return json.loads(path.read_text()), path.stat().st_size


def main() -> None:
    layer, layer_bytes = load("recife-eixo-encruzilhada-arruda.json")
    terrain, terrain_bytes = load("terrain-eixo.json")
    manifest, manifest_bytes = load("tiles-eixo-manifest.json")
    if not layer or not terrain or not manifest:
        raise SystemExit("arquivos do eixo incompletos")
    buildings = layer["buildings"]
    hsrc = Counter(b.get("hSrc") for b in buildings)
    ids = Counter(b["id"] for b in buildings)
    dup_ids = {i: n for i, n in ids.items() if n > 1}
    heights = [b["height"] for b in buildings]
    grid_x, grid_y = terrain["gridX"], terrain["gridY"]
    assert len(terrain["heights"]) == grid_x * grid_y
    derived_files = layer["meta"]["stats"].get("eixo", {}).get(
        "derivedFiles", [])
    derived_total, derived_bytes, derived_ids = 0, 0, set()
    for name in derived_files:
        payload, size = load(name)
        if payload:
            derived_total += len(payload["buildings"])
            derived_bytes += size
            derived_ids |= {b["id"] for b in payload["buildings"]}
    print(json.dumps({
        "layerBytes": layer_bytes,
        "terrainBytes": terrain_bytes,
        "manifestBytes": manifest_bytes,
        "buildings": len(buildings), "hSrc": dict(hsrc),
        "heightMin": min(heights) if heights else None,
        "heightMax": max(heights) if heights else None,
        "duplicateBuildingIdsInLayer": len(dup_ids),
        "roads": len(layer["roads"]),
        "namedRoads": sum(1 for r in layer["roads"] if r["name"]),
        "areas": len(layer["areas"]), "pois": len(layer["pois"]),
        "landmarks": [l["name"] for l in layer["landmarks"]],
        "tiles": len(manifest["tiles"]),
        "terrainGrid": [grid_x, grid_y],
        "terrainHeights": len(terrain["heights"]),
        "terrainMin": min(terrain["heights"]),
        "terrainMax": max(terrain["heights"]),
        "terrainNodata": manifest["meta"]["terrain"]["nodataPoints"],
        "derivedFiles": derived_files,
        "derivedBuildings": derived_total,
        "derivedBytes": derived_bytes,
        "derivedUniqueIds": len(derived_ids),
        "dedupe": layer["meta"]["stats"].get("dedupe"),
    }, ensure_ascii=False, indent=2))
    assert all(math.isfinite(b["height"]) and b["height"] > 0
               for b in buildings)
    assert all(len(b["polygon"]) >= 3 for b in buildings)
    assert all(len(r["points"]) >= 2 for r in layer["roads"])
    print("VALIDAÇÃO OK")


if __name__ == "__main__":
    main()
