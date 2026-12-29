/**
 * Refino 23 — bairros e acessibilidade (núcleo puro, módulo isolado).
 *
 * Regras duras deste módulo:
 * - Presença de bairro só é afirmada por correspondência ESTRITA de
 *   nome normalizado (caixa/acentos/espaços) contra itens fornecidos
 *   de landmarks/pois/roads. Substring, nome parecido ou nome de
 *   comércio que contém o bairro NÃO contam.
 * - Sem correspondência exata não há spawn: nada é inventado, e a
 *   ausência nos dados fornecidos não afirma ausência no mundo real.
 * - Spawn só copia coordenada fornecida pelo item correspondente
 *   (landmark > POI > via); sem coordenada fornecida, spawn é null.
 * - Sinalização/travessia/rampa só são "elegíveis" com flag de
 *   evidência explicitamente `true` no item fornecido
 *   (`evidence: { signage, crossing, ramp }`, ou os aliases planos
 *   `signage`/`hasSignage` etc.). Flag ausente/falsa/outro tipo é
 *   "sem evidência fornecida" — nunca uma afirmação sobre o lugar.
 * - Acessibilidade e layout de HUD são matemática pura: sem rede,
 *   sem storage, sem desenho. Integração na tela é passo separado.
 */

export type NeighborhoodRegion23 = "olinda" | "eixo-recife";

export interface Neighborhood23 {
  id: string;
  name: string;
  region: NeighborhoodRegion23;
}

/** Bairros-alvo: 7 de Olinda + 4 do eixo Encruzilhada→Aflitos. */
export const NEIGHBORHOODS23: readonly Neighborhood23[] = [
  { id: "varadouro", name: "Varadouro", region: "olinda" },
  { id: "bairro-novo", name: "Bairro Novo", region: "olinda" },
  { id: "casa-caiada", name: "Casa Caiada", region: "olinda" },
  { id: "rio-doce", name: "Rio Doce", region: "olinda" },
  { id: "jardim-atlantico", name: "Jardim Atlântico", region: "olinda" },
  { id: "fragoso", name: "Fragoso", region: "olinda" },
  { id: "peixinhos", name: "Peixinhos", region: "olinda" },
  { id: "encruzilhada", name: "Encruzilhada", region: "eixo-recife" },
  { id: "campo-grande", name: "Campo Grande", region: "eixo-recife" },
  { id: "arruda", name: "Arruda", region: "eixo-recife" },
  { id: "aflitos", name: "Aflitos", region: "eixo-recife" },
];

export const REFINO23_CAPS = {
  /** Módulo puro: não desenha nada. */
  draws: 0,
  /** Sem requisição de rede. */
  networkRequests: 0,
  /** Nada é persistido. */
  storedRecords: 0,
  /** Alvo de toque mínimo padrão (A56). */
  touchTargetPx: 48,
  /** Alvo de toque com alvos grandes ligados. */
  largeTouchTargetPx: 64,
} as const;

/**
 * Normalização p/ matching estrito: remove acentos, baixa a caixa e
 * colapsa qualquer sequência não alfanumérica em um espaço. Não faz
 * stemming, não remove palavras e não aproxima nomes parecidos.
 */
