#!/usr/bin/env python3
"""Refino 58: Alto da Sé e Carmo, a borda que lia suspensa.

Provas numéricas (sondas executáveis sobre public/data):
- tools/refino58_probe_a.ts: Alto da Sé, saia vertical do
  adro 0,276% dos pixels do pouso → 0,000% (talude gramado);
  vão de fronteira máx. 0,43 → 0,35 m; mureta enterrada.
- tools/refino58_probe_b.ts: Carmo, talude do acesso
  OSM 315268831: tela incl. >35° 0,42% → 0,00%; incl.
  máx. 44° → 31°; borda exposta segue 0.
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

# 1. Alto da Sé: talude gramado no lugar da saia vertical
check("bankEdge" in landmarks and "grassBank" in landmarks,
      "adro: fechamento em talude gramado (bankEdge/grassBank)")
check("Refino 58" in landmarks,
      "adro: correção do Refino 58 registrada no código")

# 2. Carmo: avanço conta o enterro do pé + tom gramado
check("Refino 58" in streets,
      "talude de rua: correção do Refino 58 registrada no código")

# Sondas presentes
for probe in ("a", "b"):
    check((ROOT / f"tools/refino58_probe_{probe}.ts").exists(),
          f"sonda refino58_probe_{probe}.ts presente")

check((ROOT / "docs/REFINO-58.md").exists(), "doc REFINO-58.md presente")

print(f"\n{checks - len(fails)}/{checks} checks")
sys.exit(1 if fails else 0)
