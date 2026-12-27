/**
 * Refino 37 — correções dos defeitos provados nos screenshots
 * locais 11..36 (docs/provas-local-11-36/):
 * 1. Teleporte p/ Encruzilhada caía em plano vazio e o carro
 *    ficava a 4.882 m: streaming do entorno novo dependia de
 *    fatias por quadro e a pose do carro só aceitava o critério
 *    mais estrito. Agora há rajada prioritária no pouso/aérea e
 *    fallback de pose provada (footprint/saída), nunca parede.
 * 2. Horário manual "Manhã 10:00" não clareava: a transição
 *    avançava por dt de quadro clampado (0,05 s), então em
 *    aparelho lento/headless a hora quase não andava. Agora a
 *    transição é por relógio real (wall clock).
 * 3. Oeste da aérea/mapa muito escuro/vazio à noite: rajada de
 *    impostores ao entrar na aérea + piso noturno mais legível
 *    (paleta em daylight.ts), sem inventar geografia.
 * Núcleo puro: só matemática declarada, sem rede/storage.
 */
const clamp = (v: number, a: number, b: number) =>
  Math.min(b, Math.max(a, Number.isFinite(v) ? v : a));

export interface DaylightTransition37 {
  from: number; delta: number; startedAtMs: number;
  durationMs: number;
}
export function startTransition37(
  fromHour: number, targetHour: number, nowMs: number,
  durationMs = 2500,
): DaylightTransition37 | null {
  let delta = ((targetHour - fromHour) % 24 + 24) % 24;
  if (delta > 12) delta -= 24;
  if (Math.abs(delta) < 0.02) return null;
  return { from: fromHour, delta, startedAtMs: nowMs, durationMs };
}
/** Hora da transição pelo relógio real, não por quadros. */
export function transitionHour37(
  tr: DaylightTransition37, nowMs: number,
): { hour: number; k: number; done: boolean } {
  const k = clamp((nowMs - tr.startedAtMs) / tr.durationMs, 0, 1);
  const smooth = k * k * (3 - 2 * k);
  const hour = ((tr.from + tr.delta * smooth) % 24 + 24) % 24;
  return { hour, k, done: k >= 1 };
}

export type StreamBoostKind37 = "teleporte" | "aerea" | "nenhum";
export interface StreamBoost37 {
  /** Rajada síncrona imediata (ms) p/ entorno não nascer vazio. */
  burstBackgroundMs: number; burstStreamMs: number;
  /** Janela (ms de relógio) com fatias elevadas por quadro. */
  windowMs: number; backgroundMs: number; streamMs: number;
  note: string;
}
export function streamBoost37(kind: StreamBoostKind37): StreamBoost37 {
  if (kind === "teleporte") return {
    // Refino 44: rajada antiga (350+350 síncronos, 36+36/quadro)
    // travava o pouso a 5-9 FPS na análise visual. Fatias
    // pequenas priorizadas; janela mais longa, quadro livre.
    burstBackgroundMs: 6, burstStreamMs: 8,
    windowMs: 12000, backgroundMs: 2.5, streamMs: 3,
    note: "Rajada no pouso: ruas/prédios do entorno novo entram " +
      "antes do primeiro quadro legível; resto em janela curta.",
  };
  if (kind === "aerea") return {
    burstBackgroundMs: 6, burstStreamMs: 10,
    windowMs: 14000, backgroundMs: 2, streamMs: 2.5,
    note: "Rajada na aérea: impostores do mapa inteiro entram " +
      "priorizados; oeste não nasce plano vazio.",
  };
  return {
    burstBackgroundMs: 0, burstStreamMs: 0,
    windowMs: 0, backgroundMs: 0, streamMs: 0,
    note: "Sem rajada: orçamento normal da cena.",
  };
}

export interface CarPose37 {
  safe: boolean; footprintClearance: number;
  driveClearance: number; forwardClearance: number;
  exitSafe: boolean; distM: number;
}
/**
 * Aceite da pose do carro ao trazer junto no teleporte: critério
 * estrito (safe) sempre; fallback só com footprint provado,
 * corredor mínimo, saída segura e perto do pouso — nunca dentro
 * de parede nem longe a ponto de repetir o chip de km.
 */
export function acceptCarPose37(pose: CarPose37): {
  accept: boolean; via: "estrita" | "fallback" | "recusada";
  note: string;
} {
  if (pose.distM > 90) return {
    accept: false, via: "recusada",
    note: "Pose longe demais do pouso (>90 m).",
  };
  if (pose.safe) return {
    accept: true, via: "estrita",
    note: "Pose segura completa (footprint/corredor/saída).",
  };
  if (pose.footprintClearance >= 0.2 &&
      pose.driveClearance >= 0.1 &&
      pose.forwardClearance >= 0.15 && pose.exitSafe) {
    return {
      accept: true, via: "fallback",
      note: "Fallback provado: footprint/corredor/saída mínimos " +
        "medidos, carro perto em vez de abandonado a km.",
    };
  }
  return {
    accept: false, via: "recusada",
    note: "Sem folga provada: carro não é empurrado p/ parede.",
  };
}

/** Piso de legibilidade noturna da aérea (sem geografia nova). */
export function aerialNightLift37(night01: number): {
  hemiScale: number; exposureAdd: number; fogLighten01: number;
  note: string;
} {
  const night = clamp(night01, 0, 1);
  return {
    hemiScale: Math.round((1 + night * 0.35) * 1000) / 1000,
    exposureAdd: Math.round(night * 0.08 * 1000) / 1000,
    fogLighten01: Math.round(night * 0.18 * 1000) / 1000,
    note: "Noite legível na aérea: hemisfério/exposição sobem " +
      "contidos; nenhum relevo, rua ou prédio inventado.",
  };
}
