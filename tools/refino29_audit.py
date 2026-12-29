#!/usr/bin/env python3
"""Auditoria do Refino 29: rotas no dado local + interior/fila."""
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]
ENTRY = r"""
import { readFileSync } from "node:fs";
const r = await import(process.argv[2] + "/src/refino29.ts");
// Cruzamento sem nó compartilhado: as polilinhas se cruzam no meio.
const crossingRoads = [
  {id:1,name:"Rua Horizontal",kind:"residential",points:[[-100,0,0],[100,0,0]]},
  {id:2,name:"Rua Vertical",kind:"tertiary",points:[[0,0,-100],[0,0,100]]},
  {id:3,name:"Trilha",kind:"footway",points:[[100,0,0],[180,0,0]]},
  {id:4,name:"Rua Isolada",kind:"residential",points:[[1000,0,1000],[1100,0,1000]]},
];
const graph = r.buildRouteGraph29(crossingRoads);
const walkCross = r.findRoute29(graph,{x:-90,z:2},{x:170,z:-2},"pe");
const carTrail = r.findRoute29(graph,{x:-90,z:2},{x:170,z:-2},"carro");
const disconnected = r.findRoute29(graph,{x:-90,z:2},{x:1050,z:1000},"pe");
const far = r.findRoute29(graph,{x:-90,z:900},{x:90,z:0},"pe");
const eixo = JSON.parse(readFileSync(
  process.argv[2] + "/public/data/recife-eixo-encruzilhada-arruda.json", "utf8"));
const started = Date.now();
const eixoGraph = r.buildRouteGraph29(eixo.roads);
const graphBuildMs = Date.now() - started;
const byName = Object.fromEntries(eixo.landmarks.map((p) => [p.name, p]));
const routePe = r.findRoute29(eixoGraph, byName["Encruzilhada"], byName["Campo Grande"], "pe");
const routeCarro = r.findRoute29(eixoGraph, byName["Arruda"], byName["Aflitos"], "carro");
const kinds = ["comercio","servico","reparticao","saude","escola","cultura"];
let queue = r.initialQueue29(false);
const queueOff = r.queueAction29(queue, "pegar-senha");
queue = r.initialQueue29(true);
const ticket = r.queueAction29(queue, "pegar-senha"); queue = ticket.queue;
const ticketAgain = r.queueAction29(queue, "pegar-senha");
const call = r.queueAction29(queue, "chamar-proxima"); queue = call.queue;
const done = r.queueAction29(queue, "concluir"); queue = done.queue;
console.log(JSON.stringify({
  graph: graph.stats, walkCross, carTrail, disconnected, far,
  eixoGraph: eixoGraph.stats, graphBuildMs,
  routePe: {...routePe, points: routePe.points.length},
  routeCarro: {...routeCarro, points: routeCarro.points.length},
  services: kinds.map((kind) => r.interiorService29(kind)),
  queueOff, ticket, ticketAgain, call, done, queue,
  attendantOff: r.attendantDialogue29("reparticao", false),
  attendantOn: r.attendantDialogue29("reparticao", true, 1),
  kindHealth: r.interiorKindForPlace29("saude", "hospital"),
  kindSchool: r.interiorKindForPlace29("publico", "school"),
  speeds: {
    walk: r.estimatedSpeedKmh29("pe", "residential"),
    steps: r.estimatedSpeedKmh29("pe", "steps"),
    primary: r.estimatedSpeedKmh29("carro", "primary"),
    service: r.estimatedSpeedKmh29("carro", "service"),
  },
}));
"""


def ns(value):
    if isinstance(value, dict):
        return SimpleNamespace(**{k: ns(v) for k, v in value.items()})
    if isinstance(value, list):
        return [ns(v) for v in value]
    return value


with tempfile.TemporaryDirectory() as td:
    entry = Path(td) / "entry.ts"
    bundle = Path(td) / "bundle.mjs"
    entry.write_text(ENTRY)
    subprocess.run(
        [str(ROOT / "node_modules/.bin/esbuild"), str(entry), "--bundle",
         "--platform=node", "--format=esm", f"--outfile={bundle}"],
        check=True, capture_output=True, text=True)
    output = subprocess.run(
        ["node", str(bundle), str(ROOT)],
        check=True, capture_output=True, text=True).stdout

