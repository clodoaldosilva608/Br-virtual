#!/usr/bin/env python3
"""Refino 54: defeitos da validação do preview 53."""
import sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
def read(p): return (ROOT / p).read_text()
fails = []; checks = 0
def check(c, msg):
    global checks; checks += 1
    print(("OK  " if c else "FAIL"), msg)
    if not c: fails.append(msg)
streets, life, main, css = (read("src/streets.ts"), read("src/life.ts"),
    read("src/main.ts"), read("src/style.css"))
check("distanceToBuilding" in streets and "< 3.2" in streets,
      "árvore com folga da fachada (sem copa no interior)")
check("sCap = spot.pit ? 1.0 : 1.28" in streets,
      "teto de escala de árvore por contexto")
check("h + 1.4" in read("src/refino46.ts"),
      "overlay de marco com base enterrada (sem bloco flutuante)")
check("Math.min(1.9" in streets and "meio do segmento em planta" in streets,
      "saia de calçada longa + fita vetada no meio em planta")
check("linha\n          // d'água" in read("src/urban-core.ts")
      or "outH > inH - 0.25" in read("src/urban-core.ts"),
      "espuma só na linha d'água")
bs = read("src/building-stream.ts")
check("volumes54" in bs and "removeObjects(remove)" in bs,
      "downgrade fecha removendo full (sem telhado duplo)")
check("2.6, 3.8" in read("src/landmarks.ts"), "portal sem vidro gigante")
check("clamp54" in main, "clamp de inclinação do carro no pouso")
check("presence keeper" in life and "keeperAccum" in life,
      "presence keeper mantém entorno visível povoado")
check("if (!car.active) continue" in life
      and "if (!ped.active) continue" in life,
      "reseed só move agente ativo")
check("night ? 8 : peak ? 20 : 18" in life,
      "teto histórico de carros elevado")
check("body.panel-open #hud" in css and "body.panel-open #labels" in css,
      "HUD recua com sidebar aberta, rótulos somem")
check(main.count("d < 4.5") >= 2 and "Saída pela porta: faltam" in main,
      "saída de interior raio 4,5 m sinalizada com distância")
check("outward[0] * 0.14" in read("src/gameplay.ts"),
      "marcador de porta fora da fachada")
print(f"\n{checks - len(fails)}/{checks} checks")
sys.exit(1 if fails else 0)
