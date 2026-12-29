/**
 * Refino 44 — correções dos defeitos provados na análise visual
 * do preview 11..43 (27/12/2026, navegador 540×1170 + 1280×599).
 * Núcleo puro: matemática declarada, sem rede/storage/fonte nova.
 * Nenhum FPS/heap de aparelho é afirmado aqui; os tetos abaixo
 * são orçamento de projeto p/ não travar o quadro.
 */
const clamp = (v: number, a: number, b: number) =>
  Math.min(b, Math.max(a, Number.isFinite(v) ? v : a));
const round2 = (v: number) => Math.round(v * 100) / 100;

/* ---- Performance: teleporte/aérea sem rajada que trava ---- */
export interface StreamPlan44 {
  burstBackgroundMs: number; burstStreamMs: number;
  windowMs: number; backgroundMs: number; streamMs: number;
  /** Soma síncrona máxima antes do 1º quadro após o pouso. */
  syncTotalMs: number;
  note: string;
}
/**
 * Causa do 5–9 FPS/1% low 2 no pouso: rajada síncrona de
 * 350+350 ms e janela de 36+36 ms POR QUADRO (Refino 37) —
 * o orçamento estourava o quadro inteiro por 6 s. Agora a
 * rajada síncrona cabe num quadro e o entorno entra em fatias
 * pequenas priorizadas (impostor perto primeiro, detalhe
 * depois); a janela é mais longa, o quadro não trava.
 */
export function streamPlan44(
  kind: "teleporte" | "aerea" | "nenhum",
): StreamPlan44 {
  if (kind === "teleporte") return {
    burstBackgroundMs: 6, burstStreamMs: 8,
    windowMs: 12000, backgroundMs: 2.5, streamMs: 3,
    syncTotalMs: 14,
    note: "Pouso sem trava: ≤14 ms síncronos e fatias de " +
      "2,5+3 ms/quadro priorizadas pelo foco.",
  };
  if (kind === "aerea") return {
    burstBackgroundMs: 6, burstStreamMs: 10,
    windowMs: 14000, backgroundMs: 2, streamMs: 2.5,
    syncTotalMs: 16,
    note: "Aérea sem trava: impostores em fatias pequenas, " +
      "sem rajada de centenas de ms.",
  };
  return {
    burstBackgroundMs: 0, burstStreamMs: 0, windowMs: 0,
    backgroundMs: 0, streamMs: 0, syncTotalMs: 0,
    note: "Sem rajada: orçamento normal da cena.",
  };
}
/** Teto de lote p/ uma tarefa de background não estourar a fatia. */
export const BATCH44 = {
  roadsTouch: 48, roadsDesktop: 96,
  buildingTouch: 12, buildingDesktop: 20,
  impostorTouch: 90, impostorDesktop: 160,
} as const;

/* ---- HUD: pill FPS compacta sem cobrir controles ---- */
export function perfPill44(vw: number, vh: number): {
  maxWidthPx: number; fontPx: number; oneLine: boolean;
  bottomPx: number; note: string;
} {
  const narrow = vw <= 760;
  const landscape = vw > vh;
  return {
    // Uma linha curta no topo-centro (CSS), nunca sobre
    // joystick/Pular/painel: largura contida e texto curto.
    maxWidthPx: Math.max(150, Math.min(vw - 24, narrow ? 300 : 380)),
    fontPx: narrow ? 10.5 : 11.5,
    oneLine: true,
    bottomPx: landscape ? 64 : 0,
    note: "Pill FPS de uma linha, fora da zona de controles.",
  };
}

/* ---- Rota: marcadores proporcionais no chão ---- */
export const ROUTE44 = {
  tubeRadiusM: 0.09, tubeSegmentsMax: 420, liftM: 0.16,
  markerRadiusM: 0.30, ringRadiusM: 0.55, depthTest: true,
  note: "Linha fina rente ao chão com depthTest: não cruza " +
    "prédio nem oculta o avatar; destino é anel plano.",
} as const;

/* ---- Interação: alvo mais próximo/na frente vence ---- */
export interface InteractCandidate44 {
  kind: "porta" | "carro";
  distM: number;
  /** -1 atrás … +1 bem na frente do avatar/câmera. */
  facing: number;
  reachable: boolean;
}
export function interactChoice44(
  candidates: InteractCandidate44[],
): { kind: "porta" | "carro" | null; score: number; note: string } {
  let best: InteractCandidate44 | null = null;
  let bestScore = Infinity;
  for (const c of candidates) {
    if (!c.reachable || c.distM > 4.6) continue;
    // Distância manda; estar na frente desempata até ~1,2 m.
    const score = c.distM - clamp(c.facing, -1, 1) * 0.6;
    if (score < bestScore) { bestScore = score; best = c; }
  }
  if (!best) return {
    kind: null, score: Infinity,
    note: "Nenhum alvo alcançável: guia diz distância/direção.",
  };
  return {
    kind: best.kind, score: round2(bestScore),
    note: best.kind === "porta"
      ? "Porta mais perto/na frente vence o carro."
      : "Carro mais perto/na frente vence a porta.",
  };
}

