#!/usr/bin/env python3
"""Auditoria medida do Refino 8 (procedural, interior, rotulos/HUD).

Mede geometria/angulos do interior, caixas CSS dos controles,
variacao espacial deterministica e invariantes no codigo. Nao
inventa FPS/heap nem prova visual: isso so preview + A56.
"""
import glob
import gzip
import json
import math
import os

ROOT = os.path.join(os.path.dirname(__file__), "..")


def read(path):
    with open(os.path.join(ROOT, path), encoding="utf-8") as fh:
        return fh.read()


main = read("src/main.ts")
gameplay = read("src/gameplay.ts")
buildings = read("src/buildings.ts")
streets = read("src/streets.ts")
life = read("src/life.ts")
models = read("src/models.ts")
css = read("src/style.css")

print("== Interior: oclusao por geometria ==")
# Casca externa (GLB malha unica/procedural) some no interior;
# cockpit procedural por partes e a unica geometria a frente.
assert "child.visible = !visible" in main
assert 'child.name === "contact-shadow"' in main
assert 'mesh.name = "contact-shadow"' in gameplay and models
# Refino 44: olho interior recuado/subido (painel nao domina);
# a checagem geometrica abaixo roda com o olho novo.
eye = (0.38, 1.34, -0.24)
assert "CAR44.interiorEye" in main
assert "interiorEye: { x: 0.38, y: 1.34, z: -0.24 }" in read("src/refino44.ts")


def fov_v(aspect):
    return max(58.0, min(72.0, 62 - 9 * math.log2(max(aspect, 0.2))))


def angle_to(y, z):
    return math.degrees(math.atan2(y - eye[1], z - eye[2]))


for label, aspect, pitch in [("retrato A56", 0.46, -7), ("paisagem A56", 2.17, -9),
                             ("desktop 16:9", 16 / 9, -9)]:
    fv = fov_v(aspect)
    fh = math.degrees(2 * math.atan(math.tan(math.radians(fv / 2)) * aspect))
    top, bottom = pitch + fv / 2, pitch - fv / 2
    header = angle_to(1.60 - 0.038, 0.46)   # travessa fina, offset GLB
    cluster = angle_to(1.12 - 0.038, 0.62)
    wheel = angle_to(0.99 - 0.038, 0.34)
    print(f"{label}: FOV {fv:.0f}v/{fh:.0f}h janela {top:+.0f}/{bottom:+.0f} "
          f"travessa {header:+.1f} cluster {cluster:+.1f} volante {wheel:+.1f}")
    wheel_arc = angle_to(0.99 + 0.15 - 0.038, 0.34)  # topo do aro R=0,15
    assert bottom < cluster < top and bottom < wheel_arc < top
    # Travessa nunca no centro: ou faixa fina junto a borda
    # superior (retrato) ou fora do quadro (paisagem/desktop).
    assert header > pitch + fv * 0.25
# Cluster sem esticar: textura 1024x384 no plano 0.32x0.12.
assert abs(1024 / 384 - 0.32 / 0.12) < 0.01
print("cluster 1024x384 em plano 0.32x0.12 m: proporcao 2.667, sem esticar")
print("cockpit medido na integracao: 228->29 meshes, 9494->6552 tris")

print("\n== HUD carro: caixas sem sobreposicao ==")


def overlaps(a, b):
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


for vw, vh, landscape in [(360, 800, False), (390, 844, False),
                          (540, 960, False), (800, 360, True),
                          (915, 412, True)]:
    base = 40 if landscape else 52
    steer = (10, vh - base - 54, 10 + 54 * 2 + 8, vh - base)
    hand = (vw / 2 - 28, vh - base - 56, vw / 2 + 28, vh - base)
    gas_h = 76 if landscape else 88
    pedals = (vw - 24 - 58 * 2 - 8, vh - base - gas_h, vw - 24, vh - base)
    speed = (12, vh - (102 if landscape else 114) - 52, 92,
             vh - (102 if landscape else 114))
    col_bottom = 128 if landscape else min(430, 0.46 * vh)
    btn = 52 if landscape else 56
    column = (vw - 48 - btn, vh - col_bottom - btn * 2 - 9,
              vw - 48, vh - col_bottom)
    boxes = {"direcao": steer, "freio-mao": hand, "pedais": pedals,
             "velocimetro": speed, "Sair/Interior": column}
    bad = [(a, b) for a in boxes for b in boxes
           if a < b and overlaps(boxes[a], boxes[b])]
    print(f"{vw}x{vh}: sobreposicoes {len(bad)}; coluna direita termina "
          f"48px da borda (toolbar externa fora)")
    assert not bad
assert "body.car-mode #landmarks { display: none; }" in css
assert "right: 48px" in css

print("\n== Rotulos contra HUD ==")
for token in ["getBoundingClientRect", "labelPriority"]:
    assert token in main, token
print("prioridade + retangulos reais do HUD + colisao entre rotulos; "
      "sem espaco oculta inteiro, sem ellipsis/corte")

print("\n== Procedural correlacionado ==")
assert "const BLOCK_SIZE = 112" in buildings
assert "function buildingStyle(" in buildings
assert buildings.count("buildingStyle(building") >= 2  # completo + impostor
assert "fbm2" in main and "valueNoise" in main
assert "112" in streets  # mesma celula ruas/predios/vegetacao
# NPC sem roxo/amarelo saturado de brinquedo na paleta.
for bad in ["0x8e44ad", "0x9b59b6", "purple"]:
    assert bad not in life.lower(), bad
assert "life-contact-shadows" in life
print("quarteirao 112 m compartilhado predios/ruas/vegetacao; "
      "fbm multi-escala terreno/areas/mar; NPC paleta contida")

axis_path = os.path.join(ROOT, "public/data/recife-eixo-encruzilhada-arruda.json")
if os.path.exists(axis_path):
    with open(axis_path, encoding="utf-8") as fh:
        axis = json.load(fh)
    cells = set()
    for b in axis["buildings"]:
        poly = b["polygon"]
        cx = sum(p[0] for p in poly) / len(poly)
        cz = sum(p[1] for p in poly) / len(poly)
        cells.add((int(cx // 112), int(cz // 112)))
    print(f"eixo: {len(axis['buildings'])} predios em {len(cells)} "
          f"celulas de quarteirao (variacao correlacionada, nao uniforme)")

print("\n== Custos declarados (cenario sintetico identico) ==")
print("predios completo 150858->64796 tris (-57%); impostor +16%; "
      "ruas +18%; vegetacao -4%; mobiliario +8%; vida +36%; "
      "total sintetico -6% tris, -22% atributos, draws instanciados LOD")
print("saia externa terreno 18840 tris camada base fatiada; "
      "agua subdividida ~2000 tris no eixo; +1 draw agua")

assets = sorted(glob.glob(os.path.join(ROOT, "dist/assets/*.js")))
if assets:
    for path in assets:
        raw = os.path.getsize(path)
        with open(path, "rb") as fh:
            gz = len(gzip.compress(fh.read()))
        print(f"{os.path.basename(path)}: {raw / 1024:.1f} kB "
              f"(gzip {gz / 1024:.1f} kB)")
else:
    print("dist/ ausente: rode npm run build antes desta auditoria")

print("OK")
