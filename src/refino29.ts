/**
 * Refino 29 — grafo de rotas ligado às vias locais e atendimento
 * interno refinado.
 *
 * O grafo nasce só das polilinhas de via fornecidas pelo dado
 * local. Cruzamento geométrico entre duas vias vira nó porque as
 * linhas realmente se cruzam no dado; nenhuma rua, linha,
 * horário ou ponto de ônibus é inventado. O recorte local não
 * traz oneway/maxspeed/ponte/túnel/camada: por isso a rota é
 * bidirecional no modelo e o tempo é estimativa declarada por
 * classe de via, não promessa de trânsito nem de legalidade.
 */

export type RouteMode29 = "pe" | "carro";
export type InteriorKind29 =
  | "comercio" | "servico" | "reparticao" | "saude" | "escola" | "cultura";

export interface RoadInput29 {
  id?: number | string;
  name: string | null;
  kind: string;
  width?: number;
  /** Pontos locais [x, y, z], 1 unidade = 1 m. */
  points: readonly (readonly [number, number, number])[];
}

export interface RouteNode29 {
  id: number;
  x: number;
  z: number;
}

export interface RouteEdge29 {
  a: number;
  b: number;
  name: string | null;
  kind: string;
  lengthM: number;
  walk: boolean;
  car: boolean;
  ax: number; az: number; bx: number; bz: number;
}

export interface RouteGraph29 {
  nodes: RouteNode29[];
  edges: RouteEdge29[];
  adjacency: Map<number, number[]>;
  edgeGrid: Map<string, number[]>;
  stats: {
    roads: number;
    rawSegments: number;
    splitPoints: number;
    nodes: number;
    edges: number;
    walkEdges: number;
    carEdges: number;
    namedEdges: number;
  };
  note: string;
}

export interface RouteStep29 {
  instruction: string;
  street: string | null;
  distanceM: number;
}

export interface RouteResult29 {
  found: boolean;
  mode: RouteMode29;
  distanceM: number;
  networkDistanceM: number;
  accessDistanceM: number;
  durationMin: number | null;
  durationLabel: string;
  speedAssumption: string;
  streets: { name: string; distanceM: number }[];
  steps: RouteStep29[];
  points: { x: number; z: number }[];
  originSnapM: number | null;
  destinationSnapM: number | null;
  graph: RouteGraph29["stats"];
  note: string;
}

const PEDESTRIAN_KINDS29 = new Set([
  "footway", "path", "steps", "pedestrian", "cycleway", "corridor",
]);
const CAR_SPEED_KMH29: Record<string, number> = {
  motorway: 55, trunk: 42, primary: 32, primary_link: 24,
  secondary: 28, secondary_link: 22, tertiary: 24,
  tertiary_link: 20, unclassified: 17, residential: 18,
  living_street: 11, service: 10, track: 8, busway: 22,
};
const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
const round1 = (value: number): number => Math.round(value * 10) / 10;

export function routeAccess29(kind: string): { walk: boolean; car: boolean } {
  if (PEDESTRIAN_KINDS29.has(kind)) return { walk: true, car: false };
  return { walk: true, car: true };
}

export function estimatedSpeedKmh29(
  mode: RouteMode29,
  kind: string,
  speedScale = 1,
): number {
  const scale = clamp(speedScale, 0.35, 1.15);
  if (mode === "pe") {
    const base = kind === "steps" ? 2.4 : kind === "path" ? 3.9 : 4.6;
    return Math.round(base * scale * 10) / 10;
  }
  return Math.round((CAR_SPEED_KMH29[kind] ?? 16) * scale * 10) / 10;
}

interface RawSegment29 {
  ax: number; az: number; bx: number; bz: number;
  name: string | null;
  kind: string;
  splits: number[];
}

const CELL29 = 48;
const cellKey29 = (x: number, z: number): string =>
  `${Math.floor(x / CELL29)},${Math.floor(z / CELL29)}`;

