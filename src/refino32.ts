/**
 * Refino 32 — vida urbana por horário/clima SIMULADOS e interiores
 * mais detalhados. Densidade é curva declarada de jogo (não é
 * contagem real de pessoas/carros, horário de funcionamento nem
 * fila real). Presença continua desativada sem aceite: comércio/
 * repartição genéricos, sem catálogo, preço, protocolo ou vínculo.
 */
export type UrbanKind32 =
  | "comercio" | "servico" | "reparticao" | "saude" | "escola" | "cultura";
export type WeatherKind32 = "sol" | "nublado" | "chuva-fraca" | "chuva-forte" | "vento";
const clamp = (v: number, a: number, b: number) =>
  Math.min(b, Math.max(a, Number.isFinite(v) ? v : a));
const round2 = (v: number) => Math.round(v * 100) / 100;

/** Curva declarada 0..1 por hora (simulação, não medição). */
export function hourDensity32(hour: number): {
  pedestrian01: number; traffic01: number; label: string;
} {
  const h = ((hour % 24) + 24) % 24;
  // Picos declarados: manhã 7–9, almoço 11–14, tarde 17–19.
  const peak = (center: number, width: number, amp: number) => {
    let d = Math.abs(h - center); d = Math.min(d, 24 - d);
    return amp * Math.exp(-(d * d) / (2 * width * width));
  };
  const ped = clamp(0.08 + peak(8, 1.6, 0.55) + peak(12.5, 1.8, 0.62) +
    peak(18, 1.7, 0.58) + peak(20.5, 1.4, 0.25), 0.05, 1);
  const traf = clamp(0.06 + peak(7.8, 1.3, 0.78) + peak(12.3, 1.6, 0.5) +
    peak(18, 1.4, 0.85) + peak(21, 1.6, 0.22), 0.04, 1);
  const label = h < 5 ? "madrugada (simulação)"
    : h < 7 ? "amanhecer (simulação)"
    : h < 10 ? "manhã (simulação)"
    : h < 14 ? "meio-dia (simulação)"
    : h < 17 ? "tarde (simulação)"
    : h < 20 ? "fim de tarde (simulação)"
    : h < 23 ? "noite (simulação)" : "madrugada (simulação)";
  return { pedestrian01: round2(ped), traffic01: round2(traf), label };
}

export interface UrbanLife32 {
  hourLabel: string; pedestrianScale: number; trafficScale: number;
  queuePressure01: number; shelterSeek01: number;
  suggestedCaps: { maxCars: number; maxPeds: number };
  simulated: true; note: string;
}
/**
 * Escala agentes dentro do teto da cena (Refino 20): chuva forte
 * esvazia calçada e concentra gente sob marquise/abrigos genéricos;
 * nunca ultrapassa o teto nem afirma movimento real da rua.
 */
export function urbanLife32(input: {
  hour: number; weather: WeatherKind32;
  budgetCars: number; budgetPeds: number; interior?: boolean;
}): UrbanLife32 {
  const density = hourDensity32(input.hour);
  const rain = input.weather === "chuva-forte" ? 1
    : input.weather === "chuva-fraca" ? 0.5 : 0;
  const wind = input.weather === "vento" ? 0.35 : 0;
  const pedScale = clamp(density.pedestrian01 *
    (1 - 0.55 * rain - 0.12 * wind), 0.03, 1);
  const trafScale = clamp(density.traffic01 *
    (1 - 0.18 * rain), 0.03, 1);
  const interiorFactor = input.interior ? 0.45 : 1;
  return {
    hourLabel: density.label,
    pedestrianScale: round2(pedScale),
    trafficScale: round2(trafScale),
    queuePressure01: round2(clamp(
      density.pedestrian01 * (0.55 + 0.3 * rain), 0, 1)),
    shelterSeek01: round2(clamp(rain * 0.85 + wind * 0.3, 0, 1)),
    suggestedCaps: {
      maxCars: Math.max(0, Math.min(
        Math.round(input.budgetCars),
        Math.round(input.budgetCars * trafScale * interiorFactor) +
          (trafScale > 0.1 ? 2 : 0))),
      maxPeds: Math.max(0, Math.min(
        Math.round(input.budgetPeds),
        Math.round(input.budgetPeds * pedScale * interiorFactor) +
          (pedScale > 0.1 ? 3 : 0))),
    },
    simulated: true,
    note: "Densidade simulada por horário/clima declarados; " +
      "não é contagem real nem horário de funcionamento.",
  };
}

