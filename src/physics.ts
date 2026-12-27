/**
 * Refino 14 — física e colisões de vida real (módulo puro).
 *
 * Sem THREE e sem alocação no caminho quente: o mesmo código roda
 * no jogo e na simulação sintética medida de
 * tools/refino14_audit.py (Node importa este arquivo direto).
 *
 * Modelo declarado (não é medição de campo):
 * - Gravidade 9,81 m/s²; pulo humano ~0,66 m (v0 = 3,6 m/s),
 *   corte de altura ao soltar o botão, queda com teto contido.
 * - Atrito por superfície (mu estático/cinético típicos de
 *   literatura de pavimentos): limita aceleração, frenagem e
 *   velocidade lateral de avatar e carro; areia/lama/grama
 *   afundam e arrastam, paralelepípedo escorrega mais que
 *   asfalto, calçada é o piso mais aderente.
 * - Colisores estáticos sólidos (círculo/segmento/OBB) com
 *   altura real da peça: o que tem topo <= degrau máximo do
 *   agente é transponível (meio-fio, soleira, degrau), o resto
 *   é parede — desliza ao longo dela, sem túnel (varredura em
 *   subpassos <= raio/2) e sem prender em canto (solução
 *   iterativa de contatos, normal combinada).
 * - Grade espacial de 8 m: consulta só a vizinhança, nunca
 *   O(n²) global. Orçamento: candidatos por consulta são
 *   contados em stats para a auditoria medir.
 */

export const GRAVITY = 9.81;
/** Degrau máximo que o avatar sobe sem pular (soleira/degrau). */
export const AVATAR_STEP_MAX = 0.42;
/** Desnível máximo que o avatar desce grudado (escada/meio-fio). */
export const AVATAR_DROP_SNAP = 0.55;
/** Altura do avatar para colisão vertical (passa sob marquise). */
export const AVATAR_HEIGHT = 1.72;
/** Meio-fio que o carro monta devagar; acima disso é parede. */
export const CAR_STEP_MAX = 0.16;
export const CAR_HEIGHT = 1.47;
/** Massa declarada do hatch (kg) e do avatar (kg), p/ impacto. */
export const CAR_MASS_KG = 1080;
export const AVATAR_MASS_KG = 78;

export type SurfaceKind =
  | "asfalto" | "paralelepipedo" | "calcada" | "terra"
  | "grama" | "areia" | "lama" | "agua" | "interior";

export interface SurfaceProps {
  /** Coeficiente de atrito estático típico (seco). */
  muStatic: number;
  /** Coeficiente cinético (deslizando). */
  muKinetic: number;
  /** Resistência ao rolamento/passada (fração de g). */
  rolling: number;
  /** Escala de velocidade máxima a pé sobre a superfície. */
  speedScale: number;
  /** Afundamento visual/contido do pé/roda (m). */
  sink: number;
}

export const SURFACES: Record<SurfaceKind, SurfaceProps> = {
  asfalto:        { muStatic: 0.75, muKinetic: 0.62, rolling: 0.012, speedScale: 1.0,  sink: 0 },
  paralelepipedo: { muStatic: 0.58, muKinetic: 0.46, rolling: 0.020, speedScale: 0.94, sink: 0 },
  calcada:        { muStatic: 0.80, muKinetic: 0.68, rolling: 0.010, speedScale: 1.0,  sink: 0 },
  terra:          { muStatic: 0.55, muKinetic: 0.42, rolling: 0.045, speedScale: 0.88, sink: 0.01 },
  grama:          { muStatic: 0.48, muKinetic: 0.36, rolling: 0.075, speedScale: 0.80, sink: 0.02 },
  areia:          { muStatic: 0.42, muKinetic: 0.30, rolling: 0.160, speedScale: 0.62, sink: 0.045 },
  lama:           { muStatic: 0.30, muKinetic: 0.20, rolling: 0.120, speedScale: 0.58, sink: 0.05 },
  agua:           { muStatic: 0.25, muKinetic: 0.16, rolling: 0.220, speedScale: 0.45, sink: 0.08 },
  interior:       { muStatic: 0.72, muKinetic: 0.60, rolling: 0.010, speedScale: 0.92, sink: 0 },
};

export type ColliderKind =
  | "arvore" | "poste" | "placa" | "abrigo" | "banco" | "lixeira"
  | "balizador" | "floreira" | "sebe" | "muro" | "grade"
  | "marco" | "semaforo" | "movel" | "generico";

