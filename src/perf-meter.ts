/**
 * Refino 18 — medidor real de desempenho (núcleo puro).
 *
 * O teste desktop do preview 9+10 não conseguiu medir FPS: a
 * página não tinha medidor e a automação não injeta JS/rAF;
 * captura de tela levando 4–10 s não é FPS. Este núcleo mede o
 * delta bruto entre callbacks de requestAnimationFrame (sem o
 * clamp de 50 ms da física, que escondia qualquer queda abaixo
 * de 20 FPS) e deriva: FPS médio da janela recente, tempo de
 * quadro médio, pior janela de 500 ms e 1% low (média dos 1%
 * piores quadros) quando há amostras suficientes. Nada é
 * estimado: sem amostras, os campos voltam null e a HUD diz
 * "medindo…". Heap só entra se performance.memory existir
 * (Chromium), sempre rotulado como heap JS usado.
 *
 * Custo: um push num anel fixo por frame e contas a cada
 * leitura (4×/s na HUD). Sem alocação por frame.
 */

export interface PerfSnapshot {
  /** Cena/modo no momento da leitura (andar/carro/aérea/interior). */
  scene: string;
  /** Quadros medidos desde o início (ou último reset). */
  frames: number;
  /** Segundos de janela cobertos pelas amostras recentes. */
  windowSeconds: number;
  /** FPS médio dos últimos ~2 s (null sem amostras). */
  fpsAvg: number | null;
  /** Tempo médio de quadro dos últimos ~2 s, ms. */
  frameMsAvg: number | null;
  /** Pior janela completa de 500 ms nos últimos ~10 s, em FPS. */
  fpsWorstWindow: number | null;
  /** 1% low: FPS da média dos 1% piores quadros (~10 s). */
  fpsOnePercentLow: number | null;
  /** Pior quadro isolado nos últimos ~10 s, ms. */
  frameMsWorst: number | null;
  /** Heap JS usado em MB, só se performance.memory existir. */
  heapMb: number | null;
}

const RING = 1200; // ~20 s a 60 FPS; leitura usa 2 s e 10 s
const AVG_WINDOW_MS = 2000;
const LOW_WINDOW_MS = 10000;
const WORST_WINDOW_MS = 500;
/** Acima disso é aba em segundo plano/troca de janela, não quadro. */
export const PERF_MAX_FRAME_MS = 60000; // Refino 48: quadro lento legítimo conta (headless/streaming >10 s); aba oculta é filtrada no chamador

export class PerfMeter {
  private readonly times = new Float64Array(RING);
  private readonly stamps = new Float64Array(RING);
  private head = 0;
  private count = 0;
  private lastStamp: number | null = null;
  private totalFrames = 0;

  /**
   * Registra um callback de rAF pelo timestamp dele (ms).
   * Devolve o delta bruto em ms, ou null no primeiro quadro e
   * em pausas de aba (>1 s), que não contam como quadro lento.
   */
  sample(stampMs: number, visible = true): number | null {
    if (!Number.isFinite(stampMs)) return null;
    if (!visible) { this.lastStamp = stampMs; return null; }
    const last = this.lastStamp;
    this.lastStamp = stampMs;
    if (last === null) return null;
    const delta = stampMs - last;
    if (delta <= 0 || delta > PERF_MAX_FRAME_MS) return null;
    this.times[this.head] = delta;
    this.stamps[this.head] = stampMs;
    this.head = (this.head + 1) % RING;
    this.count = Math.min(RING, this.count + 1);
    this.totalFrames++;
    return delta;
  }

  reset(): void {
    this.head = 0;
    this.count = 0;
    this.lastStamp = null;
    this.totalFrames = 0;
  }

