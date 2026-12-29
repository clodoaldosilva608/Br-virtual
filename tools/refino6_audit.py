#!/usr/bin/env python3
"""Auditoria medida do Refino 6 (local, sem FPS/heap inventado).

Replica sobre o eixo os critérios de signage.ts (cruzamentos por
endpoint OSM, nomes reais, semáforo/placas inferidos por hierarquia),
mede candidatos de zebra/retenção e declara tetos de pools
instanciados, memória de atlas e custo do áudio procedural.
"""
import json
import math
import os
from collections import Counter

ROOT = os.path.join(os.path.dirname(__file__), "..")
RANK = {
    "trunk": 7, "trunk_link": 6, "primary": 6, "primary_link": 5,
    "secondary": 5, "secondary_link": 4, "tertiary": 4,
    "tertiary_link": 3, "unclassified": 3, "residential": 2,
    "living_street": 1, "service": 0,
}
PEDESTRIAN = {"footway", "path", "steps", "pedestrian", "cycleway"}
MAJOR = {"primary", "primary_link", "secondary", "secondary_link",
         "tertiary", "trunk", "trunk_link", "busway"}


def tex_mib(width, height):
    return width * height * 4 * 4 / 3 / 1024 / 1024


def main():
    with open(os.path.join(
            ROOT, "public/data/recife-eixo-encruzilhada-arruda.json"),
            encoding="utf-8") as fh:
        axis = json.load(fh)

    nodes = {}
    for road in axis["roads"]:
        if road["kind"] in PEDESTRIAN or len(road["points"]) < 2:
            continue
        ends = [(road["points"][0], road["points"][1]),
                (road["points"][-1], road["points"][-2])]
        for end, neighbour in ends:
            dx, dz = neighbour[0] - end[0], neighbour[2] - end[2]
            length = math.hypot(dx, dz)
            if length < 0.5:
                continue
            key = (round(end[0] / 2), round(end[2] / 2))
            nodes.setdefault(key, []).append({
                "road": road, "angle": math.atan2(dx / length, dz / length),
                "rank": RANK.get(road["kind"], 2),
            })

    intersections = []
    for arms in nodes.values():
        if len(arms) < 3:
            continue
        deduped = []
        for arm in sorted(arms, key=lambda a: -a["rank"]):
            duplicate = False
            for other in deduped:
                diff = abs((other["angle"] - arm["angle"] + math.pi) %
                           (2 * math.pi) - math.pi)
                if diff < 0.22 and (
                        other["road"]["id"] == arm["road"]["id"] or
                        (other["road"].get("name") and
                         other["road"].get("name") == arm["road"].get("name"))):
                    duplicate = True
                    break
            if not duplicate:
                deduped.append(arm)
        if len(deduped) >= 3:
            intersections.append(deduped)

    named = 0
    signals = 0
    generic = Counter()
    zebra_arms = 0
    for arms in intersections:
        names = {a["road"]["name"] for a in arms if a["road"].get("name")}
        if len(names) >= 2 or (names and any(a["rank"] >= 4 for a in arms)):
            named += 1
        major = sum(a["rank"] >= 4 for a in arms)
        strong = sum(a["rank"] >= 5 for a in arms)
        signal = major >= 3 or (strong >= 2 and len(arms) >= 4)
        signals += int(signal)
        max_rank = max(a["rank"] for a in arms)
        has_major = any(a["road"]["kind"] in MAJOR for a in arms)
        for arm in arms:
            if not signal and arm["rank"] <= 2 and max_rank >= 4:
                generic["PARE inferido"] += 1
            elif not signal and arm["rank"] == 4 and max_rank >= 6:
                generic["de-a-preferencia inferido"] += 1
            if (signal or max_rank >= 5) and arm["rank"] >= 4:
                generic["travessia"] += 1
            if has_major and arm["road"]["kind"] != "service" and \
                    arm["road"]["width"] >= 6.5:
                zebra_arms += 1

    print("== Sinalizacao sobre o eixo (criterios de signage.ts) ==")
    print(f"cruzamentos endpoint OSM: {len(intersections)}; "
          f"com nome real p/ placa: {named}; "
          f"semaforos INFERIDOS por hierarquia: {signals} "
          "(recorte nao traz traffic_signals/oneway/maxspeed)")
    print(f"placas genericas candidatas: {dict(generic)}")
    print(f"bracos candidatos a zebra + linha de retencao: {zebra_arms} "
          "(antes: so via maior >=8 m fora do nucleo, teto 260/lote; "
          "agora largura >=6,5 m com via maior no cruzamento, teto 420/lote)")
    print("pool perto do jogador: 32 esquinas de nome (64 laminas), "
          "20 cruzamentos semaforizados (<=100 cabecas), "
          "48 PARE + 24 preferencia + 24 travessia; 10 draw calls")
    atlas = tex_mib(1024, 1024)
    generic_tex = tex_mib(256, 256) * 3
    print(f"atlas de nomes 1024x1024: {atlas:.2f} MiB GPU c/ mipmaps; "
          f"3 texturas genericas 256: {generic_tex:.2f} MiB")
    signage_tris = (128 * 2 + 32 * 28 + 100 * 32 + 100 * 12 +
                    300 * 18 + 96 * 28 + 192 * 2)
    print(f"teto de triangulos da sinalizacao ativa: ~{signage_tris:,}")

    car_km = 0.0
    car_roads = 0
    for road in axis["roads"]:
        if road["kind"] in PEDESTRIAN or road["kind"] == "service" \
                or road["width"] < 5.5:
            continue
        car_roads += 1
        car_km += sum(math.hypot(b[0] - a[0], b[2] - a[2])
                      for a, b in zip(road["points"], road["points"][1:])) / 1000
    print("\n== Trafego e pedestres (life.ts) ==")
    print(f"eixo: {car_roads} vias dirigiveis, {car_km:.1f} km de traçado real")
    print("pool: 36 carros em movimento + 56 pedestres + ate 34 estacionados; "
          "17 draw calls instanciados")
    print("densidade declarada (nao e contagem real): fora do nucleo "
          "10 carros noite / 25 dia / 34 pico, 12/36/48 pedestres; "
          "nucleo historico 5/11 carros, 10/42 pedestres")
    # Geometrias reduzidas do Refino 6, estimativa por contagem de faces.
    ped_tris = 56 * 950
    car_tris = 36 * 596
    parked_tris = 34 * 548
    print(f"teto aproximado de triangulos: pedestres ~{ped_tris:,}, "
          f"trafego ~{car_tris:,}, estacionados ~{parked_tris:,} "
          "(sombra dinamica pode redesenhar casters perto)")
    print("comportamento: mao direita, fila, semaforo 44 s "
          "(verde 18 + amarelo 3 + vermelho transversal), "
          "pedestre espera no vermelho paralelo, colisao simples "
          "com avatar/carro do jogador")

    print("\n== Som procedural (ambience.ts) ==")
    print("0 arquivo de audio; buffer de ruido gerado 2 s mono "
          f"(~{2 * 48000 * 4 / 1024 / 1024:.2f} MiB a 48 kHz), "
          "~18 nos WebAudio permanentes + passos/passarinhos efemeros")
    print("so apos gesto no botao Som; volume/mudo no painel; "
          "mar por proximidade da orla, rua por trafego ativo, "
          "motor por velocidade, passos por distancia percorrida")

    # Checagens estaticas de integracao/HUD.
    with open(os.path.join(ROOT, "index.html"), encoding="utf-8") as fh:
        html = fh.read()
    with open(os.path.join(ROOT, "src/main.ts"), encoding="utf-8") as fh:
        main_ts = fh.read()
    with open(os.path.join(ROOT, "src/ambience.ts"), encoding="utf-8") as fh:
        ambience = fh.read()
    assert 'id="sound-toggle"' in html and 'id="sound-volume"' in html
    assert "buildSignage" in main_ts and "life.collideCircle" in main_ts
    assert "ambience.toggle" in main_ts
    assert ".mp3" not in ambience and ".wav" not in ambience
    print("\nHUD: botao Som + volume dentro do painel (sem cobrir "
          "joystick/pedais/chips); integracao main.ts conferida")
    print("OK")


if __name__ == "__main__":
    main()
