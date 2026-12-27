/**
 * Refino 21 — preparação de presença comercial/serviço (modelo local).
 *
 * Escada de estados do digital twin, apenas como MODELO:
 *   mapeado    — ponto existe no dado do mapa (POI/planta);
 *   presenca   — interior/balcão/atendente genéricos no mundo;
 *   conectado  — aceite registrado E integração autorizada;
 *   experiencia— conectado E conteúdo/fluxo fornecido pelo
 *                responsável (catálogo/serviços/fluxo autorizado).
 *
 * Pré-condição dura: sem aceite registrado de quem responde pelo
 * lugar, NENHUMA transição alcança conectado/experiência, e
 * integração/conteúdo nem são aceitos pelo modelo. A demonstração
 * local (painel mínimo, desligada por padrão) é uma flag separada:
 * ligar a demo NÃO é aceite, NÃO conecta, NÃO usa rede, NÃO grava
 * dado e NÃO cria catálogo/preço/pedido/protocolo/agendamento.
 * Nenhuma loja/órgão/marca/horário/integração real é inventada aqui.
 */
import type { Presence, PresenceKind } from "./urban-core";

export type PresenceStage21 =
  | "mapeado" | "presenca" | "conectado" | "experiencia";

export const PRESENCE_STAGES21: readonly {
  id: PresenceStage21; label: string; description: string;
}[] = [
  { id: "mapeado", label: "Mapeado",
    description: "Ponto presente no dado do mapa." },
  { id: "presenca", label: "Presença",
    description: "Interior, balcão e atendente genéricos." },
  { id: "conectado", label: "Conectado",
    description: "Só com aceite registrado e integração autorizada." },
  { id: "experiencia", label: "Experiência",
    description: "Só com conteúdo/fluxo fornecido pelo responsável." },
];

export const REFINO21_CAPS = {
  /** Painel/modelo não desenham nada no 3D. */
  draws: 0,
  /** Demo local não faz nenhuma requisição. */
  networkRequests: 0,
  /** Nada é persistido (sem storage, sem cadastro). */
  storedRecords: 0,
  /** Aceite + integração + conteúdo: as três travas duras. */
  maxMissing: 3,
  /** Alvo de toque mínimo do painel (A56). */
  touchTargetPx: 48,
} as const;

export interface Presence21 {
  kind: PresenceKind;
  /** Interior/balcão genérico existe neste ponto. */
  hasPresencePoint: boolean;
  /** Aceite de quem responde pelo lugar, registrado fora da demo. */
  consentRecorded: boolean;
  /** Integração/canal autorizado pelo responsável (fora da demo). */
  integrationAuthorized: boolean;
  /** Catálogo/serviços/fluxo fornecidos pelo responsável. */
  contentProvided: boolean;
  suspended: boolean;
  /** Demonstração local p/ teste: separada de tudo acima. */
  localDemoEnabled: boolean;
}

export function initialPresence21(
  kind: PresenceKind,
  hasPresencePoint = false,
): Presence21 {
  return {
    kind, hasPresencePoint,
    consentRecorded: false, integrationAuthorized: false,
    contentProvided: false, suspended: false,
    localDemoEnabled: false,
  };
}

/**
 * Adapta a presença legada (Refino 16/19) sem promover nada:
 * aceite/catálogo legados não viram "conectado" sem integração
 * autorizada registrada no modelo novo.
 */
export function presence21FromLegacy(
  legacy: Presence,
  hasPresencePoint: boolean,
): Presence21 {
  return {
    ...initialPresence21(legacy.kind, hasPresencePoint),
    consentRecorded: legacy.consentRecorded,
    contentProvided: legacy.catalogProvided,
    suspended: legacy.state === "suspenso",
  };
}

export function presenceStage21(p: Presence21): PresenceStage21 {
  if (!p.suspended && p.consentRecorded && p.integrationAuthorized) {
    return p.contentProvided ? "experiencia" : "conectado";
  }
  return p.hasPresencePoint ? "presenca" : "mapeado";
}

export type PresenceAction21 =
  | { type: "ligar-demo-local" }
  | { type: "desligar-demo-local" }
  | { type: "registrar-aceite"; evidenceRef: string }
  | { type: "autorizar-integracao"; evidenceRef: string }
  | { type: "fornecer-conteudo"; evidenceRef: string }
  | { type: "suspender" }
  | { type: "reativar" }
  | { type: "revogar-aceite" };

export interface PresenceTransition21 {
  presence: Presence21;
  accepted: boolean;
  reason: string;
}

const hasEvidence = (ref: string): boolean =>
  typeof ref === "string" && ref.trim().length >= 4;

/**
 * Transições com trava dura. `evidenceRef` é a referência do
 * registro externo (aceite/autorização/conteúdo conferidos fora
 * deste modelo); ela NÃO é guardada — só o fato booleano fica.
 * O painel de demonstração nunca chama as ações de aceite.
 */
