/**
 * Refino 22 — núcleo puro avatar/carro por partes, NPC/tráfego e
 * câmera (módulo isolado, sem integração neste passo).
 *
 * Tudo aqui é matemática determinística sem THREE, sem DOM, sem
 * rede e sem estado global: o pai (main/models/gameplay/life)
 * chama, recebe números/estados novos e aplica nos objetos que já
 * existem. Nenhuma função aloca geometria, material ou draw.
 *
 * LIMITES DECLARADOS DO GLB (malha única, ver DECLARED_LIMITS22):
 * - Avatar: rig existente tem hips/spine/head/upperArm/forearm/
 *   thigh/shin — SEM osso de mão/dedo/tornozelo. `handPose22`
 *   devolve parâmetros para mãos construídas por partes (ex.: as
 *   mãos do cockpit presas ao volante) ou para proxy separado;
 *   ele NÃO dobra os dedos da malha única do GLB e aplicar curl
 *   sobre ela duplicaria a mão (limite já registrado no Refino 12).
 * - Carro: a carroceria GLB é uma casca única, sem malha de porta
 *   separada nem pivô de dobradiça. Sem peça de porta separada
 *   fornecida pelo pai, a máquina de porta NÃO inventa rig: o
 *   ângulo fica 0 e só o interior/reveal visual transiciona
 *   (fade de cockpit/carroceria/câmera). Com peça separada +
 *   pivô declarados, o mesmo estado gira a peça até o teto.
 * - Roupa: sway é offset/rotação contidos para peças separadas
 *   (barra de manga/jeans etc.), não simulação de tecido nem
 *   deformação de vértice da malha única.
 * - Sombra de contato: parâmetros p/ o blob existente; não é
 *   shadow map novo nem luz nova.
 * - Câmera: colisão é matemática contra caixas/esferas que o pai
 *   fornece (pré-filtradas); não lê a cena nem faz raycast do motor 3D.
 * - FPS/heap: nada aqui mede nem promete FPS. Só tetos de
 *   peças/tris/draws declarados p/ o pai conferir.
 */

// ------------------------------------------------------------------
// Tipos base e utilidades
// ------------------------------------------------------------------

export interface Vec2_22 { x: number; z: number }
export interface Vec3_22 { x: number; y: number; z: number }
export interface Aabb22 { min: Vec3_22; max: Vec3_22 }
export interface Sphere22 { center: Vec3_22; radius: number }
export type Side22 = "L" | "R";

