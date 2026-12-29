/**
 * Refino 41 — anéis nos braços + chão aberto bege/verde.
 * Causa provada nas capturas 11..40: a barra da manga do avatar
 * era um torus branco (raio 0,061 + tubo 0,011) saliente e
 * desalinhado do eixo do braço, lendo como anel flutuando no
 * cotovelo. Vira faixa cilíndrica rente ao braço, sem saliência
 * além do tecido. O chão urbano aberto (Arruda/Mercado) lia
 * bege/verde chapado: paleta urbana mais escura/gasta e detalhe
 * de fragmento mais forte em lote/mancha, sem inventar uso,
 * divisa, cor real de lote ou geografia.
 */
export const SLEEVE_HEM41 = {
  kind: "faixa-cilindrica-rente",
  radiusTopM: 0.058,
  radiusBottomM: 0.056,
  heightM: 0.045,
  protrusionM: 0.002,
  torusRemoved: true,
  note: "Barra da manga rente ao braço; nenhum anel saliente.",
} as const;

export const GROUND_PALETTE41 = {
  urban: 0x7d7a6a,
  block: 0x8a8271,
  lot: 0x6d7757,
  dryGrass: 0x85855a,
  grass: 0x5f7f4e,
  note: "Chão urbano gasto mais escuro; cor procedural declarada, " +
    "não é cor real de lote/fachada sem ortoimagem/foto.",
} as const;

/** Força do detalhe de chão aberto por distância (fragmento). */
export function openGroundDetail41(camDistM: number): {
  lotContrast: number; patchContrast: number; fineContrast: number;
  note: string;
} {
  const d = Math.max(0, camDistM);
  const near = 1 - Math.min(1, Math.max(0, (d - 400) / 1800));
  return {
    lotContrast: 0.16 * (0.45 + 0.55 * near),
    patchContrast: 0.18,
    fineContrast: 0.10 * near,
    note: "Mancha/lote genéricos de textura; não inventa divisa, " +
      "uso do solo nem pavimentação onde o dado não comprova.",
  };
}

export function sleeveHemVerdict41(protrusionM: number): boolean {
  return protrusionM <= 0.004;
}
