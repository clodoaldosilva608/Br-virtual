#!/usr/bin/env python3
"""Auditoria Refino 13: avenidas P2 provadas pela geometria,
tráfego/pedestres/áudio, luz/materiais e jogabilidade/HUD.

Fonte: somente OSM/PE3D locais. Faixas/sentido, semáforo/PARE e
parada são modelo/inferência declarados onde o pipeline não traz
lanes/oneway/maxspeed/traffic_signals/bus_stop. Sem marca/logotipo.
"""
import collections
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
src = {name: (ROOT / "src" / name).read_text(encoding="utf-8")
       for name in ["main.ts", "streets.ts", "life.ts", "ambience.ts",
                    "daylight.ts", "materials.ts", "gameplay.ts",
                    "style.css", "buildings.ts"]}
data = json.loads((ROOT / "public/data/recife-eixo-encruzilhada-arruda.json")
                  .read_text(encoding="utf-8"))
fails = []


def check(cond, msg):
    print(("OK  " if cond else "FAIL"), msg)
    if not cond:
        fails.append(msg)


print("== Avenidas P2: dado real local (eixo) ==")
roads = data["roads"]
kinds = collections.Counter(r["kind"] for r in roads)
check(len(roads) == 3045, f"vias = {len(roads)} (esperado 3045)")
for kind, expected in [("trunk", 23), ("primary", 142),
                       ("secondary", 181), ("tertiary", 207)]:
    check(kinds[kind] == expected,
          f"via {kind} = {kinds[kind]} (esperado {expected})")
names = collections.Counter(r["name"] for r in roads if r.get("name"))
for name in ["Avenida Norte Miguel Arraes de Alencar",
             "Avenida Beberibe", "Avenida Presidente Kennedy",
             "Avenida João de Barros",
             "Avenida Governador Agamenon Magalhães"]:
    check(names[name] > 0, f"avenida presente: {name} ({names[name]} trechos)")
# Geometria: existe par de pistas de mesmo nome/hierarquia a 6,2-22 m
# (mesmo critério do PairIndex) para Norte/Beberibe/Kennedy/João de
# Barros, e NÃO para Agamenon (eixos ~38 m, canal no meio).
def has_pair(name):
    segs = []
    for r in roads:
        if r.get("name") != name:
            continue
        for a, b in zip(r["points"], r["points"][1:]):
            if math.hypot(b[0] - a[0], b[2] - a[2]) >= 4:
                segs.append((r["id"], r["kind"], a, b))
    for id1, kind1, a, b in segs:
        ux, uz = b[0] - a[0], b[2] - a[2]
        ln = math.hypot(ux, uz) or 1
        ux, uz = ux / ln, uz / ln
        mx, mz = (a[0] + b[0]) / 2, (a[2] + b[2]) / 2
        for id2, kind2, c, d in segs:
            if id2 == id1 or kind2 != kind1:
                continue
            vx, vz = d[0] - c[0], d[2] - c[2]
            vl = math.hypot(vx, vz) or 1
            if abs((vx / vl) * ux + (vz / vl) * uz) < 0.93:
                continue
            t = max(0.0, min(1.0, ((mx - c[0]) * vx + (mz - c[2]) * vz)
                             / (vl * vl)))
            px, pz = c[0] + vx * t, c[2] + vz * t
            lateral = abs((px - mx) * -uz + (pz - mz) * ux)
            along = abs((px - mx) * ux + (pz - mz) * uz)
            if 6.2 <= lateral <= 22 and along <= lateral * 0.45:
                return True
    return False


for name in ["Avenida Norte Miguel Arraes de Alencar",
             "Avenida Beberibe", "Avenida Presidente Kennedy",
             "Avenida João de Barros"]:
    check(has_pair(name), f"pista dupla provada: {name}")
check(not has_pair("Avenida Governador Agamenon Magalhães"),
      "Agamenon sem canteiro inventado sobre o canal")
s = src["streets.ts"]
for token in ["avenueLaneModel", "avenuePairAt", "PairIndex",
              "avenueStats", "medianTrees", "busBays",
              "contextRoads"]:
    check(token in s, f"avenidas: {token}")
check("contextRoads: world.roads" in src["main.ts"],
      "main passa contextRoads (pareamento sem fronteira de lote)")
check("avenuePairAt(world.roads" in src["main.ts"]
      and "onMedianSide" in src["main.ts"],
      "surfaceY alinhado à pista do sentido/canteiro")

print("== Tráfego/pedestres/áudio ==")
life = src["life.ts"]
for token in ["audioSnapshot", "inferência", "headway"]:
    check(token in life, f"life: {token}")
check("trafficVoices" in src["ambience.ts"]
      and "trafficVoices: audioSnap.voices" in src["main.ts"],
      "áudio por proximidade ligado no main")
check("36" in life and "56" in life, "pools 36 carros/56 pedestres")

print("== Luz/materiais ==")
for token in ["fogScale", "lightDirection", "shadowIntensity"]:
    check(token in src["daylight.ts"], f"daylight: {token}")
check("daylight.fogScale" in src["main.ts"]
      and "daylight.lightDirection.y" in src["main.ts"],
      "névoa/viés de sombra integrados no main")
for token in ["PBR_PRESETS", "variation", "wetSheen", "pbrDerivedBytes"]:
    check(token in src["materials.ts"], f"materials: {token}")
check("PBR_PRESETS.folhagem" in s and "PBR_PRESETS.reboco" in src["buildings.ts"],
      "presets folhagem/reboco adotados")
check("roughnessMap: grain.rough" in src["main.ts"],
      "água de área sem roughness chapado")

print("== Jogabilidade/HUD ==")
g = src["gameplay.ts"]
for token in ["stepCarDynamics", "resolveSwept", "slideVelocity",
              "smoothCameraDistance"]:
    check(token in g and token in src["main.ts"],
          f"dinâmica integrada: {token}")
check("touch-action" in src["style.css"], "canvas com touch-action")
check("prefers-reduced-motion" in src["style.css"],
      "HUD respeita prefers-reduced-motion")

print("== Preservado Refino 11/12 ==")
check("backgroundBuildQueue" in src["main.ts"]
      and "Entorno carregando em segundo plano" in src["main.ts"],
      "carregamento cedo/banner finito preservados")
check("LANDMARK_CAPS" in (ROOT / "src/landmarks.ts").read_text(
    encoding="utf-8"), "marcos P1 preservados")

if fails:
    print("FALHAS:", fails)
    sys.exit(1)
print("OK")
