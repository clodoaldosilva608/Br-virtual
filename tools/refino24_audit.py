#!/usr/bin/env python3
"""Auditoria Refino 24: regressão visual sintética + orçamento/cena.

Tudo sintético e determinístico, com o código embarcado via
esbuild+Node: snapshots/assinaturas (contagens, draws, triângulos,
rótulos, retângulos do HUD), comparação baseline × atual com
tolerâncias, orçamento declarado por cena (só ms declarados e
contagens de operações sintéticas — nenhum número de quadros por
segundo é inventado), matriz de viewports, overflow/sobreposição e
contraste WCAG. Não captura pixel nem mede aparelho: prova a
matemática do módulo isolado, não o visual real.
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
source = (ROOT / "src" / "refino24.ts").read_text(encoding="utf-8")
fails = []
checks = 0


def check(cond, msg):
    global checks
    checks += 1
    print(("OK  " if cond else "FAIL"), msg)
    if not cond:
        fails.append(msg)


ENTRY = r"""
const r = await import("./src/refino24.ts");
const out = {};
const SCENES = ["pe", "carro", "aerea", "interior"];
const DEVICES = ["touch", "desktop"];

// --- Orçamentos: 4 cenas x 4 degraus x 2 aparelhos ----------------
out.budgets = [];
for (const scene of SCENES) for (const device of DEVICES)
  for (let step = 0; step <= 3; step++)
    out.budgets.push(r.budgetForScene24(scene, step, device));

// --- Cena sintética a 80% do teto, HUD da matriz, rótulos no teto -
out.syntheticScenes = [];
for (const scene of SCENES) for (const device of DEVICES)
  for (let step = 0; step <= 3; step++) {
    const budget = r.budgetForScene24(scene, step, device);
    const viewport = device === "touch"
      ? { width: 390, height: 844 } : { width: 1280, height: 800 };
    const layout = r.layoutHud24(viewport, device);
    const labels = Array.from({ length: budget.maxLabels }, (_, i) => ({
      id: `rotulo-${String(i).padStart(2, "0")}`,
      text: `Ponto ${i}`,
      rect: { x: 16 + (i % 4) * 80, y: 420 + Math.floor(i / 4) * 28,
        width: 72, height: 20 },
    }));
    const counter = new r.SyntheticOpCounter24();
    for (let i = 0; i < 500; i++) counter.add("snapshot");
    for (let i = 0; i < 250; i++) counter.add("comparacao", 2);
    const input = {
      scene, step, device, viewport,
      counts: { predios: 320, lifeCars: budget.maxLifeCars,
        lifePeds: budget.maxLifePeds },
      draws: Math.floor(budget.maxDraws * 0.8),
      triangles: Math.floor(budget.maxTriangles * 0.8),
      labels, hudRects: layout.rects,
      syntheticOps: counter.snapshot(),
    };
    const evaluation = r.evaluateScene24(input);
    out.syntheticScenes.push({
      scene, step, device, status: evaluation.status,
      pass: evaluation.pass, pressure: evaluation.budget.pressure,
      opsTotal: evaluation.snapshot.syntheticOpsTotal,
      signature: evaluation.snapshot.signatures.total,
      labelCount: evaluation.snapshot.labelCount,
      maxLabels: budget.maxLabels,
    });
  }

