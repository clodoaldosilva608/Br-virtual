/**
 * Refino 19 — núcleo puro do Centro Histórico como vertical slice.
 *
 * Sem THREE/DOM/rede. Só associação honesta sobre dado local já
 * carregado (nome/categoria de POI/landmark, nome de via, planta,
 * declividade medida dos pontos da via): nó histórico só existe
 * onde o dado nomeia o lugar; ladeira genérica de outra cidade/
 * bairro NÃO vira Centro Histórico — só entra como ladeira do
 * slice quando o nome é o da ladeira histórica conhecida ou ela
 * está junto de um nó histórico associado. Nada aqui afirma cor,
 * fachada, planta interna, órgão, loja, catálogo ou preço reais:
 * o desenho (src/historic.ts) é tipologia declarada do dossiê
 * docs/REFERENCIAS-SITIO-HISTORICO.md, sem marca/logotipo e sem
 * copiar figura/textura de terceiro.
 */

export type HistoricNodeKind =
  | "alto-da-se" | "quatro-cantos" | "amparo" | "sao-bento"
  | "sao-francisco" | "mercado-ribeira" | "ladeira";

export const REFINO19_CAPS = {
  /** Tris por nó (2 draws fundidos p/ todos os nós). */
  perNodeTris: 2600,
  perNodeColliders: 48,
  /** Teto global do slice inteiro (A56: entra em 2º plano). */
  globalTris: 18000,
  draws: 2,
  stallsPerNode: 8,
  signsPerNode: 2,
  benchesPerNode: 4,
  plantersPerNode: 6,
  palmsPerNode: 4,
  columnsPerNode: 10,
  /** Interior histórico genérico (construído só ao entrar). */
  interiorTris: 7000,
  interiorDraws: 8,
} as const;

/** Minúsculas sem acento/pontuação p/ casar nome real do dado. */
export function normalizeHistoricName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export interface HistoricPlaceLike {
  name: string;
  category?: string;
  x: number;
  z: number;
  landmark?: boolean;
}

/**
 * Classifica um POI/landmark nomeado. Estrito de propósito:
 * "Rua São Bento" (via) não é o Mosteiro de São Bento, e um POI
 * qualquer com "francisco" no nome não é o Convento São
 * Francisco — exige o substantivo do lugar (mosteiro/convento/
 * igreja/catedral/mercado) ou o nome exato do ponto.
 */
export function classifyHistoricPlace(
  place: { name: string; category?: string },
): HistoricNodeKind | null {
  const n = normalizeHistoricName(place.name);
  if (!n) return null;
  if (n === "alto da se" || n === "catedral da se" ||
      n === "catedral se" || /\bcatedral\b.*\bse\b/.test(n) ||
      n === "igreja da se" || n === "se de olinda") {
    return "alto-da-se";
  }
  if (n === "quatro cantos" || n === "4 cantos" ||
      n === "passo dos quatro cantos") return "quatro-cantos";
  if (n === "mercado da ribeira") return "mercado-ribeira";
  if (/\b(mosteiro|convento|igreja|capela)\b.*\bsao bento\b/.test(n) ||
      n === "sao bento de olinda") return "sao-bento";
  if (/\b(convento|igreja|capela)\b.*\bsao francisco\b/.test(n) ||
      /\bnossa senhora das neves\b/.test(n)) return "sao-francisco";
  // Amparo: bairro/ponto nomeado ou igreja do Amparo; rua é via
  // (classifyHistoricRoad), não ponto.
  if (n === "amparo" || /\b(igreja|capela)\b.*\bamparo\b/.test(n)) {
    return "amparo";
  }
  return null;
}

/** Ladeira histórica nomeada no dossiê/piloto (não qualquer ladeira). */
const HISTORIC_LADEIRAS = new Set([
  "ladeira da misericordia",
  "ladeira do amparo",
  "ladeira da se",
]);

export type HistoricRoadKind = "amparo" | "ladeira" | null;

/**
 * Via do slice: Rua do Amparo e ladeira histórica nomeada.
 * Ladeira genérica devolve null aqui; ela só entra no slice por
 * proximidade comprovada de nó histórico (findHistoricNodes).
 */
export function classifyHistoricRoad(
  name: string | null | undefined,
): HistoricRoadKind {
  if (!name) return null;
  const n = normalizeHistoricName(name);
  if (n === "rua do amparo" || n === "rua amparo") return "amparo";
  if (HISTORIC_LADEIRAS.has(n)) return "ladeira";
  return null;
}

/** Nome de via é uma ladeira qualquer (medição, não associação). */
export function isLadeiraRoadName(
  name: string | null | undefined,
): boolean {
  if (!name) return false;
  return /\bladeira\b/.test(normalizeHistoricName(name));
}

