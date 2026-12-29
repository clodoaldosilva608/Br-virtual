#!/usr/bin/env python3
"""Auditoria Refino 21: preparação de presença comercial/serviço.

Prova com o código embarcado (esbuild+Node): escada
mapeado→presença→conectado→experiência só como modelo local,
aceite registrado como pré-condição dura (integração/conteúdo
recusados sem ele, em todas as combinações booleanas), demonstração
local desligada por padrão e separada do aceite (ligar não muda
estado/faltas, sem rede/storage/draw), prévia do que falta por tipo,
fala do balcão coerente demo desligada/ligada sem
catálogo/preço/pedido/protocolo/agendamento reais, painel que cabe
nas larguras representativas e contagem real de POIs do eixo por
tipo de presença. Nenhuma loja/órgão/catálogo é inventado.
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
src = {name: (ROOT / "src" / name).read_text(encoding="utf-8")
       for name in ["main.ts", "style.css", "presence21.ts"]}
index = (ROOT / "index.html").read_text(encoding="utf-8")
fails = []


def check(cond, msg):
    print(("OK  " if cond else "FAIL"), msg)
    if not cond:
        fails.append(msg)


ENTRY = r"""
import fs from "node:fs";
const root = process.argv[2];
const w = JSON.parse(fs.readFileSync(
  root + "/public/data/recife-eixo-encruzilhada-arruda.json", "utf8"));
const p21 = await import("./src/presence21.ts");
const urban = await import("./src/urban-core.ts");
const out = { caps: p21.REFINO21_CAPS, stages: p21.PRESENCE_STAGES21 };

// Eixo real: cada POI mapeado nasce sem aceite e com demo desligada.
out.eixo = { pois: w.pois.length, byKind: {}, demoOn: 0,
  notMapeado: 0, missingNot3: 0 };
for (const poi of w.pois) {
  const kind = p21.presenceKindForGroup21(poi.group);
  out.eixo.byKind[kind] = (out.eixo.byKind[kind] ?? 0) + 1;
  const p = p21.initialPresence21(kind, false);
  if (p.localDemoEnabled) out.eixo.demoOn++;
  if (p21.presenceStage21(p) !== "mapeado") out.eixo.notMapeado++;
  if (p21.missingForActivation21(p).length !== 3) out.eixo.missingNot3++;
}

// Exaustivo: conectado/experiência exigem aceite+integração
// (+conteúdo); demo local nunca promove estado.
out.exhaustive = { combos: 0, violations: 0, demoPromotions: 0 };
for (const consent of [false, true])
for (const integration of [false, true])
for (const content of [false, true])
for (const suspended of [false, true])
for (const demo of [false, true])
for (const point of [false, true]) {
  const p = { kind: "comercio", hasPresencePoint: point,
    consentRecorded: consent, integrationAuthorized: integration,
    contentProvided: content, suspended, localDemoEnabled: demo };
  const stage = p21.presenceStage21(p);
  out.exhaustive.combos++;
  if ((stage === "conectado" || stage === "experiencia") &&
      !(consent && integration && !suspended)) {
    out.exhaustive.violations++;
  }
  if (stage === "experiencia" && !content) out.exhaustive.violations++;
  const noDemo = p21.presenceStage21({ ...p, localDemoEnabled: false });
  if (demo && stage !== noDemo) out.exhaustive.demoPromotions++;
  if (p21.missingForActivation21(p).length > 3) {
    out.exhaustive.violations++;
  }
}