export interface StaticCollider {
  /** Id determinístico p/ dedupe no streaming (mesma peça, 1x). */
  id: string;
  shape: "circle" | "segment" | "obb";
  kind: ColliderKind;
  /** Centro (circle/obb) ou extremo A (segment). */
  x: number;
  z: number;
  /** Extremo B (segment). */
  bx?: number;
  bz?: number;
  /** Raio (circle) ou meia-espessura (segment). */
  radius: number;
  /** Meias-extensões locais (obb): u = frente (yaw), v = lateral. */
  halfU?: number;
  halfV?: number;
  yaw?: number;
  /** Cota da base e do topo (m, mundo). */
  minY: number;
  maxY: number;
  /** Restituição contida 0..1 (grade/metal devolve um pouco). */
  restitution?: number;
  /** Macio (sebe/arbusto): empurra com resistência, não parede. */
  soft?: boolean;
}

export interface Contact {
  hit: boolean;
  /** Normal para fora do obstáculo (unitária XZ). */
  nx: number;
  nz: number;
  /** Penetração máxima corrigida no passo (m). */
  depth: number;
  kind: ColliderKind | "predio" | "npc" | null;
  /** Topo do obstáculo atingido (m); NaN se nenhum. */
  topY: number;
  /** true se o obstáculo é transponível pelo degrau do agente. */
  steppable: boolean;
}

const NO_CONTACT = (): Contact => ({
  hit: false, nx: 0, nz: 0, depth: 0, kind: null,
  topY: NaN, steppable: false,
});

const clamp = (v: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(hi, v));

/**
 * Mundo de colisores estáticos com grade espacial. Builders
 * registram as peças que desenham (árvore, poste, abrigo, placa,
 * mobiliário, muro/grade de marco e de lote) via
 * group.userData.physicsColliders; o main registra ao montar o
 * lote (núcleo e segundo plano), então colisão acompanha o
 * carregamento cedo sem bloquear o boot.
 */
export class PhysicsWorld {
  private grid = new Map<number, number[]>();
  private scratch: number[] = [];
  private colliders: StaticCollider[] = [];
  private ids = new Set<string>();
  private cell = 8;
  /** Contadores p/ auditoria/HUD de diagnóstico. */
  stats = { colliders: 0, queries: 0, candidatesChecked: 0, maxCandidates: 0 };
  private seenStamp = new Int32Array(0);
  private seenTick = 0;

  addColliders(list: StaticCollider[] | undefined | null): number {
    if (!list?.length) return 0;
    let added = 0;
    for (const c of list) {
      if (!Number.isFinite(c.x) || !Number.isFinite(c.z) ||
          this.ids.has(c.id)) continue;
      this.ids.add(c.id);
      const index = this.colliders.length;
      this.colliders.push(c);
      added++;
      // Caixa envolvente + 1,2 m (maior raio de agente: carro).
      let minX = c.x, maxX = c.x, minZ = c.z, maxZ = c.z;
      if (c.shape === "segment") {
        minX = Math.min(minX, c.bx ?? c.x);
        maxX = Math.max(maxX, c.bx ?? c.x);
        minZ = Math.min(minZ, c.bz ?? c.z);
        maxZ = Math.max(maxZ, c.bz ?? c.z);
      } else if (c.shape === "obb") {
        const reach = Math.hypot(c.halfU ?? 0, c.halfV ?? 0);
        minX -= reach; maxX += reach; minZ -= reach; maxZ += reach;
      } else {
        minX -= c.radius; maxX += c.radius;
        minZ -= c.radius; maxZ += c.radius;
      }
      const pad = 1.3;
      for (let cx = Math.floor((minX - pad) / this.cell);
           cx <= Math.floor((maxX + pad) / this.cell); cx++) {
        for (let cz = Math.floor((minZ - pad) / this.cell);
             cz <= Math.floor((maxZ + pad) / this.cell); cz++) {
          const key = (cx + 4096) * 8192 + (cz + 4096);
          const cellList = this.grid.get(key) ?? [];
          cellList.push(index);
          this.grid.set(key, cellList);
        }
      }
    }
    this.stats.colliders = this.colliders.length;
    return added;
  }