function segmentIntersection29(
  a: RawSegment29,
  b: RawSegment29,
): { t: number; u: number } | null {
  const rX = a.bx - a.ax;
  const rZ = a.bz - a.az;
  const sX = b.bx - b.ax;
  const sZ = b.bz - b.az;
  const denom = rX * sZ - rZ * sX;
  const qX = b.ax - a.ax;
  const qZ = b.az - a.az;
  if (Math.abs(denom) < 1e-9) return null; // paralelo/colinear: sem nó novo
  const t = (qX * sZ - qZ * sX) / denom;
  const u = (qX * rZ - qZ * rX) / denom;
  if (t < -0.0001 || t > 1.0001 || u < -0.0001 || u > 1.0001) return null;
  return { t: clamp(t, 0, 1), u: clamp(u, 0, 1) };
}

/**
 * Constrói o grafo uma vez (o runtime chama sob demanda e guarda
 * em cache). Segmentos longos são partidos nos cruzamentos reais
 * das polilinhas; nós próximos a 0,25 m são o mesmo nó.
 */
export function buildRouteGraph29(roads: readonly RoadInput29[]): RouteGraph29 {
  const raw: RawSegment29[] = [];
  for (const road of roads) {
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      if (!a || !b) continue;
      if (Math.hypot(b[0] - a[0], b[2] - a[2]) < 0.35) continue;
      raw.push({
        ax: a[0], az: a[2], bx: b[0], bz: b[2],
        name: road.name, kind: road.kind, splits: [0, 1],
      });
    }
  }
  const grid = new Map<string, number[]>();
  raw.forEach((segment, index) => {
    const minX = Math.min(segment.ax, segment.bx);
    const maxX = Math.max(segment.ax, segment.bx);
    const minZ = Math.min(segment.az, segment.bz);
    const maxZ = Math.max(segment.az, segment.bz);
    for (let cx = Math.floor(minX / CELL29);
         cx <= Math.floor(maxX / CELL29); cx++) {
      for (let cz = Math.floor(minZ / CELL29);
           cz <= Math.floor(maxZ / CELL29); cz++) {
        const key = `${cx},${cz}`;
        const list = grid.get(key) ?? [];
        list.push(index);
        grid.set(key, list);
      }
    }
  });
  let splitPoints = 0;
  const checked = new Set<string>();
  for (const list of grid.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const aIndex = list[i];
        const bIndex = list[j];
        const pairKey = aIndex < bIndex
          ? `${aIndex}:${bIndex}` : `${bIndex}:${aIndex}`;
        if (checked.has(pairKey)) continue;
        checked.add(pairKey);
        const hit = segmentIntersection29(raw[aIndex], raw[bIndex]);
        if (!hit) continue;
        // Cruzamento no interior de pelo menos uma via vira nó;
        // ponta-ponta já é nó pelo arredondamento de coordenada.
        if (hit.t > 0.001 && hit.t < 0.999) {
          raw[aIndex].splits.push(hit.t);
          splitPoints++;
        }
        if (hit.u > 0.001 && hit.u < 0.999) {
          raw[bIndex].splits.push(hit.u);
          splitPoints++;
        }
      }
    }
  }

  const nodes: RouteNode29[] = [];
  const nodeByKey = new Map<string, number>();
  const nodeFor = (x: number, z: number): number => {
    const key = `${Math.round(x * 4)},${Math.round(z * 4)}`;
    const existing = nodeByKey.get(key);
    if (existing !== undefined) return existing;
    const id = nodes.length;
    nodes.push({ id, x, z });
    nodeByKey.set(key, id);
    return id;
  };
  const edges: RouteEdge29[] = [];
  const adjacency = new Map<number, number[]>();
  const edgeGrid = new Map<string, number[]>();
  const addAdjacency = (node: number, edge: number): void => {
    const list = adjacency.get(node) ?? [];
    list.push(edge);
    adjacency.set(node, list);
  };
  for (const segment of raw) {
    const splits = [...new Set(segment.splits.map(
      (t) => Math.round(t * 100000) / 100000))].sort((a, b) => a - b);
    const access = routeAccess29(segment.kind);
    for (let i = 0; i < splits.length - 1; i++) {
      const t0 = splits[i];
      const t1 = splits[i + 1];
      const ax = segment.ax + (segment.bx - segment.ax) * t0;
      const az = segment.az + (segment.bz - segment.az) * t0;
      const bx = segment.ax + (segment.bx - segment.ax) * t1;
      const bz = segment.az + (segment.bz - segment.az) * t1;
      const lengthM = Math.hypot(bx - ax, bz - az);
      if (lengthM < 0.3) continue;
      const a = nodeFor(ax, az);
      const b = nodeFor(bx, bz);
      if (a === b) continue;
      const edgeIndex = edges.length;
      edges.push({
        a, b, name: segment.name, kind: segment.kind, lengthM,
        walk: access.walk, car: access.car, ax, az, bx, bz,
      });
      addAdjacency(a, edgeIndex);
      addAdjacency(b, edgeIndex);
      const midKey = cellKey29((ax + bx) / 2, (az + bz) / 2);
      const list = edgeGrid.get(midKey) ?? [];
      list.push(edgeIndex);
      edgeGrid.set(midKey, list);
    }
  }
  return {
    nodes,
    edges,
    adjacency,
    edgeGrid,
    stats: {
      roads: roads.length,
      rawSegments: raw.length,
      splitPoints,
      nodes: nodes.length,
      edges: edges.length,
      walkEdges: edges.filter((edge) => edge.walk).length,
      carEdges: edges.filter((edge) => edge.car).length,
      namedEdges: edges.filter((edge) => edge.name).length,
    },
    note: "Grafo só das vias locais; sem oneway/maxspeed/ponte/" +
      "túnel no recorte, rota bidirecional e tempo estimado declarado.",
  };
}

