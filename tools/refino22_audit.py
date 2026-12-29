#!/usr/bin/env python3
"""Auditoria Refino 22: núcleo puro avatar/carro por partes.

Prova com o código embarcado (esbuild+Node), só sintético e
determinístico: marcha sem deslize por construção (stride x
cadência = velocidade) e pose secundária limitada, mãos grip/open
como parâmetros p/ mão por partes (limite do GLB malha única),
sway de roupa contido e que decai, sombra de contato por
altura/luz, porta/interior só visual sem rig inventado (ângulo 0
sem peça separada + pivô), credibilidade NPC/tráfego (IDM,
headway, jerk, intenção do pedestre) e câmera sem atravessar
parede (boom/raio/push-out). Nenhum FPS é medido ou inventado.
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
src22 = (ROOT / "src" / "refino22.ts").read_text(encoding="utf-8")
doc = (ROOT / "docs" / "REFINO-22.md").read_text(encoding="utf-8")
fails = []
count = 0


def check(cond, msg):
    global count
    count += 1
    print(("OK  " if cond else "FAIL"), msg)
    if not cond:
        fails.append(msg)


ENTRY = r"""
const r = await import("./src/refino22.ts");
const out = { budgets: r.REFINO22_BUDGETS, limits: r.DECLARED_LIMITS22,
  traffic: r.TRAFFIC22, gait: r.GAIT22 };
// PRNG determinístico (mulberry32) p/ cenas de câmera reproduzíveis.
let seed = 22022;
const rand = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0;
  let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
  return ((t ^ t >>> 14) >>> 0) / 4294967296; };

// ---- Marcha: identidade anti-deslize em varredura de velocidade
out.gaitSweep = { speeds: 0, maxIdentityErr: 0, maxPhaseErr: 0,
  ampMonotonic: true, strideMonotonic: true, modes: {},
  dutyOk: true, supportOk: true };
let prevAmp = -1, prevStride = -1;
for (let v = 0; v <= 8.001; v += 0.05) {
  const p = r.gaitParams22(v);
  out.gaitSweep.speeds++;
  out.gaitSweep.modes[p.mode] = (out.gaitSweep.modes[p.mode] ?? 0) + 1;
  if (v > 0) out.gaitSweep.maxIdentityErr = Math.max(
    out.gaitSweep.maxIdentityErr,
    Math.abs(p.strideLength * p.cadenceStepsPerSec - v));
  out.gaitSweep.maxPhaseErr = Math.max(out.gaitSweep.maxPhaseErr,
    Math.abs(p.phaseRateRadPerSec - Math.PI * p.cadenceStepsPerSec));
  if (p.amplitudeRad < prevAmp - 1e-9) out.gaitSweep.ampMonotonic = false;
  if (p.strideLength < prevStride - 1e-9) {
    out.gaitSweep.strideMonotonic = false;
  }
  prevAmp = p.amplitudeRad; prevStride = p.strideLength;
  if (!(p.dutyFactor >= 0.3 && p.dutyFactor <= 0.66)) {
    out.gaitSweep.dutyOk = false;
  }
  if (p.doubleSupportFraction > 0 && p.flightFraction > 0) {
    out.gaitSweep.supportOk = false;
  }
}
out.gaitSamples = [0, 1.4, 3.5, 6].map((v) => r.gaitParams22(v));
out.slide = { full: r.footSlideRatio22(1.4, r.gaitParams22(1.4).amplitudeRad),
  half: r.footSlideRatio22(1.4, r.gaitParams22(1.4).amplitudeRad / 2),
  stopped: r.footSlideRatio22(0, 0) };

// ---- Avanço de marcha: distância/passos conferem, parado/ar congela
function simulate(speed, seconds, grounded = true, start = null) {
  let s = start ?? r.initialGait22();
  const dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) {
    s = r.advanceGait22(s, dt, speed, grounded);
  }
  return s;
}
const walk = simulate(1.4, 10);
out.advance = { walkDistance: walk.distanceM, walkSteps: walk.steps,
  expectedSteps: walk.distanceM / r.gaitParams22(1.4).strideLength,
  walkAmp: walk.amplitude, targetAmp: r.gaitParams22(1.4).amplitudeRad };
const idleAfter = simulate(0, 3, true, walk);
out.advance.idlePhaseFrozen = idleAfter.phaseTotal === walk.phaseTotal;
out.advance.idleAmp = idleAfter.amplitude;
const airAfter = simulate(3, 1, false, walk);
out.advance.airPhaseFrozen = airAfter.phaseTotal === walk.phaseTotal;
out.advance.airBlend = airAfter.air;
const hitch = r.advanceGait22(r.initialGait22(), 5, 1.4, true);
out.advance.hitchDistance = hitch.distanceM; // dt limitado a 0,05 s
out.advance.nanSafe = Number.isFinite(
  r.advanceGait22(r.initialGait22(), NaN, NaN, true).phase);

// ---- Pose: limites, pesos de apoio, sola plantada, secundária
out.pose = { samples: 0, maxJoint: 0, weightErr: 0, airWeight: 0,
  soleMin: 99, soleMax: -99, liftMin: 99, counterRoll: true,
  hipsSway: 0 };
