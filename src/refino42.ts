/**
 * Refino 42 — avatar/carro/NPC/câmera/tráfego/som dentro do rig.
 * Sem osso de mão/dedo nem porta com pivô no GLB: nada disso é
 * inventado. Marcha com contrarrolagem contida, NPC que cede
 * com distância por velocidade, câmera com atraso limitado à
 * folga livre e legenda/som com prioridade e ducking declarados.
 */
const clamp = (v: number, a: number, b: number) =>
  Math.min(b, Math.max(a, v));

export function gait42(speedMps: number): {
  armSwingRad: number; armOutRad: number; headStabilize01: number;
  note: string;
} {
  const s = clamp(speedMps, 0, 6);
  return {
    armSwingRad: clamp(0.18 + s * 0.16, 0.18, 0.78),
    // Braço mais junto ao corpo: some o vão que destacava a
    // barra da manga como anel nas capturas.
    armOutRad: clamp(0.10 - s * 0.006, 0.06, 0.10),
    headStabilize01: 0.72,
    note: "Só juntas do rig existente; sem dedo/mão inventados.",
  };
}

export function npcYield42(input: {
  distM: number; closingMps: number;
}): { action: "seguir" | "desviar" | "parar"; lateralM: number } {
  const ttc = input.closingMps > 0.1
    ? input.distM / input.closingMps : Infinity;
  if (ttc < 1.2 || input.distM < 1.4) return { action: "parar", lateralM: 0 };
  if (ttc < 3.2) return { action: "desviar", lateralM: 0.85 };
  return { action: "seguir", lateralM: 0 };
}

export function camera42(input: {
  desiredDistM: number; freeDistM: number; speedMps: number;
}): { distM: number; lagS: number; fovBoostDeg: number } {
  return {
    distM: Math.min(input.desiredDistM, Math.max(0.6, input.freeDistM)),
    lagS: clamp(0.22 - input.speedMps * 0.012, 0.08, 0.22),
    fovBoostDeg: clamp(input.speedMps * 0.55, 0, 7),
  };
}

export function soundCaption42(input: {
  captions: boolean; interior: boolean; impact: boolean;
}): { duck01: number; caption: string | null; maxVoices: number } {
  return {
    duck01: input.impact ? 0.35 : input.interior ? 0.55 : 1,
    caption: input.captions
      ? (input.impact ? "[impacto contido]" : null) : null,
    maxVoices: input.interior ? 6 : 12,
  };
}