export function normalizeName23(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export type EvidenceSource23 = "landmarks" | "pois" | "roads";

export interface EvidenceFlags23 {
  signage?: boolean;
  crossing?: boolean;
  ramp?: boolean;
}

/** Item fornecido pelo chamador; campos extras são ignorados. */
export interface EvidenceItem23 {
  id?: string | number | null;
  name?: string | null;
  x?: number;
  y?: number;
  z?: number;
  lat?: number;
  lon?: number;
  /** Pontos de via: [x, y, z?] ou { x, y, z? } por ponto. */
  points?: readonly unknown[];
  evidence?: EvidenceFlags23 | null;
  signage?: boolean;
  hasSignage?: boolean;
  crossing?: boolean;
  hasCrossing?: boolean;
  ramp?: boolean;
  hasRamp?: boolean;
  [key: string]: unknown;
}

export interface NeighborhoodEvidence23 {
  landmarks?: readonly EvidenceItem23[] | null;
  pois?: readonly EvidenceItem23[] | null;
  roads?: readonly EvidenceItem23[] | null;
}

export interface NeighborhoodMatch23 {
  source: EvidenceSource23;
  /** Índice do item no array fornecido daquela fonte. */
  index: number;
  id: string | number | null;
  /** Nome exatamente como fornecido. */
  name: string;
  normalizedName: string;
}

export type SpawnPosition23 =
  | { kind: "xyz"; x: number; y: number; z: number | null }
  | { kind: "latlon"; lat: number; lon: number };

export type EligibilityFeature23 = "signage" | "crossing" | "ramp";

export interface FeatureEligibility23 {
  /** true só com flag de evidência explicitamente true. */
  eligible: boolean;
  /** Quantos itens correspondentes trazem a flag true. */
  evidenceCount: number;
  status: "elegivel-com-evidencia" | "sem-evidencia-fornecida";
}

export type SpawnReason23 =
  | "coordenada-fornecida"
  | "sem-correspondencia-exata"
  | "correspondencia-sem-coordenada-fornecida";

export interface SpawnContext23 {
  neighborhoodId: string;
  neighborhoodName: string;
  source: EvidenceSource23;
  matchIndex: number;
  matchId: string | number | null;
  /** Coordenada copiada do item fornecido, sem deslocamento. */
  position: SpawnPosition23;
  eligibility: Record<EligibilityFeature23, FeatureEligibility23>;
}

export interface NeighborhoodResult23 {
  neighborhood: Neighborhood23;
  status: "presente-nos-dados" | "sem-correspondencia-exata";
  matches: NeighborhoodMatch23[];
  matchCounts: Record<EvidenceSource23, number>;
  totalMatches: number;
  eligibility: Record<EligibilityFeature23, FeatureEligibility23>;
  /** null quando ausente ou sem coordenada fornecida. */
  spawn: SpawnContext23 | null;
  spawnReason: SpawnReason23;
  honestLabel: string;
}

export interface NeighborhoodReport23 {
  neighborhoods: NeighborhoodResult23[];
  presentCount: number;
  absentCount: number;
  totalMatches: number;
  spawnCount: number;
  /** Tamanhos dos arrays fornecidos (não presença inventada). */
  sourceCounts: Record<EvidenceSource23, number>;
}

const SOURCES23: readonly EvidenceSource23[] = [
  "landmarks", "pois", "roads",
];

const finite = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);

function itemPosition23(item: EvidenceItem23): SpawnPosition23 | null {
  if (finite(item.x) && finite(item.y)) {
    return {
      kind: "xyz", x: item.x, y: item.y,
      z: finite(item.z) ? item.z : null,
    };
  }
  if (finite(item.lat) && finite(item.lon)) {
    return { kind: "latlon", lat: item.lat, lon: item.lon };
  }
  if (Array.isArray(item.points)) {
    for (const point of item.points) {
      if (Array.isArray(point) && finite(point[0]) && finite(point[1])) {
        return {
          kind: "xyz", x: point[0], y: point[1],
          z: finite(point[2]) ? point[2] : null,
        };
      }
      if (point && typeof point === "object") {
        const p = point as { x?: unknown; y?: unknown; z?: unknown };
        if (finite(p.x) && finite(p.y)) {
          return {
            kind: "xyz", x: p.x, y: p.y,
            z: finite(p.z) ? p.z : null,
          };
        }
      }
    }
  }
  return null;
}

function flagTrue23(
  item: EvidenceItem23,
  feature: EligibilityFeature23,
): boolean {
  const nested = item.evidence;
  if (nested && typeof nested === "object" && nested[feature] === true) {
    return true;
  }
  if (item[feature] === true) return true;
  const alias = feature === "signage"
    ? item.hasSignage
    : feature === "crossing" ? item.hasCrossing : item.hasRamp;
  return alias === true;
}