m = ns(json.loads(output))
fails = []
checks = 0


def check(condition, message):
    global checks
    checks += 1
    print(("OK  " if condition else "FAIL"), message)
    if not condition:
        fails.append(message)


check(m.graph.splitPoints >= 2 and m.graph.nodes >= 7,
      "cruzamento geométrico sem nó compartilhado vira nó do grafo")
check(m.walkCross.found and m.walkCross.distanceM > 250 and
      any(s.name == "Trilha" for s in m.walkCross.streets),
      "rota a pé usa cruzamento e via de pedestre do dado")
check(not m.carTrail.found or
      all(s.name != "Trilha" for s in m.carTrail.streets),
      "carro não usa via exclusiva de pedestre")
check(not m.disconnected.found and "nenhuma rota foi inventada" in
      m.disconnected.durationLabel,
      "componente desconectado não ganha rota inventada")
check(not m.far.found and m.far.originSnapM is None,
      "origem longe de via não é ligada por caminho inventado")
check(m.walkCross.durationMin is not None and
      "estimativa declarada" in m.walkCross.durationLabel and
      "ônibus" in m.walkCross.note,
      "tempo é estimativa declarada, sem linha/horário de ônibus")
check(m.speeds.walk == 4.6 and m.speeds.steps < m.speeds.walk and
      m.speeds.primary > m.speeds.service,
      "velocidades estimadas variam por modo/classe declarada")
check(m.eixoGraph.roads == 3045 and m.eixoGraph.edges > 3045 and
      m.eixoGraph.nodes > 1000,
      f"grafo do eixo local: {m.eixoGraph.nodes} nós, "
      f"{m.eixoGraph.edges} arestas, build Node {m.graphBuildMs} ms")
check(m.routePe.found and m.routePe.distanceM > 500 and
      m.routePe.points > 5 and len(m.routePe.streets) >= 1,
      "rota real Encruzilhada→Campo Grande a pé no dado local")
check(m.routeCarro.found and m.routeCarro.distanceM > 1000 and
      m.routeCarro.durationMin is not None,
      "rota real Arruda→Aflitos de carro no dado local")
check(all(not s.presenceEnabled and not s.inventedCatalog and
          len(s.flow) >= 5 for s in m.services),
      "seis interiores com fluxo e presença desativada sem aceite")
check("sem vínculo oficial" in
      next(s for s in m.services if s.kind == "reparticao").attendantRole,
      "repartição não finge vínculo oficial")
check(m.queueOff.queue.myTicket is None and
      "nenhuma senha" in m.queueOff.message,
      "fila desligada não emite senha")
check(m.ticket.queue.myTicket == "A001" and
      "Não é senha real" in m.ticket.message and
      m.ticket.waitEstimateMin is not None,
      "senha genérica só na demo, com espera estimada declarada")
check(m.ticketAgain.queue.myTicket == "A001" and
      m.call.queue.serving == 1 and m.done.queue.myTicket is None,
      "fila demo não duplica senha, chama e conclui sem registrar")
check("ainda não foi ativado" in m.attendantOff.line and
      "sem vínculo oficial" in m.attendantOn.line.lower() and
      not m.attendantOn.presenceEnabled,
      "atendente honesto com demo desligada/ligada")
check(m.kindHealth == "saude" and m.kindSchool == "escola",
      "tipologia do interior vem do grupo/categoria do ponto")

main = (ROOT / "src/main.ts").read_text()
index = (ROOT / "index.html").read_text()
check("buildRouteGraph29(world.roads)" in main and
      "calculateRoute29" in main and "route-line29" in main,
      "runtime liga grafo às vias locais e desenha a rota")
check("route-origin29" in index and "route-destination29" in index and
      "sem linha/horário de ônibus" in index,
      "UI de rota a pé/carro declara estimativa e sem ônibus inventado")
check("interior29" in index and "queue-ticket29" in index and
      "renderInterior29" in main,
      "painel do ponto mostra fluxo, fila demo e atendente")

print(f"\n{checks} checagens, {len(fails)} falhas")
sys.exit(1 if fails else 0)