interface Snap29 {
  edge: number;
  t: number;
  x: number;
  z: number;
  distanceM: number;
}

function snapToGraph29(
  graph: RouteGraph29,
  x: number,
  z: number,
  mode: RouteMode29,
  maxSnapM: number,
): Snap29 | null {
  let best: Snap29 | null = null;
  const rings = Math.max(1, Math.ceil(maxSnapM / CELL29));
  const centerCx = Math.floor(x / CELL29);
  const centerCz = Math.floor(z / CELL29);
  const seen = new Set<number>();
  for (let cx = centerCx - rings; cx <= centerCx + rings; cx++) {
    for (let cz = centerCz - rings; cz <= centerCz + rings; cz++) {
      for (const edgeIndex of graph.edgeGrid.get(`${cx},${cz}`) ?? []) {
        if (seen.has(edgeIndex)) continue;
        seen.add(edgeIndex);
        const edge = graph.edges[edgeIndex];
        if (mode === "pe" ? !edge.walk : !edge.car) continue;
        const dx = edge.bx - edge.ax;
        const dz = edge.bz - edge.az;
        const length2 = dx * dx + dz * dz || 1;
        const t = clamp(((x - edge.ax) * dx + (z - edge.az) * dz) / length2, 0, 1);
        const px = edge.ax + dx * t;
        const pz = edge.az + dz * t;
        const distanceM = Math.hypot(x - px, z - pz);
        if (distanceM <= maxSnapM && (!best || distanceM < best.distanceM)) {
          best = { edge: edgeIndex, t, x: px, z: pz, distanceM };
        }
      }
    }
  }
  return best;
}