  /** Candidatos únicos nas células cobertas pelo círculo. */
  private candidates(x: number, z: number, radius: number): number[] {
    if (this.seenStamp.length < this.colliders.length) {
      this.seenStamp = new Int32Array(this.colliders.length);
    }
    const tick = ++this.seenTick;
    const out = this.scratch;
    out.length = 0;
    const r = radius + 0.05;
    for (let cx = Math.floor((x - r) / this.cell);
         cx <= Math.floor((x + r) / this.cell); cx++) {
      for (let cz = Math.floor((z - r) / this.cell);
           cz <= Math.floor((z + r) / this.cell); cz++) {
        const cellList = this.grid.get((cx + 4096) * 8192 + (cz + 4096));
        if (!cellList) continue;
        for (const index of cellList) {
          if (this.seenStamp[index] === tick) continue;
          this.seenStamp[index] = tick;
          out.push(index);
        }
      }
    }
    this.stats.queries++;
    this.stats.candidatesChecked += out.length;
    if (out.length > this.stats.maxCandidates) {
      this.stats.maxCandidates = out.length;
    }
    return out;
  }

  /**
   * Empurra o círculo para fora dos colisores sólidos na faixa
   * vertical do agente [feetY, feetY+height]. Peça com topo até
   * feetY+stepMax não bloqueia (degrau/soleira/meio-fio) mas é
   * reportada como steppable; peça acima da cabeça (marquise,
   * placa alta, cobertura do abrigo) também não bloqueia.
   * Iterativo (até 4 passadas): canto de duas paredes resolve
   * sem prender nem teleportar.
   */
  resolveCircle(
    pos: { x: number; z: number }, radius: number,
    feetY: number, height: number, stepMax: number,
  ): Contact {
    const contact = NO_CONTACT();
    const headY = feetY + height;
    for (let pass = 0; pass < 4; pass++) {
      let moved = false;
      for (const index of this.candidates(pos.x, pos.z, radius)) {
        const c = this.colliders[index];
        if (c.maxY <= feetY + stepMax) {
          // Transponível: só registra se estiver sob o agente.
          if (c.maxY > feetY - 0.05 &&
              this.distanceTo(c, pos.x, pos.z) < radius &&
              !contact.hit) {
            contact.steppable = true;
            contact.topY = c.maxY;
            contact.kind = c.kind;
          }
          continue;
        }
        if (c.minY >= headY - 0.02) continue; // acima da cabeça
        const beforeX = pos.x, beforeZ = pos.z;
        const push = this.pushOut(c, pos, radius);
        if (!push) continue;
        if (c.soft) {
          // Sebe/arbusto: resistência, não parede — cede parte
          // do empurrão a cada passo (atravessa devagar, com
          // perda de velocidade via contato), carro cede menos.
          const applied = radius > 0.6 ? 0.85 : 0.45;
          pos.x = beforeX + (pos.x - beforeX) * applied;
          pos.z = beforeZ + (pos.z - beforeZ) * applied;
        }
        moved = true;
        if (push.depth > contact.depth) {
          contact.depth = push.depth;
          contact.nx = push.nx;
          contact.nz = push.nz;
          contact.kind = c.kind;
          contact.topY = c.maxY;
        }
      }
      if (!moved) break;
    }
    contact.hit = contact.depth > 0.02;
    return contact;
  }

  /**
   * Varredura prev->pos em subpassos de no máximo min(0,22,
   * radius/2) m: a 21,5 m/s e dt=50 ms o carro anda 1,08 m e
   * poste/placa finos eram atravessados (túnel). Ao encostar,
   * o resto do passo desliza ao longo da parede.
   */
  resolveSwept(
    pos: { x: number; z: number }, prevX: number, prevZ: number,
    radius: number, feetY: number, height: number, stepMax: number,
  ): Contact {
    const totalX = pos.x - prevX, totalZ = pos.z - prevZ;
    const travel = Math.hypot(totalX, totalZ);
    const maxStep = Math.min(0.22, Math.max(0.08, radius / 2));
    const steps = clamp(Math.ceil(travel / maxStep), 1, 24);
    if (steps === 1) {
      return this.resolveCircle(pos, radius, feetY, height, stepMax);
    }
    const endX = pos.x, endZ = pos.z;
    let worst = NO_CONTACT();
    for (let i = 1; i <= steps; i++) {
      pos.x = prevX + (totalX * i) / steps;
      pos.z = prevZ + (totalZ * i) / steps;
      const r = this.resolveCircle(pos, radius, feetY, height, stepMax);
      if (r.depth > worst.depth) worst = r;
      if (r.hit && i < steps) {
        // Desliza o restante ao longo da parede e resolve de novo
        // (canto: a segunda parede também segura).
        const restX = endX - pos.x, restZ = endZ - pos.z;
        const along = restX * r.nx + restZ * r.nz;
        if (along < 0) {
          pos.x += restX - along * r.nx;
          pos.z += restZ - along * r.nz;
          const again = this.resolveCircle(
            pos, radius, feetY, height, stepMax);
          if (again.depth > worst.depth) worst = again;
        }
        break;
      }
    }
    worst.hit = worst.depth > 0.02;
    return worst;
  }