export interface RoadSlope {
  lengthM: number;
  riseM: number;
  /** Declividade média |subida|/comprimento, em %. */
  gradePct: number;
  /** Maior declividade de um trecho entre pontos, em %. */
  maxGradePct: number;
}

/** Declividade medida dos pontos reais da via (y = cota do dado). */
export function roadSlope(
  points: readonly (readonly [number, number, number])[],
): RoadSlope {
  let lengthM = 0;
  let maxGradePct = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const dx = points[i + 1][0] - points[i][0];
    const dz = points[i + 1][2] - points[i][2];
    const dy = points[i + 1][1] - points[i][1];
    const len = Math.hypot(dx, dz);
    if (len < 0.01) continue;
    lengthM += len;
    maxGradePct = Math.max(maxGradePct, Math.abs(dy / len) * 100);
  }
  const riseM = points.length > 1
    ? points[points.length - 1][1] - points[0][1] : 0;
  return {
    lengthM,
    riseM,
    gradePct: lengthM > 0 ? Math.abs(riseM / lengthM) * 100 : 0,
    maxGradePct,
  };
}

export interface HistoricNode {
  kind: HistoricNodeKind;
  /** Nome real vindo do dado (nunca inventado aqui). */
  name: string;
  x: number;
  z: number;
  /** Como associou: poi/landmark nomeado ou via nomeada. */
  source: "poi" | "landmark" | "via";
  /** Declividade medida quando o nó é uma via (ladeira/Amparo). */
  slope?: RoadSlope;
}

export interface HistoricRoadLike {
  name: string | null;
  kind: string;
  width: number;
  points: [number, number, number][];
}

/**
 * Nós do slice a partir dos dados carregados. Dedupe por tipo +
 * proximidade (o mesmo lugar como landmark e POI é um nó só).
 * Ladeira genérica só entra se passar a ≤120 m de um nó já
 * associado (é a ladeira daquele lugar, não uma ladeira qualquer
 * do mapa) e tiver declividade medida ≥4% — nome sem morro não
 * ganha tratamento de ladeira, e morro sem nome também não.
 */
export function findHistoricNodes(
  places: readonly HistoricPlaceLike[],
  roads: readonly HistoricRoadLike[],
): HistoricNode[] {
  const nodes: HistoricNode[] = [];
  const add = (node: HistoricNode): void => {
    const dup = nodes.some((other) =>
      other.kind === node.kind &&
      Math.hypot(other.x - node.x, other.z - node.z) < 160);
    // Via que passa pelo nó vizinho (Rua do Amparo e Ladeira da
    // Misericórdia encontram os Quatro Cantos) não duplica o
    // mobiliário sobre o cruzamento já vestido.
    const overOther = node.source === "via" && nodes.some((other) =>
      other.kind !== node.kind &&
      Math.hypot(other.x - node.x, other.z - node.z) < 90);
    if (!dup && !overOther) nodes.push(node);
  };
  // Landmark primeiro (ponto de orientação), POI depois.
  const ordered = [...places].sort(
    (a, b) => Number(b.landmark ?? false) - Number(a.landmark ?? false),
  );
  for (const place of ordered) {
    const kind = classifyHistoricPlace(place);
    if (!kind) continue;
    add({
      kind, name: place.name, x: place.x, z: place.z,
      source: place.landmark ? "landmark" : "poi",
    });
  }
  for (const road of roads) {
    const kind = classifyHistoricRoad(road.name);
    if (!kind || !road.points.length) continue;
    // Âncora = ponto médio do traçado real da via.
    const mid = road.points[Math.floor(road.points.length / 2)];
    add({
      kind, name: road.name!, x: mid[0], z: mid[2],
      source: "via", slope: roadSlope(road.points),
    });
  }
  if (nodes.length) {
    for (const road of roads) {
      if (!isLadeiraRoadName(road.name) ||
          classifyHistoricRoad(road.name)) continue;
      const slope = roadSlope(road.points);
      if (slope.gradePct < 4 && slope.maxGradePct < 8) continue;
      // Ponto da via mais perto de um nó associado.
      let best: { x: number; z: number; dist: number } | null = null;
      for (const pt of road.points) {
        for (const node of nodes) {
          const dist = Math.hypot(pt[0] - node.x, pt[2] - node.z);
          if (!best || dist < best.dist) {
            best = { x: pt[0], z: pt[2], dist };
          }
        }
      }
      if (best && best.dist <= 120) {
        add({
          kind: "ladeira", name: road.name!, x: best.x, z: best.z,
          source: "via", slope,
        });
      }
    }
  }
  return nodes;
}

export interface HistoricContext {
  /** Linha de contexto do pouso (HUD), tipologia declarada. */
  context: string;
  /** Interior genérico associado, quando há porta associável. */
  interior: "igreja" | "mercado-artesanato" | "atelie" | "nenhum";
  /** Para onde o avatar nasce olhando. */
  facing: "marco" | "porta" | "rua" | "ladeira";
}

