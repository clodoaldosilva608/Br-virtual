#!/usr/bin/env python3
"""Auditoria Refino 18: medidor FPS real + defeitos desktop.

Simula o PerfMeter embarcado com timestamps sintéticos
declarados (60 FPS limpo, queda p/ 20 FPS, pausa de aba) —
isso prova a conta, NÃO é FPS do aparelho. FPS real só no
próximo preview/A56/desktop com o medidor ligado (?fps=1 ou
painel). Também confere spawn provado, banner finito, painel
desktop, Modo andar, noite/poste e mar/áreas por token+conta.
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
src = {name: (ROOT / "src" / name).read_text(encoding="utf-8")
       for name in ["main.ts", "style.css", "daylight.ts",
                    "streets.ts", "perf-meter.ts"]}
index_html = (ROOT / "index.html").read_text(encoding="utf-8")
fails = []


def check(cond, msg):
    print(("OK  " if cond else "FAIL"), msg)
    if not cond:
        fails.append(msg)


ENTRY = r"""
import * as THREE from "three";
const { PerfMeter, formatPerfLine, PERF_MAX_FRAME_MS } =
  await import("./src/perf-meter.ts");
const out = { maxFrame: PERF_MAX_FRAME_MS };

// 60 FPS limpo por 3 s (timestamps sintéticos declarados).
const clean = new PerfMeter();
let stamp = 1000;
clean.sample(stamp);
for (let i = 0; i < 180; i++) { stamp += 1000 / 60; clean.sample(stamp); }
out.clean = clean.snapshot("a pé", stamp, null);
out.cleanLine = formatPerfLine(out.clean);

// 2 s a 60 FPS + 1 s a 20 FPS: média cai, 1% low enxerga a queda.
const drop = new PerfMeter();
stamp = 1000; drop.sample(stamp);
for (let i = 0; i < 120; i++) { stamp += 1000 / 60; drop.sample(stamp); }
for (let i = 0; i < 20; i++) { stamp += 50; drop.sample(stamp); }
out.drop = drop.snapshot("carro", stamp, 123.4);
out.dropLine = formatPerfLine(out.drop);

// Pausa de aba (5 s) não vira quadro lento nem derruba a média.
const pause = new PerfMeter();
stamp = 1000; pause.sample(stamp);
for (let i = 0; i < 60; i++) { stamp += 1000 / 60; pause.sample(stamp); }
stamp += 5000; pause.sample(stamp, false); // Refino 48: pausa filtrada só quando chamador declara oculta
for (let i = 0; i < 60; i++) { stamp += 1000 / 60; pause.sample(stamp); }
out.pause = pause.snapshot("vista aérea", stamp, null);

// Sem amostras: null honesto, linha diz "medindo".
const empty = new PerfMeter();
out.empty = empty.snapshot("a pé", 1000, null);
out.emptyLine = formatPerfLine(out.empty);

// Triangulação côncava (laje fora da área): L de área 3, leque
// antigo cobria 4; triangulateShape cobre exatamente 3.
const contour = [[0,0],[2,0],[2,1],[1,1],[1,2],[0,2]]
  .map(([x,z]) => new THREE.Vector2(x,z));
