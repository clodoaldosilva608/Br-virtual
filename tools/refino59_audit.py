#!/usr/bin/env python3
"""Refino 59: evento frevo/Carnaval (Fase 4, cidade viva).

Trava no código-fonte: bloco genérico sem marca, janela
declarada 16h-19h ou acionamento no painel, tetos de agentes/
draw calls, som procedural atrás do botão Som. Prova
executável: tools/refino59_probe.ts sobre o dado real.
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

refino = read("src/refino59.ts")
frevo = read("src/frevo.ts")
ambience = read("src/ambience.ts")
main = read("src/main.ts")
index = read("index.html")
life = read("src/life.ts")

check("FREVO_WINDOW59" in refino and "start: 16" in refino
      and "end: 19" in refino,
      "janela declarada 16h-19h (não enfeite permanente)")
check("FREVO_CAPS59" in refino and "folioes: 36" in refino
      and "bonecos: 3" in refino and "drawCalls: 4" in refino,
      "tetos declarados: 36 foliões, 3 bonecos, 4 draw calls")
check("movingCars: 36" in life and "pedestrians: 56" in life,
      "LIFE_CAPS intacto")
check("InstancedMesh" in frevo and "pickRoute" in frevo,
      "bloco instanciado em percurso sobre via real")
check("frevo-toggle" in index and "frevo-toggle" in main
      and "setForced" in main,
      "acionamento no painel ligado ao bloco")
check("frevoLevel" in ambience and "frevoTick" in ambience
      and "frevoLevel" in main,
      "som procedural de frevo alimentado pela distância")
check("if (!ctx || !enabled) return;" in ambience,
      "som só com o botão Som ligado (gesto do jogador)")
check((ROOT / "tools/refino59_probe.ts").exists(),
      "sonda refino59_probe.ts presente")
check((ROOT / "docs/REFINO-59.md").exists(), "doc REFINO-59.md presente")

print(f"\n{checks - len(fails)}/{checks} checks")
sys.exit(1 if fails else 0)
