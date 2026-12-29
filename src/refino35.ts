/**
 * Refino 35 — fachadas/ruas/vegetação/mar/luz/materiais com
 * menos repetição e detalhe por orçamento. Tudo procedural
 * declarado: nenhuma cor, fachada, espécie ou estado do mar
 * reais são afirmados sem ortoimagem/foto/Mapillary/sensor.
 */
const clamp = (v: number, a: number, b: number) =>
  Math.min(b, Math.max(a, Number.isFinite(v) ? v : a));

/** Hash determinístico 0..1 por semente+sal (mesma entrada, mesma saída). */
export function hash35(seed: number, salt: number): number {
  let h = (Math.floor(seed) * 2654435761 + Math.floor(salt) * 40503) >>> 0;
  h ^= h >> 15; h = Math.imul(h, 2246822519) >>> 0; h ^= h >> 13;
  return (h >>> 0) / 4294967296;
}

export type Detail35 = "impostor" | "medio" | "completo";
export function detailFor35(distanceM: number, qualityStep: number): Detail35 {
  const d = clamp(distanceM, 0, 20000);
  const step = clamp(Math.round(qualityStep), 0, 3);
  const full = [220, 160, 110, 70][step];
  const mid = [700, 520, 380, 260][step];
  return d <= full ? "completo" : d <= mid ? "medio" : "impostor";
}

export interface Facade35 {
  signature: string; detail: Detail35;
  hueDeg: number; saturation01: number; lightness01: number;
  windowCols: number; windowRows: number; awning: boolean;
  balcony: boolean; parapetM: number; aging01: number;
  extraTrianglesCap: number; note: string;
}
const USE_HUE35: Record<string, number> = {
  residencial: 32, comercio: 200, servico: 160,
  reparticao: 215, saude: 150, escola: 45, cultura: 280,
};
export function facadeVariant35(input: {
  seed: number; use: string; floors: number;
  distanceM: number; qualityStep?: number;
}): Facade35 {
  const detail = detailFor35(input.distanceM, input.qualityStep ?? 1);
  const baseHue = USE_HUE35[input.use] ?? 32;
  const hue = Math.round((baseHue + (hash35(input.seed, 1) - 0.5) * 70 + 360) % 360);
  const floors = clamp(Math.round(input.floors), 1, 40);
  const cols = 2 + Math.floor(hash35(input.seed, 2) * 5);
  const aging = Math.round(hash35(input.seed, 3) * 100) / 100;
  const variant = {
    hueDeg: hue,
    saturation01: Math.round((0.18 + hash35(input.seed, 4) * 0.4) * 100) / 100,
    lightness01: Math.round((0.42 + hash35(input.seed, 5) * 0.3) * 100) / 100,
    windowCols: cols,
    windowRows: floors,
    awning: input.use === "comercio" && hash35(input.seed, 6) > 0.35,
    balcony: floors >= 2 && hash35(input.seed, 7) > 0.55,
    parapetM: Math.round((0.25 + hash35(input.seed, 8) * 0.55) * 100) / 100,
    aging01: aging,
  };
  return {
    ...variant, detail,
    signature: [hue, cols, floors, variant.awning ? 1 : 0,
      variant.balcony ? 1 : 0, Math.round(aging * 10)].join("-"),
    extraTrianglesCap: detail === "completo" ? 384
      : detail === "medio" ? 128 : 0,
    note: "Cor/idade/vãos procedurais declarados, não a " +
      "fachada real do imóvel; teto de triângulos por detalhe.",
  };
}

export function streetVariant35(seed: number, surface: string): {
  signature: string; wear01: number; patchCount: number;
  roughness01: number; note: string;
} {
  const wear = Math.round(hash35(seed, 11) * 100) / 100;
  return {
    signature: `${surface}-${Math.round(wear * 20)}-` +
      `${Math.floor(hash35(seed, 12) * 9)}`,
    wear01: wear,
    patchCount: Math.floor(hash35(seed, 12) * 9),
    roughness01: Math.round(
      clamp(0.55 + wear * 0.35, 0, 1) * 100) / 100,
    note: "Desgaste/remendo procedurais por trecho; sem " +
      "levantamento real do pavimento.",
  };
}

export function vegetationVariant35(seed: number, nearWater: boolean): {
  form: "copa-larga" | "coqueiro" | "mangue" | "arbusto";
  heightM: number; canopyRadiusM: number; sway01: number;
  trianglesCap: number; note: string;
} {
  const r = hash35(seed, 21);
  const form = nearWater && r > 0.45 ? "mangue" as const
    : r > 0.72 ? "coqueiro" as const
    : r > 0.25 ? "copa-larga" as const : "arbusto" as const;
  const height = form === "coqueiro" ? 7 + hash35(seed, 22) * 5
    : form === "mangue" ? 3 + hash35(seed, 22) * 3
    : form === "copa-larga" ? 5 + hash35(seed, 22) * 5
    : 0.8 + hash35(seed, 22) * 1.2;
  return {
    form,
    heightM: Math.round(height * 10) / 10,
    canopyRadiusM: Math.round((1 + hash35(seed, 23) * 2.6) * 10) / 10,
    sway01: Math.round(hash35(seed, 24) * 100) / 100,
    trianglesCap: form === "coqueiro" ? 648 : form === "mangue" ? 232 : 420,
    note: "Forma genérica por contexto do dado; espécie " +
      "real da árvore não é afirmada.",
  };
}

export function seaLight35(input: {
  wind01: number; sunElevationDeg: number; wet01?: number;
}): {
  waveHeightM: number; foam01: number; specular01: number;
  colorTempK: number; materialRoughness01: number; note: string;
} {
  const wind = clamp(input.wind01, 0, 1);
  const elev = clamp(input.sunElevationDeg, -12, 90);
  const day = clamp(elev / 45, 0, 1);
  const wet = clamp(input.wet01 ?? 0, 0, 1);
  return {
    waveHeightM: Math.round((0.15 + wind * 0.85) * 100) / 100,
    foam01: Math.round(clamp(0.25 + wind * 0.6, 0, 1) * 100) / 100,
    specular01: Math.round(clamp(day * (1 - wind * 0.4), 0, 1) * 100) / 100,
    // Temperatura de cor declarada da luz simulada, não medição.
    colorTempK: Math.round(3200 + day * 2600),
    materialRoughness01: Math.round(
      clamp(0.82 - wet * 0.45, 0.2, 1) * 100) / 100,
    note: "Mar/luz simulados por vento e elevação do sol; " +
      "sem sensor, tábua de maré ou observação real.",
  };
}

/** Repetição medida sobre assinaturas procedurais de uma amostra. */
export function repetition35(signatures: readonly string[]): {
  total: number; distinct: number; distinctRatio01: number;
} {
  const distinct = new Set(signatures).size;
  return {
    total: signatures.length, distinct,
    distinctRatio01: signatures.length
      ? Math.round(distinct / signatures.length * 1000) / 1000 : 0,
  };
}