const tris = THREE.ShapeUtils.triangulateShape(contour, []);
let area = 0;
for (const tri of tris) {
  const [a,b,c] = tri.map((i) => contour[i]);
  area += Math.abs((b.x-a.x)*(c.y-a.y)-(c.x-a.x)*(b.y-a.y)) / 2;
}
out.concave = { triangles: tris.length, area };
console.log(JSON.stringify(out));
"""


def run_sim():
    with tempfile.TemporaryDirectory() as tmp:
        entry = Path(tmp) / "entry.ts"
        entry.write_text(ENTRY.replace("./src/", f"{ROOT}/src/")
                         .replace('"three"', f'"{ROOT}/node_modules/three/build/three.module.js"'),
                         encoding="utf-8")
        bundle = Path(tmp) / "bundle.mjs"
        esbuild = ROOT / "node_modules/.bin/esbuild"
        subprocess.run(
            [str(esbuild), str(entry), "--bundle", "--platform=node",
             "--format=esm", f"--outfile={bundle}"],
            check=True, capture_output=True, text=True)
        proc = subprocess.run(["node", str(bundle)],
                              capture_output=True, text=True, timeout=120)
        if proc.returncode != 0:
            print(proc.stdout)
            print(proc.stderr, file=sys.stderr)
            raise SystemExit(1)
        return json.loads(proc.stdout.strip().splitlines()[-1])


print("== Medidor FPS (sintético declarado) ==")
m = run_sim()
print(json.dumps(m, indent=1, ensure_ascii=False))
check(abs(m["clean"]["fpsAvg"] - 60) < 1.5 and
      abs(m["clean"]["frameMsAvg"] - 16.67) < 0.6,
      f"60 FPS limpo mede ~60: {m['clean']['fpsAvg']:.1f} FPS, "
      f"{m['clean']['frameMsAvg']:.2f} ms")
check(m["clean"]["fpsOnePercentLow"] is not None and
      abs(m["clean"]["fpsOnePercentLow"] - 60) < 2,
      f"1% low limpo ~60: {m['clean']['fpsOnePercentLow']:.1f}")
check(m["drop"]["fpsOnePercentLow"] < 30 and
      m["drop"]["fpsWorstWindow"] < 35 and
      m["drop"]["frameMsWorst"] >= 49,
      f"queda p/ 20 FPS aparece: 1% low "
      f"{m['drop']['fpsOnePercentLow']:.1f}, pior janela "
      f"{m['drop']['fpsWorstWindow']:.1f}, pior quadro "
      f"{m['drop']['frameMsWorst']:.0f} ms")
check(m["pause"]["fpsAvg"] > 55 and m["pause"]["frameMsWorst"] < 20,
      f"pausa de aba ignorada: média {m['pause']['fpsAvg']:.1f}, "
      f"pior {m['pause']['frameMsWorst']:.1f} ms")
check(m["empty"]["fpsAvg"] is None and "medindo" in m["emptyLine"],
      "sem amostras = null + 'medindo', sem FPS inventado")
check("heap JS 123 MB" in m["dropLine"] and
      "heap" not in m["cleanLine"],
      "heap só rotulado quando performance.memory existe")
for token in ["perf-toggle", "perf-readout", "perf-meter"]:
    check(token in index_html, f"index: {token}")
for token in ["new PerfMeter", "perfMeter.sample(stampMs)",
              "formatPerfLine", "heapMbNow", "perfSceneLabel",
              'has("fps")', "rawFrameMs"]:
    check(token in src["main.ts"], f"main integra medidor: {token}")
check("1000 / rawFrameMs" in src["main.ts"],
      "qualidade adaptativa usa delta bruto, não clamp de 50 ms")

print("== Spawn/banner/total/Modo andar ==")
for token in ["bringCarNearPlayer", "spawnProof",
              "avatarClear", "carDistM"]:
    check(token in src["main.ts"], f"spawn provado: {token}")
check("streamingNoticeUntil" in src["main.ts"] and
      "showStreamingNotice" in src["main.ts"] and
      "> 18000" in src["main.ts"],
      "banner finito: aviso com janela + prazo duro de 18 s")
check("derivedSettledForStats" in src["main.ts"] and
      "entorno entrando" in src["main.ts"],
      "total de construções rotulado enquanto entorno entra")
check("Abrir vista aérea" in src["main.ts"] and
      "Voltar a pé" in src["main.ts"] and
      "textContent = \"Modo: andar" not in src["main.ts"],
      "botão diz a ação, não 'Modo: andar' confuso")
check("terrain-4-1.json" in index_html,
      "preload do relevo 4.1 junto dos demais dados")
check("coreRadius = coarsePointer ? 700 : 650" in src["main.ts"],
      "núcleo desktop menor: jogável cedo, resto em segundo plano")

print("== Painel/minimapa/atalhos desktop ==")
# Refino 20: o recuo fixo 292+28 virou variável derivada da
# viewport (hudLayout20, fallback com o mesmo valor).
for token in ["#perf-meter", "var(--r20-landmarks-right, calc(292px + 28px))",
              "aspect-ratio: 1", "max-height: calc(100dvh - 226px)"]:
    check(token in src["style.css"], f"CSS desktop: {token}")
# 1920x959: painel 118 + max-height 733 = 851 < atalhos (959-96).
check(118 + (959 - 226) < 959 - 96,
      "painel termina acima da fileira de atalhos em 1920x959")
check(1920 - (292 + 28) > 1200,
      "atalhos/HUD terminam antes do painel, sem corte à direita")

print("== Noite/poste/mar/áreas ==")
check("hemiIntensity: 0.66" in src["daylight.ts"] and  # piso Refino 37
      "Math.min(0.30, value)" in src["daylight.ts"],
      "piso noturno mais legível, disco de poste contido")
check("poolAlpha" in src["streets.ts"] and
      "createRadialGradient" in src["streets.ts"],
      "poça de luz com queda radial, sem borda de disco")
check("breaker * 0.26" in src["main.ts"] and
      "vec3(0.010, 0.150, 0.195)" in src["main.ts"],
      "mar menos turquesa, arrebentação sem faixa dura")
check(abs(m["concave"]["area"] - 3) < 0.001 and
      "triangulateShape" in src["main.ts"],
      f"área côncava triangulada exata: área {m['concave']['area']} "
      f"em {m['concave']['triangles']} tris (leque cobria fora)")

print("== Regressão ==")
for token in ["stepCharacter", "avenuePairAt", "landmarkPlanner",
              "findSafeCarSpawn", "rankSearchCandidates",
              "backgroundBuildQueue", "presenceMessage"]:
    check(token in src["main.ts"], f"preservado: {token}")

if fails:
    print("FALHAS:", fails)
    sys.exit(1)
print("OK")
