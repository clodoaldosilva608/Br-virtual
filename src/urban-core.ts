/**
 * Refino 16 — núcleo urbano independente do motor.
 *
 * Fronteiras (visão do dono, conversa "Criar Olinda no FiveM"):
 * cidade reconhecível e digital twin progressivo, núcleo
 * independente do motor de renderização. Este módulo é PURO
 * (sem THREE, sem DOM, sem rede): só dados locais OSM/PE3D já
 * carregados entram, e planos declarativos saem. Quem desenha
 * (buildings.ts, shore.ts, commerce-interior.ts, main.ts) é
 * adaptador; trocar o motor não muda classificação, elegibilidade,
 * tetos nem estados de presença.
 *
 * Camadas do núcleo:
 *  1. dados      — planta/altura/POI/área/via reais (OSM+PE3D);
 *  2. simulação  — física/colisão (physics.ts, também puro);
 *  3. interação  — porta/soleira/balcão/ponto de presença;
 *  4. presença   — estado desativado/ativado SÓ com aceite de quem
 *     responde pelo estabelecimento/órgão. Sem aceite não há
 *     catálogo, preço, pedido, protocolo real nem vínculo oficial:
 *     só tipologia genérica declarada e interação demonstrativa.
 *
 * Honestidade: cor/fachada/foto real não existem no dado local do
 * eixo (sem orto PE3D/foto/Mapillary aqui). Peça nova usa papel de
 * cor derivado da paleta já existente do imóvel/material genérico,
 * sem marca/logotipo/nome de edifício/estabelecimento. Onde a
 * geometria não prova recuo/água/planta, a peça não nasce.
 */

export type Vec2 = [number, number];

export interface BuildingLike {
  id: number;
  kind: string;
  height: number;
  base: number;
  polygon: Vec2[];
  src?: string;
  name?: string | null;
}

export interface RoadLike {
  kind: string;
  width: number;
  points: [number, number, number][];
}

export interface AreaLike16 {
  name: string | null;
  kind: string;
  base: number;
  polygon: Vec2[];
}

/** Papel de cor: adaptador mapeia p/ paleta existente do imóvel. */
export type ColorRole =
  | "wall" | "trim" | "plinth" | "shutter" | "glass" | "dark"
  | "concrete" | "metal" | "green" | "greenDark" | "wood"
  | "sand" | "wetSand" | "mud" | "foam" | "water" | "roof";

/**
 * Peça planejada no referencial da fachada principal:
 * u = ao longo da fachada a partir de `front.a`, v = para fora
 * (negativo = dentro da planta), y absoluto do mundo.
 * box = caixa orientada (tangente/normal); quad = plano vertical
 * paralelo à fachada; ground = plano horizontal (laje/piso).
 */
export interface FacadePiece {
  kind: string;
  shape: "box" | "quad" | "ground";
  u: number;
  v: number;
  halfU: number;
  halfV: number;
  y0: number;
  y1: number;
  color: ColorRole;
  /**
   * solid = colisor sólido alcançável; soft = sebe/vegetação
   * (resistência); above = acima da cabeça/telhado (colisor com
   * minY alto, física ignora p/ avatar — desenho e colisor casam);
   * steppable = topo <= degrau do avatar (0,42 m), sem colisor;
   * none = plano rente ao chão/parede já sólida (sem colisor novo).
   */
  collider: "solid" | "soft" | "above" | "steppable" | "none";
  tris: number;
}

export type BuildingClass16 = "casa" | "conjunto" | "torre" | "nenhuma";

export interface BuildingPlan16 {
  cls: BuildingClass16;
  pieces: FacadePiece[];
  tris: number;
  colliders: number;
  /** Assinatura p/ medir clone: combinação das soluções sorteadas. */
  signature: string;
  /** Maior avanço p/ fora da fachada (m); 0 se nada avança. */
  maxProtrusion: number;
  reasons: string[];
}

export const REFINO16_CAPS = {
  casaTris: 300,
  conjuntoTris: 360,
  torreTris: 560,
  /** Derivado nDSM: mesmo desenho, teto menor (planta medida). */
  derivadoFator: 0.62,
  shoreTris: 9000,
  shoreDraws: 3,
  shoreBoats: 6,
  commerceTriangles: 7000,
  commerceDraws: 8,
  commerceColliders: 160,
  commerceNpcs: 3,
} as const;

// ------------------------------------------------------------------
// Geometria pura compartilhada (auditoria usa as mesmas funções).
// ------------------------------------------------------------------

export function polygonArea16(polygon: Vec2[]): number {
  let twice = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [x, z] = polygon[i];
    const [x2, z2] = polygon[(i + 1) % polygon.length];
    twice += x * z2 - x2 * z;
  }
  return Math.abs(twice) / 2;
}

export function pointInPolygon16(
  x: number, z: number, polygon: Vec2[],
): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, zi] = polygon[i];
    const [xj, zj] = polygon[j];
    if (zi > z !== zj > z &&
        x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Distância assinada à borda: positiva dentro, negativa fora. */
export function signedDistToPolygon16(
  x: number, z: number, polygon: Vec2[],
): number {
  let best = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const [ax, az] = polygon[i];
    const [bx, bz] = polygon[(i + 1) % polygon.length];
    const dx = bx - ax, dz = bz - az;
    const len2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1,
      ((x - ax) * dx + (z - az) * dz) / len2));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return pointInPolygon16(x, z, polygon) ? best : -best;
}

