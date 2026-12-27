/**
 * Refino 20 — orçamento por cena + governador de qualidade.
 *
 * Núcleo puro (sem THREE/DOM/rede): a cena atual (a pé, carro,
 * vista aérea, interior) e o degrau de qualidade declaram tetos
 * de trabalho por quadro — draws/triângulos visíveis alvo,
 * fatia de streaming/background em ms, agentes de rua, rótulos
 * e vozes de áudio. São TETOS DECLARADOS de projeto, não
 * medição de aparelho: FPS/heap reais só o medidor do Refino 18
 * (`src/perf-meter.ts`) lê no preview/A56/desktop, e é a leitura
 * dele (snapshot) que alimenta o governador aqui — nunca uma
 * estimativa. Sem amostras suficientes o governador segura o
 * degrau e diz "medindo", sem inventar número.
 *
 * O governador substitui o limiar único antigo (EMA < 27 desce,
 * > 52 sobe): usa FPS médio + 1% low/pior janela do medidor,
 * pressão sobre o orçamento da cena (draws/triângulos reais do
 * renderer contra o teto declarado), histerese com tempos de
 * sustentação, cooldown após troca e graça após troca de cena
 * (teleporte/entrar em interior gera hitch de streaming que não
 * deve derrubar a qualidade sozinho). Manual nunca é tocado:
 * quem chama só invoca o governador no modo automático.
 */

export type SceneKind = "pe" | "carro" | "aerea" | "interior";
export type DeviceClass = "touch" | "desktop";

export interface SceneBudget {
  scene: SceneKind;
  step: number;
  device: DeviceClass;
  /** Alvo de quadro declarado (ms) — meta, não medição. */
  frameTargetMs: number;
  /** Tetos alvo de draws/triângulos visíveis na cena. */
  maxDraws: number;
  maxTriangles: number;
  /** Fatia de streaming de prédios por quadro (ms). */
  streamMs: number;
  /** Fatia da fila de background (ruas/marcos/histórico) (ms). */
  backgroundMs: number;
  /** Tetos de agentes de rua ativos nesta cena/degrau. */
  lifeCars: number;
  lifePeds: number;
  /** Teto de rótulos no chão (aérea mantém a faixa por zoom). */
  labelCap: number;
  /** Vozes de passagem de carro no áudio por proximidade. */
  audioVoices: number;
  /** Caixa de sombra relativa ao degrau (1 = caixa cheia). */
  shadowScale: number;
}

export const REFINO20_CAPS = {
  /** Amostras mínimas do medidor p/ o governador decidir. */
  minFrames: 30,
  /** Sustentação (s) de FPS baixo antes de descer um degrau. */
  downHoldSeconds: 2.2,
  /** Sustentação (s) de FPS alto antes de subir um degrau. */
  upHoldSeconds: 12,
  /** Cooldown (s) após qualquer troca de degrau. */
  cooldownSeconds: 4,
  /** Graça (s) após troca de cena sem descer (hitch de pouso). */
  sceneGraceSeconds: 2.5,
  /** Agente longe atualiza comportamento neste ritmo (Hz). */
  farCarTickHz: 15,
  farPedTickHz: 12,
  /** Distância (m) a partir da qual o agente é "longe". */
  farCarMeters: 150,
  farPedMeters: 120,
} as const;

const clampStep = (step: number): number =>
  Math.max(0, Math.min(3, Math.round(step)));

/**
 * Tabela declarada por cena × degrau. Monótona: degrau maior
 * (mais economia) nunca aumenta teto nenhum; interior e aérea
 * afastada pedem menos rua/rótulo que a pé/carro; toque (A56)
 * nasce com fatias menores que desktop no mesmo degrau. A soma
 * stream+background no toque/degrau 1 (4+2,5=6,5 ms) fica
 * abaixo dos 10 ms potenciais de antes (5+5), que disputavam o
 * quadro com render+física no aparelho do dono.
 */