// Transições por tipo: trava dura + caminho completo só com
// evidência externa referenciada (referência não é guardada).
out.flows = {};
for (const kind of ["comercio", "servico", "reparticao", "cultura"]) {
  let p = p21.initialPresence21(kind, true);
  const log = {};
  log.stage0 = p21.presenceStage21(p);
  log.missing0 = p21.missingForActivation21(p).map((m) => m.id);
  log.integrationNoConsent = p21.transitionPresence21(p,
    { type: "autorizar-integracao", evidenceRef: "ext-1234" }).accepted;
  log.contentNoConsent = p21.transitionPresence21(p,
    { type: "fornecer-conteudo", evidenceRef: "ext-1234" }).accepted;
  log.consentNoEvidence = p21.transitionPresence21(p,
    { type: "registrar-aceite", evidenceRef: " " }).accepted;
  // Demo ligada não muda estado, faltas nem consentimento.
  const demo = p21.transitionPresence21(p,
    { type: "ligar-demo-local" }).presence;
  log.demoStage = p21.presenceStage21(demo);
  log.demoMissing = p21.missingForActivation21(demo).map((m) => m.id);
  log.demoConsent = demo.consentRecorded;
  log.msgOff = p21.counterMessage21(p, "protocolo");
  log.msgOn = p21.counterMessage21(demo, "protocolo");
  log.msgOnFlow = p21.counterMessage21(demo, "agendamento");
  // Caminho completo (modelo): aceite → integração → conteúdo.
  p = p21.transitionPresence21(p,
    { type: "registrar-aceite", evidenceRef: "ext-aceite" }).presence;
  log.stageConsent = p21.presenceStage21(p);
  p = p21.transitionPresence21(p,
    { type: "autorizar-integracao", evidenceRef: "ext-integ" }).presence;
  log.stageConnected = p21.presenceStage21(p);
  p = p21.transitionPresence21(p,
    { type: "fornecer-conteudo", evidenceRef: "ext-conteudo" }).presence;
  log.stageExperience = p21.presenceStage21(p);
  log.missingFull = p21.missingForActivation21(p).length;
  log.msgFull = p21.counterMessage21(p);
  log.evidenceStored = JSON.stringify(p).includes("ext-");
  const suspended = p21.transitionPresence21(p,
    { type: "suspender" }).presence;
  log.stageSuspended = p21.presenceStage21(suspended);
  log.missingSuspended =
    p21.missingForActivation21(suspended).map((m) => m.id);
  const revoked = p21.transitionPresence21(
    { ...p, localDemoEnabled: true }, { type: "revogar-aceite" }).presence;
  log.revoked = { stage: p21.presenceStage21(revoked),
    demo: revoked.localDemoEnabled, consent: revoked.consentRecorded };
  log.preview = p21.presencePreview21(
    p21.initialPresence21(kind, true));
  out.flows[kind] = log;
}

// Legado (Refino 16/19) não promove sem integração do modelo novo.
{
  let legacy = urban.initialPresence("comercio");
  legacy = urban.transitionPresence(legacy, "solicitar-aceite");
  legacy = urban.transitionPresence(legacy, "registrar-aceite");
  const adapted = p21.presence21FromLegacy(legacy, true);
  out.legacy = { stage: p21.presenceStage21(adapted),
    demo: adapted.localDemoEnabled,
    missing: p21.missingForActivation21(adapted).map((m) => m.id) };
}

out.layouts = [[320, 640], [360, 740], [390, 844], [540, 960],
  [760, 1024], [844, 390], [1024, 768], [1280, 800], [1920, 959]]
  .map(([vw, vh]) => ({ vw, vh,
    plain: p21.panelLayout21(vw, vh),
    safe: p21.panelLayout21(vw, vh, 24, 24, 24, 24) }));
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
print("== Eixo real / estados ==")
print(m["eixo"], m["caps"])
check([s["id"] for s in m["stages"]] ==
      ["mapeado", "presenca", "conectado", "experiencia"],
      "escada mapeado→presença→conectado→experiência")
check(m["eixo"]["demoOn"] == 0 and m["eixo"]["notMapeado"] == 0 and
      m["eixo"]["missingNot3"] == 0,
      f"{m['eixo']['pois']} POIs do eixo nascem mapeados, demo "
      "desligada, 3 faltas (aceite/integração/conteúdo)")
check(sum(m["eixo"]["byKind"].values()) == m["eixo"]["pois"],
      f"POIs por tipo de presença: {m['eixo']['byKind']}")
check(m["caps"]["draws"] == 0 and m["caps"]["networkRequests"] == 0
      and m["caps"]["storedRecords"] == 0
      and m["caps"]["touchTargetPx"] >= 48,
      "custo A56 declarado: 0 draw, 0 rede, 0 registro, alvo ≥48px")

print("== Trava dura (exaustivo) ==")
print(m["exhaustive"])
check(m["exhaustive"]["violations"] == 0 and
      m["exhaustive"]["demoPromotions"] == 0,
      f"{m['exhaustive']['combos']} combinações: conectado/"
      "experiência só com aceite+integração(+conteúdo), demo "
      "nunca promove")

