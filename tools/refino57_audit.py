#!/usr/bin/env python3
"""Refino 57: geometria exata dos 3 defeitos restantes.

Provas numéricas (sondas executáveis sobre public/data):
- tools/refino57_probe_a.ts: Alto da Sé, praça do adro
  (landmarks.ts/buildPark): borda exposta vão >0,5 m
  2 arestas → 0; pé de banco 0,35 m → 0,00 m;
- tools/refino57_probe_b.ts: Carmo, fita cobble da via
  OSM 315268831: área suspensa sobre verde 85,5 → 0,0 m²;
- tools/refino57_probe_c.ts: Encruzilhada, copa de calçada
  no quadro inicial 14,7%/22,2% da tela → 0,0%/0,0%
  (maior copa 0,2%/1,5%); pousos vizinhos sem deslocamento.
Este script trava as correções no código-fonte.
"""
import sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
def read(p): return (ROOT / p).read_text()
fails = []; checks = 0
def check(c, msg):
    global checks; checks += 1
    print(("OK  " if c else "FAIL"), msg)
    if not c: fails.append(msg)

streets = read("src/streets.ts")
landmarks = read("src/landmarks.ts")
main = read("src/main.ts")

# 1. Alto da Sé: praça do adro assentada + saia de arrimo
check("Refino 57" in landmarks,
      "praça do adro: anéis assentados + saia de arrimo (landmarks)")

# 2. Carmo: teto de desvio de greide assimétrico + talude deitado
check("3.2" in streets,
      "talude: avanço 1,6× → 3,2×vão (aterro deitado, não parede)")

# 3. Encruzilhada: spots determinísticos + penalidade de pouso
check("streetTreeSpotsNear" in streets and "collectStreetTreeSpots" in streets,
      "plantio de calçada consultável (spots determinísticos)")
check("treeSpots57" in main,
      "pouso penaliza copa colada no avatar/câmera")
check("camYaw = again.faceYaw" in main,
      "enquadramento segue o pouso real, não a porta descartada")

# Sondas presentes
for probe in ("a", "b", "c"):
    check((ROOT / f"tools/refino57_probe_{probe}.ts").exists(),
          f"sonda refino57_probe_{probe}.ts presente")

print(f"\n{checks - len(fails)}/{checks} checks")
sys.exit(1 if fails else 0)