for (let i = 0; i < 720; i++) {
  const ph = i / 720 * Math.PI * 2;
  for (const amp of [0, 0.3, 0.5, 0.62]) {
    const pose = r.gaitPose22(ph, amp, 0, { turnRateRadPerSec: 0.8 });
    out.pose.samples++;
    for (const k of ["hipsRotation","spineRotation","headRotation",
        "thighL","shinL","thighR","shinR","upperArmL","forearmL",
        "upperArmR","forearmR"]) {
      for (const a of ["x","y","z"]) {
        out.pose.maxJoint = Math.max(out.pose.maxJoint,
          Math.abs(pose[k][a]));
      }
    }
    out.pose.weightErr = Math.max(out.pose.weightErr,
      Math.abs(pose.footWeightL + pose.footWeightR - 1));
    out.pose.soleMin = Math.min(out.pose.soleMin, pose.solePlantY);
    out.pose.soleMax = Math.max(out.pose.soleMax, pose.solePlantY);
    out.pose.liftMin = Math.min(out.pose.liftMin,
      pose.footLiftL, pose.footLiftR);
    out.pose.hipsSway = Math.max(out.pose.hipsSway,
      Math.abs(pose.hipsPosition.x));
    if (amp > 0 && Math.abs(pose.spineRotation.z) > 0.01 &&
        Math.sign(pose.headRotation.z) ===
          Math.sign(pose.spineRotation.z)) {
      out.pose.counterRoll = false;
    }
  }
  const airPose = r.gaitPose22(ph, 0.6, 1);
  out.pose.airWeight = Math.max(out.pose.airWeight,
    airPose.footWeightL + airPose.footWeightR);
}
out.pose.soleStanding = r.solePlantY22(0, 0, 0, 0);

// ---- Mãos grip/open
out.hand = { curlMonotonic: true, spreadDecreasing: true,
  boundsOk: true };
let prevCurl = -1, prevSpread = 99;
for (let g = 0; g <= 1.001; g += 0.05) {
  const h = r.handPose22(g, "L", "volante");
  if (h.fingerCurl[2] < prevCurl - 1e-9) out.hand.curlMonotonic = false;
  if (h.fingerSpreadRad > prevSpread + 1e-9) {
    out.hand.spreadDecreasing = false;
  }
  prevCurl = h.fingerCurl[2]; prevSpread = h.fingerSpreadRad;
  if (h.fingerCurl.some((c) => c < 0 || c > 1) ||
      h.thumbOpposition < 0 || h.thumbOpposition > 1 ||
      h.palmInsetM > 0.02) out.hand.boundsOk = false;
}
out.hand.open = r.handPose22(0, "L", "gesticulando");
out.hand.grip = r.handPose22(1, "L", "volante");
out.hand.mirrorRoll = r.handPose22(0.8, "L").wristRollRad +
  r.handPose22(0.8, "R").wristRollRad;
out.hand.targets = {
  wheelCalm: r.gripTarget22("volante", { steer01: 0, speedMps: 0 }),
  wheelHard: r.gripTarget22("volante", { steer01: 1, speedMps: 14 }),
  holding: r.gripTarget22("segurando"),
  gesture: r.gripTarget22("gesticulando"),
};
let grip = 0, gripOvershoot = false;
for (let i = 0; i < 240; i++) {
  grip = r.advanceGrip22(grip, 0.9, 1 / 60);
  if (grip > 0.9 + 1e-9) gripOvershoot = true;
}
out.hand.advance = { grip, gripOvershoot };

// ---- Roupa: teto duro sob força e decaimento sem força
let cloth = r.initialCloth22();
let clothMax = 0, sleeveMax = 0;
for (let i = 0; i < 600; i++) {
  cloth = r.clothSwayStep22(cloth, 1 / 60, {
    speedMps: 5, accelX: Math.sin(i / 9) * 4, accelZ: -3,
    windX: 6, windZ: -4, turnRateRadPerSec: 2,
    gaitPhase: i / 7, gaitAmplitude: 0.8 });
  clothMax = Math.max(clothMax, Math.abs(cloth.hemX.offset),
    Math.abs(cloth.hemZ.offset));
  sleeveMax = Math.max(sleeveMax, Math.abs(cloth.sleeveL.offset),
    Math.abs(cloth.sleeveR.offset));
}
for (let i = 0; i < 600; i++) {
  cloth = r.clothSwayStep22(cloth, 1 / 60, { speedMps: 0 });
}
out.cloth = { clothMax, sleeveMax,
  restMax: Math.max(Math.abs(cloth.hemX.offset),
    Math.abs(cloth.hemZ.offset), Math.abs(cloth.sleeveL.offset),
    Math.abs(cloth.sleeveR.offset)) };

// ---- Sombra de contato
const shadowAt = (h, elev = 50, day = 1, az = 0.7) =>
  r.contactShadow22({ kind: "avatar", heightAboveGroundM: h,
    sunElevationDeg: elev, sunAzimuthRad: az, dayFactor01: day,
    footprintWidthM: 0.5, footprintDepthM: 0.4 });
