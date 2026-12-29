/**
 * Refino 39 — interiores públicos/comerciais e atendente/fila
 * ainda mais detalhados; física/colisão refinadas.
 * Tipologia genérica dentro da planta real existente: jornada por
 * zonas com ação do atendente, acessibilidade e folga de colisão
 * declaradas. Presença continua DESATIVADA sem aceite registrado
 * (repartição: autorização oficial) — sem catálogo, preço,
 * protocolo, agendamento, horário ou vínculo inventados; fila e
 * senha só na demonstração local ligada.
 * Núcleo puro: matemática declarada, sem rede/storage.
 */
const clamp = (v: number, a: number, b: number) =>
  Math.min(b, Math.max(a, Number.isFinite(v) ? v : a));

export type InteriorKind39 =
  | "comercio" | "servico" | "reparticao" | "saude" | "escola" | "cultura";

export interface JourneyStep39 {
  zone: string;
  visitor: string;
  attendant: string;
  /** Folga livre mínima do modelo nesta zona (m). */
  clearanceM: number;
  collision: string;
}

export interface InteriorJourney39 {
  kind: InteriorKind39;
  steps: JourneyStep39[];
  accessibility: string[];
  presenceEnabled: false;
  inventedCatalog: false;
  note: string;
}

const JOURNEY39: Record<InteriorKind39, Omit<InteriorJourney39,
  "kind" | "presenceEnabled" | "inventedCatalog" | "note">> = {
  comercio: {
    steps: [
      { zone: "entrada/vitrine genérica", visitor: "entra pela soleira nivelada", attendant: "cumprimenta do balcão, sem oferta inventada", clearanceM: 1.2, collision: "capacho/display sólidos fora do fluxo" },
      { zone: "circulação", visitor: "percorre corredor livre entre gôndolas vazias", attendant: "indica o balcão", clearanceM: 1.2, collision: "gôndola/cesto sólidos, sem prender no canto" },
      { zone: "balcão", visitor: "para na frente do balcão baixo", attendant: "explica que o ponto não está ativado sem aceite", clearanceM: 1.0, collision: "balcão sólido, caixa desligado" },
      { zone: "saída", visitor: "sai pelo mesmo fluxo, sem fila", attendant: "despede sem registrar nada", clearanceM: 1.2, collision: "porta livre, soleira sem degrau" },
    ],
    accessibility: ["soleira nivelada", "corredor ≥1,2 m no modelo", "balcão baixo"],
  },
  servico: {
    steps: [
      { zone: "recepção", visitor: "chega ao balcão baixo", attendant: "recebe e orienta a espera genérica", clearanceM: 1.2, collision: "balcão/cadeiras sólidos" },
      { zone: "espera", visitor: "aguarda sentado (demo)", attendant: "chama só na demonstração local", clearanceM: 1.2, collision: "longarina sólida, circulação livre" },
      { zone: "atendimento", visitor: "senta à mesa genérica", attendant: "não promete serviço/preço sem aceite", clearanceM: 1.0, collision: "mesa/cadeiras sólidas" },
      { zone: "saída", visitor: "retorna pela recepção", attendant: "encerra sem cadastro", clearanceM: 1.2, collision: "fluxo sem cruzamento com a espera" },
    ],
    accessibility: ["balcão baixo", "assento com apoio", "circulação livre"],
  },
  reparticao: {
    steps: [
      { zone: "recepção/triagem genérica", visitor: "entra e lê placas lisas", attendant: "triagem demonstrativa, sem vínculo oficial", clearanceM: 1.4, collision: "balcão/totem desligado sólidos" },
      { zone: "espera", visitor: "aguarda na longarina (senha só na demo)", attendant: "painel genérico chama na demo", clearanceM: 1.4, collision: "longarinas sólidas, corredor livre" },
      { zone: "guichês", visitor: "para no guichê baixo", attendant: "explica que protocolo/agendamento reais exigem autorização", clearanceM: 1.0, collision: "guichê/vidro genérico sólidos" },
      { zone: "setor genérico", visitor: "só observa da divisória", attendant: "não acessa sistema nem dado pessoal", clearanceM: 1.2, collision: "divisória/arquivo fechado sólidos" },
      { zone: "saída", visitor: "sai pela recepção", attendant: "nada é registrado", clearanceM: 1.4, collision: "soleira nivelada" },
    ],
    accessibility: ["soleira nivelada", "guichê baixo", "circulação ≥1,4 m no modelo", "rota tátil só se comprovada no dado"],
  },
  saude: {
    steps: [
      { zone: "recepção", visitor: "chega ao balcão baixo", attendant: "recepção demonstrativa, sem triagem clínica", clearanceM: 1.5, collision: "balcão sólido, cadeira de rodas parada fora do fluxo" },
      { zone: "espera", visitor: "aguarda espaçado (demo)", attendant: "chama só na demonstração local", clearanceM: 1.5, collision: "longarinas sólidas" },
      { zone: "triagem genérica", visitor: "observa biombo/maca genéricos", attendant: "sem orientação clínica", clearanceM: 1.2, collision: "biombo/maca sólidos" },
      { zone: "saída", visitor: "retorna pela recepção", attendant: "nada é registrado", clearanceM: 1.5, collision: "circulação larga livre" },
    ],
    accessibility: ["circulação larga", "balcão baixo", "espera com assento"],
  },
  escola: {
    steps: [
      { zone: "entrada/secretaria genérica", visitor: "para no balcão da secretaria", attendant: "secretaria demonstrativa, sem matrícula", clearanceM: 1.2, collision: "balcão/quadro liso sólidos" },
      { zone: "corredor", visitor: "percorre corredor livre", attendant: "indica salas genéricas", clearanceM: 1.4, collision: "bebedouro/banco sólidos fora do eixo" },
      { zone: "sala genérica", visitor: "observa carteiras vazias", attendant: "sem turma/horário reais", clearanceM: 1.0, collision: "carteiras sólidas, fileiras com passagem" },
      { zone: "saída", visitor: "volta pela secretaria", attendant: "nada é registrado", clearanceM: 1.2, collision: "soleira nivelada" },
    ],
    accessibility: ["soleira nivelada", "circulação livre", "banco de descanso"],
  },
  cultura: {
    steps: [
      { zone: "recepção", visitor: "chega ao balcão baixo", attendant: "recepção demonstrativa, sem ingresso", clearanceM: 1.2, collision: "balcão/banco sólidos" },
      { zone: "exposição genérica", visitor: "circula entre painéis lisos", attendant: "não afirma obra/horário reais", clearanceM: 1.4, collision: "painéis/vitrine vazia sólidos" },
      { zone: "sala multiuso", visitor: "observa cadeiras empilhadas", attendant: "sem programação inventada", clearanceM: 1.2, collision: "pilha/mesa sólidas" },
      { zone: "saída", visitor: "completa o fluxo circular", attendant: "nada é registrado", clearanceM: 1.2, collision: "fluxo sem beco" },
    ],
    accessibility: ["circulação livre", "balcão baixo", "banco de descanso"],
  },
};

