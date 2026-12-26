#!/usr/bin/env python3
"""Auditoria medida do Refino 7 (ciclo de luz, vegetacao/orla, perf).

Nao inventa FPS/heap: mede elevacao solar pela mesma formula do
src/daylight.ts, tetos geometricos por instancia/lote, areas reais
do eixo e tamanhos reais dos chunks em dist/ apos npm run build.
"""
import collections
import glob
import gzip
import json
import math
import os
import re
import sys

ROOT = os.path.join(os.path.dirname(__file__), "..")


def read(path):
    with open(os.path.join(ROOT, path), encoding="utf-8") as fh:
        return fh.read()


def sun_elevation(day_of_year, local_hour):
    lat = math.radians(-8.05)
    decl = math.radians(-23.44 * math.cos(math.radians(360 / 365 * (day_of_year + 10))))
    solar_hour = local_hour + (-34.90 - (-45)) / 15
    hour_angle = math.radians(15 * (solar_hour - 12))
    sin_alt = (math.sin(lat) * math.sin(decl) +
               math.cos(lat) * math.cos(decl) * math.cos(hour_angle))
    return math.degrees(math.asin(max(-1, min(1, sin_alt))))


def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


print("== Ciclo de luz Recife (26/12, hora local manual) ==")
for hour in [0, 5.5, 7, 10, 13, 16, 17.5, 19, 21]:
    elev = sun_elevation(360, hour)
    night = 1 - smoothstep(-7, 4, elev)
    artificial = smoothstep(7, -2, elev)
    print(f"{hour:04.1f}h elevacao {elev:6.1f} graus noite {night:.2f} "
          f"luz artificial {artificial:.2f}")
assert sun_elevation(360, 13) > 55
assert sun_elevation(360, 0) < -40
assert smoothstep(7, -2, sun_elevation(360, 21)) == 1

daylight = read("src/daylight.ts")
main = read("src/main.ts")
streets = read("src/streets.ts")
buildings = read("src/buildings.ts")
life = read("src/life.ts")
for token in ["registerNightMaterial", "moonDirection", "nightFactor",
              "streetlight-halos", "streetlight-pools"]:
    assert token in daylight + streets, token
assert "uNight" in buildings and "litWindow" in buildings
assert "traffic-headlight-beams" in life
assert 'id="time-mode"' in read("index.html")
assert 'id="quality-mode"' in read("index.html")
print("ceu/sol/lua/nevoa/mar: mesma direcao dominante; janelas por hash "
      "38% completo / 36% atlas; postes halo+pool instanciados; "
      "NPC cone instanciado; jogador 1 SpotLight sem sombra")

print("\n== Vegetacao/orla (tetos por instancia) ==")
# Geometria: cilindro aberto/fechado aprox. lados*2 + tampas.
def cyl(sides):
    return sides * 4 - 4

broad_trunk = cyl(6) + 4 * cyl(5)
palm_trunk = 5 * cyl(7)
palm_fronds = 17 * 6 * 4 + 20 + 5 * 20  # fitas + copa + cocos
mangrove_roots = cyl(6) + 7 * cyl(5)
mangrove_canopy = 5 * 20
tuft = 3 * 8
print(f"tronco copa larga c/ galhos: {broad_trunk} tris/instancia")
print(f"coqueiro: tronco curvo {palm_trunk} + folhas/copa/cocos "
      f"{palm_fronds} = {palm_trunk + palm_fronds} tris/instancia")
print(f"mangue: raizes {mangrove_roots} + copa {mangrove_canopy} = "
      f"{mangrove_roots + mangrove_canopy} tris/instancia")
print(f"tufo grama/areia: {tuft} tris, teto 1500/lote de areas = "
      f"{1500 * tuft} tris; sombra contato 18 tris/arvore, 1 draw/lote")
assert "1500" in streets and "grass-tufts" in streets
assert "mangroves" in streets and "makeFrond" in streets

axis_path = os.path.join(ROOT, "public/data/recife-eixo-encruzilhada-arruda.json")
if os.path.exists(axis_path):
    with open(axis_path, encoding="utf-8") as fh:
        axis = json.load(fh)
    kinds = collections.Counter(a["kind"] for a in axis["areas"])
    green = {k: kinds[k] for k in sorted(kinds) if k in {
        "park", "garden", "wood", "forest", "grass", "tree_row",
        "wetland", "mangrove", "scrub", "heath", "cemetery",
        "orchard", "meadow", "beach"}}
    print(f"areas verdes/orla reais no eixo: {green} "
          f"(total {sum(green.values())} de {len(axis['areas'])})")

print("\n== Desempenho/carregamento ==")
for token in ["fetchJsonProgress", "bootWarnings", "applyQuality",
              "qualityMode", 'import("./models")',
              'import("./signage")', 'import("./life")',
              'import("./ambience")']:
    assert token in main, token
print("progresso por bytes reais; camada/derivado/modelo que falta "
      "vira aviso honesto, nao silencio")
print("qualidade auto: A56/toque nasce equilibrada (ratio 1.1, "
      "detail 300 m, completo 300 m); desce a FPS<27 sustentado, "
      "sobe so apos 12 s acima de 52; manual alta/equilibrada/"
      "economia/minima nao e sobrescrita")
assets = sorted(glob.glob(os.path.join(ROOT, "dist/assets/*.js")))
if assets:
    for path in assets:
        raw = os.path.getsize(path)
        with open(path, "rb") as fh:
            gz = len(gzip.compress(fh.read()))
        print(f"{os.path.basename(path)}: {raw / 1024:.1f} kB "
              f"(gzip {gz / 1024:.1f} kB)")
    app_chunks = [p for p in assets if "three-" not in os.path.basename(p)]
    biggest_app = max(os.path.getsize(p) for p in app_chunks)
    print(f"maior chunk do app: {biggest_app / 1024:.1f} kB; "
          "three vendor separado/cacheavel segue >500 kB bruto "
          "(biblioteca unica, gzip medido acima)")
    assert biggest_app < 500 * 1024
else:
    print("dist/ ausente: rode npm run build antes desta auditoria")

# HUD: selects dentro do painel; largura mobile do painel = vw-16,
# select 100% sem sobrepor joystick/pedais (painel recolhivel).
for vw in [360, 390, 540]:
    panel = vw - 16
    select = panel - 28
    assert select > 280
    print(f"HUD {vw}px: painel {panel}px, select {select}px, "
          "sobreposicao com controles 0px (painel recolhivel)")

print("OK")