export function sceneBudget(
  scene: SceneKind,
  step: number,
  device: DeviceClass,
): SceneBudget {
  const s = clampStep(step);
  const touch = device === "touch";
  // Base a pé por degrau; outras cenas escalam a partir dela.
  const base = [
    { draws: 900, tris: 2_600_000, stream: touch ? 5 : 8,
      bg: touch ? 3.5 : 5, cars: 36, peds: 56, labels: 16,
      voices: 3, shadow: 1 },
    { draws: 760, tris: 2_100_000, stream: touch ? 4 : 6.5,
      bg: touch ? 2.5 : 4, cars: 34, peds: 52, labels: 14,
      voices: 3, shadow: 0.92 },
    { draws: 620, tris: 1_600_000, stream: touch ? 3 : 5,
      bg: touch ? 2 : 3, cars: 28, peds: 44, labels: 12,
      voices: 2, shadow: 0.82 },
    { draws: 500, tris: 1_200_000, stream: touch ? 2.2 : 3.5,
      bg: touch ? 1.4 : 2.2, cars: 22, peds: 36, labels: 10,
      voices: 2, shadow: 0.72 },
  ][s];
  const scale = {
    pe: { draws: 1, tris: 1, stream: 1, bg: 1, cars: 1, peds: 1,
      labels: 1, voices: 1 },
    // Dirigindo a rua passa rápido: streaming prioriza à frente
    // (score), rótulo/voz iguais, agentes idem — o custo é o
    // mesmo, a prioridade é que muda.
    carro: { draws: 1, tris: 1, stream: 1.15, bg: 0.8, cars: 1,
      peds: 0.9, labels: 0.85, voices: 1 },
    // Aérea: skyline/impostor manda; rua vira sub-pixel longe e
    // o detalhe de fachada não precisa subir — fatia menor p/
    // full, background idem, agentes contidos.
    aerea: { draws: 0.8, tris: 0.85, stream: 0.6, bg: 0.6,
      cars: 0.55, peds: 0.5, labels: 1, voices: 0.34 },
    // Interior: fora da parede ninguém vê a rua; streaming e
    // agentes recuam (o interior tem teto próprio dos Refinos
    // 15/16/19) e a sombra externa desliga no chamador.
    interior: { draws: 0.45, tris: 0.4, stream: 0.35, bg: 0.35,
      cars: 0.3, peds: 0.3, labels: 0.4, voices: 0.67 },
  }[scene];
  return {
    scene,
    step: s,
    device,
    frameTargetMs: touch ? 22.2 : 16.7,
    maxDraws: Math.round(base.draws * scale.draws),
    maxTriangles: Math.round(base.tris * scale.tris),
    streamMs: Math.round(base.stream * scale.stream * 10) / 10,
    backgroundMs: Math.round(base.bg * scale.bg * 10) / 10,
    lifeCars: Math.max(4, Math.round(base.cars * scale.cars)),
    lifePeds: Math.max(6, Math.round(base.peds * scale.peds)),
    labelCap: Math.max(4, Math.round(base.labels * scale.labels)),
    audioVoices: Math.max(1, Math.round(base.voices * scale.voices)),
    shadowScale: base.shadow,
  };
}

/**
 * Pressão sobre o orçamento: 1 = exatamente no teto declarado.
 * Draws pesam mais que triângulos no aparelho (CPU de submissão
 * é o gargalo clássico do A56); acima de 1 a cena está gastando
 * mais que o orçamento do degrau — sozinho não derruba degrau
 * se o FPS medido está bom (teto é guia, medidor é a verdade).
 */
export function budgetPressure(
  budget: SceneBudget,
  draws: number,
  triangles: number,
): number {
  if (!Number.isFinite(draws) || !Number.isFinite(triangles)) return 0;
  const drawRatio = draws / Math.max(1, budget.maxDraws);
  const triRatio = triangles / Math.max(1, budget.maxTriangles);
  return Math.round((drawRatio * 0.65 + triRatio * 0.35) * 1000) / 1000;
}

