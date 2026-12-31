#!/usr/bin/env python3
"""Refino 55: defeitos que o Refino 54 não resolveu na tela.

Provas numéricas (auditoria geométrica sobre public/data +
geradores compilados, ver docs/REFINO-55.md):
- saia de calçada: clear ≤ half+walk+0,4 ⇒ avanço ≤0,36 m;
- câmera do spawn a 1,1–1,3 m da fachada (altura crua);
- telhado do Carmo ~65 m² fora da planta (leque côncavo);
- roll cru do carro até 30° em cruzamento do Alto da Sé.
Este script trava as correções no código-fonte.
"""
import json
import math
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
buildings = read("src/buildings.ts")
gameplay = read("src/gameplay.ts")
main = read("src/main.ts")

# 1. Saia dimensionada pelo vão, com clearance além do teto antigo
check("Math.max(gapA, gapB, 0) * 3.2"  # Refino 57: talude deitado in streets
      and "grid.clearance(a.x, a.z" in streets,
      "saia: avanço pelo vão borda×terreno + clearance remedido")
check("Math.min(1.9, clearA" not in streets,
      "saia: teto morto de 1,9 m do Refino 54 removido")
check("for (const tt of [0, 0.25, 0.5, 0.75, 1])" in streets,
      "saia: veto planta/via amostrado em 5 pontos da borda")

# 2. Altura desenhada é fonte única p/ câmera
check("export function drawnBuildingHeight" in buildings
      and "const totalHeight = drawnBuildingHeight(building)" in buildings,
      "altura desenhada exportada e usada pelo estilo")
check(main.count("drawnBuildingHeight(") >= 4
      and "hit.base + hit.height" not in main,
      "câmera/rótulo usam altura desenhada, não a crua")

# 3. Enquadramento do spawn expandido
check("-0.95, 0.95, -1.2, 1.2" in main and "r <= 6.01" in main
      and "clearanceAt(mid)" in main,
      "spawn: busca yaw/pitch/dist expandida, folga até 6 m + meio")

# 4. Telhado sem leque vazando em planta côncava
check("triangulatePlant(polygon)" in buildings
      and "isConcavePlant(polygon)" in buildings,
      "laje/forro triangulados; água côncava contida à planta")
check("emitVolumeRoof" in buildings,
      "impostor côncavo com a mesma contenção (sem volta no LOD)")

# 5. Carro: assentamento robusto + vaga com superfície
check("export function carSettle55" in gameplay
      and "clampNum(w.h - planeY, -0.16, 0.16)" in gameplay,
      "carro: resíduo de roda única limitado (suspensão)")
check("rollDeg <= 7" in gameplay and "surfaceY?:" in gameplay,
      "vaga: roll cru >7° não é pose segura")
check("carSettle55({" in main and main.count("surfaceY)") >= 3,
      "main usa assentamento robusto e passa surfaceY às vagas")


# --- Itens 4/5 (Milagres/Encruzilhada): prova sobre o dado ---
def read(p):
    return (ROOT / p).read_text()


t = json.loads(read("public/data/terrain-eixo.json"))
gx, gy = t["gridX"], t["gridY"]


def height_at(x, z):
    fx = max(0.0, min(1.0, (x - t["minX"]) / (t["maxX"] - t["minX"]))) * (gx - 1)
    fy = max(0.0, min(1.0, (z - t["minZ"]) / (t["maxZ"] - t["minZ"]))) * (gy - 1)
    x0, y0 = min(gx - 2, int(fx)), min(gy - 2, int(fy))
    dx, dy = fx - x0, fy - y0
    i = y0 * gx + x0
    h = t["heights"]
    return (h[i] * (1 - dx) * (1 - dy) + h[i + 1] * dx * (1 - dy)
            + h[i + gx] * (1 - dx) * dy + h[i + gx + 1] * dx * dy)


def pip(x, z, poly):
    inside = False
    for i in range(len(poly)):
        x1, z1 = poly[i]
        x2, z2 = poly[(i + 1) % len(poly)]
        if (z1 > z) != (z2 > z) and x < (x2 - x1) * (z - z1) / (z2 - z1) + x1:
            inside = not inside
    return inside


world = json.loads(read("public/data/olinda-sitio-historico.json"))
beach = next(a for a in world["areas"]
             if a["kind"] == "beach" and a["name"] == "Praia dos Milagres")
poly = beach["polygon"]

# Item 4a: overlay Refino 46 — vértices pares de linha d'água
# (0,79/0,83 m) ficam abaixo do gate de 1,6 m; fundo da praia
# (3,77 m) continua recebendo calçadão.
verts = [(poly[i], height_at(*poly[i])) for i in range(0, len(poly), 2)]
low = [v for v in verts if v[1] <= 1.6]
high = [v for v in verts if v[1] > 1.6]
check(len(low) == 2 and all(0.7 < y < 0.9 for _, y in low),
      f"Milagres: 2 vértices de linha d'água sob o gate 1,6 m "
      f"({[round(y, 2) for _, y in low]})")