export function seeded16(id: number, salt = 0): number {
  const x = Math.sin((id + salt * 7919) * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

function cellHash16(ix: number, iz: number, salt: number): number {
  let h = (ix * 374761393 + iz * 668265263 + salt * 974634211) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Caráter do quarteirão (112 m, mesma célula do Refino 8) p/ o
 * Refino 16: trecho tende a repetir solução, imóvel varia dentro
 * dela — vizinho parecido sem ser clone, rua seguinte diferente.
 * Salts 21+ p/ não mexer nos campos antigos do buildings.ts.
 */
export interface Block16 {
  veg: number;      // quintal/vegetação no recuo
  varanda: number;  // varanda/terraço
  clutter: number;  // caixa d'água/antena/AC no topo/fachada
  gate: number;     // estilo de grade/portão complementar
  terrace: number;  // terraço/pergolado em laje baixa
}

export function block16(x: number, z: number): Block16 {
  const ix = Math.floor((x + 56) / 112);
  const iz = Math.floor((z + 56) / 112);
  return {
    veg: cellHash16(ix, iz, 21),
    varanda: cellHash16(ix, iz, 22),
    clutter: cellHash16(ix, iz, 23),
    gate: cellHash16(ix, iz, 24),
    terrace: cellHash16(ix, iz, 25),
  };
}

const clamp16 = (v: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(hi, v));

// ------------------------------------------------------------------
// Classificação P3/P4 (inventário MARCOS-FACHADAS): só altura,
// área e kind OSM reais. Uso comercial/institucional/serviço já
// tem frente própria (P1/P2/interior) e não vira casa/torre aqui.
// ------------------------------------------------------------------

const EXCLUDED_KINDS = new Set([
  "church", "hospital", "school", "public", "university", "college",
  "industrial", "warehouse", "service", "garage", "roof", "parking",
  "retail", "commercial", "construction",
]);

export function classifyBuilding16(
  building: BuildingLike,
  opts: { historic?: boolean; church?: boolean; storefront?: boolean } = {},
): BuildingClass16 {
  if (opts.church || opts.historic || opts.storefront) return "nenhuma";
  if (EXCLUDED_KINDS.has(building.kind)) return "nenhuma";
  const area = polygonArea16(building.polygon);
  const h = building.height;
  const residentialKind =
    ["apartments", "residential", "house", "detached", "yes"]
      .includes(building.kind);
  if (!residentialKind && building.kind !== "office") return "nenhuma";
  // P4 torre: altura real PE3D/OSM manda; kind residencial baixo
  // com altura de torre continua torre (planta+altura medidos).
  if (h >= 15 && area >= 90) return "torre";
  if (h >= 12 && area >= 160 &&
      ["apartments", "residential"].includes(building.kind)) {
    return "torre";
  }
  // Conjunto: bloco residencial médio/largo repetido (inventário
  // Loteamento/Porto da Madeira) — variação por bloco, sem placa.
  if ((["apartments", "residential"].includes(building.kind) &&
       h >= 6 && h < 15) ||
      (area >= 420 && h >= 6.5 && h < 15) ||
      (area >= 260 && h >= 9 && h < 15)) {
    return "conjunto";
  }
  // P3 casa baixa do miolo.
  if (h <= 9.5 && area >= 28 && area <= 460) return "casa";
  return "nenhuma";
}

export interface FrontContext16 {
  a: Vec2;
  tangent: Vec2;
  normal: Vec2;
  length: number;
  doorAlong: number;
  /** Distância da fachada ao eixo da via mais próxima (m). */
  frontDist: number;
  centroid: Vec2;
  wallTop: number;
  roofForm: string;
  historic?: boolean;
  church?: boolean;
  storefront?: boolean;
  /** Sacada/julieta já desenhada pelo estilo (Refino 8/12). */
  balcony?: number;
}

/**
 * Plano P3/P4 de um imóvel. Regras de não-invasão:
 * - peça no recuo só com frontDist comprovado: avanço máximo
 *   deixa >= 5,6 m até o eixo da via (calçada + meia pista
 *   residencial típica ficam livres; sem prova, só fachada/topo);
 * - peça de topo só com centro dentro da planta com margem
 *   >= meia-extensão + 0,35 m da borda real;
 * - varanda de torre avança 0,85 m sobre o recuo só se o mesmo
 *   critério de eixo passa; senão vira gradil julieta rente;
 * - nada com nome/marca/texto; cor é papel da paleta existente.
 */
export function planBuilding16(
  building: BuildingLike,
  front: FrontContext16,
): BuildingPlan16 {
  const cls = classifyBuilding16(building, front);
  const reasons: string[] = [];
  if (cls === "nenhuma") {
    return {
      cls, pieces: [], tris: 0, colliders: 0,
      signature: "nenhuma", maxProtrusion: 0,
      reasons: ["fora-de-p3-p4"],
    };
  }
  const derived = building.src === "pe3d-ndsm";
  const cap = Math.floor(
    (cls === "torre" ? REFINO16_CAPS.torreTris
      : cls === "conjunto" ? REFINO16_CAPS.conjuntoTris
      : REFINO16_CAPS.casaTris) *
    (derived ? REFINO16_CAPS.derivadoFator : 1),
  );
  const block = block16(front.centroid[0], front.centroid[1]);
  const base = building.base;
  const pieces: FacadePiece[] = [];
  let tris = 0;
  const add = (piece: FacadePiece): boolean => {
    if (tris + piece.tris > cap) return false;
    // Guarda geral de não-invasão: avanço > 0,4 m p/ fora da
    // fachada só com >= 5,6 m livres até o eixo da via
    // (calçada + meia pista). Vale p/ varanda, pilotis, copa,
    // brise e até caixa de topo em planta irregular.
    const advance = piece.v + piece.halfV;
    if (advance > 0.4 && front.frontDist - advance < 5.6) return false;
    pieces.push(piece);
    tris += piece.tris;
    return true;
  };
  const box = (
    kind: string, u: number, v: number, halfU: number, halfV: number,
    y0: number, y1: number, color: ColorRole,
    collider: FacadePiece["collider"],
  ): boolean => add({
    kind, shape: "box", u, v, halfU, halfV, y0, y1, color, collider,
    tris: 10, // caixa sem fundo (MeshBuilder.box: 5 quads)
  });
  const quad = (
    kind: string, u: number, v: number, halfU: number,
    y0: number, y1: number, color: ColorRole,
    collider: FacadePiece["collider"] = "none",
  ): boolean => add({
    kind, shape: "quad", u, v, halfU, halfV: 0.02, y0, y1, color,
    collider, tris: 2,
  });
  // Recuo comprovado: quanto pode avançar sem tocar calçada/pista.
  const maxAdvance = Math.max(0, front.frontDist - 5.6);
  const setback = maxAdvance >= 0.9;
  const door = clamp16(front.doorAlong, 1, Math.max(1, front.length - 1));
  const sig: string[] = [cls];
  const roll = (salt: number): number => seeded16(building.id, salt);

  // Ponto de topo dentro da planta com margem real da borda.
  const roofPoint = (
    alongFrac: number, back: number, margin: number,
  ): { u: number; v: number } | null => {
    const candidates: Vec2[] = [];
    const u0 = front.length * alongFrac;
    for (const backTry of [back, back + 1.2, back + 2.4, 3.2, 4.6]) {
      candidates.push([
        front.a[0] + front.tangent[0] * u0 - front.normal[0] * backTry,
        front.a[1] + front.tangent[1] * u0 - front.normal[1] * backTry,
      ]);
    }
    candidates.push(front.centroid);
    for (const [x, z] of candidates) {
      if (signedDistToPolygon16(x, z, building.polygon) < margin) continue;
      return {
        u: (x - front.a[0]) * front.tangent[0] +
          (z - front.a[1]) * front.tangent[1],
        v: (x - front.a[0]) * front.normal[0] +
          (z - front.a[1]) * front.normal[1],
      };
    }
    return null;
  };

  if (cls === "casa" || cls === "conjunto") {
    // Soleira/calçada do lote: piso do recuo só onde há recuo
    // comprovado; rente e transponível, alinhado à porta (o
    // caminho porta→portão do muro existente, sem invadir a rua).
    if (setback) {
      const depth = Math.min(maxAdvance, 2.6);
      add({
        kind: "calcada-lote", shape: "ground",
        u: door, v: depth / 2, halfU: 0.85, halfV: depth / 2,
        y0: base + 0.03, y1: base + 0.03, color: "concrete",
        collider: "steppable", tris: 2,
      });
      sig.push("calcada");
      // Degrau da soleira quando o piso interno está acima do lote.
      box("soleira", door, 0.32, 0.75, 0.32,
        base - 0.05, base + 0.16, "plinth", "steppable");
    }
    // Quintal/vegetação do recuo: floreira + arbusto/sebe e, com
    // recuo fundo, árvore pequena de lote (tronco sólido, copa
    // acima da cabeça). Longe da porta/portão, atrás da linha do
    // muro existente (v <= maxAdvance-0,25).
    if (setback && roll(160) < 0.25 + block.veg * 0.6) {
      const side = door < front.length / 2 ? 1 : -1;
      const u = clamp16(
        door + side * (2.2 + roll(161) * 2.4), 1.1, front.length - 1.1);
      if (Math.abs(u - door) > 1.7 && front.length >= 5) {
        const v = Math.min(maxAdvance - 0.35, 0.62);
        if (v > 0.45) {
          box("floreira", u, v, 0.85, 0.32,
            base - 0.05, base + 0.38, "plinth", "steppable");
          box("arbusto", u, v, 0.78, 0.30,
            base + 0.30, base + 0.95 + roll(162) * 0.35,
            roll(163) < 0.5 ? "green" : "greenDark", "soft");
          sig.push("quintal");
          if (maxAdvance >= 2.5 && roll(164) < 0.3 + block.veg * 0.45) {
            const tu = clamp16(u + side * 1.9, 1.0, front.length - 1.0);
            if (Math.abs(tu - door) > 2.0) {
              // Copa inteira dentro do recuo provado (não avança
              // sobre calçada/pista nem acima da cabeça).
              const tv = Math.min(maxAdvance - 0.95, 1.9);
              box("arvore-lote-tronco", tu, tv, 0.11, 0.11,
                base - 0.05, base + 2.1, "wood", "solid");
              box("arvore-lote-copa", tu, tv, 0.95, 0.85,
                base + 1.95, base + 3.15, "green", "above");
              box("arvore-lote-copa-topo", tu, tv, 0.62, 0.55,
                base + 2.9, base + 3.75, "greenDark", "above");
              sig.push("arvore-lote");
            }
          }
        }
      }
    }
    // Caixa de correio genérica junto ao portão (sem nome/número)
    // e grade complementar sobre o muro baixo onde o quarteirão
    // tende a grade — só com recuo (muro existente nasce ali).
    if (setback && roll(165) < 0.55) {
      const u = clamp16(door + 0.95, 0.7, front.length - 0.7);
      const v = Math.min(maxAdvance - 0.12, 1.55);
      if (v > 0.5 && Math.abs(u - door) > 0.8) {
        box("caixa-correio", u, v, 0.19, 0.10,
          base + 0.95, base + 1.28, "metal", "solid");
        sig.push("correio");
      }
    }
    // Varanda/terraço: casa com 2 pavimentos ou conjunto. Com
    // recuo, laje real + gradil; sem recuo, só gradil julieta
    // rente (0,16 m) — nunca laje sobre calçada sem prova.
    const floors = Math.max(1, Math.round(building.height / 3.0));
    if (floors >= 2 && front.length >= 5.5 && !front.balcony &&
        roll(166) < 0.22 + block.varanda * 0.55) {
      const side = door < front.length / 2 ? 1 : -1;
      const u = clamp16(door + side * 2.1, 1.6, front.length - 1.6);
      const slabY = base + Math.min(3.05, building.height * 0.46);
      if (maxAdvance >= 1.0) {
        const depth = Math.min(0.95, maxAdvance - 0.15);
        box("varanda-laje", u, depth / 2, 1.35, depth / 2,
          slabY, slabY + 0.12, "concrete", "above");
        quad("varanda-gradil", u, depth, 1.35,
          slabY + 0.12, slabY + 0.98, "dark", "above");
        for (const du of [-1.35, -0.45, 0.45, 1.35]) {
          quad("varanda-barra", u + du, depth, 0.025,
            slabY + 0.12, slabY + 0.98, "dark", "above");
        }
        sig.push("varanda");
      } else {
        quad("julieta-gradil", u, 0.16, 1.05,
          slabY + 0.05, slabY + 0.92, "dark", "above");
        sig.push("julieta");
      }
    }
    // AC genérico de fachada (caixa + grelha, sem marca), alto o
    // bastante p/ não virar degrau nem bloquear a calçada.
    if (roll(167) < 0.18 + block.clutter * 0.5 && front.length >= 4.5) {
      const side = roll(168) < 0.5 ? -1 : 1;
      const u = clamp16(door + side * (1.9 + roll(169) * 1.6),
        0.8, front.length - 0.8);
      const y = base + Math.min(building.height - 1.0, 2.55);
      if (y > base + 2.15 && Math.abs(u - door) > 1.3) {
        box("ac-generico", u, 0.17, 0.42, 0.17,
          y, y + 0.58, "concrete", "above");
        quad("ac-grelha", u, 0.35, 0.36, y + 0.08, y + 0.5, "dark");
        sig.push("ac");
      }
    }
    // Topo: caixa d'água genérica + antena, dentro da planta com
    // margem. Em telhado inclinado a caixa fica baixa junto à
    // cumeeira aproximada (wallTop); em laje, sobre a laje.
    if (roll(170) < 0.3 + block.clutter * 0.55) {
      const p = roofPoint(0.28 + roll(171) * 0.44, 2.6, 1.15);
      if (p) {
        const topY = front.wallTop +
          (front.roofForm === "flat" ? 0.05 : 0.55);
        box("caixa-dagua", p.u, p.v, 0.62, 0.62,
          topY, topY + 0.85, roll(172) < 0.5 ? "concrete" : "wall",
          "above");
        box("caixa-dagua-tampa", p.u, p.v, 0.68, 0.68,
          topY + 0.85, topY + 0.95, "plinth", "above");
        sig.push("caixa-dagua");
      }
    }
    if (roll(173) < 0.16 + block.clutter * 0.42) {
      const p = roofPoint(0.18 + roll(174) * 0.64, 3.4, 0.55);
      if (p) {
        const topY = front.wallTop +
          (front.roofForm === "flat" ? 0.05 : 0.7);
        box("antena-mastro", p.u, p.v, 0.035, 0.035,
          topY, topY + 2.3, "metal", "above");
        box("antena-barra", p.u, p.v, 0.55, 0.03,
          topY + 1.95, topY + 2.02, "metal", "above");
        box("antena-barra2", p.u, p.v, 0.4, 0.03,
          topY + 1.55, topY + 1.62, "metal", "above");
        sig.push("antena");
      }
    }
    // Terraço em laje baixa: pergolado leve + gradil de borda
    // recuado da fachada (dentro da planta), sem inventar uso.
    if (front.roofForm === "flat" && building.height <= 9.5 &&
        roll(175) < block.terrace * 0.55) {
      const p = roofPoint(0.5, 2.2, 1.7);
      if (p) {
        const y = front.wallTop + 0.05;
        for (const du of [-1.5, 1.5]) {
          for (const dv of [-1.1, 1.1]) {
            box("pergolado-pilar", p.u + du, p.v + dv, 0.07, 0.07,
              y, y + 2.15, "wood", "above");
          }
        }
        for (const dv of [-1.1, 0, 1.1]) {
          box("pergolado-viga", p.u, p.v + dv, 1.65, 0.06,
            y + 2.15, y + 2.28, "wood", "above");
        }
        sig.push("terraco");
      }
    }
    if (cls === "conjunto") {
      // Bloco repetido com variação: faixa de embasamento, bicicletário
      // genérico no recuo comprovado e caixa d'água maior de bloco.
      quad("conjunto-embasamento", front.length / 2, 0.05,
        front.length / 2 - 0.3, base + 0.05, base + 0.85, "plinth");
      if (setback && roll(176) < 0.6) {
        const side = door < front.length / 2 ? -1 : 1;
        const u = clamp16(door + side * 3.4, 1.4, front.length - 1.4);
        const v = Math.min(maxAdvance - 0.3, 1.5);
        if (v > 0.6 && Math.abs(u - door) > 2.2) {
          for (let i = 0; i < 3; i++) {
            box("bicicletario", u - 0.8 + i * 0.8, v, 0.04, 0.34,
              base, base + 0.72, "metal", "solid");
          }
          sig.push("bicicletario");
        }
      }
      sig.push(`bloco-${Math.floor(block.gate * 4)}`);
    }
  }

  if (cls === "torre") {
    const floors = clamp16(Math.round(building.height / 2.95), 4, 40);
    // Embasamento/pilotis: com recuo comprovado, laje de embasamento
    // + pilotis genéricos na frente (garagem/portaria sem nome);
    // sem recuo, só faixa de embasamento rente à fachada.
    quad("torre-embasamento", front.length / 2, 0.06,
      front.length / 2 - 0.25, base + 0.05, base + 1.05, "plinth");
    if (maxAdvance >= 1.6 && front.length >= 10) {
      const depth = Math.min(2.2, maxAdvance - 0.25);
      box("embasamento-laje", front.length / 2, depth / 2,
        front.length / 2 - 0.6, depth / 2,
        base + 3.05, base + 3.28, "concrete", "above");
      const cols = clamp16(Math.floor(front.length / 4.2), 2, 6);
      for (let i = 0; i < cols; i++) {
        const u = 1.2 + (i / Math.max(1, cols - 1)) *
          (front.length - 2.4);
        if (Math.abs(u - door) < 1.1) continue;
        box("pilotis", u, depth - 0.28, 0.24, 0.24,
          base - 0.05, base + 3.05, "concrete", "solid");
      }
      // Piso do embasamento transponível (sem degrau de garagem).
      add({
        kind: "embasamento-piso", shape: "ground",
        u: front.length / 2, v: depth / 2,
        halfU: front.length / 2 - 0.6, halfV: depth / 2,
        y0: base + 0.04, y1: base + 0.04, color: "concrete",
        collider: "steppable", tris: 2,
      });
      sig.push("pilotis");
    }
    // Garagem genérica: vão escuro + grade de barras, longe da
    // porta, sem placa/nome. Sólida no plano da fachada (prédio
    // já é sólido; colisor casa com o desenho).
    if (front.length >= 13 && roll(180) < 0.72) {
      const side = door < front.length / 2 ? 1 : -1;
      const u = clamp16(door + side * (4.6 + roll(181) * 2),
        2.0, front.length - 2.0);
      if (Math.abs(u - door) > 3.4) {
        quad("garagem-vao", u, 0.07, 1.75,
          base + 0.05, base + 2.45, "dark", "solid");
        for (let i = -3; i <= 3; i++) {
          quad("garagem-grade", u + i * 0.48, 0.11, 0.035,
            base + 0.05, base + 2.45, "metal");
        }
        quad("garagem-verga", u, 0.12, 1.9,
          base + 2.45, base + 2.62, "trim");
        sig.push("garagem");
      }
    }
    // Varandas por pavimento amostrado + esquadria/brise: ritmo
    // típico declarado, teto duro — torre alta não detalha só os
    // primeiros andares nem estoura o orçamento.
    const bays = clamp16(Math.floor(front.length / 3.6), 1, 4);
    const sampledFloors = Math.min(floors - 1, derived ? 4 : 5);
    const varandaDepth = maxAdvance >= 1.0 ? 0.85 : 0;
    for (let f = 0; f < sampledFloors; f++) {
      // Pavimentos 1-2 já têm sacada/julieta do estilo; a
      // varanda do Refino 16 sobe p/ os demais sem duplicar laje.
      const floor = Math.min(floors - 1, 3 + Math.floor(
        (f / Math.max(1, sampledFloors)) * Math.max(1, floors - 4)));
      const slabY = base + floor * 2.95 + 0.42;
      if (slabY > front.wallTop - 1.2) continue;
      for (let b = 0; b < bays; b++) {
        if (seeded16(building.id + floor * 131 + b * 17, 182) <
            0.24 - block.varanda * 0.12) continue;
        const u = ((b + 0.5) / bays) * front.length;
        if (varandaDepth > 0) {
          box("torre-varanda-laje", u, varandaDepth / 2, 1.25,
            varandaDepth / 2, slabY, slabY + 0.11, "concrete", "above");
          quad("torre-varanda-gradil", u, varandaDepth, 1.25,
            slabY + 0.11, slabY + 0.95,
            roll(183) < 0.5 ? "glass" : "dark", "above");
        } else {
          quad("torre-julieta", u, 0.15, 1.05,
            slabY + 0.05, slabY + 0.9, "dark", "above");
        }
        // Esquadria: montante vertical do vão (sem vidro novo).
        quad("torre-esquadria", u, 0.09, 0.045,
          slabY + 0.35, slabY + 1.85, "trim");
      }
    }
    sig.push(varandaDepth > 0 ? "varandas" : "julietas");
    // Brise vertical contido num trecho da frente (sombra/vento
    // passivo típico, sem inventar fachada real).
    if (roll(184) < 0.2 + block.varanda * 0.4 && front.length >= 12) {
      const fins = clamp16(Math.floor(front.length / 2.4), 3, 7);
      for (let i = 0; i < fins; i++) {
        const u = 1.4 + (i / Math.max(1, fins - 1)) *
          (front.length - 2.8);
        box("brise", u, 0.22, 0.05, 0.22,
          base + 3.4, Math.min(front.wallTop - 0.4, base + 12.5),
          "trim", "above");
      }
      sig.push("brise");
    }
    // Topo: casa de máquinas + caixa d'água + mastro/para-raios,
    // dentro da planta com margem; sem nome de edifício.
    const p = roofPoint(0.32 + roll(185) * 0.36, 3.2, 1.9);
    if (p) {
      const y = front.wallTop + 0.05;
      box("casa-maquinas", p.u, p.v, 1.7, 1.35,
        y, y + 2.15, "wall", "above");
      box("casa-maquinas-cobertura", p.u, p.v, 1.82, 1.47,
        y + 2.15, y + 2.3, "plinth", "above");
      sig.push("topo");
    }
    const p2 = roofPoint(0.72 - roll(186) * 0.3, 4.4, 1.25);
    if (p2 && (!p || Math.hypot(p2.u - p.u, p2.v - p.v) > 3.2)) {
      const y = front.wallTop + 0.05;
      box("torre-caixa-dagua", p2.u, p2.v, 0.95, 0.95,
        y, y + 1.25, "concrete", "above");
      box("torre-caixa-tampa", p2.u, p2.v, 1.03, 1.03,
        y + 1.25, y + 1.38, "plinth", "above");
      sig.push("caixa-topo");
    }
    if (roll(187) < 0.55) {
      const p3 = roofPoint(0.5, 5.2, 0.6);
      if (p3) {
        const y = front.wallTop + 0.05;
        box("mastro-topo", p3.u, p3.v, 0.04, 0.04,
          y, y + 3.4, "metal", "above");
        sig.push("mastro");
      }
    }
    // Sombra de contato do embasamento (faixa escura rente ao
    // chão no recuo; sem recuo, rente à fachada sem invadir).
    if (maxAdvance >= 0.7) {
      add({
        kind: "sombra-contato", shape: "ground",
        u: front.length / 2, v: Math.min(maxAdvance, 1.4) / 2,
        halfU: front.length / 2 - 0.4,
        halfV: Math.min(maxAdvance, 1.4) / 2,
        y0: base + 0.025, y1: base + 0.025, color: "dark",
        collider: "steppable", tris: 2,
      });
    }
  }

  const maxProtrusion = pieces.reduce(
    (m, p) => Math.max(m, p.v + p.halfV), 0);
  return {
    cls, pieces, tris,
    colliders: pieces.filter((p) => p.collider !== "none" &&
      p.collider !== "steppable").length,
    signature: sig.join("+"),
    maxProtrusion, reasons,
  };
}

// ------------------------------------------------------------------
// Orla/rio/mangue/estuário (P-orla): só onde a área OSM comprova
// água/praia/mangue. Sem área, sem peça — geografia fora do recorte
// não é inventada. Barco só em água larga comprovada (ponto com
// >=13 m de margem), mobiliário só na margem junto a via real.
// ------------------------------------------------------------------

export interface ShorePiece {
  kind: string;
  shape: "box" | "strip";
  x: number;
  z: number;
  /** Eixo u = (sin yaw, cos yaw); v = (cos yaw, -sin yaw). */
  yaw: number;
  halfU: number;
  halfV: number;
  y0: number;
  y1: number;
  color: ColorRole;
  collider: FacadePiece["collider"];
  tris: number;
  areaKind: string;
}

export interface ShorePlan16 {
  pieces: ShorePiece[];
  tris: number;
  colliders: number;
  counts: Record<string, number>;
  areasSeen: Record<string, number>;
}

const SHORE_KINDS = new Set(["water", "beach", "wetland", "mangrove"]);

export function planShore16(
  areas: AreaLike16[],
  roads: RoadLike[],
  buildings: BuildingLike[],
  heightAt: (x: number, z: number) => number = () => 0,
): ShorePlan16 {
  const pieces: ShorePiece[] = [];
  const counts: Record<string, number> = {};
  const areasSeen: Record<string, number> = {};
  let tris = 0;
  const add = (piece: ShorePiece): boolean => {
    if (tris + piece.tris > REFINO16_CAPS.shoreTris) return false;
    pieces.push(piece);
    tris += piece.tris;
    counts[piece.kind] = (counts[piece.kind] ?? 0) + 1;
    return true;
  };
  // Segmentos de via p/ distância (mobiliário/barco fora da pista).
  const segs: { ax: number; az: number; bx: number; bz: number;
    half: number }[] = [];
  for (const road of roads) {
    for (let i = 0; i + 1 < road.points.length; i++) {
      segs.push({
        ax: road.points[i][0], az: road.points[i][2],
        bx: road.points[i + 1][0], bz: road.points[i + 1][2],
        half: road.width / 2,
      });
    }
  }
  const roadClearance = (x: number, z: number):
    { dist: number; half: number } => {
    let best = Infinity, half = 3;
    for (const s of segs) {
      if (Math.abs(s.ax - x) > 90 && Math.abs(s.bx - x) > 90) continue;
      if (Math.abs(s.az - z) > 90 && Math.abs(s.bz - z) > 90) continue;
      const dx = s.bx - s.ax, dz = s.bz - s.az;
      const len2 = dx * dx + dz * dz || 1;
      const t = clamp16(((x - s.ax) * dx + (z - s.az) * dz) / len2, 0, 1);
      const d = Math.hypot(x - s.ax - dx * t, z - s.az - dz * t);
      if (d < best) { best = d; half = s.half; }
    }
    return { dist: best, half };
  };
  // Grade de plantas p/ mobiliário não nascer dentro de prédio.
  const buildingGrid = new Map<string, BuildingLike[]>();
  for (const b of buildings) {
    const xs = b.polygon.map((p) => p[0]);
    const zs = b.polygon.map((p) => p[1]);
    const key = `${Math.floor(Math.min(...xs) / 64)},` +
      `${Math.floor(Math.min(...zs) / 64)}`;
    const list = buildingGrid.get(key) ?? [];
    list.push(b);
    buildingGrid.set(key, list);
  }
  const insideBuilding = (x: number, z: number): boolean => {
    for (let gx = -1; gx <= 1; gx++) {
      for (let gz = -1; gz <= 1; gz++) {
        const key = `${Math.floor(x / 64) + gx},${Math.floor(z / 64) + gz}`;
        for (const b of buildingGrid.get(key) ?? []) {
          if (pointInPolygon16(x, z, b.polygon)) return true;
        }
      }
    }
    return false;
  };

  const shoreAreas = areas.filter((a) => SHORE_KINDS.has(a.kind) &&
    a.polygon.length >= 3);
  for (const area of shoreAreas) {
    areasSeen[area.kind] = (areasSeen[area.kind] ?? 0) + 1;
  }
  // Barcos primeiro (prioridade, teto pequeno): água larga provada.
  let boats = 0;
  const watersByArea = shoreAreas
    .filter((a) => a.kind === "water")
    .sort((a, b) => polygonArea16(b.polygon) - polygonArea16(a.polygon));
  for (const area of watersByArea) {
    if (boats >= REFINO16_CAPS.shoreBoats) break;
    if (polygonArea16(area.polygon) < 7000) continue;
    const xs = area.polygon.map((p) => p[0]);
    const zs = area.polygon.map((p) => p[1]);
    let best: { x: number; z: number; d: number } | null = null;
    for (let x = Math.min(...xs) + 6; x < Math.max(...xs); x += 6) {
      for (let z = Math.min(...zs) + 6; z < Math.max(...zs); z += 6) {
        const d = signedDistToPolygon16(x, z, area.polygon);
        if (d >= 13 && (!best || d > best.d)) best = { x, z, d };
      }
    }
    if (!best) continue;
    const road = roadClearance(best.x, best.z);
    if (road.dist < road.half + 13) continue;
    const yaw = seeded16(Math.round(best.x), Math.round(best.z)) *
      Math.PI;
    const y = area.base + 0.05;
    const boat: ShorePiece[] = [
      { kind: "barco-casco", shape: "box", x: best.x, z: best.z, yaw,
        halfU: 3.4, halfV: 1.05, y0: y - 0.25, y1: y + 0.75,
        color: "wood", collider: "solid", tris: 10, areaKind: "water" },
      { kind: "barco-proa", shape: "box",
        x: best.x + Math.sin(yaw) * 3.9, z: best.z + Math.cos(yaw) * 3.9,
        yaw, halfU: 0.85, halfV: 0.55, y0: y - 0.1, y1: y + 0.85,
        color: "wood", collider: "solid", tris: 10, areaKind: "water" },
      { kind: "barco-cabine", shape: "box",
        x: best.x - Math.sin(yaw) * 0.7, z: best.z - Math.cos(yaw) * 0.7,
        yaw, halfU: 1.15, halfV: 0.8, y0: y + 0.75, y1: y + 1.95,
        color: "concrete", collider: "solid", tris: 10,
        areaKind: "water" },
      { kind: "barco-mastro", shape: "box",
        x: best.x + Math.sin(yaw) * 1.5, z: best.z + Math.cos(yaw) * 1.5,
        yaw, halfU: 0.05, halfV: 0.05, y0: y + 0.7, y1: y + 4.4,
        color: "metal", collider: "above", tris: 10, areaKind: "water" },
    ];
    if (boat.every((p) => add(p))) boats++;
  }

  for (const area of shoreAreas) {
    const poly = area.polygon;
    const areaM2 = polygonArea16(poly);
    // Faixas de margem: espuma/areia molhada/lama DENTRO da área
    // comprovada, ao longo das arestas reais, subdivididas.
    let stripBudget = area.kind === "water" ? 46 : 60;
    for (let i = 0; i < poly.length && stripBudget > 0; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 7) continue;
      const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
      // Normal p/ dentro: testa os dois lados contra o polígono.
      let nx = uz, nz = -ux;
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      if (!pointInPolygon16(mx + nx * 1.4, mz + nz * 1.4, poly)) {
        nx = -nx; nz = -nz;
      }
      const steps = Math.min(6, Math.floor(len / 13));
      for (let s = 0; s < steps && stripBudget > 0; s++) {
        const t = (s + 0.5) / steps;
        const cx = a[0] + (b[0] - a[0]) * t;
        const cz = a[1] + (b[1] - a[1]) * t;
        const segLen = Math.min(len / steps, 16);
        const yaw = Math.atan2(ux, uz);
        if (area.kind === "water") {
          // Lama de margem + espuma fina na linha d'água.
          if (add({
            kind: "margem-lama", shape: "strip",
            x: cx + nx * 1.5, z: cz + nz * 1.5, yaw,
            halfU: segLen / 2, halfV: 1.5,
            y0: area.base + 0.045, y1: area.base + 0.045,
            color: "mud", collider: "steppable", tris: 2,
            areaKind: area.kind,
          })) stripBudget--;
          if (add({
            kind: "espuma-margem", shape: "strip",
            x: cx + nx * 0.45, z: cz + nz * 0.45, yaw,
            halfU: segLen / 2, halfV: 0.42,
            y0: area.base + 0.075, y1: area.base + 0.075,
            color: "foam", collider: "steppable", tris: 2,
            areaKind: area.kind,
          })) stripBudget--;
        } else if (area.kind === "beach") {
          // Refino 54: espuma/areia molhada só na aresta de linha
          // d'água (fora da praia é terreno bem mais baixo/água),
          // nunca no fundo do calçadão — mancha branca flutuante.
          const outH = heightAt(cx - nx * 3, cz - nz * 3);
          const inH = heightAt(cx + nx * 3, cz + nz * 3);
          if (outH > inH - 0.25) continue;
          // Refino 55: aresta de linha d'água não basta — na Praia
          // dos Milagres as 4 faixas que passavam estavam com o
          // centro a 0,83–1,16 m de cota (plano do mar: 0,35 m),
          // espuma branca sobre areia seca a 0,34 m do terreno.
          // Espuma/areia molhada só perto do nível do mar; a
          // espuma do shader do oceano cobre a linha d'água real.
          if (heightAt(cx + nx * 0.4, cz + nz * 0.4) > 0.65) continue;
          const y = Math.min(
            heightAt(cx + nx * 1.6, cz + nz * 1.6),
            heightAt(cx - nx * 0.2, cz - nz * 0.2)) + 0.30;
          if (add({
            kind: "areia-molhada", shape: "strip",
            x: cx + nx * 1.6, z: cz + nz * 1.6, yaw,
            halfU: segLen / 2, halfV: 1.6, y0: y, y1: y,
            color: "wetSand", collider: "steppable", tris: 2,
            areaKind: area.kind,
          })) stripBudget--;
          const y2 = heightAt(cx + nx * 0.4, cz + nz * 0.4) + 0.34;
          if (add({
            kind: "espuma-praia", shape: "strip",
            x: cx + nx * 0.4, z: cz + nz * 0.4, yaw,
            halfU: segLen / 2, halfV: 0.4, y0: y2, y1: y2,
            color: "foam", collider: "steppable", tris: 2,
            areaKind: area.kind,
          })) stripBudget--;
        } else {
          // Mangue/wetland: canal de lama na borda da área.
          const y = heightAt(cx + nx * 1.3, cz + nz * 1.3) + 0.30;
          if (add({
            kind: "canal-lama", shape: "strip",
            x: cx + nx * 1.3, z: cz + nz * 1.3, yaw,
            halfU: segLen / 2, halfV: 1.3, y0: y, y1: y,
            color: "mud", collider: "steppable", tris: 2,
            areaKind: area.kind,
          })) stripBudget--;
        }
      }
    }
    // Mangue: raiz escora + tronco + copa dentro da área, grade
    // com jitter determinístico e margem da borda/via/prédio.
    if (area.kind === "mangrove" || area.kind === "wetland") {
      const xs = poly.map((p) => p[0]);
      const zs = poly.map((p) => p[1]);
      let placed = 0;
      const maxTrees = Math.min(70, Math.floor(areaM2 / 260));
      for (let gx = Math.min(...xs) + 5;
           gx < Math.max(...xs) && placed < maxTrees; gx += 10) {
        for (let gz = Math.min(...zs) + 5;
             gz < Math.max(...zs) && placed < maxTrees; gz += 10) {
          const jx = gx + (seeded16(Math.round(gx), Math.round(gz)) - 0.5) * 6;
          const jz = gz + (seeded16(Math.round(gz), Math.round(gx)) - 0.5) * 6;
          if (signedDistToPolygon16(jx, jz, poly) < 2.2) continue;
          if (insideBuilding(jx, jz)) continue;
          const road = roadClearance(jx, jz);
          if (road.dist < road.half + 2.2) continue;
          const y = heightAt(jx, jz) + 0.26;
          const yaw = seeded16(Math.round(jx * 3), Math.round(jz * 3)) *
            Math.PI;
          const ok = [
            add({ kind: "mangue-lama", shape: "box", x: jx, z: jz, yaw,
              halfU: 1.25, halfV: 1.05, y0: y - 0.18, y1: y + 0.16,
              color: "mud", collider: "steppable", tris: 10,
              areaKind: area.kind }),
            add({ kind: "mangue-raiz", shape: "box", x: jx, z: jz, yaw,
              halfU: 0.55, halfV: 0.55, y0: y, y1: y + 0.85,
              color: "wood", collider: "solid", tris: 10,
              areaKind: area.kind }),
            add({ kind: "mangue-tronco", shape: "box", x: jx, z: jz, yaw,
              halfU: 0.14, halfV: 0.14, y0: y + 0.6, y1: y + 2.5,
              color: "wood", collider: "solid", tris: 10,
              areaKind: area.kind }),
            add({ kind: "mangue-copa", shape: "box", x: jx, z: jz, yaw,
              halfU: 1.55, halfV: 1.35, y0: y + 2.25, y1: y + 3.9,
              color: "greenDark", collider: "above", tris: 10,
              areaKind: area.kind }),
          ].every(Boolean);
          if (ok) placed++;
        }
      }
    }
  }

  // Calçadão/mobiliário de margem: banco + balizador no lado de
  // terra, só onde via real passa junto (distância comprovada),
  // fora da água, fora de prédio e fora da pista.
  let furniture = 0;
  for (const area of shoreAreas) {
    if (furniture >= 36) break;
    const poly = area.polygon;
    for (let i = 0; i < poly.length && furniture < 36; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 18) continue;
      const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
      let nx = uz, nz = -ux;
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      // Normal p/ terra = lado de fora da área de água/praia.
      if (pointInPolygon16(mx + nx * 2.4, mz + nz * 2.4, poly)) {
        nx = -nx; nz = -nz;
      }
      for (const t of [0.3, 0.7]) {
        if (furniture >= 36) break;
        const x = a[0] + (b[0] - a[0]) * t + nx * 2.6;
        const z = a[1] + (b[1] - a[1]) * t + nz * 2.6;
        if (pointInPolygon16(x, z, poly)) continue;
        if (insideBuilding(x, z)) continue;
        const road = roadClearance(x, z);
        if (road.dist < road.half + 1.1 || road.dist > road.half + 8) {
          continue;
        }
        const y = heightAt(x, z) + 0.30;
        const yaw = Math.atan2(ux, uz);
        const ok = add({
          kind: "banco-margem", shape: "box", x, z, yaw,
          halfU: 0.95, halfV: 0.30, y0: y + 0.42, y1: y + 0.52,
          color: "wood", collider: "solid", tris: 10,
          areaKind: area.kind,
        }) && add({
          kind: "banco-margem-pes", shape: "box", x, z, yaw,
          halfU: 0.85, halfV: 0.24, y0: y, y1: y + 0.42,
          color: "concrete", collider: "solid", tris: 10,
          areaKind: area.kind,
        }) && add({
          kind: "balizador-margem", shape: "box",
          x: x + ux * 2.2, z: z + uz * 2.2, yaw,
          halfU: 0.11, halfV: 0.11, y0: y, y1: y + 0.78,
          color: "concrete", collider: "solid", tris: 10,
          areaKind: area.kind,
        });
        if (ok) furniture++;
      }
    }
  }

  return {
    pieces, tris,
    colliders: pieces.filter((p) => p.collider === "solid" ||
      p.collider === "soft" || p.collider === "above").length,
    counts, areasSeen,
  };
}

// ------------------------------------------------------------------
// Presença comercial/serviço e fluxo de repartição (fundação).
// Estado inicial SEMPRE desativado. Ativar exige aceite explícito
// de quem responde pelo lugar (consentimento registrado fora do
// núcleo); sem aceite, nenhuma transição p/ ativado acontece e
// nenhuma oferta/catálogo/pedido/protocolo real é simulado.
// ------------------------------------------------------------------

export type PresenceState =
  | "desativado" | "aguardando-aceite" | "ativado" | "suspenso";

export type PresenceKind =
  | "comercio" | "servico" | "reparticao" | "cultura";

export interface Presence {
  kind: PresenceKind;
  state: PresenceState;
  /** true só depois de aceite registrado (nunca por padrão). */
  consentRecorded: boolean;
  /** Catálogo só existe se o comerciante fornecer após o aceite. */
  catalogProvided: boolean;
}

export function initialPresence(kind: PresenceKind): Presence {
  return {
    kind, state: "desativado",
    consentRecorded: false, catalogProvided: false,
  };
}

export function transitionPresence(
  presence: Presence,
  action: "solicitar-aceite" | "registrar-aceite" | "suspender" |
    "reativar" | "desativar",
): Presence {
  switch (action) {
    case "solicitar-aceite":
      return presence.state === "desativado"
        ? { ...presence, state: "aguardando-aceite" } : presence;
    case "registrar-aceite":
      // Único caminho p/ ativado: aceite de quem responde pelo lugar.
      return presence.state === "aguardando-aceite"
        ? { ...presence, state: "ativado", consentRecorded: true }
        : presence;
    case "suspender":
      return presence.state === "ativado"
        ? { ...presence, state: "suspenso" } : presence;
    case "reativar":
      return presence.state === "suspenso" && presence.consentRecorded
        ? { ...presence, state: "ativado" } : presence;
    case "desativar":
      return {
        ...presence, state: "desativado",
        consentRecorded: false, catalogProvided: false,
      };
  }
}

/**
 * Mensagem do ponto de interação (balcão/atendente genérico).
 * Sem aceite: explica a desativação, sem inventar oferta.
 * Repartição: fluxo demonstrativo declarado, sem vínculo oficial
 * e sem dado pessoal/protocolo real.
 */
export function presenceMessage(
  presence: Presence,
  flow?: "informacao" | "protocolo" | "agendamento",
): string {
  if (presence.kind === "reparticao") {
    if (presence.state !== "ativado") {
      const base = "Atendimento demonstrativo, sem vínculo oficial: " +
        "setor, balcão e atendente genéricos.";
      if (flow === "informacao") {
        return `${base} Informação geral: procure a recepção e a ` +
          "placa Senha; nenhum dado pessoal é pedido aqui.";
      }
      if (flow === "protocolo") {
        return `${base} Protocolo aqui é só demonstração do fluxo ` +
          "(recepção → triagem → setor); nada é protocolado de verdade.";
      }
      if (flow === "agendamento") {
        return `${base} Agendamento aqui é só demonstração; ` +
          "nenhum horário real é reservado.";
      }
      return `${base} Fale com o balcão p/ ver o fluxo de ` +
        "informação, protocolo e agendamento demonstrativos.";
    }
    return "Presença ativada com aceite registrado: o atendimento " +
      "real depende da integração autorizada do órgão.";
  }
  if (presence.kind === "cultura") {
    // Refino 19: igreja/museu/mercado cultural genérico. Sem
    // aceite de quem responde pelo lugar não há visitação,
    // ingresso, horário nem vínculo afirmados.
    if (presence.state !== "ativado") {
      return "Atendimento demonstrativo, sem vínculo com o lugar: " +
        "atendente e balcão genéricos. Visitação/horário reais só " +
        "com aceite de quem responde pelo ponto.";
    }
    return "Presença ativada com aceite registrado: a visitação " +
      "real depende da integração autorizada do lugar.";
  }
  if (presence.state !== "ativado") {
    return "Presença desativada: este ponto só ativa com o aceite " +
      "de quem responde pelo estabelecimento. Sem catálogo, " +
      "preço ou pedido enquanto não houver aceite.";
  }
  if (!presence.catalogProvided) {
    return "Presença ativada com aceite, mas o catálogo ainda não " +
      "foi fornecido pelo comerciante: nada p/ vender aqui ainda.";
  }
  return "Presença ativada com catálogo fornecido pelo comerciante.";
}

// ------------------------------------------------------------------
// Interior comercial genérico: tipologia por categoria OSM real,
// mesma honestidade do Refino 15 (planta real, layout declarado,
// sem nome/marca/catálogo/preço). Caixa nasce vazio/desativado.
// ------------------------------------------------------------------

export type CommerceInteriorType =
  | "loja" | "mercado" | "restaurante" | "servico";

const COMMERCE_CATEGORY: Record<string, CommerceInteriorType> = {
  clothes: "loja", furniture: "loja", hardware: "loja",
  department_store: "loja", gift: "loja", books: "loja",
  kiosk: "loja", watches: "loja", pet: "loja", handicraft: "loja",
  fishing: "loja", bicycle_rental: "loja", yes: "loja",
  supermarket: "mercado",
  restaurant: "restaurante", cafe: "restaurante", pub: "restaurante",
  bar: "restaurante", fast_food: "restaurante", bakery: "restaurante",
  ice_cream: "restaurante", food_court: "restaurante",
  seafood: "restaurante", bbq: "restaurante",
  hairdresser: "servico", lottery: "servico", bank: "servico",
  pharmacy: "servico", dry_cleaning: "servico", craft: "servico",
  lawyer: "servico", fuel: "servico", coworking_space: "servico",
};

export function commerceInteriorType(
  place: { category?: string },
): CommerceInteriorType | null {
  return place.category
    ? COMMERCE_CATEGORY[place.category] ?? null : null;
}

export interface CommerceAssessment {
  type: CommerceInteriorType;
  eligible: boolean;
  reasons: string[];
  area: number;
  poiDistance: number;
  depth: number;
  width: number;
  /** Presença nasce desativada; aceite é ato externo ao núcleo. */
  presence: Presence;
}

export function assessCommerceInterior(args: {
  place: { category?: string; x: number; z: number };
  polygon: Vec2[];
  facade: Vec2;
  outward: Vec2;
  roadDistance: number;
  roadFacing: number;
  steppable: boolean;
}): CommerceAssessment | null {
  const type = commerceInteriorType(args.place);
  if (!type) return null;
  const area = polygonArea16(args.polygon);
  const poiDistance = Math.max(0,
    -signedDistToPolygon16(args.place.x, args.place.z, args.polygon));
  const ux = -args.outward[0], uz = -args.outward[1];
  const vx = -uz, vz = ux;
  let depth = 0, vMin = Infinity, vMax = -Infinity;
  for (const [x, z] of args.polygon) {
    const du = (x - args.facade[0]) * ux + (z - args.facade[1]) * uz;
    const dv = (x - args.facade[0]) * vx + (z - args.facade[1]) * vz;
    depth = Math.max(depth, du);
    vMin = Math.min(vMin, dv);
    vMax = Math.max(vMax, dv);
  }
  const width = vMax - vMin;
  const reasons: string[] = [];
  if (area < 35) reasons.push("planta<35m2");
  if (depth < 5) reasons.push("profundidade<5m");
  if (width < 4.5) reasons.push("largura<4.5m");
  const strong = poiDistance === 0 || poiDistance <= 8 ||
    (poiDistance <= 15 && area >= 250);
  if (!strong) reasons.push("poi-sem-planta-forte");
  if (!Number.isFinite(args.roadDistance) || args.roadDistance > 40) {
    reasons.push("rua-nao-comprovada");
  }
  if (args.roadFacing < 0.02) reasons.push("porta-sem-frente-pra-rua");
  if (!args.steppable) reasons.push("soleira-nao-transponivel");
  return {
    type, eligible: reasons.length === 0, reasons,
    area, poiDistance, depth, width,
    presence: initialPresence(type === "servico" ? "servico" : "comercio"),
  };
}

/**
 * Câmera Ombro (P1): quadro que mantém o avatar visível mesmo com
 * a distância encurtada pela parede. Offset lateral cai junto com
 * a distância e o olhar mistura avatar→frente, nunca só a frente.
 */
export function shoulderCameraFrame(dist: number): {
  offset: number; lookBlend: number; wantedDist: number;
} {
  const wantedDist = 3.8;
  const d = clamp16(dist, 0.55, wantedDist);
  return {
    // 0,85 m fixo empurrava o avatar p/ fora do quadro no retrato
    // quando a parede encurtava a câmera; agora escala com ela.
    offset: 0.55 * clamp16(d / wantedDist, 0.25, 1),
    // 0 = olhar no avatar, 1 = olhar 7 m à frente. Com câmera
    // curta o olhar volta p/ o avatar (ele nunca sai do quadro).
    lookBlend: clamp16((d - 1.1) / 2.7, 0, 1) * 0.72,
    wantedDist,
  };
}