export interface GovernorInput {
  scene: SceneKind;
  step: number;
  /** Degrau mínimo permitido (toque nasce equilibrado = 1). */
  floorStep: number;
  device: DeviceClass;
  /** Snapshot do medidor do Refino 18 (null = sem amostras). */
  fpsAvg: number | null;
  fpsOnePercentLow: number | null;
  fpsWorstWindow: number | null;
  frames: number;
  /** Draws/triângulos reais do renderer no último quadro. */
  draws: number;
  triangles: number;
  /** Tempo desde a última avaliação (s). */
  dtSeconds: number;
}

export interface GovernorDecision {
  action: "hold" | "down" | "up";
  nextStep: number;
  reason: string;
  budget: SceneBudget;
  pressure: number;
}

/**
 * Governador com estado (temporizadores). Avaliar ~2×/s com o
 * snapshot do medidor; devolve a decisão e o orçamento vigente
 * p/ o chamador aplicar fatias/tetos da cena mesmo sem troca
 * de degrau.
 */
export class SceneBudgetGovernor {
  private scene: SceneKind | null = null;
  private sceneAge = 0;
  private lowTimer = 0;
  private goodTimer = 0;
  private cooldown = 0;
  lastReason = "medindo";

  reset(): void {
    this.scene = null;
    this.sceneAge = 0;
    this.lowTimer = 0;
    this.goodTimer = 0;
    this.cooldown = 0;
    this.lastReason = "medindo";
  }

  update(input: GovernorInput): GovernorDecision {
    const step = clampStep(input.step);
    const budget = sceneBudget(input.scene, step, input.device);
    const pressure = budgetPressure(budget, input.draws, input.triangles);
    const dt = Math.max(0, Math.min(2, input.dtSeconds));
    if (input.scene !== this.scene) {
      this.scene = input.scene;
      this.sceneAge = 0;
      this.lowTimer = 0;
      this.goodTimer = 0;
    } else {
      this.sceneAge += dt;
    }
    this.cooldown = Math.max(0, this.cooldown - dt);
    const hold = (reason: string): GovernorDecision => {
      this.lastReason = reason;
      return { action: "hold", nextStep: step, reason, budget, pressure };
    };
    if (input.fpsAvg === null || input.frames < REFINO20_CAPS.minFrames) {
      this.lowTimer = 0;
      this.goodTimer = 0;
      return hold("medindo");
    }
    const fps = input.fpsAvg;
    const low = input.fpsOnePercentLow ?? input.fpsWorstWindow;
    // Ruim de verdade: média baixa OU cauda (1% low) baixa com
    // média já fraca — hitch isolado com média boa não derruba.
    const severe = fps < 15 || (low !== null && low < 10 && fps < 24);
    const weak = fps < 27 || (low !== null && low < 18 && fps < 34) ||
      (pressure > 1.25 && fps < 34);
    const good = fps > 52 && (low === null || low > 38) && pressure < 1.1;
    if (weak || severe) {
      this.goodTimer = 0;
      this.lowTimer += dt;
    } else if (good) {
      this.lowTimer = 0;
      this.goodTimer += dt;
    } else {
      this.lowTimer = 0;
      this.goodTimer = 0;
    }
    const inGrace = this.sceneAge < REFINO20_CAPS.sceneGraceSeconds;
    if ((weak || severe) && step < 3 && this.cooldown <= 0 &&
        (!inGrace || severe) &&
        this.lowTimer >= (severe ? 0.8 : REFINO20_CAPS.downHoldSeconds)) {
      const jump = severe && fps < 12 ? 2 : 1;
      const nextStep = clampStep(step + jump);
      this.cooldown = REFINO20_CAPS.cooldownSeconds;
      this.lowTimer = 0;
      this.lastReason = severe ? "fps-severo" : "fps-baixo";
      return {
        action: "down", nextStep, reason: this.lastReason,
        budget: sceneBudget(input.scene, nextStep, input.device),
        pressure,
      };
    }
    if (good && step > input.floorStep && this.cooldown <= 0 &&
        this.goodTimer >= REFINO20_CAPS.upHoldSeconds) {
      const nextStep = clampStep(step - 1);
      this.cooldown = REFINO20_CAPS.cooldownSeconds;
      this.goodTimer = 0;
      this.lastReason = "folga-sustentada";
      return {
        action: "up", nextStep, reason: this.lastReason,
        budget: sceneBudget(input.scene, nextStep, input.device),
        pressure,
      };
    }
    return hold(
      inGrace && (weak || severe) ? "graca-troca-cena"
        : weak || severe ? "fps-baixo-aguardando"
        : good ? "folga-aguardando" : "dentro-do-orcamento",
    );
  }
}

