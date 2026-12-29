/**
 * Refino 31 — navegação guiada sobre a rota real do Refino 29.
 * Núcleo puro: só geometria da polilinha fornecida (vias do dado).
 * Sem GPS, trânsito, oneway ou instrução inventada: manobra nasce
 * da mudança de rumo entre segmentos reais; fora da rota, o
 * recálculo é pedido honesto ao grafo, nunca atalho desenhado.
 */
export type GuideMode31 = "pe" | "carro";
export interface GuidePoint31 { x: number; z: number }
export type ManeuverKind31 =
  | "partida" | "frente" | "esquerda" | "direita"
  | "esquerda-fechada" | "direita-fechada" | "retorno" | "chegada";
export interface Maneuver31 {
  kind: ManeuverKind31; atM: number; point: GuidePoint31;
  bearingDeg: number; instruction: string;
}
export interface RouteGuide31 {
  mode: GuideMode31; points: GuidePoint31[]; cumulativeM: number[];
  totalM: number; maneuvers: Maneuver31[]; destinationName: string;
  arrivalRadiusM: number; offRouteM: number; note: string;
}
export interface GuideState31 {
  status: "seguindo" | "fora-da-rota" | "chegou" | "sem-rota";
  progressM: number; remainingM: number; crossTrackM: number;
  nextManeuver: Maneuver31 | null; distanceToManeuverM: number | null;
  instruction: string; arrow: string; arrowRelativeRad: number;
  bearingDeg: number; cardinal: string; etaMin: number | null;
  shouldRecalculate: boolean; recalculateReason: string | null;
  caption: string;
}
const clamp = (v: number, a: number, b: number) =>
  Math.min(b, Math.max(a, Number.isFinite(v) ? v : a));
const round1 = (v: number) => Math.round(v * 10) / 10;
/** Rumo geográfico: 0=N, 90=L (x=leste, z=sul). */
export function bearingDeg31(a: GuidePoint31, b: GuidePoint31): number {
  const deg = Math.atan2(b.x - a.x, -(b.z - a.z)) * 180 / Math.PI;
  return (deg + 360) % 360;
}
export function cardinal31(bearingDeg: number): string {
  const names = ["N", "NE", "L", "SE", "S", "SO", "O", "NO"];
  return names[Math.round(((bearingDeg % 360) + 360) % 360 / 45) % 8];
}
const signedDeltaDeg = (from: number, to: number) =>
  ((to - from + 540) % 360) - 180;

export function buildRouteGuide31(
  points: readonly GuidePoint31[], mode: GuideMode31,
  destinationName = "destino",
): RouteGuide31 | null {
  const clean: GuidePoint31[] = [];
  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) continue;
    const last = clean[clean.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.z - last.z) >= 0.5) {
      clean.push({ x: p.x, z: p.z });
    }
  }
  if (clean.length < 2) return null;
  const cumulativeM = [0];
  for (let i = 1; i < clean.length; i++) {
    cumulativeM.push(cumulativeM[i - 1] + Math.hypot(
      clean[i].x - clean[i - 1].x, clean[i].z - clean[i - 1].z));
  }
  const totalM = cumulativeM[cumulativeM.length - 1];
  if (totalM < 1) return null;
  const maneuvers: Maneuver31[] = [{
    kind: "partida", atM: 0, point: clean[0],
    bearingDeg: bearingDeg31(clean[0], clean[1]),
    instruction: `Siga para ${cardinal31(bearingDeg31(clean[0], clean[1]))} pela rota`,
  }];
  // Manobra só onde o rumo muda de verdade entre trechos com
  // comprimento mínimo (curva de polilinha não vira instrução).
  let anchor = 0;
  for (let i = 1; i < clean.length - 1; i++) {
    const before = cumulativeM[i] - cumulativeM[anchor];
    const after = cumulativeM[clean.length - 1] - cumulativeM[i];
    if (before < 12 || after < 8) continue;
    // Rumo de saída medido ~15 m adiante, não no vértice cru.
    let j = i + 1;
    while (j < clean.length - 1 && cumulativeM[j] - cumulativeM[i] < 15) j++;
    const inB = bearingDeg31(clean[anchor], clean[i]);
    const outB = bearingDeg31(clean[i], clean[j]);
    const delta = signedDeltaDeg(inB, outB);
    const abs = Math.abs(delta);
    if (abs < 28) continue;
    const kind: ManeuverKind31 = abs > 150 ? "retorno"
      : abs > 105 ? (delta > 0 ? "direita-fechada" : "esquerda-fechada")
      : delta > 0 ? "direita" : "esquerda";
    const label = kind === "retorno" ? "Faça o retorno"
      : kind === "direita-fechada" ? "Vire fechado à direita"
      : kind === "esquerda-fechada" ? "Vire fechado à esquerda"
      : kind === "direita" ? "Vire à direita" : "Vire à esquerda";
    maneuvers.push({
      kind, atM: round1(cumulativeM[i]), point: clean[i],
      bearingDeg: Math.round(outB), instruction: label,
    });
    anchor = i;
  }
  maneuvers.push({
    kind: "chegada", atM: round1(totalM), point: clean[clean.length - 1],
    bearingDeg: bearingDeg31(clean[clean.length - 2], clean[clean.length - 1]),
    instruction: `Você chegou: ${destinationName}`,
  });
  return {
    mode, points: clean, cumulativeM, totalM: round1(totalM), maneuvers,
    destinationName,
    arrivalRadiusM: mode === "carro" ? 22 : 12,
    offRouteM: mode === "carro" ? 45 : 30,
    note: "Guia sobre a polilinha das vias do dado; sem GPS, " +
      "trânsito, oneway ou atalho inventado.",
  };
}