// --- Determinismo: ordem de chaves/rótulos/HUD não muda assinatura
const baseInput = {
  scene: "pe", step: 1, device: "touch",
  viewport: { width: 390, height: 844 },
  counts: { predios: 320, arvores: 90, lifeCars: 20 },
  draws: 500, triangles: 1_000_000,
  labels: [
    { id: "b", text: "Sé", rect: { x: 10, y: 20, width: 60, height: 18 } },
    { id: "a", text: "Quatro Cantos",
      rect: { x: 90, y: 20, width: 110, height: 18 } },
  ],
  hudRects: [
    { id: "painel", x: 8, y: 8, width: 300, height: 200 },
    { id: "prompt", x: 8, y: 740, width: 300, height: 48 },
  ],
  syntheticOps: { snapshot: 10, comparacao: 4 },
};
const shuffled = {
  ...baseInput,
  counts: { lifeCars: 20, arvores: 90, predios: 320 },
  labels: [...baseInput.labels].reverse(),
  hudRects: [...baseInput.hudRects].reverse(),
  syntheticOps: { comparacao: 4, snapshot: 10 },
};
const snapA = r.createSnapshot24(baseInput);
const snapB = r.createSnapshot24(shuffled);
out.determinism = {
  sameTotal: snapA.signatures.total === snapB.signatures.total,
  signatureLength: snapA.signatures.total.length,
  signatureFromInput: r.snapshotSignature24(baseInput),
  signatureFromSnapshot: r.snapshotSignature24(snapA),
  canonicalOrder: r.canonicalize24({ b: 1, a: [2, -0] }) ===
    r.canonicalize24({ a: [2, 0], b: 1 }),
  hashStable: r.hash24("Olinda — Sé") === r.hash24("Olinda — Sé"),
  hashDiffers: r.hash24("Sé") !== r.hash24("Se"),
  countsTotal: snapA.syntheticOpsTotal,
};
// Mudança isolada só mexe na assinatura do componente dela.
const labelChanged = r.createSnapshot24({
  ...baseInput,
  labels: baseInput.labels.map((l) =>
    l.id === "a" ? { ...l, text: "Outro nome" } : l),
});
const geometryChanged = r.createSnapshot24({ ...baseInput, draws: 501 });
out.componentIsolation = {
  labelTextChangesLabels:
    labelChanged.signatures.labels !== snapA.signatures.labels,
  labelTextKeepsGeometry:
    labelChanged.signatures.geometry === snapA.signatures.geometry,
  labelTextKeepsHud:
    labelChanged.signatures.hud === snapA.signatures.hud,
  drawsChangesGeometry:
    geometryChanged.signatures.geometry !== snapA.signatures.geometry,
  drawsKeepsLabels:
    geometryChanged.signatures.labels === snapA.signatures.labels,
  totalAlwaysChanges:
    labelChanged.signatures.total !== snapA.signatures.total &&
    geometryChanged.signatures.total !== snapA.signatures.total,
};

// --- Comparações baseline x atual ----------------------------------
const cmp = (patch, tol) =>
  r.compareSnapshots24(baseInput, { ...baseInput, ...patch }, tol);
out.comparisons = {
  identical: cmp({}),
  drawsWithin: cmp({ draws: 508 }),
  drawsWarn: cmp({ draws: 515 }),
  drawsFail: cmp({ draws: 540 }),
  trianglesFail: cmp({ triangles: 1_200_000 }),
  countsWarn: cmp({ counts: { ...baseInput.counts, predios: 340 } }),
  labelAdded: cmp({ labels: [...baseInput.labels,
    { id: "c", text: "Novo" }] }),
  labelAddedWarn: cmp({ labels: [...baseInput.labels,
    { id: "c", text: "Novo" }] }, { labelSetChange: "warn" }),
  labelRemoved: cmp({ labels: [baseInput.labels[0]] }),
  labelText: cmp({ labels: baseInput.labels.map((l) =>
    l.id === "a" ? { ...l, text: "Mudou" } : l) }),
  hudShiftSmall: cmp({ hudRects: baseInput.hudRects.map((h) =>
    h.id === "painel" ? { ...h, x: h.x + 2 } : h) }),
  hudShiftBig: cmp({ hudRects: baseInput.hudRects.map((h) =>
    h.id === "painel" ? { ...h, x: h.x + 40 } : h) }),
  hudAdded: cmp({ hudRects: [...baseInput.hudRects,
    { id: "extra", x: 0, y: 0, width: 10, height: 10 }] }),
  sceneMismatch: cmp({ scene: "carro" }),
  viewportMismatch: cmp({ viewport: { width: 360, height: 740 } }),
  opsWithin: cmp({ syntheticOps: { snapshot: 11, comparacao: 4 } }),
};
out.regression = r.runRegression24([
  { name: "igual", baseline: baseInput, current: baseInput },
  { name: "draws-ok", baseline: baseInput,
    current: { ...baseInput, draws: 505 } },
  { name: "draws-ruim", baseline: baseInput,
    current: { ...baseInput, draws: 900 } },
]);