export function interiorJourney39(kind: InteriorKind39): InteriorJourney39 {
  return {
    kind, ...JOURNEY39[kind],
    presenceEnabled: false, inventedCatalog: false,
    note: "Jornada genérica declarada dentro da planta real; " +
      "ativar exige aceite + conteúdo conferido (repartição: " +
      "autorização oficial). Sem marca/catálogo/preço/protocolo.",
  };
}

/**
 * Fila encenada com espaçamento físico: posições atrás do balcão
 * a cada 0,85 m, teto declarado; desligada = ninguém, sem senha.
 */
export function queuePositions39(args: {
  demoEnabled: boolean; waiting: number; maxVisible?: number;
}): { positionsM: number[]; spacingM: number; note: string } {
  const spacingM = 0.85;
  if (!args.demoEnabled) {
    return {
      positionsM: [], spacingM,
      note: "Demonstração desligada: fila vazia, nenhuma senha.",
    };
  }
  const n = Math.min(
    Math.max(0, Math.floor(args.waiting)),
    clamp(args.maxVisible ?? 8, 0, 12));
  return {
    positionsM: Array.from({ length: n },
      (_, i) => Math.round((1.1 + i * spacingM) * 100) / 100),
    spacingM,
    note: "Fila só encenada na demo local, espaçamento físico " +
      "declarado; nada registrado/enviado.",
  };
}

/**
 * Anti-túnel: subpassos para o deslocamento por subpasso nunca
 * passar de metade do raio do agente (parede fina não é atravessada
 * nem a 50 km/h com dt grande de aparelho lento).
 */
export function sweptSteps39(args: {
  speedMps: number; dtS: number; radiusM: number;
}): { steps: number; stepM: number; note: string } {
  const move = Math.abs(args.speedMps) * clamp(args.dtS, 0, 0.25);
  const maxStep = Math.max(0.05, Math.abs(args.radiusM) / 2);
  const steps = Math.min(64, Math.max(1, Math.ceil(move / maxStep)));
  return {
    steps,
    stepM: Math.round((move / steps) * 1000) / 1000,
    note: "Varredura em subpassos ≤ raio/2: sem túnel em parede/" +
      "móvel fino, custo teto declarado de 64 subpassos.",
  };
}

/** Distância de parada por atrito declarado (v²/2μg). */
export function stoppingDistance39(args: {
  speedKmh: number; friction01: number;
}): { distanceM: number; note: string } {
  const v = Math.abs(args.speedKmh) / 3.6;
  const mu = clamp(args.friction01, 0.05, 1.2);
  return {
    distanceM: Math.round((v * v / (2 * mu * 9.81)) * 100) / 100,
    note: "Frenagem pelo atrito da superfície (molhado para " +
      "mais longe); número declarado, não medição de aparelho.",
  };
}

/** Folga de porta/soleira: passa sem raspar nem prender. */
export function doorClearance39(args: {
  doorWidthM: number; agentRadiusM: number;
}): { clear: boolean; marginM: number; note: string } {
  const margin = args.doorWidthM / 2 - Math.abs(args.agentRadiusM);
  return {
    clear: margin >= 0.08,
    marginM: Math.round(margin * 100) / 100,
    note: margin >= 0.08
      ? "Porta com margem p/ avatar passar sem raspar/prender."
      : "Porta estreita demais p/ o raio do agente: não forçar.",
  };
}