interface HeapItem29 { node: number; cost: number }
class MinHeap29 {
  private items: HeapItem29[] = [];
  get size(): number { return this.items.length; }
  push(item: HeapItem29): void {
    this.items.push(item);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = Math.floor((i - 1) / 2);
      if (this.items[parent].cost <= this.items[i].cost) break;
      [this.items[parent], this.items[i]] = [this.items[i], this.items[parent]];
      i = parent;
    }
  }
  pop(): HeapItem29 | undefined {
    const top = this.items[0];
    const last = this.items.pop();
    if (last && this.items.length) {
      this.items[0] = last;
      let i = 0;
      for (;;) {
        const left = i * 2 + 1;
        const right = left + 1;
        let smallest = i;
        if (left < this.items.length &&
            this.items[left].cost < this.items[smallest].cost) smallest = left;
        if (right < this.items.length &&
            this.items[right].cost < this.items[smallest].cost) smallest = right;
        if (smallest === i) break;
        [this.items[smallest], this.items[i]] =
          [this.items[i], this.items[smallest]];
        i = smallest;
      }
    }
    return top;
  }
}

const bearing29 = (
  from: { x: number; z: number },
  to: { x: number; z: number },
): number => Math.atan2(to.x - from.x, -(to.z - from.z));

function turnInstruction29(deltaRad: number, street: string | null): string {
  const target = street ? ` para ${street}` : "";
  const abs = Math.abs(deltaRad);
  if (abs < 0.42) return `Siga em frente${target}`;
  if (abs > 2.65) return `Faça o retorno${target}`;
  // x=leste, z=sul: delta positivo gira para a direita do rumo.
  return deltaRad > 0 ? `Vire à direita${target}` : `Vire à esquerda${target}`;
}

/**
 * Rota a pé/carro entre dois pontos reais. Origem/destino são
 * ligados à via mais próxima do modo; esse acesso reto é somado e
 * declarado separadamente, nunca disfarçado de rua.
 */