const CONTEXTS: Record<HistoricNodeKind, HistoricContext> = {
  "alto-da-se": {
    context: "adro e mirante do Centro Histórico (tipologia genérica)",
    interior: "igreja", facing: "marco",
  },
  "quatro-cantos": {
    context: "cruzamento dos casarões do Centro Histórico",
    interior: "nenhum", facing: "marco",
  },
  amparo: {
    context: "rua de casarões e ateliês genéricos, sem loja real ativada",
    interior: "atelie", facing: "rua",
  },
  "sao-bento": {
    context: "adro de igreja histórica (interior genérico, sem vínculo)",
    interior: "igreja", facing: "porta",
  },
  "sao-francisco": {
    context: "adro de convento histórico (interior genérico, sem vínculo)",
    interior: "igreja", facing: "porta",
  },
  "mercado-ribeira": {
    context: "mercado de artesanato genérico, sem banca/preço real",
    interior: "mercado-artesanato", facing: "porta",
  },
  ladeira: {
    context: "ladeira de paralelepípedo do Centro Histórico",
    interior: "nenhum", facing: "ladeira",
  },
};

export function historicContext(kind: HistoricNodeKind): HistoricContext {
  return CONTEXTS[kind];
}

/**
 * Rumo de nascimento: olha p/ o marco/porta; em rua/ladeira olha
 * ao longo da via no sentido do nó (subindo a ladeira, que é como
 * o lugar se lê), nunca de costas p/ o ponto pousado.
 * Convenção do jogo: frente do avatar = (sin yaw, cos yaw).
 */
export function historicSpawnYaw(args: {
  kind: HistoricNodeKind;
  fromX: number;
  fromZ: number;
  nodeX: number;
  nodeZ: number;
  /** Direção unitária da via no pouso, se houver via comprovada. */
  roadDir?: [number, number] | null;
  /** Direção unitária morro acima, se a declividade foi medida. */
  uphillDir?: [number, number] | null;
}): number {
  const facing = CONTEXTS[args.kind].facing;
  const toNode: [number, number] = [
    args.nodeX - args.fromX, args.nodeZ - args.fromZ,
  ];
  const toLen = Math.hypot(toNode[0], toNode[1]);
  if (facing === "ladeira" && args.uphillDir) {
    return Math.atan2(args.uphillDir[0], args.uphillDir[1]);
  }
  if (facing === "rua" && args.roadDir) {
    // Ao longo da rua, no sentido que aproxima do nó.
    const dot = args.roadDir[0] * toNode[0] + args.roadDir[1] * toNode[1];
    const sign = dot >= 0 ? 1 : -1;
    return Math.atan2(
      args.roadDir[0] * sign, args.roadDir[1] * sign);
  }
  if (toLen > 0.5) return Math.atan2(toNode[0], toNode[1]);
  if (args.roadDir) return Math.atan2(args.roadDir[0], args.roadDir[1]);
  return 0;
}

export interface HistoricDressingPlan {
  stalls: number;
  signs: number;
  benches: number;
  planters: number;
  palms: number;
  columns: number;
  muretaSegments: number;
  handrailSegments: number;
  /** Tris estimados do plano (fórmula declarada, teto conferido). */
  tris: number;
  reasons: string[];
}

/** Custo declarado por peça (caixas fundidas, sem textura nova). */
export const HISTORIC_PIECE_TRIS = {
  stall: 96, sign: 36, bench: 48, planter: 72, palm: 180,
  column: 48, mureta: 24, handrail: 36,
} as const;

/**
 * Plano de mobiliário/vegetação/placa do nó a partir de medidas
 * reais do entorno: frente associável (m), recuo livre comprovado
 * fora da pista/planta (m) e declividade medida (%). Sem recuo
 * comprovado a peça não nasce — calçada estreita do sítio não
 * ganha banca/banco invadindo a passagem.
 */
