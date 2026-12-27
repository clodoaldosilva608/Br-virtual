#!/usr/bin/env python3
"""Auditoria do Refino 40: Centro Histórico na base completa local."""
import json, subprocess, sys, tempfile
from pathlib import Path
from types import SimpleNamespace
ROOT = Path(__file__).resolve().parents[1]
ENTRY = r"""
const fs = await import("node:fs");
const core = await import(process.argv[2] + "/src/historic-core.ts");
const r40 = await import(process.argv[2] + "/src/refino40.ts");
const load = (f) => JSON.parse(fs.readFileSync(process.argv[2] + f, "utf8"));
const sitio = load("/public/data/olinda-sitio-historico.json");
const orla = load("/public/data/olinda-orla-salgadinho.json");
const eixo = load("/public/data/recife-eixo-encruzilhada-arruda.json");
// Reproduz a entrada do runtime: landmarks+POIs nomeados e vias.
const places = [];
for (const d of [sitio, orla, eixo]) {
  for (const l of d.landmarks ?? []) places.push({ ...l, landmark: true });
  for (const p of d.pois ?? []) if (p.name) places.push(p);
}
const roads = [];
for (const d of [sitio, orla, eixo]) for (const r of d.roads ?? []) roads.push(r);
// Coordenadas do dado: x/z locais quando presentes; senão lat/lon
// convertidos grosseiramente só p/ dedupe/proximidade da auditoria.
const norm = (p) => ({
  name: p.name, category: p.category, landmark: !!p.landmark,
  x: p.x ?? ((p.lon + 34.8525) * 110000),
  z: p.z ?? (-(p.lat + 8.014) * 111000),
});
const normRoad = (r) => ({
  name: r.name, kind: r.kind, width: r.width ?? 6,
  points: (r.points ?? r.pts ?? []).map((pt) =>
    Array.isArray(pt) ? [pt[0], pt[1] ?? 0, pt[2] ?? pt[1] ?? 0]
      : [pt.x ?? 0, pt.y ?? 0, pt.z ?? 0]),
});
let nodes = [];
try {
  nodes = core.findHistoricNodes(places.map(norm), roads.map(normRoad));
} catch (e) { nodes = []; }
const coverage = r40.historicCoverage40(nodes.map((n) => ({
  kind: n.kind, name: n.name, source: n.source,
  slopePct: n.slope ? n.slope.maxGradePct : null })));
const empty = r40.historicCoverage40([]);
const visit = r40.historicVisit40("mercado-ribeira");
console.log(JSON.stringify({ nodes: nodes.map((n) => ({
  kind: n.kind, name: n.name, source: n.source })),
  coverage, empty, visit,
  sitioLandmarks: sitio.landmarks.map((l) => l.name) }));
"""
def ns(v):
    if isinstance(v, dict): return SimpleNamespace(**{k: ns(x) for k, x in v.items()})
    if isinstance(v, list): return [ns(x) for x in v]
    return v
with tempfile.TemporaryDirectory() as td:
    entry = Path(td) / "entry.ts"; bundle = Path(td) / "bundle.mjs"
    entry.write_text(ENTRY)
    subprocess.run([str(ROOT / "node_modules/.bin/esbuild"), str(entry),
                    "--bundle", "--platform=node", "--format=esm",
                    f"--outfile={bundle}"],
                   check=True, capture_output=True, text=True)
    output = subprocess.run(["node", str(bundle), str(ROOT)],
                            check=True, capture_output=True, text=True).stdout
m = ns(json.loads(output)); fails = []; checks = 0
def check(c, msg):
    global checks; checks += 1
    print(("OK  " if c else "FAIL"), msg)
    if not c: fails.append(msg)

print("nós:", [(n.kind, n.name, n.source) for n in m.nodes])
check("Alto da Sé" in m.sitioLandmarks and "Quatro Cantos" in m.sitioLandmarks
  and "Mercado da Ribeira" in m.sitioLandmarks,
  "base completa local nomeia Alto da Sé/Quatro Cantos/Mercado")
check(m.coverage.total == len(m.nodes),
  "cobertura conta só nós associados ao dado")
check(set(m.coverage.present) | set(m.coverage.missing)
  == {"alto-da-se","quatro-cantos","amparo","sao-bento",
      "sao-francisco","mercado-ribeira","ladeira"},
  "presente+ausente cobre os 7 tipos sem inventar marco")
check(m.empty.total == 0 and len(m.empty.missing) == 7,
  "sem dado: 0 nó e lacuna total declarada")
check(m.visit.presenceEnabled is False,
  "visita histórica com presença desativada sem aceite")
main = (ROOT / "src/main.ts").read_text()
check("historicCoverage40" in main and "refino40" in main,
  "runtime liga cobertura/visita/stats do Refino 40")
print(f"\n{checks} checagens, {len(fails)} falhas")
sys.exit(1 if fails else 0)
