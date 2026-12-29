/**
 * Refino 17 — núcleo puro das correções P1/P2 do preview 9+10.
 *
 * Sem THREE/DOM/rede: busca ranqueada (Enter sempre resolve ou
 * avisa), oclusão de rótulo por amostragem de topo de prédio,
 * layout do topo do HUD que cabe por construção, faixas de
 * chegada de atalho (tráfego/pedestre/placa perceptíveis sem
 * nascer em cima do avatar) e perfil da saia do terreno.
 * Nada aqui inventa geografia, cor real, estabelecimento ou
 * métrica: são regras sobre dados já existentes.
 */

export const REFINO17_CAPS = {
  /** Sugestões visíveis da busca (lista própria, não datalist). */
  searchSuggestions: 8,
  /** Rótulos a pé: teto por largura (antes 999 = sobreposição). */
  groundLabelCapNarrow: 10,
  groundLabelCapWide: 16,
  /** Amostras máximas do raio câmera→rótulo por checagem. */
  labelOcclusionSamples: 40,
  /** Agentes reposicionados na chegada de atalho/teleporte. */
  arrivalCars: 10,
  arrivalPeds: 16,
} as const;

/** Minúsculas sem acento/pontuação: "Sé" casa com "se". */
export function normalizeSearchText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export interface SearchCandidate {
  name: string;
  /** 0 marco, 1 ponto, 2 rua — desempate, não inventa relevância. */
  rank?: number;
}

/**
 * Ranqueia candidatos reais para a consulta: exato > prefixo >
 * palavra com prefixo > contém > todos os termos presentes.
 * Determinístico e estável; consulta vazia não sugere nada.
 * É a causa do "Enter sem sugestão/teleporte": antes a busca só
 * aceitava o texto exato do datalist no evento change, sem
 * acento normalizado, sem marco e sem melhor palpite.
 */
export function rankSearchCandidates<T extends SearchCandidate>(
  items: readonly T[],
  query: string,
  limit: number = REFINO17_CAPS.searchSuggestions,
): T[] {
  const q = normalizeSearchText(query);
  if (!q) return [];
  const terms = q.split(" ");
  const scored: { item: T; score: number; index: number }[] = [];
  items.forEach((item, index) => {
    const name = normalizeSearchText(item.name);
    if (!name) return;
    let score = -1;
    if (name === q) score = 100;
    else if (name.startsWith(q)) score = 90;
    else if (name.split(" ").some((word) => word.startsWith(q))) score = 78;
    else if (name.includes(q)) score = 66;
    else if (terms.every((term) => name.includes(term))) {
      score = 52 + terms.filter((term) =>
        name.split(" ").some((word) => word.startsWith(term))).length * 4;
    } else if (terms.length > 1 &&
        terms.some((term) => term.length >= 3 && name.includes(term))) {
      score = 30;
    }
    if (score < 0) return;
    // Marco antes de ponto antes de rua no mesmo nível; nome
    // curto (mais específico) antes do longo.
    score -= (item.rank ?? 1) * 2;
    score -= Math.min(6, name.length / 14);
    scored.push({ item, score, index });
  });
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.slice(0, Math.max(0, limit)).map((row) => row.item);
}

/**
 * Fração do raio câmera→rótulo bloqueada por topo de prédio.
 * `topAt(x,z)` devolve a cota do topo do prédio naquele ponto ou
 * null. Ignora as pontas (prédio do próprio marco e parede
 * encostada na câmera). 0 = livre, 1 = atrás de parede o tempo
 * todo. O rótulo não some: desbota e perde prioridade, então
 * não lê como texto atravessando a parede nem some do mapa.
 */
export function labelOcclusion(
  camX: number, camY: number, camZ: number,
  labelX: number, labelY: number, labelZ: number,
  topAt: (x: number, z: number) => number | null,
): number {
  const dist = Math.hypot(labelX - camX, labelZ - camZ);
  if (dist < 12) return 0;
  const steps = Math.min(
    REFINO17_CAPS.labelOcclusionSamples,
    Math.max(6, Math.ceil(dist / 9)),
  );
  let blocked = 0;
  let counted = 0;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (t < 0.07 || t > 0.93) continue;
    const top = topAt(
      camX + (labelX - camX) * t,
      camZ + (labelZ - camZ) * t,
    );
    counted++;
    if (top !== null && top > camY + (labelY - camY) * t + 0.4) blocked++;
  }
  return counted ? blocked / counted : 0;
}

/** Opacidade efetiva do rótulo dada a oclusão (piso legível). */
export function labelOpacity(base: number, occlusion: number): number {
  return base * (1 - Math.min(1, occlusion * 1.6) * 0.78);
}

export interface HudTopLayout {
  marginLeft: number;
  marginRight: number;
  gap: number;
  cardMax: number;
  aerialWidth: number;
  toggleWidth: number;
  total: number;
  fits: boolean;
}

/**
 * Topo do HUD que cabe por construção em qualquer largura:
 * margem com safe-area, botão aéreo compacto no estreito,
 * busca 44 px e o card fica com o resto (mínimo legível, texto
 * quebra dentro dele). Antes card flex:none + botões nowrap
 * somavam mais que 360 px e o corte caía no texto/botão.
 */
export function hudTopLayout(
  viewportWidth: number,
  safeLeft = 0,
  safeRight = 0,
  narrow = viewportWidth <= 760,
): HudTopLayout {
  const marginLeft = (narrow ? 8 : 14) + Math.max(0, safeLeft);
  const marginRight = (narrow ? 8 : 14) + Math.max(0, safeRight);
  const gap = narrow ? 8 : 12;
  const toggleWidth = narrow ? 44 : 0;
  const aerialWidth = narrow
    ? (viewportWidth <= 340 ? 92 : viewportWidth <= 400 ? 104 : 118)
    : 132;
  const fixed = marginLeft + marginRight + aerialWidth +
    (toggleWidth ? toggleWidth + gap : 0) + gap;
  const cardMax = Math.max(92, viewportWidth - fixed);
  const total = fixed + cardMax;
  return {
    marginLeft, marginRight, gap, cardMax, aerialWidth,
    toggleWidth, total, fits: total <= viewportWidth + 0.5,
  };
}

/**
 * Faixas de chegada: ao pousar de atalho/busca/teleporte, parte
 * do tráfego/pedestres é reposicionada nestas faixas (perto o
 * bastante para perceber, longe o bastante para não nascer em
 * cima do avatar nem no meio da pista junto dele). O respawn
 * normal continua nas faixas antigas (70–215 / 50–195 m), que
 * era a causa do atalho vazio: tudo nascia fora da vista.
 */
export const ARRIVAL_BANDS = {
  car: { min: 24, max: 95 },
  ped: { min: 15, max: 72 },
  /** Placa/sinalização selecionada já no pouso, neste raio. */
  signRadius: 160,
} as const;

/** Anéis da saia do terreno (m fora do bbox), densos na borda. */
export const APRON_RING_DISTANCES = [
  // Refino 44: anéis mais densos (parede listrada no mapa
  // inteiro vinha de faixas largas entre anéis).
  0, 12, 28, 50, 80, 120, 175, 250, 350, 480, 650, 880, 1250,
] as const;

/** Descida exponencial da saia: 0 na borda, →1 no fim. */
export function apronDescent(dist: number): number {
  return dist <= 0 ? 0 : 1 - Math.exp(-dist / 220);
}

/** Triângulos da saia para um perímetro de N pontos. */
export function apronTriangles(perimeterPoints: number): number {
  return perimeterPoints * (APRON_RING_DISTANCES.length - 1) * 2;
}