const ARROWS31: Record<ManeuverKind31, string> = {
  partida: "↑", frente: "↑", esquerda: "↰", direita: "↱",
  "esquerda-fechada": "↩", "direita-fechada": "↪",
  retorno: "⤴", chegada: "⚑",
};
export function formatGuideDistance31(m: number): string {
  return m < 950 ? `${Math.max(0, Math.round(m))} m`
    : `${(m / 1000).toFixed(2).replace(".", ",")} km`;
}

/**
 * Avança o guia pela posição real. Janela de busca ao redor do
 * progresso anterior evita pular para trecho paralelo distante;
 * recálculo só com desvio sustentado + cooldown (decisão pura,
 * quem recalcula é o grafo do Refino 29 a partir da posição).
 */
export function advanceGuide31(
  guide: RouteGuide31 | null,
  position: GuidePoint31,
  opts: {
    headingDeg?: number; previousProgressM?: number;
    offRouteSinceMs?: number | null; nowMs?: number;
    lastRecalculateMs?: number | null; speedKmh?: number;
  } = {},
): GuideState31 {
  if (!guide) {
    return {
      status: "sem-rota", progressM: 0, remainingM: 0, crossTrackM: 0,
      nextManeuver: null, distanceToManeuverM: null,
      instruction: "Sem rota ativa", arrow: "↑", arrowRelativeRad: 0,
      bearingDeg: 0, cardinal: "N", etaMin: null,
      shouldRecalculate: false, recalculateReason: null,
      caption: "Sem rota ativa.",
    };
  }
  const prev = clamp(opts.previousProgressM ?? 0, 0, guide.totalM);
  let best = { progress: prev, cross: Infinity, seg: 0 };
  for (let i = 0; i < guide.points.length - 1; i++) {
    const segStart = guide.cumulativeM[i];
    const segEnd = guide.cumulativeM[i + 1];
    // Janela: 120 m atrás, 400 m à frente do progresso; no início
    // (prev=0) a rota inteira curta continua alcançável.
    if (segEnd < prev - 120 || segStart > prev + 400) continue;
    const a = guide.points[i], b = guide.points[i + 1];
    const dx = b.x - a.x, dz = b.z - a.z;
    const len2 = dx * dx + dz * dz || 1;
    const t = clamp(((position.x - a.x) * dx + (position.z - a.z) * dz) / len2, 0, 1);
    const px = a.x + dx * t, pz = a.z + dz * t;
    const cross = Math.hypot(position.x - px, position.z - pz);
    const progress = segStart + (segEnd - segStart) * t;
    // Perto da linha ganha; empate prefere progresso maior (não volta).
    if (cross < best.cross - 0.5 ||
        (cross <= best.cross + 0.5 && progress > best.progress)) {
      best = { progress, cross, seg: i };
    }
  }
  if (!Number.isFinite(best.cross)) { // fora da janela: varredura total honesta
    for (let i = 0; i < guide.points.length - 1; i++) {
      const a = guide.points[i], b = guide.points[i + 1];
      const dx = b.x - a.x, dz = b.z - a.z;
      const len2 = dx * dx + dz * dz || 1;
      const t = clamp(((position.x - a.x) * dx + (position.z - a.z) * dz) / len2, 0, 1);
      const cross = Math.hypot(
        position.x - (a.x + dx * t), position.z - (a.z + dz * t));
      if (cross < best.cross) {
        best = {
          progress: guide.cumulativeM[i] +
            (guide.cumulativeM[i + 1] - guide.cumulativeM[i]) * t,
          cross, seg: i,
        };
      }
    }
  }
  const dest = guide.points[guide.points.length - 1];
  const distDest = Math.hypot(position.x - dest.x, position.z - dest.z);
  const remainingM = Math.max(0, guide.totalM - best.progress);
  const arrived = distDest <= guide.arrivalRadiusM ||
    (remainingM <= guide.arrivalRadiusM && best.cross <= guide.offRouteM);
  const offRoute = !arrived && best.cross > guide.offRouteM;
  const next = guide.maneuvers.find((m) => m.atM > best.progress + 4) ??
    guide.maneuvers[guide.maneuvers.length - 1];
  const segBearing = bearingDeg31(
    guide.points[best.seg], guide.points[best.seg + 1]);
  const heading = opts.headingDeg ?? segBearing;
  const now = opts.nowMs ?? 0;
  const offSince = opts.offRouteSinceMs ?? null;
  const sustained = offRoute && offSince !== null && now - offSince >= 4000;
  const cooldownOk = opts.lastRecalculateMs == null ||
    now - opts.lastRecalculateMs >= 8000;
  const shouldRecalculate = sustained && cooldownOk;
  const speed = clamp(opts.speedKmh ??
    (guide.mode === "carro" ? 22 : 4.6), 1, 60);
  const etaMin = arrived ? 0
    : Math.max(1, Math.round(remainingM / 1000 / speed * 60));
  const distanceToManeuverM = arrived ? 0
    : round1(Math.max(0, next.atM - best.progress));
  const instruction = arrived
    ? `Você chegou: ${guide.destinationName}`
    : offRoute
      ? `Fora da rota (${formatGuideDistance31(best.cross)} da linha)` +
        (shouldRecalculate ? " — recalculando pelas vias do dado"
          : " — volte à linha ou aguarde o recálculo")
      : next.kind === "chegada"
        ? `Siga até ${guide.destinationName}`
        : `${next.instruction} em ${formatGuideDistance31(distanceToManeuverM)}`;
  return {
    status: arrived ? "chegou" : offRoute ? "fora-da-rota" : "seguindo",
    progressM: round1(best.progress), remainingM: round1(remainingM),
    crossTrackM: round1(best.cross),
    nextManeuver: next, distanceToManeuverM,
    instruction,
    arrow: arrived ? ARROWS31.chegada : offRoute ? "↺" : ARROWS31[next.kind],
    arrowRelativeRad: Math.round(
      signedDeltaDeg(heading, next.bearingDeg) * Math.PI / 180 * 1000) / 1000,
    bearingDeg: Math.round(segBearing), cardinal: cardinal31(segBearing),
    etaMin, shouldRecalculate,
    recalculateReason: shouldRecalculate
      ? `desvio de ${formatGuideDistance31(best.cross)} sustentado; ` +
        "nova rota só pelo grafo das vias locais"
      : null,
    caption: `${instruction}. Restam ${formatGuideDistance31(remainingM)}` +
      (etaMin !== null ? `, ≈ ${etaMin} min (estimativa declarada).` : "."),
  };
}

