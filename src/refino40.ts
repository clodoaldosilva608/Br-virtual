/**
 * Refino 40 — Centro Histórico/marcos com a base completa agora
 * presente localmente, só onde o dado comprova.
 * No Refino 19 a base local era só o eixo (0 nó inventado). Com
 * olinda-sitio-historico.json + orla presentes, os nós históricos
 * associam por nome real (landmark/POI/via) e o mobiliário
 * genérico do Refino 19 entra só em ponto provado. Este núcleo
 * resume cobertura e lacunas sem inventar marco: tipo sem
 * associação no dado é declarado ausente, nunca criado.
 */
export interface HistoricNode40 {
  kind: string; name: string; source: string;
  slopePct?: number | null;
}

export const HISTORIC_KINDS40 = [
  "alto-da-se", "quatro-cantos", "amparo", "sao-bento",
  "sao-francisco", "mercado-ribeira", "ladeira",
] as const;

export function historicCoverage40(nodes: readonly HistoricNode40[]): {
  total: number;
  byKind: Record<string, number>;
  bySource: Record<string, number>;
  present: string[];
  missing: string[];
  note: string;
} {
  const byKind: Record<string, number> = {};
  const bySource: Record<string, number> = {};
  for (const n of nodes) {
    byKind[n.kind] = (byKind[n.kind] ?? 0) + 1;
    bySource[n.source] = (bySource[n.source] ?? 0) + 1;
  }
  const present = HISTORIC_KINDS40.filter((k) => (byKind[k] ?? 0) > 0);
  const missing = HISTORIC_KINDS40.filter((k) => !(byKind[k] > 0));
  return {
    total: nodes.length, byKind, bySource,
    present: [...present], missing: [...missing],
    note: "Nó histórico só onde landmark/POI/via nomeados do dado " +
      "comprovam; tipo ausente é lacuna declarada, sem marco, " +
      "fachada, cor ou planta interna inventados.",
  };
}

/** Contexto de visita genérico por tipo (sem horário/ingresso). */
export function historicVisit40(kind: string): {
  context: string; presenceEnabled: false; note: string;
} {
  const contexts: Record<string, string> = {
    "alto-da-se": "mirante/adro genérico junto ao ponto nomeado",
    "quatro-cantos": "cruzamento histórico nomeado, casario do dado",
    amparo: "rua/bairro nomeados, ateliês só como tipologia",
    "sao-bento": "convento/mosteiro nomeado no dado, sem visita real",
    "sao-francisco": "convento nomeado no dado, sem visita real",
    "mercado-ribeira": "mercado nomeado, bancas genéricas sem produto/preço",
    ladeira: "ladeira nomeada com declividade medida da via",
  };
  return {
    context: contexts[kind] ?? "ponto nomeado no dado",
    presenceEnabled: false,
    note: "Presença desativada sem aceite/autorização; sem " +
      "ingresso, horário, catálogo ou vínculo oficial afirmados.",
  };
}
