#!/usr/bin/env python3
"""Refino 2 — auditoria numerica bairro por bairro (antes/depois).

Mede, com os dados que o jogo carrega (OSM + derivados nDSM + terreno):
1. Desniveis: base do predio x terreno no centroide e nos vertices da
   planta (flutuando/afundando), declive atraves da planta, greide da
   via entre vertices e declive transversal da pista.
2. Passagem bloqueada: amostras do eixo das vias (a cada ~5 m) dentro
   de footprint com colisao (OSM x derivado separados) e rotas
   spawn->marco no grafo de vias com aresta bloqueada quando a amostra
   cai dentro de predio (raio pe 0,35 m / carro 0,85 m aproximado por
   expansao do teste ponto-no-poligono via distancia a borda).

Uso: python3 tools/refino2_audit.py [--json saida.json]
Sem rede, sem dependencia externa. Coordenadas em metros (origem
-8.014,-34.8525; z positivo para o sul).
"""
import json, math, sys, heapq
from collections import defaultdict

ROOT = __file__.rsplit("/tools/", 1)[0]

def load(p):
    with open(f"{ROOT}/{p}", encoding="utf-8") as f:
        return json.load(f)

sitio = load("public/data/olinda-sitio-historico.json")
orla = load("public/data/olinda-orla-salgadinho.json")
terrain = load("public/data/terrain-4-1.json")
derived = []
for i in range(1, 5):
    derived += load(f"public/data/derivados-refino1-{i}.json")["buildings"]

bids = {b["id"] for b in sitio["buildings"]}
osm_buildings = sitio["buildings"] + [b for b in orla["buildings"] if b["id"] not in bids]
rids = {r["id"] for r in sitio["roads"]}
roads = sitio["roads"] + [r for r in orla["roads"] if r["id"] not in rids]
areas = sitio["areas"] + orla["areas"]

t = terrain
def height_at(x, z):
    fx = min(1, max(0, (x - t["minX"]) / (t["maxX"] - t["minX"]))) * (t["grid"] - 1)
    fy = min(1, max(0, (z - t["minZ"]) / (t["maxZ"] - t["minZ"]))) * (t["grid"] - 1)
    x0 = min(t["grid"] - 2, int(fx)); y0 = min(t["grid"] - 2, int(fy))
    dx, dy = fx - x0, fy - y0
    i = y0 * t["grid"] + x0; h = t["heights"]; g = t["grid"]
    return (h[i]*(1-dx)*(1-dy) + h[i+1]*dx*(1-dy) +
            h[i+g]*(1-dx)*dy + h[i+g+1]*dx*dy)

def pip(x, z, poly):
    inside = False
    j = len(poly) - 1
    for i in range(len(poly)):
        xi, zi = poly[i]; xj, zj = poly[j]
        if (zi > z) != (zj > z) and x < (xj-xi)*(z-zi)/(zj-zi)+xi:
            inside = not inside
        j = i
    return inside

def dist_poly(x, z, poly):
    best = 1e18
    for i in range(len(poly)):
        ax, az = poly[i]; bx, bz = poly[(i+1) % len(poly)]
        dx, dz = bx-ax, bz-az
        L2 = dx*dx+dz*dz or 1
        tt = min(1, max(0, ((x-ax)*dx+(z-az)*dz)/L2))
        d2 = (x-ax-dx*tt)**2 + (z-az-dz*tt)**2
        best = min(best, d2)
    return math.sqrt(best)

