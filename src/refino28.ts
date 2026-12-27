/**
 * Refino 28 — chuva/vento visual e sonoro, materiais molhados,
 * poças/escoamento declarado e vidro do carro.
 *
 * Núcleo puro: não lê rede, sensor, previsão, renderer nem relógio
 * real. Os presets continuam sendo a simulação declarada do
 * Refino 25. Aqui só há orçamento determinístico por cena/degrau/
 * aparelho, perfis de superfície e estados visuais/sonoros que o
 * runtime aplica com tetos fixos. Nenhum FPS é derivado.
 */

export type WeatherScene28 = "pe" | "carro" | "aerea" | "interior";
export type WeatherDevice28 = "touch" | "desktop";
export type WeatherKind28 =
  | "sol" | "nublado" | "chuva-fraca" | "chuva-forte" | "vento";
export type WetSurface28 =
  | "asfalto" | "paralelepipedo" | "calcada" | "terra" | "grama"
  | "areia" | "lama" | "pintura" | "reboco" | "telha" | "vidro"
  | "interior";

export interface WeatherBudgetInput28 {
  kind: WeatherKind28;
  intensity: number;
  wetness: number;
  scene: WeatherScene28;
  step: number;
  device: WeatherDevice28;
  reducedMotion?: boolean;
}

