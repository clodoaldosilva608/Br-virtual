/**
 * Refino 47 — verificação visual dos Refinos 45+46
 * (preview ftv4tdv4w, 45 atalhos). A auditoria de dado do 46
 * dizia pouso provado e a tela mostrou dentro de parede/mar:
 * prova de dado sozinha não basta. Causas tratadas aqui:
 * (1) avatar fora da planta mas CÂMERA dentro de parede/copa —
 * enquadramento agora entra no veredito; (2) praia aceitava
 * ponto da área beach com cota negativa (mar); (3) pouso colado
 * no marco não enquadrava o marco; (4) contexto trocado vinha
 * de rótulo vizinho, não do atalho clicado; (5) Entrar nomeado
 * não cabia no botão circular. Sem inventar lugar/fachada;
 * bairros do norte seguem lacuna sem recorte novo.
 */
export interface Landing47Input {
  paved: boolean; inBuilding: boolean; inLotOrGreen: boolean;
  inWater: boolean; terrainY: number;
  roadCenterDistM: number; roadHalfM: number;
  clearanceM: number; cameraInBuilding: boolean;
  cameraClearM: number; viewBlocked: boolean;
  distToPlaceM: number; namedRoad: boolean; walkM: number;
  beachProved?: boolean;
}
export function landingVerdict47(a: Landing47Input) {
  const reasons: string[] = [];
  if (!a.paved && !a.beachProved) reasons.push("sem-pavimento-provado");
  if (a.inBuilding) reasons.push("dentro-de-planta");
  if (a.inLotOrGreen) reasons.push("lote-ou-verde");
  if (a.inWater) reasons.push("dentro-da-agua");
  // Praia só seca: cota negativa/zero é mar, mesmo dentro do
  // polígono beach OSM (Praia del Chifre pousou no mar).
  if (a.beachProved && a.terrainY <= 0.4) reasons.push("praia-molhada-cota-baixa");
  if (!a.beachProved && a.roadCenterDistM < a.roadHalfM - 0.25)
    reasons.push("meio-da-via");
  if (a.clearanceM < 1.6) reasons.push("encostado-em-parede-copa");
  if (a.cameraInBuilding) reasons.push("camera-dentro-de-parede");
  if (a.cameraClearM < 3.2) reasons.push("camera-sem-distancia-livre");
  // Vista p/ o marco bloqueada de perto = parede cega na tela
  // (prova Alto da Sé 47): veto, não só penalidade.
  if (a.viewBlocked && a.distToPlaceM <= 75)
    reasons.push("vista-do-marco-bloqueada");
  if (!a.beachProved && a.distToPlaceM < 11)
    reasons.push("colado-no-marco-sem-enquadrar");
  const accept = reasons.length === 0;
  // Enquadrar o marco: ideal 16–55 m com vista livre; colado
  // (<8 m) ou longe demais perde, vista bloqueada perde muito.
  const frame = a.distToPlaceM < 8 ? -34
    : a.distToPlaceM <= 55 ? 26 - Math.abs(a.distToPlaceM - 30) * 0.35
    : Math.max(-30, 12 - (a.distToPlaceM - 55) * 0.3);
  const score = accept
    ? 100 + frame + (a.namedRoad ? 8 : 0)
      + Math.min(8, a.clearanceM * 1.6)
      + Math.min(8, a.cameraClearM * 0.7)
      + (a.viewBlocked ? -42 : 14)
    : -Infinity;
  return { accept, score, reasons };
}
/** Contexto 47: o atalho clicado manda no rótulo enquanto o
 * avatar estiver no entorno dele; bairro vizinho nunca troca
 * o nome (Aflitos≠Espinheiro, Encruzilhada≠Aflitos). */
export function contextLabel47(a: {
  shortcutName: string | null; shortcutDistM: number;
  roadName: string | null;
}): string {
  if (a.shortcutName && a.shortcutDistM <= 320) {
    return a.roadName && a.roadName !== a.shortcutName
      ? `${a.shortcutName} · ${a.roadName}` : a.shortcutName;
  }
  return a.roadName || "Sítio Histórico";
}
/** Entrar 47: botão curto e legível (nunca trunca), alvo
 * completo no prompt/aria. Genérico só sem alvo nenhum. */