function eligibility23(
  items: readonly EvidenceItem23[],
): Record<EligibilityFeature23, FeatureEligibility23> {
  const build = (feature: EligibilityFeature23): FeatureEligibility23 => {
    const evidenceCount = items.filter(
      (item) => flagTrue23(item, feature)).length;
    return {
      eligible: evidenceCount > 0,
      evidenceCount,
      status: evidenceCount > 0
        ? "elegivel-com-evidencia"
        : "sem-evidencia-fornecida",
    };
  };
  return {
    signage: build("signage"),
    crossing: build("crossing"),
    ramp: build("ramp"),
  };
}

/**
 * Casa cada bairro-alvo contra os itens fornecidos, só por nome
 * normalizado idêntico. Entradas ausentes/não-array viram fonte
 * vazia; itens sem nome textual são ignorados.
 */
export function matchNeighborhoods23(
  evidence: NeighborhoodEvidence23 | null | undefined,
): NeighborhoodReport23 {
  const bySource: Record<EvidenceSource23, readonly EvidenceItem23[]> = {
    landmarks: Array.isArray(evidence?.landmarks)
      ? evidence.landmarks : [],
    pois: Array.isArray(evidence?.pois) ? evidence.pois : [],
    roads: Array.isArray(evidence?.roads) ? evidence.roads : [],
  };
  const sourceCounts: Record<EvidenceSource23, number> = {
    landmarks: bySource.landmarks.length,
    pois: bySource.pois.length,
    roads: bySource.roads.length,
  };

  const neighborhoods = NEIGHBORHOODS23.map((neighborhood) => {
    const target = normalizeName23(neighborhood.name);
    const matches: NeighborhoodMatch23[] = [];
    const matchedItems: EvidenceItem23[] = [];
    const matchCounts: Record<EvidenceSource23, number> = {
      landmarks: 0, pois: 0, roads: 0,
    };
    // Ordem de prioridade do spawn: landmarks, pois, roads.
    for (const source of SOURCES23) {
      bySource[source].forEach((item, index) => {
        if (!item || typeof item !== "object") return;
        if (typeof item.name !== "string") return;
        const normalizedName = normalizeName23(item.name);
        if (!normalizedName || normalizedName !== target) return;
        matches.push({
          source, index,
          id: typeof item.id === "string" || finite(item.id)
            ? item.id : null,
          name: item.name,
          normalizedName,
        });
        matchedItems.push(item);
        matchCounts[source]++;
      });
    }

    const eligibility = eligibility23(matchedItems);
    let spawn: SpawnContext23 | null = null;
    let spawnReason: SpawnReason23 = matches.length
      ? "correspondencia-sem-coordenada-fornecida"
      : "sem-correspondencia-exata";
    for (let i = 0; i < matches.length; i++) {
      const position = itemPosition23(matchedItems[i]);
      if (!position) continue;
      spawn = {
        neighborhoodId: neighborhood.id,
        neighborhoodName: neighborhood.name,
        source: matches[i].source,
        matchIndex: matches[i].index,
        matchId: matches[i].id,
        position,
        eligibility,
      };
      spawnReason = "coordenada-fornecida";
      break;
    }

    const present = matches.length > 0;
    return {
      neighborhood,
      status: present
        ? "presente-nos-dados" as const
        : "sem-correspondencia-exata" as const,
      matches,
      matchCounts,
      totalMatches: matches.length,
      eligibility,
      spawn,
      spawnReason,
      honestLabel: present
        ? `${neighborhood.name}: presente nos dados fornecidos ` +
          `(${matches.length} correspondência(s) exata(s) de nome).`
        : `${neighborhood.name}: sem correspondência exata nos ` +
          "dados fornecidos — nenhum spawn criado; isso não afirma " +
          "ausência no mundo real.",
    };
  });

  return {
    neighborhoods,
    presentCount: neighborhoods.filter(
      (n) => n.status === "presente-nos-dados").length,
    absentCount: neighborhoods.filter(
      (n) => n.status === "sem-correspondencia-exata").length,
    totalMatches: neighborhoods.reduce(
      (sum, n) => sum + n.totalMatches, 0),
    spawnCount: neighborhoods.filter((n) => n.spawn !== null).length,
    sourceCounts,
  };
}

