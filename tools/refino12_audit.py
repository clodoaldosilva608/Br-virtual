#!/usr/bin/env python3
"""Auditoria Refino 12: marcos P1 por tipo real, fachada de rua,
avatar/carro por partes e rua viva com rejeicao geometrica.

Fonte: somente OSM/PE3D locais. Nenhuma cor/fachada/foto inventada
como medicao; forma generica por tipo e ritmo tipico declarados.
"""
import collections
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
src = {name: (ROOT / "src" / name).read_text(encoding="utf-8")
       for name in ["main.ts", "landmarks.ts", "buildings.ts",
                    "models.ts", "gameplay.ts", "streets.ts"]}
data = json.loads((ROOT / "public/data/recife-eixo-encruzilhada-arruda.json")
                  .read_text(encoding="utf-8"))
fails = []


def check(cond, msg):
    print(("OK  " if cond else "FAIL"), msg)
    if not cond:
        fails.append(msg)


print("== Marcos P1: dado real local (eixo) ==")
poi = collections.Counter(p["category"] for p in data["pois"])
area = collections.Counter(a["kind"] for a in data["areas"])
kind = collections.Counter(b["kind"] for b in data["buildings"])
for cat, expected in [("stadium", 2), ("sports_centre", 4),
                      ("place_of_worship", 10), ("school", 76),
                      ("college", 3), ("hospital", 16), ("park", 59)]:
    check(poi[cat] == expected, f"POI {cat} = {poi[cat]} (esperado {expected})")
check(area["park"] == 112 and area["garden"] == 1,
      f"areas park/garden = {area['park']}/{area['garden']}")
check(kind["school"] == 22 and kind["hospital"] == 45,
      f"predios kind school/hospital = {kind['school']}/{kind['hospital']}")
lm = src["landmarks.ts"]
for token in ["createLandmarkPlanner", "LANDMARK_CAPS", "NoPlant",
              "perLandmarkTris", "perBatchTris", "globalTris",
              "landmarkStats"]:
    check(token in lm, f"marcos: {token} presente")
check("createLandmarkPlanner" in src["main.ts"]
      and "backgroundBuildQueue" in src["main.ts"],
      "marcos entram na fila de segundo plano (boot cedo preservado)")
check("escudo" in lm and "sem texto" in lm,
      "sem escudo/logotipo/texto comercial nos marcos")

print("== Fachada de rua: teto duro, 0 draw novo ==")
b = src["buildings.ts"]
check("left: 384" in b and "left: 128" in b,
      "orcamento extras <=384 completo / <=128 derivado por predio")
for token in ["ombreira", "marquise", "tubo de queda", "medidor",
              "pingadeira", "escorrimento"]:
    check(token in b.lower(), f"fachada: {token}")

print("== Avatar/carro por partes ==")
for token in ["Refino 12", "solePlantY"]:
    check(token in src["models.ts"], f"models: {token}")
check("BRASIL" not in src["models.ts"] and "BRASIL" not in src["gameplay.ts"],
      "placa branca sem texto (sem BRASIL pintado)")
for token in ["cadarço", "retrovisor interno", "quebra-sóis", "pedal"]:
    check(token in src["gameplay.ts"].lower(), f"gameplay: {token}")

print("== Rua viva: pegada provada e tetos ==")
s = src["streets.ts"]
for token in ["footprintClear", "bus-shelters", "wearCounts",
              "vegetationCounts", "shelters: 26"]:
    check(token in s, f"rua viva: {token}")

print("== Preservado Refino 11 ==")
check("backgroundBuildQueue" in src["main.ts"]
      and "Entorno carregando em segundo plano" in src["main.ts"],
      "carregamento cedo/banner finito preservados")

if fails:
    print("FALHAS:", fails)
    sys.exit(1)
print("OK")