export interface WeatherBudget28 {
  simulated: true;
  label: string;
  scene: WeatherScene28;
  step: number;
  device: WeatherDevice28;
  rain01: number;
  wind01: number;
  wetness: number;
  /** Tetos efetivamente desenhados pelo runtime. */
  rainStreaks: number;
  splashPoints: number;
  puddleInstances: number;
  /** Chuva, respingos e poças: nunca mais que três draws. */
  maxDrawCalls: 3;
  radiusM: number;
  heightM: number;
  fallSpeedMps: number;
  streakLengthM: number;
  windXMps: number;
  windZMps: number;
  opacity: number;
  splashOpacity: number;
  puddleOpacity: number;
  audio: {
    rain01: number;
    wind01: number;
    roof01: number;
    muffled: boolean;
  };
  note: string;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
const clamp01 = (value: number): number => clamp(value, 0, 1);
const round = (value: number, places = 3): number => {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
};
const clampStep = (step: number): number =>
  Math.max(0, Math.min(3, Math.round(Number.isFinite(step) ? step : 1)));

export function rain01ForKind28(
  kind: WeatherKind28,
  intensity: number,
): number {
  return kind.startsWith("chuva") ? clamp01(intensity) : 0;
}

export function wind01ForKind28(
  kind: WeatherKind28,
  intensity: number,
): number {
  const i = clamp01(intensity);
  if (kind === "vento") return clamp01(0.45 + i * 0.55);
  if (kind === "chuva-forte") return clamp01(0.28 + i * 0.42);
  if (kind === "chuva-fraca") return clamp01(0.14 + i * 0.28);
  if (kind === "nublado") return 0.12;
  return 0.06;
}

/**
 * Orçamento visual/sonoro por cena. Interior não recebe partícula
 * nem poça (a chuva é ouvida abafada); aérea usa campo esparso e
 * largo; carro concentra o campo perto do para-brisa/rua. Degrau
 * maior nunca aumenta contagem. Movimento reduzido corta o campo
 * sem apagar o estado molhado nem o áudio declarado.
 */
export function weatherBudget28(
  input: WeatherBudgetInput28,
): WeatherBudget28 {
  const step = clampStep(input.step);
  const rain01 = rain01ForKind28(input.kind, input.intensity);
  const wind01 = wind01ForKind28(input.kind, input.intensity);
  const wetness = clamp01(input.wetness);
  const touch = input.device === "touch";
  const baseStreaks = touch
    ? [2600, 2100, 1450, 850][step]
    : [4200, 3400, 2400, 1450][step];
  const baseSplashes = touch
    ? [620, 500, 340, 190][step]
    : [980, 800, 560, 320][step];
  const basePuddles = touch
    ? [132, 112, 84, 52][step]
    : [176, 152, 112, 72][step];
  const sceneScale = {
    pe: { streaks: 1, splashes: 1, puddles: 1, radius: 42, height: 24 },
    carro: { streaks: 0.82, splashes: 0.72, puddles: 0.86, radius: 48, height: 22 },
    aerea: { streaks: 0.34, splashes: 0.12, puddles: 0.45, radius: 150, height: 70 },
    interior: { streaks: 0, splashes: 0, puddles: 0, radius: 0, height: 0 },
  }[input.scene];
  const motionScale = input.reducedMotion ? 0.38 : 1;
  const visibleRain = rain01 > 0.01
    ? 0.22 + rain01 * 0.78
    : input.kind === "vento" ? 0.16 + wind01 * 0.12 : 0;
  const puddle01 = clamp01((wetness - 0.28) / 0.72);
  const interior = input.scene === "interior";
  const car = input.scene === "carro";
  return {
    simulated: true,
    label: "Clima simulado (não é previsão nem observação real)",
    scene: input.scene,
    step,
    device: input.device,
    rain01: round(rain01),
    wind01: round(wind01),
    wetness: round(wetness),
    rainStreaks: Math.floor(
      baseStreaks * sceneScale.streaks * visibleRain * motionScale),
    splashPoints: Math.floor(
      baseSplashes * sceneScale.splashes * rain01 * motionScale),
    puddleInstances: Math.floor(
      basePuddles * sceneScale.puddles * puddle01),
    maxDrawCalls: 3,
    radiusM: sceneScale.radius,
    heightM: sceneScale.height,
    fallSpeedMps: round(8.5 + rain01 * 5.5, 2),
    streakLengthM: round(0.42 + rain01 * 0.58, 2),
    // Vento costeiro declarado vindo do leste/sudeste do mundo
    // local: empurra a chuva para oeste/norte. É direção de jogo,
    // não medição meteorológica.
    windXMps: round(-(1.2 + wind01 * 7.2), 2),
    windZMps: round(-(0.35 + wind01 * 2.1), 2),
    opacity: round(input.kind === "vento"
      ? 0.10 + wind01 * 0.10
      : 0.24 + rain01 * 0.42),
    splashOpacity: round(0.16 + rain01 * 0.42),
    puddleOpacity: round(puddle01 * 0.62),
    audio: {
      rain01: round(rain01 * (interior ? 0.34 : car ? 0.72 : 1)),
      wind01: round(wind01 * (interior ? 0.18 : car ? 0.55 : 1)),
      roof01: round(rain01 * (interior ? 0.72 : car ? 0.58 : 0.08)),
      muffled: interior || car,
    },
    note: "Partículas, poças e som são simulação local com teto " +
      "por cena; não afirmam chuva, vento ou drenagem reais.",
  };
}

export interface WetSurfaceProfile28 {
  surface: WetSurface28;
  wetness: number;
  roughnessScale: number;
  envScale: number;
  colorScale: number;
  puddleAffinity: number;
  splashScale: number;
  interiorPreserved: boolean;
  note: string;
}

const SURFACE_RESPONSE28: Record<WetSurface28, {
  roughness: number; env: number; color: number;
  puddle: number; splash: number;
}> = {
  asfalto: { roughness: 0.48, env: 2.15, color: 0.72, puddle: 0.92, splash: 1 },
  paralelepipedo: { roughness: 0.42, env: 2.45, color: 0.76, puddle: 0.78, splash: 0.92 },
  calcada: { roughness: 0.58, env: 1.75, color: 0.80, puddle: 0.68, splash: 0.86 },
  terra: { roughness: 0.76, env: 1.18, color: 0.68, puddle: 0.48, splash: 0.45 },
  grama: { roughness: 0.88, env: 1.08, color: 0.82, puddle: 0.22, splash: 0.28 },
  areia: { roughness: 0.82, env: 1.12, color: 0.74, puddle: 0.18, splash: 0.22 },
  lama: { roughness: 0.52, env: 1.65, color: 0.66, puddle: 0.88, splash: 0.62 },
  pintura: { roughness: 0.38, env: 2.30, color: 0.88, puddle: 0.55, splash: 0.95 },
  reboco: { roughness: 0.82, env: 1.22, color: 0.86, puddle: 0.05, splash: 0.08 },
  telha: { roughness: 0.55, env: 1.85, color: 0.76, puddle: 0.20, splash: 0.35 },
  vidro: { roughness: 0.72, env: 1.35, color: 0.94, puddle: 0.04, splash: 0.12 },
  interior: { roughness: 1, env: 1, color: 1, puddle: 0, splash: 0 },
};

/** Resposta molhada por material; interior é identidade exata. */
export function wetSurfaceProfile28(
  surface: WetSurface28,
  wetness: number,
): WetSurfaceProfile28 {
  const wet = surface === "interior" ? 0 : clamp01(wetness);
  const response = SURFACE_RESPONSE28[surface];
  const mix = (target: number): number => round(1 + (target - 1) * wet, 4);
  return {
    surface,
    wetness: round(wet),
    roughnessScale: mix(response.roughness),
    envScale: mix(response.env),
    colorScale: mix(response.color),
    puddleAffinity: round(response.puddle * clamp01((wet - 0.25) / 0.75), 4),
    splashScale: round(response.splash * wet, 4),
    interiorPreserved: surface === "interior",
    note: surface === "interior"
      ? "Interior preservado: chuva não molha piso/móvel interno."
      : "Escurecimento/brilho são resposta visual simulada da superfície.",
  };
}

export interface Drainage28 {
  pooling01: number;
  flow01: number;
  direction: "meio-fio-lado-baixo" | "sem-escoamento-visivel";
  declaredSimulation: true;
  realDrainLocations: false;
  note: string;
}

/**
 * Poça/escoamento apenas como leitura visual declarada da seção
 * desenhada: declividade longitudinal reduz acúmulo, caimento
 * transversal leva a lâmina ao lado baixo/meio-fio. Não localiza
 * boca de lobo, galeria nem ponto real de alagamento.
 */
export function drainage28(input: {
  wetness: number;
  slopePct: number;
  crossfallPct: number;
  surface: WetSurface28;
}): Drainage28 {
  const wet = clamp01(input.wetness);
  const profile = wetSurfaceProfile28(input.surface, wet);
  const slope = Math.abs(Number.isFinite(input.slopePct) ? input.slopePct : 0);
  const crossfall = Math.abs(
    Number.isFinite(input.crossfallPct) ? input.crossfallPct : 0);
  const pooling01 = clamp01(
    profile.puddleAffinity * (1 - clamp(slope / 7, 0, 0.82)) *
      (0.72 + clamp(crossfall / 3, 0, 0.28)),
  );
  const flow01 = clamp01(
    wet * (clamp(slope / 6, 0, 0.72) + clamp(crossfall / 4, 0, 0.42)),
  );
  return {
    pooling01: round(pooling01, 4),
    flow01: round(flow01, 4),
    direction: flow01 > 0.08
      ? "meio-fio-lado-baixo" : "sem-escoamento-visivel",
    declaredSimulation: true,
    realDrainLocations: false,
    note: "Escoamento visual simulado pela seção da via; sem " +
      "boca de lobo, galeria ou alagamento real afirmados.",
  };
}

export interface Windshield28 {
  droplet01: number;
  fog01: number;
  clearSector01: number;
  wiperOn: boolean;
  wiperPeriodS: number | null;
  visibility01: number;
  interiorPreserved: true;
  note: string;
}

/**
 * Vidro do carro sem bloquear a condução: gotas concentradas nas
 * bordas, embaçamento com teto baixo e setor central limpo pelo
 * limpador simulado. O cockpit/painel não recebe chuva.
 */
export function windshield28(input: {
  rain01: number;
  wetness: number;
  speedKmh: number;
  wiperOn?: boolean;
  interiorCamera?: boolean;
}): Windshield28 {
  const rain = clamp01(input.rain01);
  const wet = clamp01(input.wetness);
  const speed = Math.max(0, Number.isFinite(input.speedKmh)
    ? input.speedKmh : 0);
  const wiperOn = input.wiperOn ?? rain > 0.03;
  const droplet01 = clamp01(
    rain * 0.82 + wet * 0.18 - clamp(speed / 140, 0, 0.18));
  const fog01 = clamp01(rain * 0.16 + wet * 0.07);
  const clearSector01 = wiperOn
    ? clamp01(0.62 + rain * 0.24)
    : clamp01(0.34 - droplet01 * 0.18);
  const visibility01 = clamp01(
    1 - droplet01 * (1 - clearSector01) * 0.42 - fog01 * 0.35);
  return {
    droplet01: round(droplet01, 4),
    fog01: round(Math.min(0.23, fog01), 4),
    clearSector01: round(clearSector01, 4),
    wiperOn,
    wiperPeriodS: wiperOn ? round(2.35 - rain * 1.15, 2) : null,
    visibility01: round(Math.max(0.72, visibility01), 4),
    interiorPreserved: true,
    note: input.interiorCamera
      ? "Gotas/embaçamento só no vidro; painel, cluster e mãos preservados."
      : "Vidro externo molhado sem esconder carroceria/interior.",
  };
}

/** Rajada determinística p/ inclinar chuva e modular o vento. */
export function windGust28(timeS: number, wind01: number): number {
  const t = Number.isFinite(timeS) ? timeS : 0;
  const wave = 0.62 +
    Math.sin(t * 0.43) * 0.16 +
    Math.sin(t * 1.17 + 1.7) * 0.12 +
    Math.sin(t * 2.63 + 0.4) * 0.06;
  return round(clamp01(wind01) * clamp(wave, 0.28, 1), 4);
}