/* ---- Pouso: calçada provada, fora de copa/beco/lote ---- */
export interface Landing44 {
  paved: boolean; clearanceM: number; buildingsNear: number;
  /** Dentro de área verde/mata do dado (copa provável). */
  inGreenArea: boolean;
  /** Prédios dos dois lados a <3 m (beco). */
  alley: boolean;
  distToPlaceM: number; namedRoad: boolean; walkM: number;
}
export function landingScore44(c: Landing44): {
  accept: boolean; score: number; note: string;
} {
  if (!c.paved) return {
    accept: false, score: -Infinity,
    note: "Fora da faixa pavimentada: não é pouso.",
  };
  if (c.inGreenArea) return {
    accept: false, score: -Infinity,
    note: "Dentro de área verde/mata: câmera na copa (Aflitos).",
  };
  if (c.alley) return {
    accept: false, score: -Infinity,
    note: "Beco entre prédios: não é pouso (Peixinhos).",
  };
  if (c.clearanceM < 1.1) return {
    accept: false, score: -Infinity,
    note: "Sem folga de parede/muro p/ avatar+câmera.",
  };
  const score = 50 + (c.namedRoad ? 16 : 0) +
    Math.min(c.walkM, 2.3) * 8 +
    Math.min(c.clearanceM, 2.6) * 7 +
    Math.min(c.buildingsNear, 6) * 3.5 -
    c.distToPlaceM * 0.5;
  return {
    accept: true, score: round2(score),
    note: "Calçada pavimentada com contexto e folga provada.",
  };
}

/* ---- Unstick: avatar preso em desnível sai p/ ponto provado ---- */
export function unstick44(args: {
  stuckSeconds: number; tryingToMove: boolean;
  heightDeltaM: number;
}): { shouldUnstick: boolean; note: string } {
  const should = args.tryingToMove && args.stuckSeconds >= 1.6;
  return {
    shouldUnstick: should,
    note: should
      ? "Preso tentando andar: reposiciona na calçada provada " +
        "mais perto (sem atravessar parede)."
      : "Sem trava detectada.",
  };
}

/* ---- Mapa inteiro: enquadramento com mar + rótulos ---- */
export function wholeMapFrame44(args: {
  minX: number; maxX: number; minZ: number; maxZ: number;
  aspect: number;
}): { centerX: number; centerZ: number; seaSide: "leste";
  labelCapNarrow: number; note: string } {
  const width = args.maxX - args.minX;
  // Desloca o centro p/ leste: o mar (leste do recorte) entra
  // no enquadramento inicial em retrato estreito.
  const shift = args.aspect < 0.8 ? width * 0.10 : width * 0.05;
  return {
    centerX: (args.minX + args.maxX) / 2 + shift,
    centerZ: (args.minZ + args.maxZ) / 2,
    seaSide: "leste",
    labelCapNarrow: 10,
    note: "Centro deslocado p/ o mar aparecer já no mapa " +
      "inteiro; teto de rótulos legível sem sumir bairro.",
  };
}

/* ---- Busca: sem sugestão duplicada ---- */
export function dedupeSearch44<T extends { name: string }>(
  entries: T[], normalize: (s: string) => string,
): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const e of entries) {
    const key = normalize(e.name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(e);
  }
  return out;
}

/* ---- Carro: capô visível, cone contido, velocidade única ---- */
export const CAR44 = {
  hoodEye: { x: 0, y: 1.22, z: 0.42 },
  hoodTargetDropM: 1.15,
  beamOpacityMax: 0.045, beamRadiusM: 1.7, beamLengthM: 11,
  interiorEye: { x: 0.38, y: 1.34, z: -0.24 },
  note: "Capô no rodapé do quadro; cone do farol discreto e " +
    "oculto nas câmeras coladas; cluster e HUD leem a mesma " +
    "velocidade arredondada.",
} as const;
export function speedKmh44(speedMps: number): number {
  return Math.abs(Math.round(speedMps * 3.6));
}

/* ---- NPC/pino perto da câmera não tampa a tela ---- */
export function nearCameraFade44(distToCameraM: number): {
  visible: boolean; scale: number; note: string;
} {
  if (distToCameraM < 1.6) return {
    visible: false, scale: 0,
    note: "Agente/pino colado na câmera some em vez de tampar.",
  };
  return {
    visible: true,
    scale: round2(clamp((distToCameraM - 1.6) / 2.4, 0.25, 1)),
    note: "Escala contida perto da câmera.",
  };
}
export const PIN44 = {
  scaleMin: 0.26, scaleMax: 1.5, radiusMinM: 170, radiusMaxM: 720,
  note: "Pino proporcional: sem cone gigante na via/calçada.",
} as const;

export const REFINO44_NOTE =
  "Correções da análise visual 11..43: streaming fatiado sem " +
  "trava de teleporte, pill FPS fora dos controles, rota fina " +
  "no chão, pouso provado fora de copa/beco/lote, interação " +
  "pelo alvo mais perto/na frente, unstick, mapa inteiro com " +
  "mar, busca sem duplicar, capô/farol/velocidade coerentes e " +
  "NPC/pino sem tampar a câmera. FPS/heap do A56 não afirmados.";