export type StreamTaskKind = "full" | "impostor" | "downgrade" | "background";

/**
 * Score de prioridade de streaming (menor = antes). Distância
 * manda, mas: à frente do rumo vale mais que atrás (dirigindo/
 * andando o que vem é o que entra no quadro), full perto ganha
 * de impostor longe, downgrade é sempre o último (liberar
 * memória não pode roubar o quadro de quem está chegando) e na
 * aérea afastada impostor ganha de full (fachada detalhada é
 * sub-pixel). Interior adia tudo que está longe da porta.
 */
export function streamTaskScore(input: {
  kind: StreamTaskKind;
  dist: number;
  /** -1 atrás do rumo, +1 à frente; 0 sem rumo (aérea/parado). */
  aheadDot?: number;
  scene: SceneKind;
  aerialDist?: number;
}): number {
  const dist = Math.max(0, input.dist);
  const ahead = Math.max(-1, Math.min(1, input.aheadDot ?? 0));
  // À frente encurta a distância efetiva em até 35%; atrás alonga.
  let score = dist * (1 - ahead * 0.35);
  const aerialFar = input.scene === "aerea" &&
    (input.aerialDist ?? 0) > 700;
  switch (input.kind) {
    case "full":
      score += aerialFar ? 900 : 0;
      break;
    case "impostor":
      score += aerialFar ? 120 : 260;
      break;
    case "background":
      score += 420;
      break;
    case "downgrade":
      score += 4000 + dist * 0.1;
      break;
  }
  if (input.scene === "interior" && dist > 220) score += 1500;
  if (input.scene === "carro" && ahead > 0.5) score -= 60;
  return Math.round(score * 10) / 10;
}

/**
 * Layout do HUD que cabe por construção (Refino 20): painel,
 * pill do medidor, barra aérea e atalhos com larguras derivadas
 * da viewport + safe-area, p/ CSS ler via variáveis. `fits` só
 * é verdade se cada peça couber com margem dos dois lados —
 * medido nas larguras representativas na auditoria, sem afirmar
 * aparelho nenhum.
 */
export interface HudLayout20 {
  panelWidth: number;
  perfMaxWidth: number;
  aerialBarWidth: number;
  landmarksRight: number;
  margin: number;
  fits: boolean;
}

export function hudLayout20(
  viewportWidth: number,
  viewportHeight: number,
  safeLeft = 0,
  safeRight = 0,
): HudLayout20 {
  const vw = Math.max(240, viewportWidth);
  const margin = vw <= 760 ? 8 : 14;
  const safe = Math.max(0, safeLeft) + Math.max(0, safeRight);
  const usable = vw - margin * 2 - safe;
  // Desktop: painel fixo contido (292) sem comer a tela quando a
  // janela estreita; mobile: painel é folha recolhível ≤ 92vw.
  const panelWidth = vw > 760 && viewportHeight > 500
    ? Math.min(292, usable)
    : Math.min(340, usable);
  const perfMaxWidth = Math.min(520, usable);
  const aerialBarWidth = Math.min(640, usable);
  // Atalhos terminam antes do painel no desktop; no mobile vão
  // até a margem (painel recolhido não ocupa a fileira).
  const landmarksRight = vw > 760 && viewportHeight > 500
    ? panelWidth + margin * 2 + Math.max(0, safeRight)
    : margin + Math.max(0, safeRight);
  const fits = panelWidth <= usable && perfMaxWidth <= usable &&
    aerialBarWidth <= usable &&
    landmarksRight < vw - 120;
  return {
    panelWidth, perfMaxWidth, aerialBarWidth, landmarksRight,
    margin, fits,
  };
}
