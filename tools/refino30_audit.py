#!/usr/bin/env python3
"""Auditoria do Refino 30: baseline sintética + checklist de prova."""
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]
ENTRY = """
import * as r from "__ROOT__/src/refino30.ts";
const baselines = r.evaluateAllBaselines30();
const spawn = r.BASELINE_CASES30[0];
const same = r.compareToBaseline30(spawn.id, spawn.input);
const drift = r.compareToBaseline30(spawn.id, {
  ...spawn.input, draws: spawn.input.draws + 500,
  triangles: spawn.input.triangles + 1500000,
});
const unknown = r.compareToBaseline30("inexistente", spawn.input);
console.log(JSON.stringify({
  baselines: baselines.map((item) => ({
    id: item.id, signature: item.signature,
    expectedSignature: item.expectedSignature,
    signatureMatches: item.signatureMatches, status: item.status,
    pressure: item.evaluation.budget.pressure, note: item.note,
  })),
  same: {status: same.status, identical: same.identical},
  drift: {status: drift.status, identical: drift.identical},
  unknown,
  checklistA56: r.proofChecklist30("a56"),
  checklistDesktop: r.proofChecklist30("desktop"),
  templateA56: r.proofReportTemplate30("a56"),
  formatted: r.formatProofChecklist30("a56"),
}));
""".replace("__ROOT__", str(ROOT))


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
        ["node", str(bundle)],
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


check(len(m.baselines) == 7,
      "sete casos de baseline estrutural/visual sintética")
check(all(item.signatureMatches and item.signature == item.expectedSignature
          for item in m.baselines),
      "assinaturas determinísticas conferem com o baseline gravado")
check(all(item.status == "pass" for item in m.baselines),
      "todos os casos passam no orçamento sintético declarado")
check(all(0 < item.pressure < 0.9 for item in m.baselines),
      "pressão sintética abaixo do teto em todos os casos")
check(all("não é screenshot" in item.note for item in m.baselines),
      "baseline declara que não é screenshot/pixel real")
check(m.same.identical and m.same.status == "pass",
      "cena igual ao baseline compara idêntica")
check(not m.drift.identical and m.drift.status == "fail",
      "deriva grande de draws/triângulos reprova na comparação")
check(m.unknown is None, "caso desconhecido não inventa baseline")
check(len(m.checklistA56) >= 10 and len(m.checklistDesktop) >= 10,
      "checklists A56 e desktop cobrem as cenas principais")
ids_a56 = {item.id for item in m.checklistA56}
ids_desktop = {item.id for item in m.checklistDesktop}
check("a56-retrato-paisagem" in ids_a56 and
      "a56-retrato-paisagem" not in ids_desktop,
      "item retrato/paisagem só no checklist A56")
check("desktop-janela" in ids_desktop and
      "desktop-janela" not in ids_a56,
      "item janela/teclado só no checklist desktop")
check(all("FPS" in item.evidence or "Screenshot" in item.evidence
          for item in m.checklistA56),
      "cada item pede evidência visual ou leitura FPS")
check(any(item.id == "chuva-vento" for item in m.checklistA56) and
      any(item.id == "rota-pe-carro" for item in m.checklistA56) and
      any(item.id == "interior-fila" for item in m.checklistA56),
      "checklist cobre chuva/vidro, rota e interior/fila dos Refinos 28/29")
check(m.templateA56.previewUrl is None and m.templateA56.commit is None and
      m.templateA56.fps.pe is None and m.templateA56.fps.heapMb is None,
      "modelo de prova nasce vazio, sem FPS/heap inventados")
check(all(item.status == "pendente" and item.evidence is None
          for item in m.templateA56.items),
      "itens de prova nascem pendentes até medição real")
check("Medidor FPS" in m.formatted and "deixar vazio" in m.formatted,
      "checklist formatado manda ler medidor e não estimar")

main = (ROOT / "src/main.ts").read_text()
index = (ROOT / "index.html").read_text()
check("evaluateAllBaselines30" in main and "refino30" in main and
      "proofReportTemplate30" in main,
      "runtime expõe baseline/checklist em stats")
check("proof-checklist30" in index and "Checklist de prova" in index,
      "painel tem botão do checklist de prova A56/desktop")

print(f"\n{checks} checagens, {len(fails)} falhas")
sys.exit(1 if fails else 0)
