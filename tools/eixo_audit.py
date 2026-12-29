#!/usr/bin/env python3
"""Auditoria OSM do eixo Encruzilhada/Campo Grande/Arruda/Aflitos.

Conta, sem baixar geometria, os elementos da faixa nova proposta
(lat -8.048..-8.004, lon -34.905..-34.878) em quatro faixas de
latitude. Elemento que cruza a divisa de faixa pode contar duas
vezes: o total é teto aproximado de inventário, não contagem final
deduplicada. Dados © OpenStreetMap contributors, ODbL 1.0.

Uso: python3 tools/eixo_audit.py
429 do Overpass = parada dura, sem nova tentativa.
"""
from __future__ import annotations

import json
import time
import urllib.error
import urllib.parse
import urllib.request

ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]
USER_AGENT = "OlindaVirtual/eixo-audit (GitHub clodoaldosilva608)"
WEST, EAST = -34.905, -34.878
BANDS = [(-8.048, -8.037), (-8.037, -8.026),
         (-8.026, -8.015), (-8.015, -8.004)]


def count(body: str) -> tuple[int | None, str | None]:
    query = f"[out:json][timeout:60];({body});out count;"
    for endpoint in ENDPOINTS:
        request = urllib.request.Request(
            endpoint,
            data=urllib.parse.urlencode({"data": query}).encode(),
            headers={"User-Agent": USER_AGENT},
        )
        try:
            with urllib.request.urlopen(request, timeout=90) as response:
                data = json.load(response)
            total = int(data["elements"][0]["tags"]["total"])
            return total, data.get("osm3s", {}).get("timestamp_osm_base")
        except urllib.error.HTTPError as error:
            if error.code == 429:
                raise SystemExit(
                    "Overpass respondeu 429 (rate limit): parada dura, "
                    "sem nova tentativa. Rode de novo mais tarde.")
            print(f"  falhou {endpoint}: HTTP {error.code}")
        except Exception as error:  # rede/timeout: próximo endpoint
            print(f"  falhou {endpoint}: {error}")
    return None, None


def main() -> None:
    totals = {"buildings": 0, "roads": 0, "roads_named": 0}
    for south, north in BANDS:
        bbox = f"({south},{WEST},{north},{EAST})"
        queries = {
            "buildings": f'way["building"]{bbox};relation["building"]{bbox};',
            "roads": f'way["highway"]{bbox};',
            "roads_named": f'way["highway"]["name"]{bbox};',
        }
        for name, body in queries.items():
            total, base = count(body)
            print(f"{south}..{north} {name}: {total} (base OSM {base})")
            if total is not None:
                totals[name] += total
            time.sleep(2)
    print(f"Soma das faixas (teto aproximado): {totals}")


if __name__ == "__main__":
    main()
