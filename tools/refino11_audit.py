#!/usr/bin/env python3
"""Auditoria Refino 11: boot jogavel cedo, feedback, sombra,
rotulos/painel, bordas da vista aerea e spawn seguro.

Base: prova desktop 26/12/2026 — 1a visita ~10 min ate as
construcoes do entorno, banner 100% persistindo, contagens
subindo, E longe sem feedback, sombra inconsistente a tarde,
rotulo atras do painel, atalhos sem indicacao de rolagem, painel
cortando Como jogar, penhascos norte/oeste, massa verde no mar
leste/sudeste com faixas, Campo Grande no meio da rua, Aflitos
espremido, Encruzilhada com laje sobre a calcada.
"""
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
main = (ROOT / "src/main.ts").read_text(encoding="utf-8")
gameplay = (ROOT / "src/gameplay.ts").read_text(encoding="utf-8")
streets = (ROOT / "src/streets.ts").read_text(encoding="utf-8")
css = (ROOT / "src/style.css").read_text(encoding="utf-8")
index = (ROOT / "index.html").read_text(encoding="utf-8")
fails = []


def check(cond, msg):
    print(("OK  " if cond else "FAIL"), msg)
    if not cond:
        fails.append(msg)


print("== Carregamento: paralelo, parse, nucleo primeiro ==")
check("expansionDownloads" in main and "dataPromise" in main,
      "base+expansoes+relevos baixam em paralelo")
check("text += decoder.decode" not in main and "chunks.push(value)" in main,
      "JSON sem concatenacao quadratica de string")
check(index.count('rel="preload" as="fetch"') >= 4,
      "preload dos dados do mundo no index")
check("backgroundBuildQueue" in main and "processBackgroundBuild" in main,
      "entorno em fila de segundo plano priorizada")
check("coarsePointer ? 750 : 700" in main and "1900" not in main.split("buildNear")[1][:200],
      "impostor de boot so no entorno (700/750 m, nao 1.900)")
check("buildingGridFor" in streets and "roadGridFor" in streets
      and "WeakMap" in streets,
      "grades espaciais cacheadas (sem reindexar por lote)")
check("minimapStaticCache" in main and "drawMinimapStatic" in main,
      "minimapa com camada estatica em cache")
check("namedGrid" in main, "rua mais proxima por grade espacial")
# Orcamento da fila: fatias curtas, menor na vista aerea afastada.
# Refino 20: a fatia fixa (aerea 3 / resto 5 ms) virou orcamento
# por cena (scene-budget.ts: aerea < pe no mesmo degrau, provado
# em refino20_audit); a checagem le a fonte nova.
check("currentBudget.backgroundMs" in main and
      "currentBudget.streamMs" in main,
      "orcamento de construcao por cena (aerea menor que pe)")

print("== Banner finito, sem contagem subindo ==")
check("Entorno carregando em segundo plano" in main,
      "banner discreto sem numeros")
check("Carregando construções…" not in main
      and "streamingDone" in main and "18000" in main,
      "banner some ao concluir ou em 18 s (nao persiste em 100%)")
check(main.count("updateStatsText();") <= 3,
      "contagem do HUD nao atualiza a cada chunk")

print("== Entrar: E/botao nunca e clique morto ==")
check("showInteractGuide" in gameplay and "showInteractGuide(" in main,
      "guia chamavel direto pelo main")
check("Ainda não dá para entrar" in main and "direction" in main,
      "feedback com distancia/direcao do alvo mais perto")
check('key === "e" && !event.repeat' in main,
      "E funciona tambem na vista aerea (com guia)")
check('targetTag === "SELECT"' in main and ".blur()" in main,
      "select nao segura o teclado")

print("== Sombra consistente a tarde ==")
check("shadow: false" not in main,
      "qualidade minima nao apaga a sombra")
check("Math.round(v / 4) * 4" in main, "snap da caixa de sombra fino (4 m)")
check("lowSun" in main and "normalBias" in main,
      "vies de sombra acompanha sol baixo")
check("blob.position.y = worldY - root.position.y" in main,
      "blob de contato assentado na superficie todo frame")

print("== Rotulos, atalhos e painel ==")
check("measured.width" in main and "+ 14" in main,
      "rotulo medido de verdade + folga (nao vaza atras do painel)")
check("can-scroll-right" in main and "can-scroll-right" in css,
      "atalhos indicam rolagem na borda com conteudo")
check("panel-scroll-hint" in main and "panel-scroll-hint" in css
      and "Role para ver mais" in main,
      "painel indica conteudo abaixo (Como jogar)")

print("== Bordas norte/oeste e mar leste/sudeste ==")


def descent(dist):
    return 1 - math.exp(-dist / 220)


for dist, lo in [(70, 0.2), (190, 0.5), (420, 0.8)]:
    frac = descent(dist)
    print(f"saia a {dist} m: desceu {frac:.0%} da altura da borda")
    check(frac >= lo, f"encosta desce de verdade a {dist} m (sem plato)")
# Refino 17: fórmula mora em src/refino17.ts (apronDescent),
# fonte única usada pelo main e medida no refino17_audit.
refino17 = (ROOT / "src/refino17.ts").read_text(encoding="utf-8") \
    if (ROOT / "src/refino17.ts").exists() else ""
check("1 - Math.exp(-dist / 220)" in main + refino17,
      "perfil exponencial da saia")
check("seabedCol" in main and "seaMask" in main,
      "disco leste/sudeste e leito do mar, nao terra verde")
check("vWorld.x * 0.00045" not in main,
      "sem fbm anisotropico (faixas horizontais no mar)")
check("smoothstep(-60.0, 60.0" in main,
      "mar dentro do bbox usa profundidade real ate a borda")
check("apronSea" in main and "edgeEstuary" in main,
      "slab branco ao sul segue corrigido (Refino 10 preservado)")

print("== Spawn seguro e camera legivel ==")
check("safeSpawnPoint" in main and "clearance" in main,
      "pouso pontuado por folga/calcada/distancia")
check("snapped.dist > 6" not in main,
      "centroide na pista nao pousa mais no ponto (Campo Grande)")
check("onRoad" in main or "landingVerdict38" in main,
      "ponto original recusado se estiver na pista")
check("bestYaw" in main and "camPitch = Math.min(camPitch, 0.34)" in main,
      "camera gira ate achar distancia livre sem subir o pitch")

print("== Preservado: rotulos por zoom, barra, noite, telhados ==")
for token in ["LABEL_TIER0", "labelCap", "labelMaxTier"]:
    check(token in main, f"rotulos por zoom preservados ({token})")
check("flex-wrap: nowrap" in css, "barra aerea compacta preservada")
check(re.search(r"body\.aerial-mode \.label::after \{ display: none; \}",
                css) is not None, "ponto laranja fora da vista aerea")

if fails:
    print("FALHAS:", fails)
    sys.exit(1)
print("OK")
