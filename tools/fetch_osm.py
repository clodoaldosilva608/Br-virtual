#!/usr/bin/env python3
"""Baixa dados reais do OpenStreetMap para uma área do mundo virtual.

Uso:
    python3 tools/fetch_osm.py

Duas consultas Overpass (a geometria completa só do mundo físico; os
pontos comerciais/públicos vêm com centro + todas as tags, o que é
leve e preserva opening_hours/phone/website/endereço/brand/operator
quando existem no OSM — nunca inventamos contato):

  1. mundo: prédios, vias, áreas (out geom)
  2. pontos: amenity/shop/office/tourism/leisure/healthcare/craft/
     historic/emergency como nó, via ou relação (out center tags)

As respostas são mescladas por (tipo, id) em
data/raw/olinda-sitio-historico-overpass.json (ignorado pelo Git).
Dados © OpenStreetMap contributors, licença ODbL 1.0.
"""
from __future__ import annotations

import json
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "data" / "raw" / "olinda-sitio-historico-overpass.json"

# Sul, Oeste, Norte, Leste. Recorte inicial: Sítio Histórico e entorno imediato
# (Alto da Sé, Quatro Cantos, Carmo, Varadouro e orla próxima).
BBOX = (-8.0240, -34.8630, -8.0040, -34.8420)

ENDPOINTS = [
    "https://z.overpass-api.de/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
]

POI_KEYS = (
    "amenity", "shop", "office", "tourism", "leisure",
    "healthcare", "craft", "historic", "emergency",
)


def build_world_query() -> str:
    b = ",".join(str(v) for v in BBOX)
    return f"""
[out:json][timeout:60];
(
  way["building"]({b});
  relation["building"]({b});
  way["highway"]({b});
  way["leisure"]({b});
  way["natural"]({b});
  way["landuse"]({b});
);
out geom;
""".strip()


def build_poi_query() -> str:
    b = ",".join(str(v) for v in BBOX)
    parts = "\n".join(f'  nwr["{key}"]({b});' for key in POI_KEYS)
    return f"""
[out:json][timeout:60];
(
{parts}
);
out center tags;
""".strip()


def fetch(query: str) -> dict:
    import time

    last_error: Exception | None = None
    # Servidores públicos do Overpass oscilam (502/504): duas rodadas.
    for attempt in range(2):
        if attempt:
            time.sleep(20)
        for endpoint in ENDPOINTS:
            try:
                request = urllib.request.Request(
                    endpoint,
                    data=urllib.parse.urlencode({"data": query}).encode(),
                    headers={
                        "User-Agent": "olinda-virtual/0.2 (GitHub clodoaldosilva608)"
                    },
                )
                with urllib.request.urlopen(request, timeout=120) as response:
                    data = json.load(response)
                print(f"Fonte: {endpoint} ({len(data.get('elements', []))} elementos)")
                return data
            except Exception as error:  # tenta o próximo servidor público
                last_error = error
                print(f"Falhou em {endpoint}: {error}")
    raise SystemExit(f"Nenhum servidor Overpass respondeu: {last_error}")


def main() -> None:
    world = fetch(build_world_query())
    pois = fetch(build_poi_query())

    merged: dict[tuple[str, int], dict] = {}
    # Pontos primeiro; a versão com geometria do mundo sobrescreve,
    # mas herdamos as tags completas da consulta de pontos.
    for element in pois.get("elements", []):
        merged[(element["type"], element["id"])] = element
    for element in world.get("elements", []):
        key = (element["type"], element["id"])
        if key in merged:
            tags = {**(merged[key].get("tags") or {}),
                    **(element.get("tags") or {})}
            element = {**element, "tags": tags}
            if "center" in merged[key]:
                element["center"] = merged[key]["center"]
        merged[key] = element

    data = {
        "version": world.get("version"),
        "generator": world.get("generator"),
        "osm3s": world.get("osm3s", {}),
        "elements": list(merged.values()),
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    print(f"OK: {len(data['elements'])} elementos mesclados -> {OUTPUT}")
    print(f"Base OSM: {data['osm3s'].get('timestamp_osm_base')}")


if __name__ == "__main__":
    main()
