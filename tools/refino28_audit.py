#!/usr/bin/env python3
"""Auditoria do Refino 28: chuva/vento simulados com orçamento."""
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]
ENTRY = r"""
const r = await import(process.argv[2] + "/src/refino28.ts");
const scenes = ["pe", "carro", "aerea", "interior"];
const devices = ["touch", "desktop"];
const budgets = [];
for (const scene of scenes) for (const device of devices)
  for (let step = 0; step <= 3; step++)
    budgets.push(r.weatherBudget28({
      kind: "chuva-forte", intensity: 1, wetness: 1,
      scene, step, device,
    }));
const surfaces = ["asfalto", "paralelepipedo", "calcada", "terra",
  "grama", "areia", "lama", "pintura", "reboco", "telha", "vidro",
  "interior"];
console.log(JSON.stringify({
  budgets,
  sol: r.weatherBudget28({kind:"sol",intensity:0,wetness:0,scene:"pe",step:1,device:"touch"}),
  vento: r.weatherBudget28({kind:"vento",intensity:0.7,wetness:0.1,scene:"pe",step:1,device:"touch"}),
  reduzido: r.weatherBudget28({kind:"chuva-forte",intensity:1,wetness:1,scene:"pe",step:1,device:"touch",reducedMotion:true}),
  normal: r.weatherBudget28({kind:"chuva-forte",intensity:1,wetness:1,scene:"pe",step:1,device:"touch"}),
  profiles: surfaces.map((surface) => r.wetSurfaceProfile28(surface, 1)),
  seco: r.wetSurfaceProfile28("asfalto", 0),
  drenagemPlana: r.drainage28({wetness:1,slopePct:0,crossfallPct:2,surface:"asfalto"}),
  drenagemIngreme: r.drainage28({wetness:1,slopePct:9,crossfallPct:2,surface:"asfalto"}),
  drenagemSeca: r.drainage28({wetness:0,slopePct:0,crossfallPct:2,surface:"asfalto"}),
  vidroChuva: r.windshield28({rain01:1,wetness:1,speedKmh:0,interiorCamera:true}),
  vidroSemLimpador: r.windshield28({rain01:1,wetness:1,speedKmh:0,wiperOn:false}),
  vidroSeco: r.windshield28({rain01:0,wetness:0,speedKmh:40}),
  rajadas: [0, 1, 2.5, 5, 9].map((t) => r.windGust28(t, 0.8)),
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


check(all(b.simulated and "não é previsão" in b.label for b in m.budgets),
      "todo orçamento rotula clima como simulação, sem previsão real")
check(all(b.maxDrawCalls == 3 for b in m.budgets),
      "chuva/respingos/poças cabem em no máximo 3 draws")
interior = [b for b in m.budgets if b.scene == "interior"]
check(all(b.rainStreaks == 0 and b.splashPoints == 0 and
          b.puddleInstances == 0 for b in interior),
      "interior não recebe partícula nem poça")
check(all(b.audio.muffled and b.audio.roof01 > b.audio.rain01
          for b in interior),
      "interior ouve chuva abafada com camada de telhado")
for scene in ["pe", "carro", "aerea", "interior"]:
    for device in ["touch", "desktop"]:
        rows = [b for b in m.budgets
                if b.scene == scene and b.device == device]
        check(all(rows[i].rainStreaks >= rows[i + 1].rainStreaks and
                  rows[i].splashPoints >= rows[i + 1].splashPoints and
                  rows[i].puddleInstances >= rows[i + 1].puddleInstances
                  for i in range(3)),
              f"degrau maior nunca aumenta campo {scene}/{device}")
touch_pe = next(b for b in m.budgets if b.scene == "pe" and
                b.device == "touch" and b.step == 1)
desktop_pe = next(b for b in m.budgets if b.scene == "pe" and
                  b.device == "desktop" and b.step == 1)
aerea = next(b for b in m.budgets if b.scene == "aerea" and
             b.device == "touch" and b.step == 1)
check(touch_pe.rainStreaks < desktop_pe.rainStreaks,
      "toque/A56 nasce com campo menor que desktop")
check(aerea.rainStreaks < touch_pe.rainStreaks and
      aerea.radiusM > touch_pe.radiusM,
      "vista aérea usa campo esparso e largo")
check(m.sol.rainStreaks == 0 and m.sol.splashPoints == 0 and
      m.sol.audio.rain01 == 0,
      "sol não desenha nem toca chuva")
check(m.vento.rain01 == 0 and m.vento.rainStreaks > 0 and
      m.vento.splashPoints == 0 and m.vento.audio.wind01 > 0.5,
      "vento costeiro tem riscos/sonoridade sem fingir chuva")
check(m.reduzido.rainStreaks < m.normal.rainStreaks and
      m.reduzido.puddleInstances == m.normal.puddleInstances,
      "movimento reduzido corta partículas sem apagar molhado")
profiles = {p.surface: p for p in m.profiles}
check(profiles["interior"].roughnessScale == 1 and
      profiles["interior"].envScale == 1 and
      profiles["interior"].colorScale == 1 and
      profiles["interior"].interiorPreserved,
      "material de interior é identidade exata")
check(profiles["asfalto"].roughnessScale < profiles["calcada"].roughnessScale <
      profiles["grama"].roughnessScale,
      "asfalto molhado brilha mais que calçada e grama")
check(profiles["paralelepipedo"].envScale > profiles["asfalto"].envScale,
      "paralelepípedo molhado ganha reflexo próprio")
check(profiles["telha"].colorScale < 1 and profiles["reboco"].puddleAffinity < 0.1,
      "telha escurece e reboco não vira poça")
check(m.seco.roughnessScale == 1 and m.seco.colorScale == 1 and
      m.seco.puddleAffinity == 0,
      "superfície seca volta ao material original")
check(m.drenagemPlana.pooling01 > m.drenagemIngreme.pooling01,
      "trecho plano acumula mais que ladeira íngreme")
check(m.drenagemPlana.direction == "meio-fio-lado-baixo" and
      m.drenagemPlana.declaredSimulation and
      not m.drenagemPlana.realDrainLocations,
      "escoamento é declarado e não inventa boca de lobo")
check(m.drenagemSeca.pooling01 == 0 and m.drenagemSeca.flow01 == 0,
      "sem molhado não há poça/escoamento")
check(m.vidroChuva.droplet01 > 0.8 and m.vidroChuva.fog01 <= 0.23 and
      m.vidroChuva.visibility01 >= 0.72 and
      m.vidroChuva.interiorPreserved,
      "vidro molhado/embaçado mantém visibilidade e interior")
check(m.vidroChuva.clearSector01 > m.vidroSemLimpador.clearSector01 and
      m.vidroChuva.wiperPeriodS is not None,
      "limpador simulado abre setor central")
check(m.vidroSeco.droplet01 == 0 and not m.vidroSeco.wiperOn,
      "vidro seco não liga limpador")
check(all(0 <= gust <= 0.8 for gust in m.rajadas) and
      len(set(m.rajadas)) > 2,
      "rajada determinística varia sem passar do vento declarado")

main = (ROOT / "src/main.ts").read_text()
ambience = (ROOT / "src/ambience.ts").read_text()
gameplay = (ROOT / "src/gameplay.ts").read_text()
index = (ROOT / "index.html").read_text()
check("weatherBudget28" in main and "updateWeather28" in main and
      "refreshPuddles28" in main and "registerWetMaterials28" in main,
      "runtime liga orçamento, poças e materiais molhados")
check("rainLevel" in ambience and "roofRainLevel" in ambience and
      "carInterior" in ambience,
      "áudio liga chuva, telhado e abafamento do carro")
check("windshield-rain28" in gameplay and "uClear" in gameplay,
      "cockpit tem gotas com setor limpo sem cobrir painel")
check("weather-note28" in index and "Não é previsão" in index,
      "painel declara simulação sem afirmar clima real")

print(f"\n{checks} checagens, {len(fails)} falhas")
sys.exit(1 if fails else 0)