export function findRoute29(
  graph: RouteGraph29,
  origin: { x: number; z: number },
  destination: { x: number; z: number },
  mode: RouteMode29,
  options: { maxSnapM?: number; speedScale?: number } = {},
): RouteResult29 {
  const maxSnapM = clamp(options.maxSnapM ?? 220, 20, 600);
  const speedScale = clamp(options.speedScale ?? 1, 0.35, 1.15);
  const note = "Distância sobre vias do dado local; tempo é " +
    "estimativa declarada por classe de via. Sem linha, horário " +
    "ou ponto de ônibus; sem oneway/maxspeed/ponte/túnel no recorte.";
  const empty = (
    originSnapM: number | null,
    destinationSnapM: number | null,
    message: string,
  ): RouteResult29 => ({
    found: false,
    mode,
    distanceM: 0,
    networkDistanceM: 0,
    accessDistanceM: 0,
    durationMin: null,
    durationLabel: message,
    speedAssumption: mode === "pe"
      ? "a pé 4,6 km/h (estimativa declarada)"
      : "carro 10–32 km/h por classe de via (estimativa declarada)",
    streets: [],
    steps: [],
    points: [],
    originSnapM,
    destinationSnapM,
    graph: graph.stats,
    note,
  });
  const originSnap = snapToGraph29(graph, origin.x, origin.z, mode, maxSnapM);
  const destinationSnap = snapToGraph29(
    graph, destination.x, destination.z, mode, maxSnapM);
  if (!originSnap || !destinationSnap) {
    return empty(
      originSnap ? round1(originSnap.distanceM) : null,
      destinationSnap ? round1(destinationSnap.distanceM) : null,
      !originSnap
        ? "Origem longe demais de uma via do dado para ligar sem inventar caminho."
        : "Destino longe demais de uma via do dado para ligar sem inventar caminho.",
    );
  }

  const START = -1;
  const END = -2;
  const virtualEdges = new Map<number, {
    to: number; lengthM: number; kind: string; name: string | null;
  }[]>();
  const addVirtual = (
    from: number, to: number, lengthM: number,
    kind: string, name: string | null,
  ): void => {
    const list = virtualEdges.get(from) ?? [];
    list.push({ to, lengthM, kind, name });
    virtualEdges.set(from, list);
  };
  const originEdge = graph.edges[originSnap.edge];
  const destinationEdge = graph.edges[destinationSnap.edge];
  addVirtual(START, originEdge.a, originEdge.lengthM * originSnap.t,
    originEdge.kind, originEdge.name);
  addVirtual(START, originEdge.b, originEdge.lengthM * (1 - originSnap.t),
    originEdge.kind, originEdge.name);
  addVirtual(destinationEdge.a, END,
    destinationEdge.lengthM * destinationSnap.t,
    destinationEdge.kind, destinationEdge.name);
  addVirtual(destinationEdge.b, END,
    destinationEdge.lengthM * (1 - destinationSnap.t),
    destinationEdge.kind, destinationEdge.name);
  if (originSnap.edge === destinationSnap.edge) {
    addVirtual(START, END,
      originEdge.lengthM * Math.abs(destinationSnap.t - originSnap.t),
      originEdge.kind, originEdge.name);
  }

  const dist = new Map<number, number>([[START, 0]]);
  const prev = new Map<number, {
    from: number; lengthM: number; kind: string; name: string | null;
  }>();
  const heap = new MinHeap29();
  heap.push({ node: START, cost: 0 });
  const settled = new Set<number>();
  while (heap.size) {
    const current = heap.pop()!;
    if (settled.has(current.node)) continue;
    settled.add(current.node);
    if (current.node === END) break;
    const relax = (
      to: number, lengthM: number, kind: string, name: string | null,
    ): void => {
      const next = current.cost + lengthM;
      if (next < (dist.get(to) ?? Infinity)) {
        dist.set(to, next);
        prev.set(to, { from: current.node, lengthM, kind, name });
        heap.push({ node: to, cost: next });
      }
    };
    for (const edge of virtualEdges.get(current.node) ?? []) {
      relax(edge.to, edge.lengthM, edge.kind, edge.name);
    }
    if (current.node >= 0) {
      for (const edgeIndex of graph.adjacency.get(current.node) ?? []) {
        const edge = graph.edges[edgeIndex];
        if (mode === "pe" ? !edge.walk : !edge.car) continue;
        relax(edge.a === current.node ? edge.b : edge.a,
          edge.lengthM, edge.kind, edge.name);
      }
    }
  }
  if (!dist.has(END)) {
    return empty(
      round1(originSnap.distanceM),
      round1(destinationSnap.distanceM),
      "Sem ligação pelas vias do dado entre origem e destino; nenhuma rota foi inventada.",
    );
  }

  const nodePath: number[] = [];
  const legs: { lengthM: number; kind: string; name: string | null }[] = [];
  let cursor = END;
  while (cursor !== START) {
    nodePath.unshift(cursor);
    const step = prev.get(cursor);
    if (!step) break;
    legs.unshift({
      lengthM: step.lengthM, kind: step.kind, name: step.name,
    });
    cursor = step.from;
  }
  nodePath.unshift(START);
  const points: { x: number; z: number }[] = [
    { x: origin.x, z: origin.z },
    { x: originSnap.x, z: originSnap.z },
  ];
  for (const node of nodePath) {
    if (node >= 0) points.push({ x: graph.nodes[node].x, z: graph.nodes[node].z });
  }
  points.push(
    { x: destinationSnap.x, z: destinationSnap.z },
    { x: destination.x, z: destination.z },
  );
  const dedupedPoints = points.filter((point, index) =>
    index === 0 || Math.hypot(
      point.x - points[index - 1].x, point.z - points[index - 1].z) > 0.2);

  const networkDistanceM = dist.get(END) ?? 0;
  const accessDistanceM = originSnap.distanceM + destinationSnap.distanceM;
  const distanceM = networkDistanceM + accessDistanceM;
  let durationHours = accessDistanceM / 1000 /
    estimatedSpeedKmh29(mode, "residential", speedScale);
  for (const leg of legs) {
    durationHours += leg.lengthM / 1000 /
      estimatedSpeedKmh29(mode, leg.kind, speedScale);
  }
  const durationMin = Math.max(1, Math.round(durationHours * 60));

  const streets: { name: string; distanceM: number }[] = [];
  for (const leg of legs) {
    if (!leg.name || leg.lengthM < 1) continue;
    const last = streets[streets.length - 1];
    if (last && last.name === leg.name) last.distanceM += leg.lengthM;
    else streets.push({ name: leg.name, distanceM: leg.lengthM });
  }
  for (const street of streets) street.distanceM = round1(street.distanceM);

  const steps: RouteStep29[] = [];
  let previousBearing: number | null = null;
  let legPointIndex = 1; // depois da origem, no ponto de ligação
  for (const leg of legs) {
    if (leg.lengthM < 2) continue;
    const from = dedupedPoints[Math.min(legPointIndex, dedupedPoints.length - 1)];
    const to = dedupedPoints[Math.min(
      legPointIndex + 1, dedupedPoints.length - 1)];
    const bearing = bearing29(from, to);
    const delta = previousBearing === null ? 0 : Math.atan2(
      Math.sin(bearing - previousBearing),
      Math.cos(bearing - previousBearing));
    const instruction = previousBearing === null
      ? `Comece${leg.name ? ` por ${leg.name}` : ""}`
      : turnInstruction29(delta, leg.name);
    const last = steps[steps.length - 1];
    if (last && last.street === leg.name &&
        instruction.startsWith("Siga em frente")) {
      last.distanceM = round1(last.distanceM + leg.lengthM);
    } else {
      steps.push({
        instruction,
        street: leg.name,
        distanceM: round1(leg.lengthM),
      });
    }
    previousBearing = bearing;
    legPointIndex++;
  }
  if (!steps.length) {
    steps.push({
      instruction: "Destino na mesma via da origem",
      street: originEdge.name,
      distanceM: round1(networkDistanceM),
    });
  }

  return {
    found: true,
    mode,
    distanceM: round1(distanceM),
    networkDistanceM: round1(networkDistanceM),
    accessDistanceM: round1(accessDistanceM),
    durationMin,
    durationLabel: `≈ ${durationMin} min (estimativa declarada)`,
    speedAssumption: mode === "pe"
      ? "a pé 4,6 km/h; escada/caminho mais lentos (estimativa)"
      : "carro 10–32 km/h por classe de via, sem trânsito real (estimativa)",
    streets,
    steps: steps.slice(0, 24),
    points: dedupedPoints,
    originSnapM: round1(originSnap.distanceM),
    destinationSnapM: round1(destinationSnap.distanceM),
    graph: graph.stats,
    note,
  };
}