  /** Distância do ponto à superfície do colisor (0 dentro). */
  private distanceTo(c: StaticCollider, x: number, z: number): number {
    if (c.shape === "circle") {
      return Math.max(0, Math.hypot(x - c.x, z - c.z) - c.radius);
    }
    if (c.shape === "segment") {
      const dx = (c.bx ?? c.x) - c.x, dz = (c.bz ?? c.z) - c.z;
      const len2 = dx * dx + dz * dz || 1;
      const t = clamp(((x - c.x) * dx + (z - c.z) * dz) / len2, 0, 1);
      return Math.max(0,
        Math.hypot(x - (c.x + dx * t), z - (c.z + dz * t)) - c.radius);
    }
    const yaw = c.yaw ?? 0;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const rx = fz, rz = -fx;
    const relX = x - c.x, relZ = z - c.z;
    const du = relX * fx + relZ * fz;
    const dv = relX * rx + relZ * rz;
    const eu = Math.max(Math.abs(du) - (c.halfU ?? 0), 0);
    const ev = Math.max(Math.abs(dv) - (c.halfV ?? 0), 0);
    return Math.hypot(eu, ev);
  }

  /** Folga até o colisor sólido mais próximo (m, teto maxDist). */
  clearance(
    x: number, z: number, feetY: number, height: number,
    stepMax: number, maxDist = 3,
  ): number {
    let best = maxDist;
    for (const index of this.candidates(x, z, maxDist)) {
      const c = this.colliders[index];
      // feetY NaN = ignorar faixa vertical (folga de spawn).
      if (!Number.isNaN(feetY) &&
          (c.maxY <= feetY + stepMax || c.minY >= feetY + height)) continue;
      const d = this.distanceTo(c, x, z);
      if (d < best) best = d;
    }
    return best;
  }

