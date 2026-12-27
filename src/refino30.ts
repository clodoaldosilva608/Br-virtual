/**
 * Refino 30 — baseline de regressão estrutural/visual sintética e
 * checklist de prova A56/desktop com medidor FPS.
 *
 * Baseline aqui é assinatura determinística de uma descrição
 * declarada da cena (contagens, draws, triângulos, rótulos e HUD
 * do Refino 24), não screenshot nem baseline de pixel real. Ela
 * detecta deriva estrutural; prova visual continua sendo preview
 * + aparelho do dono. Nenhum FPS/heap é inventado: o checklist
 * pede a leitura do medidor do Refino 18 e deixa os campos
 * vazios até alguém medir no aparelho.
 */

import {
  compareSnapshots24, createSnapshot24, evaluateScene24, layoutHud24,
  type Comparison24, type SceneEvaluation24, type SnapshotInput24,
} from "./refino24";

export interface BaselineCase30 {
  id: string;
  title: string;
  input: SnapshotInput24;
  expectedSignature: string;
  purpose: string;
}

const labels30 = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, index) => ({
    id: `${prefix}-${index + 1}`,
    text: `${prefix} ${index + 1}`,
    priority: count - index,
  }));

const hud30 = (
  width: number,
  height: number,
  device: "touch" | "desktop",
) => layoutHud24({ width, height }, device).rects;

/**
 * Casos sintéticos declarados. Os números são tetos/ordens de
 * grandeza de projeto p/ regressão, não medição de aparelho.
 */
export const BASELINE_CASES30: BaselineCase30[] = [
  {
    id: "spawn-pe-a56",
    title: "Spawn a pé (toque, equilibrado)",
    purpose: "Avatar/carro/HUD do nascimento sem deriva estrutural.",
    expectedSignature: "59c1ac08b4c38ad9",
    input: {
      scene: "pe", step: 1, device: "touch",
      viewport: { width: 390, height: 844 },
      counts: { pois: 524, landmarks: 21, lifeCars: 25, lifePeds: 36 },
      draws: 620, triangles: 1_550_000,
      labels: labels30("bairro", 11),
      hudRects: hud30(390, 844, "touch"),
      syntheticOps: { streaming: 10000, labels: 3000 },
    },
  },
  {
    id: "carro-interior-a56",
    title: "Carro câmera interior (toque, equilibrado)",
    purpose: "Cluster/volante/mãos/HUD do carro sem invasão nova.",
    expectedSignature: "e1f5e75e4b3652c1",
    input: {
      scene: "carro", step: 1, device: "touch",
      viewport: { width: 390, height: 844 },
      counts: { pois: 524, landmarks: 21, lifeCars: 25, lifePeds: 32 },
      draws: 640, triangles: 1_650_000,
      labels: labels30("rua", 10),
      hudRects: hud30(390, 844, "touch"),
      syntheticOps: { streaming: 14000, physics: 6000 },
    },
  },
  {
    id: "chuva-forte-carro-a56",
    title: "Chuva forte simulada no carro (toque)",
    purpose: "Refino 28 soma no máximo 3 draws ao caso do carro.",
    expectedSignature: "76a10e3de2a0cc61",
    input: {
      scene: "carro", step: 1, device: "touch",
      viewport: { width: 390, height: 844 },
      counts: {
        pois: 524, landmarks: 21, lifeCars: 25, lifePeds: 32,
        rainStreaks: 1722, splashes: 360, puddles: 96,
      },
      draws: 643, triangles: 1_662_000,
      labels: labels30("rua", 10),
      hudRects: hud30(390, 844, "touch"),
      syntheticOps: { streaming: 14000, physics: 6000, weather: 2400 },
    },
  },
  {
    id: "aerea-mapa-inteiro-a56",
    title: "Vista aérea mapa inteiro (toque)",
    purpose: "Rótulos por zoom e barra aérea sem estourar orçamento.",
    expectedSignature: "ffc445b3d6877551",
    input: {
      scene: "aerea", step: 1, device: "touch",
      viewport: { width: 390, height: 844 },
      counts: { pois: 524, landmarks: 21, lifeCars: 10, lifePeds: 16 },
      draws: 500, triangles: 1_350_000,
      labels: labels30("marco", 7),
      hudRects: hud30(390, 844, "touch"),
      syntheticOps: { streaming: 7000, labels: 3000 },
    },
  },
  {
    id: "interior-publico-a56",
    title: "Interior público genérico (toque)",
    purpose: "Interior/fila/atendente sem custo de rua vazando.",
    expectedSignature: "e24733eae2371f19",
    input: {
      scene: "interior", step: 1, device: "touch",
      viewport: { width: 390, height: 844 },
      counts: { pois: 524, landmarks: 21, lifeCars: 8, lifePeds: 13 },
      draws: 280, triangles: 620_000,
      labels: labels30("setor", 5),
      hudRects: hud30(390, 844, "touch"),
      syntheticOps: { interior: 5000, queue: 200 },
    },
  },
  {
    id: "spawn-pe-desktop",
    title: "Spawn a pé (desktop, alto)",
    purpose: "Desktop 1920×959 sem corte de painel/atalhos.",
    expectedSignature: "369ba44f0121c1cd",
    input: {
      scene: "pe", step: 0, device: "desktop",
      viewport: { width: 1920, height: 959 },
      counts: { pois: 524, landmarks: 21, lifeCars: 30, lifePeds: 44 },
      draws: 760, triangles: 2_100_000,
      labels: labels30("bairro", 13),
      hudRects: hud30(1920, 959, "desktop"),
      syntheticOps: { streaming: 18000, labels: 6000 },
    },
  },
  {
    id: "rota-eixo-a56",
    title: "Rota desenhada no eixo (toque)",
    purpose: "Refino 29 soma linha/marcadores sem deriva grande.",
    expectedSignature: "c3432159717e094e",
    input: {
      scene: "pe", step: 1, device: "touch",
      viewport: { width: 390, height: 844 },
      counts: {
        pois: 524, landmarks: 21, lifeCars: 25, lifePeds: 36,
        routeNodes: 11745, routeEdges: 13295,
      },
      draws: 623, triangles: 1_556_000,
      labels: labels30("bairro", 11),
      hudRects: hud30(390, 844, "touch"),
      syntheticOps: { streaming: 12000, labels: 4000, route: 9000 },
    },
  },
];