export function transitionPresence21(
  p: Presence21,
  action: PresenceAction21,
): PresenceTransition21 {
  const refuse = (reason: string): PresenceTransition21 =>
    ({ presence: p, accepted: false, reason });
  const accept = (presence: Presence21, reason: string):
    PresenceTransition21 => ({ presence, accepted: true, reason });
  switch (action.type) {
    case "ligar-demo-local":
      return accept({ ...p, localDemoEnabled: true },
        "Demonstração local ligada: não é aceite nem conexão.");
    case "desligar-demo-local":
      return accept({ ...p, localDemoEnabled: false },
        "Demonstração local desligada.");
    case "registrar-aceite":
      if (!hasEvidence(action.evidenceRef)) {
        return refuse("Aceite exige registro externo referenciado.");
      }
      return accept(
        { ...p, consentRecorded: true, suspended: false },
        "Aceite registrado (referência externa, não guardada aqui).");
    case "autorizar-integracao":
      if (!p.consentRecorded) {
        return refuse("Integração recusada: falta o aceite registrado.");
      }
      if (!hasEvidence(action.evidenceRef)) {
        return refuse("Integração exige autorização externa referenciada.");
      }
      return accept({ ...p, integrationAuthorized: true },
        "Integração autorizada pelo responsável.");
    case "fornecer-conteudo":
      if (!p.consentRecorded) {
        return refuse("Conteúdo recusado: falta o aceite registrado.");
      }
      if (!hasEvidence(action.evidenceRef)) {
        return refuse("Conteúdo exige fornecimento externo referenciado.");
      }
      return accept({ ...p, contentProvided: true },
        "Conteúdo/fluxo fornecido pelo responsável.");
    case "suspender":
      if (!p.consentRecorded) return refuse("Nada ativado p/ suspender.");
      return accept({ ...p, suspended: true }, "Presença suspensa.");
    case "reativar":
      if (!p.consentRecorded || !p.suspended) {
        return refuse("Reativação exige aceite registrado e suspensão.");
      }
      return accept({ ...p, suspended: false }, "Presença reativada.");
    case "revogar-aceite":
      return accept({
        ...p, consentRecorded: false, integrationAuthorized: false,
        contentProvided: false, suspended: false,
        localDemoEnabled: false,
      }, "Aceite revogado: volta a mapeado/presença, demo desligada.");
  }
}

export interface MissingRequirement21 {
  id: "aceite" | "integracao" | "conteudo" | "suspensao";
  label: string;
}

const CONTENT_LABEL: Record<PresenceKind, string> = {
  comercio: "Catálogo fornecido e conferido pelo responsável",
  servico: "Serviços fornecidos e conferidos pelo responsável",
  reparticao: "Fluxo autorizado e conferido pelo órgão responsável",
  cultura: "Visitação/conteúdo autorizados por quem responde pelo lugar",
};

const INTEGRATION_LABEL: Record<PresenceKind, string> = {
  comercio: "Canal/integração autorizados pelo responsável",
  servico: "Canal/integração autorizados pelo responsável",
  reparticao: "Integração oficial autorizada pelo órgão responsável",
  cultura: "Canal/integração autorizados por quem responde pelo lugar",
};

/** Prévia honesta do que falta p/ ativar de verdade (nesta ordem). */
export function missingForActivation21(
  p: Presence21,
): MissingRequirement21[] {
  const missing: MissingRequirement21[] = [];
  if (!p.consentRecorded) {
    missing.push({
      id: "aceite",
      label: "Aceite registrado de quem responde pelo lugar",
    });
  }
  if (p.consentRecorded && p.suspended) {
    missing.push({
      id: "suspensao",
      label: "Reativação autorizada (presença suspensa)",
    });
  }
  if (!p.integrationAuthorized) {
    missing.push({ id: "integracao", label: INTEGRATION_LABEL[p.kind] });
  }
  if (!p.contentProvided) {
    missing.push({ id: "conteudo", label: CONTENT_LABEL[p.kind] });
  }
  return missing;
}

export interface PresencePreview21 {
  stage: PresenceStage21;
  stageLabel: string;
  stageIndex: number;
  localDemoEnabled: boolean;
  missing: MissingRequirement21[];
  nextStep: string;
  honestLabel: string;
}

export function presencePreview21(p: Presence21): PresencePreview21 {
  const stage = presenceStage21(p);
  const stageIndex = PRESENCE_STAGES21.findIndex((s) => s.id === stage);
  const missing = missingForActivation21(p);
  return {
    stage,
    stageLabel: PRESENCE_STAGES21[stageIndex].label,
    stageIndex,
    localDemoEnabled: p.localDemoEnabled,
    missing,
    nextStep: missing.length
      ? `Falta: ${missing[0].label.toLowerCase()}.`
      : "Modelo completo; operação real depende da integração " +
        "autorizada fora desta versão local.",
    honestLabel: p.localDemoEnabled
      ? "Demonstração local ligada (só neste aparelho, sem rede) — " +
        "não é aceite, conexão nem atendimento real."
      : "Demonstração local desligada — presença sem aceite não " +
        "vende, não protocola e não agenda.",
  };
}