// --- Orçamento: teto, estouro, ms declarados, agentes, ops --------
const budgetPe1 = r.budgetForScene24("pe", 1, "touch");
out.budgetEval = {
  atCap: r.evaluateBudget24({ ...baseInput,
    draws: budgetPe1.maxDraws, triangles: budgetPe1.maxTriangles }),
  overDraws: r.evaluateBudget24({ ...baseInput,
    draws: budgetPe1.maxDraws + 1 }),
  overTriangles: r.evaluateBudget24({ ...baseInput,
    triangles: budgetPe1.maxTriangles + 1 }),
  overLabels: r.evaluateBudget24({ ...baseInput,
    labels: Array.from({ length: budgetPe1.maxLabels + 1 },
      (_, i) => ({ id: `l${i}` })) }),
  overAgents: r.evaluateBudget24({ ...baseInput,
    counts: { lifeCars: budgetPe1.maxLifeCars + 5,
      lifePeds: budgetPe1.maxLifePeds + 5 } }),
  overOps: r.evaluateBudget24({ ...baseInput,
    syntheticOps: { tudo: budgetPe1.maxSyntheticOps + 1 } }),
  declaredSliceTooBig: r.evaluateBudget24({ ...baseInput,
    declaredMs: { streamMs: 20, backgroundMs: 10 } }),
  pressureHalf: r.evaluateBudget24({ ...baseInput,
    draws: budgetPe1.maxDraws / 2,
    triangles: budgetPe1.maxTriangles / 2 }).pressure,
};

// --- Matriz de viewports (sem e com safe-area) ---------------------
out.matrixPlain = r.evaluateViewportMatrix24(0);
out.matrixSafe = r.evaluateViewportMatrix24(24);

// --- Overflow / sobreposição sintéticos ----------------------------
out.overflow = r.checkOverflow24([
  { id: "dentro", x: 30, y: 10, width: 100, height: 40 },
  { id: "fora-direita", x: 350, y: 10, width: 100, height: 40 },
  { id: "fora-baixo", x: 10, y: 830, width: 100, height: 40 },
  { id: "na-safe-area", x: 4, y: 10, width: 50, height: 40 },
  { id: "vazio", x: 30, y: 100, width: 0, height: 40 },
], { width: 390, height: 844, safeLeft: 24 });
out.overlaps = r.findOverlaps24([
  { id: "a", x: 0, y: 0, width: 100, height: 100 },
  { id: "b", x: 50, y: 50, width: 100, height: 100 },
  { id: "c", x: 300, y: 300, width: 50, height: 50 },
  { id: "d", x: 100, y: 0, width: 50, height: 50 },
]);

// --- Contraste ------------------------------------------------------
out.contrast = {
  blackWhite: r.contrastRatio24("#000000", "#ffffff"),
  sameColor: r.contrastRatio24("#10222e", "#10222e"),
  shortHex: r.contrastRatio24("#000", "#fff"),
  symmetric: r.contrastRatio24("#ffd166", "#10222e") ===
    r.contrastRatio24("#10222e", "#ffd166"),
  parseShort: r.parseHexColor24("#f80"),
  parseInvalid: r.parseHexColor24("vermelho"),
  defaults: r.checkContrast24(r.DEFAULT_HUD_COLOR_PAIRS24),
  weak: r.checkContrast24([{ id: "fraco",
    foreground: "#777777", background: "#888888" }]),
  weakLarge: r.checkContrast24([{ id: "grande",
    foreground: "#767676", background: "#ffffff", large: true }]),
  invalid: r.checkContrast24([{ id: "quebrado",
    foreground: "azul", background: "#ffffff" }]),
};