export function interactLabel47(a: {
  doorName: string | null; doorDistM: number; carDistM: number;
  nearCar: boolean;
}): { button: string; prompt: string; target: "porta" | "carro" | "nenhum" } {
  // Refino 56: prompt externo mostra a distância da porta como
  // o interno (interiorExit55: "porta a N m") — antes, a ≤7 m
  // não dizia quantos metros faltavam.
  const doorM = Math.max(1, Math.round(a.doorDistM));
  if (a.doorName && a.doorDistM <= 7 && a.doorDistM <= a.carDistM + 1.5)
    return { button: "Entrar ▸ porta", target: "porta",
      prompt: `E ou botão: entrar em ${a.doorName} (porta a ${doorM} m)` };
  if (a.nearCar)
    return { button: "Entrar ▸ carro", target: "carro",
      prompt: "E ou botão: entrar no seu carro vermelho 🚗" };
  if (a.doorName && a.doorDistM <= 7)
    return { button: "Entrar ▸ porta", target: "porta",
      prompt: `E ou botão: entrar em ${a.doorName} (porta a ${doorM} m)` };
  if (a.doorName && a.doorDistM <= 25)
    return { button: "Porta perto", target: "nenhum",
      prompt: `${a.doorName} a ${Math.round(a.doorDistM)} m — chegue à porta p/ entrar` };
  return { button: "Entrar", target: "nenhum", prompt: "" };
}
/** Orçamento 47: heap ~1.078 MB e aérea 6–9 no navegador da
 * verificação. Contenção real: derivados só perto, impostor
 * longe, pixelRatio/radios menores no toque e na aérea.
 * Meta declarada — nenhum FPS de aparelho afirmado. */
export function perfBudget47(touch: boolean, aerial: boolean, step: number) {
  const s = Math.max(0, Math.min(3, Math.round(step)));
  return {
    pixelRatioMax: aerial
      ? (touch ? [0.72, 0.68, 0.62, 0.55][s] : [1.1, 1, 0.9, 0.8][s])
      : (touch ? [1.1, 1, 0.9, 0.8][s] : [1.5, 1.35, 1.15, 1][s]),
    fullRadiusM: aerial ? [150, 130, 110, 90][s] : [320, 280, 230, 180][s],
    detailRadiusM: aerial ? [190, 165, 140, 115][s] : [340, 300, 240, 180][s],
    labelCap: aerial ? 8 : touch ? 10 : 14,
    pinCap: aerial ? 0 : touch ? 36 : 80,
    streamMs: touch ? 1.8 : 3,
    backgroundMs: touch ? 1.4 : 2.5,
    shadow: !aerial,
    note: "Heap/FPS só medidos no aparelho; tetos declarados.",
  };
}
export const SHORE47 = {
  calcadaoWidthM: 4.6, enrocamentoRows: 2, espigaoEveryM: 90,
  note: "Calçadão largo + enrocamento em 2 fileiras só onde " +
    "área beach OSM comprova; pouso só em areia seca/cota alta.",
} as const;
export const P2_47 = {
  treeConeMaxH: 5.2, treeConeMaxR: 2.1,
  markingTintScale: 0.78,
  note: "Copa cone contida/dessaturada; marcação viária gasta " +
    "(sem retângulo branco chapado); telhado com saia fechada.",
} as const;
export const NORTH_GAP47 = [
  "Bairro Novo", "Casa Caiada", "Rio Doce", "Jardim Atlântico",
  "Fragoso",
] as const;
export const NORTH_GAP_NOTE47 =
  "Sem landmark de bairro no recorte carregado: lacuna " +
  "declarada, nenhum spawn inventado. Expandir exige novo " +
  "recorte OSM/PE3D conferido (não baixado nesta rodada).";
/** Carro 47: praia/lugar sem vaga a 90 m não abandona o carro
 * a km — pose SEGURA completa na via real mais perto (até
 * 650 m) vence carro inalcançável; fallback frouxo não. */
export function acceptCarPose47(a: {
  safe: boolean; distM: number;
}): boolean {
  return a.safe && a.distM <= 650;
}