  /** true se o segmento cruza colisor sólido na faixa vertical. */
  segmentBlocked(
    x1: number, z1: number, x2: number, z2: number,
    feetY: number, height: number, stepMax: number, radius = 0.3,
  ): boolean {
    const dist = Math.hypot(x2 - x1, z2 - z1);
    const steps = clamp(Math.ceil(dist / 0.25), 1, 80);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = x1 + (x2 - x1) * t, z = z1 + (z2 - z1) * t;
      for (const index of this.candidates(x, z, radius)) {
        const c = this.colliders[index];
        if (!Number.isNaN(feetY) &&
            (c.maxY <= feetY + stepMax ||
             c.minY >= feetY + height)) continue;
        if (this.distanceTo(c, x, z) < radius) return true;
      }
    }
    return false;
  }

  /** Empurra pos para fora de um colisor; null se já está fora. */
  private pushOut(
    c: StaticCollider, pos: { x: number; z: number }, radius: number,
  ): { nx: number; nz: number; depth: number } | null {
    const skin = 0.015;
    if (c.shape === "circle" || c.shape === "segment") {
      let cx = c.x, cz = c.z;
      if (c.shape === "segment") {
        const dx = (c.bx ?? c.x) - c.x, dz = (c.bz ?? c.z) - c.z;
        const len2 = dx * dx + dz * dz || 1;
        const t = clamp(
          ((pos.x - c.x) * dx + (pos.z - c.z) * dz) / len2, 0, 1);
        cx = c.x + dx * t;
        cz = c.z + dz * t;
      }
      let dx = pos.x - cx, dz = pos.z - cz;
      const dist = Math.hypot(dx, dz);
      const minDist = c.radius + radius;
      if (dist >= minDist) return null;
      if (dist < 1e-4) {
        // Centro sobre o eixo: sai pela perpendicular do segmento
        // (ou +x no círculo), nunca fica preso com normal zero.
        if (c.shape === "segment") {
          const sx = (c.bx ?? c.x) - c.x, sz = (c.bz ?? c.z) - c.z;
          const len = Math.hypot(sx, sz) || 1;
          dx = -sz / len; dz = sx / len;
        } else { dx = 1; dz = 0; }
      } else { dx /= dist; dz /= dist; }
      const depth = minDist - dist;
      pos.x = cx + dx * (minDist + skin);
      pos.z = cz + dz * (minDist + skin);
      return { nx: dx, nz: dz, depth };
    }
    // OBB: trabalha no referencial local (u frente, v lateral).
    const yaw = c.yaw ?? 0;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const rx = fz, rz = -fx;
    const halfU = c.halfU ?? 0, halfV = c.halfV ?? 0;
    const relX = pos.x - c.x, relZ = pos.z - c.z;
    const du = relX * fx + relZ * fz;
    const dv = relX * rx + relZ * rz;
    const cu = clamp(du, -halfU, halfU);
    const cv = clamp(dv, -halfV, halfV);
    if (cu === du && cv === dv) {
      // Centro dentro da caixa: sai pelo lado de menor penetração.
      const penU = halfU - Math.abs(du);
      const penV = halfV - Math.abs(dv);
      if (penU < penV) {
        const sign = du >= 0 ? 1 : -1;
        const push = penU + radius + skin;
        pos.x += fx * sign * push;
        pos.z += fz * sign * push;
        return { nx: fx * sign, nz: fz * sign, depth: penU + radius };
      }
      const sign = dv >= 0 ? 1 : -1;
      const push = penV + radius + skin;
      pos.x += rx * sign * push;
      pos.z += rz * sign * push;
      return { nx: rx * sign, nz: rz * sign, depth: penV + radius };
    }
    const closestX = c.x + fx * cu + rx * cv;
    const closestZ = c.z + fz * cu + rz * cv;
    let dx = pos.x - closestX, dz = pos.z - closestZ;
    const dist = Math.hypot(dx, dz);
    if (dist >= radius || dist < 1e-6) return null;
    dx /= dist; dz /= dist;
    pos.x = closestX + dx * (radius + skin);
    pos.z = closestZ + dz * (radius + skin);
    return { nx: dx, nz: dz, depth: radius - dist };
  }
}

/**
 * Resposta de velocidade a um contato: remove a componente que
 * entra na parede, devolve restituição contida só em impacto
 * forte e perde energia tangencial conforme a profundidade
 * (raspão quase não perde; batida de frente para o agente).
 * Devolve a velocidade de impacto normal (m/s, >= 0).
 */
export function impactVelocity(
  vel: { x: number; z: number },
  nx: number, nz: number, depth: number, restitution = 0.08,
): number {
  const into = -(vel.x * nx + vel.z * nz);
  if (into <= 0) return 0;
  const bounce = into > 3.5 ? into * clamp(restitution, 0, 0.25) : 0;
  const keep = clamp(1 - depth * 0.5 - into * 0.012, 0.3, 0.98);
  const tx = vel.x + into * nx, tz = vel.z + into * nz;
  vel.x = tx * keep + nx * bounce;
  vel.z = tz * keep + nz * bounce;
  return into;
}

/**
 * Dano visual contido 0..1 a partir da energia do impacto
 * (sem gore, sem quebrar o carro): amassado leve a partir de
 * ~14 km/h de componente normal, teto em batida forte. Quem
 * chama decide o efeito visual (sacudida/poeira/som); aqui só
 * o número honesto e monotônico.
 */
export function impactDamage(normalSpeed: number, massKg: number): number {
  const energy = 0.5 * massKg * normalSpeed * normalSpeed;
  // Referência: hatch a 50 km/h de frente = dano 1 (contido).
  const reference = 0.5 * CAR_MASS_KG * (50 / 3.6) ** 2;
  return clamp(Math.sqrt(energy / reference), 0, 1);
}

export interface CharacterState {
  x: number; z: number; y: number;
  vx: number; vz: number; vy: number;
  grounded: boolean;
  coyote: number;
  jumpBuffer: number;
  /** Impacto do último pouso (m/s), p/ mergulho de câmera. */
  landImpact: number;
}

