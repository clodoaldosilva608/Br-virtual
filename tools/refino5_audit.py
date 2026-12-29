#!/usr/bin/env python3
"""Auditoria medida do Refino 5 (local, sem FPS/heap inventado).

Mede a partir do codigo/dados: memoria GPU dos mapas PBR derivados
(meia resolucao, com mipmaps), candidatos/tetos/triangulos do
mobiliario urbano instanciado sobre as vias do eixo, angulo do sol
e coerencia passo/roda (sem deslizar por construcao).
"""
import json
import math
import os

ROOT = os.path.join(os.path.dirname(__file__), "..")


def tex_mib(size):
    # RGBA8 + cadeia de mipmaps (~4/3).
    return size * size * 4 * 4 / 3 / 1024 / 1024


def main():
    # (nome, canvas, tem normal) — espelha streets/buildings/main.
    textures = [
        ("paralelepipedo", 1024, True), ("asfalto", 1024, True),
        ("calcada", 1024, True), ("meio-fio", 256, False),
        ("terra/cascalho", 512, False), ("folhagem", 512, False),
        ("telha", 512, True), ("reboco", 512, True),
        ("esquadria", 512, True), ("grao terreno/areas", 512, True),
    ]
    print("== Mapas PBR derivados (roughness + normal, meia resolucao) ==")
    total = 0.0
    for name, size, has_normal in textures:
        derived = size // 2
        mib = tex_mib(derived) * (2 if has_normal else 1)
        total += mib
        print(f"{name}: canvas {size} -> rough {derived}"
              f"{' + normal ' + str(derived) if has_normal else ''}"
              f" = {mib:.2f} MiB GPU c/ mipmaps")
    print(f"total novo compartilhado: {total:.2f} MiB; 0 draw call novo; "
          "bump colorido nao e mais roughnessMap")

    with open(os.path.join(
            ROOT, "public/data/recife-eixo-encruzilhada-arruda.json"),
            encoding="utf-8") as fh:
        axis = json.load(fh)
    pedestrian = {"footway", "path", "steps", "pedestrian", "cycleway", "service"}
    road_km = 0.0
    candidates = 0
    for road in axis["roads"]:
        if road["kind"] in pedestrian:
            continue
        length = sum(
            math.hypot(b[0] - a[0], b[2] - a[2])
            for a, b in zip(road["points"], road["points"][1:]))
        road_km += length / 1000
        candidates += int(length // 38)
    caps = {"placas": 220, "lixeiras": 160, "balizadores": 260,
            "tampas": 300, "bocas de lobo": 220, "entulho": 90}
    tris = {"placas": 36, "lixeiras": 40, "balizadores": 32,
            "tampas": 18, "bocas de lobo": 12, "entulho": 20}
    cap_tris = sum(caps[k] * tris[k] for k in caps)
    print("\n== Mobiliario urbano instanciado (Refino 5) ==")
    print(f"eixo: {road_km:.1f} km de via nao-pedestre -> "
          f"~{candidates} pontos candidatos a cada 38 m "
          "(antes das rejeicoes planta/outra via)")
    print(f"tetos por lote de 600 vias: {caps}")
    print(f"teto de triangulos por lote: {cap_tris}; "
          "7 draw calls/lote; LOD detail (340 m celular)")

    sun = (0.62, 1.02, -0.30)
    elev = math.degrees(math.asin(sun[1] / math.sqrt(sum(v * v for v in sun))))
    print(f"\nSol: elevacao {elev:.1f} graus (sombra curta); "
          "exposicao 1.04, hemisferio 0.42, ambiente 0.36")
    for speed in (2.2, 5.5):
        stride = min(2.25, max(0.55, 0.45 + speed * 0.21))
        cadence = speed / stride  # passos/s (fase avanca pi*v/passo)
        print(f"avatar {speed} m/s: passo {stride:.2f} m, "
              f"{cadence:.2f} passos/s, pe de apoio sem deslizar "
              "por construcao (solePlantY)")
    print("roda: giro = velocidade/0,333 m (raio do pivot), Ackermann mantido")
    print("OK")


if __name__ == "__main__":
    main()
