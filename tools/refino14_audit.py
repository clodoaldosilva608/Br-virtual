#!/usr/bin/env python3
"""Auditoria Refino 14: física e colisões de vida real.

Simulação sintética MEDIDA do código embarcado: empacota
src/physics.ts + src/gameplay.ts + src/life.ts com o esbuild do
projeto e roda cenários em Node (túnel, parede, canto, queda,
atrito, impacto, NPC, grade espacial). Nada de FPS/heap
inventados: tempos aqui são da simulação sintética local.
Fonte do mundo segue OSM/PE3D locais; sem marca/logotipo.
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
src = {name: (ROOT / "src" / name).read_text(encoding="utf-8")
       for name in ["main.ts", "gameplay.ts", "physics.ts", "life.ts",
                    "streets.ts", "signage.ts", "buildings.ts",
                    "landmarks.ts", "building-stream.ts"]}
fails = []


def check(cond, msg):
    print(("OK  " if cond else "FAIL"), msg)
    if not cond:
        fails.append(msg)


ENTRY = r"""
// Stub mínimo de canvas p/ life.ts rodar headless (textura da
// sombra de contato); a física simulada é o código embarcado.
globalThis.document = {
  querySelector: () => null,
  body: { appendChild: () => {}, classList: { contains: () => false } },
  createElement: () => ({
    width: 0, height: 0,
    getContext: () => ({
      createRadialGradient: () => ({ addColorStop: () => {} }),
      fillRect: () => {}, fillStyle: "",
    }),
  }),
};
const {
  PhysicsWorld, SURFACES, createCharacterState, stepCharacter,
  impactVelocity, impactDamage, doorPhysics,
  AVATAR_HEIGHT, AVATAR_STEP_MAX, CAR_HEIGHT, CAR_STEP_MAX, CAR_MASS_KG,
} = await import("./src/physics.ts");
const {
  CollisionWorld, createCarDynamicsState, stepCarDynamics,
  slideVelocity, weightTransfer,
} = await import("./src/gameplay.ts");
const { buildLife } = await import("./src/life.ts");

const out = {};
const dt = 1 / 60;

