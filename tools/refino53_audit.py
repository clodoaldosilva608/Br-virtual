#!/usr/bin/env python3
"""Refino 53: HUD translúcida + sidebar recolhível.

Checagens estáticas sobre index.html, src/style.css e src/main.ts:
sidebar fechada por padrão em qualquer tamanho, fecha ao clicar
numa ação/select/minimapa, Esc e clique na cena fecham, vidro
translúcido nos cards/controles e alvo de toque >= 44px.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
css = (ROOT / "src/style.css").read_text()
main = (ROOT / "src/main.ts").read_text()
html = (ROOT / "index.html").read_text()
r53 = css[css.index("Refino 53"):]

fails = []
checks = 0


def check(cond, msg):
    global checks
    checks += 1
    print(("OK  " if cond else "FAIL"), msg)
    if not cond:
        fails.append(msg)


def alpha_of(pattern, text=r53):
    m = re.search(pattern + r"[^}]*?rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([\d.]+)\)",
                  text, re.S)
    return float(m.group(1)) if m else None


# Sidebar: gaveta fechada por padrão, abre com body.panel-open.
check("transform:translateX(calc(100% + 24px))" in r53
      and "visibility:hidden" in r53,
      "sidebar nasce fechada fora da tela (qualquer tamanho)")
check("body.panel-open #panel" in r53 and "transform:none" in r53,
      "sidebar abre com body.panel-open")
check(re.search(r"#panel-toggle\{[^}]*display:flex", r53) is not None,
      "botão da sidebar visível também no desktop")
check('aria-expanded="false"' in html and 'aria-controls="panel"' in html,
      "botão da sidebar com aria-expanded/controls no HTML")
check("setPanelOpen(false);" in main
      and 'panelToggle.setAttribute("aria-expanded"' in main
      and 'sidebarEl.setAttribute("aria-hidden"' in main,
      "estado inicial fechado + aria sincronizado no main.ts")

# Fecha ao clicar: ação, select, minimapa, Esc, cena.
check('sidebarEl.addEventListener("click"' in main
      and 'target.closest("#minimap")' in main,
      "clique em ação/minimapa fecha a sidebar")
check('button.id === "proof-checklist30"' in main,
      "checklist de prova (resultado interno) não fecha")
check('sidebarEl.addEventListener("change"' in main
      and '"SELECT"' in main,
      "trocar horário/clima/qualidade fecha a sidebar")
check('event.key === "Escape"' in main and "setPanelOpen(false, true)" in main,
      "Esc fecha e devolve o foco ao botão")
check('querySelector<HTMLCanvasElement>("#scene")' in main
      and '"pointerdown"' in main,
      "clique na cena fecha a sidebar")
check("setHudCollapsed(true);" in main,
      "card do HUD nasce recolhido também no desktop")

# Translucidez: vidro nos cards, chips e controles.
glass = alpha_of(r"--glass:")
check(glass is not None and glass <= 0.65,
      f"vidro dos cards translúcido (alpha={glass})")
check("backdrop-filter:var(--glass-blur)" in r53,
      "blur leve só nos painéis (sem tela cheia)")
for sel, nome in [(r"#touch-actions button\{", "botões de toque"),
                  (r"#joystick\{", "joystick")]:
    a = alpha_of(sel)
    check(a is not None and a <= 0.65,
          f"{nome} translúcidos (alpha={a})")
check(re.search(r"#landmarks button\{[^}]*background:var\(--glass\)",
                r53, re.S) is not None,
      "chips de referência translúcidos (var(--glass))")
check("rgba(255,255,255,.5)!important" in r53,
      "pedais/direção do carro translúcidos")
check("body.a11y-contrast" in css,
      "contraste alto continua disponível sobre o vidro")

# Alvos de toque e largura da gaveta.
check("width:min(340px,92vw)" in r53,
      "sidebar contida na viewport (92vw no celular)")
check(re.search(r"#panel-close\{[^}]*width:44px;height:44px", r53) is not None,
      "fechar da sidebar com alvo de 44px")
check(re.search(r"#panel-toggle\{[^}]*width:48px;height:48px", r53) is not None,
      "abrir a sidebar com alvo de 48px")

print(f"\n{checks - len(fails)}/{checks} checks")
sys.exit(1 if fails else 0)
