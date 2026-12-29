/**
 * Refino 38 — pouso de atalho sempre em rua/calçada pavimentada
 * com contexto e carro perto; noite legível provada.
 * Defeito restante do Refino 37: Encruzilhada com prédios e carro
 * a 38 m, mas pouso em lote/área aberta sem rua pavimentada no
 * enquadramento. Causa: safeSpawnPoint aceitava o ponto original
 * fora da pista com bônus e premiava folga aberta (lote) sobre
 * calçada. Agora candidato só existe dentro da faixa pavimentada
 * desenhada (calçada da via ou via de pedestre), olhando ao longo
 * da rua, e folga excessiva não vence contexto urbano.
 * Núcleo puro: matemática declarada, sem rede/storage/fonte nova.
 */
const clamp = (v: number, a: number, b: number) =>
  Math.min(b, Math.max(a, Number.isFinite(v) ? v : a));

export interface LandingCandidate38 {
  /** Distância do candidato ao eixo da via (m). */
  lateralM: number;
  /** Meia-pista desenhada (m). */
  halfM: number;
  /** Largura de calçada desenhada (m); 0 em via de pedestre. */
  walkM: number;
  pedestrian: boolean;
  namedRoad: boolean;
  /** Folga livre de prédio ao redor (m, teto medido no runtime). */
  clearanceM: number;
  /** Distância ao ponto do atalho (m). */
  distToPlaceM: number;
  /** Prédios reais a 8–30 m (contexto, contados no runtime). */
  buildingsNear: number;
}

export interface LandingVerdict38 {
  paved: boolean;
  surface: "calcada" | "via-pedestre" | "fora";
  score: number;
  note: string;
}

/**
 * Pavimentado = dentro da calçada desenhada (meia-pista + margem
 * de meio-fio até meia-pista+calçada) ou sobre via de pedestre.
 * Lote, grama, terra e meio da pista de carro não são pouso.
 */
export function landingVerdict38(c: LandingCandidate38): LandingVerdict38 {
  const lateral = Math.abs(c.lateralM);
  let surface: LandingVerdict38["surface"] = "fora";
  if (c.pedestrian) {
    if (lateral <= Math.max(0.8, c.halfM)) surface = "via-pedestre";
  } else if (lateral >= c.halfM + 0.25 &&
      lateral <= c.halfM + Math.max(0.9, c.walkM) + 0.15) {
    surface = "calcada";
  }
  if (surface === "fora") {
    return {
      paved: false, surface, score: -Infinity,
      note: "Fora da faixa pavimentada desenhada: lote/meio de " +
        "pista não é pouso de atalho.",
    };
  }
  // Folga boa até ~2,2 m; além disso é lote aberto e perde ponto.
  const clear = clamp(c.clearanceM, 0, 4);
  const clearScore = clear <= 2.2 ? clear * 12 : 26.4 - (clear - 2.2) * 9;
  const score =
    (surface === "calcada" ? 40 : 34) +
    (c.namedRoad ? 18 : 0) +
    Math.min(c.walkM, 2.3) * 10 +
    clearScore +
    Math.min(c.buildingsNear, 6) * 4 -
    c.distToPlaceM * 0.45;
  return {
    paved: true, surface, score: Math.round(score * 100) / 100,
    note: surface === "calcada"
      ? "Pouso em calçada pavimentada da via real, olhando ao " +
        "longo da rua com contexto."
      : "Pouso em via de pedestre pavimentada do dado.",
  };
}

/** Rumo de câmera p/ olhar ao longo da rua (sentido do lugar). */
export function landingFaceYaw38(args: {
  dirX: number; dirZ: number;
  toPlaceX: number; toPlaceZ: number;
}): number {
  const len = Math.hypot(args.dirX, args.dirZ) || 1;
  let vx = args.dirX / len, vz = args.dirZ / len;
  if (vx * args.toPlaceX + vz * args.toPlaceZ < 0) { vx = -vx; vz = -vz; }
  // Convenção do main: camYaw atrás do avatar, frente = -dir(cam).
  return Math.atan2(-vx, -vz);
}

/**
 * Piso de legibilidade noturna em cena de rua (não só aérea):
 * hemisfério sobe contido com a noite, exposição respeita o teto
 * auditado de 1,15 e o poste/janela seguem sendo a luz da cena.
 */
export function nightLegibility38(night01: number): {
  hemiScale: number; exposureCap: number; note: string;
} {
  const night = clamp(night01, 0, 1);
  return {
    hemiScale: Math.round((1 + night * 0.22) * 1000) / 1000,
    exposureCap: 1.15,
    note: "Noite legível sem lavar: hemisfério +22% no auge, " +
      "exposição dentro do teto auditado; nenhuma luz/geografia " +
      "inventada.",
  };
}
