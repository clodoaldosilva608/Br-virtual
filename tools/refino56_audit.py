#!/usr/bin/env python3
"""Refino 56: os 4 defeitos restantes após o Refino 55.

Provas numéricas (sondas executáveis sobre public/data):
- tools/refino56_probe_a.ts: borda exposta >0,5 m sem aterro
  Alto 191,5 m → 0, Carmo 119,5 m → 0, Quatro Cantos → 0;
- tools/refino56_probe_b.ts: copa máx. Encruzilhada ≤120 m
  6,05 → 4,75 m; palmeira Milagres 11,86 → 7,89 m;
- tools/refino56_probe_c.ts: painéis na frustum de entrada da
  Ribeira ~22%/41% da tela → 0,0%; telhado no spawn 0,00 m²
  fora da planta.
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
gameplay = read("src/gameplay.ts")
main = read("src/main.ts")
refino47 = read("src/refino47.ts")

# 1/2. Borda sem saia: subdivisão onde o veto morde + arrimo
check("arrimo" in streets and "apronSide(mid," in streets,
      "saia: subdivisão onde o veto morde + saia de arrimo")
check("4.6," in streets,
      "talude: teto 3,2 → 4,6 m onde há verde aberto")

# 3. Árvore: teto absoluto xz/y separado + palmeira/mangue
check("0.60" in streets and "0.70" in streets,
      "copa larga: teto xz calçada 0,60 / perto de via 0,70")
check(streets.count("1.02") >= 3,
      "palmeira/mangue com teto absoluto (copa ≤7,9 m)")

# 4. Ribeira: quadros/letreiro rentes à parede real
check("DecorWall56" in gameplay and "spawn56" in gameplay,
      "quadros/letreiro na parede do fundo real, não no layout")
check("doorMarkers.visible = !inside" in main,
      "marcador de porta oculto dentro do interior")

# Extra: prompt externo com distância
check("porta a" in refino47,
      "prompt externo de entrada mostra distância")

# Sondas presentes
for probe in ("a", "b", "c"):
    check((ROOT / f"tools/refino56_probe_{probe}.ts").exists(),
          f"sonda refino56_probe_{probe}.ts presente")

print(f"\n{checks - len(fails)}/{checks} checks")
sys.exit(1 if fails else 0)