/** Layout do cartão-guia: cabe sem corte de 320 px ao desktop. */
export function guideHudLayout31(
  viewportW: number, viewportH: number,
  opts: { safeTop?: number; safeLeft?: number; safeRight?: number; largeTargets?: boolean } = {},
): { widthPx: number; leftPx: number; topPx: number; minHeightPx: number; fits: boolean } {
  const safeLeft = clamp(opts.safeLeft ?? 8, 0, 64);
  const safeRight = clamp(opts.safeRight ?? 8, 0, 64);
  const widthPx = Math.max(240, Math.min(380, viewportW - safeLeft - safeRight));
  const leftPx = Math.max(safeLeft, Math.round((viewportW - widthPx) / 2));
  const topPx = clamp(opts.safeTop ?? 8, 0, 64) + 64; // abaixo do HUD superior
  const minHeightPx = opts.largeTargets ? 72 : 60;
  return {
    widthPx, leftPx, topPx, minHeightPx,
    fits: leftPx + widthPx <= viewportW - safeRight + 1 &&
      topPx + minHeightPx <= viewportH - 8,
  };
}

/** Pontos da rota p/ minimapa (mesma transformação do desenho). */
export function minimapRoutePoints31(
  guide: RouteGuide31 | null,
  transform: (x: number, z: number) => { px: number; py: number },
  maxPoints = 220,
): { px: number; py: number }[] {
  if (!guide) return [];
  const step = Math.max(1, Math.ceil(guide.points.length / maxPoints));
  const out: { px: number; py: number }[] = [];
  for (let i = 0; i < guide.points.length; i += step) {
    out.push(transform(guide.points[i].x, guide.points[i].z));
  }
  const last = guide.points[guide.points.length - 1];
  const lastPx = transform(last.x, last.z);
  if (!out.length || out[out.length - 1].px !== lastPx.px ||
      out[out.length - 1].py !== lastPx.py) out.push(lastPx);
  return out;
}
