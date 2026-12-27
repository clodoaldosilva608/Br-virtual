/**
 * Refino 43 — bairros de Olinda na base completa local.
 * Só correspondência exata de nome no dado carregado comprova
 * presença/atalho. Bairro fora do recorte carregado é lacuna
 * declarada: nenhum spawn, centro ou atalho é inventado, e a
 * ausência no recorte não afirma ausência no mundo real.
 */
export const OLINDA_NEIGHBORHOODS43 = [
  "Varadouro", "Bairro Novo", "Casa Caiada", "Rio Doce",
  "Jardim Atlântico", "Fragoso", "Peixinhos",
] as const;

const norm = (s: string) => s.normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, " ").trim();

export interface Place43 { name?: string | null; x?: number; z?: number }

export function neighborhoodCoverage43(places: readonly Place43[]): {
  present: { name: string; x: number; z: number }[];
  missing: string[];
  note: string;
} {
  const present: { name: string; x: number; z: number }[] = [];
  const missing: string[] = [];
  for (const name of OLINDA_NEIGHBORHOODS43) {
    const hit = places.find((p) => p.name && norm(p.name) === norm(name)
      && typeof p.x === "number" && typeof p.z === "number");
    if (hit) present.push({ name, x: hit.x!, z: hit.z! });
    else missing.push(name);
  }
  return {
    present, missing,
    note: "Presença/atalho só com nome exato + coordenada no dado " +
      "carregado; ausente no recorte é lacuna declarada, sem " +
      "spawn inventado (exige expandir o recorte com fonte livre).",
  };
}