/**
 * Fala do balcão coerente com o estado: demo desligada explica a
 * trava; demo ligada ensaia o atendimento genérico rotulado como
 * demonstração local, sem catálogo/preço/pedido/protocolo real.
 */
export function counterMessage21(
  p: Presence21,
  flow?: "informacao" | "protocolo" | "agendamento",
): string {
  const stage = presenceStage21(p);
  if (stage === "conectado" || stage === "experiencia") {
    return "Modelo local em estado conectado/experiência (aceite e " +
      "integração registrados fora daqui). Nesta versão nenhuma " +
      "transação é executada: sem checkout, pagamento, pedido, " +
      "protocolo ou agendamento reais.";
  }
  if (!p.localDemoEnabled) {
    const base = p.kind === "reparticao"
      ? "Atendimento demonstrativo, sem vínculo oficial: setor, " +
        "balcão e atendente genéricos."
      : p.kind === "cultura"
        ? "Atendimento demonstrativo, sem vínculo com o lugar: " +
          "atendente e balcão genéricos."
        : "Presença desativada: este ponto só ativa com o aceite " +
          "de quem responde pelo estabelecimento.";
    return `${base} Demonstração local desligada no painel do ` +
      "ponto; sem catálogo, preço, pedido, protocolo ou " +
      "agendamento enquanto não houver aceite registrado.";
  }
  const demo = "Demonstração local (só neste aparelho, sem rede; " +
    "não é aceite nem atendimento real): ";
  if (p.kind === "reparticao") {
    if (flow === "protocolo") {
      return `${demo}o atendente genérico mostra o fluxo recepção ` +
        "→ triagem → setor. Nada é protocolado de verdade e " +
        "nenhum dado pessoal é pedido.";
    }
    if (flow === "agendamento") {
      return `${demo}o atendente genérico mostra como um ` +
        "agendamento funcionaria. Nenhum horário real é reservado.";
    }
    return `${demo}o atendente genérico orienta procurar a ` +
      "recepção e a placa Senha. Informação geral, sem vínculo " +
      "oficial e sem dado pessoal.";
  }
  if (p.kind === "cultura") {
    return `${demo}o atendente genérico recebe o visitante e ` +
      "explica que visitação, ingresso e horário reais só existem " +
      "com aceite de quem responde pelo lugar — nada disso é " +
      "afirmado aqui.";
  }
  return `${demo}o atendente genérico cumprimenta e explica que, ` +
    "com aceite e catálogo/serviços do responsável, este balcão " +
    "atenderia de verdade. Nesta demo não há catálogo, preço, " +
    "pedido, pagamento ou entrega.";
}

/** Grupo do mapa → tipo de presença (sem afirmar vínculo oficial). */
export function presenceKindForGroup21(
  group: string | undefined,
): PresenceKind {
  switch (group) {
    case "publico": return "reparticao";
    case "cultura_turismo":
    case "religiao": return "cultura";
    case "servicos":
    case "saude": return "servico";
    default: return "comercio";
  }
}

export interface PanelLayout21 {
  panelWidth: number;
  panelMaxHeight: number;
  chipColumns: number;
  touchTargetPx: number;
  fits: boolean;
}

/**
 * Painel mínimo sem corte: largura/altura derivadas da viewport e
 * das safe-areas; conteúdo rola dentro do painel (CSS), nunca
 * estoura a tela. Alvo de toque ≥ 48 px (A56).
 */
export function panelLayout21(
  viewportWidth: number,
  viewportHeight: number,
  safeLeft = 0,
  safeRight = 0,
  safeTop = 0,
  safeBottom = 0,
): PanelLayout21 {
  const vw = Math.max(240, viewportWidth);
  const vh = Math.max(320, viewportHeight);
  const margin = vw <= 760 ? 8 : 14;
  const usableW = vw - margin * 2 -
    Math.max(0, safeLeft) - Math.max(0, safeRight);
  const panelWidth = Math.max(240, Math.min(340, usableW));
  const usableH = vh - Math.max(0, safeTop) - Math.max(0, safeBottom);
  // Reserva topo (HUD) e base (controles/atalhos) por faixa de tela.
  const reserve = vh <= 500 ? 182 : vw <= 760 ? 396 : 190;
  const panelMaxHeight = Math.max(200, usableH - reserve);
  return {
    panelWidth,
    panelMaxHeight,
    chipColumns: panelWidth < 300 ? 2 : 4,
    touchTargetPx: REFINO21_CAPS.touchTargetPx,
    fits: panelWidth <= usableW && panelMaxHeight <= usableH - 120,
  };
}
