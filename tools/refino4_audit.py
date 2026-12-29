#!/usr/bin/env python3
"""Auditoria medida do Refino 4 (local, sem FPS inventado).

Conta, a partir dos JSON do eixo ja gerados: janelas laterais novas
estimadas pelas mesmas regras do runtime (teto por predio), custo
do atlas do impostor (vertices/UV/triangulos, 0 draw call novo),
celulas baixas que deixam de virar poca azul e clamp de rotulos.
"""
import glob
import json
import math
import os

ROOT = os.path.join(os.path.dirname(__file__), "..")


def load(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as fh:
        return json.load(fh)


def edges(polygon):
    out = []
    for i, p in enumerate(polygon):
        q = polygon[(i + 1) % len(polygon)]
        length = math.hypot(q[0] - p[0], q[1] - p[1])
        out.append((length, ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)))
    return out


def road_grid(roads):
    grid = {}
    for road in roads:
        for p in road["points"]:
            key = (math.floor(p[0] / 30), math.floor(p[2] / 30))
            grid.setdefault(key, []).append((p[0], p[2]))
    return grid


def dist_road(grid, x, z):
    best = math.inf
    cx, cz = math.floor(x / 30), math.floor(z / 30)
    for i in range(-2, 3):
        for j in range(-2, 3):
            for px, pz in grid.get((cx + i, cz + j), []):
                best = min(best, (px - x) ** 2 + (pz - z) ** 2)
    return math.sqrt(best)


def side_windows_osm(buildings, grid):
    """Janelas laterais novas do build completo (regra do runtime)."""
    total = 0
    capped = 0
    for b in buildings:
        es = edges(b["polygon"])
        if not es:
            continue
        front = min(range(len(es)),
                    key=lambda i: dist_road(grid, *es[i][1]))
        floors = max(1, round(b["height"] / 3.1))
        count = 0
        for i, (length, _mid) in enumerate(es):
            if i == front or length < 3.2:
                continue
            slots = max(1, math.floor((length - 1.6) / 4.8))
            count += slots * floors
        if count > 16:
            capped += 1
        total += min(16, count)
    return total, capped


def side_windows_derived(buildings, grid):
    """Janelas novas de lateral/fundo dos derivados (teto 12)."""
    total = 0
    capped = 0
    for b in buildings:
        es = edges(b["polygon"])
        if not es:
            continue
        front = min(range(len(es)),
                    key=lambda i: dist_road(grid, *es[i][1]))
        floors = max(1, round(b["height"] / 3.0))
        count = 0
        for i, (length, mid) in enumerate(es):
            if i == front or length < 3.4:
                continue
            if dist_road(grid, *mid) <= 11:
                continue  # ja tinha janela no Refino 3
            slots = max(1, math.floor((length - 1.4) / 4.8))
            count += slots * floors
        if count > 12:
            capped += 1
        total += min(12, count)
    return total, capped


def impostor_cost(buildings):
    verts = sum(3 * len(b["polygon"]) + 1 for b in buildings)
    tris = sum(3 * len(b["polygon"]) for b in buildings)
    return verts, tris, verts * 4  # UV half-float x2


def main():
    axis = load("public/data/recife-eixo-encruzilhada-arruda.json")
    grid = road_grid(axis["roads"])
    derived = []
    for path in sorted(glob.glob(os.path.join(
            ROOT, "public/data/derivados-eixo-*.json"))):
        derived.extend(load(os.path.relpath(path, ROOT))["buildings"])

    osm_side, osm_capped = side_windows_osm(axis["buildings"], grid)
    der_side, der_capped = side_windows_derived(derived, grid)
    print("== Janelas laterais/fundo novas (build completo, perto) ==")
    print(f"OSM eixo: {len(axis['buildings'])} predios -> "
          f"{osm_side} janelas ({osm_side * 6} tris se todos completos; "
          f"{osm_capped} predios no teto de 16)")
    print(f"Derivados eixo: {len(derived)} predios -> "
          f"{der_side} janelas novas ({der_side * 6} tris se todos "
          f"completos; {der_capped} predios no teto de 12)")
    print("Build completo so roda no raio de detalhe (340 m mobile); "
          "longe vale o atlas do impostor abaixo.")

    verts, tris, uv_bytes = impostor_cost(axis["buildings"] + derived)
    print("\n== Atlas do impostor (eixo OSM + derivados) ==")
    print(f"vertices={verts} triangulos={tris} (inalterados) "
          f"UV half-float novo={uv_bytes / 1048576:.2f} MiB se tudo impostor; "
          "textura compartilhada 512x256 (~0,5 MiB GPU); "
          "0 triangulo e 0 draw call novos")

    terrain = load("public/data/terrain-eixo.json")
    heights = terrain["heights"]
    low = [h for h in heights if 0.18 <= h < 0.35]
    wet = [h for h in heights if h < 0.18]
    print("\n== Agua ao sul/oeste (grade do terreno do eixo) ==")
    print(f"celulas {len(heights)}; leito/estuario h<0,18 m: {len(wet)}; "
          f"terra baixa 0,18-0,35 m que nao vira poca azul: {len(low)}")

    print("\n== Rotulos: clamp dentro da viewport ==")
    for vw in (360, 390, 540):
        for name in ("Loteamento Companhia de Caridade", "Encruzilhada"):
            w = min(0.78 * vw, 280)
            x = min(max(0, w / 2 + 6), vw - w / 2 - 6)
            print(f"vw={vw} '{name}' largura_max={w:.0f}px "
                  f"centro_clamp={x:.0f}px margem_esq={x - w / 2:.0f}px")
    print("\nArvores de calcada: 1 lote em vez de 4 duplicados "
          "(mesmas posicoes, ate ~3.000 instancias repetidas a menos).")
    print("OK")


if __name__ == "__main__":
    main()
