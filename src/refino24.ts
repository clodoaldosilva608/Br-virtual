/**
 * Refino 24 — regressão visual sintética + orçamento por cena.
 *
 * Módulo ISOLADO e puro (sem THREE/DOM/rede/storage e sem importar
 * nenhum outro módulo do projeto): ele não captura pixel, não lê o
 * renderer e não mede aparelho. O que ele faz é transformar uma
 * descrição declarada da cena (contagens, draws, triângulos, rótulos
 * e retângulos do HUD) num snapshot determinístico com assinatura,
 * comparar baseline × atual com tolerâncias explícitas e avaliar o
 * orçamento declarado da cena (conceitos do orçamento por cena dos
 * refinamentos anteriores, reimplementados aqui de forma autônoma).
 *
 * Honestidade de medição: nenhum número de quadros por segundo é
 * inventado ou derivado. Os únicos tempos são orçamentos em ms
 * DECLARADOS de projeto (alvo de quadro, fatias de streaming/
 * background) e as únicas "medições" são contagens de operações
 * sintéticas efetivamente executadas por quem chama
 * (`SyntheticOpCounter24`). Tempo real de aparelho continua sendo
 * assunto do medidor em runtime, fora deste módulo.
 */

// ------------------------------------------------------------------
// Tipos base
// ------------------------------------------------------------------

export type SceneKind24 = "pe" | "carro" | "aerea" | "interior";
export type DeviceClass24 = "touch" | "desktop";
export type CheckStatus24 = "pass" | "warn" | "fail";

export interface Viewport24 {
  width: number;
  height: number;
  safeLeft?: number;
  safeRight?: number;
  safeTop?: number;
  safeBottom?: number;
}

