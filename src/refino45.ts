/**
 * Refino 45 — defeitos do teste real no A56 (preview Refino 44,
 * 27/12/2026): a pé 20–21 FPS (1% 15–17), aérea/mapa 8–9 FPS.
 * Núcleo puro/declarado; nenhum FPS novo de aparelho é afirmado.
 */
/** Pill FPS: caixa fixa, nunca oval. Causa do oval gigante no
 * carro: regra antiga `body.car-mode #perf-meter{bottom:150px}`
 * tinha especificidade maior que o `bottom:auto` do Refino 44,
 * então top+bottom esticavam a pill pela tela inteira. */
export const PERF_PILL45 = {
  heightPx: 28, maxWidthPx: 170, topPx: 58, leftPx: 8,
  bottomAuto: true, oneLine: true,
  note: "Altura fixa 28px, bottom auto !important em todo modo: " +
    "sem oval gigante e sem cobrir prompt/controles.",
} as const;
/** Aérea no toque: orçamento agressivo (medido 8–9 FPS no A56).
 * Sombra externa fora (caixa de 55m é sub-pixel no mapa),
 * pixelRatio contido, full só perto do centro, agentes/labels
 * contidos. Meta declarada, não medição. */
export function aerialBudget45(touch: boolean, step: number) {
  const s = Math.max(0, Math.min(3, Math.round(step)));
  return touch ? {
    pixelRatioMax: [0.85, 0.8, 0.72, 0.65][s],
    shadow: false, fullRadiusM: [220, 180, 140, 110][s],
    detailRadiusM: [260, 220, 180, 150][s],
    streamMs: 1.6, backgroundMs: 1.2, labelCap: 10,
    note: "Aérea toque: sem sombra, resolução contida, full curto.",
  } : {
    pixelRatioMax: 1.4, shadow: true, fullRadiusM: 400,
    detailRadiusM: 420, streamMs: 3, backgroundMs: 2.5,
    labelCap: 14, note: "Aérea desktop mantém perfil.",
  };
}
/** Interior proporcional no retrato: olho recuado, FOV maior,
 * braço fino, cluster acima dos controles. */
export const INTERIOR45 = {
  eye: { x: 0.38, y: 1.37, z: -0.36 },
  fovPortraitMax: 76, basePitchPortrait: -0.155,
  forearmRadiusM: 0.026, sleeveRadiusM: 0.034,
  note: "Braços proporcionais; cluster/volante acima dos pedais.",
} as const;
/** Placa Seu carro contida e só quando ajuda (>10m). */
export const CAR_SIGN45 = {
  baseScale: 0.44, minDistM: 10, heightM: 2.55,
  note: "Placa menor, some perto (prompt/chip resolvem).",
} as const;
export const REFINO45_NOTE =
  "Correções do teste A56 do Refino 44: pill FPS fixa sem oval " +
  "no carro, aérea econômica no toque (8–9 FPS medidos), saída " +
  "do carro preferindo calçada, placa/chips contidos, ações sem " +
  "cobrir a borda e interior proporcional. FPS novo não afirmado.";
