/**
 * Refino 34 — avatar/carro/NPCs/câmera e física de impacto/
 * empurrão dentro do limite honesto dos GLB (malha única, sem
 * osso de mão/dedo/porta). Núcleo puro: parâmetros de pose,
 * câmera e impacto calculados por fórmula declarada; nada de
 * dobradiça, dedo ou deformação de lataria inventados.
 */
const clamp = (v: number, a: number, b: number) =>
  Math.min(b, Math.max(a, Number.isFinite(v) ? v : a));

export interface Impact34 {
  impulseNs: number; deltaVKmh: number; pushDistanceM: number;
  severity: "toque" | "leve" | "moderado" | "forte";
  cameraShakeM: number; soundCue01: number; note: string;
}
/**
 * Impacto 1D declarado: momento do veículo, restituição baixa
 * (0,12) e atrito da superfície dissipando o empurrão do alvo.
 * Não é simulação de dano real nem de lesão.
 */
export function impact34(input: {
  massKg: number; speedKmh: number; targetMassKg: number;
  friction01: number; angleDeg?: number;
}): Impact34 {
  const mass = clamp(input.massKg, 40, 4000);
  const target = clamp(input.targetMassKg, 30, 4000);
  const speed = clamp(Math.abs(input.speedKmh), 0, 160) / 3.6;
  const headOn = Math.abs(Math.cos(
    clamp(input.angleDeg ?? 0, -90, 90) * Math.PI / 180));
  const restitution = 0.12;
  const deltaV = (1 + restitution) * target / (mass + target) *
    speed * headOn;
  const impulse = mass * deltaV;
  const mu = clamp(input.friction01, 0.05, 1);
  // Alvo desliza até o atrito parar: d = v²/(2·μ·g).
  const targetSpeed = (1 + restitution) * mass / (mass + target) *
    speed * headOn;
  const push = clamp(targetSpeed * targetSpeed / (2 * mu * 9.81), 0, 30);
  const deltaVKmh = deltaV * 3.6;
  // Severidade pelo delta-v do alvo (pedestre atingido a
  // 50 km/h muda ~46 km/h, mesmo com delta-v pequeno do carro).
  const targetDeltaVKmh = targetSpeed * 3.6;
  const severity = targetDeltaVKmh < 5 ? "toque" as const
    : targetDeltaVKmh < 15 ? "leve" as const
    : targetDeltaVKmh < 30 ? "moderado" as const : "forte" as const;
  return {
    impulseNs: Math.round(impulse),
    deltaVKmh: Math.round(deltaVKmh * 10) / 10,
    pushDistanceM: Math.round(push * 100) / 100,
    severity,
    cameraShakeM: Math.round(clamp(deltaVKmh / 400, 0, 0.09) * 1000) / 1000,
    soundCue01: Math.round(clamp(deltaVKmh / 30, 0, 1) * 100) / 100,
    note: "Impacto simulado por fórmula declarada; sem dano/" +
      "lesão reais e sem deformação do GLB de casca única.",
  };
}

/** Empurrão de pedestre/NPC: passo lateral contido, sem atravessar. */
export function npcPush34(input: {
  approachSpeedKmh: number; distanceM: number; side: -1 | 1;
}): { stepAsideM: number; startle01: number; direction: -1 | 1; note: string } {
  const speed = clamp(Math.abs(input.approachSpeedKmh), 0, 120);
  const dist = clamp(input.distanceM, 0, 60);
  const urgency = clamp((speed / 50) * clamp(1 - dist / 25, 0, 1), 0, 1);
  return {
    stepAsideM: Math.round(clamp(0.25 + urgency * 1.1, 0, 1.4) * 100) / 100,
    startle01: Math.round(urgency * 100) / 100,
    direction: input.side === -1 ? -1 : 1,
    note: "Reação encenada do NPC; colisão continua sólida " +
      "pelo mundo de física existente.",
  };
}

/** Pose secundária do avatar dentro do rig existente. */
export function avatarPose34(input: {
  speedMps: number; turnRateRadS: number; grounded: boolean;
  lookYawDeg?: number; timeS?: number;
}): {
  leanDeg: number; armSwingDeg: number; headYawDeg: number;
  breathingM: number; crouchM: number; note: string;
} {
  const speed = clamp(Math.abs(input.speedMps), 0, 8);
  const turn = clamp(input.turnRateRadS, -2.5, 2.5);
  return {
    // Inclina para dentro da curva, contido p/ não quebrar a malha.
    leanDeg: Math.round(clamp(turn * speed * 1.6, -9, 9) * 10) / 10,
    armSwingDeg: Math.round(clamp(speed * 7, 0, 34) * 10) / 10,
    headYawDeg: Math.round(clamp(input.lookYawDeg ?? 0, -55, 55) * 10) / 10,
    breathingM: Math.round(
      (speed < 0.3 ? 0.006 : 0.003) *
      Math.sin((input.timeS ?? 0) * 1.4) * 1000) / 1000,
    crouchM: input.grounded ? 0 : 0.04,
    note: "Pose por juntas do rig existente; GLB sem osso de " +
      "mão/dedo/tornozelo, nada duplicado sobre a malha.",
  };
}

/** Interior do carro: parâmetros visuais declarados, sem pivô novo. */
export function carInterior34(input: {
  speedKmh: number; steer01: number; accelMps2: number;
  lateralMps2: number; surfaceRough01?: number;
}): {
  wheelAngleDeg: number; bodyRollDeg: number; bodyPitchDeg: number;
  mirrorVibrationM: number; fovDeg: number; note: string;
} {
  const speed = clamp(Math.abs(input.speedKmh), 0, 180);
  const rough = clamp(input.surfaceRough01 ?? 0.3, 0, 1);
  return {
    wheelAngleDeg: Math.round(clamp(input.steer01, -1, 1) * 135),
    bodyRollDeg: Math.round(
      clamp(input.lateralMps2, -8, 8) * 0.55 * 10) / 10,
    bodyPitchDeg: Math.round(
      clamp(-input.accelMps2, -8, 8) * 0.45 * 10) / 10,
    mirrorVibrationM: Math.round(
      clamp(speed / 120, 0, 1) * rough * 0.004 * 10000) / 10000,
    // FOV abre pouco com a velocidade, sem enjoo nem clipping.
    fovDeg: Math.round((58 + clamp(speed / 100, 0, 1) * 7) * 10) / 10,
    note: "Volante/rolagem/vibração são parâmetros visuais " +
      "declarados; porta segue sem pivô no GLB de casca única.",
  };
}

/** Câmera: atraso e tremor que decaem, sem atravessar parede. */
export function camera34(input: {
  speedMps: number; shakeM: number; dtS: number;
  clearanceM: number; desiredDistanceM: number;
}): {
  lagS: number; shakeM: number; distanceM: number;
  nearGuardM: number; note: string;
} {
  const speed = clamp(Math.abs(input.speedMps), 0, 40);
  const decay = Math.exp(-clamp(input.dtS, 0, 0.1) * 7);
  const clearance = clamp(input.clearanceM, 0.2, 30);
  return {
    lagS: Math.round(clamp(0.16 - speed * 0.002, 0.06, 0.16) * 1000) / 1000,
    shakeM: Math.round(clamp(input.shakeM, 0, 0.12) * decay * 1000) / 1000,
    distanceM: Math.round(
      Math.min(clamp(input.desiredDistanceM, 0.5, 30), clearance) * 100) / 100,
    nearGuardM: 0.05,
    note: "Distância nunca passa da folga livre medida; " +
      "anti-clipping do Refino 22 continua valendo.",
  };
}