out.shadow = { heights: [0, 0.5, 1, 2, 4].map((h) => shadowAt(h)),
  lowSun: shadowAt(1, 10), highSun: shadowAt(1, 65),
  night: shadowAt(0, -5, 0), day: shadowAt(0, 50, 1),
  eastSun: shadowAt(1, 30, 1, Math.PI / 2),
  car: r.contactShadow22({ kind: "carro", heightAboveGroundM: 0,
    sunElevationDeg: 50, sunAzimuthRad: 0, dayFactor01: 1,
    footprintWidthM: 1.8, footprintDepthM: 4.2 }) };

// ---- Porta/interior: viabilidade exaustiva + máquina de estados
out.doorFeas = [];
for (const mesh of [false, true]) for (const pivot of [false, true])
for (const interior of [false, true]) {
  const f = r.doorFeasibility22({ hasSeparateDoorMesh: mesh,
    hasHingePivot: pivot, hasInteriorMesh: interior });
  out.doorFeas.push({ mesh, pivot, interior, mode: f.mode,
    maxAngleRad: f.maxAngleRad, reveal: f.interiorRevealPossible });
}
function doorRun(feas, speed = 0) {
  let s = r.initialDoor22();
  const log = { maxAngle: 0, phases: [s.phase], events: [] };
  s = r.doorStep22(s, "abrir", 1 / 60, feas, speed);
  log.events.push(...s.events);
  for (let i = 0; i < 180 && s.phase === "abrindo"; i++) {
    s = r.doorStep22(s, null, 1 / 60, feas, speed);
    log.maxAngle = Math.max(log.maxAngle, s.angleRad);
  }
  log.open = { phase: s.phase, openness: s.openness,
    angleRad: s.angleRad, reveal: s.interiorReveal,
    canDrive: s.canDrive };
  s = r.doorStep22(s, "fechar", 1 / 60, feas, 0);
  for (let i = 0; i < 180 && s.phase === "fechando"; i++) {
    s = r.doorStep22(s, null, 1 / 60, feas, 0);
    log.events.push(...s.events);
  }
  log.closed = { phase: s.phase, openness: s.openness,
    canDrive: s.canDrive, angleRad: s.angleRad };
  return log;
}
const feasReveal = r.doorFeasibility22({ hasSeparateDoorMesh: false,
  hasHingePivot: false, hasInteriorMesh: true });
const feasVisual = r.doorFeasibility22({ hasSeparateDoorMesh: true,
  hasHingePivot: true, hasInteriorMesh: true });
const feasNone = r.doorFeasibility22({ hasSeparateDoorMesh: false,
  hasHingePivot: false, hasInteriorMesh: false });
out.door = { reveal: doorRun(feasReveal), visual: doorRun(feasVisual),
  none: doorRun(feasNone), moving: doorRun(feasVisual, 3) };
let lockedDoor = r.doorStep22(r.initialDoor22(), "travar", 0.01,
  feasVisual, 0);
lockedDoor = r.doorStep22(lockedDoor, "abrir", 0.01, feasVisual, 0);
out.door.lockedRefused = lockedDoor.phase === "fechada" &&
  lockedDoor.events.includes("recusado-travada");
let toggled = r.doorStep22(r.initialDoor22(), "alternar", 0.01,
  feasReveal, 0);
out.door.toggleOpens = toggled.phase === "abrindo";

// ---- Tráfego: IDM, headway, jerk, seguir líder
out.idm = {
  freeSlow: r.idmAcceleration22({ speedMps: 2, desiredSpeedMps: 10 }),
  freeAtDesired: r.idmAcceleration22({ speedMps: 10, desiredSpeedMps: 10 }),
  freeOver: r.idmAcceleration22({ speedMps: 14, desiredSpeedMps: 10 }),
  gapFar: r.idmAcceleration22({ speedMps: 10, desiredSpeedMps: 12,
    gapM: 60, leaderSpeedMps: 10 }),
  gapNear: r.idmAcceleration22({ speedMps: 10, desiredSpeedMps: 12,
    gapM: 8, leaderSpeedMps: 10 }),
  gapZero: r.idmAcceleration22({ speedMps: 10, desiredSpeedMps: 12,
    gapM: 0, leaderSpeedMps: 0 }),
  gapMonotonic: true,
};
let prevAccel = -99;
for (const gap of [3, 5, 8, 12, 20, 40, 80]) {
  const a = r.idmAcceleration22({ speedMps: 10, desiredSpeedMps: 12,
    gapM: gap, leaderSpeedMps: 8 });
  if (a < prevAccel - 1e-9) out.idm.gapMonotonic = false;
  prevAccel = a;
}
out.trafficMath = {
  desiredGap0: r.desiredGap22(0), desiredGap10: r.desiredGap22(10),
  headway: r.timeHeadway22(14, 10),
  headwayStopped: String(r.timeHeadway22(5, 0)),
  stopping: r.stoppingDistance22(10),
  stoppingFaster: r.stoppingDistance22(20),
  curveTight: r.curveSpeed22(12, 14), curveWide: r.curveSpeed22(200, 14),
  jerkStep: r.limitJerk22(0, -5, 0.05),
  jerkEmergency: r.limitJerk22(0, -5, 0.05, 3.5, true),
};
let follow = { speedMps: 12, accelMps2: 0, gapM: 22 };
let minGap = 99, maxJerkSeen = 0, accelBoundsOk = true;
for (let i = 0; i < 400; i++) {
  const next = r.followStep22(follow, 0.05,
    { desiredSpeedMps: 12, leaderSpeedMps: 8 });
  maxJerkSeen = Math.max(maxJerkSeen,
    Math.abs(next.accelMps2 - follow.accelMps2) / 0.05);
  if (next.accelMps2 < -5.5 - 1e-9 || next.accelMps2 > 2.2 + 1e-9 ||
      next.speedMps < 0) accelBoundsOk = false;
  minGap = Math.min(minGap, next.gapM);
  follow = next;
}
out.follow = { finalSpeed: follow.speedMps, finalGap: follow.gapM,
  minGap, maxJerkSeen, accelBoundsOk,
  headway: r.timeHeadway22(follow.gapM, follow.speedMps) };
