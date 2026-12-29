// Refino 25 — clima SIMULADO de Recife/Olinda (núcleo puro).
// Não é previsão, não lê rede/sensor e não afirma tempo real.
// Presets declarados afetam luz/névoa, molhado, som, tráfego e atrito.
export type WeatherKind25 = "sol" | "nublado" | "chuva-fraca" | "chuva-forte" | "vento";
export interface WeatherState25 { kind: WeatherKind25; intensity: number; wetness: number; elapsedS: number; simulated: true; label: string }
export interface WeatherEffects25 {
  sunScale: number; fogScale: number; exposureScale: number; wetness: number;
  materialRoughnessScale: number; puddle01: number; rainAudio01: number; windAudio01: number;
  trafficSpeedScale: number; trafficHeadwayScale: number; pedestrianScale: number;
  frictionScale: number; brakingDistanceScale: number; tideVisualM: number | null;
  note: string;
}
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, Number.isFinite(v) ? v : a));
export const WEATHER_PRESETS25: Record<WeatherKind25, { intensity: number; label: string }> = {
  sol: { intensity: 0, label: "Sol (simulação)" },
  nublado: { intensity: 0.45, label: "Nublado (simulação)" },
  "chuva-fraca": { intensity: 0.45, label: "Chuva fraca (simulação)" },
  "chuva-forte": { intensity: 1, label: "Chuva forte (simulação)" },
  vento: { intensity: 0.7, label: "Vento costeiro (simulação)" },
};
export function initialWeather25(kind: WeatherKind25 = "sol"): WeatherState25 {
  const p = WEATHER_PRESETS25[kind];
  return { kind, intensity: p.intensity, wetness: kind.startsWith("chuva") ? p.intensity * 0.7 : 0, elapsedS: 0, simulated: true, label: p.label };
}
export function setWeather25(kind: WeatherKind25, previous?: WeatherState25): WeatherState25 {
  const next = initialWeather25(kind);
  if (previous) next.wetness = clamp(Math.max(previous.wetness * 0.85, next.wetness), 0, 1);
  return next;
}
/** Molhado sobe na chuva e seca devagar no sol/vento; transição sem salto. */
export function advanceWeather25(state: WeatherState25, dtS: number): WeatherState25 {
  const dt = clamp(dtS, 0, 5);
  const target = state.kind === "chuva-forte" ? 1 : state.kind === "chuva-fraca" ? 0.62 : state.kind === "nublado" ? 0.18 : 0;
  const rate = target > state.wetness ? 0.035 : state.kind === "vento" ? 0.018 : 0.008;
  const wetness = clamp(state.wetness + Math.sign(target - state.wetness) * Math.min(Math.abs(target - state.wetness), rate * dt), 0, 1);
  return { ...state, wetness, elapsedS: state.elapsedS + dt };
}
export function weatherEffects25(state: WeatherState25, opts: { tideBaseAvailable?: boolean; hour?: number } = {}): WeatherEffects25 {
  const i = clamp(state.intensity, 0, 1), wet = clamp(state.wetness, 0, 1);
  const rain = state.kind.startsWith("chuva") ? i : 0;
  const cloud = state.kind === "sol" ? 0 : state.kind === "vento" ? 0.18 : 0.35 + 0.55 * i;
  const frictionScale = clamp(1 - 0.34 * wet - 0.08 * rain, 0.52, 1);
  // Maré só visual e só se chamador provar base; seno declarado, sem tábua real.
  const tideVisualM = opts.tideBaseAvailable ? Math.round(Math.sin(((opts.hour ?? 12) / 12.42) * Math.PI * 2) * 0.35 * 100) / 100 : null;
  return {
    sunScale: clamp(1 - 0.72 * cloud, 0.22, 1),
    fogScale: clamp(1 - 0.48 * rain - 0.18 * cloud, 0.38, 1),
    exposureScale: clamp(1 - 0.16 * cloud + 0.05 * rain, 0.8, 1.05),
    wetness: wet,
    materialRoughnessScale: clamp(1 - 0.55 * wet, 0.4, 1),
    puddle01: clamp((wet - 0.35) / 0.65, 0, 1),
    rainAudio01: rain,
    windAudio01: state.kind === "vento" ? 0.75 : 0.12 + 0.35 * rain,
    trafficSpeedScale: clamp(1 - 0.28 * rain - 0.05 * wet, 0.62, 1),
    trafficHeadwayScale: clamp(1 + 0.55 * rain + 0.2 * wet, 1, 1.75),
    pedestrianScale: clamp(1 - 0.45 * rain, 0.45, 1),
    frictionScale,
    brakingDistanceScale: Math.round((1 / frictionScale) * 100) / 100,
    tideVisualM,
    note: "Clima simulado para jogo; não é previsão nem observação real.",
  };
}
export function wetFriction25(mu: number, state: WeatherState25, surface: string): number {
  if (surface === "interior") return clamp(mu, 0.12, 0.95);
  const e = weatherEffects25(state);
  const surfaceFactor = surface === "paralelepipedo" ? 0.92 : surface === "lama" || surface === "agua" ? 0.96 : 1;
  return clamp(mu * e.frictionScale * surfaceFactor, 0.12, 0.95);
}