export interface BaselineEvaluation30 {
  id: string;
  title: string;
  signature: string;
  expectedSignature: string;
  signatureMatches: boolean;
  evaluation: SceneEvaluation24;
  status: "pass" | "warn" | "fail";
  note: string;
}

export function evaluateBaseline30(
  baselineCase: BaselineCase30,
): BaselineEvaluation30 {
  const snapshot = createSnapshot24(baselineCase.input);
  const evaluation = evaluateScene24(baselineCase.input);
  const signatureMatches =
    snapshot.signatures.total === baselineCase.expectedSignature;
  return {
    id: baselineCase.id,
    title: baselineCase.title,
    signature: snapshot.signatures.total,
    expectedSignature: baselineCase.expectedSignature,
    signatureMatches,
    evaluation,
    status: !signatureMatches ? "fail" : evaluation.status,
    note: "Baseline estrutural sintética; não é screenshot nem FPS de aparelho.",
  };
}

export function evaluateAllBaselines30(): BaselineEvaluation30[] {
  return BASELINE_CASES30.map(evaluateBaseline30);
}

/** Compara uma cena atual declarada com o baseline mais próximo. */
export function compareToBaseline30(
  caseId: string,
  current: SnapshotInput24,
): Comparison24 | null {
  const baselineCase = BASELINE_CASES30.find((item) => item.id === caseId);
  if (!baselineCase) return null;
  return compareSnapshots24(baselineCase.input, current, {
    // Cena real varia com streaming/foco: tolerância larga p/
    // sinalizar deriva grande, sem fingir igualdade de pixel.
    drawsAbs: 140, drawsPct: 22,
    trianglesAbs: 450_000, trianglesPct: 28,
    countsAbs: 12, countsPct: 35,
    labelCountAbs: 6, hudRectPx: 24,
    syntheticOpsPct: 60,
    labelSetChange: "warn", hudSetChange: "warn",
    contextMismatch: "warn",
  });
}

export type ProofDevice30 = "a56" | "desktop";
export interface ProofChecklistItem30 {
  id: string;
  device: ProofDevice30 | "ambos";
  scene: string;
  action: string;
  evidence: string;
  passCriteria: string;
}