const doomed = r.followStep22(
  { speedMps: 14, accelMps2: 0, gapM: 4 }, 0.05,
  { desiredSpeedMps: 14, leaderSpeedMps: 0 });
out.follow.doomed = { required: doomed.requiredDecelMps2,
  unavoidable: doomed.collisionUnavoidable };
out.credibility = {
  good: r.npcCredibilityScore22({ headwaySec: 1.6, jerkMps3: 1,
    accelMps2: -1, lateralOffsetM: 0.1 }),
  bad: r.npcCredibilityScore22({ headwaySec: 0.3, jerkMps3: 12,
    accelMps2: -5, lateralOffsetM: 0.9 }),
  emergency: r.npcCredibilityScore22({ headwaySec: 1.6, jerkMps3: 8,
    accelMps2: -5, emergency: true }),
};

// ---- Pedestre: intenção e aceitação de vão
out.ped = {
  crossing: r.pedestrianIntent22({ distanceToCurbM: 0,
    headingAlignment: 1, speedMps: 1.3, onCrosswalk: true }),
  intending: r.pedestrianIntent22({ distanceToCurbM: 0.4,
    headingAlignment: 0.9, speedMps: 1.1,
    lookingTowardTraffic: true, waitTimeSec: 6 }),
  away: r.pedestrianIntent22({ distanceToCurbM: 2,
    headingAlignment: -0.9, speedMps: 1.2 }),
  far: r.pedestrianIntent22({ distanceToCurbM: 12,
    headingAlignment: 0, speedMps: 0 }),
  gapAcceptFar: r.pedestrianGapAcceptance22({ crossingWidthM: 7,
    pedestrianSpeedMps: 1.25, vehicleDistanceM: 90,
    vehicleSpeedMps: 10 }),
  gapRejectNear: r.pedestrianGapAcceptance22({ crossingWidthM: 7,
    pedestrianSpeedMps: 1.25, vehicleDistanceM: 25,
    vehicleSpeedMps: 10 }),
  gapNoVehicle: r.pedestrianGapAcceptance22({ crossingWidthM: 7,
    pedestrianSpeedMps: 1.25 }),
  gapStoppedCar: r.pedestrianGapAcceptance22({ crossingWidthM: 7,
    pedestrianSpeedMps: 1.25, vehicleDistanceM: 8,
    vehicleSpeedMps: 0 }),
};

// ---- Câmera: raios, boom, push-out, suavização
const wall = { min: { x: -2, y: 0, z: 3 }, max: { x: 2, y: 3, z: 4 } };
out.camera = {
  rayHit: r.rayAabb22({ x: 0, y: 1.6, z: 0 }, { x: 0, y: 0, z: 1 }, wall),
  rayMiss: r.rayAabb22({ x: 5, y: 1.6, z: 0 }, { x: 0, y: 0, z: 1 }, wall),
  rayInside: r.rayAabb22({ x: 0, y: 1.6, z: 3.5 },
    { x: 0, y: 0, z: 1 }, wall),
  rayParallelMiss: r.rayAabb22({ x: 0, y: 5, z: 0 },
    { x: 0, y: 0, z: 1 }, wall),
  sphereHit: r.raySphere22({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 },
    { center: { x: 0, y: 0, z: 5 }, radius: 1 }),
  sphereMiss: r.raySphere22({ x: 3, y: 0, z: 0 }, { x: 0, y: 0, z: 1 },
    { center: { x: 0, y: 0, z: 5 }, radius: 1 }),
  boomWall: r.cameraBoom22({ target: { x: 0, y: 1.6, z: 0 },
    direction: { x: 0, y: 0, z: 1 }, desiredDistanceM: 6,
    boxes: [wall] }),
  boomFree: r.cameraBoom22({ target: { x: 0, y: 1.6, z: 0 },
    direction: { x: 0, y: 0, z: -1 }, desiredDistanceM: 6,
    boxes: [wall] }),
  boomTight: r.cameraBoom22({ target: { x: 0, y: 1.6, z: 2.7 },
    direction: { x: 0, y: 0, z: 1 }, desiredDistanceM: 6,
    minDistanceM: 0.8, boxes: [wall] }),
  boomInside: r.cameraBoom22({ target: { x: 0, y: 1.6, z: 3.5 },
    direction: { x: 0, y: 0, z: 1 }, desiredDistanceM: 6,
    boxes: [wall] }),
  boomTruncated: r.cameraBoom22({ target: { x: 0, y: 1.6, z: 0 },
    direction: { x: 0, y: 0, z: -1 }, desiredDistanceM: 6,
    boxes: Array.from({ length: 80 }, () => wall) }),
  segmentBlocked: r.segmentClear22({ x: 0, y: 1.6, z: 0 },
    { x: 0, y: 1.6, z: 6 }, [wall]),
  segmentFree: r.segmentClear22({ x: 0, y: 1.6, z: 0 },
    { x: 0, y: 1.6, z: -6 }, [wall]),
  pushOut: r.pushOutOfAabb22({ x: 0, y: 1.6, z: 3.9 }, wall, 0.05),
  pushOutFree: r.pushOutOfAabb22({ x: 9, y: 1.6, z: 9 }, wall),
  pullIn: r.smoothBoomDistance22(6, 2, 0.1),
  pushOutSlow: r.smoothBoomDistance22(2, 6, 0.1),
  minBoomNear: r.minBoomDistance22(0.3, 60),
  minBoomFar: r.minBoomDistance22(0.5, 60),
  minBoomWide: r.minBoomDistance22(0.3, 100),
};
// Cenas aleatórias: câmera nunca dentro de caixa expandida
// (exceto piso duro de 0,05 m / alvo já dentro, contados à parte).
out.cameraRandom = { scenes: 0, violations: 0, floorCases: 0,
  clamped: 0 };