// ------------------------------------------------------------------
// Interiores, fila e atendente refinados (presença sem aceite)
// ------------------------------------------------------------------

export interface InteriorService29 {
  kind: InteriorKind29;
  flow: string[];
  queuePolicy: string;
  attendantRole: string;
  accessibility: string[];
  privacy: string;
  presenceEnabled: false;
  inventedCatalog: false;
  note: string;
}

const SERVICE29: Record<InteriorKind29, Omit<
  InteriorService29, "kind" | "presenceEnabled" | "inventedCatalog" | "note">> = {
  comercio: {
    flow: ["entrada", "circulação", "exposição genérica", "balcão", "saída"],
    queuePolicy: "Senha genérica só na demonstração local; sem preço, pedido ou pagamento.",
    attendantRole: "Atendente genérico de demonstração, sem catálogo da loja.",
    accessibility: ["soleira nivelada", "circulação livre", "balcão baixo"],
    privacy: "Nenhum dado pessoal, compra ou cadastro é coletado.",
  },
  servico: {
    flow: ["recepção", "espera", "balcão", "sala genérica", "saída"],
    queuePolicy: "Senha genérica só na demonstração local; sem agendamento real.",
    attendantRole: "Atendente genérico de demonstração, sem serviço contratado.",
    accessibility: ["circulação livre", "balcão baixo", "espera com assento"],
    privacy: "Nenhum documento, telefone ou cadastro é coletado.",
  },
  reparticao: {
    flow: ["recepção", "triagem genérica", "espera", "guichê", "setor genérico", "saída"],
    queuePolicy: "Senha genérica só na demonstração local; sem protocolo ou agendamento oficial.",
    attendantRole: "Atendente genérico sem vínculo oficial; orienta só o fluxo demonstrativo.",
    accessibility: ["soleira nivelada", "guichê baixo", "circulação livre", "rota tátil só se comprovada"],
    privacy: "Nenhum dado pessoal ou documento é coletado; sem vínculo oficial.",
  },
  saude: {
    flow: ["recepção", "triagem genérica", "espera", "sala genérica", "saída"],
    queuePolicy: "Senha genérica só na demonstração local; sem prontuário ou consulta real.",
    attendantRole: "Atendente genérico de demonstração, sem orientação clínica.",
    accessibility: ["circulação livre", "balcão baixo", "espera com assento"],
    privacy: "Nenhum dado de saúde ou documento é coletado.",
  },
  escola: {
    flow: ["entrada", "secretaria genérica", "corredor", "sala genérica", "saída"],
    queuePolicy: "Sem fila de matrícula; secretaria só demonstrativa.",
    attendantRole: "Atendente genérico de demonstração, sem matrícula ou documento.",
    accessibility: ["soleira nivelada", "circulação livre"],
    privacy: "Nenhum dado de aluno/responsável é coletado.",
  },
  cultura: {
    flow: ["recepção", "espera", "sala de exposição genérica", "balcão", "saída"],
    queuePolicy: "Senha genérica só na demonstração local; sem ingresso ou horário real.",
    attendantRole: "Atendente genérico de demonstração, sem visitação oficial.",
    accessibility: ["circulação livre", "balcão baixo"],
    privacy: "Nenhum cadastro ou ingresso é coletado/emitido.",
  },
};