/** Atalho p/ um bairro pelo id; id desconhecido retorna null. */
export function neighborhoodResult23(
  report: NeighborhoodReport23,
  neighborhoodId: string,
): NeighborhoodResult23 | null {
  return report.neighborhoods.find(
    (n) => n.neighborhood.id === neighborhoodId) ?? null;
}

// ------------------------------------------------------------------
// Acessibilidade: ajustes puros (contraste, legendas, movimento
// reduzido, alvos grandes, alternativas de teclado).
// ------------------------------------------------------------------

export type ContrastMode23 = "padrao" | "alto";

export interface AccessibilitySettings23 {
  contrast: ContrastMode23;
  captions: boolean;
  reducedMotion: boolean;
  largeTargets: boolean;
  keyboardAlternatives: boolean;
}

export interface SystemAccessibilityPrefs23 {
  prefersReducedMotion?: boolean;
  prefersContrastMore?: boolean;
}

/**
 * Padrão respeitando o sistema: movimento reduzido e contraste
 * reforçado do sistema já nascem ligados; alternativas de teclado
 * nascem disponíveis; legendas e alvos grandes são escolha explícita.
 */
export function defaultAccessibility23(
  system: SystemAccessibilityPrefs23 = {},
): AccessibilitySettings23 {
  return {
    contrast: system.prefersContrastMore === true ? "alto" : "padrao",
    captions: false,
    reducedMotion: system.prefersReducedMotion === true,
    largeTargets: false,
    keyboardAlternatives: true,
  };
}

/**
 * Normaliza entrada parcial/desconfiada campo a campo: só booleanos
 * de verdade e o enum de contraste são aceitos; o resto cai no
 * padrão (com as preferências do sistema aplicadas).
 */
export function normalizeAccessibility23(
  input?: Partial<AccessibilitySettings23> | null,
  system: SystemAccessibilityPrefs23 = {},
): AccessibilitySettings23 {
  const base = defaultAccessibility23(system);
  if (!input || typeof input !== "object") return base;
  const bool = (v: unknown, fallback: boolean): boolean =>
    typeof v === "boolean" ? v : fallback;
  return {
    contrast: input.contrast === "alto" || input.contrast === "padrao"
      ? input.contrast : base.contrast,
    captions: bool(input.captions, base.captions),
    reducedMotion: bool(input.reducedMotion, base.reducedMotion),
    largeTargets: bool(input.largeTargets, base.largeTargets),
    keyboardAlternatives: bool(
      input.keyboardAlternatives, base.keyboardAlternatives),
  };
}

export interface DerivedAccessibility23 {
  targetPx: number;
  captionFontPx: number;
  /** 0 com movimento reduzido: sem animação/transição. */
  animationMs: number;
  focusRingPx: number;
  captionsEnabled: boolean;
  keyboardAlternativesEnabled: boolean;
  highContrast: boolean;
}

export function deriveAccessibility23(
  settings: AccessibilitySettings23,
): DerivedAccessibility23 {
  const s = normalizeAccessibility23(settings);
  return {
    targetPx: s.largeTargets
      ? REFINO23_CAPS.largeTouchTargetPx
      : REFINO23_CAPS.touchTargetPx,
    captionFontPx: s.largeTargets ? 18 : 16,
    animationMs: s.reducedMotion ? 0 : 200,
    focusRingPx: s.contrast === "alto" ? 3 : 2,
    captionsEnabled: s.captions,
    keyboardAlternativesEnabled: s.keyboardAlternatives,
    highContrast: s.contrast === "alto",
  };
}

export type KeyboardAction23 =
  | "mover" | "interagir" | "fechar"
  | "alternar-legenda" | "focar-hud";

/**
 * Mapa proposto de alternativas de teclado (a integração liga as
 * teclas; este núcleo só declara o mapa e respeita o ajuste).
 */