for (let s = 0; s < 500; s++) {
  const boxes = [];
  const n = 1 + Math.floor(rand() * 8);
  for (let i = 0; i < n; i++) {
    const cx = (rand() - 0.5) * 14, cy = rand() * 3,
      cz = (rand() - 0.5) * 14;
    const hx = 0.4 + rand() * 2, hy = 0.5 + rand() * 2,
      hz = 0.4 + rand() * 2;
    boxes.push({ min: { x: cx - hx, y: cy - hy, z: cz - hz },
      max: { x: cx + hx, y: cy + hy, z: cz + hz } });
  }
  const target = { x: (rand() - 0.5) * 6, y: 1 + rand(),
    z: (rand() - 0.5) * 6 };
  const ang = rand() * Math.PI * 2;
  const boom = r.cameraBoom22({ target,
    direction: { x: Math.sin(ang), y: (rand() - 0.3) * 0.6,
      z: Math.cos(ang) },
    desiredDistanceM: 2 + rand() * 7, cameraRadiusM: 0.18, boxes });
  out.cameraRandom.scenes++;
  if (boom.clampedByCollision) out.cameraRandom.clamped++;
  if (boom.targetInsideObstacle || boom.distanceM <= 0.051) {
    out.cameraRandom.floorCases++;
    continue;
  }
  const p = boom.position, e = 0.18;
  for (const b of boxes) {
    if (p.x > b.min.x - e && p.x < b.max.x + e &&
        p.y > b.min.y - e && p.y < b.max.y + e &&
        p.z > b.min.z - e && p.z < b.max.z + e) {
      out.cameraRandom.violations++;
    }
  }
}

