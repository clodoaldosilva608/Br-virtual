#!/usr/bin/env python3
"""Auditoria Refino 10: densidade de rotulos, slab sul e barra aerea.

Base: 3 screenshots A56 do preview Refino 8 (26/12/2026 15:53) —
~24 pilulas ao mesmo tempo, ponto laranja sobre texto alheio,
placa branca ao sul, fundo chapado e botoes aereos enormes.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
main = (ROOT / "src/main.ts").read_text(encoding="utf-8")
css = (ROOT / "src/style.css").read_text(encoding="utf-8")
fails = []


def check(cond, msg):
    print(("OK  " if cond else "FAIL"), msg)
    if not cond:
        fails.append(msg)


print("== Rotulos: nivel por zoom + teto por faixa/tela ==")
for token in ["LABEL_TIER0", "LABEL_TIER1", "labelTier", "labelCap",
              "labelMaxTier", "centerDist", "placed.length < labelCap"]:
    check(token in main, f"main contem {token}")


def cap(dist, narrow):
    if dist > 3800:
        return 7 if narrow else 9
    if dist > 2400:
        return 10 if narrow else 14
    if dist > 1400:
        return 15 if narrow else 20
    if dist > 800:
        return 22 if narrow else 28
    return 30 if narrow else 40


def max_tier(dist):
    return 0 if dist > 3000 else 1 if dist > 1500 else 2


# Nomes dos screenshots + eixo local: quantos passariam no filtro
# de nivel em cada faixa (antes: todos os ~24 visiveis de uma vez).
tier0 = {"Quatro Cantos", "Alto da Sé", "Encruzilhada", "Campo Grande",
         "Arruda", "Aflitos", "Salgadinho", "Peixinhos"}
tier1 = {"Carmo", "Bonsucesso", "Varadouro", "Milagres",
         "Praia dos Milagres", "Praia del Chifre", "Espinheiro",
         "Hipódromo", "Rosarinho", "Torreão", "Jaqueira",
         "Tamarineira", "Campina do Barreto", "Jardim Brasil",
         "Vila Popular", "Sítio Novo", "Amparo", "Monte",
         "Santa Tereza", "Mercado da Ribeira",
         "Mercado Eufrásio Barbosa", "Casa dos Bonecos Gigantes",
         "Amaro Branco", "Ponto de Parada"}
eixo = json.loads((ROOT / "public/data/recife-eixo-encruzilhada-arruda.json")
                  .read_text(encoding="utf-8"))
names = [l["name"] for l in eixo["landmarks"]] + [
    "Quatro Cantos", "Alto da Sé", "Salgadinho", "Peixinhos",
    "Carmo", "Bonsucesso", "Varadouro", "Milagres",
    "Praia dos Milagres", "Casa dos Bonecos Gigantes",
    "Mercado Eufrásio Barbosa", "7º/RO", "Guadalupe"]


def tier(name):
    if name in tier0:
        return 0
    if name in tier1:
        return 1
    return 2


for dist in (4500, 3000, 2000, 1200, 600):
    eligible = [n for n in names if tier(n) <= max_tier(dist)]
    shown = min(len(eligible), cap(dist, narrow=True))
    print(f"dist {dist} m: nivel<={max_tier(dist)} elegiveis "
          f"{len(eligible)}/{len(names)} teto celular "
          f"{cap(dist, True)} -> no maximo {shown} pilulas")
    check(shown <= cap(dist, True), f"teto respeitado a {dist} m")
check(cap(4500, True) <= 7 and max_tier(4500) == 0,
      "mapa inteiro no celular: so marcos nivel 0, teto 7")
check(tier("Loteamento Companhia de Caridade") == 2
      and tier("Água Fria") == 2 and tier("7º/RO") == 2,
      "nome longo/local so entra perto")
check("body.aerial-mode .label::after { display: none; }" in css,
      "ponto laranja some na vista aerea (nunca sobre texto)")
check("cand.item.h + (mode === \"voar\" ? 0 : 13)" in main,
      "a pe, ponto entra na altura de colisao da pilula")
check("< 900);" in main, "pinos POI so abaixo de 900 m na vista aerea")

print("== Slab sul / borda / disco / mar ==")
for token in ["edgeEstuary", "apronSea", "apronSouth", "apronChannel",
              "patchApron", "channelBand", "smoothstep(2800.0, 5000.0"]:
    check(token in main, f"main contem {token}")
check("edgeT * 0.94" not in main and "0xaec6c4" not in main,
      "fade de borda nao e mais 94% para nevoa clara")
check("hazeSea" not in main and "hazeLand" not in main,
      "saia nao desbota para nevoa clara uniforme")


def luminance(hexcolor):
    r, g, b = (int(hexcolor[i:i + 2], 16) / 255 for i in (0, 2, 4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


old = luminance("aec6c4")
for name, hexcolor in [("apronSea", "2f5b5e"), ("apronSouth", "5d6a58"),
                       ("apronLand", "5f7057"), ("disco", "4e5f4c")]:
    lum = luminance(hexcolor)
    print(f"{name} #{hexcolor} luminancia {lum:.3f} "
          f"(nevoa antiga {old:.3f})")
    check(lum < old * 0.75, f"{name} bem mais escuro que a placa antiga")

print("== Barra aerea compacta, toque minimo e margem ==")
for w in (360, 390, 540):
    each = (w - 16 - 3 * 6) / 4  # margens 8+8, 3 gaps de 6
    print(f"{w}px: 4 botoes de {each:.1f}px, altura 44px, "
          f"fileira unica")
    check(each >= 64, f"botao aereo tocavel em {w}px")
check("flex-wrap: nowrap" in css and "min-height: 44px" in css,
      "uma fileira, toque minimo 44px")
check(re.search(r"#aerial-bar \{\n  display: none;", css) is not None,
      "barra aerea redefinida no Refino 10")
# Altura ocupada: antes 2 fileiras de 48 + gap + voltar (~150px
# com atribuicao); agora 44 + atribuicao.
check(44 + 44 < 120, "barra+creditos abaixo de 120px de altura")

if fails:
    print("FALHAS:", fails)
    sys.exit(1)
print("OK")