export const KEYBOARD_ALTERNATIVES23: readonly {
  action: KeyboardAction23; label: string; keys: readonly string[];
}[] = [
  { action: "mover", label: "Mover", keys: ["W", "A", "S", "D", "Setas"] },
  { action: "interagir", label: "Interagir", keys: ["E", "Enter"] },
  { action: "fechar", label: "Fechar painel", keys: ["Esc"] },
  { action: "alternar-legenda", label: "Legendas", keys: ["C"] },
  { action: "focar-hud", label: "Focar HUD", keys: ["Tab"] },
];

/** Teclas da ação, ou null se alternativas desligadas/ação inválida. */
export function keyboardAlternative23(
  action: KeyboardAction23,
  settings: AccessibilitySettings23,
): readonly string[] | null {
  if (!normalizeAccessibility23(settings).keyboardAlternatives) {
    return null;
  }
  const found = KEYBOARD_ALTERNATIVES23.find((k) => k.action === action);
  return found ? [...found.keys] : null;
}

// ------------------------------------------------------------------
// Contraste WCAG (razão de contraste, luminância relativa sRGB).
// ------------------------------------------------------------------

export interface Rgb23 { r: number; g: number; b: number }

/** Aceita #RGB e #RRGGBB (com ou sem #); resto retorna null. */
export function parseHexColor23(value: unknown): Rgb23 | null {
  if (typeof value !== "string") return null;
  const hex = value.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(hex)) {
    const [r, g, b] = hex.split("").map((c) => parseInt(c + c, 16));
    return { r, g, b };
  }
  if (/^[0-9a-fA-F]{6}$/.test(hex)) {
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
    };
  }
  return null;
}