export function interiorService29(kind: InteriorKind29): InteriorService29 {
  return {
    kind,
    ...SERVICE29[kind],
    presenceEnabled: false,
    inventedCatalog: false,
    note: "Tipologia genérica dentro da planta real; ativar exige " +
      "aceite de quem responde pelo lugar e conteúdo conferido.",
  };
}

export interface Queue29 {
  enabled: boolean;
  nextTicket: number;
  serving: number;
  waiting: number;
  myTicket: string | null;
  completed: number;
}

export function initialQueue29(enabled = false): Queue29 {
  return {
    enabled, nextTicket: 1, serving: 0, waiting: 0,
    myTicket: null, completed: 0,
  };
}

export function queueAction29(
  queue: Queue29,
  action: "pegar-senha" | "chamar-proxima" | "concluir",
): { queue: Queue29; message: string; waitEstimateMin: number | null } {
  if (!queue.enabled) {
    return {
      queue,
      message: "Fila demonstrativa desligada: sem aceite, nenhuma senha é emitida.",
      waitEstimateMin: null,
    };
  }
  if (action === "pegar-senha") {
    if (queue.myTicket) {
      return {
        queue,
        message: `Você já tem a senha genérica ${queue.myTicket} da demonstração local.`,
        waitEstimateMin: Math.max(1, queue.waiting * 3),
      };
    }
    const ticket = `A${String(queue.nextTicket).padStart(3, "0")}`;
    const next = {
      ...queue,
      nextTicket: queue.nextTicket + 1,
      waiting: queue.waiting + 1,
      myTicket: ticket,
    };
    return {
      queue: next,
      message: `Senha genérica ${ticket} da demonstração local. ` +
        "Não é senha real do lugar.",
      waitEstimateMin: Math.max(1, next.waiting * 3),
    };
  }
  if (action === "chamar-proxima") {
    if (queue.waiting <= 0) {
      return { queue, message: "Ninguém aguardando na demonstração local.", waitEstimateMin: 0 };
    }
    const serving = queue.serving + 1;
    const next = { ...queue, serving, waiting: queue.waiting - 1 };
    return {
      queue: next,
      message: `Chamando A${String(serving).padStart(3, "0")} ` +
        "na demonstração local.",
      waitEstimateMin: Math.max(0, next.waiting * 3),
    };
  }
  const next = {
    ...queue,
    completed: queue.completed + (queue.serving > 0 ? 1 : 0),
    myTicket: null,
  };
  return {
    queue: next,
    message: "Atendimento demonstrativo concluído; nada foi registrado.",
    waitEstimateMin: Math.max(0, next.waiting * 3),
  };
}

