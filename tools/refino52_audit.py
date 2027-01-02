#!/usr/bin/env python3
"""Refino 52: cidade viva — presença perto do jogador e conversa."""
import json, subprocess, sys, tempfile
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
ENTRY = '''
import fs from "node:fs";
const r = await import(process.argv[2] + "/src/refino52.ts");
const life = fs.readFileSync(process.argv[2] + "/src/life.ts", "utf8");
console.log(JSON.stringify({
  pedBands: [0, 15, 16, 35, 36, 55].map(i => r.presenceBand52("ped", i)),
  carBands: [0, 7, 8, 19, 20, 35].map(i => r.presenceBand52("car", i)),
  respawnPed: [r.respawnBand52("ped", 0.1), r.respawnBand52("ped", 0.9)],
  respawnCar: [r.respawnBand52("car", 0.1), r.respawnBand52("car", 0.9)],
  chat: [r.chatDuration52(0), r.chatDuration52(1), r.CHAT_RADIUS52],
  face: r.faceYaw52(0, 0, 0, 5),
  faceBack: r.faceYaw52(0, 5, 0, 0),
  src: {
    presence: life.includes('presenceBand52("ped", i)')
      && life.includes('presenceBand52("car", i)'),
    respawn: life.includes('respawnBand52("ped", random())')
      && life.includes('respawnBand52("car", random())'),
    chat: life.includes("chatYaw") && life.includes("CHAT_RADIUS52")
      && life.includes("chatDuration52(random())"),
    caps: life.includes("movingCars: 36")
      && life.includes("pedestrians: 56")
      && life.includes("parkedCars: 34"),
  },
}));
'''
fails = []; checks = 0
def check(c, msg):
    global checks; checks += 1
    print(("OK  " if c else "FAIL"), msg)
    if not c: fails.append(msg)
with tempfile.TemporaryDirectory() as td:
    e = Path(td) / "e.ts"; b = Path(td) / "b.mjs"; e.write_text(ENTRY)
    subprocess.run([str(ROOT / "node_modules/.bin/esbuild"), str(e),
        "--bundle", "--platform=node", "--format=esm",
        f"--outfile={b}"], check=True, capture_output=True, text=True)
    m = json.loads(subprocess.run(["node", str(b), str(ROOT)],
        check=True, capture_output=True, text=True).stdout)
check(m["pedBands"][0] == {"min": 10, "max": 42}
      and m["pedBands"][1] == {"min": 10, "max": 42},
      "16 pedestres nascem perto (10-42 m, apertado no Refino 54)")
check(m["pedBands"][2]["max"] <= 140 and m["pedBands"][5]["max"] == 240,
      "entorno visível + fundo como antes")
check(m["carBands"][0] == {"min": 22, "max": 75}
      and m["carBands"][5]["max"] == 255,
      "8 carros nascem no entorno visível")
check(m["respawnPed"][0]["min"] >= 25 and m["respawnCar"][0]["min"] >= 35,
      "respawn perto sem nascer em cima do jogador")
check(m["respawnPed"][1] == {"min": 50, "max": 195}
      and m["respawnCar"][1] == {"min": 70, "max": 215},
      "banda distante de respawn preservada (sem pop)")
check(m["chat"][0] >= 5 and m["chat"][1] <= 9.5 and m["chat"][2] == 7,
      "conversa 5-9,5 s num raio de 7 m")
check(abs(m["face"]) < 1e-9 and abs(abs(m["faceBack"]) - 3.14159265) < 1e-6,
      "interlocutores se encaram (yaw oposto)")
check(all(m["src"].values()), "life.ts integrado, LIFE_CAPS intacto")
print(f"\n{checks - len(fails)}/{checks} checks")
sys.exit(1 if fails else 0)