// --- Validação estrutural + avaliação completa ----------------------
out.issues = r.validateSnapshotInput24({
  ...baseInput, draws: -1,
  labels: [{ id: "x" }, { id: "x" }, { id: "" }],
  hudRects: [{ id: "h", x: 0, y: 0, width: -5, height: 10 }],
  counts: { predios: -3 },
});
const goodEval = r.evaluateScene24(baseInput);
const badEval = r.evaluateScene24({ ...baseInput,
  draws: 99999,
  hudRects: [{ id: "fora", x: 380, y: 0, width: 100, height: 50 }],
  labels: [
    { id: "l1", rect: { x: 0, y: 0, width: 100, height: 30 } },
    { id: "l2", rect: { x: 50, y: 10, width: 100, height: 30 } },
  ],
});
out.evaluations = {
  goodStatus: goodEval.status, goodPass: goodEval.pass,
  badStatus: badEval.status, badPass: badEval.pass,
  badHudOverflow: badEval.hudOverflow[0].status,
  badLabelOverlaps: badEval.labelOverlaps.length,
  report: r.formatEvaluation24(goodEval),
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

print("== Orçamentos declarados (32 combinações) ==")
check(len(m["budgets"]) == 32, "4 cenas × 4 degraus × 2 aparelhos")
by_key = {(b["scene"], b["device"], b["step"]): b for b in m["budgets"]}
for scene in ["pe", "carro", "aerea", "interior"]:
    for device in ["touch", "desktop"]:
        rows = [by_key[(scene, device, s)] for s in range(4)]
        mono = all(
            rows[i][field] >= rows[i + 1][field]
            for i in range(3)
            for field in ["maxDraws", "maxTriangles", "maxLabels",
                          "maxLifeCars", "maxLifePeds",
                          "maxSyntheticOps"])
        check(mono, f"{scene}/{device}: degrau maior nunca aumenta teto")
        slices = [r["declaredMs"]["streamMs"] +
                  r["declaredMs"]["backgroundMs"] for r in rows]
        check(all(slices[i] >= slices[i + 1] for i in range(3)),
              f"{scene}/{device}: fatias ms declaradas decrescem {slices}")
for step in range(4):
    check(by_key[("interior", "touch", step)]["maxDraws"] <
          by_key[("pe", "touch", step)]["maxDraws"],
          f"degrau {step}: interior pede menos draws que a pé")
    check(by_key[("pe", "touch", step)]["declaredMs"]["streamMs"] <=
          by_key[("pe", "desktop", step)]["declaredMs"]["streamMs"],
          f"degrau {step}: toque com fatia de streaming ≤ desktop")

print("== Cenas sintéticas a 80% do teto ==")
check(len(m["syntheticScenes"]) == 32, "32 cenas sintéticas avaliadas")
for row in m["syntheticScenes"]:
    check(row["pass"] and row["status"] in ("pass", "warn"),
          f"{row['scene']}/{row['device']}/degrau{row['step']}: "
          f"80% do teto passa (pressão {row['pressure']})")
    check(row["opsTotal"] == 1000,
          f"{row['scene']}/{row['device']}/degrau{row['step']}: "
          "ops sintéticas contadas = 500 + 250×2 = 1000")
    check(row["labelCount"] == row["maxLabels"],
          f"{row['scene']}/{row['device']}/degrau{row['step']}: "
          f"rótulos no teto ({row['labelCount']})")
sigs = [row["signature"] for row in m["syntheticScenes"]]
check(len(set(sigs)) == len(sigs),
      "assinaturas distintas p/ as 32 cenas sintéticas")

print("== Determinismo / assinaturas ==")
d = m["determinism"]
check(d["sameTotal"], "ordem de chaves/rótulos/HUD não muda a assinatura")
check(d["signatureLength"] == 16, "assinatura hex de 16 dígitos")
check(d["signatureFromInput"] == d["signatureFromSnapshot"],
      "assinatura igual a partir da entrada crua ou do snapshot")
check(d["canonicalOrder"], "canonicalização ordena chaves e zera -0")
check(d["hashStable"] and d["hashDiffers"],
      "hash estável e sensível a acento (Sé ≠ Se)")
check(d["countsTotal"] == 14, "total de ops sintéticas somado (10+4)")
for key, value in m["componentIsolation"].items():
    check(value, f"isolamento de componente: {key}")

print("== Comparação baseline × atual ==")
c = m["comparisons"]
check(c["identical"]["identical"] and c["identical"]["status"] == "pass",
      "idêntico: pass e identical=true")
check(c["drawsWithin"]["status"] == "pass",
      "draws +8 dentro da tolerância: pass")
check(c["drawsWarn"]["status"] == "warn" and c["drawsWarn"]["pass"],
      "draws +15 (até 2× a tolerância): warn sem reprovar")
check(c["drawsFail"]["status"] == "fail" and not c["drawsFail"]["pass"],
      "draws +40 (acima de 2×): fail")
check(c["trianglesFail"]["status"] == "fail",
      "triângulos +20% : fail")
check(c["countsWarn"]["status"] == "warn",
      "contagem de prédios +20 (tol. 16): warn")
check(c["labelAdded"]["status"] == "fail" and
      c["labelAdded"]["addedLabels"] == ["c"],
      "rótulo novo: fail com addedLabels")
check(c["labelAddedWarn"]["status"] == "warn",
      "rótulo novo com tolerância warn: só avisa")
check(c["labelRemoved"]["removedLabels"] == ["a"] and
      c["labelRemoved"]["status"] == "fail",
      "rótulo removido: fail com removedLabels")
check(c["labelText"]["status"] == "fail",
      "texto de rótulo mudou: fail")
check(c["hudShiftSmall"]["status"] == "pass",
      "HUD deslocou 2px (tolerância): pass")
check(c["hudShiftBig"]["status"] == "fail",
      "HUD deslocou 40px: fail")
check(c["hudAdded"]["addedHud"] == ["extra"] and
      c["hudAdded"]["status"] == "fail",
      "peça nova de HUD: fail com addedHud")
check(c["sceneMismatch"]["status"] == "fail",
      "cena diferente do baseline: fail")
check(c["viewportMismatch"]["status"] == "fail",
      "viewport diferente do baseline: fail")
check(c["opsWithin"]["status"] == "pass",
      "ops sintéticas +1 dentro de 10%: pass")
reg = m["regression"]
check(reg["total"] == 3 and reg["passed"] == 2 and
      reg["failed"] == 1 and not reg["pass"],
      f"suíte de regressão resume 2 pass / 1 fail: "
      f"{reg['passed']}/{reg['warned']}/{reg['failed']}")

print("== Avaliação de orçamento ==")
b = m["budgetEval"]
check(b["atCap"]["pass"] and b["atCap"]["pressure"] == 1,
      "exatamente no teto: passa, pressão = 1")
for key in ["overDraws", "overTriangles", "overLabels",
            "overAgents", "overOps", "declaredSliceTooBig"]:
    check(not b[key]["pass"] and b[key]["status"] == "fail",
          f"estouro reprova: {key}")
check(b["pressureHalf"] == 0.5, "pressão a meio teto = 0,5")
check(b["declaredSliceTooBig"]["declaredSliceMs"] == 30,
      "fatias declaradas somadas em ms (20+10=30), sem inventar tempo")

print("== Matriz de viewports ==")
for label, matrix in [("sem safe-area", m["matrixPlain"]),
                      ("safe-area 24px", m["matrixSafe"])]:
    check(len(matrix) == 10, f"matriz com 10 viewports ({label})")
    for row in matrix:
        check(row["layout"]["fits"] and row["status"] != "fail",
              f"{row['name']} ({label}): HUD cabe, sem overflow")
        check(row["touchTargetsOk"],
              f"{row['name']} ({label}): alvo de toque ≥48px ou desktop")
        check(row["overlaps"] == [],
              f"{row['name']} ({label}): peças do HUD sem sobreposição")

print("== Overflow / sobreposição ==")
overflow = {row["id"]: row for row in m["overflow"]}
check(overflow["dentro"]["status"] == "pass", "retângulo dentro: pass")
check(overflow["fora-direita"]["overflowPx"] == 60,
      "fora à direita: 60px de overflow medidos")
check(overflow["fora-baixo"]["status"] == "fail",
      "fora embaixo: fail")
check(overflow["na-safe-area"]["overflowPx"] == 20,
      "invadindo safe-area de 24px: 20px de overflow")
check(overflow["vazio"]["status"] == "warn",
      "retângulo sem área: warn")
check(len(m["overlaps"]) == 1 and m["overlaps"][0]["a"] == "a" and
      m["overlaps"][0]["areaPx"] == 2500,
      f"só o par a×b sobrepõe (2500px²); encostar não conta: "
      f"{m['overlaps']}")

print("== Contraste WCAG ==")
k = m["contrast"]
check(k["blackWhite"] == 21, "preto × branco = 21:1")
check(k["sameColor"] == 1, "mesma cor = 1:1")
check(k["shortHex"] == 21, "hex curto #000/#fff = 21:1")
check(k["symmetric"], "contraste simétrico fg/bg")
check(k["parseShort"] == {"r": 255, "g": 136, "b": 0},
      "#f80 expande p/ rgb(255,136,0)")
check(k["parseInvalid"] is None, "cor inválida devolve null")
for row in k["defaults"]:
    check(row["status"] == "pass" and row["ratio"] >= 4.5,
          f"par padrão {row['id']}: {row['ratio']}:1 ≥ 4,5:1")
check(k["weak"][0]["status"] == "fail",
      "cinza sobre cinza reprova no piso 4,5:1")
check(k["weakLarge"][0]["status"] == "pass" and
      k["weakLarge"][0]["required"] == 3,
      "texto grande usa piso 3:1")
check(k["invalid"][0]["status"] == "fail" and
      k["invalid"][0]["ratio"] is None,
      "cor inválida no par: fail sem inventar razão")

print("== Validação / avaliação completa / isolamento ==")
for issue in ["draws-invalido", "rotulo-duplicado:x", "rotulo-sem-id",
              "hud-tamanho-negativo:h", "contagem-invalida:predios"]:
    check(issue in m["issues"], f"problema estrutural detectado: {issue}")
ev = m["evaluations"]
check(ev["goodPass"] and ev["goodStatus"] in ("pass", "warn"),
      f"cena boa passa ({ev['goodStatus']})")
check(not ev["badPass"] and ev["badStatus"] == "fail",
      "cena estourada reprova")
check(ev["badHudOverflow"] == "fail", "HUD fora da tela reprova")
check(ev["badLabelOverlaps"] == 1, "rótulos sobrepostos detectados")
report = "\n".join(ev["report"])
check("ms declarados" in report and "não medição" in report,
      "relatório rotula ms como declarados, não medição")
check("operações sintéticas contadas" in report,
      "relatório mostra contagem de operações sintéticas")
for banned in ["import ", "require(", "fetch(", "localStorage",
               "sessionStorage", "XMLHttpRequest", "document.",
               "window.", 'from "three"']:
    check(banned not in source,
          f"módulo isolado/puro: sem {banned.strip()}")
check("fps" not in source.lower(),
      "nenhum número de quadros por segundo no módulo")

print(f"\n{checks} checagens, {len(fails)} falhas")
if fails:
    print("FALHAS:", fails)
    sys.exit(1)
print("OK")