export function attendantDialogue29(
  kind: InteriorKind29,
  demoEnabled: boolean,
  step = 0,
): { line: string; options: string[]; presenceEnabled: false } {
  if (!demoEnabled) {
    return {
      line: "Atendente genérico da demonstração local. Este ponto " +
        "ainda não foi ativado por quem responde por ele.",
      options: ["Ver o que falta para ativar", "Conhecer o interior genérico"],
      presenceEnabled: false,
    };
  }
  const lines: Record<InteriorKind29, string[]> = {
    comercio: [
      "Demonstração local: posso mostrar o fluxo entrada → balcão, sem catálogo ou preço.",
      "Para vender de verdade, o responsável precisa aceitar e fornecer o conteúdo conferido.",
    ],
    servico: [
      "Demonstração local: recepção, espera e balcão genéricos, sem agendamento real.",
      "Nenhum documento ou cadastro é pedido nesta demonstração.",
    ],
    reparticao: [
      "Demonstração local sem vínculo oficial: recepção, espera e guichê genéricos.",
      "Sem vínculo oficial: protocolo/agendamento reais exigem autorização e integração do órgão.",
    ],
    saude: [
      "Demonstração local: recepção e espera genéricas, sem orientação clínica.",
      "Nenhum dado de saúde é coletado nesta demonstração.",
    ],
    escola: [
      "Demonstração local: entrada, secretaria e salas genéricas, sem matrícula.",
      "Nenhum dado de aluno ou responsável é coletado.",
    ],
    cultura: [
      "Demonstração local: recepção e exposição genérica, sem ingresso ou horário real.",
      "Visitação oficial exige aceite e conteúdo do responsável.",
    ],
  };
  const options = kind === "escola"
    ? ["Ver fluxo do interior", "Encerrar demonstração"]
    : ["Pegar senha genérica (demo)", "Ver fluxo do interior", "Encerrar demonstração"];
  return {
    line: lines[kind][Math.abs(Math.round(step)) % lines[kind].length],
    options,
    presenceEnabled: false,
  };
}

export function interiorKindForPlace29(
  group: string | undefined,
  category: string | undefined,
): InteriorKind29 {
  const text = `${group ?? ""} ${category ?? ""}`.toLowerCase();
  if (/saude|saúde|hospital|clinic|health|pharmacy|farmacia/.test(text)) return "saude";
  if (/escola|school|education|universidade|college/.test(text)) return "escola";
  if (/cultura|museum|museu|library|biblioteca|theatre|teatro|arts/.test(text)) return "cultura";
  if (/publico|público|government|reparticao|repartição|office|townhall|police|fire/.test(text)) return "reparticao";
  if (/servico|serviço|service|bank|post|repair|salon/.test(text)) return "servico";
  return "comercio";
}