/** Fila genérica coerente com a pressão simulada (só demonstração). */
export function queueScene32(input: {
  kind: UrbanKind32; hour: number; weather: WeatherKind32;
  demoEnabled: boolean; waiting: number; serving: number;
}): {
  visiblePeople: number; posture: string; attendantLine: string;
  ticketIssued: false; presenceEnabled: false; note: string;
} {
  const life = urbanLife32({
    hour: input.hour, weather: input.weather,
    budgetCars: 0, budgetPeds: 0, interior: true,
  });
  const base = input.kind === "escola" ? 2
    : input.kind === "cultura" ? 3 : 6;
  const visible = input.demoEnabled
    ? Math.min(14, Math.max(0, Math.round(input.waiting)) +
        Math.round(base * life.queuePressure01))
    : 0;
  return {
    visiblePeople: visible,
    posture: !input.demoEnabled
      ? "sem fila: demonstração desligada"
      : visible === 0 ? "espera vazia na demonstração"
      : visible <= 4 ? "espera curta, pessoas sentadas (demo)"
      : "espera cheia, parte em pé junto ao balcão (demo)",
    attendantLine: !input.demoEnabled
      ? "Ponto não ativado: sem aceite, não há fila nem atendimento real."
      : input.serving > 0
        ? `Demonstração local: chamando a senha genérica atual; ` +
          `${Math.max(0, input.waiting)} aguardando na demo.`
        : "Demonstração local: pegue a senha genérica para ensaiar o fluxo.",
    ticketIssued: false, presenceEnabled: false,
    note: "Fila é encenação local declarada; nenhuma senha real, " +
      "protocolo, agendamento ou vínculo oficial.",
  };
}