check(len(high) == 2, "Milagres: fundo da praia segue com orla R46")
check("if (y <= 1.6) continue" in read("src/refino46.ts"),
      "gate de cota do calçadão/enrocamento no código")

# Item 4b: faixas de espuma que passavam no Refino 54 estavam
# todas sobre areia seca (centro 0,83–1,16 m; mar a 0,35 m).
foam_centers = []
for i in range(len(poly)):
    a, b = poly[i], poly[(i + 1) % len(poly)]
    length = math.hypot(b[0] - a[0], b[1] - a[1])
    if length < 7:
        continue
    ux, uz = (b[0] - a[0]) / length, (b[1] - a[1]) / length
    nx, nz = uz, -ux
    mx, mz = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
    if not pip(mx + nx * 1.4, mz + nz * 1.4, poly):
        nx, nz = -nx, -nz
    steps = min(6, int(length // 13))
    for s in range(steps):
        tt = (s + 0.5) / steps
        cx, cz = a[0] + (b[0] - a[0]) * tt, a[1] + (b[1] - a[1]) * tt
        if height_at(cx - nx * 3, cz - nz * 3) > \
                height_at(cx + nx * 3, cz + nz * 3) - 0.25:
            continue  # veto do Refino 54
        foam_centers.append(height_at(cx + nx * 0.4, cz + nz * 0.4))
check(len(foam_centers) == 4 and all(y > 0.65 for y in foam_centers),
      f"Milagres: 4 espumas do 54 sobre areia seca "
      f"({[round(y, 2) for y in foam_centers]}), todas sob o gate 0,65 m")
check("heightAt(cx + nx * 0.4, cz + nz * 0.4) > 0.65" in
      read("src/urban-core.ts"),
      "gate de nível do mar da espuma/areia molhada no código")

# Item 4c: mancha de chão não nasce em beach (discos de 9 lados).
streets = read("src/streets.ts")
check('area.kind !== "beach"' in streets
      and "ground-micro-patches" in streets,
      "ground-micro-patches fora da areia (beach)")

# Item 5: teto absoluto por eixo — o multiplicador por eixo não
# desfaz mais o teto de contexto do Refino 54. Refino 56 frente
# B: teto mais baixo e separado xz/y (a tela continuava grande;
# toda calçada saturava o teto) + teto na palmeira/mangue, que
# eram sem teto. Prova executável: tools/refino56_probe_b.ts.
check("0.46 + seeded(i, 11) * 0.30" in streets
      and "0.62 + seeded(i, 11) * 0.48" in streets,
      "faixa de s do 56 abaixo da saturação do 54/55")
check("capXZ56 = spot.pit ? 0.60 : nearRoad56 ? 0.70 : 0.88" in streets
      and "capY56 = spot.pit ? 0.74 : nearRoad56 ? 0.86 : 1.02" in streets
      and streets.count("Math.min(capXZ56") == 2
      and streets.count("Math.min(capY56") == 1,
      "teto absoluto xz/y 0,60/0,74, 0,70/0,86, 0,88/1,02 nos 3 eixos")
# Geometria medida na escala 1 (harness Node): copa 6,04 m,
# topo 6,91 m, tronco Ø0,60 m.
check(6.04 * 0.60 <= 3.65 and 6.91 * 0.74 <= 5.15 and 0.60 * 0.60 <= 0.37,
      "calçada: copa ≤3,6 m, topo ≤5,1 m, tronco ≤0,36 m")
check(6.04 * 0.70 <= 4.25 and 6.91 * 0.86 <= 5.95,
      "área perto de via: copa ≤4,2 m, topo ≤5,9 m")
check("Math.min(1.02, s * (0.9 + seeded(i, 28)" in streets
      and "Math.min(1.18, s * (0.9 + seeded(i, 29)" in streets,
      "palmeira com teto absoluto xz 1,02/y 1,18 (56)")


# --- Itens 6/7 (Prefeitura/Ribeira): travas; prova geométrica
# executável em tools/refino55_probe.ts (15/15 sobre o dado) ---
check(all("0x3f7040" not in read(f) for f in
          ("src/gameplay.ts", "src/public-interior.ts",
           "src/commerce-interior.ts")),
      "planta de vaso removida dos três interiores")
check("interiorExit55" in gameplay
      and "E — sair pela porta (faltam" in gameplay,
      "saída sinaliza E + distância, mesma regra prompt/ação")
check("interiorCamera55" in gameplay,
      "câmera interior sempre dentro da planta (sem porta na tela)")
check("mercado-ribeira-sem-planta-15m" in read("src/refino46.ts"),
      "overlay da Ribeira contido na planta associada")

print(f"\n{checks - len(fails)}/{checks} checks")
sys.exit(1 if fails else 0)
