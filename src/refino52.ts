/**
 * Refino 52 — cidade viva: presença perto do jogador e conversa.
 *
 * Auditoria: o spawn inicial era uniforme (pedestre 18–240 m, carro
 * 28–255 m), então nos primeiros minutos a rua do jogador podia
 * nascer vazia mesmo com os pools cheios — a maioria dos agentes
 * ficava longe demais para ser vista/ouvida. O respawn também só
 * repunha longe (pedestre 50–195 m, carro 70–215 m).
 *
 * Correção sem custo novo: os mesmos pools instanciados (LIFE_CAPS
 * intacto, zero draw call novo) passam a nascer em bandas de
 * presença — uma fração garantida perto, outra no entorno visível,
 * o resto como antes. E a pausa de calçada vira conversa quando há
 * outro pedestre perto: os dois param, viram um para o outro e
 * ficam mais tempo (o murmúrio procedural já sobe com a densidade
 * perto do ouvinte, então grupo conversando também se ouve).
 */

export interface PresenceBand52 { min: number; max: number }

/** Banda de nascimento inicial por índice no pool. */
export function presenceBand52(
  kind: "ped" | "car", index: number,
): PresenceBand52 {
  if (kind === "ped") {
    if (index < 16) return { min: 10, max: 42 }; // Refino 54: presença visível
    if (index < 36) return { min: 55, max: 140 };
    return { min: 18, max: 240 };
  }
  if (index < 8) return { min: 22, max: 75 }; // Refino 54
  if (index < 20) return { min: 80, max: 190 };
  return { min: 28, max: 255 };
}

/**
 * Banda de respawn: parte das reposições volta para o entorno
 * visível (sem nascer em cima do jogador: mínimo 35/45 m), o
 * resto mantém a banda distante anterior (sem pop).
 */
export function respawnBand52(
  kind: "ped" | "car", roll: number,
): PresenceBand52 {
  if (kind === "ped") {
    return roll < 0.65 ? { min: 25, max: 80 } : { min: 50, max: 195 }; // Refino 54
  }
  return roll < 0.65 ? { min: 35, max: 105 } : { min: 70, max: 215 }; // Refino 54
}

/** Raio em que uma pausa vira conversa com quem está perto. */
export const CHAT_RADIUS52 = 7;

/** Duração da conversa (s): mais longa que a pausa solo (2–5,6 s). */
export function chatDuration52(roll: number): number {
  return 5 + Math.max(0, Math.min(1, roll)) * 4.5;
}

/** Yaw para encarar o interlocutor (convenção do mundo: atan2 x,z). */
export function faceYaw52(
  fromX: number, fromZ: number, toX: number, toZ: number,
): number {
  return Math.atan2(toX - fromX, toZ - fromZ);
}