/** Luminância relativa WCAG 2.x (0..1), ou null se cor inválida. */
export function relativeLuminance23(value: unknown): number | null {
  const rgb = parseHexColor23(value);
  if (!rgb) return null;
  const channel = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(rgb.r) +
    0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

/** Razão de contraste WCAG (1..21), ou null se alguma cor inválida. */
export function contrastRatio23(
  foreground: unknown,
  background: unknown,
): number | null {
  const fg = relativeLuminance23(foreground);
  const bg = relativeLuminance23(background);
  if (fg === null || bg === null) return null;
  const lighter = Math.max(fg, bg);
  const darker = Math.min(fg, bg);
  return (lighter + 0.05) / (darker + 0.05);
}

export interface ContrastAssessment23 {
  ratio: number | null;
  /** AA texto normal: ≥ 4.5. */
  aaNormal: boolean;
  /** AA texto grande: ≥ 3. */
  aaLarge: boolean;
  /** AAA texto normal: ≥ 7. */
  aaaNormal: boolean;
  /** AAA texto grande: ≥ 4.5. */
  aaaLarge: boolean;
  /** Passa no AA aplicável (normal ou grande, conforme o pedido). */
  passesAA: boolean;
  level: "AAA" | "AA" | "AA-grande" | "insuficiente" | "invalido";
}

export function assessContrast23(
  foreground: unknown,
  background: unknown,
  largeText = false,
): ContrastAssessment23 {
  const ratio = contrastRatio23(foreground, background);
  if (ratio === null) {
    return {
      ratio: null, aaNormal: false, aaLarge: false,
      aaaNormal: false, aaaLarge: false, passesAA: false,
      level: "invalido",
    };
  }
  const aaNormal = ratio >= 4.5;
  const aaLarge = ratio >= 3;
  const aaaNormal = ratio >= 7;
  const aaaLarge = ratio >= 4.5;
  return {
    ratio, aaNormal, aaLarge, aaaNormal, aaaLarge,
    passesAA: largeText ? aaLarge : aaNormal,
    level: aaaNormal ? "AAA"
      : aaNormal ? "AA"
        : aaLarge ? "AA-grande" : "insuficiente",
  };
}

/** Pares texto/fundo sugeridos p/ HUD (conferidos na auditoria). */
export const ACCESSIBILITY_PALETTE23: Record<ContrastMode23, {
  foreground: string; background: string;
}> = {
  padrao: { foreground: "#FFFFFF", background: "#1A1A1A" },
  alto: { foreground: "#FFFF00", background: "#000000" },
};

// ------------------------------------------------------------------
// Layout de HUD sem corte (mobile/desktop/paisagem compacta).
// ------------------------------------------------------------------

export interface HudLayoutOptions23 {
  safeLeft?: number;
  safeRight?: number;
  safeTop?: number;
  safeBottom?: number;
  settings?: Partial<AccessibilitySettings23> | null;
}

export interface HudLayout23 {
  mode: "mobile" | "desktop" | "paisagem-compacta";
  margin: number;
  gap: number;
  usableWidth: number;
  usableHeight: number;
  topBarHeight: number;
  bottomBarHeight: number;
  panelWidth: number;
  /** Altura máxima do painel; conteúdo rola dentro dele. */
  panelMaxHeight: number;
  panelScrollable: true;
  captionWidth: number;
  /** 0 quando legendas estão desligadas (sem reserva). */
  captionHeight: number;
  captionBottom: number;
  targetPx: number;
  /** false só quando a viewport não comporta o mínimo honesto. */
  fits: boolean;
}

const nonNegative = (v: unknown): number =>
  finite(v) ? Math.max(0, v) : 0;

/**
 * Matemática de layout do HUD: painel, barras e faixa de legenda
 * derivados da viewport + safe-areas + ajustes de acessibilidade,
 * sem estourar a tela nas faixas representativas (a auditoria prova
 * 320×640 … 1920×959, com/sem safe-area, legendas e alvos grandes).
 * Viewport degenerada retorna fits=false em vez de fingir que cabe.
 */
export function hudLayout23(
  viewportWidth: number,
  viewportHeight: number,
  options: HudLayoutOptions23 = {},
): HudLayout23 {
  const vw = nonNegative(viewportWidth);
  const vh = nonNegative(viewportHeight);
  const derived = deriveAccessibility23(
    normalizeAccessibility23(options.settings));
  const mode: HudLayout23["mode"] = vh > 0 && vh <= 500 && vw > vh
    ? "paisagem-compacta"
    : vw <= 760 ? "mobile" : "desktop";
  const margin = mode === "desktop" ? 16 : 8;
  const gap = 8;
  const usableWidth = Math.max(0,
    vw - margin * 2 -
    nonNegative(options.safeLeft) - nonNegative(options.safeRight));
  const usableHeight = Math.max(0,
    vh - nonNegative(options.safeTop) - nonNegative(options.safeBottom));
  const topBarHeight = derived.targetPx + 4;
  const bottomBarHeight = derived.targetPx + 16;
  const captionHeight = derived.captionsEnabled
    ? (mode === "desktop" ? 56 : 64) : 0;
  const panelWidth = Math.min(
    mode === "desktop" ? 380 : 340, usableWidth);
  // Paisagem compacta: painel é coluna lateral de altura cheia e a
  // legenda ocupa a largura ao lado dele — empilhar barras+legenda+
  // painel na altura curta cortaria o painel com alvos grandes.
  const landscape = mode === "paisagem-compacta";
  const reserved = topBarHeight + bottomBarHeight + captionHeight +
    gap * (captionHeight > 0 ? 3 : 2);
  const panelMaxHeight = landscape
    ? Math.max(0, usableHeight - gap * 2)
    : Math.max(0, usableHeight - reserved);
  const captionWidth = landscape
    ? Math.max(0, usableWidth - panelWidth - gap * 2)
    : Math.min(mode === "desktop" ? 720 : usableWidth, usableWidth);
  return {
    mode, margin, gap, usableWidth, usableHeight,
    topBarHeight, bottomBarHeight,
    panelWidth, panelMaxHeight, panelScrollable: true,
    captionWidth, captionHeight,
    captionBottom: bottomBarHeight + gap,
    targetPx: derived.targetPx,
    fits: usableWidth >= 240 && panelWidth >= 240 &&
      panelWidth <= usableWidth && panelMaxHeight >= 144 &&
      (captionHeight === 0 || captionWidth >= 200) &&
      (landscape ||
        topBarHeight + bottomBarHeight + captionHeight <= usableHeight),
  };
}