/** Número finito ou fallback (NaN/Infinity nunca vazam p/ a pose). */
export function finite22(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

export function clamp22(value: number, min: number, max: number): number {
  const v = finite22(value, min);
  return v < min ? min : v > max ? max : v;
}

export function clamp01_22(value: number): number {
  return clamp22(value, 0, 1);
}

export function lerp22(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01_22(t);
}

/** Smoothstep 0..1 entre edge0 e edge1 (edge0<edge1). */
export function smoothstep22(edge0: number, edge1: number, x: number): number {
  if (!(edge1 > edge0)) return finite22(x) >= edge1 ? 1 : 0;
  const t = clamp01_22((finite22(x, edge0) - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Ângulo equivalente em (-π, π]. */
export function wrapAngle22(angle: number): number {
  const a = finite22(angle);
  const twoPi = Math.PI * 2;
  let r = a % twoPi;
  if (r <= -Math.PI) r += twoPi;
  else if (r > Math.PI) r -= twoPi;
  return r;
}

/**
 * Amortecimento exponencial sem overshoot: anda de `current` p/
 * `target` com taxa `ratePerSec`; dt é limitado a [0, 0,1] s p/
 * um quadro travado não teleportar a pose.
 */
export function damp22(
  current: number, target: number, ratePerSec: number, dt: number,
): number {
  const c = finite22(current);
  const t = finite22(target, c);
  const k = 1 - Math.exp(-Math.max(0, finite22(ratePerSec)) *
    clamp22(dt, 0, 0.1));
  return c + (t - c) * k;
}

// ------------------------------------------------------------------
// Orçamentos e limites declarados
// ------------------------------------------------------------------

export const REFINO22_BUDGETS = {
  /** Este módulo não desenha: quem desenha são as peças do pai. */
  drawsAddedByModule: 0,
  networkRequests: 0,
  storedRecords: 0,
  /**
   * Tetos p/ peças separadas novas que o pai venha a ligar a este
   * núcleo (conferidos por validatePartBudget22; não são medição).
   * Avatar: referência atual são 18 meshes/~6,7 mil tris de peças
   * (Refino 12); o teto deixa folga p/ mão por partes sem dobrar.
   */
  avatarPartMeshesMax: 24,
  avatarPartTrisMax: 9000,
  /** Porta/interior visual: 2 portas + interior, sem interior novo. */
  carDoorPartMeshesMax: 4,
  carDoorPartTrisMax: 4000,
  /** Obstáculos de câmera por chamada: pai pré-filtra os próximos. */
  cameraObstaclesMax: 64,
  /** dt máximo aceito por passo (quadro travado não salta pose). */
  maxStepDtSec: 0.05,
} as const;

export const DECLARED_LIMITS22: readonly string[] = [
  "avatar-glb-malha-unica: sem osso de mao/dedo/tornozelo; " +
    "handPose22 so alimenta mao por partes/proxy, nao dobra a malha",
  "carro-glb-casca-unica: sem malha de porta nem pivo de dobradica; " +
    "sem peca separada o angulo da porta fica 0 (so reveal visual)",
  "roupa: sway contido em peca separada; sem cloth sim e sem " +
    "deformacao de vertice da malha unica",
  "sombra: parametros p/ blob existente; sem luz/shadow-map novo",
  "camera: caixas/esferas fornecidas pelo pai (pre-filtradas, " +
    "teto cameraObstaclesMax); expansao por raio e conservadora",
  "trafego: parametros de credibilidade (IDM/headway/jerk), nao " +
    "medicao de trafego real de Olinda nem garantia anti-colisao",
  "fps/heap nao medidos nem prometidos por este modulo",
];

// ------------------------------------------------------------------
// Marcha (gait) sem deslizar + animação secundária
// ------------------------------------------------------------------

export type GaitMode22 = "parado" | "andar" | "correr" | "sprint";

export interface GaitParams22 {
  mode: GaitMode22;
  /** Velocidade usada (m/s, saneada >= 0). */
  speed: number;
  /** Comprimento de um passo (m), um pé até o outro. */
  strideLength: number;
  /** Passos por segundo. Identidade anti-deslize: stride*cadence=speed. */
  cadenceStepsPerSec: number;
  /** Ciclos completos (2 passos) por segundo. */
  cycleHz: number;
  /** Avanço de fase (rad/s): π * cadência. */
  phaseRateRadPerSec: number;
  /**
   * Amplitude de balanço da coxa (rad) que a geometria do passo
   * pede: asin((stride/2)/legLength), com teto. Se o pai aplicar
   * amplitude menor que esta, o pé de apoio desliza na proporção
   * (ver footSlideRatio22) — não é defeito escondido.
   */
  amplitudeRad: number;
  /** Fração do ciclo em que cada pé fica no chão (0,5..0,65). */
  dutyFactor: number;
  /** Fração do ciclo com os dois pés no chão (andar) ou no ar. */
  doubleSupportFraction: number;
  flightFraction: number;
}

export const GAIT22 = {
  /** Perna do rig atual: quadril y≈0,94 até a sola (models.ts). */
  legLengthM: 0.94,
  thighLengthM: 0.45,
  shinLengthM: 0.49,
  minStrideM: 0.35,
  maxStrideM: 2.3,
  /** Teto da amplitude: acima de ~0,62 rad a sola não planta
   * dentro do clamp do solePlantY22 (geometria do rig atual);
   * a demanda geométrica maior em corrida/sprint é absorvida
   * pela fase de voo (dutyFactor < 0,5), não por deslize. */
  maxAmplitudeRad: 0.62,
  /** Abaixo disto é parado (fase congela, amplitude decai). */
  moveThresholdMps: 0.15,
  runThresholdMps: 2.6,
  sprintThresholdMps: 5.2,
} as const;

/**
 * Parâmetros de marcha amarrados à velocidade. O passo cresce com
 * a velocidade e a cadência é DERIVADA (speed/stride), nunca
 * escolhida solta: é isso que zera o deslize do pé de apoio por
 * construção, em qualquer velocidade.
 */
export function gaitParams22(
  speedMps: number, legLengthM: number = GAIT22.legLengthM,
): GaitParams22 {
  const speed = Math.max(0, finite22(speedMps));
  const leg = clamp22(legLengthM, 0.4, 1.4);
  const strideLength = clamp22(
    0.35 + 0.32 * speed, GAIT22.minStrideM, GAIT22.maxStrideM);
  const cadence = speed > 0 ? speed / strideLength : 0;
  const amplitudeRad = Math.min(
    GAIT22.maxAmplitudeRad,
    Math.asin(clamp22(strideLength / (2 * leg), 0, 0.92)));
  const mode: GaitMode22 =
    speed < GAIT22.moveThresholdMps ? "parado"
      : speed < GAIT22.runThresholdMps ? "andar"
        : speed < GAIT22.sprintThresholdMps ? "correr" : "sprint";
  // Apoio longo andando (duplo apoio), curto correndo (voo).
  const dutyFactor = mode === "andar"
    ? lerp22(0.65, 0.55, smoothstep22(0.15, 2.6, speed))
    : mode === "parado" ? 0.65
      : lerp22(0.45, 0.32, smoothstep22(2.6, 7, speed));
  return {
    mode, speed, strideLength,
    cadenceStepsPerSec: cadence,
    cycleHz: cadence / 2,
    phaseRateRadPerSec: Math.PI * cadence,
    amplitudeRad, dutyFactor,
    doubleSupportFraction: Math.max(0, 2 * dutyFactor - 1),
    flightFraction: Math.max(0, 1 - 2 * dutyFactor),
  };
}

/**
 * Razão de deslize se a amplitude aplicada diferir da geométrica:
 * 0 = pé plantado; 0,2 = pé arrasta 20% da velocidade do corpo.
 * Serve p/ o pai conferir o custo de suavizar a amplitude.
 */
export function footSlideRatio22(
  speedMps: number, appliedAmplitudeRad: number,
  legLengthM: number = GAIT22.legLengthM,
): number {
  const p = gaitParams22(speedMps, legLengthM);
  if (p.speed <= 0 || p.amplitudeRad <= 0) return 0;
  const applied = Math.max(0, finite22(appliedAmplitudeRad));
  return clamp22(1 - applied / p.amplitudeRad, -1, 1);
}

export interface GaitState22 {
  phase: number;
  /** Amplitude atual (suavizada) em rad. */
  amplitude: number;
  /** 0 = no chão, 1 = pose aérea. */
  air: number;
  /** Distância acumulada no chão (m) — confere contra o mundo. */
  distanceM: number;
  /** Passos completados (inteiro, pela fase acumulada). */
  steps: number;
  /** Fase total sem wrap (rad), p/ contar passos sem erro. */
  phaseTotal: number;
}

export function initialGait22(): GaitState22 {
  return { phase: 0, amplitude: 0, air: 0, distanceM: 0, steps: 0,
    phaseTotal: 0 };
}

/**
 * Um passo de marcha. No chão e andando, a fase avança pela
 * cadência derivada; parado ou no ar, a fase congela (sem
 * deslize de arranque/parada) e amplitude/air suavizam sem
 * overshoot. dt limitado a REFINO22_BUDGETS.maxStepDtSec.
 */
export function advanceGait22(
  state: GaitState22, dtSec: number, speedMps: number,
  grounded: boolean,
): GaitState22 {
  const dt = clamp22(dtSec, 0, REFINO22_BUDGETS.maxStepDtSec);
  const p = gaitParams22(speedMps);
  const moving = grounded && p.speed >= GAIT22.moveThresholdMps;
  const phaseDelta = moving ? p.phaseRateRadPerSec * dt : 0;
  const phaseTotal = finite22(state.phaseTotal) + phaseDelta;
  const ampTarget = grounded
    ? (moving ? p.amplitudeRad *
        smoothstep22(0.1, 0.7, p.speed) : 0)
    : finite22(state.amplitude);
  return {
    phase: wrapAngle22(finite22(state.phase) + phaseDelta),
    amplitude: damp22(state.amplitude, ampTarget, 7, dt),
    air: damp22(state.air, grounded ? 0 : 1, 10, dt),
    distanceM: finite22(state.distanceM) + (moving ? p.speed * dt : 0),
    steps: Math.floor(phaseTotal / Math.PI),
    phaseTotal,
  };
}

/**
 * Offset vertical que planta a sola mais baixa no chão, forma
 * fechada sobre coxa/canela (mesma geometria do solePlantY de
 * models.ts, generalizada): pontos calcanhar/meio/dedos do pé.
 * Devolve o deslocamento do mesh (negativo do mínimo), limitado.
 */
export function solePlantY22(
  thighL: number, shinL: number, thighR: number, shinR: number,
): number {
  const leg = (thigh: number, shin: number): number => {
    const t = finite22(thigh);
    const kneeY = (GAIT22.thighLengthM + GAIT22.shinLengthM) -
      GAIT22.thighLengthM * Math.cos(t);
    const total = t + finite22(shin);
    let lowest = Infinity;
    // [py, pz] relativos ao tornozelo: calcanhar, meio, dedos.
    for (const [py, pz] of [[0, -0.11], [0, 0.02], [0.005, 0.16]] as const) {
      lowest = Math.min(lowest,
        kneeY + (py - GAIT22.shinLengthM) * Math.cos(total) -
          pz * Math.sin(total));
    }
    return lowest;
  };
  return clamp22(-Math.min(leg(thighL, shinL), leg(thighR, shinR)),
    -0.14, 0.02);
}

export interface JointPose22 { x: number; y: number; z: number }

export interface GaitPose22 {
  hipsPosition: JointPose22;
  hipsRotation: JointPose22;
  spineRotation: JointPose22;
  headRotation: JointPose22;
  thighL: JointPose22; shinL: JointPose22;
  thighR: JointPose22; shinR: JointPose22;
  upperArmL: JointPose22; forearmL: JointPose22;
  upperArmR: JointPose22; forearmR: JointPose22;
  /** Offset vertical do mesh p/ plantar a sola (some no ar). */
  solePlantY: number;
  /** Peso de apoio por pé (0..1); no chão soma ≈ 1. */
  footWeightL: number;
  footWeightR: number;
  /** Altura estimada de levantamento do pé de balanço (m, >= 0). */
  footLiftL: number;
  footLiftR: number;
}

const joint = (x = 0, y = 0, z = 0): JointPose22 => ({ x, y, z });

/**
 * Pose completa da marcha com animação secundária defasada
 * (quadril sobre o pé de apoio, ombros em contrarrotação com
 * atraso, antebraço atrasado, cabeça estabilizada). Nomes casam
 * com os ossos do rig atual; `air` (0..1) mistura p/ a pose aérea
 * simétrica. Tudo limitado: nenhum ângulo passa de ~1,3 rad.
 */
export function gaitPose22(
  phase: number, amplitudeRad: number, air01: number,
  opts: { leanRad?: number; turnRateRadPerSec?: number } = {},
): GaitPose22 {
  const ph = finite22(phase);
  const amp = clamp22(amplitudeRad, 0, GAIT22.maxAmplitudeRad);
  const air = clamp01_22(air01);
  const lean = clamp22(opts.leanRad ?? 0, -0.2, 0.35);
  const turn = clamp22(opts.turnRateRadPerSec ?? 0, -2.5, 2.5);
  const mix = (gait: number, airPose: number) => lerp22(gait, airPose, air);
  const swing = Math.sin(ph) * amp;
  const bendL = Math.pow(Math.max(0, Math.sin(ph - 1.1)), 1.2) * amp * 1.25;
  const bendR = Math.pow(Math.max(0, -Math.sin(ph - 1.1)), 1.2) * amp * 1.25;
  const lag = Math.sin(ph - 0.55) * amp;
  const lag2 = Math.sin(ph - 1.05) * amp;
  const thighLx = mix(swing, -0.18);
  const thighRx = mix(-swing, -0.18);
  const shinLx = mix(bendL, 0.65);
  const shinRx = mix(bendR, 0.65);
  // Peso de apoio: pé à frente/plantado carrega; soma 1 no chão.
  const wL = clamp01_22(0.5 + 0.5 * Math.sin(ph + 0.6));
  const lift = (bend: number) =>
    (1 - air) * Math.max(0, bend) * 0.09 * (amp > 0 ? 1 : 0);
  return {
    hipsPosition: joint(
      mix(Math.cos(ph) * amp * 0.045, 0) + turn * 0.008,
      mix(Math.abs(Math.cos(ph)) * amp * 0.02, 0), 0),
    hipsRotation: joint(
      mix(Math.sin(ph * 2) * amp * 0.03, 0),
      mix(Math.sin(ph) * amp * 0.16, 0) + turn * 0.03 * (1 - air),
      mix(Math.cos(ph) * amp * 0.085, 0)),
    spineRotation: joint(
      mix(amp * 0.14 + lean + Math.sin(ph * 2 - 0.5) * amp * 0.035, 0.16),
      mix(-lag * 0.13, 0),
      mix(-Math.cos(ph - 0.35) * amp * 0.055, 0) - turn * 0.02),
    headRotation: joint(
      mix(-amp * 0.09, -0.08),
      mix(lag2 * 0.05, 0) + turn * 0.06,
      mix(Math.cos(ph - 0.35) * amp * 0.04, 0) + turn * 0.02),
    thighL: joint(thighLx, 0, mix(Math.cos(ph) * amp * 0.05, 0.03)),
    shinL: joint(shinLx, 0, 0),
    thighR: joint(thighRx, 0, mix(Math.cos(ph) * amp * 0.05, -0.03)),
    shinR: joint(shinRx, 0, 0),
    upperArmL: joint(mix(-lag * 0.72, -0.85), 0,
      mix(0.06 + Math.cos(ph - 0.4) * amp * 0.07, 0.18)),
    forearmL: joint(mix(-0.22 - Math.max(0, lag2) * 0.55, -0.35), 0, 0),
    upperArmR: joint(mix(lag * 0.72, -0.85), 0,
      mix(-0.06 - Math.cos(ph - 0.4) * amp * 0.07, -0.18)),
    forearmR: joint(mix(-0.22 - Math.max(0, -lag2) * 0.55, -0.35), 0, 0),
    solePlantY: solePlantY22(thighLx, shinLx, thighRx, shinRx) * (1 - air),
    footWeightL: (1 - air) * wL,
    footWeightR: (1 - air) * (1 - wL),
    footLiftL: lift(bendL),
    footLiftR: lift(bendR),
  };
}

// ------------------------------------------------------------------
// Mãos grip/open (parâmetros p/ mão por partes — ver limite GLB)
// ------------------------------------------------------------------

export type HandContext22 =
  | "volante" | "segurando" | "gesticulando" | "repouso" | "apoiando";

export interface HandPose22 {
  side: Side22;
  /** 0 = aberta, 1 = grip fechado. */
  grip: number;
  /**
   * Curl por dedo [polegar, indicador, médio, anelar, mínimo],
   * cada um 0..1 — só p/ mão por partes/proxy (limite declarado).
   */
  fingerCurl: readonly [number, number, number, number, number];
  /** Oposição do polegar 0..1 (fecha sobre o objeto no grip). */
  thumbOpposition: number;
  /** Abertura entre dedos (rad, maior com a mão aberta). */
  fingerSpreadRad: number;
  wristPitchRad: number;
  wristRollRad: number;
  /** Pronação do antebraço (rad), sinal espelhado por lado. */
  forearmPronationRad: number;
  /** Deslocamento da palma p/ dentro do objeto (m, contido). */
  palmInsetM: number;
}

/** Grip alvo por contexto; volante aperta com esterço/velocidade. */
export function gripTarget22(
  context: HandContext22,
  opts: { steer01?: number; speedMps?: number } = {},
): number {
  const steer = clamp01_22(Math.abs(finite22(opts.steer01 ?? 0)));
  const speed = Math.max(0, finite22(opts.speedMps ?? 0));
  switch (context) {
    case "volante":
      return clamp01_22(0.72 + 0.2 * steer +
        0.08 * smoothstep22(0, 12, speed));
    case "segurando": return 0.9;
    case "apoiando": return 0.25;
    case "gesticulando": return 0.18;
    case "repouso": return 0.32;
  }
}

/** Avança o grip sem overshoot; fechar é mais rápido que abrir. */
export function advanceGrip22(
  current: number, target: number, dtSec: number,
): number {
  const c = clamp01_22(current);
  const t = clamp01_22(target);
  return clamp01_22(damp22(c, t, t > c ? 9 : 5,
    clamp22(dtSec, 0, REFINO22_BUDGETS.maxStepDtSec)));
}

export function handPose22(
  grip01: number, side: Side22, context: HandContext22 = "repouso",
): HandPose22 {
  const grip = clamp01_22(grip01);
  const eased = grip * grip * (3 - 2 * grip);
  const sign = side === "L" ? 1 : -1;
  // Dedos fecham em cascata (mínimo fecha mais), polegar opõe.
  const curl = (base: number, gain: number) =>
    clamp01_22(base + eased * gain);
  const onWheel = context === "volante";
  return {
    side, grip,
    fingerCurl: [
      curl(0.08, 0.72), curl(0.05, 0.88), curl(0.05, 0.92),
      curl(0.06, 0.95), curl(0.08, 0.97),
    ],
    thumbOpposition: clamp01_22(0.15 + eased * 0.8),
    fingerSpreadRad: lerp22(0.16, 0.02, eased),
    wristPitchRad: lerp22(onWheel ? -0.12 : 0.05,
      onWheel ? -0.28 : -0.18, eased),
    wristRollRad: sign * lerp22(0.06, onWheel ? 0.3 : 0.14, eased),
    forearmPronationRad: sign * lerp22(0.1, onWheel ? 0.55 : 0.35, eased),
    palmInsetM: eased * 0.018,
  };
}

// ------------------------------------------------------------------
// Roupa: sway contido (mola amortecida p/ peça separada)
// ------------------------------------------------------------------

export interface ClothChannel22 { offset: number; velocity: number }
export interface ClothState22 {
  /** Barra da camisa/jeans: deslocamento lateral/longitudinal (m). */
  hemX: ClothChannel22;
  hemZ: ClothChannel22;
  sleeveL: ClothChannel22;
  sleeveR: ClothChannel22;
}

export const CLOTH22 = {
  hemMaxOffsetM: 0.06,
  sleeveMaxOffsetM: 0.035,
  /** Frequência natural (Hz) e amortecimento subcrítico contido. */
  naturalHz: 2.2,
  dampingRatio: 0.38,
} as const;

export function initialCloth22(): ClothState22 {
  const ch = (): ClothChannel22 => ({ offset: 0, velocity: 0 });
  return { hemX: ch(), hemZ: ch(), sleeveL: ch(), sleeveR: ch() };
}

function clothChannelStep(
  ch: ClothChannel22, target: number, maxOffset: number, dt: number,
): ClothChannel22 {
  const omega = 2 * Math.PI * CLOTH22.naturalHz;
  const accel = omega * omega * (clamp22(target, -maxOffset, maxOffset) -
      finite22(ch.offset)) -
    2 * CLOTH22.dampingRatio * omega * finite22(ch.velocity);
  const velocity = clamp22(finite22(ch.velocity) + accel * dt, -1.2, 1.2);
  const offset = clamp22(finite22(ch.offset) + velocity * dt,
    -maxOffset, maxOffset);
  // Bateu no teto: mata a velocidade p/ não tremer contra o limite.
  return { offset, velocity: Math.abs(offset) >= maxOffset ? 0 : velocity };
}

export interface ClothInput22 {
  speedMps: number;
  /** Aceleração do corpo (m/s²): roupa atrasa contra ela. */
  accelX?: number;
  accelZ?: number;
  /** Vento relativo (m/s) no referencial do corpo. */
  windX?: number;
  windZ?: number;
  turnRateRadPerSec?: number;
  gaitPhase?: number;
  gaitAmplitude?: number;
}

/**
 * Um passo de sway. Alvo = atraso contra aceleração/vento + balanço
 * da marcha defasado; mola subcrítica com teto duro por canal.
 * Parado e sem vento, decai p/ ~0 (sem sway eterno).
 */
export function clothSwayStep22(
  state: ClothState22, dtSec: number, input: ClothInput22,
): ClothState22 {
  const dt = clamp22(dtSec, 0, REFINO22_BUDGETS.maxStepDtSec);
  const speed = Math.max(0, finite22(input.speedMps));
  const phase = finite22(input.gaitPhase ?? 0);
  const amp = clamp22(input.gaitAmplitude ?? 0, 0, 1);
  const drag = 0.004 * speed; // tecido arrasta p/ trás correndo
  const hemTargetX = clamp22(
    -finite22(input.accelX ?? 0) * 0.008 +
      finite22(input.windX ?? 0) * 0.006 +
      Math.cos(phase - 0.8) * amp * 0.02 +
      clamp22(input.turnRateRadPerSec ?? 0, -2.5, 2.5) * 0.012,
    -CLOTH22.hemMaxOffsetM, CLOTH22.hemMaxOffsetM);
  const hemTargetZ = clamp22(
    -drag - finite22(input.accelZ ?? 0) * 0.008 +
      finite22(input.windZ ?? 0) * 0.006 +
      Math.sin(phase * 2 - 1.0) * amp * 0.012,
    -CLOTH22.hemMaxOffsetM, CLOTH22.hemMaxOffsetM);
  const sleeve = (sidePhase: number) => clamp22(
    Math.sin(phase - 1.3 + sidePhase) * amp * 0.018 - drag * 0.5,
    -CLOTH22.sleeveMaxOffsetM, CLOTH22.sleeveMaxOffsetM);
  return {
    hemX: clothChannelStep(state.hemX, hemTargetX,
      CLOTH22.hemMaxOffsetM, dt),
    hemZ: clothChannelStep(state.hemZ, hemTargetZ,
      CLOTH22.hemMaxOffsetM, dt),
    sleeveL: clothChannelStep(state.sleeveL, sleeve(0),
      CLOTH22.sleeveMaxOffsetM, dt),
    sleeveR: clothChannelStep(state.sleeveR, sleeve(Math.PI),
      CLOTH22.sleeveMaxOffsetM, dt),
  };
}

// ------------------------------------------------------------------
// Sombra de contato por altura/luz (parâmetros p/ o blob existente)
// ------------------------------------------------------------------

export interface ContactShadowInput22 {
  kind: "avatar" | "carro";
  /** Altura do corpo sobre o solo (m): pulo, suspensão, meio-fio. */
  heightAboveGroundM: number;
  /** Elevação do sol (graus; <= 0 = noite/sem sol direto). */
  sunElevationDeg: number;
  /** Azimute do sol (rad): direção horizontal P/ o sol (x=sin, z=cos). */
  sunAzimuthRad: number;
  /** 0 = noite fechada, 1 = dia claro (fator do ciclo do pai). */
  dayFactor01: number;
  footprintWidthM: number;
  footprintDepthM: number;
}

export interface ContactShadow22 {
  /** Opacidade total do blob (0..0,97). */
  opacity: number;
  coreOpacity: number;
  haloOpacity: number;
  /** Escala do blob sobre a pegada base (>= 1, cresce com altura). */
  scaleX: number;
  scaleZ: number;
  /** Deslocamento do centro no solo (m), longe do sol, com teto. */
  offsetX: number;
  offsetZ: number;
  /** Suavidade da borda 0..1 (maior = mais difusa). */
  softness: number;
  visible: boolean;
}

export const SHADOW22 = {
  maxOpacity: 0.97,
  /** Teto do deslocamento: sombra não foge do corpo. */
  maxOffsetM: 1.6,
  maxScale: 2.4,
} as const;

export function contactShadow22(
  input: ContactShadowInput22,
): ContactShadow22 {
  const h = clamp22(input.heightAboveGroundM, 0, 6);
  const day = clamp01_22(input.dayFactor01);
  const elevDeg = finite22(input.sunElevationDeg);
  const sunUp = elevDeg > 1;
  // Altura espalha e clareia; dia forte ancora, noite quase some
  // (resta um núcleo fraco de luz ambiente p/ não flutuar).
  const heightFade = 1 / (1 + h * 0.9);
  const light = sunUp ? 0.25 + 0.75 * day : 0.16 * day + 0.05;
  const opacity = clamp22(
    SHADOW22.maxOpacity * heightFade * light, 0, SHADOW22.maxOpacity);
  const spread = Math.min(SHADOW22.maxScale, 1 + h * 0.22);
  // Sol baixo alonga na direção contrária ao sol; teto duro.
  let offsetX = 0;
  let offsetZ = 0;
  let elongate = 1;
  if (sunUp && h > 0) {
    const elev = Math.max(0.08, elevDeg * Math.PI / 180);
    const dist = Math.min(SHADOW22.maxOffsetM, h / Math.tan(elev));
    const az = finite22(input.sunAzimuthRad);
    offsetX = -Math.sin(az) * dist;
    offsetZ = -Math.cos(az) * dist;
    elongate = 1 + Math.min(0.9, dist * 0.35);
  }
  const baseW = Math.max(0.05, finite22(input.footprintWidthM, 0.5));
  const baseD = Math.max(0.05, finite22(input.footprintDepthM, 0.5));
  void baseW; void baseD; // pegada é do pai; aqui só escala relativa
  return {
    opacity,
    coreOpacity: clamp01_22(opacity * (input.kind === "carro" ? 1 : 0.92)),
    haloOpacity: clamp01_22(opacity * 0.45),
    scaleX: spread,
    scaleZ: Math.min(SHADOW22.maxScale, spread * elongate),
    offsetX, offsetZ,
    softness: clamp01_22(0.25 + h * 0.18 + (sunUp ? 0 : 0.3)),
    visible: opacity > 0.02,
  };
}

// ------------------------------------------------------------------
// Porta/interior: máquina de estados só visual (limite declarado)
// ------------------------------------------------------------------

export type DoorPhase22 =
  | "fechada" | "abrindo" | "aberta" | "fechando" | "entreaberta";
export type DoorMode22 =
  | "porta-visual" | "so-reveal-interior" | "indisponivel";
export type DoorEvent22 =
  | "abrir" | "fechar" | "alternar" | "travar" | "destravar";

export interface DoorFeasibility22 {
  mode: DoorMode22;
  /** Ângulo máximo honesto: 0 sem peça de porta separada + pivô. */
  maxAngleRad: number;
  /** Interior pode ser revelado (cockpit/peças existentes). */
  interiorRevealPossible: boolean;
  reasons: readonly string[];
}

/**
 * Decide o que é viável SEM inventar rig. Porta visual exige peça
 * separada E pivô de dobradiça declarados pelo pai; sem isso, só
 * reveal de interior (fade/câmera); sem interior, indisponível.
 */
export function doorFeasibility22(input: {
  hasSeparateDoorMesh: boolean;
  hasHingePivot: boolean;
  hasInteriorMesh: boolean;
  maxAngleRad?: number;
}): DoorFeasibility22 {
  const reasons: string[] = [];
  if (input.hasSeparateDoorMesh && input.hasHingePivot) {
    return {
      mode: "porta-visual",
      maxAngleRad: clamp22(input.maxAngleRad ?? 1.05, 0.2, 1.35),
      interiorRevealPossible: input.hasInteriorMesh,
      reasons: ["peca de porta separada com pivo declarado pelo pai"],
    };
  }
  if (!input.hasSeparateDoorMesh) {
    reasons.push("carroceria GLB em casca unica: sem malha de porta");
  }
  if (!input.hasHingePivot) {
    reasons.push("sem pivo de dobradica declarado: nao inventar rig");
  }
  if (input.hasInteriorMesh) {
    reasons.push("reveal visual do interior/cockpit existente");
    return { mode: "so-reveal-interior", maxAngleRad: 0,
      interiorRevealPossible: true, reasons };
  }
  reasons.push("sem interior existente p/ revelar");
  return { mode: "indisponivel", maxAngleRad: 0,
    interiorRevealPossible: false, reasons };
}

export interface DoorState22 {
  phase: DoorPhase22;
  /** 0 fechada .. 1 aberta (progresso da transição). */
  openness: number;
  /** Ângulo da peça (rad); 0 sempre no modo só-reveal. */
  angleRad: number;
  /** Reveal do interior 0..1 (fade cockpit/carroceria/câmera). */
  interiorReveal: number;
  locked: boolean;
  /** Só pode dirigir com a porta fechada (ou indisponível). */
  canDrive: boolean;
  /** Eventos da última transição ("destrava", "latch", ...). */
  events: readonly string[];
}

export function initialDoor22(): DoorState22 {
  return { phase: "fechada", openness: 0, angleRad: 0,
    interiorReveal: 0, locked: false, canDrive: true, events: [] };
}

export const DOOR22 = {
  /** Acima disto a porta não abre (carro andando). */
  maxOpenSpeedMps: 0.5,
  openDurationSec: 0.9,
  closeDurationSec: 0.7,
} as const;

/**
 * Um passo da porta. Guardas: travada não abre; andando não abre;
 * modo indisponível não faz nada; modo só-reveal nunca gira ângulo.
 * Fechar até o fim emite "latch" e libera dirigir.
 */
export function doorStep22(
  state: DoorState22, event: DoorEvent22 | null, dtSec: number,
  feasibility: DoorFeasibility22, vehicleSpeedMps: number,
): DoorState22 {
  const dt = clamp22(dtSec, 0, REFINO22_BUDGETS.maxStepDtSec);
  const speed = Math.abs(finite22(vehicleSpeedMps));
  const events: string[] = [];
  let locked = state.locked;
  let phase = state.phase;
  let openness = clamp01_22(state.openness);

  if (feasibility.mode === "indisponivel") {
    return { ...initialDoor22(), locked, events: ["indisponivel"] };
  }
  if (event === "travar" && openness === 0) {
    locked = true; events.push("trava");
  } else if (event === "destravar" && locked) {
    locked = false; events.push("destrava");
  } else if (event === "abrir" || (event === "alternar" &&
      (phase === "fechada" || phase === "fechando"))) {
    if (locked) events.push("recusado-travada");
    else if (speed > DOOR22.maxOpenSpeedMps) {
      events.push("recusado-andando");
    } else if (phase !== "aberta") {
      phase = "abrindo"; events.push("abrindo");
    }
  } else if (event === "fechar" || (event === "alternar" &&
      (phase === "aberta" || phase === "abrindo" ||
        phase === "entreaberta"))) {
    if (phase !== "fechada") { phase = "fechando"; events.push("fechando"); }
  }

  if (phase === "abrindo") {
    openness = clamp01_22(openness + dt / DOOR22.openDurationSec);
    if (openness >= 1) { phase = "aberta"; events.push("aberta"); }
  } else if (phase === "fechando") {
    openness = clamp01_22(openness - dt / DOOR22.closeDurationSec);
    if (openness <= 0) {
      phase = "fechada"; events.push("latch");
    }
  } else if (phase === "aberta") openness = 1;
  else if (phase === "fechada") openness = 0;
  else if (phase === "entreaberta") {
    openness = clamp22(openness, 0.05, 0.6);
  }

  // Ease da peça: sai devagar, encosta sem bater (exceto latch).
  const eased = openness * openness * (3 - 2 * openness);
  return {
    phase, openness,
    angleRad: feasibility.mode === "porta-visual"
      ? eased * feasibility.maxAngleRad : 0,
    interiorReveal: feasibility.interiorRevealPossible ? eased : 0,
    locked,
    canDrive: phase === "fechada" && openness === 0,
    events,
  };
}

// ------------------------------------------------------------------
// NPC/tráfego: parâmetros de credibilidade (headway, jerk, intenção)
// ------------------------------------------------------------------

export const TRAFFIC22 = {
  /** Headway temporal desejado (s) e vão mínimo parado (m). */
  desiredHeadwaySec: 1.4,
  minGapM: 2.2,
  maxAccelMps2: 2.2,
  comfortableBrakeMps2: 2.6,
  maxBrakeMps2: 5.5,
  /** Jerk (m/s³): freio crível não liga/desliga instantâneo. */
  maxJerkMps3: 3.5,
  emergencyJerkMps3: 9,
  reactionTimeSec: 0.7,
  /** Aceleração lateral confortável em curva (m/s²). */
  maxLateralAccelMps2: 2.8,
} as const;

export interface TrafficParams22 {
  desiredHeadwaySec: number;
  minGapM: number;
  maxAccelMps2: number;
  comfortableBrakeMps2: number;
  maxBrakeMps2: number;
  maxJerkMps3: number;
}

export function trafficParams22(
  overrides: Partial<TrafficParams22> = {},
): TrafficParams22 {
  return {
    desiredHeadwaySec: clamp22(
      overrides.desiredHeadwaySec ?? TRAFFIC22.desiredHeadwaySec, 0.6, 3),
    minGapM: clamp22(overrides.minGapM ?? TRAFFIC22.minGapM, 0.8, 6),
    maxAccelMps2: clamp22(
      overrides.maxAccelMps2 ?? TRAFFIC22.maxAccelMps2, 0.5, 4),
    comfortableBrakeMps2: clamp22(
      overrides.comfortableBrakeMps2 ?? TRAFFIC22.comfortableBrakeMps2,
      0.8, 5),
    maxBrakeMps2: clamp22(
      overrides.maxBrakeMps2 ?? TRAFFIC22.maxBrakeMps2, 2, 9),
    maxJerkMps3: clamp22(
      overrides.maxJerkMps3 ?? TRAFFIC22.maxJerkMps3, 1, 12),
  };
}

/** Vão desejado (m) p/ a velocidade: mínimo + headway temporal. */
export function desiredGap22(
  speedMps: number, params: TrafficParams22 = trafficParams22(),
): number {
  return params.minGapM +
    Math.max(0, finite22(speedMps)) * params.desiredHeadwaySec;
}

/** Headway temporal atual (s); parado com vão = Infinity honesto. */
export function timeHeadway22(gapM: number, speedMps: number): number {
  const gap = finite22(gapM);
  const speed = Math.max(0, finite22(speedMps));
  if (speed < 0.05) return gap > 0 ? Infinity : 0;
  return gap / speed;
}

/** Distância de parada (m): reação + frenagem a decel constante. */
export function stoppingDistance22(
  speedMps: number, decelMps2: number = TRAFFIC22.comfortableBrakeMps2,
  reactionSec: number = TRAFFIC22.reactionTimeSec,
): number {
  const v = Math.max(0, finite22(speedMps));
  const a = Math.max(0.2, finite22(decelMps2, TRAFFIC22.comfortableBrakeMps2));
  return v * Math.max(0, finite22(reactionSec)) + (v * v) / (2 * a);
}

/** Velocidade crível em curva (m/s): sqrt(aLat * raio), com teto. */
export function curveSpeed22(
  radiusM: number, speedLimitMps: number,
  maxLateralAccelMps2: number = TRAFFIC22.maxLateralAccelMps2,
): number {
  const r = Math.max(1, finite22(radiusM, 1));
  const a = clamp22(maxLateralAccelMps2, 0.5, 6);
  return Math.min(Math.max(0, finite22(speedLimitMps)), Math.sqrt(a * r));
}

/**
 * Aceleração IDM (Intelligent Driver Model) limitada: livre acelera
 * p/ a velocidade desejada; com líder, mantém vão/headway e freia
 * progressivo. gap <= 0 ou fechamento inevitável = freio máximo.
 * É parâmetro de credibilidade, não garantia anti-colisão.
 */
export function idmAcceleration22(input: {
  speedMps: number;
  desiredSpeedMps: number;
  /** Vão até o líder (m); null/undefined = via livre. */
  gapM?: number | null;
  leaderSpeedMps?: number;
  params?: TrafficParams22;
}): number {
  const p = input.params ?? trafficParams22();
  const v = Math.max(0, finite22(input.speedMps));
  const v0 = Math.max(0.1, finite22(input.desiredSpeedMps, 0.1));
  const free = p.maxAccelMps2 * (1 - Math.pow(v / v0, 4));
  if (input.gapM === null || input.gapM === undefined) {
    return clamp22(free, -p.maxBrakeMps2, p.maxAccelMps2);
  }
  const gap = finite22(input.gapM);
  if (gap <= 0.05) return -p.maxBrakeMps2;
  const dv = v - Math.max(0, finite22(input.leaderSpeedMps ?? v));
  const sStar = p.minGapM + v * p.desiredHeadwaySec +
    (v * dv) / (2 * Math.sqrt(p.maxAccelMps2 * p.comfortableBrakeMps2));
  const interaction = -p.maxAccelMps2 *
    Math.pow(Math.max(0, sStar) / gap, 2);
  return clamp22(free + interaction, -p.maxBrakeMps2, p.maxAccelMps2);
}

/** Limita a variação de aceleração (jerk) num passo. */
export function limitJerk22(
  prevAccelMps2: number, targetAccelMps2: number, dtSec: number,
  maxJerkMps3: number = TRAFFIC22.maxJerkMps3,
  emergency = false,
): number {
  const dt = clamp22(dtSec, 0, 0.25);
  const jerk = emergency
    ? Math.max(TRAFFIC22.emergencyJerkMps3, finite22(maxJerkMps3))
    : clamp22(maxJerkMps3, 0.5, 20);
  const prev = finite22(prevAccelMps2);
  const delta = clamp22(finite22(targetAccelMps2, prev) - prev,
    -jerk * dt, jerk * dt);
  return prev + delta;
}

export interface FollowState22 {
  speedMps: number;
  accelMps2: number;
  gapM: number;
}

export interface FollowStep22 extends FollowState22 {
  /** Deceleração que seria necessária p/ não bater (m/s², >= 0). */
  requiredDecelMps2: number;
  /** true se nem o freio máximo evita o toque neste estado. */
  collisionUnavoidable: boolean;
  headwaySec: number;
}

/**
 * Um passo longitudinal seguindo um líder: IDM -> jerk -> integra.
 * Velocidade nunca negativa; vão pode fechar se o estado já era
 * inevitável (flag honesta em vez de teleporte p/ trás).
 */
export function followStep22(
  state: FollowState22, dtSec: number,
  input: {
    desiredSpeedMps: number;
    leaderSpeedMps: number;
    params?: TrafficParams22;
  },
): FollowStep22 {
  const p = input.params ?? trafficParams22();
  const dt = clamp22(dtSec, 0, 0.25);
  const speed = Math.max(0, finite22(state.speedMps));
  const gap = finite22(state.gapM);
  const leader = Math.max(0, finite22(input.leaderSpeedMps));
  const closing = speed - leader;
  const requiredDecel = closing > 0 && gap > 0
    ? (closing * closing) / (2 * gap) : 0;
  const emergency = requiredDecel > p.comfortableBrakeMps2;
  const target = idmAcceleration22({
    speedMps: speed, desiredSpeedMps: input.desiredSpeedMps,
    gapM: gap, leaderSpeedMps: leader, params: p,
  });
  const accel = limitJerk22(state.accelMps2, target, dt,
    p.maxJerkMps3, emergency);
  const nextSpeed = Math.max(0, speed + accel * dt);
  const nextGap = gap + (leader - (speed + nextSpeed) / 2) * dt;
  return {
    speedMps: nextSpeed, accelMps2: accel, gapM: nextGap,
    requiredDecelMps2: requiredDecel,
    collisionUnavoidable: requiredDecel > p.maxBrakeMps2 && gap > 0,
    headwaySec: timeHeadway22(nextGap, nextSpeed),
  };
}

// -- Intenção do pedestre -------------------------------------------

export type PedestrianIntentState22 =
  | "afastando" | "esperando" | "pretende-atravessar" | "atravessando";

export interface PedestrianIntent22 {
  state: PedestrianIntentState22;
  /** 0..1: força do sinal de que vai atravessar. */
  intentScore: number;
  /** Confiança da leitura 0..1 (sinais conflitantes = baixa). */
  confidence: number;
  /** Motorista deve ceder (intenção alta perto da guia/faixa). */
  driverShouldYield: boolean;
  /** Vão temporal (s) que este pedestre tende a exigir. */
  requiredGapSec: number;
}

/**
 * Leitura determinística de intenção a partir de sinais que o pai
 * já tem (posição na guia, rumo, olhar, espera). Não inventa
 * percepção: sem sinal, intenção baixa e confiança baixa.
 */
export function pedestrianIntent22(input: {
  /** Distância até a guia/faixa (m); 0 = na borda. */
  distanceToCurbM: number;
  /** Alinhamento do rumo com a travessia: -1 afastando, 1 p/ faixa. */
  headingAlignment: number;
  speedMps: number;
  /** Olhando p/ o tráfego/faixa (sinal do pai, se tiver). */
  lookingTowardTraffic?: boolean;
  /** Tempo esperando na guia (s): impaciência sobe a intenção. */
  waitTimeSec?: number;
  /** Já está sobre a pista/faixa. */
  onCrosswalk?: boolean;
  /** Largura a atravessar (m), p/ o vão exigido. */
  crossingWidthM?: number;
}): PedestrianIntent22 {
  const dist = Math.max(0, finite22(input.distanceToCurbM, 99));
  const align = clamp22(input.headingAlignment, -1, 1);
  const speed = Math.max(0, finite22(input.speedMps));
  const wait = Math.max(0, finite22(input.waitTimeSec ?? 0));
  const width = clamp22(input.crossingWidthM ?? 7, 2, 30);
  const nearCurb = 1 - smoothstep22(0, 3.5, dist);
  const movingToward = clamp01_22(align) *
    smoothstep22(0.1, 0.9, speed);
  let score = 0.45 * nearCurb + 0.35 * movingToward +
    (input.lookingTowardTraffic ? 0.12 : 0) +
    0.15 * smoothstep22(2, 14, wait) * nearCurb;
  if (align < -0.35 && speed > 0.3) score *= 0.25;
  score = clamp01_22(score);
  const conflict = nearCurb > 0.6 && align < -0.35;
  const state: PedestrianIntentState22 = input.onCrosswalk
    ? "atravessando"
    : align < -0.35 && speed > 0.3 && dist > 0.4 ? "afastando"
      : score >= 0.55 ? "pretende-atravessar" : "esperando";
  const walkSpeed = clamp22(speed > 0.3 ? speed : 1.25, 0.7, 2.2);
  return {
    state,
    intentScore: input.onCrosswalk ? 1 : score,
    confidence: conflict ? 0.35
      : clamp01_22(0.45 + 0.4 * Math.abs(align) +
          (input.lookingTowardTraffic ? 0.15 : 0)),
    driverShouldYield: Boolean(input.onCrosswalk) ||
      (score >= 0.55 && dist <= 1.2),
    requiredGapSec: width / walkSpeed + 1.2,
  };
}

/**
 * O pedestre aceita o vão? Compara tempo de travessia + margem com
 * a chegada do veículo. Veículo parado/longe = aceita; chegando
 * antes da margem = espera. Sem veículo, aceita.
 */
export function pedestrianGapAcceptance22(input: {
  crossingWidthM: number;
  pedestrianSpeedMps: number;
  vehicleDistanceM?: number | null;
  vehicleSpeedMps?: number;
  safetyMarginSec?: number;
}): { accepts: boolean; crossingTimeSec: number;
     vehicleArrivalSec: number } {
  const width = clamp22(input.crossingWidthM, 1, 40);
  const pedSpeed = clamp22(input.pedestrianSpeedMps, 0.4, 3);
  const crossingTimeSec = width / pedSpeed;
  const margin = clamp22(input.safetyMarginSec ?? 1.2, 0, 5);
  if (input.vehicleDistanceM === null ||
      input.vehicleDistanceM === undefined) {
    return { accepts: true, crossingTimeSec, vehicleArrivalSec: Infinity };
  }
  const vDist = Math.max(0, finite22(input.vehicleDistanceM));
  const vSpeed = Math.max(0, finite22(input.vehicleSpeedMps ?? 0));
  const arrival = vSpeed < 0.1 ? Infinity : vDist / vSpeed;
  return {
    accepts: arrival >= crossingTimeSec + margin,
    crossingTimeSec, vehicleArrivalSec: arrival,
  };
}

/**
 * Nota de credibilidade de uma amostra de tráfego 0..1 (penaliza
 * headway curto, jerk alto, freio brusco sem emergência e invasão
 * lateral). P/ auditoria/ajuste do pai — não é nota de trânsito real.
 */
export function npcCredibilityScore22(sample: {
  headwaySec: number;
  jerkMps3: number;
  accelMps2: number;
  lateralOffsetM?: number;
  emergency?: boolean;
}): number {
  let score = 1;
  const headway = finite22(sample.headwaySec, 99);
  if (headway < TRAFFIC22.desiredHeadwaySec) {
    score -= 0.45 * (1 - Math.max(0, headway) /
      TRAFFIC22.desiredHeadwaySec);
  }
  const jerkLimit = sample.emergency
    ? TRAFFIC22.emergencyJerkMps3 : TRAFFIC22.maxJerkMps3;
  const jerk = Math.abs(finite22(sample.jerkMps3));
  if (jerk > jerkLimit) score -= Math.min(0.3, (jerk - jerkLimit) * 0.05);
  const accel = finite22(sample.accelMps2);
  if (accel < -TRAFFIC22.comfortableBrakeMps2 && !sample.emergency) {
    score -= Math.min(0.25,
      (-accel - TRAFFIC22.comfortableBrakeMps2) * 0.08);
  }
  const lateral = Math.abs(finite22(sample.lateralOffsetM ?? 0));
  if (lateral > 0.35) score -= Math.min(0.2, (lateral - 0.35) * 0.3);
  return clamp01_22(score);
}

// ------------------------------------------------------------------
// Câmera: clamp de colisão / no-clip (matemática pura)
// ------------------------------------------------------------------

const vec3 = (x: number, y: number, z: number): Vec3_22 => ({ x, y, z });

function normalize3(v: Vec3_22): Vec3_22 {
  const len = Math.hypot(finite22(v.x), finite22(v.y), finite22(v.z));
  if (len < 1e-9) return vec3(0, 0, 1);
  return vec3(v.x / len, v.y / len, v.z / len);
}

/**
 * Raio x AABB (slab). Devolve a distância t >= 0 da primeira
 * entrada, 0 se a origem já está dentro, ou null sem impacto.
 * `expandM` infla a caixa (raio da câmera = esfera varrida
 * conservadora: pode parar um pouco antes, nunca atravessa).
 */
export function rayAabb22(
  origin: Vec3_22, direction: Vec3_22, box: Aabb22, expandM = 0,
): number | null {
  const dir = normalize3(direction);
  const e = Math.max(0, finite22(expandM));
  let tMin = 0;
  let tMax = Infinity;
  const axes = ["x", "y", "z"] as const;
  for (const axis of axes) {
    const o = finite22(origin[axis]);
    const d = dir[axis];
    const lo = Math.min(finite22(box.min[axis]), finite22(box.max[axis])) - e;
    const hi = Math.max(finite22(box.min[axis]), finite22(box.max[axis])) + e;
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) return null;
      continue;
    }
    let t1 = (lo - o) / d;
    let t2 = (hi - o) / d;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }
  return tMin;
}

/** Raio x esfera: t da primeira entrada, 0 dentro, null sem impacto. */
export function raySphere22(
  origin: Vec3_22, direction: Vec3_22, sphere: Sphere22, expandM = 0,
): number | null {
  const dir = normalize3(direction);
  const r = Math.max(0, finite22(sphere.radius)) +
    Math.max(0, finite22(expandM));
  const ox = finite22(origin.x) - finite22(sphere.center.x);
  const oy = finite22(origin.y) - finite22(sphere.center.y);
  const oz = finite22(origin.z) - finite22(sphere.center.z);
  const b = ox * dir.x + oy * dir.y + oz * dir.z;
  const c = ox * ox + oy * oy + oz * oz - r * r;
  if (c <= 0) return 0;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : null;
}

export interface CameraBoomInput22 {
  /** Ponto olhado (cabeça/avatar/carro). */
  target: Vec3_22;
  /** Direção do alvo P/ a câmera desejada (será normalizada). */
  direction: Vec3_22;
  desiredDistanceM: number;
  /** Distância mínima preferida; colisão pode forçar abaixo dela. */
  minDistanceM?: number;
  /** Raio de folga da câmera (near + margem): no-clip de verdade. */
  cameraRadiusM?: number;
  boxes?: readonly Aabb22[];
  spheres?: readonly Sphere22[];
}

export interface CameraBoom22 {
  position: Vec3_22;
  /** Distância final alvo->câmera (m). */
  distanceM: number;
  /** true se algum obstáculo encurtou o boom. */
  clampedByCollision: boolean;
  /** true se nem a distância mínima coube (perto de parede). */
  belowMinDistance: boolean;
  /** true se o alvo já está dentro de obstáculo expandido. */
  targetInsideObstacle: boolean;
  /** Obstáculos além do teto foram ignorados (pai pré-filtra). */
  truncatedObstacles: boolean;
  obstaclesChecked: number;
}

/**
 * Boom de câmera sem atravessar parede: varre o segmento
 * alvo->câmera desejada contra caixas/esferas expandidas pelo
 * raio da câmera e para antes do primeiro impacto. Prioridade é
 * no-clip: se a parede está mais perto que a distância mínima, a
 * câmera encurta abaixo do mínimo (flag) em vez de entrar na
 * parede; piso duro de 0,05 m p/ não colar no alvo.
 */
export function cameraBoom22(input: CameraBoomInput22): CameraBoom22 {
  const target = vec3(finite22(input.target.x), finite22(input.target.y),
    finite22(input.target.z));
  const dir = normalize3(input.direction);
  const desired = clamp22(input.desiredDistanceM, 0.05, 60);
  const minDist = clamp22(input.minDistanceM ?? 0.6, 0.05, desired);
  const radius = clamp22(input.cameraRadiusM ?? 0.18, 0, 1);
  const boxes = input.boxes ?? [];
  const spheres = input.spheres ?? [];
  const total = boxes.length + spheres.length;
  const budget = REFINO22_BUDGETS.cameraObstaclesMax;
  let nearest = Infinity;
  let checked = 0;
  for (const box of boxes) {
    if (checked >= budget) break;
    checked++;
    const t = rayAabb22(target, dir, box, radius);
    if (t !== null && t < nearest) nearest = t;
  }
  for (const sphere of spheres) {
    if (checked >= budget) break;
    checked++;
    const t = raySphere22(target, dir, sphere, radius);
    if (t !== null && t < nearest) nearest = t;
  }
  const targetInside = nearest === 0;
  let distance = desired;
  let clamped = false;
  if (nearest < desired) {
    clamped = true;
    // Para um fio antes da superfície expandida.
    distance = Math.max(0.05, nearest - 0.01);
  }
  return {
    position: vec3(
      target.x + dir.x * distance,
      target.y + dir.y * distance,
      target.z + dir.z * distance),
    distanceM: distance,
    clampedByCollision: clamped,
    belowMinDistance: distance < minDist,
    targetInsideObstacle: targetInside,
    truncatedObstacles: total > budget,
    obstaclesChecked: checked,
  };
}

/** Segmento livre de obstáculo expandido? (linha de visão/boom). */
export function segmentClear22(
  from: Vec3_22, to: Vec3_22,
  boxes: readonly Aabb22[] = [], spheres: readonly Sphere22[] = [],
  radiusM = 0,
): boolean {
  const delta = vec3(to.x - from.x, to.y - from.y, to.z - from.z);
  const length = Math.hypot(delta.x, delta.y, delta.z);
  if (length < 1e-9) return true;
  const budget = REFINO22_BUDGETS.cameraObstaclesMax;
  let checked = 0;
  for (const box of boxes) {
    if (checked++ >= budget) break;
    const t = rayAabb22(from, delta, box, radiusM);
    if (t !== null && t < length) return false;
  }
  for (const sphere of spheres) {
    if (checked++ >= budget) break;
    const t = raySphere22(from, delta, sphere, radiusM);
    if (t !== null && t < length) return false;
  }
  return true;
}

/**
 * Empurra um ponto p/ fora de uma AABB (face mais próxima) com
 * margem. Fora da caixa, devolve o ponto intacto. P/ câmera que
 * já nasceu dentro de parede (teleporte/respawn).
 */
export function pushOutOfAabb22(
  point: Vec3_22, box: Aabb22, marginM = 0.05,
): { point: Vec3_22; pushed: boolean } {
  const margin = Math.max(0, finite22(marginM));
  const p = vec3(finite22(point.x), finite22(point.y), finite22(point.z));
  const lo = vec3(
    Math.min(box.min.x, box.max.x) - margin,
    Math.min(box.min.y, box.max.y) - margin,
    Math.min(box.min.z, box.max.z) - margin);
  const hi = vec3(
    Math.max(box.min.x, box.max.x) + margin,
    Math.max(box.min.y, box.max.y) + margin,
    Math.max(box.min.z, box.max.z) + margin);
  if (p.x <= lo.x || p.x >= hi.x || p.y <= lo.y || p.y >= hi.y ||
      p.z <= lo.z || p.z >= hi.z) {
    return { point: p, pushed: false };
  }
  const exits: { axis: "x" | "y" | "z"; value: number; cost: number }[] = [
    { axis: "x", value: lo.x, cost: p.x - lo.x },
    { axis: "x", value: hi.x, cost: hi.x - p.x },
    { axis: "y", value: lo.y, cost: p.y - lo.y },
    { axis: "y", value: hi.y, cost: hi.y - p.y },
    { axis: "z", value: lo.z, cost: p.z - lo.z },
    { axis: "z", value: hi.z, cost: hi.z - p.z },
  ];
  exits.sort((a, b) => a.cost - b.cost);
  const out = { ...p };
  out[exits[0].axis] = exits[0].value;
  return { point: out, pushed: true };
}

/**
 * Suaviza a distância do boom de forma assimétrica: encurtar
 * (colisão) é rápido p/ não atravessar; voltar a afastar é lento
 * p/ não pulsar. Sem overshoot nos dois sentidos.
 */
export function smoothBoomDistance22(
  currentM: number, desiredM: number, dtSec: number,
  opts: { pullInRate?: number; pushOutRate?: number } = {},
): number {
  const current = Math.max(0.05, finite22(currentM, 0.05));
  const desired = Math.max(0.05, finite22(desiredM, current));
  const rate = desired < current
    ? clamp22(opts.pullInRate ?? 18, 1, 60)
    : clamp22(opts.pushOutRate ?? 2.5, 0.2, 20);
  return Math.max(0.05, damp22(current, desired, rate,
    clamp22(dtSec, 0, 0.1)));
}

/**
 * Distância mínima do boom p/ o plano near não cortar o alvo:
 * near / sin(meio-FOV vertical) com margem, limitado a [0,3; 2] m.
 */
export function minBoomDistance22(
  nearPlaneM: number, fovVerticalDeg: number,
): number {
  const near = clamp22(nearPlaneM, 0.01, 1);
  const halfFov = clamp22(fovVerticalDeg, 20, 120) * Math.PI / 360;
  return clamp22((near / Math.sin(halfFov)) * 1.15, 0.3, 2);
}

// ------------------------------------------------------------------
// Orçamento de peças por partes (conferência, não medição)
// ------------------------------------------------------------------

export interface PartSpec22 {
  name: string;
  tris: number;
  /** Meshes/draws que a peça adiciona (fundida = 1). */
  meshes: number;
}

export interface PartBudgetResult22 {
  ok: boolean;
  totalTris: number;
  totalMeshes: number;
  trisMax: number;
  meshesMax: number;
  violations: readonly string[];
}

export function validatePartBudget22(
  parts: readonly PartSpec22[],
  kind: "avatar" | "carro-porta",
): PartBudgetResult22 {
  const trisMax = kind === "avatar"
    ? REFINO22_BUDGETS.avatarPartTrisMax
    : REFINO22_BUDGETS.carDoorPartTrisMax;
  const meshesMax = kind === "avatar"
    ? REFINO22_BUDGETS.avatarPartMeshesMax
    : REFINO22_BUDGETS.carDoorPartMeshesMax;
  let totalTris = 0;
  let totalMeshes = 0;
  const violations: string[] = [];
  for (const part of parts) {
    const tris = Math.max(0, finite22(part.tris));
    const meshes = Math.max(0, finite22(part.meshes));
    if (!part.name || part.name.trim().length === 0) {
      violations.push("peca sem nome");
    }
    totalTris += tris;
    totalMeshes += meshes;
  }
  if (totalTris > trisMax) {
    violations.push(`tris ${totalTris} > teto ${trisMax}`);
  }
  if (totalMeshes > meshesMax) {
    violations.push(`meshes ${totalMeshes} > teto ${meshesMax}`);
  }
  return { ok: violations.length === 0, totalTris, totalMeshes,
    trisMax, meshesMax, violations };
}