export function planHistoricDressing(args: {
  kind: HistoricNodeKind;
  frontageM: number;
  clearanceM: number;
  slopePct: number;
}): HistoricDressingPlan {
  const { kind, frontageM, clearanceM, slopePct } = args;
  const reasons: string[] = [];
  const plan: HistoricDressingPlan = {
    stalls: 0, signs: 0, benches: 0, planters: 0, palms: 0,
    columns: 0, muretaSegments: 0, handrailSegments: 0,
    tris: 0, reasons,
  };
  const roomy = clearanceM >= 3.2;
  const walkable = clearanceM >= 2.2;
  const narrow = clearanceM >= 1.4;
  if (!narrow) reasons.push("sem-recuo-comprovado");

  if (narrow) plan.signs = 1;
  if (walkable) {
    plan.benches = Math.min(
      REFINO19_CAPS.benchesPerNode,
      Math.max(1, Math.floor(frontageM / 14)));
    plan.planters = Math.min(
      REFINO19_CAPS.plantersPerNode,
      Math.max(1, Math.floor(frontageM / 11)));
  }
  switch (kind) {
    case "alto-da-se":
      if (roomy) {
        plan.stalls = Math.min(
          REFINO19_CAPS.stallsPerNode,
          Math.max(2, Math.floor(frontageM / 9)));
        plan.palms = 2;
        plan.muretaSegments = Math.min(10, Math.floor(frontageM / 6));
      } else reasons.push("adro-sem-espaco-p-banca");
      break;
    case "quatro-cantos":
      // Cruzamento: nada que bloqueie esquina/pista.
      plan.stalls = 0;
      if (walkable) plan.planters = Math.min(4, plan.planters + 1);
      break;
    case "amparo":
      if (roomy) {
        plan.stalls = Math.min(4, Math.floor(frontageM / 12));
      }
      break;
    case "sao-bento":
    case "sao-francisco":
      if (walkable) {
        plan.muretaSegments = Math.min(8, Math.floor(frontageM / 7));
        plan.palms = kind === "sao-francisco" ? 2 : 1;
      }
      break;
    case "mercado-ribeira":
      if (clearanceM >= 2.6 && frontageM >= 12) {
        plan.columns = Math.min(
          REFINO19_CAPS.columnsPerNode,
          Math.floor(frontageM / 3.2));
      } else reasons.push("sem-frente-p-colunata");
      if (roomy) {
        plan.stalls = Math.min(
          REFINO19_CAPS.stallsPerNode,
          Math.max(2, Math.floor(frontageM / 8)));
      }
      break;
    case "ladeira":
      plan.stalls = 0;
      if (slopePct >= 6 && narrow) {
        plan.handrailSegments = Math.min(
          12, Math.max(2, Math.floor(frontageM / 8)));
      } else if (slopePct < 6) reasons.push("declividade-baixa-p-corrimao");
      break;
  }
  plan.tris =
    plan.stalls * HISTORIC_PIECE_TRIS.stall +
    plan.signs * HISTORIC_PIECE_TRIS.sign +
    plan.benches * HISTORIC_PIECE_TRIS.bench +
    plan.planters * HISTORIC_PIECE_TRIS.planter +
    plan.palms * HISTORIC_PIECE_TRIS.palm +
    plan.columns * HISTORIC_PIECE_TRIS.column +
    plan.muretaSegments * HISTORIC_PIECE_TRIS.mureta +
    plan.handrailSegments * HISTORIC_PIECE_TRIS.handrail;
  if (plan.tris > REFINO19_CAPS.perNodeTris) {
    // Teto rígido: corta banca/palmeira primeiro (peça grande),
    // nunca placa/banco que orientam o pouso.
    while (plan.tris > REFINO19_CAPS.perNodeTris && plan.stalls > 0) {
      plan.stalls--;
      plan.tris -= HISTORIC_PIECE_TRIS.stall;
    }
    while (plan.tris > REFINO19_CAPS.perNodeTris && plan.palms > 0) {
      plan.palms--;
      plan.tris -= HISTORIC_PIECE_TRIS.palm;
    }
    reasons.push("teto-por-no");
  }
  return plan;
}

export interface HistoricInteriorAssessment {
  kind: HistoricNodeKind;
  interior: HistoricContext["interior"];
  eligible: boolean;
  reasons: string[];
}

/**
 * Interior histórico genérico só com POI+planta fortes, porta
 * voltada à rua e soleira transponível (mesmo espírito dos
 * Refino 15/16). Sem isso, o interior genérico anterior fica —
 * nenhuma planta interna é afirmada.
 */
export function assessHistoricInterior(args: {
  kind: HistoricNodeKind;
  areaM2: number;
  depthM: number;
  widthM: number;
  poiDistanceM: number;
  roadFacing: number;
  steppable: boolean;
}): HistoricInteriorAssessment {
  const interior = CONTEXTS[args.kind].interior;
  const reasons: string[] = [];
  if (interior === "nenhum") reasons.push("no-sem-interior");
  if (args.areaM2 < 45) reasons.push("planta<45m2");
  if (args.depthM < 5.5) reasons.push("profundidade<5.5m");
  if (args.widthM < 4.5) reasons.push("largura<4.5m");
  const strong = args.poiDistanceM === 0 || args.poiDistanceM <= 8 ||
    (args.poiDistanceM <= 15 && args.areaM2 >= 250);
  if (!strong) reasons.push("poi-sem-planta-forte");
  if (args.roadFacing < 0.02) reasons.push("porta-sem-frente-pra-rua");
  if (!args.steppable) reasons.push("soleira-nao-transponivel");
  return {
    kind: args.kind, interior,
    eligible: reasons.length === 0, reasons,
  };
}
