#!/usr/bin/env python3
"""Auditoria Refino 23: bairros e acessibilidade (núcleo puro).

Sintético (código embarcado via esbuild+Node): matching estrito por
nome normalizado (substring/nome parecido NÃO contam), bairro
ausente sem spawn, spawn só copiando coordenada fornecida,
sinalização/travessia/rampa só com flag de evidência `true`,
ajustes de acessibilidade (contraste/legendas/movimento reduzido/
alvos grandes/teclado), razão de contraste WCAG contra valores
conhecidos e layout de HUD sem corte mobile/desktop/paisagem.

Real: lê o JSON do eixo (landmarks/pois/roads), inspeciona só
chaves/contagens com segurança e confere o relatório do módulo
contra recontagem independente em Python. Nenhuma presença de
bairro é inventada: o que não casa exatamente fica ausente.
"""
import json
import re
import subprocess
import sys
import tempfile
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EIXO = ROOT / "public/data/recife-eixo-encruzilhada-arruda.json"
fails = []
checks = 0


def check(cond, msg):
    global checks
    checks += 1
    print(("OK  " if cond else "FAIL"), msg)
    if not cond:
        fails.append(msg)


def norm(value):
    if not isinstance(value, str):
        return ""
    text = unicodedata.normalize("NFD", value)
    text = "".join(c for c in text if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


ENTRY = r"""
import fs from "node:fs";
const root = process.argv[2];
const r23 = await import("./src/refino23.ts");
const out = {
  caps: r23.REFINO23_CAPS,
  neighborhoods: r23.NEIGHBORHOODS23,
  palette: r23.ACCESSIBILITY_PALETTE23,
  keyboardMap: r23.KEYBOARD_ALTERNATIVES23,
};

out.normalize = [
  r23.normalizeName23("Jardim Atlântico"),
  r23.normalizeName23("  RIO   DOCE "),
  r23.normalizeName23("Casa-Caiada!"),
  r23.normalizeName23(null),
  r23.normalizeName23(42),
];

// Sintético: exato casa; substring/parecido não; flags só `true`.
const synthetic = r23.matchNeighborhoods23({
  landmarks: [
    { name: "rio doce", x: 10, y: 2, z: 30,
      evidence: { signage: true } },
    { name: "Mercado Rio Doce", x: 1, y: 1, z: 1,
      evidence: { signage: true, crossing: true, ramp: true } },
    { name: "Rio Doce II", x: 2, y: 2, z: 2 },
  ],
  pois: [
    { id: "p1", name: "Casa Caiada", lat: -8.0, lon: -34.8,
      hasRamp: true, crossing: "true" },
    { name: "Peixinhos" },
    { name: null, x: 0, y: 0 },
    "lixo",
  ],
  roads: [
    { id: 7, name: "Fragoso", points: [[5, 6, 7], [8, 9, 10]] },
    { name: "Estrada do Fragoso", points: [[0, 0, 0]] },
  ],
});
out.synthetic = {
  presentCount: synthetic.presentCount,
  absentCount: synthetic.absentCount,
  totalMatches: synthetic.totalMatches,
  spawnCount: synthetic.spawnCount,
  sourceCounts: synthetic.sourceCounts,
  byId: Object.fromEntries(synthetic.neighborhoods.map((n) => [
    n.neighborhood.id,
    { status: n.status, totalMatches: n.totalMatches,
      matchCounts: n.matchCounts, spawn: n.spawn,
      spawnReason: n.spawnReason, eligibility: n.eligibility,
      honestLabel: n.honestLabel },
  ])),
};
out.empty = r23.matchNeighborhoods23(null);
out.unknownId = r23.neighborhoodResult23(synthetic, "nao-existe");

// Acessibilidade: padrão, sistema, entrada suja, derivados, teclado.
out.accessibility = {
  plain: r23.defaultAccessibility23(),
  system: r23.defaultAccessibility23(
    { prefersReducedMotion: true, prefersContrastMore: true }),
  dirty: r23.normalizeAccessibility23(
    { contrast: "neon", captions: "sim", reducedMotion: 1,
      largeTargets: true, keyboardAlternatives: false }),
  nullInput: r23.normalizeAccessibility23(null,
    { prefersReducedMotion: true }),
  derivedPlain: r23.deriveAccessibility23(r23.defaultAccessibility23()),
  derivedFull: r23.deriveAccessibility23({
    contrast: "alto", captions: true, reducedMotion: true,
    largeTargets: true, keyboardAlternatives: true }),
  keysOn: r23.keyboardAlternative23("interagir",
    r23.defaultAccessibility23()),
  keysOff: r23.keyboardAlternative23("interagir", {
    ...r23.defaultAccessibility23(), keyboardAlternatives: false }),
};

// Contraste WCAG contra valores conhecidos.
out.contrast = {
  blackWhite: r23.contrastRatio23("#000000", "#FFFFFF"),
  same: r23.contrastRatio23("#336699", "#336699"),
  gray767676: r23.assessContrast23("#767676", "#FFFFFF"),
  gray777777: r23.assessContrast23("#777777", "#FFFFFF"),
  gray777777Large: r23.assessContrast23("#777777", "#FFFFFF", true),
  shortHex: r23.contrastRatio23("#000", "#fff"),
  invalid: r23.assessContrast23("azul", "#FFFFFF"),
  palettePadrao: r23.assessContrast23(
    r23.ACCESSIBILITY_PALETTE23.padrao.foreground,
    r23.ACCESSIBILITY_PALETTE23.padrao.background),
  paletteAlto: r23.assessContrast23(
    r23.ACCESSIBILITY_PALETTE23.alto.foreground,
    r23.ACCESSIBILITY_PALETTE23.alto.background),
};

// Layout de HUD: tamanhos representativos x variantes.
const sizes = [[320, 640], [360, 740], [390, 844], [540, 960],
  [760, 1024], [844, 390], [1024, 768], [1280, 800], [1920, 959]];
out.layouts = sizes.map(([vw, vh]) => ({
  vw, vh,
  plain: r23.hudLayout23(vw, vh),
  safe: r23.hudLayout23(vw, vh,
    { safeLeft: 24, safeRight: 24, safeTop: 24, safeBottom: 24 }),
  accessible: r23.hudLayout23(vw, vh, {
    safeLeft: 24, safeRight: 24, safeTop: 24, safeBottom: 24,
    settings: { captions: true, largeTargets: true,
      contrast: "alto", reducedMotion: true } }),
}));
out.degenerate = r23.hudLayout23(200, 300);
out.nanLayout = r23.hudLayout23(Number.NaN, Number.NaN);

// Eixo real: relatório completo p/ conferência externa.
const w = JSON.parse(fs.readFileSync(
  root + "/public/data/recife-eixo-encruzilhada-arruda.json", "utf8"));
const real = r23.matchNeighborhoods23({
  landmarks: w.landmarks, pois: w.pois, roads: w.roads,
});
out.real = {
  presentCount: real.presentCount,
  absentCount: real.absentCount,
  totalMatches: real.totalMatches,
  spawnCount: real.spawnCount,
  sourceCounts: real.sourceCounts,
  byId: Object.fromEntries(real.neighborhoods.map((n) => [
    n.neighborhood.id,
    { status: n.status, totalMatches: n.totalMatches,
      matchCounts: n.matchCounts, spawn: n.spawn,
      spawnReason: n.spawnReason, eligibility: n.eligibility,
      matches: n.matches },
  ])),
};
console.log(JSON.stringify(out));
"""


def run_sim():
    with tempfile.TemporaryDirectory() as tmp:
        entry = Path(tmp) / "entry.ts"
        entry.write_text(
            ENTRY.replace("./src/", f"{ROOT}/src/"), encoding="utf-8")
        bundle = Path(tmp) / "bundle.mjs"
        esbuild = ROOT / "node_modules/.bin/esbuild"
        subprocess.run(
            [str(esbuild), str(entry), "--bundle", "--platform=node",
             "--format=esm", f"--outfile={bundle}"],
            check=True, capture_output=True, text=True)
        proc = subprocess.run(
            ["node", str(bundle), str(ROOT)],
            capture_output=True, text=True, timeout=300)
        if proc.returncode != 0:
            print(proc.stdout)
            print(proc.stderr, file=sys.stderr)
            raise SystemExit(1)
        return json.loads(proc.stdout.strip().splitlines()[-1])


m = run_sim()

print("== Bairros-alvo / normalização ==")
expected = [
    ("varadouro", "Varadouro", "olinda"),
    ("bairro-novo", "Bairro Novo", "olinda"),
    ("casa-caiada", "Casa Caiada", "olinda"),
    ("rio-doce", "Rio Doce", "olinda"),
    ("jardim-atlantico", "Jardim Atlântico", "olinda"),
    ("fragoso", "Fragoso", "olinda"),
    ("peixinhos", "Peixinhos", "olinda"),
    ("encruzilhada", "Encruzilhada", "eixo-recife"),
    ("campo-grande", "Campo Grande", "eixo-recife"),
    ("arruda", "Arruda", "eixo-recife"),
    ("aflitos", "Aflitos", "eixo-recife"),
]
check([(n["id"], n["name"], n["region"])
       for n in m["neighborhoods"]] == expected,
      "11 bairros: 7 Olinda + eixo Encruzilhada/Campo Grande/"
      "Arruda/Aflitos")
check(m["normalize"] == ["jardim atlantico", "rio doce",
                         "casa caiada", "", ""],
      f"normalização caixa/acento/espaço: {m['normalize']}")
check(m["caps"]["draws"] == 0 and m["caps"]["networkRequests"] == 0
      and m["caps"]["storedRecords"] == 0
      and m["caps"]["touchTargetPx"] >= 48
      and m["caps"]["largeTouchTargetPx"] > m["caps"]["touchTargetPx"],
      "custo declarado: 0 draw, 0 rede, 0 registro, alvos 48/64px")

print("== Matching estrito sintético ==")
syn = m["synthetic"]
print({k: syn[k] for k in
       ("presentCount", "absentCount", "totalMatches", "spawnCount",
        "sourceCounts")})
check(syn["presentCount"] == 4 and syn["absentCount"] == 7
      and syn["totalMatches"] == 4 and syn["spawnCount"] == 3,
      "sintético: 4 presentes, 7 ausentes, 4 matches, 3 spawns")
rio = syn["byId"]["rio-doce"]
check(rio["totalMatches"] == 1
      and rio["matchCounts"] == {"landmarks": 1, "pois": 0, "roads": 0}
      and rio["spawn"]["position"] ==
      {"kind": "xyz", "x": 10, "y": 2, "z": 30}
      and rio["spawnReason"] == "coordenada-fornecida",
      "'rio doce' exato casa e spawn copia a coordenada; "
      "'Mercado Rio Doce'/'Rio Doce II' não contam")
check(rio["eligibility"]["signage"] ==
      {"eligible": True, "evidenceCount": 1,
       "status": "elegivel-com-evidencia"}
      and not rio["eligibility"]["crossing"]["eligible"]
      and not rio["eligibility"]["ramp"]["eligible"],
      "sinalização elegível só pela flag true do item exato "
      "(flags do item substring não vazam)")
casa = syn["byId"]["casa-caiada"]
check(casa["spawn"]["position"] ==
      {"kind": "latlon", "lat": -8.0, "lon": -34.8}
      and casa["eligibility"]["ramp"]["eligible"]
      and not casa["eligibility"]["crossing"]["eligible"]
      and casa["eligibility"]["crossing"]["status"] ==
      "sem-evidencia-fornecida",
      "POI lat/lon vira spawn; hasRamp true elegível; "
      "crossing string 'true' NÃO é evidência")
fragoso = syn["byId"]["fragoso"]
check(fragoso["totalMatches"] == 1
      and fragoso["spawn"]["source"] == "roads"
      and fragoso["spawn"]["position"] ==
      {"kind": "xyz", "x": 5, "y": 6, "z": 7},
      "via exata casa; spawn copia o 1º ponto fornecido; "
      "'Estrada do Fragoso' não conta")
peixinhos = syn["byId"]["peixinhos"]
check(peixinhos["status"] == "presente-nos-dados"
      and peixinhos["spawn"] is None
      and peixinhos["spawnReason"] ==
      "correspondencia-sem-coordenada-fornecida",
      "presente sem coordenada fornecida: spawn null, sem inventar")
varadouro = syn["byId"]["varadouro"]
check(varadouro["status"] == "sem-correspondencia-exata"
      and varadouro["spawn"] is None
      and varadouro["spawnReason"] == "sem-correspondencia-exata"
      and "nenhum spawn criado" in varadouro["honestLabel"]
      and "não afirma ausência" in varadouro["honestLabel"],
      "ausente: sem spawn e rótulo honesto (não afirma ausência real)")
check(m["empty"]["presentCount"] == 0
      and m["empty"]["absentCount"] == 11
      and m["empty"]["spawnCount"] == 0
      and m["unknownId"] is None,
      "sem dados: 11 ausentes, 0 spawn; id desconhecido -> null")

print("== Acessibilidade ==")
acc = m["accessibility"]
check(acc["plain"] == {"contrast": "padrao", "captions": False,
                       "reducedMotion": False, "largeTargets": False,
                       "keyboardAlternatives": True},
      f"padrão: {acc['plain']}")
check(acc["system"]["contrast"] == "alto"
      and acc["system"]["reducedMotion"] is True,
      "sistema: prefers-contrast/reduced-motion nascem ligados")
check(acc["dirty"] == {"contrast": "padrao", "captions": False,
                       "reducedMotion": False, "largeTargets": True,
                       "keyboardAlternatives": False}
      and acc["nullInput"]["reducedMotion"] is True,
      "entrada suja normalizada campo a campo (só boolean/enum)")
check(acc["derivedPlain"]["targetPx"] == 48
      and acc["derivedPlain"]["animationMs"] == 200
      and acc["derivedFull"]["targetPx"] == 64
      and acc["derivedFull"]["animationMs"] == 0
      and acc["derivedFull"]["captionsEnabled"] is True
      and acc["derivedFull"]["highContrast"] is True
      and acc["derivedFull"]["focusRingPx"] == 3,
      "derivados: alvo 48->64, movimento reduzido zera animação, "
      "foco 3px no contraste alto")
check(acc["keysOn"] == ["E", "Enter"] and acc["keysOff"] is None
      and len(m["keyboardMap"]) == 5,
      "alternativas de teclado: mapa de 5 ações, desligado -> null")

print("== Contraste WCAG ==")
con = m["contrast"]
print({k: (v["ratio"] if isinstance(v, dict) else v)
       for k, v in con.items()})
check(abs(con["blackWhite"] - 21) < 1e-9
      and abs(con["same"] - 1) < 1e-9
      and abs(con["shortHex"] - 21) < 1e-9,
      "preto/branco = 21, mesma cor = 1, #RGB aceito")
check(abs(con["gray767676"]["ratio"] - 4.542) < 0.01
      and con["gray767676"]["aaNormal"]
      and con["gray767676"]["level"] == "AA",
      "#767676/branco ≈ 4.54 passa AA normal")
check(not con["gray777777"]["aaNormal"]
      and con["gray777777"]["aaLarge"]
      and con["gray777777"]["level"] == "AA-grande"
      and not con["gray777777"]["passesAA"]
      and con["gray777777Large"]["passesAA"],
      "#777777/branco só AA texto grande (passesAA depende do uso)")
check(con["invalid"]["ratio"] is None
      and con["invalid"]["level"] == "invalido"
      and not con["invalid"]["passesAA"],
      "cor inválida -> ratio null, nível invalido, sem passar")
check(con["palettePadrao"]["level"] == "AAA"
      and con["paletteAlto"]["level"] == "AAA",
      f"paleta HUD padrão/alto AAA: "
      f"{con['palettePadrao']['ratio']:.2f} / "
      f"{con['paletteAlto']['ratio']:.2f}")

print("== HUD sem corte ==")
for row in m["layouts"]:
    print(row["vw"], "x", row["vh"], row["plain"]["mode"],
          "painel", row["plain"]["panelWidth"], "x",
          row["plain"]["panelMaxHeight"],
          "| acessível alvo", row["accessible"]["targetPx"],
          "legenda", row["accessible"]["captionHeight"])
    check(row["plain"]["fits"] and row["safe"]["fits"]
          and row["accessible"]["fits"]
          and row["plain"]["captionHeight"] == 0
          and row["accessible"]["captionHeight"] > 0
          and row["accessible"]["targetPx"] == 64
          and row["plain"]["panelScrollable"] is True,
          f"HUD cabe em {row['vw']}x{row['vh']} (puro/safe-area/"
          "legendas+alvos grandes), painel rolável")
check(m["layouts"][0]["plain"]["mode"] == "mobile"
      and m["layouts"][5]["plain"]["mode"] == "paisagem-compacta"
      and m["layouts"][-1]["plain"]["mode"] == "desktop",
      "modos mobile/paisagem-compacta/desktop derivados da viewport")
check(m["degenerate"]["fits"] is False
      and m["nanLayout"]["fits"] is False
      and m["nanLayout"]["panelWidth"] == 0,
      "viewport degenerada/NaN: fits=false honesto, sem NaN no layout")

print("== Eixo real (landmarks/pois/roads) ==")
world = json.loads(EIXO.read_text(encoding="utf-8"))
print("chaves do JSON:", sorted(world.keys()))
for source in ("landmarks", "pois", "roads"):
    items = world[source]
    keys = sorted({k for item in items if isinstance(item, dict)
                   for k in item})
    named = sum(1 for item in items
                if isinstance(item, dict)
                and isinstance(item.get("name"), str) and item["name"])
    print(source, len(items), "itens,", named, "com nome, chaves:", keys)

real = m["real"]
check(real["sourceCounts"] == {
        "landmarks": len(world["landmarks"]),
        "pois": len(world["pois"]),
        "roads": len(world["roads"])},
      f"contagens reais conferem: {real['sourceCounts']}")

# Recontagem independente em Python, mesma regra estrita.
recount_ok = True
for hood in m["neighborhoods"]:
    target = norm(hood["name"])
    for source in ("landmarks", "pois", "roads"):
        expected_count = sum(
            1 for item in world[source]
            if isinstance(item, dict) and norm(item.get("name")) == target
            and target)
        got = real["byId"][hood["id"]]["matchCounts"][source]
        if got != expected_count:
            recount_ok = False
            print("divergência", hood["id"], source, got, expected_count)
check(recount_ok,
      "recontagem Python independente == módulo (11 bairros x 3 fontes)")

present = sorted(hid for hid, row in real["byId"].items()
                 if row["status"] == "presente-nos-dados")
print("presentes no eixo:", present,
      "| matches:", real["totalMatches"],
      "| spawns:", real["spawnCount"])
check(present == ["aflitos", "arruda", "campo-grande", "encruzilhada"]
      and real["presentCount"] == 4 and real["absentCount"] == 7
      and real["totalMatches"] == 4 and real["spawnCount"] == 4,
      "eixo real: só Encruzilhada/Campo Grande/Arruda/Aflitos "
      "presentes (1 match exato cada); 7 de Olinda ausentes")
check(all(real["byId"][hid]["matchCounts"] ==
          {"landmarks": 1, "pois": 0, "roads": 0} for hid in present),
      "presença do eixo vem só de landmarks (pois/roads: 0 exatos)")
olinda_ids = [h["id"] for h in m["neighborhoods"]
              if h["region"] == "olinda"]
check(all(real["byId"][hid]["spawn"] is None
          and real["byId"][hid]["totalMatches"] == 0
          for hid in olinda_ids),
      "nenhum bairro de Olinda inventado no eixo: 0 match, 0 spawn")

# Spawn copia exatamente a coordenada do landmark correspondente.
spawn_ok = True
for hid in present:
    match = real["byId"][hid]["matches"][0]
    item = world["landmarks"][match["index"]]
    pos = real["byId"][hid]["spawn"]["position"]
    if pos != {"kind": "xyz", "x": item["x"], "y": item["y"],
               "z": item["z"]}:
        spawn_ok = False
        print("spawn divergente", hid, pos, item)
check(spawn_ok, "spawn do eixo copia x/y/z do landmark, sem deslocar")
check(all(row["eligibility"][feature] ==
          {"eligible": False, "evidenceCount": 0,
           "status": "sem-evidencia-fornecida"}
          for row in real["byId"].values()
          for feature in ("signage", "crossing", "ramp")),
      "eixo sem flags de evidência: sinalização/travessia/rampa "
      "todas 'sem evidência fornecida' (nada afirmado)")

print("== Higiene do módulo isolado ==")
source = (ROOT / "src/refino23.ts").read_text(encoding="utf-8")
for banned in ("fetch(", "localStorage", "sessionStorage",
               "XMLHttpRequest", "sendBeacon", "import "):
    check(banned not in source, f"núcleo puro sem: {banned.strip()}")
doc = (ROOT / "docs/REFINO-23.md").read_text(encoding="utf-8")
for token in ("Refino 23", "Varadouro", "Encruzilhada",
              "sem evidência", "WCAG", "Limitações", "Pacote"):
    check(token in doc, f"doc cobre: {token}")

print(f"\n{checks} checagens")
if fails:
    print("FALHAS:", fails)
    sys.exit(1)
print("OK")
