/**
 * Refino 36 — som urbano/interior/clima por proximidade e
 * legendas acessíveis. Núcleo puro de mixagem declarada:
 * ganho/pan/abafamento por distância e contexto, teto de
 * vozes por orçamento e fila de legendas sem duplicar.
 * Nenhum áudio de terceiros; síntese existente continua.
 */
const clamp = (v: number, a: number, b: number) =>
  Math.min(b, Math.max(a, Number.isFinite(v) ? v : a));

export type SoundKind36 =
  "trafego" | "passo" | "chuva" | "vento" | "mar" |
  "murmurio" | "interior" | "impacto" | "sinal";
export interface SoundSource36 {
  id: string; kind: SoundKind36; distanceM: number;
  pan01?: number; baseGain01?: number;
}
export interface MixedVoice36 {
  id: string; kind: SoundKind36; gain01: number; pan01: number;
  lowpassHz: number; caption: string;
}
const CAPTION36: Record<SoundKind36, string> = {
  trafego: "[tráfego próximo]",
  passo: "[passos]",
  chuva: "[chuva]",
  vento: "[vento]",
  mar: "[mar ao fundo]",
  murmurio: "[vozes ao fundo]",
  interior: "[ambiente interno]",
  impacto: "[impacto]",
  sinal: "[sinal sonoro]",
};
const RANGE36: Record<SoundKind36, number> = {
  trafego: 90, passo: 18, chuva: 400, vento: 400, mar: 500,
  murmurio: 45, interior: 60, impacto: 70, sinal: 60,
};

/**
 * Mixagem por proximidade: ganho cai com a distância, interior
 * abafa o exterior (lowpass menor) e o teto de vozes corta as
 * mais fracas. Chuva/vento/mar são fundo simulado declarado.
 */
export function mixSounds36(
  sources: readonly SoundSource36[],
  context: { inside: boolean; inCar: boolean; maxVoices: number;
    master01?: number },
): { voices: MixedVoice36[]; dropped: number; note: string } {
  const master = clamp(context.master01 ?? 1, 0, 1);
  const muffle = context.inside ? 0.45 : context.inCar ? 0.65 : 1;
  const mixed = sources.map((s) => {
    const range = RANGE36[s.kind];
    const dist = clamp(s.distanceM, 0, 2000);
    const falloff = clamp(1 - dist / range, 0, 1);
    const exterior = s.kind !== "interior" && s.kind !== "passo";
    const gain = clamp(
      (s.baseGain01 ?? 0.8) * falloff * falloff *
      (exterior ? muffle : 1) * master, 0, 1);
    return {
      id: s.id, kind: s.kind,
      gain01: Math.round(gain * 1000) / 1000,
      pan01: Math.round(clamp(s.pan01 ?? 0, -1, 1) * 100) / 100,
      lowpassHz: Math.round(exterior && (context.inside || context.inCar)
        ? 900 + falloff * 1600 : 4000 + falloff * 12000),
      caption: CAPTION36[s.kind],
    };
  }).filter((v) => v.gain01 > 0.005)
    .sort((a, b) => b.gain01 - a.gain01);
  const cap = clamp(Math.round(context.maxVoices), 1, 32);
  return {
    voices: mixed.slice(0, cap),
    dropped: Math.max(0, mixed.length - cap),
    note: "Mixagem simulada por proximidade; sem gravação " +
      "real do lugar nem áudio de terceiros.",
  };
}

export interface Caption36 {
  text: string; priority: number; durationS: number;
}
/** Fila de legendas: prioridade maior primeiro, sem repetir. */
export function captionQueue36(
  events: readonly { kind: SoundKind36; gain01: number }[],
  captionsOn: boolean,
): Caption36[] {
  if (!captionsOn) return [];
  const seen = new Set<string>();
  const queue: Caption36[] = [];
  for (const e of events) {
    const text = CAPTION36[e.kind];
    if (seen.has(text) || e.gain01 <= 0.03) continue;
    seen.add(text);
    const priority = e.kind === "impacto" || e.kind === "sinal" ? 3
      : e.kind === "trafego" || e.kind === "murmurio" ? 2 : 1;
    queue.push({
      text, priority,
      durationS: priority === 3 ? 2.5 : 3.5,
    });
  }
  return queue.sort((a, b) => b.priority - a.priority).slice(0, 3);
}

/** Acessibilidade do som: legendas/mono/redução declaradas. */
export function soundAccess36(input: {
  captions: boolean; mono: boolean; reducedMotion: boolean;
}): { captions: boolean; panScale01: number; shakeScale01: number;
  note: string } {
  return {
    captions: input.captions,
    panScale01: input.mono ? 0 : 1,
    shakeScale01: input.reducedMotion ? 0.25 : 1,
    note: "Preferências locais da sessão; nada é gravado " +
      "nem enviado.",
  };
}