export interface Rect24 {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Label24 {
  id: string;
  /** Texto do rótulo (entra na assinatura; pode ser omitido). */
  text?: string;
  /** Retângulo em px da viewport, quando conhecido. */
  rect?: Omit<Rect24, "id">;
  priority?: number;
}

/** Tempos DECLARADOS de projeto (ms). Nunca são medição. */
export interface DeclaredMs24 {
  frameTargetMs: number;
  streamMs: number;
  backgroundMs: number;
}

export interface SnapshotInput24 {
  scene: SceneKind24;
  /** Degrau de qualidade 0 (cheio) .. 3 (máxima economia). */
  step: number;
  device: DeviceClass24;
  viewport: Viewport24;
  /** Contagens livres por categoria (prédios, carros, pessoas...). */
  counts?: Record<string, number>;
  draws: number;
  triangles: number;
  labels?: Label24[];
  hudRects?: Rect24[];
  /** Operações sintéticas contadas por quem chamou (medido, não tempo). */
  syntheticOps?: Record<string, number>;
  /** Sobrescreve os ms declarados do orçamento da cena. */
  declaredMs?: Partial<DeclaredMs24>;
}

export interface Snapshot24 {
  version: 24;
  scene: SceneKind24;
  step: number;
  device: DeviceClass24;
  viewport: Required<Viewport24>;
  counts: Record<string, number>;
  draws: number;
  triangles: number;
  labels: Label24[];
  labelCount: number;
  hudRects: Rect24[];
  syntheticOps: Record<string, number>;
  syntheticOpsTotal: number;
  declaredMs: DeclaredMs24;
  /** Assinaturas por componente + assinatura total determinística. */
  signatures: {
    counts: string;
    geometry: string;
    labels: string;
    hud: string;
    total: string;
  };
}

export const REFINO24_CAPS = {
  /** Razão do orçamento a partir da qual o item vira "warn". */
  warnRatio: 0.85,
  /** Alvo mínimo de toque (px) p/ controles interativos do HUD. */
  touchTargetPx: 48,
  /** Contraste mínimo (WCAG AA, texto normal). */
  minContrast: 4.5,
  /** Contraste mínimo p/ texto grande/ícones (WCAG AA). */
  minContrastLarge: 3,
  /** Casas decimais ao arredondar coordenadas na assinatura. */
  coordDecimals: 2,
} as const;

// ------------------------------------------------------------------
// Determinismo: canonicalização + hash (FNV-1a 64 via BigInt)
// ------------------------------------------------------------------

const roundTo = (value: number, decimals: number): number => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

const finiteOrZero = (value: number): number =>
  Number.isFinite(value) ? value : 0;

const clampStep24 = (step: number): number =>
  Math.max(0, Math.min(3, Math.round(finiteOrZero(step))));

/**
 * Serialização canônica: chaves ordenadas, números arredondados a
 * 6 casas (inteiros intactos), -0 vira 0. Mesma entrada lógica =>
 * mesma string, independente da ordem de inserção das chaves.
 */
export function canonicalize24(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "null";
    const rounded = roundTo(value, 6);
    return String(rounded === 0 ? 0 : rounded);
  }
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalize24(item)).join(",")}]`;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort();
    const parts = keys.map(
      (key) => `${JSON.stringify(key)}:${canonicalize24(record[key])}`,
    );
    return `{${parts.join(",")}}`;
  }
  return "null";
}

/** Hash determinístico FNV-1a de 64 bits, em hex de 16 dígitos. */
export function hash24(text: string): string {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < text.length; i++) {
    hash ^= BigInt(text.charCodeAt(i) & 0xff);
    hash = (hash * prime) & mask;
    // Segundo byte do code unit p/ não colidir acentos PT-BR.
    hash ^= BigInt((text.charCodeAt(i) >> 8) & 0xff);
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, "0");
}

export function signatureOf24(value: unknown): string {
  return hash24(canonicalize24(value));
}

// ------------------------------------------------------------------
// Orçamento declarado por cena (autônomo; conceitos do Refino 20)
// ------------------------------------------------------------------

export interface SceneBudget24 {
  scene: SceneKind24;
  step: number;
  device: DeviceClass24;
  declaredMs: DeclaredMs24;
  maxDraws: number;
  maxTriangles: number;
  maxLabels: number;
  /** Tetos de agentes, conferidos contra `counts` quando presentes. */
  maxLifeCars: number;
  maxLifePeds: number;
  /**
   * Teto de operações sintéticas por avaliação (contagem de
   * operações executadas em código, nunca tempo nem quadros).
   */
  maxSyntheticOps: number;
}

/**
 * Tabela declarada cena × degrau × aparelho. Monótona: degrau maior
 * (mais economia) nunca aumenta teto nenhum; interior/aérea pedem
 * menos que a pé/carro; toque nasce com fatias de ms menores.
 */
export function budgetForScene24(
  scene: SceneKind24,
  step: number,
  device: DeviceClass24,
): SceneBudget24 {
  const s = clampStep24(step);
  const touch = device === "touch";
  const base = [
    { draws: 900, tris: 2_600_000, stream: touch ? 5 : 8,
      bg: touch ? 3.5 : 5, cars: 36, peds: 56, labels: 16,
      ops: 60_000 },
    { draws: 760, tris: 2_100_000, stream: touch ? 4 : 6.5,
      bg: touch ? 2.5 : 4, cars: 34, peds: 52, labels: 14,
      ops: 48_000 },
    { draws: 620, tris: 1_600_000, stream: touch ? 3 : 5,
      bg: touch ? 2 : 3, cars: 28, peds: 44, labels: 12,
      ops: 36_000 },
    { draws: 500, tris: 1_200_000, stream: touch ? 2.2 : 3.5,
      bg: touch ? 1.4 : 2.2, cars: 22, peds: 36, labels: 10,
      ops: 26_000 },
  ][s];
  const scale = {
    pe: { draws: 1, tris: 1, stream: 1, bg: 1, cars: 1, peds: 1,
      labels: 1, ops: 1 },
    carro: { draws: 1, tris: 1, stream: 1.15, bg: 0.8, cars: 1,
      peds: 0.9, labels: 0.85, ops: 1 },
    aerea: { draws: 0.8, tris: 0.85, stream: 0.6, bg: 0.6,
      cars: 0.55, peds: 0.5, labels: 1, ops: 0.7 },
    interior: { draws: 0.45, tris: 0.4, stream: 0.35, bg: 0.35,
      cars: 0.3, peds: 0.3, labels: 0.4, ops: 0.45 },
  }[scene];
  return {
    scene,
    step: s,
    device,
    declaredMs: {
      frameTargetMs: touch ? 22.2 : 16.7,
      streamMs: roundTo(base.stream * scale.stream, 1),
      backgroundMs: roundTo(base.bg * scale.bg, 1),
    },
    maxDraws: Math.round(base.draws * scale.draws),
    maxTriangles: Math.round(base.tris * scale.tris),
    maxLabels: Math.max(4, Math.round(base.labels * scale.labels)),
    maxLifeCars: Math.max(4, Math.round(base.cars * scale.cars)),
    maxLifePeds: Math.max(6, Math.round(base.peds * scale.peds)),
    maxSyntheticOps: Math.round(base.ops * scale.ops),
  };
}

// ------------------------------------------------------------------
// Snapshot determinístico
// ------------------------------------------------------------------

function normalizeCounts(
  counts: Record<string, number> | undefined,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const key of Object.keys(counts ?? {}).sort()) {
    out[key] = Math.max(0, Math.round(finiteOrZero(counts![key])));
  }
  return out;
}

function normalizeRect(rect: Rect24): Rect24 {
  const d = REFINO24_CAPS.coordDecimals;
  return {
    id: String(rect.id),
    x: roundTo(finiteOrZero(rect.x), d),
    y: roundTo(finiteOrZero(rect.y), d),
    width: roundTo(Math.max(0, finiteOrZero(rect.width)), d),
    height: roundTo(Math.max(0, finiteOrZero(rect.height)), d),
  };
}

function normalizeLabel(label: Label24): Label24 {
  const out: Label24 = { id: String(label.id) };
  if (label.text !== undefined) out.text = String(label.text);
  if (label.priority !== undefined) {
    out.priority = roundTo(finiteOrZero(label.priority), 3);
  }
  if (label.rect) {
    out.rect = normalizeRect({ id: label.id, ...label.rect });
    delete (out.rect as Partial<Rect24>).id;
  }
  return out;
}

/**
 * Normaliza a entrada (ordena por id/chave, arredonda coordenadas,
 * corta negativos) e assina cada componente. Entradas logicamente
 * iguais em ordens diferentes produzem a mesma assinatura total.
 */
export function createSnapshot24(input: SnapshotInput24): Snapshot24 {
  const step = clampStep24(input.step);
  const budget = budgetForScene24(input.scene, step, input.device);
  const viewport: Required<Viewport24> = {
    width: Math.max(0, roundTo(finiteOrZero(input.viewport.width), 2)),
    height: Math.max(0, roundTo(finiteOrZero(input.viewport.height), 2)),
    safeLeft: Math.max(0, finiteOrZero(input.viewport.safeLeft ?? 0)),
    safeRight: Math.max(0, finiteOrZero(input.viewport.safeRight ?? 0)),
    safeTop: Math.max(0, finiteOrZero(input.viewport.safeTop ?? 0)),
    safeBottom: Math.max(0, finiteOrZero(input.viewport.safeBottom ?? 0)),
  };
  const counts = normalizeCounts(input.counts);
  const labels = [...(input.labels ?? [])]
    .map(normalizeLabel)
    .sort((a, b) => a.id.localeCompare(b.id));
  const hudRects = [...(input.hudRects ?? [])]
    .map(normalizeRect)
    .sort((a, b) => a.id.localeCompare(b.id));
  const syntheticOps = normalizeCounts(input.syntheticOps);
  const syntheticOpsTotal = Object.values(syntheticOps)
    .reduce((sum, n) => sum + n, 0);
  const declaredMs: DeclaredMs24 = {
    frameTargetMs: roundTo(finiteOrZero(
      input.declaredMs?.frameTargetMs ?? budget.declaredMs.frameTargetMs), 3),
    streamMs: roundTo(finiteOrZero(
      input.declaredMs?.streamMs ?? budget.declaredMs.streamMs), 3),
    backgroundMs: roundTo(finiteOrZero(
      input.declaredMs?.backgroundMs ?? budget.declaredMs.backgroundMs), 3),
  };
  const draws = Math.max(0, Math.round(finiteOrZero(input.draws)));
  const triangles = Math.max(0, Math.round(finiteOrZero(input.triangles)));
  const signatures = {
    counts: signatureOf24({ counts, syntheticOps }),
    geometry: signatureOf24({ draws, triangles }),
    labels: signatureOf24(labels),
    hud: signatureOf24({ viewport, hudRects }),
    total: "",
  };
  signatures.total = signatureOf24({
    version: 24,
    scene: input.scene,
    step,
    device: input.device,
    declaredMs,
    parts: signatures,
  });
  return {
    version: 24,
    scene: input.scene,
    step,
    device: input.device,
    viewport,
    counts,
    draws,
    triangles,
    labels,
    labelCount: labels.length,
    hudRects,
    syntheticOps,
    syntheticOpsTotal,
    declaredMs,
    signatures,
  };
}

/** Assinatura total a partir da entrada crua ou de um snapshot. */
export function snapshotSignature24(
  input: SnapshotInput24 | Snapshot24,
): string {
  if ("signatures" in input) return input.signatures.total;
  return createSnapshot24(input).signatures.total;
}

/** Problemas estruturais da entrada (não confundir com orçamento). */
export function validateSnapshotInput24(
  input: SnapshotInput24,
): string[] {
  const issues: string[] = [];
  if (!(input.viewport.width > 0) || !(input.viewport.height > 0)) {
    issues.push("viewport-sem-area");
  }
  if (!Number.isFinite(input.draws) || input.draws < 0) {
    issues.push("draws-invalido");
  }
  if (!Number.isFinite(input.triangles) || input.triangles < 0) {
    issues.push("triangulos-invalido");
  }
  const seen = new Set<string>();
  for (const label of input.labels ?? []) {
    if (!label.id) issues.push("rotulo-sem-id");
    if (seen.has(label.id)) issues.push(`rotulo-duplicado:${label.id}`);
    seen.add(label.id);
  }
  const seenHud = new Set<string>();
  for (const rect of input.hudRects ?? []) {
    if (!rect.id) issues.push("hud-sem-id");
    if (seenHud.has(rect.id)) issues.push(`hud-duplicado:${rect.id}`);
    seenHud.add(rect.id);
    if (rect.width < 0 || rect.height < 0) {
      issues.push(`hud-tamanho-negativo:${rect.id}`);
    }
  }
  for (const [key, value] of Object.entries(input.counts ?? {})) {
    if (!Number.isFinite(value) || value < 0) {
      issues.push(`contagem-invalida:${key}`);
    }
  }
  return issues.sort();
}

// ------------------------------------------------------------------
// Contador de operações sintéticas (contagem medida, nunca tempo)
// ------------------------------------------------------------------

export class SyntheticOpCounter24 {
  private ops = new Map<string, number>();

  add(kind: string, amount = 1): number {
    const next = (this.ops.get(kind) ?? 0) +
      Math.max(0, Math.round(finiteOrZero(amount)));
    this.ops.set(kind, next);
    return next;
  }

  count(kind: string): number {
    return this.ops.get(kind) ?? 0;
  }

  total(): number {
    let sum = 0;
    for (const value of this.ops.values()) sum += value;
    return sum;
  }

  /** Cópia ordenada p/ entrar no snapshot (`syntheticOps`). */
  snapshot(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const key of [...this.ops.keys()].sort()) {
      out[key] = this.ops.get(key)!;
    }
    return out;
  }

  reset(): void {
    this.ops.clear();
  }
}

// ------------------------------------------------------------------
// Comparação baseline × atual com tolerâncias
// ------------------------------------------------------------------

export interface Tolerances24 {
  drawsAbs: number;
  drawsPct: number;
  trianglesAbs: number;
  trianglesPct: number;
  /** Tolerância por categoria de `counts`. */
  countsAbs: number;
  countsPct: number;
  labelCountAbs: number;
  /** Deslocamento/tamanho de retângulo do HUD tolerado (px). */
  hudRectPx: number;
  syntheticOpsPct: number;
  /** Rótulos novos/removidos reprovam (default) ou só avisam. */
  labelSetChange: "fail" | "warn" | "ignore";
  hudSetChange: "fail" | "warn" | "ignore";
  /** Cena/degrau/aparelho/viewport diferentes: fail ou warn. */
  contextMismatch: "fail" | "warn";
}

export const DEFAULT_TOLERANCES24: Tolerances24 = {
  drawsAbs: 8,
  drawsPct: 2,
  trianglesAbs: 20_000,
  trianglesPct: 2,
  countsAbs: 2,
  countsPct: 5,
  labelCountAbs: 0,
  hudRectPx: 2,
  syntheticOpsPct: 10,
  labelSetChange: "fail",
  hudSetChange: "fail",
  contextMismatch: "fail",
};

export interface Diff24 {
  field: string;
  baseline: number | string;
  current: number | string;
  delta: number | null;
  deltaPct: number | null;
  /** Limite efetivo aplicado (max entre absoluto e percentual). */
  limit: number | null;
  status: CheckStatus24;
  detail: string;
}

export interface Comparison24 {
  pass: boolean;
  status: CheckStatus24;
  baselineSignature: string;
  currentSignature: string;
  identical: boolean;
  diffs: Diff24[];
  addedLabels: string[];
  removedLabels: string[];
  addedHud: string[];
  removedHud: string[];
}

const worstStatus = (statuses: CheckStatus24[]): CheckStatus24 =>
  statuses.includes("fail") ? "fail"
    : statuses.includes("warn") ? "warn" : "pass";

function numericDiff(
  field: string,
  baseline: number,
  current: number,
  absTol: number,
  pctTol: number,
): Diff24 {
  const delta = current - baseline;
  const limit = Math.max(absTol, Math.abs(baseline) * pctTol / 100);
  const magnitude = Math.abs(delta);
  // Dentro da tolerância: pass. Até 2×: warn. Além: fail.
  const status: CheckStatus24 = magnitude <= limit ? "pass"
    : magnitude <= limit * 2 ? "warn" : "fail";
  return {
    field,
    baseline,
    current,
    delta,
    deltaPct: baseline === 0 ? null
      : roundTo(delta / Math.abs(baseline) * 100, 3),
    limit: roundTo(limit, 3),
    status,
    detail: status === "pass" ? "dentro da tolerância"
      : status === "warn" ? "acima da tolerância (até 2×)"
        : "acima de 2× a tolerância",
  };
}

function setDiff(
  baselineIds: string[],
  currentIds: string[],
): { added: string[]; removed: string[] } {
  const baseline = new Set(baselineIds);
  const current = new Set(currentIds);
  return {
    added: currentIds.filter((id) => !baseline.has(id)).sort(),
    removed: baselineIds.filter((id) => !current.has(id)).sort(),
  };
}

export function compareSnapshots24(
  baselineInput: SnapshotInput24 | Snapshot24,
  currentInput: SnapshotInput24 | Snapshot24,
  tolerances: Partial<Tolerances24> = {},
): Comparison24 {
  const tol: Tolerances24 = { ...DEFAULT_TOLERANCES24, ...tolerances };
  const baseline = "signatures" in baselineInput
    ? baselineInput : createSnapshot24(baselineInput);
  const current = "signatures" in currentInput
    ? currentInput : createSnapshot24(currentInput);
  const diffs: Diff24[] = [];

  const context: Array<[string, string, string]> = [
    ["scene", baseline.scene, current.scene],
    ["device", baseline.device, current.device],
    ["step", String(baseline.step), String(current.step)],
    ["viewport",
      `${baseline.viewport.width}x${baseline.viewport.height}`,
      `${current.viewport.width}x${current.viewport.height}`],
  ];
  for (const [field, base, cur] of context) {
    if (base !== cur) {
      diffs.push({
        field, baseline: base, current: cur, delta: null,
        deltaPct: null, limit: null, status: tol.contextMismatch,
        detail: "contexto diferente do baseline",
      });
    }
  }

  diffs.push(numericDiff("draws", baseline.draws, current.draws,
    tol.drawsAbs, tol.drawsPct));
  diffs.push(numericDiff("triangles", baseline.triangles,
    current.triangles, tol.trianglesAbs, tol.trianglesPct));
  const labelCountDiff = numericDiff("labelCount", baseline.labelCount,
    current.labelCount, tol.labelCountAbs, 0);
  // Quem rebaixou mudança de conjunto p/ warn/ignore não quer a
  // contagem reprovando sozinha pelo mesmo fato.
  if (labelCountDiff.status === "fail" &&
      tol.labelSetChange !== "fail") {
    labelCountDiff.status = tol.labelSetChange === "warn"
      ? "warn" : "pass";
  }
  diffs.push(labelCountDiff);
  diffs.push(numericDiff("syntheticOpsTotal",
    baseline.syntheticOpsTotal, current.syntheticOpsTotal,
    0, tol.syntheticOpsPct));

  const countKeys = [...new Set([
    ...Object.keys(baseline.counts), ...Object.keys(current.counts),
  ])].sort();
  for (const key of countKeys) {
    diffs.push(numericDiff(`counts.${key}`,
      baseline.counts[key] ?? 0, current.counts[key] ?? 0,
      tol.countsAbs, tol.countsPct));
  }

  const labelSet = setDiff(
    baseline.labels.map((label) => label.id),
    current.labels.map((label) => label.id));
  if ((labelSet.added.length > 0 || labelSet.removed.length > 0) &&
      tol.labelSetChange !== "ignore") {
    diffs.push({
      field: "labels.set",
      baseline: baseline.labelCount,
      current: current.labelCount,
      delta: current.labelCount - baseline.labelCount,
      deltaPct: null, limit: 0, status: tol.labelSetChange,
      detail: `+${labelSet.added.length} -${labelSet.removed.length} rótulos`,
    });
  }
  // Texto de rótulo presente nos dois lados não pode mudar calado.
  const currentLabels = new Map(
    current.labels.map((label) => [label.id, label]));
  for (const label of baseline.labels) {
    const other = currentLabels.get(label.id);
    if (other && (label.text ?? "") !== (other.text ?? "")) {
      diffs.push({
        field: `labels.${label.id}.text`,
        baseline: label.text ?? "", current: other.text ?? "",
        delta: null, deltaPct: null, limit: 0,
        status: tol.labelSetChange === "ignore"
          ? "warn" : tol.labelSetChange,
        detail: "texto do rótulo mudou",
      });
    }
  }

  const hudSet = setDiff(
    baseline.hudRects.map((rect) => rect.id),
    current.hudRects.map((rect) => rect.id));
  if ((hudSet.added.length > 0 || hudSet.removed.length > 0) &&
      tol.hudSetChange !== "ignore") {
    diffs.push({
      field: "hud.set",
      baseline: baseline.hudRects.length,
      current: current.hudRects.length,
      delta: current.hudRects.length - baseline.hudRects.length,
      deltaPct: null, limit: 0, status: tol.hudSetChange,
      detail: `+${hudSet.added.length} -${hudSet.removed.length} peças do HUD`,
    });
  }
  const currentHud = new Map(
    current.hudRects.map((rect) => [rect.id, rect]));
  for (const rect of baseline.hudRects) {
    const other = currentHud.get(rect.id);
    if (!other) continue;
    const shift = Math.max(
      Math.abs(other.x - rect.x), Math.abs(other.y - rect.y),
      Math.abs(other.width - rect.width),
      Math.abs(other.height - rect.height));
    if (shift > 0) {
      diffs.push(numericDiff(`hud.${rect.id}.shiftPx`, 0, shift,
        tol.hudRectPx, 0));
    }
  }

  const status = worstStatus(diffs.map((diff) => diff.status));
  return {
    pass: status !== "fail",
    status,
    baselineSignature: baseline.signatures.total,
    currentSignature: current.signatures.total,
    identical: baseline.signatures.total === current.signatures.total,
    diffs,
    addedLabels: labelSet.added,
    removedLabels: labelSet.removed,
    addedHud: hudSet.added,
    removedHud: hudSet.removed,
  };
}

export interface RegressionCase24 {
  name: string;
  baseline: SnapshotInput24 | Snapshot24;
  current: SnapshotInput24 | Snapshot24;
  tolerances?: Partial<Tolerances24>;
}

export interface RegressionReport24 {
  total: number;
  passed: number;
  warned: number;
  failed: number;
  pass: boolean;
  cases: Array<{ name: string; comparison: Comparison24 }>;
}

export function runRegression24(
  cases: RegressionCase24[],
): RegressionReport24 {
  const results = cases.map((testCase) => ({
    name: testCase.name,
    comparison: compareSnapshots24(
      testCase.baseline, testCase.current, testCase.tolerances),
  }));
  const failed = results.filter(
    (r) => r.comparison.status === "fail").length;
  const warned = results.filter(
    (r) => r.comparison.status === "warn").length;
  return {
    total: results.length,
    passed: results.length - failed - warned,
    warned,
    failed,
    pass: failed === 0,
    cases: results,
  };
}

// ------------------------------------------------------------------
// Avaliação de orçamento (só ms declarados + contagens)
// ------------------------------------------------------------------

export interface BudgetItem24 {
  field: string;
  value: number;
  limit: number;
  /** value/limit; 1 = exatamente no teto declarado. */
  ratio: number;
  status: CheckStatus24;
  unit: "draws" | "triangulos" | "rotulos" | "agentes" | "ops" | "ms-declarado";
}

export interface BudgetEvaluation24 {
  budget: SceneBudget24;
  items: BudgetItem24[];
  /** Pressão ponderada draws 65% + triângulos 35% (guia, não tempo). */
  pressure: number;
  /** Soma das fatias declaradas de streaming+background (ms). */
  declaredSliceMs: number;
  /** Fatias declaradas como fração do alvo de quadro declarado. */
  declaredSliceRatio: number;
  status: CheckStatus24;
  pass: boolean;
}

function budgetItem(
  field: string,
  value: number,
  limit: number,
  unit: BudgetItem24["unit"],
): BudgetItem24 {
  const ratio = limit > 0 ? value / limit : value > 0 ? Infinity : 0;
  const status: CheckStatus24 = ratio > 1 ? "fail"
    : ratio > REFINO24_CAPS.warnRatio ? "warn" : "pass";
  return {
    field, value, limit,
    ratio: roundTo(ratio, 4), status, unit,
  };
}

export function evaluateBudget24(
  snapshotInput: SnapshotInput24 | Snapshot24,
  budgetOverride?: SceneBudget24,
): BudgetEvaluation24 {
  const snapshot = "signatures" in snapshotInput
    ? snapshotInput : createSnapshot24(snapshotInput);
  const budget = budgetOverride ?? budgetForScene24(
    snapshot.scene, snapshot.step, snapshot.device);
  const items: BudgetItem24[] = [
    budgetItem("draws", snapshot.draws, budget.maxDraws, "draws"),
    budgetItem("triangles", snapshot.triangles,
      budget.maxTriangles, "triangulos"),
    budgetItem("labels", snapshot.labelCount,
      budget.maxLabels, "rotulos"),
    budgetItem("syntheticOps", snapshot.syntheticOpsTotal,
      budget.maxSyntheticOps, "ops"),
  ];
  // Agentes só entram se quem chamou declarou a contagem.
  if (snapshot.counts.lifeCars !== undefined) {
    items.push(budgetItem("counts.lifeCars",
      snapshot.counts.lifeCars, budget.maxLifeCars, "agentes"));
  }
  if (snapshot.counts.lifePeds !== undefined) {
    items.push(budgetItem("counts.lifePeds",
      snapshot.counts.lifePeds, budget.maxLifePeds, "agentes"));
  }
  // Ms declarados: as fatias juntas não podem passar do alvo
  // inteiro do quadro declarado. São tetos por fatia (nem sempre
  // consumidos ao mesmo tempo), por isso o limite é o alvo cheio e
  // o "warn" (>85% do alvo) é quem sinaliza aperto de projeto —
  // ex.: desktop degrau 0 declara 8+5=13 ms de um alvo de 16,7 ms.
  const declaredSliceMs = roundTo(
    snapshot.declaredMs.streamMs + snapshot.declaredMs.backgroundMs, 3);
  const sliceLimit = roundTo(snapshot.declaredMs.frameTargetMs, 3);
  items.push(budgetItem("declaredSliceMs", declaredSliceMs,
    sliceLimit, "ms-declarado"));
  const pressure = roundTo(
    (snapshot.draws / Math.max(1, budget.maxDraws)) * 0.65 +
    (snapshot.triangles / Math.max(1, budget.maxTriangles)) * 0.35, 4);
  const status = worstStatus(items.map((item) => item.status));
  return {
    budget,
    items,
    pressure,
    declaredSliceMs,
    declaredSliceRatio: snapshot.declaredMs.frameTargetMs > 0
      ? roundTo(declaredSliceMs / snapshot.declaredMs.frameTargetMs, 4)
      : 0,
    status,
    pass: status !== "fail",
  };
}

// ------------------------------------------------------------------
// HUD: layout determinístico, overflow e sobreposição
// ------------------------------------------------------------------

export interface ViewportCase24 {
  name: string;
  width: number;
  height: number;
  device: DeviceClass24;
}

/** Matriz representativa (celular em pé/deitado, tablet, desktop). */
export const VIEWPORT_MATRIX24: ViewportCase24[] = [
  { name: "320x640", width: 320, height: 640, device: "touch" },
  { name: "360x740", width: 360, height: 740, device: "touch" },
  { name: "390x844", width: 390, height: 844, device: "touch" },
  { name: "412x915", width: 412, height: 915, device: "touch" },
  { name: "540x960", width: 540, height: 960, device: "touch" },
  { name: "844x390-paisagem", width: 844, height: 390, device: "touch" },
  { name: "760x1024", width: 760, height: 1024, device: "touch" },
  { name: "1024x768", width: 1024, height: 768, device: "desktop" },
  { name: "1280x800", width: 1280, height: 800, device: "desktop" },
  { name: "1920x959", width: 1920, height: 959, device: "desktop" },
];

export interface HudLayout24 {
  rects: Rect24[];
  margin: number;
  usableWidth: number;
  usableHeight: number;
  fits: boolean;
}

/**
 * Layout sintético do HUD que cabe por construção: painel, pill de
 * desempenho, atalhos, prompt, barra inferior e controle de toque,
 * todos derivados da viewport + safe-areas. É matemática de layout
 * p/ regressão, não screenshot de aparelho.
 */
export function layoutHud24(
  viewport: Viewport24,
  device: DeviceClass24,
): HudLayout24 {
  const vw = Math.max(240, finiteOrZero(viewport.width));
  const vh = Math.max(320, finiteOrZero(viewport.height));
  const safeLeft = Math.max(0, finiteOrZero(viewport.safeLeft ?? 0));
  const safeRight = Math.max(0, finiteOrZero(viewport.safeRight ?? 0));
  const safeTop = Math.max(0, finiteOrZero(viewport.safeTop ?? 0));
  const safeBottom = Math.max(0, finiteOrZero(viewport.safeBottom ?? 0));
  const margin = vw <= 760 ? 8 : 14;
  const x0 = margin + safeLeft;
  const y0 = margin + safeTop;
  const usableWidth = vw - margin * 2 - safeLeft - safeRight;
  const usableHeight = vh - margin * 2 - safeTop - safeBottom;
  const desktop = device === "desktop" && vw > 760 && vh > 500;
  const gap = 8;

  const aerialHeight = 44;
  const aerialWidth = Math.min(640, usableWidth);
  const aerialY = y0 + usableHeight - aerialHeight;
  const promptHeight = 48;
  const promptY = aerialY - gap - promptHeight;
  const touchSize = device === "touch" ? 56 : 0;
  const promptWidth = Math.min(
    360, usableWidth - (touchSize > 0 ? touchSize + gap : 0));

  const panelWidth = desktop
    ? Math.min(292, usableWidth) : Math.min(340, usableWidth);
  const panelHeight = Math.min(
    360, Math.max(140, usableHeight * 0.45),
    Math.max(80, promptY - y0 - gap));
  const perfWidth = Math.min(240, usableWidth);
  const perfHeight = 36;
  const perfBesidePanel = panelWidth + gap + perfWidth <= usableWidth;
  const perfX = perfBesidePanel
    ? x0 + usableWidth - perfWidth : x0;
  const perfY = perfBesidePanel ? y0 : y0 + panelHeight + gap;

  const landmarksWidth = Math.min(180, usableWidth);
  const landmarksX = desktop || perfBesidePanel
    ? x0 + usableWidth - landmarksWidth : x0;
  const landmarksY = perfY + perfHeight + gap;
  const landmarksHeight = Math.max(
    0, Math.min(96, promptY - gap - landmarksY));

  const rects: Rect24[] = [
    { id: "painel", x: x0, y: y0,
      width: panelWidth, height: panelHeight },
    { id: "perf-pill", x: perfX, y: perfY,
      width: perfWidth, height: perfHeight },
    { id: "atalhos", x: landmarksX, y: landmarksY,
      width: landmarksWidth, height: landmarksHeight },
    { id: "prompt", x: x0, y: promptY,
      width: promptWidth, height: promptHeight },
    { id: "barra-inferior",
      x: x0 + (usableWidth - aerialWidth) / 2, y: aerialY,
      width: aerialWidth, height: aerialHeight },
  ];
  if (touchSize > 0) {
    rects.push({
      id: "controle-toque",
      x: x0 + usableWidth - touchSize,
      y: promptY + promptHeight - touchSize,
      width: touchSize, height: touchSize,
    });
  }
  const normalized = rects.map(normalizeRect);
  const overflow = checkOverflow24(normalized, {
    width: vw, height: vh, safeLeft, safeRight, safeTop, safeBottom,
  });
  return {
    rects: normalized,
    margin,
    usableWidth: roundTo(usableWidth, 2),
    usableHeight: roundTo(usableHeight, 2),
    fits: overflow.every((item) => item.status === "pass"),
  };
}

export interface OverflowItem24 {
  id: string;
  status: CheckStatus24;
  /** Px fora da área útil (0 = dentro). */
  overflowPx: number;
  detail: string;
}

/** Retângulo dentro da viewport respeitando safe-areas? */
export function checkOverflow24(
  rects: Rect24[],
  viewport: Viewport24,
): OverflowItem24[] {
  const minX = Math.max(0, finiteOrZero(viewport.safeLeft ?? 0));
  const minY = Math.max(0, finiteOrZero(viewport.safeTop ?? 0));
  const maxX = finiteOrZero(viewport.width) -
    Math.max(0, finiteOrZero(viewport.safeRight ?? 0));
  const maxY = finiteOrZero(viewport.height) -
    Math.max(0, finiteOrZero(viewport.safeBottom ?? 0));
  return rects.map((rect) => {
    const overflowPx = roundTo(Math.max(
      minX - rect.x, minY - rect.y,
      rect.x + rect.width - maxX,
      rect.y + rect.height - maxY, 0), 2);
    const empty = rect.width <= 0 || rect.height <= 0;
    return {
      id: rect.id,
      status: overflowPx > 0 ? "fail" : empty ? "warn" : "pass",
      overflowPx,
      detail: overflowPx > 0
        ? `${overflowPx}px fora da área útil`
        : empty ? "retângulo sem área" : "dentro da área útil",
    } as OverflowItem24;
  });
}

export interface OverlapPair24 {
  a: string;
  b: string;
  areaPx: number;
}

/** Pares de retângulos que se sobrepõem (área > 0). */
export function findOverlaps24(rects: Rect24[]): OverlapPair24[] {
  const pairs: OverlapPair24[] = [];
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i];
      const b = rects[j];
      const width = Math.min(a.x + a.width, b.x + b.width) -
        Math.max(a.x, b.x);
      const height = Math.min(a.y + a.height, b.y + b.height) -
        Math.max(a.y, b.y);
      if (width > 0 && height > 0) {
        pairs.push({
          a: a.id, b: b.id, areaPx: roundTo(width * height, 2),
        });
      }
    }
  }
  return pairs.sort((p, q) =>
    p.a.localeCompare(q.a) || p.b.localeCompare(q.b));
}

export interface ViewportMatrixResult24 {
  name: string;
  device: DeviceClass24;
  layout: HudLayout24;
  overflow: OverflowItem24[];
  overlaps: OverlapPair24[];
  touchTargetsOk: boolean;
  status: CheckStatus24;
}

/** Roda o layout do HUD na matriz inteira (com/sem safe-area). */
export function evaluateViewportMatrix24(
  safeAreaPx = 0,
  matrix: ViewportCase24[] = VIEWPORT_MATRIX24,
): ViewportMatrixResult24[] {
  return matrix.map((testCase) => {
    const viewport: Viewport24 = {
      width: testCase.width,
      height: testCase.height,
      safeLeft: safeAreaPx, safeRight: safeAreaPx,
      safeTop: safeAreaPx, safeBottom: safeAreaPx,
    };
    const layout = layoutHud24(viewport, testCase.device);
    const overflow = checkOverflow24(layout.rects, viewport);
    const overlaps = findOverlaps24(layout.rects);
    const touch = layout.rects.find(
      (rect) => rect.id === "controle-toque");
    const touchTargetsOk = testCase.device !== "touch" ||
      (touch !== undefined &&
        touch.width >= REFINO24_CAPS.touchTargetPx &&
        touch.height >= REFINO24_CAPS.touchTargetPx);
    const status = worstStatus([
      ...overflow.map((item) => item.status),
      overlaps.length > 0 ? "warn" : "pass",
      touchTargetsOk ? "pass" : "fail",
    ]);
    return {
      name: testCase.name, device: testCase.device,
      layout, overflow, overlaps, touchTargetsOk, status,
    };
  });
}

// ------------------------------------------------------------------
// Contraste de cor (WCAG 2.x, matemática pura)
// ------------------------------------------------------------------

export interface Rgb24 { r: number; g: number; b: number }

/** "#rgb" ou "#rrggbb" -> RGB; inválido devolve null. */
export function parseHexColor24(hex: string): Rgb24 | null {
  const match = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!match) return null;
  const body = match[1].length === 3
    ? match[1].split("").map((ch) => ch + ch).join("")
    : match[1];
  return {
    r: parseInt(body.slice(0, 2), 16),
    g: parseInt(body.slice(2, 4), 16),
    b: parseInt(body.slice(4, 6), 16),
  };
}

export function relativeLuminance24(rgb: Rgb24): number {
  const channel = (value: number): number => {
    const srgb = Math.max(0, Math.min(255, value)) / 255;
    return srgb <= 0.03928 ? srgb / 12.92
      : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) +
    0.0722 * channel(rgb.b);
}

/** Razão de contraste 1..21. Cor inválida lança RangeError. */
export function contrastRatio24(
  foregroundHex: string,
  backgroundHex: string,
): number {
  const fg = parseHexColor24(foregroundHex);
  const bg = parseHexColor24(backgroundHex);
  if (!fg || !bg) {
    throw new RangeError(
      `cor inválida: ${!fg ? foregroundHex : backgroundHex}`);
  }
  const lumFg = relativeLuminance24(fg);
  const lumBg = relativeLuminance24(bg);
  const lighter = Math.max(lumFg, lumBg);
  const darker = Math.min(lumFg, lumBg);
  return roundTo((lighter + 0.05) / (darker + 0.05), 4);
}

export interface ColorPair24 {
  id: string;
  foreground: string;
  background: string;
  /** Texto grande/ícone usa o piso de 3:1 em vez de 4,5:1. */
  large?: boolean;
}

export interface ContrastItem24 {
  id: string;
  ratio: number | null;
  required: number;
  status: CheckStatus24;
  detail: string;
}

/** Pares padrão do HUD escuro (declarados; conferir no CSS real). */
export const DEFAULT_HUD_COLOR_PAIRS24: ColorPair24[] = [
  { id: "texto-principal", foreground: "#ffffff", background: "#10222e" },
  { id: "texto-suave", foreground: "#d7e6ee", background: "#10222e" },
  { id: "destaque", foreground: "#ffd166", background: "#10222e" },
  { id: "botao-destaque", foreground: "#10222e", background: "#ffd166" },
  { id: "alerta", foreground: "#ffffff", background: "#8f1d2c" },
  { id: "confirmacao", foreground: "#ffffff", background: "#14532d" },
];

export function checkContrast24(
  pairs: ColorPair24[],
): ContrastItem24[] {
  return pairs.map((pair) => {
    const required = pair.large
      ? REFINO24_CAPS.minContrastLarge : REFINO24_CAPS.minContrast;
    try {
      const ratio = contrastRatio24(pair.foreground, pair.background);
      return {
        id: pair.id,
        ratio,
        required,
        status: ratio >= required ? "pass" : "fail",
        detail: ratio >= required
          ? "contraste suficiente" : "contraste abaixo do piso WCAG AA",
      } as ContrastItem24;
    } catch {
      return {
        id: pair.id, ratio: null, required, status: "fail",
        detail: "cor inválida (esperado #rgb/#rrggbb)",
      } as ContrastItem24;
    }
  });
}

// ------------------------------------------------------------------
// Avaliação completa da cena + relatório PT-BR
// ------------------------------------------------------------------

export interface SceneEvaluation24 {
  snapshot: Snapshot24;
  issues: string[];
  budget: BudgetEvaluation24;
  hudOverflow: OverflowItem24[];
  hudOverlaps: OverlapPair24[];
  labelOverflow: OverflowItem24[];
  labelOverlaps: OverlapPair24[];
  contrast: ContrastItem24[];
  status: CheckStatus24;
  pass: boolean;
}

export function evaluateScene24(
  input: SnapshotInput24,
  colorPairs: ColorPair24[] = DEFAULT_HUD_COLOR_PAIRS24,
): SceneEvaluation24 {
  const snapshot = createSnapshot24(input);
  const issues = validateSnapshotInput24(input);
  const budget = evaluateBudget24(snapshot);
  const hudOverflow = checkOverflow24(snapshot.hudRects, snapshot.viewport);
  const hudOverlaps = findOverlaps24(snapshot.hudRects);
  const labelRects = snapshot.labels
    .filter((label) => label.rect)
    .map((label) => ({ id: label.id, ...label.rect! }));
  const labelOverflow = checkOverflow24(labelRects, snapshot.viewport);
  const labelOverlaps = findOverlaps24(labelRects);
  const contrast = checkContrast24(colorPairs);
  const status = worstStatus([
    issues.length > 0 ? "fail" : "pass",
    budget.status,
    ...hudOverflow.map((item) => item.status),
    hudOverlaps.length > 0 ? "warn" : "pass",
    ...labelOverflow.map((item) => item.status),
    labelOverlaps.length > 0 ? "warn" : "pass",
    ...contrast.map((item) => item.status),
  ]);
  return {
    snapshot, issues, budget, hudOverflow, hudOverlaps,
    labelOverflow, labelOverlaps, contrast,
    status, pass: status !== "fail",
  };
}

/** Linhas PT-BR resumindo uma avaliação (p/ log/painel futuro). */
export function formatEvaluation24(
  evaluation: SceneEvaluation24,
): string[] {
  const { snapshot, budget } = evaluation;
  const lines = [
    `cena=${snapshot.scene} degrau=${snapshot.step} ` +
      `aparelho=${snapshot.device} assinatura=${snapshot.signatures.total}`,
    `draws=${snapshot.draws}/${budget.budget.maxDraws} ` +
      `triângulos=${snapshot.triangles}/${budget.budget.maxTriangles} ` +
      `rótulos=${snapshot.labelCount}/${budget.budget.maxLabels} ` +
      `pressão=${budget.pressure}`,
    `ms declarados: fatias=${budget.declaredSliceMs} de ` +
      `${snapshot.declaredMs.frameTargetMs} do alvo declarado ` +
      `(${Math.round(budget.declaredSliceRatio * 100)}%) — ` +
      "orçamento de projeto, não medição de aparelho",
    `operações sintéticas contadas=${snapshot.syntheticOpsTotal}/` +
      `${budget.budget.maxSyntheticOps}`,
    `resultado=${evaluation.status}`,
  ];
  for (const item of budget.items) {
    if (item.status !== "pass") {
      lines.push(`  orçamento ${item.field}: ${item.value}/` +
        `${item.limit} (${item.status})`);
    }
  }
  for (const issue of evaluation.issues) {
    lines.push(`  problema estrutural: ${issue}`);
  }
  return lines;
}