# grade espacial de predios (OSM e derivados separados)
CELL = 32
def build_grid(buildings):
    grid = defaultdict(list)
    for idx, b in enumerate(buildings):
        xs = [p[0] for p in b["polygon"]]; zs = [p[1] for p in b["polygon"]]
        for cx in range(int((min(xs)-3)//CELL), int((max(xs)+3)//CELL)+1):
            for cz in range(int((min(zs)-3)//CELL), int((max(zs)+3)//CELL)+1):
                grid[(cx, cz)].append(idx)
    return grid

osm_grid = build_grid(osm_buildings)
der_grid = build_grid(derived)

def inside_any(x, z, buildings, grid, radius=0.0):
    for idx in grid.get((int(x//CELL), int(z//CELL)), []):
        poly = buildings[idx]["polygon"]
        if pip(x, z, poly):
            return buildings[idx]
        if radius and dist_poly(x, z, poly) < radius:
            return buildings[idx]
    return None

BAIRROS = [
    ("a-sitio-historico", "Sitio Historico/Quatro Cantos", -33, 78, 650,
     (-33, 78), (57, -112)),
    ("b-bairro-novo-casa-caiada", "Bairro Novo/Casa Caiada", 780, -980, 650,
     (780, -980), (361, 375)),
    ("c-rio-doce-jardim-atlantico", "Rio Doce/Jardim Atlantico (franja sul no mapa)",
     700, -1080, 650, (700, -1080), (780, -980)),
    ("d-peixinhos-jardim-brasil", "Peixinhos/Jardim Brasil", -1950, -500, 800,
     (-2158, -25), (-1724, -993)),
    ("e-salgadinho-varadouro", "Salgadinho/Varadouro", -800, 950, 850,
     (-184, 568), (-1471, 1341)),
]

def pct(vals, q):
    if not vals: return None
    s = sorted(vals); return round(s[min(len(s)-1, int(q*len(s)))], 2)

def stats(vals):
    if not vals: return {"n": 0}
    return {"n": len(vals), "media": round(sum(vals)/len(vals), 2),
            "p50": pct(vals, .5), "p90": pct(vals, .9),
            "p99": pct(vals, .99), "max": round(max(vals), 2)}

# grafo de vias p/ rotas (nos = vertices arredondados a 1 m)
def route(start, goal, radius, use_derived=True):
    nodes = {}
    adj = defaultdict(list)
    def nid(x, z):
        k = (round(x), round(z))
        if k not in nodes: nodes[k] = len(nodes)
        return nodes[k], k
    blocked_edges = total_edges = 0
    for r in roads:
        pts = r["points"]
        for i in range(len(pts)-1):
            ax, az = pts[i][0], pts[i][2]; bx, bz = pts[i+1][0], pts[i+1][2]
            total_edges += 1
            # amostras ao longo da aresta
            L = math.hypot(bx-ax, bz-az)
            steps = max(1, int(L//5))
            blocked = False
            for s in range(steps+1):
                x = ax+(bx-ax)*s/steps; z = az+(bz-az)*s/steps
                if inside_any(x, z, osm_buildings, osm_grid, radius) or \
                   (use_derived and inside_any(x, z, derived, der_grid, radius)):
                    blocked = True; break
            if blocked:
                blocked_edges += 1; continue
            ia, _ = nid(ax, az); ib, _ = nid(bx, bz)
            adj[ia].append((ib, L)); adj[ib].append((ia, L))
    # no mais proximo de start/goal
    def nearest(p):
        best, bd = None, 1e18
        for k, v in nodes.items():
            d = (k[0]-p[0])**2 + (k[1]-p[1])**2
            if d < bd: bd, best = d, v
        return best, math.sqrt(bd)
    s, ds = nearest(start); g, dg = nearest(goal)
    dist = {s: 0.0}; pq = [(0.0, s)]
    while pq:
        d, u = heapq.heappop(pq)
        if d > dist.get(u, 1e18): continue
        if u == g: break
        for v, w in adj[u]:
            nd = d + w
            if nd < dist.get(v, 1e18):
                dist[v] = nd; heapq.heappush(pq, (nd, v))
    return {"ok": g in dist, "distancia_m": round(dist[g]) if g in dist else None,
            "snap_start_m": round(ds), "snap_goal_m": round(dg),
            "arestas_bloqueadas": blocked_edges, "arestas_total": total_edges}

result = {"terreno": {"grid": t["grid"],
                      "celula_m": [round((t["maxX"]-t["minX"])/(t["grid"]-1), 1),
                                   round((t["maxZ"]-t["minZ"])/(t["grid"]-1), 1)]},
          "totais": {"osm": len(osm_buildings), "derivados": len(derived),
                     "vias": len(roads)}, "bairros": {}}

for slug, nome, cx, cz, raio, spawn, marco in BAIRROS:
    def near(x, z): return math.hypot(x-cx, z-cz) <= raio
    out = {"nome": nome, "centro": [cx, cz], "raio_m": raio}
    for label, blist in (("osm", osm_buildings), ("derivados", derived)):
        base_diff, float_gap, sink, slope = [], [], [], []
        n = 0
        for b in blist:
            px = sum(p[0] for p in b["polygon"])/len(b["polygon"])
            pz = sum(p[1] for p in b["polygon"])/len(b["polygon"])
            if not near(px, pz): continue
            n += 1
            hs = [height_at(p[0], p[1]) for p in b["polygon"]]
            base_diff.append(abs(b["base"] - height_at(px, pz)))
            float_gap.append(max(0.0, min(hs) - b["base"]))   # terreno acima da base = afundado
            sink.append(max(0.0, b["base"] - max(hs)))        # base acima do terreno = flutuando
            slope.append(max(hs) - min(hs))
        out[label] = {"n": n, "base_x_terreno_centroide_m": stats(base_diff),
                      "afundado_m": stats(float_gap), "flutuando_m": stats(sink),
                      "desnivel_planta_m": stats(slope)}
    # vias
    grades, cross, blocked_osm, blocked_der, samples = [], [], 0, 0, 0
    road_len = 0.0
    for r in roads:
        pts = r["points"]
        for i in range(len(pts)-1):
            ax, az = pts[i][0], pts[i][2]; bx, bz = pts[i+1][0], pts[i+1][2]
            if not near((ax+bx)/2, (az+bz)/2): continue
            L = math.hypot(bx-ax, bz-az)
            if L < 0.5: continue
            road_len += L
            grades.append(abs(height_at(bx, bz)-height_at(ax, az))/L*100)
            mx, mz = (ax+bx)/2, (az+bz)/2
            nx, nz = -(bz-az)/L, (bx-ax)/L
            half = r["width"]/2
            cross.append(abs(height_at(mx+nx*half, mz+nz*half) -
                             height_at(mx-nx*half, mz-nz*half)))
            steps = max(1, int(L//5))
            for s in range(steps+1):
                x = ax+(bx-ax)*s/steps; z = az+(bz-az)*s/steps
                samples += 1
                if inside_any(x, z, osm_buildings, osm_grid): blocked_osm += 1
                elif inside_any(x, z, derived, der_grid): blocked_der += 1
    out["vias"] = {"km": round(road_len/1000, 1),
                   "greide_pct": stats(grades),
                   "desnivel_transversal_m": stats(cross),
                   "amostras_eixo": samples,
                   "eixo_dentro_osm": blocked_osm,
                   "eixo_dentro_derivado": blocked_der,
                   "eixo_bloqueado_pct": round(100*(blocked_osm+blocked_der)/samples, 2) if samples else None}
    result["bairros"][slug] = out
    print(f"== {nome} (r={raio} m) ==")
    for label in ("osm", "derivados"):
        d = out[label]
        print(f"  {label}: n={d['n']} base×terreno p90={d['base_x_terreno_centroide_m'].get('p90')} "
              f"max={d['base_x_terreno_centroide_m'].get('max')} | flutuando p90={d['flutuando_m'].get('p90')} "
              f"max={d['flutuando_m'].get('max')} | afundado p90={d['afundado_m'].get('p90')} "
              f"max={d['afundado_m'].get('max')} | desnivel planta p90={d['desnivel_planta_m'].get('p90')}")
    v = out["vias"]
    print(f"  vias {v['km']} km greide% p90={v['greide_pct'].get('p90')} max={v['greide_pct'].get('max')} "
          f"| transversal p90={v['desnivel_transversal_m'].get('p90')} max={v['desnivel_transversal_m'].get('max')} "
          f"| eixo bloqueado {v['eixo_bloqueado_pct']}% (osm {v['eixo_dentro_osm']}, derivado {v['eixo_dentro_derivado']} de {v['amostras_eixo']})")

print("== rotas spawn->marco (grafo OSM, aresta bloqueada por colisao) ==")
for slug, nome, cx, cz, raio, spawn, marco in BAIRROS:
    for label, radius in (("pe", 0.45), ("carro", 0.85)):
        r = route(spawn, marco, radius)
        result["bairros"][slug][f"rota_{label}"] = r
        print(f"  {nome} [{label}] ok={r['ok']} dist={r['distancia_m']} m "
              f"arestas bloqueadas {r['arestas_bloqueadas']}/{r['arestas_total']}")



# ---------------------------------------------------------------------------
# Simulacao do DEPOIS (mesmas regras do runtime Refino 2):
# - base reassentada se desvia >0,55 m do percentil 40 do terreno na planta
# - secao transversal plana com abaulamento 2% (desnivel = 0,02*largura)
# - greide do perfil suavizado (janela [1,2,3,2,1] x3, teto 35%, desvio
#   <=1,2 m do terreno do eixo), amostrado a <=6 m
# - corredor publico: derivado ignorado dentro de pista+calcada de
#   qualquer via; OSM ignorado so dentro de via de pedestre
# ---------------------------------------------------------------------------
PEDESTRIAN = {"footway", "path", "steps", "pedestrian", "cycleway"}

def reseat(b):
    hs = sorted(height_at(p[0], p[1]) for p in b["polygon"])
    if b["base"] > hs[-1] + 0.55 or b["base"] < hs[0] - 0.55:
        return hs[int(len(hs) * 0.4)]
    return b["base"]

def grade_points(road):
    raw = []
    for i in range(len(road["points"]) - 1):
        a, b = road["points"][i], road["points"][i + 1]
        L = math.hypot(b[0] - a[0], b[2] - a[2])
        if L < 0.05: continue
        steps = max(1, math.ceil(L / 6))
        for st in range(0 if i == 0 else 1, steps + 1):
            d = st / steps * L
            x, z = a[0] + (b[0] - a[0]) / L * d, a[2] + (b[2] - a[2]) / L * d
            raw.append([x, z, height_at(x, z), d])
    if len(raw) < 2: return raw
    terr = [p[2] for p in raw]
    for _ in range(3):
        prev = [p[2] for p in raw]
        for i in range(len(raw)):
            tot = wsum = 0
            for k, w in zip(range(-2, 3), [1, 2, 3, 2, 1]):
                j = min(len(raw) - 1, max(0, i + k))
                tot += prev[j] * w; wsum += w
            raw[i][2] = tot / wsum
    for i in range(1, len(raw)):
        step = max(0.3, math.hypot(raw[i][0]-raw[i-1][0], raw[i][1]-raw[i-1][1]))
        raw[i][2] = min(raw[i-1][2] + .35*step, max(raw[i-1][2] - .35*step, raw[i][2]))
    for i in range(len(raw) - 2, -1, -1):
        step = max(0.3, math.hypot(raw[i+1][0]-raw[i][0], raw[i+1][1]-raw[i][1]))
        raw[i][2] = min(raw[i+1][2] + .35*step, max(raw[i+1][2] - .35*step, raw[i][2]))
    for i, p in enumerate(raw):
        p[2] = min(terr[i] + 1.2, max(terr[i] - 1.2, p[2]))
    for i in range(1, len(raw)):
        step = max(0.3, math.hypot(raw[i][0]-raw[i-1][0], raw[i][1]-raw[i-1][1]))
        raw[i][2] = min(raw[i-1][2] + .35*step, max(raw[i-1][2] - .35*step, raw[i][2]))
    for i in range(len(raw) - 2, -1, -1):
        step = max(0.3, math.hypot(raw[i+1][0]-raw[i][0], raw[i+1][1]-raw[i][1]))
        raw[i][2] = min(raw[i+1][2] + .35*step, max(raw[i+1][2] - .35*step, raw[i][2]))
    return raw

def route_depois(start, goal, radius):
    nodes = {}; adj = defaultdict(list)
    def nid(x, z):
        k = (round(x), round(z))
        if k not in nodes: nodes[k] = len(nodes)
        return nodes[k]
    blocked = total = 0
    for r in roads:
        pts = r["points"]; ped = r["kind"] in PEDESTRIAN
        reach = r["width"] / 2 + (0.3 if ped else 1.5)
        for i in range(len(pts) - 1):
            ax, az = pts[i][0], pts[i][2]; bx, bz = pts[i+1][0], pts[i+1][2]
            total += 1
            L = math.hypot(bx - ax, bz - az)
            steps = max(1, int(L // 5)); bad = False
            for st in range(steps + 1):
                x = ax + (bx - ax) * st / steps; z = az + (bz - az) * st / steps
                # amostra no eixo: sempre dentro do corredor da propria via;
                # derivado libera, OSM so libera em via de pedestre
                if inside_any(x, z, derived, der_grid, radius):
                    pass  # liberado pelo corredor
                elif inside_any(x, z, osm_buildings, osm_grid, radius) and not ped:
                    bad = True; break
            if bad:
                blocked += 1; continue
            ia, ib = nid(ax, az), nid(bx, bz)
            adj[ia].append((ib, L)); adj[ib].append((ia, L))
    def nearest(p):
        best, bd = None, 1e18
        for k, v in nodes.items():
            d = (k[0]-p[0])**2 + (k[1]-p[1])**2
            if d < bd: bd, best = d, v
        return best
    s0, g0 = nearest(start), nearest(goal)
    dist = {s0: 0.0}; pq = [(0.0, s0)]
    while pq:
        d, u = heapq.heappop(pq)
        if d > dist.get(u, 1e18): continue
        if u == g0: break
        for v, w in adj[u]:
            nd = d + w
            if nd < dist.get(v, 1e18):
                dist[v] = nd; heapq.heappush(pq, (nd, v))
    return {"ok": g0 in dist,
            "distancia_m": round(dist[g0]) if g0 in dist else None,
            "arestas_bloqueadas": blocked, "arestas_total": total}

print("== DEPOIS (simulacao das regras do runtime) ==")
result["depois"] = {}
for slug, nome, cx, cz, raio, spawn, marco in BAIRROS:
    def near(x, z, cx=cx, cz=cz, raio=raio):
        return math.hypot(x - cx, z - cz) <= raio
    out = {}
    for label, blist in (("osm", osm_buildings), ("derivados", derived)):
        diff, flut, moved, n = [], [], 0, 0
        for b in blist:
            px = sum(p[0] for p in b["polygon"]) / len(b["polygon"])
            pz = sum(p[1] for p in b["polygon"]) / len(b["polygon"])
            if not near(px, pz): continue
            n += 1
            nb = reseat(b)
            if nb != b["base"]: moved += 1
            hs = [height_at(p[0], p[1]) for p in b["polygon"]]
            diff.append(abs(nb - height_at(px, pz)))
            flut.append(max(0.0, nb - max(hs)))
        out[label] = {"n": n, "reassentados": moved,
                      "base_x_terreno_centroide_m": stats(diff),
                      "flutuando_m": stats(flut)}
    grades, cross = [], []
    for r in roads:
        pts = grade_points(r)
        for i in range(len(pts) - 1):
            mx, mz = (pts[i][0]+pts[i+1][0])/2, (pts[i][1]+pts[i+1][1])/2
            if not near(mx, mz): continue
            L = math.hypot(pts[i+1][0]-pts[i][0], pts[i+1][1]-pts[i][1])
            if L < 0.5: continue
            grades.append(abs(pts[i+1][2]-pts[i][2]) / L * 100)
            cross.append(0.0)  # secao plana simetrica; abaulamento eixo->borda = 0,02*meia-pista
    out["vias"] = {"greide_pct": stats(grades),
                   "desnivel_transversal_m": stats(cross)}
    for label, radius in (("pe", 0.45), ("carro", 0.85)):
        out[f"rota_{label}"] = route_depois(spawn, marco, radius)
    result["depois"][slug] = out
    print(f"== {nome} ==")
    for label in ("osm", "derivados"):
        d = out[label]
        print(f"  {label}: n={d['n']} reassentados={d['reassentados']} "
              f"base×terreno p90={d['base_x_terreno_centroide_m'].get('p90')} "
              f"max={d['base_x_terreno_centroide_m'].get('max')} "
              f"flutuando p90={d['flutuando_m'].get('p90')} max={d['flutuando_m'].get('max')}")
    v = out["vias"]
    print(f"  vias greide% p90={v['greide_pct'].get('p90')} max={v['greide_pct'].get('max')} "
          f"| transversal p90={v['desnivel_transversal_m'].get('p90')} max={v['desnivel_transversal_m'].get('max')}")
    for label in ("pe", "carro"):
        r = out[f"rota_{label}"]
        print(f"  rota {label}: ok={r['ok']} dist={r['distancia_m']} m "
              f"arestas bloqueadas {r['arestas_bloqueadas']}/{r['arestas_total']}")

if "--json" in sys.argv:
    path = sys.argv[sys.argv.index("--json") + 1]
    with open(path, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=1)
    print("json:", path)
