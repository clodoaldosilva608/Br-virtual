// Refino 26 — interiores por tipologia, fila genérica e rotas no dado.
// Presença continua desativada sem aceite; rota usa só nós/arestas fornecidos.
export type InteriorKind26 = "comercio" | "servico" | "reparticao" | "saude" | "escola" | "cultura";
export interface InteriorPlan26 {
  kind: InteriorKind26; zones: string[]; furniture: string[]; queue: boolean;
  attendant: "generico" | "nenhum"; accessibility: string[]; collisionZones: string[];
  presenceEnabled: false; inventedCatalog: false; note: string;
}
const PLANS: Record<InteriorKind26, Omit<InteriorPlan26, "kind" | "presenceEnabled" | "inventedCatalog" | "note">> = {
  comercio: { zones: ["entrada", "circulacao", "exposicao-generica", "balcao", "caixa-generico", "estoque-fechado"], furniture: ["prateleira-lisa", "balcao", "banco", "lixeira"], queue: true, attendant: "generico", accessibility: ["soleira-nivelada", "circulacao-livre", "balcao-baixo"], collisionZones: ["prateleira", "balcao", "estoque"] },
  servico: { zones: ["recepcao", "espera", "balcao", "sala-atendimento", "arquivo-fechado", "banheiro"], furniture: ["cadeiras", "mesa", "balcao", "painel-senha-generico"], queue: true, attendant: "generico", accessibility: ["rampa-se-comprovada", "circulacao-livre", "balcao-baixo"], collisionZones: ["balcao", "mesa", "arquivo"] },
  reparticao: { zones: ["recepcao", "espera", "guiches", "setores-genericos", "arquivo-fechado", "banheiros", "copa-fechada"], furniture: ["cadeiras", "guiche", "painel-senha-generico", "placas-genericas"], queue: true, attendant: "generico", accessibility: ["soleira-nivelada", "circulacao-livre", "guiche-baixo", "rota-tatil-se-comprovada"], collisionZones: ["guiche", "arquivo", "divisoria"] },
  saude: { zones: ["recepcao", "espera", "triagem-generica", "consultorios-genericos", "banheiros"], furniture: ["cadeiras", "balcao", "maca-generica"], queue: true, attendant: "generico", accessibility: ["circulacao-livre", "balcao-baixo", "banheiro-acessivel-se-comprovado"], collisionZones: ["balcao", "maca", "divisoria"] },
  escola: { zones: ["entrada", "secretaria-generica", "corredor", "salas-genericas", "banheiros", "patio-se-comprovado"], furniture: ["mesas", "cadeiras", "quadro-liso"], queue: false, attendant: "generico", accessibility: ["circulacao-livre", "soleira-nivelada"], collisionZones: ["mesa", "divisoria"] },
  cultura: { zones: ["recepcao", "espera", "sala-exposicao-generica", "banheiros"], furniture: ["banco", "painel-liso", "balcao"], queue: true, attendant: "generico", accessibility: ["circulacao-livre", "balcao-baixo"], collisionZones: ["painel", "balcao"] },
};
export function interiorPlan26(kind: InteriorKind26): InteriorPlan26 {
  return { kind, ...PLANS[kind], presenceEnabled: false, inventedCatalog: false,
    note: "Tipologia genérica dentro da planta real; sem órgão/loja, catálogo, preço, protocolo ou horário inventados." };
}
export interface QueueState26 { nextTicket: number; serving: number; waiting: number; enabled: boolean }
export function initialQueue26(enabled = false): QueueState26 { return { nextTicket: 1, serving: 0, waiting: 0, enabled }; }
export function takeTicket26(q: QueueState26): { queue: QueueState26; ticket: string | null; message: string } {
  if (!q.enabled) return { queue: q, ticket: null, message: "Fila demonstrativa desligada; presença sem aceite não emite senha real." };
  const ticket = `A${String(q.nextTicket).padStart(3, "0")}`;
  return { queue: { ...q, nextTicket: q.nextTicket + 1, waiting: q.waiting + 1 }, ticket, message: `Senha genérica ${ticket} da demonstração local.` };
}
export function callNext26(q: QueueState26): QueueState26 {
  if (!q.enabled || q.waiting <= 0) return q;
  return { ...q, serving: q.serving + 1, waiting: q.waiting - 1 };
}
export function attendantLine26(kind: InteriorKind26, presenceEnabled: boolean): string {
  if (!presenceEnabled) return "Atendente genérico da demonstração local. Este ponto ainda não foi ativado por quem responde por ele.";
  return kind === "reparticao" ? "Atendimento autorizado: siga as orientações oficiais do responsável." : "Atendimento autorizado pelo responsável pelo ponto.";
}
export interface RouteNode26 { id: string; x: number; z: number; name?: string }
export interface RouteEdge26 { a: string; b: string; walk?: boolean; car?: boolean; name?: string }
export interface Route26 { found: boolean; mode: "pe" | "carro"; nodeIds: string[]; distanceM: number; streets: string[]; note: string }
/** Dijkstra só sobre arestas fornecidas; sem aresta, sem rota inventada. */
export function findRoute26(nodes: RouteNode26[], edges: RouteEdge26[], from: string, to: string, mode: "pe" | "carro"): Route26 {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const note = "Rota calculada só sobre vias/nós fornecidos pelo dado; sem linha, horário ou ponto de ônibus inventados.";
  if (!byId.has(from) || !byId.has(to)) return { found: false, mode, nodeIds: [], distanceM: 0, streets: [], note };
  const adj = new Map<string, { to: string; w: number; name?: string }[]>();
  for (const e of edges) {
    if (mode === "pe" ? e.walk === false : e.car === false) continue;
    const a = byId.get(e.a), b = byId.get(e.b); if (!a || !b) continue;
    const w = Math.hypot(a.x - b.x, a.z - b.z);
    (adj.get(e.a) ?? adj.set(e.a, []).get(e.a)!).push({ to: e.b, w, name: e.name });
    (adj.get(e.b) ?? adj.set(e.b, []).get(e.b)!).push({ to: e.a, w, name: e.name });
  }
  const dist = new Map([[from, 0]]), prev = new Map<string, { from: string; name?: string }>(), done = new Set<string>();
  while (true) {
    let cur: string | null = null, best = Infinity;
    for (const [id, d] of dist) if (!done.has(id) && d < best) { best = d; cur = id; }
    if (!cur) break; if (cur === to) break; done.add(cur);
    for (const e of adj.get(cur) ?? []) {
      const nd = best + e.w;
      if (nd < (dist.get(e.to) ?? Infinity)) { dist.set(e.to, nd); prev.set(e.to, { from: cur, name: e.name }); }
    }
  }
  if (!dist.has(to)) return { found: false, mode, nodeIds: [], distanceM: 0, streets: [], note };
  const ids = [to], streets: string[] = []; let cur = to;
  while (cur !== from) { const p = prev.get(cur); if (!p) break; if (p.name && streets[0] !== p.name) streets.unshift(p.name); cur = p.from; ids.unshift(cur); }
  return { found: true, mode, nodeIds: ids, distanceM: Math.round((dist.get(to) ?? 0) * 10) / 10, streets, note };
}