// ---- Orçamento de peças
out.partBudget = {
  avatarOk: r.validatePartBudget22(
    [{ name: "tenis", tris: 3000, meshes: 6 },
     { name: "mao-partes", tris: 1200, meshes: 4 }], "avatar"),
  avatarOver: r.validatePartBudget22(
    [{ name: "exagero", tris: 20000, meshes: 40 }], "avatar"),
  doorOk: r.validatePartBudget22(
    [{ name: "porta-l", tris: 900, meshes: 1 },
     { name: "porta-r", tris: 900, meshes: 1 }], "carro-porta"),
  unnamed: r.validatePartBudget22(
    [{ name: " ", tris: 10, meshes: 1 }], "avatar"),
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
        if esbuild.exists():
            subprocess.run(
                [str(esbuild), str(entry), "--bundle",
                 "--platform=node", "--format=esm",
                 f"--outfile={bundle}"],
                check=True, capture_output=True, text=True)
            cmd = ["node", str(bundle)]
        else:
            # Sem esbuild: Node recente lê TS direto (type stripping).
            cmd = ["node", "--experimental-strip-types", str(entry)]
        proc = subprocess.run(cmd, capture_output=True, text=True,
                              timeout=300)
        if proc.returncode != 0:
            print(proc.stdout)
            print(proc.stderr, file=sys.stderr)
            raise SystemExit(1)
        return json.loads(proc.stdout.strip().splitlines()[-1])


m = run_sim()
print("== Orçamentos/limites declarados ==")
b = m["budgets"]
check(b["drawsAddedByModule"] == 0 and b["networkRequests"] == 0
      and b["storedRecords"] == 0,
      "módulo puro: 0 draw, 0 rede, 0 registro")
check(b["avatarPartMeshesMax"] >= 18 and b["cameraObstaclesMax"] == 64,
      f"tetos de peças/câmera declarados: {b}")
check(len(m["limits"]) >= 6
      and any("malha-unica" in x for x in m["limits"])
      and any("casca-unica" in x for x in m["limits"])
      and any("fps" in x for x in m["limits"]),
      "limites GLB malha/casca única + FPS não prometido declarados")

print("== Marcha sem deslizar ==")
g = m["gaitSweep"]
print(g, m["gaitSamples"])
check(g["maxIdentityErr"] < 1e-9,
      f"stride x cadência = velocidade em {g['speeds']} velocidades "
      f"(erro máx {g['maxIdentityErr']:.2e})")
check(g["maxPhaseErr"] < 1e-9, "fase avança π x cadência (1 ciclo=2 passos)")
check(g["ampMonotonic"] and g["strideMonotonic"],
      "passo e amplitude crescem monotonicamente com a velocidade")
check(set(g["modes"]) == {"parado", "andar", "correr", "sprint"},
      f"modos de marcha cobertos: {g['modes']}")
check(g["dutyOk"] and g["supportOk"],
      "duty factor em faixa e duplo-apoio/voo nunca coexistem")
walk_p, run_p = m["gaitSamples"][1], m["gaitSamples"][2]
check(walk_p["doubleSupportFraction"] > 0
      and run_p["flightFraction"] > 0,
      "andar tem duplo apoio; correr tem fase de voo")
check(m["slide"]["full"] == 0 and abs(m["slide"]["half"] - 0.5) < 1e-9
      and m["slide"]["stopped"] == 0,
      f"deslize 0 na amplitude geométrica, 50% com metade: {m['slide']}")
a = m["advance"]
check(abs(a["walkDistance"] - 14) < 0.05
      and abs(a["walkSteps"] - a["expectedSteps"]) <= 1,
      f"10 s a 1,4 m/s: {a['walkDistance']:.2f} m, "
      f"{a['walkSteps']} passos (esperado ~{a['expectedSteps']:.1f})")
check(abs(a["walkAmp"] - a["targetAmp"]) < 0.02,
      "amplitude suavizada alcança a geométrica sem overshoot")
check(a["idlePhaseFrozen"] and a["idleAmp"] < 0.01,
      "parado: fase congela e amplitude decai (sem deslize de parada)")
check(a["airPhaseFrozen"] and a["airBlend"] > 0.99,
      "no ar: fase congela e pose aérea assume")
check(a["hitchDistance"] <= 1.4 * 0.05 + 1e-9 and a["nanSafe"],
      "dt travado limitado a 0,05 s; NaN não vaza p/ a pose")

print("== Pose secundária / sola ==")
p = m["pose"]
print(p)
check(p["maxJoint"] <= 1.3,
      f"{p['samples']} poses: nenhuma junta passa de 1,3 rad "
      f"(máx {p['maxJoint']:.3f})")
check(p["weightErr"] < 1e-9 and p["airWeight"] == 0,
      "pesos de apoio somam 1 no chão e 0 no ar")
check(-0.14 <= p["soleMin"] and p["soleMax"] <= 0.02
      and abs(p["soleStanding"]) < 1e-9,
      f"sola plantada: offset em [{p['soleMin']:.3f}, "
      f"{p['soleMax']:.3f}], parado = 0")
check(p["liftMin"] >= 0 and p["hipsSway"] > 0.01 and p["counterRoll"],
      "pé de balanço levanta, quadril desloca, cabeça contrarrola")

print("== Mãos grip/open ==")
h = m["hand"]
check(h["curlMonotonic"] and h["spreadDecreasing"] and h["boundsOk"],
      "curl fecha monotonicamente, abertura cai, tudo em 0..1")
check(h["grip"]["fingerCurl"][4] > h["open"]["fingerCurl"][4]
      and h["grip"]["thumbOpposition"] > h["open"]["thumbOpposition"],
      "grip fecha dedos em cascata e opõe o polegar")
check(abs(h["mirrorRoll"]) < 1e-9, "roll do pulso espelhado L/R")
check(h["targets"]["wheelHard"] > h["targets"]["wheelCalm"]
      and h["targets"]["holding"] > h["targets"]["gesture"],
      f"grip alvo por contexto: {h['targets']}")
check(not h["advance"]["gripOvershoot"]
      and abs(h["advance"]["grip"] - 0.9) < 0.01,
      "avanço de grip sem overshoot")

print("== Roupa (sway contido) ==")
c = m["cloth"]
print(c)
check(c["clothMax"] <= 0.06 + 1e-9 and c["sleeveMax"] <= 0.035 + 1e-9,
      "barra <= 6 cm e manga <= 3,5 cm mesmo sob força exagerada")
check(c["clothMax"] > 0.01, "sway realmente se move sob marcha/vento")
check(c["restMax"] < 0.002, "sem força, sway decai p/ ~0")

print("== Sombra de contato ==")
s = m["shadow"]
opacities = [x["opacity"] for x in s["heights"]]
scales = [x["scaleX"] for x in s["heights"]]
check(all(opacities[i] > opacities[i + 1]
          for i in range(len(opacities) - 1)),
      f"altura clareia a sombra monotonicamente: "
      f"{[round(o, 3) for o in opacities]}")
check(all(scales[i] < scales[i + 1] for i in range(len(scales) - 1))
      and scales[-1] <= 2.4,
      f"altura espalha a sombra com teto: {[round(x, 2) for x in scales]}")
low_off = (s["lowSun"]["offsetX"] ** 2 + s["lowSun"]["offsetZ"] ** 2) ** .5
high_off = (s["highSun"]["offsetX"] ** 2
            + s["highSun"]["offsetZ"] ** 2) ** .5
check(low_off > high_off and low_off <= 1.6 + 1e-9,
      f"sol baixo desloca mais, com teto: {low_off:.2f} > {high_off:.2f} m")
check(s["eastSun"]["offsetX"] < 0,
      "sombra cai do lado contrário ao sol")
check(s["night"]["opacity"] < s["day"]["opacity"] * 0.3
      and s["day"]["opacity"] <= 0.97,
      "noite quase apaga o blob; dia ancora sem passar de 0,97")
check(s["car"]["coreOpacity"] >= s["heights"][0]["coreOpacity"],
      "núcleo do carro pelo menos tão firme quanto o do avatar")

print("== Porta/interior só visual ==")
for row in m["doorFeas"]:
    expect = ("porta-visual" if row["mesh"] and row["pivot"]
              else "so-reveal-interior" if row["interior"]
              else "indisponivel")
    check(row["mode"] == expect
          and (row["maxAngleRad"] > 0) == (expect == "porta-visual"),
          f"peça={row['mesh']} pivô={row['pivot']} "
          f"interior={row['interior']} -> {row['mode']}")
d = m["door"]
check(d["reveal"]["open"]["phase"] == "aberta"
      and d["reveal"]["maxAngle"] == 0
      and d["reveal"]["open"]["angleRad"] == 0
      and d["reveal"]["open"]["reveal"] == 1,
      "sem peça/pivô: ângulo fica 0, só reveal do interior (sem rig)")
check(d["visual"]["open"]["angleRad"] > 0.9
      and d["visual"]["open"]["canDrive"] is False,
      "com peça+pivô declarados: porta gira e dirigir é bloqueado")
check(d["visual"]["closed"]["phase"] == "fechada"
      and d["visual"]["closed"]["canDrive"] is True
      and "latch" in d["visual"]["events"],
      "fechar emite latch e libera dirigir")
check(d["none"]["open"]["phase"] == "fechada"
      and d["moving"]["open"]["phase"] == "fechada",
      "indisponível não abre; andando (>0,5 m/s) não abre")
check(d["lockedRefused"] and d["toggleOpens"],
      "travada recusa abrir; alternar abre a partir de fechada")

print("== Tráfego/NPC ==")
i = m["idm"]
check(i["freeSlow"] > 0 and abs(i["freeAtDesired"]) < 0.05
      and i["freeOver"] < 0,
      "IDM livre: acelera abaixo, zera no desejado, freia acima")
check(i["gapNear"] < i["gapFar"] and i["gapMonotonic"],
      "IDM: vão menor = freio maior, monotônico no vão")
check(i["gapZero"] == -m["traffic"]["maxBrakeMps2"],
      "vão zero = freio máximo declarado")
t = m["trafficMath"]
check(t["desiredGap0"] == m["traffic"]["minGapM"]
      and abs(t["desiredGap10"]
              - (t["desiredGap0"] + 10
                 * m["traffic"]["desiredHeadwaySec"])) < 1e-9,
      f"vão desejado = mínimo + headway x v: {t['desiredGap10']:.1f} m a 10 m/s")
check(abs(t["headway"] - 1.4) < 1e-9
      and t["headwayStopped"] == "Infinity",
      "headway temporal exato; parado com vão = Infinity honesto")
check(t["stoppingFaster"] > t["stopping"] > 0
      and t["curveTight"] < t["curveWide"] <= 14,
      "distância de parada cresce com v; curva fechada limita v")
check(abs(t["jerkStep"]) <= m["traffic"]["maxJerkMps3"] * 0.05 + 1e-9
      and abs(t["jerkEmergency"]) > abs(t["jerkStep"]),
      "jerk limitado no passo; emergência libera jerk maior")
f = m["follow"]
print(f)
check(f["minGap"] > 0.5 and abs(f["finalSpeed"] - 8) < 0.3,
      f"seguindo líder a 8 m/s: vão mínimo {f['minGap']:.2f} m, "
      f"velocidade final {f['finalSpeed']:.2f} m/s")
check(f["accelBoundsOk"]
      and f["maxJerkSeen"] <= m["traffic"]["emergencyJerkMps3"] + 1e-6,
      f"aceleração/jerk dentro dos tetos (jerk máx "
      f"{f['maxJerkSeen']:.2f} m/s³)")
check(m["traffic"]["desiredHeadwaySec"] <= f["headway"] <= 2.0
      and f["finalGap"] > 2.2 + 8 * m["traffic"]["desiredHeadwaySec"],
      f"equilíbrio IDM atrás de líder mais lento: vão "
      f"{f['finalGap']:.1f} m, headway {f['headway']:.2f} s "
      "(>= desejado, sem colar)")
check(f["doomed"]["unavoidable"] and f["doomed"]["required"] > 5.5,
      "estado inevitável é flagrado, não teleportado p/ trás")
cr = m["credibility"]
check(cr["good"] > 0.95 and cr["bad"] < 0.5
      and cr["emergency"] > cr["bad"],
      f"nota de credibilidade discrimina: {cr}")

print("== Intenção do pedestre ==")
pd = m["ped"]
check(pd["crossing"]["state"] == "atravessando"
      and pd["crossing"]["driverShouldYield"],
      "na faixa: atravessando, motorista cede")
check(pd["intending"]["state"] == "pretende-atravessar"
      and pd["intending"]["driverShouldYield"]
      and pd["intending"]["intentScore"] >= 0.55,
      f"na guia olhando/esperando: pretende atravessar "
      f"({pd['intending']['intentScore']:.2f})")
check(pd["away"]["state"] == "afastando"
      and not pd["away"]["driverShouldYield"]
      and pd["far"]["intentScore"] < 0.2,
      "afastando/longe: intenção baixa, sem ceder à toa")
check(pd["gapAcceptFar"]["accepts"]
      and not pd["gapRejectNear"]["accepts"]
      and pd["gapNoVehicle"]["accepts"]
      and pd["gapStoppedCar"]["accepts"],
      "aceitação de vão: longe/sem carro/parado aceita, perto recusa")
check(pd["intending"]["requiredGapSec"]
      > pd["gapAcceptFar"]["crossingTimeSec"],
      "vão exigido inclui margem sobre o tempo de travessia")

print("== Câmera no-clip ==")
cam = m["camera"]
check(cam["rayHit"] == 3 and cam["rayMiss"] is None
      and cam["rayInside"] == 0 and cam["rayParallelMiss"] is None,
      "raio x AABB: impacto, erro, dentro=0, paralelo sem impacto")
check(cam["sphereHit"] == 4 and cam["sphereMiss"] is None,
      "raio x esfera exato")
bw = cam["boomWall"]
check(bw["clampedByCollision"] and abs(bw["distanceM"] - 2.81) < 0.02
      and bw["position"]["z"] < 3 - 0.18,
      f"boom para antes da parede expandida: {bw['distanceM']:.2f} m")
check(not cam["boomFree"]["clampedByCollision"]
      and cam["boomFree"]["distanceM"] == 6,
      "sem obstáculo na direção: boom inteiro")
check(cam["boomTight"]["belowMinDistance"]
      and cam["boomTight"]["distanceM"] < 0.8,
      "parede perto: encurta abaixo do mínimo em vez de atravessar")
check(cam["boomInside"]["targetInsideObstacle"],
      "alvo dentro de obstáculo é flagrado")
check(cam["boomTruncated"]["truncatedObstacles"]
      and cam["boomTruncated"]["obstaclesChecked"] == 64,
      "teto de 64 obstáculos por chamada, truncamento declarado")
check(cam["segmentBlocked"] is False and cam["segmentFree"] is True,
      "segmento livre/bloqueado correto")
check(cam["pushOut"]["pushed"]
      and abs(cam["pushOut"]["point"]["z"] - 4.05) < 1e-9
      and cam["pushOutFree"]["pushed"] is False,
      "push-out sai pela face mais próxima com margem")
check(6 - cam["pullIn"] > cam["pushOutSlow"] - 2,
      "boom encurta rápido (colisão) e volta devagar (sem pulsar)")
check(cam["minBoomFar"] > cam["minBoomNear"]
      and cam["minBoomWide"] < cam["minBoomNear"],
      "distância mínima cresce com near e cai com FOV")
rnd = m["cameraRandom"]
print(rnd)
check(rnd["violations"] == 0 and rnd["clamped"] > 50,
      f"{rnd['scenes']} cenas aleatórias: 0 câmera dentro de parede "
      f"({rnd['clamped']} booms encurtados, {rnd['floorCases']} "
      "casos de piso/alvo-dentro declarados)")

print("== Orçamento de peças ==")
pb = m["partBudget"]
check(pb["avatarOk"]["ok"] and pb["doorOk"]["ok"],
      "peças dentro do teto aprovadas")
check(not pb["avatarOver"]["ok"] and len(pb["avatarOver"]["violations"]) == 2
      and not pb["unnamed"]["ok"],
      "excesso de tris/meshes e peça sem nome reprovados")

print("== Pureza/isolamento ==")
for banned in ["import ", "require(", "fetch(", "localStorage",
               "sessionStorage", "document.", "window.", "THREE.",
               "requestAnimationFrame", "Math.random"]:
    check(banned not in src22, f"núcleo puro sem {banned.strip()}")
for token in ["gaitParams22", "advanceGait22", "gaitPose22",
              "handPose22", "clothSwayStep22", "contactShadow22",
              "doorFeasibility22", "doorStep22", "idmAcceleration22",
              "followStep22", "pedestrianIntent22", "cameraBoom22",
              "validatePartBudget22", "REFINO22_BUDGETS",
              "DECLARED_LIMITS22"]:
    check(f"export" in src22 and token in src22, f"exporta {token}")
for token in ["malha única", "casca única", "sem rig inventado",
              "src/refino22.ts", "tools/refino22_audit.py",
              "docs/REFINO-22.md", "FPS"]:
    check(token in doc, f"doc registra: {token}")

print(f"\n{count} checagens")
if fails:
    print("FALHAS:", fails)
    sys.exit(1)
print("OK")