  /** Amostras (delta, stamp) mais recentes dentro da janela. */
  private recent(nowMs: number, windowMs: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.count; i++) {
      const index = (this.head - 1 - i + RING * 2) % RING;
      if (nowMs - this.stamps[index] > windowMs) break;
      out.push(this.times[index]);
    }
    return out;
  }

  snapshot(scene: string, nowMs: number, heapMb: number | null): PerfSnapshot {
    const avg = this.recent(nowMs, AVG_WINDOW_MS);
    const low = this.recent(nowMs, LOW_WINDOW_MS);
    const sum = (rows: number[]): number =>
      rows.reduce((acc, value) => acc + value, 0);
    // Refino 48: cena lenta (<5 FPS) nunca juntava 10 quadros em
    // 2 s e a pill ficava "medindo…" p/ sempre. Com >=3 quadros
    // reais na janela de 10 s já há número honesto.
    const base = avg.length >= 3 ? avg : low;
    const fpsAvg = base.length >= 3 && sum(base) > 0
      ? (base.length / sum(base)) * 1000
      : null;
    const frameMsAvg = base.length >= 3 ? sum(base) / base.length : null;

    // Pior janela de 500 ms: varre as amostras dos últimos 10 s
    // em ordem cronológica acumulando janelas completas.
    let fpsWorstWindow: number | null = null;
    if (low.length >= 20) {
      const chronological = [...low].reverse();
      let windowMs = 0;
      let windowFrames = 0;
      for (const delta of chronological) {
        windowMs += delta;
        windowFrames++;
        if (windowMs >= WORST_WINDOW_MS) {
          const fps = (windowFrames / windowMs) * 1000;
          if (fpsWorstWindow === null || fps < fpsWorstWindow) {
            fpsWorstWindow = fps;
          }
          windowMs = 0;
          windowFrames = 0;
        }
      }
    }

    // 1% low só com base mínima (100 quadros = 1 quadro no 1%);
    // abaixo disso seria um único quadro disfarçado de estatística.
    let fpsOnePercentLow: number | null = null;
    if (low.length >= 100) {
      const worstCount = Math.max(1, Math.floor(low.length * 0.01));
      const worst = [...low].sort((a, b) => b - a).slice(0, worstCount);
      const meanWorst = sum(worst) / worst.length;
      fpsOnePercentLow = meanWorst > 0 ? 1000 / meanWorst : null;
    }

    return {
      scene,
      frames: this.totalFrames,
      windowSeconds: low.length ? Math.min(10, sum(low) / 1000) : 0,
      fpsAvg,
      frameMsAvg,
      fpsWorstWindow,
      fpsOnePercentLow,
      frameMsWorst: low.length ? Math.max(...low) : null,
      heapMb,
    };
  }
}

/** Heap JS usado (MB) só onde a API existe; senão null honesto. */
export function heapMbNow(): number | null {
  const memory = (performance as {
    memory?: { usedJSHeapSize: number };
  }).memory;
  return memory && Number.isFinite(memory.usedJSHeapSize)
    ? Math.round((memory.usedJSHeapSize / 1048576) * 10) / 10
    : null;
}

/** Linha curta da HUD; null vira "medindo", nunca número inventado. */
export function formatPerfLine(snap: PerfSnapshot): string {
  if (snap.fpsAvg === null || snap.frameMsAvg === null) {
    return `FPS medindo… · ${snap.scene}`;
  }
  const parts = [
    `${snap.fpsAvg.toFixed(0)} FPS`,
    `${snap.frameMsAvg.toFixed(1).replace(".", ",")} ms/quadro`,
  ];
  if (snap.fpsOnePercentLow !== null) {
    parts.push(`1% low ${snap.fpsOnePercentLow.toFixed(0)}`);
  } else if (snap.fpsWorstWindow !== null) {
    parts.push(`pior janela ${snap.fpsWorstWindow.toFixed(0)}`);
  }
  parts.push(snap.scene);
  if (snap.heapMb !== null) {
    parts.push(`heap JS ${snap.heapMb.toFixed(0)} MB`);
  }
  return parts.join(" · ");
}
