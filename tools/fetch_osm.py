#!/usr/bin/env python3
"""Baixa dados reais do OpenStreetMap para uma área do mundo virtual.

Uso:
    python3 tools/fetch_osm.py

A consulta usa a Overpass API e grava a resposta bruta em
data/raw/olinda-sitio-historico-overpass.json (arquivo ignorado pelo Git).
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
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]


def build_query() -> str:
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
  node["amenity"]({b});
  node["tourism"]({b});
  node["shop"]({b});
  node["historic"]({b});
  node["leisure"]({b});
);
out geom;
""".strip()


def main() -> None:
    query = build_query()
    last_error: Exception | None = None
    for endpoint in ENDPOINTS:
        try:
            request = urllib.request.Request(
                endpoint,
                data=urllib.parse.urlencode({"data": query}).encode(),
                headers={
                    "User-Agent": "olinda-virtual/0.1 (GitHub clodoaldosilva608)"
                },
            )
            with urllib.request.urlopen(request, timeout=90) as response:
                data = json.load(response)
            OUTPUT.parent.mkdir(parents=True, exist_ok=True)
            OUTPUT.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
            print(f"OK: {len(data.get('elements', []))} elementos -> {OUTPUT}")
            print(f"Fonte: {endpoint}")
            print(f"Base OSM: {data.get('osm3s', {}).get('timestamp_osm_base')}")
            return
        except Exception as error:  # tenta o próximo servidor público
            last_error = error
            print(f"Falhou em {endpoint}: {error}")
    raise SystemExit(f"Nenhum servidor Overpass respondeu: {last_error}")


if __name__ == "__main__":
    main()
