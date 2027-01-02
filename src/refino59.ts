/**
 * Refino 59 — evento frevo/Carnaval (Fase 4, cidade viva).
 *
 * Bloco genérico de frevo no Sítio Histórico: bonecos gigantes
 * sem personagem/marca real, sombrinhas coloridas, orquestra e
 * foliões em percurso curto pelas vias reais perto dos Quatro
 * Cantos, com som procedural de metais/percussão que cresce ao
 * aproximar (ambience.ts, atrás do botão Som).
 *
 * Horário próprio, não enfeite permanente: o bloco sai no fim
 * de tarde (janela declarada 16h–19h do relógio do mundo) ou
 * quando o jogador aciona "Bloco de frevo" no painel. Fora da
 * janela e sem acionamento, a cidade volta ao normal.
 *
 * Performance: pools instanciados próprios e limitados (tetos
 * abaixo), visíveis só com o evento ativo e foco perto;
 * LIFE_CAPS e o orçamento de cena ficam intactos.
 */

export const FREVO_CAPS59 = {
  /** Foliões/orquestra instanciados (corpo+cabeça+sombrinha). */
  folioes: 36,
  /** Bonecos gigantes genéricos na frente do bloco. */
  bonecos: 3,
  /** Draw calls do bloco inteiro (meshes instanciados). */
  drawCalls: 4,
  /** Acima disto do foco o bloco nem desenha. */
  visibleRadius: 420,
} as const;

/** Janela declarada do evento (hora do mundo, fim de tarde). */
export const FREVO_WINDOW59 = { start: 16, end: 19 } as const;

/** O bloco está na rua neste horário (sem acionamento manual)? */
export function frevoWindow59(hour: number): boolean {
  const h = ((hour % 24) + 24) % 24;
  return h >= FREVO_WINDOW59.start && h < FREVO_WINDOW59.end;
}

/**
 * Nível do som do bloco pela distância do ouvinte ao centro do
 * bloco: 1 colado, ~0 a partir de 180 m (some no fundo da rua).
 */
export function frevoLevel59(distance: number): number {
  if (!Number.isFinite(distance) || distance >= 180) return 0;
  const t = Math.max(0, 1 - distance / 180);
  return t * t;
}

/** Andamento do frevo sintetizado (bpm, compasso binário). */
export const FREVO_BPM59 = 152;

/**
 * Frase melódica original dos metais (semitons a partir de lá),
 * 16 colcheias em loop — síntese, nenhuma melodia de terceiro.
 */
export const FREVO_MELODY59: readonly number[] = [
  12, -1, 16, 19, 16, -1, 12, 9,
  12, -1, 16, 19, 24, 19, 16, 12,
];