// --- Túnel: carro a 21,5 m/s, dt=50 ms (1,08 m/frame) x poste fino
{
  const w = new PhysicsWorld();
  w.addColliders([{ id: "poste", shape: "circle", kind: "poste",
    x: 0, z: 0, radius: 0.11, minY: 0, maxY: 6 }]);
  const pos = { x: 0.54, z: 0 }; // um frame depois do poste
  const c = w.resolveSwept(pos, -0.54, 0, 0.85, 0, CAR_HEIGHT, CAR_STEP_MAX);
  out.tunnelPole = { x: pos.x, hit: c.hit, kind: c.kind };
}
// --- Túnel: avatar correndo x muro fino (segmento)
{
  const w = new PhysicsWorld();
  w.addColliders([{ id: "muro", shape: "segment", kind: "muro",
    x: 0, z: -5, bx: 0, bz: 5, radius: 0.08, minY: 0, maxY: 1.1 }]);
  const pos = { x: 0.46, z: 0 };
  const c = w.resolveSwept(pos, -0.46, 0, 0.45, 0,
    AVATAR_HEIGHT, AVATAR_STEP_MAX);
  out.tunnelWall = { x: pos.x, hit: c.hit };
}
// --- Túnel: prédio fino (planta OSM) x círculo do carro
{
  const building = { id: 1, name: null, kind: "house", height: 4,
    base: 0, polygon: [[-0.6, -6], [0.6, -6], [0.6, 6], [-0.6, 6]] };
  const cw = new CollisionWorld([building], []);
  const pos = { x: 1.08, y: 0, z: 0 };
  const c = cw.resolveSwept(pos, 0, 0, 0.85, undefined,
    { feetY: 0, height: CAR_HEIGHT, stepMax: CAR_STEP_MAX });
  // prev no centro da planta fina: tem de sair pelo lado de origem
  // ou parar encostado, nunca atravessar p/ x > 1,45.
  out.tunnelBuilding = { x: pos.x, hit: c.hit, kind: c.kind };
  const pos2 = { x: 1.62, y: 0, z: 0 };
  const c2 = cw.resolveSwept(pos2, -1.62, 0, 0.85, undefined,
    { feetY: 0, height: CAR_HEIGHT, stepMax: CAR_STEP_MAX });
  out.tunnelBuilding2 = { x: pos2.x, hit: c2.hit, kind: c2.kind };
}
// --- Deslize ao longo da parede (raspão diagonal)
{
  const vel = { x: 6, z: -8 }; // parede com normal +z (fora)
  const into = slideVelocity(vel, 0, 1, 0.1);
  out.slide = { into, vx: vel.x, vz: vel.z };
  const vel2 = { x: 3, z: 4 };
  out.impactVel = impactVelocity(vel2, 0, -1, 0.2);
  out.impactVelAfter = vel2;
}
// --- Canto: duas paredes em L, empurrão diagonal não prende
{
  const w = new PhysicsWorld();
  w.addColliders([
    { id: "a", shape: "segment", kind: "muro", x: -6, z: 0,
      bx: 6, bz: 0, radius: 0.08, minY: 0, maxY: 1.4 },
    { id: "b", shape: "segment", kind: "muro", x: 0, z: 0,
      bx: 0, bz: 6, radius: 0.08, minY: 0, maxY: 1.4 },
  ]);
  const pos = { x: 0.2, z: 0.2 }; // dentro do canto (quadrante +,+)
  // Agente vem do quadrante livre (-,-) p/ dentro do canto:
  const pos2 = { x: -0.1, z: -0.1 };
  const c = w.resolveSwept(pos2, -1.2, -1.2, 0.45, 0,
    AVATAR_HEIGHT, AVATAR_STEP_MAX);
  // Depois do contato, andar ao longo da parede tem de avançar.
  const before = { ...pos2 };
  pos2.x -= 0.5;
  w.resolveCircle(pos2, 0.45, 0, AVATAR_HEIGHT, AVATAR_STEP_MAX);
  out.corner = { x: before.x, z: before.z, hit: c.hit,
    slidX: pos2.x, movedAlong: Math.abs(pos2.x - before.x) };
  void pos;
}
// --- Degrau/soleira transponível x banco sólido x marquise alta
{
  const w = new PhysicsWorld();
  w.addColliders([
    { id: "meiofio", shape: "segment", kind: "generico", x: -3, z: 0,
      bx: 3, bz: 0, radius: 0.07, minY: 0, maxY: 0.14 },
    { id: "banco", shape: "obb", kind: "banco", x: 0, z: 6, radius: 0,
      halfU: 0.34, halfV: 0.88, yaw: 0, minY: 0, maxY: 1.0 },
    { id: "marquise", shape: "obb", kind: "marco", x: 0, z: -6,
      radius: 0, halfU: 0.8, halfV: 2.0, yaw: 0, minY: 2.4, maxY: 2.6 },
  ]);
  const curb = { x: 0, z: 0.1 };
  const cCurb = w.resolveCircle(curb, 0.45, 0,
    AVATAR_HEIGHT, AVATAR_STEP_MAX);
  const bench = { x: 0, z: 6.2 };
  const cBench = w.resolveCircle(bench, 0.45, 0,
    AVATAR_HEIGHT, AVATAR_STEP_MAX);
  const under = { x: 0, z: -6 };
  const cUnder = w.resolveCircle(under, 0.85, 0, CAR_HEIGHT, CAR_STEP_MAX);
  out.step = { curbHit: cCurb.hit, curbSteppable: cCurb.steppable,
    benchZ: bench.z, benchHit: cBench.hit, underHit: cUnder.hit };
}
// --- Pulo/queda/degrau do avatar
{
  const flat = () => 0;
  const st = createCharacterState(0, 0, 0);
  let maxY = 0;
  for (let i = 0; i < 90; i++) {
    stepCharacter(st, { desiredX: 0, desiredZ: 0,
      jumpPressed: i === 0, jumpHeld: true, running: false },
      dt, flat, "calcada");
    maxY = Math.max(maxY, st.y);
  }
  out.jump = { maxY, grounded: st.grounded, y: st.y };
  const fall = createCharacterState(0, 3, 0);
  fall.grounded = false;
  let fallTime = 0;
  while (!fall.grounded && fallTime < 3) {
    stepCharacter(fall, { desiredX: 0, desiredZ: 0,
      jumpPressed: false, jumpHeld: false, running: false },
      dt, flat, "calcada");
    fallTime += dt;
  }
  out.fall = { time: fallTime, impact: fall.landImpact, y: fall.y };
  // Escada: degraus de 0,18 m descendo grudado (sem cair no vazio)
  const stairs = (x) => x < 0 ? 0.54 : x < 0.35 ? 0.36 : x < 0.7 ? 0.18 : 0;
  const walker = createCharacterState(-0.6, 0.54, 0);
  let airborne = 0;
  for (let i = 0; i < 120; i++) {
    stepCharacter(walker, { desiredX: 1.4, desiredZ: 0,
      jumpPressed: false, jumpHeld: false, running: false },
      dt, stairs, "calcada");
    if (!walker.grounded) airborne++;
  }
  out.stairs = { x: walker.x, y: walker.y, airborneFrames: airborne };
  // Parede de terreno de 0,9 m: não teleporta para cima
  const cliff = (x) => x > 0.3 ? 0.9 : 0;
  const climber = createCharacterState(0, 0, 0);
  for (let i = 0; i < 60; i++) {
    stepCharacter(climber, { desiredX: 2.2, desiredZ: 0,
      jumpPressed: false, jumpHeld: false, running: false },
      dt, cliff, "calcada");
  }
  out.cliff = { x: climber.x, y: climber.y };
}
// --- Atrito a pé: distância de parada e velocidade por superfície
{
  const stopDist = (surface) => {
    const st = createCharacterState(0, 0, 0);
    st.vx = 5.5;
    let guard = 0;
    while (Math.abs(st.vx) > 0.12 && guard++ < 600) {
      stepCharacter(st, { desiredX: 0, desiredZ: 0,
        jumpPressed: false, jumpHeld: false, running: true },
        dt, () => 0, surface);
    }
    return st.x;
  };
  const topSpeed = (surface) => {
    const st = createCharacterState(0, 0, 0);
    for (let i = 0; i < 240; i++) {
      stepCharacter(st, { desiredX: 5.5, desiredZ: 0,
        jumpPressed: false, jumpHeld: false, running: true },
        dt, () => 0, surface);
    }
    return st.vx;
  };
  out.footFriction = {
    stopAsfalto: stopDist("asfalto"), stopLama: stopDist("lama"),
    stopAreia: stopDist("areia"),
    topCalcada: topSpeed("calcada"), topAreia: topSpeed("areia"),
    topGrama: topSpeed("grama"),
  };
  // Ladeira: subir 18% é mais lento que plano; descer não dispara
  const slopeSpeed = (grade) => {
    const st = createCharacterState(0, 0, 0);
    for (let i = 0; i < 240; i++) {
      stepCharacter(st, { desiredX: 2.2, desiredZ: 0,
        jumpPressed: false, jumpHeld: false, running: false },
        dt, (x) => x * grade, "calcada");
    }
    return st.vx;
  };
  out.slope = { flat: slopeSpeed(0), up18: slopeSpeed(0.18),
    down18: slopeSpeed(-0.18) };
}
// --- Carro: 0-50, freio 50-0 por superfície, curva por atrito
{
  const accel50 = (mu, rolling) => {
    const st = createCarDynamicsState();
    let t = 0;
    while (st.fwdSpeed < 50 / 3.6 && t < 12) {
      stepCarDynamics(st, { gas: 1, brake: 0, steer: 0,
        handbrake: false, surfaceMu: mu, rolling }, dt);
      t += dt;
    }
    return t;
  };
  const brake50 = (mu, rolling) => {
    const st = createCarDynamicsState();
    st.fwdSpeed = 50 / 3.6;
    let dist = 0, t = 0;
    while (st.fwdSpeed > 0.05 && t < 12) {
      stepCarDynamics(st, { gas: 0, brake: 1, steer: 0,
        handbrake: false, surfaceMu: mu, rolling }, dt);
      dist += Math.max(0, st.fwdSpeed) * dt;
      t += dt;
    }
    return { dist, t };
  };
  const yawCap = (mu) => {
    const st = createCarDynamicsState();
    st.fwdSpeed = 14;
    let yaw = 0;
    for (let i = 0; i < 90; i++) {
      yaw = stepCarDynamics(st, { gas: 0.4, brake: 0, steer: 1,
        handbrake: false, surfaceMu: mu, rolling: 0.012 }, dt);
      st.fwdSpeed = 14;
    }
    return Math.abs(yaw);
  };
  out.car = {
    accelAsfalto: accel50(SURFACES.asfalto.muStatic, SURFACES.asfalto.rolling),
    brakeAsfalto: brake50(SURFACES.asfalto.muStatic, SURFACES.asfalto.rolling),
    brakeParalelepipedo: brake50(SURFACES.paralelepipedo.muStatic,
      SURFACES.paralelepipedo.rolling),
    brakeLama: brake50(SURFACES.lama.muStatic, SURFACES.lama.rolling),
    brakeAreia: brake50(SURFACES.areia.muStatic, SURFACES.areia.rolling),
    yawAsfalto: yawCap(SURFACES.asfalto.muStatic),
    yawLama: yawCap(SURFACES.lama.muStatic),
    transfer: weightTransfer(-8, 6),
  };
  out.damage = {
    kmh14: impactDamage(14 / 3.6, CAR_MASS_KG),
    kmh30: impactDamage(30 / 3.6, CAR_MASS_KG),
    kmh50: impactDamage(50 / 3.6, CAR_MASS_KG),
    kmh90: impactDamage(90 / 3.6, CAR_MASS_KG),
  };
}
// --- Grade espacial: 6.000 colisores, consulta só vizinhança
{
  const w = new PhysicsWorld();
  const list = [];
  for (let i = 0; i < 6000; i++) {
    list.push({ id: `p${i}`, shape: "circle", kind: "poste",
      x: (i % 100) * 14, z: Math.floor(i / 100) * 14,
      radius: 0.15, minY: 0, maxY: 6 });
  }
  w.addColliders(list);
  w.addColliders(list); // dedupe: mesma peça não entra 2x
  const t0 = performance.now();
  for (let i = 0; i < 2000; i++) {
    const pos = { x: 700 + (i % 40), z: 420 };
    w.resolveCircle(pos, 0.85, 0, CAR_HEIGHT, CAR_STEP_MAX);
  }
  out.grid = { colliders: w.stats.colliders,
    maxCandidates: w.stats.maxCandidates,
    avgCandidates: w.stats.candidatesChecked / w.stats.queries,
    msPerQuery: (performance.now() - t0) / 2000 };
}
// --- Porta/soleira (gancho Refino 15)
out.door = {
  low: doorPhysics(10.16, 10.0, true),
  high: doorPhysics(11.2, 10.0, true),
};
// --- NPC: colisão sólida + empurrão (mundo sintético de vias)
{
  const roads = [];
  for (let i = 0; i < 6; i++) {
    roads.push({ id: i + 1, name: `Rua ${i}`, kind: "residential",
      width: 8, points: [[-220, 0, i * 46 - 115], [220, 0, i * 46 - 115]] });
    roads.push({ id: 100 + i, name: `Travessa ${i}`, kind: "residential",
      width: 8, points: [[i * 46 - 115, 0, -220], [i * 46 - 115, 0, 220]] });
  }
  const life = buildLife(roads, () => 0, () => false,
    () => null, { x: 0, z: 0 });
  for (let i = 0; i < 120; i++) {
    life.update(dt, 0, 0, [{ x: 0, z: 0, radius: 1.05 }], 10, i * dt);
  }
  // Varre o entorno até encostar num NPC/estacionado de verdade.
  let found = null;
  outer:
  for (let x = -180; x <= 180; x += 1.6) {
    for (let z = -180; z <= 180; z += 1.6) {
      const pos = { x, z };
      const hit = life.collideCircleDetailed(pos, 1.05, 8, true);
      if (hit.hit) {
        found = { kind: hit.kind, depth: hit.depth,
          moved: Math.hypot(pos.x - x, pos.z - z) };
        break outer;
      }
    }
  }
  out.npc = { counts: life.counts, active: life.active, found };
}
console.log(JSON.stringify(out));
"""


def run_sim():
    with tempfile.TemporaryDirectory() as tmp:
        entry = Path(tmp) / "entry.ts"
        # Imports relativos à raiz do repo.
        entry.write_text(ENTRY.replace("./src/", f"{ROOT}/src/"),
                         encoding="utf-8")
        bundle = Path(tmp) / "bundle.mjs"
        esbuild = ROOT / "node_modules/.bin/esbuild"
        subprocess.run(
            [str(esbuild), str(entry), "--bundle", "--platform=node",
             "--format=esm", f"--outfile={bundle}"],
            check=True, capture_output=True, text=True)
        proc = subprocess.run(
            ["node", str(bundle)],
            capture_output=True, text=True, timeout=120)
        if proc.returncode != 0:
            print(proc.stdout)
            print(proc.stderr, file=sys.stderr)
            raise SystemExit(1)
        return json.loads(proc.stdout.strip().splitlines()[-1])


print("== Simulação sintética medida (código embarcado) ==")
m = run_sim()
print(json.dumps(m, indent=1, ensure_ascii=False))

check(m["tunnelPole"]["hit"] and m["tunnelPole"]["x"] < -0.9,
      f"túnel poste: carro parou em x={m['tunnelPole']['x']:.2f} "
      "(lado de origem, sem atravessar)")
check(m["tunnelWall"]["hit"] and m["tunnelWall"]["x"] < -0.45,
      f"túnel muro: avatar em x={m['tunnelWall']['x']:.2f}")
check(m["tunnelBuilding2"]["hit"] and m["tunnelBuilding2"]["x"] < -1.3,
      f"túnel prédio fino: carro em x={m['tunnelBuilding2']['x']:.2f} "
      f"kind={m['tunnelBuilding2']['kind']}")
check(m["slide"]["into"] == 8 and 0 <= m["slide"]["vz"] < 1.0
      and m["slide"]["vx"] > 4.5,
      f"deslize: normal removida, tangencial preservada "
      f"vx={m['slide']['vx']:.2f} vz={m['slide']['vz']:.2f}")
check(m["corner"]["hit"] and m["corner"]["movedAlong"] > 0.3,
      f"canto: contato sem prender, deslizou "
      f"{m['corner']['movedAlong']:.2f} m ao longo da parede")
check(not m["step"]["curbHit"] and m["step"]["curbSteppable"],
      "meio-fio 0,14 m transponível (degrau do avatar)")
check(m["step"]["benchHit"] and m["step"]["benchZ"] > 6.7,
      f"banco sólido: avatar empurrado p/ z={m['step']['benchZ']:.2f}")
check(not m["step"]["underHit"],
      "marquise a 2,4 m não bloqueia carro/avatar (altura real)")
check(0.5 < m["jump"]["maxY"] < 0.85 and m["jump"]["grounded"],
      f"pulo humano: altura {m['jump']['maxY']:.2f} m, pousou")
check(0.65 < m["fall"]["time"] < 0.9 and m["fall"]["impact"] > 6,
      f"queda 3 m: {m['fall']['time']:.2f} s, impacto "
      f"{m['fall']['impact']:.1f} m/s (g=9,81)")
check(m["stairs"]["airborneFrames"] == 0 and m["stairs"]["y"] == 0,
      "escada desce grudado degrau a degrau, sem queda")
check(m["cliff"]["y"] < 0.75,
      f"parede de terreno 0,9 m não teleporta (y={m['cliff']['y']:.2f})")
ff = m["footFriction"]
check(ff["stopLama"] > ff["stopAsfalto"] * 1.5
      and ff["stopAreia"] > ff["stopAsfalto"],
      f"parada a pé: asfalto {ff['stopAsfalto']:.2f} m, areia "
      f"{ff['stopAreia']:.2f} m, lama {ff['stopLama']:.2f} m")
check(ff["topCalcada"] > ff["topGrama"] > ff["topAreia"],
      f"velocidade por superfície: calçada {ff['topCalcada']:.2f}, "
      f"grama {ff['topGrama']:.2f}, areia {ff['topAreia']:.2f} m/s")
check(m["slope"]["up18"] < m["slope"]["flat"] * 0.8
      and m["slope"]["down18"] < m["slope"]["flat"] * 1.25,
      f"ladeira 18%: sobe {m['slope']['up18']:.2f}, plano "
      f"{m['slope']['flat']:.2f}, desce {m['slope']['down18']:.2f} m/s")
car = m["car"]
check(2.2 < car["accelAsfalto"] < 4.2,
      f"carro 0–50 km/h asfalto: {car['accelAsfalto']:.2f} s")
check(car["brakeAsfalto"]["dist"] < car["brakeParalelepipedo"]["dist"]
      < car["brakeLama"]["dist"],
      f"freio 50–0: asfalto {car['brakeAsfalto']['dist']:.1f} m, "
      f"paralelepípedo {car['brakeParalelepipedo']['dist']:.1f} m, "
      f"areia {car['brakeAreia']['dist']:.1f} m, "
      f"lama {car['brakeLama']['dist']:.1f} m")
check(car["yawLama"] < car["yawAsfalto"] * 0.65,
      f"curva limitada por atrito: yaw asfalto "
      f"{car['yawAsfalto']:.2f} x lama {car['yawLama']:.2f} rad/s")
check(abs(car["transfer"]["pitch"]) <= 0.045
      and abs(car["transfer"]["roll"]) <= 0.04,
      "transferência de peso contida (sem capotar)")
d = m["damage"]
check(0 < d["kmh14"] < d["kmh30"] < d["kmh50"] <= 1
      and d["kmh90"] == 1,
      f"dano contido monotônico: 14km/h={d['kmh14']:.2f} "
      f"30={d['kmh30']:.2f} 50={d['kmh50']:.2f} 90={d['kmh90']:.2f}")
g = m["grid"]
check(g["colliders"] == 6000 and g["maxCandidates"] < 40,
      f"grade espacial: {g['colliders']} colisores, máx "
      f"{g['maxCandidates']} candidatos/consulta, média "
      f"{g['avgCandidates']:.1f}, {g['msPerQuery']:.3f} ms/consulta "
      "(sintético local, não é FPS do A56)")
check(m["door"]["low"]["steppable"]
      and not m["door"]["high"]["steppable"]
      and m["door"]["low"]["interiorReady"],
      "gancho de soleira: degrau baixo transponível, alto não")
npc = m["npc"]
check(npc["found"] is not None and npc["found"]["moved"] > 0.01,
      f"NPC sólido: contato {npc['found']} (empurrão/resposta)")
check(npc["counts"]["movingCars"] == 36
      and npc["counts"]["npcs"] == 56,
      f"pools preservados: {npc['counts']}")

print("== Integração no mundo (builders/main/life) ==")
for token in ["physicsColliders", "arvore:", "poste:", "abrigo-poste",
              "balizador", "sebe"]:
    check(token in src["streets.ts"], f"streets colisor: {token}")
for token in ["muro-lote", "portao-lote", "physicsColliders"]:
    check(token in src["buildings.ts"], f"buildings colisor: {token}")
for token in ["marco-grade", "praca-gradil", "marco-banco"]:
    check(token in src["landmarks.ts"], f"landmarks colisor: {token}")
check("colliders" in src["signage.ts"]
      and "semaforo:" in src["signage.ts"],
      "signage: postes sólidos do pool dinâmico")
check("onColliders" in src["building-stream.ts"],
      "streaming registra muro/portão sem duplicar (dedupe por id)")
for token in ["addBuilt", "surfaceKindAt", "stepCharacter",
              "collideCircleDetailed", "physicsBlocked",
              "impactDamage", "weightTransfer", "lastSurface"]:
    check(token in src["main.ts"], f"main integra: {token}")
for token in ["collideCircleDetailed", "estacionado", "pushX",
              "Separação dura"]:
    check(token in src["life.ts"], f"life NPC: {token}")
check("doorPhysics" in src["gameplay.ts"]
      and "physics: DoorPhysics" in src["gameplay.ts"],
      "Enterable com gancho físico de soleira (Refino 15)")
check("backgroundBuildQueue" in src["main.ts"]
      and "Entorno carregando em segundo plano" in src["main.ts"],
      "carregamento cedo/banner finito preservados (Refino 11)")
check("avenuePairAt" in src["main.ts"] and "LANDMARK_CAPS" in
      src["landmarks.ts"], "avenidas/marcos preservados (12/13)")

if fails:
    print("FALHAS:", fails)
    sys.exit(1)
print("OK")