export function createCharacterState(
  x = 0, y = 0, z = 0,
): CharacterState {
  return {
    x, z, y, vx: 0, vz: 0, vy: 0,
    grounded: true, coyote: 0, jumpBuffer: 0, landImpact: 0,
  };
}

export interface CharacterInput {
  /** Velocidade desejada no plano (m/s), já com direção. */
  desiredX: number;
  desiredZ: number;
  jumpPressed: boolean;
  jumpHeld: boolean;
  running: boolean;
}

/**
 * Um passo do avatar: atrito da superfície limita aceleração/
 * frenagem (lama/areia escorregam e arrastam), ladeira empurra
 * pela componente da gravidade e cobra velocidade subindo,
 * degrau até AVATAR_STEP_MAX sobe grudado, desnível maior vira
 * queda com gravidade real, pulo com buffer+coyote e corte ao
 * soltar. floorAt(x,z) é a superfície desenhada (surfaceY).
 * Colisão horizontal é do chamador (prédios + PhysicsWorld +
 * NPC), aplicada entre o passo horizontal e o vertical aqui
 * via callback opcional `collide` — assim o pouso usa a posição
 * já resolvida, sem atravessar parede no ar.
 */
export function stepCharacter(
  state: CharacterState, input: CharacterInput, dtRaw: number,
  floorAt: (x: number, z: number) => number,
  surface: SurfaceKind,
  collide?: (state: CharacterState) => void,
): void {
  const dt = clamp(dtRaw, 0, 0.05);
  if (dt <= 0) return;
  const props = SURFACES[surface];
  const floorHere = floorAt(state.x, state.z);
  // Inclinação local amostrada na direção do movimento desejado
  // (ou da velocidade): grade = subida por metro percorrido.
  const dirLen = Math.hypot(input.desiredX, input.desiredZ) ||
    Math.hypot(state.vx, state.vz);
  let grade = 0;
  let gradeX = 0, gradeZ = 0;
  if (dirLen > 0.05) {
    const ux = (input.desiredX || state.vx) / dirLen;
    const uz = (input.desiredZ || state.vz) / dirLen;
    const ahead = floorAt(state.x + ux * 0.9, state.z + uz * 0.9);
    grade = clamp((ahead - floorHere) / 0.9, -0.9, 0.9);
    gradeX = ux; gradeZ = uz;
  }
  // Velocidade desejada escalada pela superfície e pela ladeira:
  // subir 20% custa ~35% do passo; descer não vira corrida livre.
  const slopeScale = grade > 0
    ? clamp(1 - grade * 1.7, 0.38, 1)
    : clamp(1 - grade * 0.35, 1, 1.12);
  const desiredX = input.desiredX * props.speedScale * slopeScale;
  const desiredZ = input.desiredZ * props.speedScale * slopeScale;
  // Aceleração limitada pelo atrito disponível: no asfalto o
  // corpo responde; na lama o pé escorrega e a frenagem alonga.
  const mu = state.grounded ? props.muStatic : props.muKinetic;
  const accelMax = state.grounded
    ? Math.max(2.2, mu * GRAVITY * 1.55)
    : 3.0; // controle no ar contido, sem voar de lado
  const dvx = desiredX - state.vx;
  const dvz = desiredZ - state.vz;
  const dvLen = Math.hypot(dvx, dvz);
  const dvMax = accelMax * dt;
  if (dvLen > dvMax && dvLen > 0) {
    state.vx += (dvx / dvLen) * dvMax;
    state.vz += (dvz / dvLen) * dvMax;
  } else {
    state.vx = desiredX;
    state.vz = desiredZ;
  }
  if (state.grounded) {
    // Componente da gravidade na ladeira + arrasto da superfície
    // (areia/lama/grama seguram o passo mesmo sem comando).
    const slopeAccel = -GRAVITY * grade / Math.sqrt(1 + grade * grade);
    state.vx += gradeX * slopeAccel * dt * 0.55;
    state.vz += gradeZ * slopeAccel * dt * 0.55;
    const drag = props.rolling * GRAVITY * dt;
    const speed = Math.hypot(state.vx, state.vz);
    if (speed > 0 && Math.hypot(desiredX, desiredZ) < 0.05) {
      const kept = Math.max(0, speed - drag * 2.2) / speed;
      state.vx *= kept;
      state.vz *= kept;
    }
    // Ladeira íngreme demais p/ o atrito: escorrega morro abaixo.
    if (Math.abs(grade) > props.muStatic && dirLen > 0.05) {
      const slip = (Math.abs(grade) - props.muStatic) * GRAVITY * dt;
      state.vx -= gradeX * Math.sign(grade) * slip;
      state.vz -= gradeZ * Math.sign(grade) * slip;
    }
  }
  const prevX = state.x, prevZ = state.z;
  state.x += state.vx * dt;
  state.z += state.vz * dt;
  if (collide) collide(state);

  const floorY = floorAt(state.x, state.z);
  if (input.jumpPressed) state.jumpBuffer = 0.15;
  else state.jumpBuffer = Math.max(0, state.jumpBuffer - dt);
  if (state.grounded) state.coyote = 0.12;
  else state.coyote = Math.max(0, state.coyote - dt);

  if (state.jumpBuffer > 0 && (state.grounded || state.coyote > 0)) {
    // Pulo humano: 3,6 m/s => ~0,66 m de altura com g real.
    state.vy = 3.6;
    state.grounded = false;
    state.jumpBuffer = 0;
    state.coyote = 0;
  }
  if (!state.grounded) {
    // Soltar o botão corta a subida (altura variável) sem
    // inventar gravidade maior: a física segue 9,81.
    if (state.vy > 0 && !input.jumpHeld) {
      state.vy = Math.min(state.vy, 1.55);
    }
    state.vy = Math.max(-17, state.vy - GRAVITY * dt);
    state.y += state.vy * dt;
    if (state.y <= floorY) {
      state.landImpact = Math.max(0, -state.vy);
      state.y = floorY;
      state.vy = 0;
      state.grounded = true;
      // Pouso duro cobra velocidade horizontal (amortecimento).
      if (state.landImpact > 4.5) {
        const keep = clamp(1 - (state.landImpact - 4.5) * 0.07, 0.45, 1);
        state.vx *= keep;
        state.vz *= keep;
      }
    }
    return;
  }
  // No chão: degrau/soleira/meio-fio até o máximo sobe grudado.
  // Parede de terreno acima disso bloqueia/desliza por eixo —
  // nunca teleporta o avatar para cima em um ou dois frames.
  let floorNow = floorY;
  if (state.grounded && floorNow - state.y > AVATAR_STEP_MAX) {
    const floorXOnly = floorAt(state.x, prevZ);
    const floorZOnly = floorAt(prevX, state.z);
    if (floorXOnly - state.y <= AVATAR_STEP_MAX) {
      state.z = prevZ;
      state.vz = 0;
      floorNow = floorXOnly;
    } else if (floorZOnly - state.y <= AVATAR_STEP_MAX) {
      state.x = prevX;
      state.vx = 0;
      floorNow = floorZOnly;
    } else {
      state.x = prevX;
      state.z = prevZ;
      state.vx = 0;
      state.vz = 0;
      floorNow = floorAt(state.x, state.z);
    }
  }
  const rise = floorNow - state.y;
  if (rise < -AVATAR_DROP_SNAP) {
    // Borda/queda: sai do chão e cai com gravidade.
    state.grounded = false;
    state.vy = 0;
  } else {
    state.y = floorNow;
    state.vy = 0;
  }
  state.landImpact = 0;
}

/**
 * Gancho físico de porta/soleira p/ o Refino 15 (interiores de
 * repartições): só existe onde já há marco/interior associável
 * (Enterable de POI+planta). Sem inventar porta em fachada
 * qualquer: quem não tem Enterable não ganha gancho.
 */
export interface DoorPhysics {
  /** Cota da soleira (m, mundo). */
  thresholdY: number;
  /** Degrau da rua até a soleira (m; + sobe p/ entrar). */
  stepHeight: number;
  /** Vão livre declarado do marcador desenhado (m). */
  clearWidth: number;
  clearHeight: number;
  /** true se o degrau é transponível sem pular. */
  steppable: boolean;
  /** Interior associável já existe (Refino 15 detalha dentro). */
  interiorReady: boolean;
}

export function doorPhysics(
  thresholdY: number, streetY: number, interiorReady: boolean,
): DoorPhysics {
  const stepHeight = thresholdY - streetY;
  return {
    thresholdY,
    stepHeight,
    clearWidth: 1.15,
    clearHeight: 2.25,
    steppable: Math.abs(stepHeight) <= AVATAR_STEP_MAX,
    interiorReady,
  };
}