export const PROOF_CHECKLIST30: ProofChecklistItem30[] = [
  {
    id: "boot-spawn", device: "ambos", scene: "spawn a pé",
    action: "Abrir o preview, esperar jogável e ligar o Medidor FPS no painel (ou ?fps=1).",
    evidence: "Screenshot do spawn + leitura FPS médio/1% low da pill após ~10 s parado.",
    passCriteria: "Avatar com pés no chão, carro alcançável, HUD sem corte/sobreposição.",
  },
  {
    id: "andar-correr-pular", device: "ambos", scene: "a pé",
    action: "Andar, correr, pular, girar câmera e trocar câmeras (perto/ombro/1ª pessoa/longe).",
    evidence: "Screenshot em 1ª pessoa e ombro + FPS da cena a pé.",
    passCriteria: "Sem deslize óbvio, sem clipping de parede, sombra de contato presente.",
  },
  {
    id: "carro-exterior-interior", device: "ambos", scene: "carro",
    action: "Entrar no carro, alternar externa/interior/capô, acelerar, frear/ré e sair.",
    evidence: "Screenshots externa/interior + FPS da cena carro.",
    passCriteria: "Acelerar inteiro, cluster/volante/mãos legíveis, saída segura sem prender.",
  },
  {
    id: "chuva-vento", device: "ambos", scene: "clima simulado",
    action: "Selecionar Chuva forte e Vento costeiro; olhar rua, poças e vidro na câmera interior; ligar Som.",
    evidence: "Screenshots rua molhada/interior + FPS; anotar se chuva/telhado soam sem estourar.",
    passCriteria: "Chuva/poça/vidro visíveis sem bloquear visão; interior seco; aviso de simulação legível.",
  },
  {
    id: "aerea-atalhos", device: "ambos", scene: "vista aérea",
    action: "Abrir Vista aérea/Mapa inteiro e usar atalhos Encruzilhada, Campo Grande, Arruda e Aflitos.",
    evidence: "Screenshot mapa inteiro + um atalho + FPS da vista aérea.",
    passCriteria: "Sem placa branca/slab, rótulos legíveis sem sobrepor HUD, pouso em rua/calçada.",
  },
  {
    id: "rota-pe-carro", device: "ambos", scene: "rota",
    action: "Calcular rota a pé e de carro entre dois pontos reais; limpar e recalcular.",
    evidence: "Screenshot da linha/marcadores + texto distância/tempo/ruas.",
    passCriteria: "Linha segue vias, tempo rotulado estimativa, sem ônibus inventado.",
  },
  {
    id: "interior-fila", device: "ambos", scene: "interior público/comércio",
    action: "Entrar num ponto, abrir painel, ligar demonstração local, pegar senha/chamar/concluir e sair.",
    evidence: "Screenshot interior/painel + FPS da cena interior.",
    passCriteria: "Circulação livre, fila só demo, presença desativada sem aceite, saída segura.",
  },
  {
    id: "noite-horario", device: "ambos", scene: "ciclo de luz",
    action: "Fixar Noite 21:00 e voltar para Manhã 10:00/Automático.",
    evidence: "Screenshots noite/manhã no mesmo lugar.",
    passCriteria: "Transição sem salto brusco, rua legível à noite, janelas/postes sem disco duro.",
  },
  {
    id: "busca-painel", device: "ambos", scene: "HUD",
    action: "Buscar lugar com/sem acento, abrir/fechar painel e rolar até Como jogar/minimapa.",
    evidence: "Screenshot painel aberto e busca com sugestões.",
    passCriteria: "Nada cortado fora da margem; Enter resolve ou avisa; rolagem indicada.",
  },
  {
    id: "a56-retrato-paisagem", device: "a56", scene: "celular",
    action: "Testar retrato e paisagem no A56, incluindo pedais/direção e joystick.",
    evidence: "Screenshots retrato/paisagem no carro e a pé + FPS por cena.",
    passCriteria: "Controles inteiros sem sobreposição; toolbar externa não esconde botão do app.",
  },
  {
    id: "desktop-janela", device: "desktop", scene: "desktop",
    action: "Testar 1920×959 e janela estreita, teclado/mouse e roda de zoom.",
    evidence: "Screenshots desktop largo/estreito + FPS por cena.",
    passCriteria: "Painel/minimapa/atalhos sem corte; botão diz a ação; sem banner persistente.",
  },
  {
    id: "qualidade-governador", device: "ambos", scene: "desempenho",
    action: "Deixar Qualidade Automática por ~1 min andando/dirigindo; anotar degrau e pressão se exibidos.",
    evidence: "Leituras FPS médio, ms/quadro, pior janela e 1% low por cena; heap só se a pill mostrar.",
    passCriteria: "Sem travamento longo; governador não oscila a cada poucos segundos.",
  },
];

export function proofChecklist30(
  device: ProofDevice30,
): ProofChecklistItem30[] {
  return PROOF_CHECKLIST30.filter(
    (item) => item.device === "ambos" || item.device === device);
}

export interface ProofReportTemplate30 {
  device: ProofDevice30;
  previewUrl: null;
  commit: null;
  measuredAt: null;
  fps: {
    pe: null; carro: null; aerea: null; interior: null;
    onePercentLow: null; heapMb: null;
  };
  items: { id: string; status: "pendente"; evidence: null }[];
  note: string;
}

/** Modelo vazio: campo nulo até medição real no aparelho. */
export function proofReportTemplate30(
  device: ProofDevice30,
): ProofReportTemplate30 {
  return {
    device,
    previewUrl: null,
    commit: null,
    measuredAt: null,
    fps: {
      pe: null, carro: null, aerea: null, interior: null,
      onePercentLow: null, heapMb: null,
    },
    items: proofChecklist30(device).map((item) => ({
      id: item.id, status: "pendente" as const, evidence: null,
    })),
    note: "Preencher só com leitura do Medidor FPS e screenshots " +
      "do aparelho; não estimar FPS/heap.",
  };
}

export function formatProofChecklist30(device: ProofDevice30): string {
  const title = device === "a56"
    ? "Checklist de prova — A56 (preview + Medidor FPS)"
    : "Checklist de prova — Desktop (preview + Medidor FPS)";
  const lines = proofChecklist30(device).map((item, index) =>
    `${index + 1}. [${item.scene}] ${item.action}\n` +
    `   Evidência: ${item.evidence}\n` +
    `   Passa se: ${item.passCriteria}`);
  return `${title}\n${lines.join("\n")}\n` +
    "FPS/heap: só valores lidos na pill do medidor; sem leitura, deixar vazio.";
}