export interface InteriorDetail32 {
  kind: UrbanKind32;
  zones: { name: string; furniture: string[]; collision: boolean }[];
  wayfinding: string[]; accessibility: string[];
  lighting: string; attendantPost: string;
  presenceEnabled: false; inventedCatalog: false; note: string;
}
const DETAIL32: Record<UrbanKind32, Omit<InteriorDetail32,
  "kind" | "presenceEnabled" | "inventedCatalog" | "note">> = {
  comercio: {
    zones: [
      { name: "entrada/vitrine genérica", furniture: ["capacho", "display liso sem produto"], collision: true },
      { name: "circulação", furniture: ["gôndola genérica vazia", "cesto empilhado"], collision: true },
      { name: "balcão", furniture: ["balcão", "caixa genérico desligado", "banqueta"], collision: true },
      { name: "apoio", furniture: ["prateleira vazia", "porta de serviço"], collision: true },
    ],
    wayfinding: ["placa lisa de entrada", "seta genérica p/ balcão"],
    accessibility: ["soleira nivelada", "corredor livre ≥1,2 m no modelo", "balcão baixo"],
    lighting: "luz fria de teto + vitrine (simulação)",
    attendantPost: "atrás do balcão, de frente p/ entrada",
  },
  servico: {
    zones: [
      { name: "recepção", furniture: ["balcão baixo", "cadeiras de espera"], collision: true },
      { name: "espera", furniture: ["longarina", "mesa lateral", "painel liso"], collision: true },
      { name: "atendimento", furniture: ["mesa", "duas cadeiras", "armário fechado"], collision: true },
      { name: "apoio", furniture: ["copa genérica", "banheiro sinalizado"], collision: true },
    ],
    wayfinding: ["placa lisa recepção", "senha genérica só na demo"],
    accessibility: ["circulação livre", "balcão baixo", "assento com apoio"],
    lighting: "luz neutra de teto (simulação)",
    attendantPost: "na recepção, visível da porta",
  },
  reparticao: {
    zones: [
      { name: "recepção/triagem genérica", furniture: ["balcão", "totem liso desligado"], collision: true },
      { name: "espera", furniture: ["longarinas", "painel de senha genérico"], collision: true },
      { name: "guichês", furniture: ["guichê com vidro genérico", "cadeira do atendente"], collision: true },
      { name: "setor genérico", furniture: ["mesas", "arquivo fechado", "divisória"], collision: true },
      { name: "apoio", furniture: ["copa", "banheiro acessível sinalizado"], collision: true },
    ],
    wayfinding: ["placas lisas por zona", "fluxo recepção→espera→guichê"],
    accessibility: ["soleira nivelada", "guichê baixo", "circulação livre", "rota tátil só se comprovada no dado"],
    lighting: "luz fria uniforme (simulação)",
    attendantPost: "no guichê, sem vínculo oficial",
  },
  saude: {
    zones: [
      { name: "recepção", furniture: ["balcão baixo", "cadeira de rodas genérica parada"], collision: true },
      { name: "espera", furniture: ["longarinas espaçadas", "dispenser liso"], collision: true },
      { name: "triagem genérica", furniture: ["mesa", "biombo", "maca genérica"], collision: true },
      { name: "sala genérica", furniture: ["maca", "armário fechado", "pia"], collision: true },
    ],
    wayfinding: ["placa lisa recepção", "seta genérica p/ espera"],
    accessibility: ["circulação livre larga", "balcão baixo", "espera com assento"],
    lighting: "luz clara de teto (simulação)",
    attendantPost: "na recepção, sem orientação clínica",
  },
  escola: {
    zones: [
      { name: "entrada/secretaria genérica", furniture: ["balcão", "quadro liso de avisos"], collision: true },
      { name: "corredor", furniture: ["bebedouro genérico", "banco"], collision: true },
      { name: "sala genérica", furniture: ["carteiras vazias", "quadro liso", "mesa do professor"], collision: true },
      { name: "apoio", furniture: ["biblioteca genérica", "banheiro sinalizado"], collision: true },
    ],
    wayfinding: ["placa lisa secretaria", "seta genérica p/ salas"],
    accessibility: ["soleira nivelada", "circulação livre"],
    lighting: "luz natural simulada + teto",
    attendantPost: "na secretaria genérica, sem matrícula",
  },
  cultura: {
    zones: [
      { name: "recepção", furniture: ["balcão baixo", "banco"], collision: true },
      { name: "exposição genérica", furniture: ["painéis lisos", "vitrine vazia", "banco central"], collision: true },
      { name: "sala multiuso", furniture: ["cadeiras empilhadas", "mesa"], collision: true },
      { name: "apoio", furniture: ["depósito fechado", "banheiro sinalizado"], collision: true },
    ],
    wayfinding: ["placa lisa recepção", "fluxo circular de visita demo"],
    accessibility: ["circulação livre", "balcão baixo", "banco de descanso"],
    lighting: "foco simulado nos painéis lisos",
    attendantPost: "na recepção, sem ingresso/horário real",
  },
};
export function interiorDetail32(kind: UrbanKind32): InteriorDetail32 {
  return {
    kind, ...DETAIL32[kind],
    presenceEnabled: false, inventedCatalog: false,
    note: "Tipologia genérica dentro da planta real existente; " +
      "ativar exige aceite + conteúdo conferido (repartição: " +
      "autorização oficial). Sem marca, catálogo ou preço.",
  };
}
