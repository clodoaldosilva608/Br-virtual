/**
 * Refino 33 — memória/streaming com teto declarado e prova
 * sintética de cenas críticas. Núcleo puro: decide o que fica/
 * sai do cache e ordena tarefas; não mede heap/FPS de aparelho
 * (isso só o medidor do Refino 18 no preview/A56/desktop).
 */
const clamp = (v: number, a: number, b: number) =>
  Math.min(b, Math.max(a, Number.isFinite(v) ? v : a));

export interface CacheEntry33 {
  id: string; bytes: number; lastUsedMs: number;
  distanceM: number; pinned?: boolean; kind: "tile" | "derived" | "model" | "texture" | "route";
}
export interface CachePlan33 {
  keep: string[]; evict: string[]; keptBytes: number;
  evictedBytes: number; overBudget: boolean; note: string;
}
/**
 * Evicção: fixados (spawn/rota/interior atual) nunca saem; depois
 * sai o mais distante e menos usado até caber no teto declarado.
 * Se só fixados estouram, declara overBudget em vez de fingir.
 */
export function planCache33(
  entries: readonly CacheEntry33[], budgetBytes: number, nowMs = 0,
): CachePlan33 {
  const budget = Math.max(0, budgetBytes);
  const scored = entries.map((e) => ({
    e,
    score: (e.pinned ? -1e12 : 0) +
      clamp(e.distanceM, 0, 20000) * 1000 +
      clamp(nowMs - e.lastUsedMs, 0, 3.6e6) / 1000,
  })).sort((a, b) => a.score - b.score);
  const keep: string[] = []; const evict: string[] = [];
  let keptBytes = 0; let evictedBytes = 0;
  for (const { e } of scored) {
    const bytes = Math.max(0, e.bytes);
    if (e.pinned || keptBytes + bytes <= budget) {
      keep.push(e.id); keptBytes += bytes;
    } else {
      evict.push(e.id); evictedBytes += bytes;
    }
  }
  return {
    keep, evict, keptBytes, evictedBytes,
    overBudget: keptBytes > budget,
    note: "Teto declarado de cache; heap real só com leitura " +
      "do navegador no aparelho.",
  };
}

export interface StreamTask33 {
  id: string; kind: "spawn" | "route" | "interior" | "near" | "far" | "derived";
  distanceM: number; bytes: number; headingDot?: number;
}
/** Ordem: spawn/rota/interior primeiro, perto e à frente depois. */
export function orderStreamTasks33(
  tasks: readonly StreamTask33[], sliceMs: number,
): { ordered: StreamTask33[]; thisSlice: StreamTask33[]; deferred: StreamTask33[] } {
  const rank: Record<StreamTask33["kind"], number> = {
    spawn: 0, route: 1, interior: 2, near: 3, derived: 4, far: 5,
  };
  const ordered = [...tasks].sort((a, b) =>
    rank[a.kind] - rank[b.kind] ||
    (a.distanceM - 180 * clamp(a.headingDot ?? 0, -1, 1)) -
    (b.distanceM - 180 * clamp(b.headingDot ?? 0, -1, 1)) ||
    a.bytes - b.bytes);
  // Custo sintético declarado: ~0,9 ms/MB de parse+build local.
  const budget = clamp(sliceMs, 0.5, 16);
  const thisSlice: StreamTask33[] = []; const deferred: StreamTask33[] = [];
  let used = 0;
  for (const task of ordered) {
    const cost = Math.max(0.15, task.bytes / 1048576 * 0.9);
    if (thisSlice.length === 0 || used + cost <= budget) {
      thisSlice.push(task); used += cost;
    } else deferred.push(task);
  }
  return { ordered, thisSlice, deferred };
}

export interface CriticalScene33 {
  id: string; title: string; scene: "pe" | "carro" | "aerea" | "interior";
  draws: number; triangles: number; agents: number; labels: number;
  cacheBytes: number; streamSliceMs: number;
}
export const CRITICAL_SCENES33: CriticalScene33[] = [
  { id: "spawn-chuva-a56", title: "Spawn a pé com chuva forte", scene: "pe", draws: 210, triangles: 620000, agents: 40, labels: 12, cacheBytes: 46 * 1048576, streamSliceMs: 6.5 },
  { id: "carro-avenida-a56", title: "Carro em avenida pareada", scene: "carro", draws: 230, triangles: 680000, agents: 52, labels: 10, cacheBytes: 52 * 1048576, streamSliceMs: 6.5 },
  { id: "aerea-mapa-a56", title: "Vista aérea mapa inteiro", scene: "aerea", draws: 150, triangles: 900000, agents: 0, labels: 7, cacheBytes: 60 * 1048576, streamSliceMs: 4 },
  { id: "interior-reparticao-a56", title: "Interior de repartição demo", scene: "interior", draws: 120, triangles: 240000, agents: 16, labels: 6, cacheBytes: 30 * 1048576, streamSliceMs: 2.3 },
  { id: "rota-guiada-a56", title: "Rota guiada a pé", scene: "pe", draws: 205, triangles: 600000, agents: 36, labels: 12, cacheBytes: 48 * 1048576, streamSliceMs: 6.5 },
];
const CAPS33: Record<CriticalScene33["scene"], {
  draws: number; triangles: number; agents: number; labels: number; cacheBytes: number;
}> = {
  pe: { draws: 260, triangles: 800000, agents: 60, labels: 16, cacheBytes: 64 * 1048576 },
  carro: { draws: 280, triangles: 850000, agents: 70, labels: 14, cacheBytes: 72 * 1048576 },
  aerea: { draws: 200, triangles: 1100000, agents: 8, labels: 10, cacheBytes: 80 * 1048576 },
  interior: { draws: 170, triangles: 400000, agents: 26, labels: 10, cacheBytes: 48 * 1048576 },
};
export function evaluateCriticalScenes33(
  scenes: readonly CriticalScene33[] = CRITICAL_SCENES33,
): {
  id: string; title: string; status: "pass" | "fail";
  pressure: number; violations: string[]; note: string;
}[] {
  return scenes.map((s) => {
    const cap = CAPS33[s.scene];
    const ratios = [
      s.draws / cap.draws, s.triangles / cap.triangles,
      s.agents / cap.agents, s.labels / cap.labels,
      s.cacheBytes / cap.cacheBytes,
    ];
    const violations: string[] = [];
    if (s.draws > cap.draws) violations.push("draws acima do teto declarado");
    if (s.triangles > cap.triangles) violations.push("triângulos acima do teto declarado");
    if (s.agents > cap.agents) violations.push("agentes acima do teto declarado");
    if (s.labels > cap.labels) violations.push("rótulos acima do teto declarado");
    if (s.cacheBytes > cap.cacheBytes) violations.push("cache acima do teto declarado");
    return {
      id: s.id, title: s.title,
      status: violations.length ? "fail" as const : "pass" as const,
      pressure: Math.round(Math.max(...ratios) * 100) / 100,
      violations,
      note: "Prova sintética de orçamento; FPS/heap reais só " +
        "pelo medidor no preview/A56/desktop.",
    };
  });
}

/** Orçamento de cache por cena/degrau (bytes declarados). */
export function cacheBudget33(
  scene: CriticalScene33["scene"], qualityStep: number, touch: boolean,
): number {
  const base = CAPS33[scene].cacheBytes;
  const stepScale = [1, 0.85, 0.65, 0.5][clamp(Math.round(qualityStep), 0, 3)];
  return Math.round(base * stepScale * (touch ? 0.85 : 1));
}