print("== Fluxos por tipo ==")
for kind, log in m["flows"].items():
    print(kind, log["stage0"], "→", log["stageConsent"], "→",
          log["stageConnected"], "→", log["stageExperience"],
          "| faltas", log["missing0"])
    check(log["stage0"] == "presenca" and
          log["missing0"] == ["aceite", "integracao", "conteudo"],
          f"{kind}: presença genérica com prévia ordenada do que falta")
    check(not log["integrationNoConsent"] and
          not log["contentNoConsent"] and not log["consentNoEvidence"],
          f"{kind}: integração/conteúdo recusados sem aceite; "
          "aceite sem evidência externa recusado")
    check(log["demoStage"] == "presenca" and
          log["demoMissing"] == log["missing0"] and
          not log["demoConsent"],
          f"{kind}: demo ligada não é aceite nem muda estado/faltas")
    check(log["stageConsent"] == "presenca" and
          log["stageConnected"] == "conectado" and
          log["stageExperience"] == "experiencia" and
          log["missingFull"] == 0 and not log["evidenceStored"],
          f"{kind}: aceite sozinho não conecta; +integração conecta; "
          "+conteúdo vira experiência; evidência não é guardada")
    check(log["stageSuspended"] == "presenca" and
          log["missingSuspended"] == ["suspensao"] and
          log["revoked"] == {"stage": "presenca", "demo": False,
                             "consent": False},
          f"{kind}: suspender/revogar derrubam p/ presença, demo off")
    check("desligada" in log["msgOff"] and
          "Demonstração local" in log["msgOn"] and
          "não é aceite" in log["msgOn"] and
          "R$" not in log["msgOn"] and "R$" not in log["msgOff"],
          f"{kind}: balcão coerente demo off/on, rótulo honesto, "
          "sem preço")
    check("nenhuma" in log["msgFull"] and
          "transação é executada" in log["msgFull"],
          f"{kind}: mesmo no modelo completo, nenhuma transação "
          "real é simulada como real")
check("Nada é protocolado" in m["flows"]["reparticao"]["msgOn"] and
      "Nenhum horário real" in m["flows"]["reparticao"]["msgOnFlow"],
      "repartição demo: sem protocolo/agendamento reais")
check(m["legacy"]["stage"] == "presenca" and
      m["legacy"]["missing"] == ["integracao", "conteudo"] and
      not m["legacy"]["demo"],
      f"legado 16/19 adaptado sem promover: {m['legacy']}")

print("== Painel sem corte ==")
for row in m["layouts"]:
    print(row["vw"], "x", row["vh"], row["plain"], "safe", row["safe"])
    check(row["plain"]["fits"] and row["safe"]["fits"] and
          row["plain"]["touchTargetPx"] >= 48,
          f"painel cabe em {row['vw']}x{row['vh']} (com/sem safe-area)")

print("== Integração/regressão ==")
for token in ["presence21", "counterMessage21", "panelLayout21",
              "renderPresence21", "presencePreview21", "refino21",
              "demonstração local desligada", "Balcão"]:
    check(token in src["main.ts"], f"main integra: {token}")
for token in ['id="presence21"', 'aria-pressed="false"',
              "Demonstração local: desligada",
              "O que falta para ativar de verdade",
              "não é aceite, não conecta"]:
    check(token in index, f"index integra: {token}")
for token in ["--r21-panel-w", "--r21-panel-maxh",
              "#presence21-demo", "min-height: 48px",
              "aria-pressed"]:
    check(token in src["style.css"], f"style integra: {token}")
for banned in ["fetch(", "localStorage", "sessionStorage",
               "XMLHttpRequest", "sendBeacon"]:
    check(banned not in src["presence21.ts"],
          f"modelo local sem rede/storage: sem {banned}")
handler = src["main.ts"].split("presence21Demo.addEventListener")[1]
handler = handler.split("point-close")[0]
for banned in ["fetch(", "localStorage", "sessionStorage"]:
    check(banned not in handler,
          f"toggle da demo sem rede/storage: sem {banned}")
check("registrar-aceite" not in src["main.ts"] and
      "autorizar-integracao" not in src["main.ts"],
      "painel nunca registra aceite/integração (só alterna a demo)")
for token in ["buildHistoric19", "PerfMeter", "presenceMessage",
              "SceneBudgetGovernor", "stepCharacter"]:
    check(token in src["main.ts"], f"preservado: {token}")

if fails:
    print("FALHAS:", fails)
    sys.exit(1)
print("OK")
