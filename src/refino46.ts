import * as THREE from "three";
/**
 * Refino 46 — verificação visual completa do preview 44
 * (45 atalhos, orla, interiores, comparação com fotos reais/
 * Google Maps SOMENTE como referência visual declarada; nada
 * extraído). Correções na causa, sem inventar lugar/fachada:
 * marco só onde POI/planta/área reais comprovam, tipologia
 * genérica sem marca/logo; bairro sem landmark no recorte é
 * lacuna declarada, nunca spawn inventado.
 */
/** Pouso 46: veto duro planta/lote/verde/meio-de-via/copa. */
export function landingVerdict46(a: {
  paved: boolean; inBuilding: boolean; inLotOrGreen: boolean;
  roadCenterDistM: number; roadHalfM: number; clearanceM: number;
  distToPlaceM: number; namedRoad: boolean; walkM: number;
  beachProved?: boolean;
}) {
  const reasons: string[] = [];
  if (!a.paved && !a.beachProved) reasons.push("sem-pavimento-provado");
  if (a.inBuilding) reasons.push("dentro-de-planta");
  if (a.inLotOrGreen) reasons.push("lote-ou-verde");
  if (!a.beachProved && a.roadCenterDistM < a.roadHalfM - 0.25)
    reasons.push("meio-da-via");
  if (a.clearanceM < 1.15) reasons.push("sem-folga-copa-parede");
  const accept = reasons.length === 0;
  const score = accept
    ? 100 - Math.min(70, a.distToPlaceM * 0.55) +
      (a.namedRoad ? 8 : 0) + Math.min(6, a.walkM * 2) +
      Math.min(5, a.clearanceM)
    : -Infinity;
  return { accept, score, reasons };
}
export const NORTH_GAP46 = [
  "Bairro Novo", "Casa Caiada", "Rio Doce", "Jardim Atlântico",
  "Fragoso",
] as const;
export const NORTH_GAP_NOTE46 =
  "Sem landmark de bairro no recorte carregado (só rua/comércio " +
  "com nome parecido): lacuna declarada, nenhum spawn inventado. " +
  "Expandir exige novo recorte OSM/PE3D conferido.";
/** Alias de busca provado pelo dado: POI real "Convento São
 * Bento" + planta church de mesmo nome existem na base; a busca
 * por "São Bento"/"Mosteiro de São Bento" não encontrava. */
export const SEARCH_ALIASES46: Record<string, string[]> = {
  "Convento São Bento": ["São Bento", "Mosteiro de São Bento",
    "Igreja de São Bento"],
  "Mercado da Encruzilhada": ["Mercado Encruzilhada"],
};
export function searchAlias46(name: string): string[] {
  return SEARCH_ALIASES46[name] ?? [];
}
/** Entrar 46: botão diz o alvo; porta perto vence carro. */
export function interactLabel46(a: {
  doorName: string | null; doorDistM: number; carDistM: number;
  nearCar: boolean;
}): { label: string; target: "porta" | "carro" | "nenhum" } {
  if (a.doorName && a.doorDistM <= 6 &&
      a.doorDistM <= a.carDistM + 1.5)
    return { label: `Entrar · ${a.doorName}`, target: "porta" };
  if (a.nearCar) return { label: "Entrar · carro", target: "carro" };
  if (a.doorName && a.doorDistM <= 6)
    return { label: `Entrar · ${a.doorName}`, target: "porta" };
  return { label: "Entrar", target: "nenhum" };
}
/** Orçamento 46: heap/draws contidos (5–9 FPS e ~1 GB no
 * navegador; aérea 8–9 no A56). Meta declarada, sem FPS novo. */
export function perfBudget46(touch: boolean, aerial: boolean) {
  return {
    labelCap: aerial ? 8 : touch ? 12 : 16,
    pinCap: aerial ? 0 : touch ? 60 : 120,
    streamMs: touch ? 2.2 : 3.5,
    backgroundMs: touch ? 1.8 : 3,
    shadowMap: touch ? 1024 : 2048,
    note: "Pins/rótulos/streaming contidos; heap só medido no aparelho.",
  };
}
export const INTERIOR46 = {
  floorFlat: true, exitClearM: 2.6,
  typologies: ["reparticao", "escola", "saude", "cultura",
    "comercio", "igreja"] as const,
  note: "Mobiliário genérico por tipologia, piso plano na cota " +
    "da planta, saída fora da moldura; presença desativada " +
    "sem aceite, sem órgão/catálogo/preço inventados.",
};
export const SHORE46 = {
  onlyWhereBeachArea: true,
  pieces: ["calcadao", "enrocamento", "espigao-generico",
    "coqueiro"] as const,
  note: "Só onde área beach OSM comprova orla; sem geometria " +
    "copiada de foto/Maps.",
};

interface Place46 { name: string; x: number; z: number;
  category?: string; group?: string }
interface Building46 { name?: string | null; kind?: string;
  polygon: [number, number][]; base: number; height: number }
interface Area46 { name?: string | null; kind: string;
  polygon: [number, number][]; base: number }
interface World46 { pois: Place46[]; landmarks: Place46[];
  buildings: Building46[]; areas: Area46[] }

const MAT = (c: number) => new THREE.MeshStandardMaterial(
  { color: c, roughness: 0.92 });
function box(g: THREE.Group, x: number, y: number, z: number,
  w: number, h: number, d: number, c: number, yaw = 0,
  bury = 1.4) {
  // Refino 54: base enterrada 1,4 m — overlay em cota única não
  // flutua onde o terreno cai. Refino 55: peça ELEVADA (viga,
  // telhado) passa bury=0 — enterrar viga de 0,7 m virava bloco
  // bege de 2,1 m projetado da fachada (Ribeira).
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(w, h + bury, d), MAT(c));
  m.position.set(x, y + h / 2 - bury / 2, z); m.rotation.y = yaw;
  m.castShadow = true; m.receiveShadow = true; g.add(m); return m;
}
function cyl(g: THREE.Group, x: number, y: number, z: number,
  r: number, h: number, c: number, seg = 10, bury = 1.4) {
  const m = new THREE.Mesh(
    new THREE.CylinderGeometry(r, r, h + bury, seg), MAT(c));
  m.position.set(x, y + h / 2 - bury / 2, z);
  m.castShadow = true; g.add(m);
  return m;
}
function cone(g: THREE.Group, x: number, y: number, z: number,
  r: number, h: number, c: number) {
  const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 8), MAT(c));
  m.position.set(x, y + h / 2, z); m.castShadow = true; g.add(m);
}
const centroid = (p: [number, number][]) => [
  p.reduce((s, q) => s + q[0], 0) / p.length,
  p.reduce((s, q) => s + q[1], 0) / p.length] as const;
const norm = (s: string) => s.normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * Marcos 46 por tipologia genérica onde o dado comprova o
 * lugar (POI exato e/ou planta nomeada). Não substitui a
 * planta real: acrescenta leitura do marco (torres, frontão,
 * colunata, pátio, letreiro de blocos sem texto, barracas sem
 * produto/preço). Sem POI/planta, nada nasce e a lacuna fica
 * registrada em userData.
 */
export function buildLandmarks46(world: World46,
  heightAt: (x: number, z: number) => number): THREE.Group {
  const g = new THREE.Group(); g.name = "landmarks46";
  const built: string[] = []; const gaps: string[] = [];
  const poi = (name: string) => world.pois.find(
    (p) => norm(p.name) === norm(name)) ??
    world.landmarks.find((p) => norm(p.name) === norm(name));
  const named = (name: string) => world.buildings.find(
    (b) => b.name && norm(b.name) === norm(name));
  const church = (key: string, p: Place46, towers: number,
    wall = 0xf4efe2) => {
    const y = heightAt(p.x, p.z);
    box(g, p.x, y, p.z, 11, 8.5, 3.2, wall);
    cone(g, p.x, y + 8.5, p.z, 4.6, 2.4, 0xa85a38);
    box(g, p.x, y, p.z + 1.8, 2.2, 4.2, 0.35, 0x2f4a3a);
    for (const s of towers === 2 ? [-1, 1] : [1]) {
      box(g, p.x + s * 7, y, p.z, 3.4, 14.5, 3.4, wall);
      cone(g, p.x + s * 7, y + 14.5, p.z, 2.6, 3.4, 0x9a4a32);
      box(g, p.x + s * 7, y + 10.2, p.z + 1.8, 1.4, 2.6, 0.3, 0x2e2a26);
    }
    built.push(key);
  };
  const alto = poi("Alto da Sé");
  if (alto) {
    church("alto-da-se", alto, 2);
    const y = heightAt(alto.x, alto.z);
    box(g, alto.x, y, alto.z + 10, 17, 0.9, 0.6, 0xcbb693); // mureta mirante
    [0xd94f3d, 0xe3a82b, 0x2e9cca, 0x5fa86b, 0xe07b39].forEach(
      (c, i) => box(g, alto.x - 6 + i * 3, y + 0.4, alto.z + 13,
        2.2, 1.7, 0.4, c)); // letreiro de blocos, sem texto
  } else gaps.push("alto-da-se-sem-poi");
  const bento = poi("Convento São Bento");
  if (bento && named("Convento São Bento")) {
    const [cx, cz] = centroid(named("Convento São Bento")!.polygon);
    church("sao-bento", { name: bento.name, x: cx, z: cz }, 1);
  } else gaps.push("sao-bento-sem-planta-nomeada");
  const francisco = poi("Convento e Igreja de São Francisco");
  if (francisco && named("Convento e Igreja de São Francisco")) {
    const [cx, cz] = centroid(
      named("Convento e Igreja de São Francisco")!.polygon);
    church("sao-francisco", { name: francisco.name, x: cx, z: cz }, 1);
    const y = heightAt(cx, cz);
    for (let i = -2; i <= 2; i++)
      cyl(g, cx + i * 3.2, y, cz + 5.5, 0.32, 4.6, 0xf7f2e4); // arcos/claustro
  } else gaps.push("sao-francisco-sem-planta-nomeada");
  const ribeira = poi("Mercado da Ribeira");
  if (ribeira) {
    // Refino 55: overlay contido na planta real associada ao POI
    // (mesma regra do enterable: prédio a ≤15 m; aqui planta de
    // 27,6 m², 7,2×3,9 m, POI 4,0 m fora dela) e assentado peça a
    // peça no terreno local. Antes: parede/viga/pátio de 24–26 m
    // em cota única do POI (30,90) projetavam ~8 m além da planta
    // e a laje bege de pátio (26×12 m, topo 31,12) flutuava com
    // vão de 0,68 m sobre o terreno do canto leste (28,82) mesmo
    // enterrada 1,4 m — o "bloco bege flutuante". Sem laje nova:
    // terreno/rua já são o piso.
    const segDist = (px: number, pz: number,
      a: [number, number], b: [number, number]) => {
      const vx = b[0] - a[0], vz = b[1] - a[1];
      const tt = Math.max(0, Math.min(1,
        ((px - a[0]) * vx + (pz - a[1]) * vz) / (vx * vx + vz * vz || 1)));
      return Math.hypot(px - a[0] - vx * tt, pz - a[1] - vz * tt);
    };
    let host: Building46 | null = null, hostD = 15;
    for (const b of world.buildings) {
      for (let i = 0; i < b.polygon.length; i++) {
        const d = segDist(ribeira.x, ribeira.z, b.polygon[i],
          b.polygon[(i + 1) % b.polygon.length]);
        if (d < hostD) { hostD = d; host = b; }
      }
    }
    if (!host) {
      gaps.push("mercado-ribeira-sem-planta-15m");
    } else {
      // Aresta longa voltada ao POI = fachada do overlay.
      let edge: [[number, number], [number, number]] | null = null;
      let edgeLen = 0;
      for (let i = 0; i < host.polygon.length; i++) {
        const a = host.polygon[i];
        const b = host.polygon[(i + 1) % host.polygon.length];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len > edgeLen) { edgeLen = len; edge = [a, b]; }
      }
      const [ea, eb] = edge!;
      const ex = (eb[0] - ea[0]) / edgeLen, ez = (eb[1] - ea[1]) / edgeLen;
      const mx = (ea[0] + eb[0]) / 2, mz = (ea[1] + eb[1]) / 2;
      // Normal da aresta apontando para o POI (frente do mercado).
      let nx = -ez, nz = ex;
      if ((ribeira.x - mx) * nx + (ribeira.z - mz) * nz < 0) {
        nx = -nx; nz = -nz;
      }
      const yaw = Math.atan2(-ez, ex);
      const topY = host.base + host.height;
      const groundMin = (cx: number, cz: number, half: number) => {
        let m = Infinity;
        for (const s of [-1, -0.5, 0, 0.5, 1]) {
          m = Math.min(m, heightAt(cx + ex * half * s,
            cz + ez * half * s));
        }
        return m;
      };
      // Parede marrom sobre a fachada real (largura da planta,
      // topo no telhado real, base no terreno mais baixo dela).
      const wallX = mx + nx * 0.35, wallZ = mz + nz * 0.35;
      const wallBase = groundMin(wallX, wallZ, edgeLen / 2) - 0.2;
      box(g, wallX, wallBase, wallZ, edgeLen, topY - wallBase, 0.5,
        0xb06a4e, yaw, 0);
      // Telhado contido (sem cone de 14 m de diâmetro).
      box(g, mx - nx * 0.6, topY, mz - nz * 0.6, edgeLen + 0.6, 0.35,
        3.4, 0x9a4a32, yaw, 0);
      // Colunata na frente da fachada: cada coluna nasce no seu
      // terreno e sobe até a viga; viga sem enterrar (bury=0).
      const beamY = topY - 1.3;
      const colOff = 2.0;
      const nCols = Math.max(3, Math.round(edgeLen / 1.8));
      for (let i = 0; i < nCols; i++) {
        const s = nCols === 1 ? 0
          : -edgeLen / 2 + 0.5 + (edgeLen - 1) * i / (nCols - 1);
        const cxp = mx + ex * s + nx * colOff;
        const czp = mz + ez * s + nz * colOff;
        const gy = heightAt(cxp, czp) - 0.15;
        cyl(g, cxp, gy, czp, 0.26, beamY - gy, 0xf4efe2, 10, 0);
      }
      box(g, mx + nx * colOff, beamY, mz + nz * colOff, edgeLen, 0.55,
        0.9, 0xf4efe2, yaw, 0);
      // Bancas genéricas em frente, assentadas no terreno local,
      // dentro da largura da fachada (sem produto/preço).
      [0x2e6da4, 0xb84a39].forEach((c, i) => {
        const s = (i === 0 ? -1 : 1) * edgeLen / 4;
        const bx = mx + ex * s + nx * 5.2;
        const bz = mz + ez * s + nz * 5.2;
        const gy = groundMin(bx, bz, 1.3) - 0.15;
        box(g, bx, gy, bz, 2.6, 1.1, 1.8, 0x8a6a4a, yaw, 0);
        cone(g, bx, gy + 2.15, bz, 1.6, 0.9, c); // toldo sem produto
        for (const [su, sv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          const px = bx + ex * su * 1.15 + nx * sv * 0.75;
          const pz = bz + ez * su * 1.15 + nz * sv * 0.75;
          const py = heightAt(px, pz) - 0.1;
          cyl(g, px, py, pz, 0.05, gy + 2.15 - py, 0x555c63, 6, 0);
        }
      });
      built.push("mercado-ribeira");
    }
  } else gaps.push("mercado-ribeira-sem-poi");
  const encruz = poi("Mercado da Encruzilhada");
  if (encruz) {
    const y = heightAt(encruz.x, encruz.z);
    box(g, encruz.x, y, encruz.z, 22, 6.5, 3, 0xd98a6a);
    box(g, encruz.x, y + 6.5, encruz.z, 8, 2.4, 3.2, 0xc4744e);
    for (let i = -3; i <= 3; i++)
      box(g, encruz.x + i * 3, y + 1.2, encruz.z + 1.7, 1.6, 3.4, 0.3, 0x33414a);
    built.push("mercado-encruzilhada");
  } else gaps.push("mercado-encruzilhada-sem-poi");
  const campo = poi("Praça de Campo Grande") ?? poi("Campo Grande");
  if (campo) {
    church("campo-grande-igreja-generica",
      { name: campo.name, x: campo.x, z: campo.z }, 1, 0xbcd6e8);
  } else gaps.push("campo-grande-sem-poi");
  const arruda = poi("Arruda");
  const stadium = world.areas.find((a) =>
    /estadio|stadium/i.test(norm(a.name ?? ""))) ??
    world.pois.find((p) => /estadio/i.test(norm(p.name)));
  if (stadium && "polygon" in stadium) {
    const [cx, cz] = centroid(stadium.polygon);
    const y = heightAt(cx, cz);
    cyl(g, cx, y, cz, 26, 7, 0xd8d2c4, 24);
    cyl(g, cx, y + 7, cz, 22, 0.5, 0x4a7a3a, 24);
    built.push("arruda-estadio-area-osm");
  } else gaps.push("arruda-estadio-canal-sem-area-nomeada-no-recorte");
  void arruda;
  const varadouro = poi("Largo do Varadouro") ?? poi("Varadouro");
  if (varadouro) {
    const y = heightAt(varadouro.x, varadouro.z);
    [0xd97b3d, 0x2e6da4, 0xe3c878, 0xb84a39].forEach((c, i) => {
      const x = varadouro.x - 13.5 + i * 9;
      box(g, x, y, varadouro.z - 8, 8, 7, 3, c);
      cone(g, x, y + 7, varadouro.z - 8, 4.4, 1.8, 0xa85a38);
    });
    built.push("varadouro-casaroes-genericos");
  } else gaps.push("varadouro-sem-poi");
  // Orla: só onde área beach OSM comprova. Calçadão na borda
  // da área, enrocamento de pedras, espigão genérico curto e
  // coqueiros espaçados — teto rígido, sem copiar foto/Maps.
  let shorePieces = 0;
  for (const area of world.areas.filter((a) => a.kind === "beach")) {
    const pts = area.polygon;
    for (let i = 0; i < pts.length && shorePieces < 220; i += 2) {
      const [x, z] = pts[i]; const y = heightAt(x, z);
      // Refino 48: nada flutuando no mar. Refino 55: calçadão/
      // enrocamento só no fundo da praia (cota > 1,6 m) — vértice
      // de linha d'água (Milagres: 0,79/0,83 m, a 13–18 m do
      // pouso) plantava laje quadrada de 5,2 m + 3 blocos de
      // pedra sobre a areia molhada, lado exposto de até 0,32 m.
      if (y <= 1.6) continue;
      box(g, x, y, z, 5.2, 0.35, 5.2, 0xb9a888); // calçadão 48
      cyl(g, x + 3.2, y, z, 1.3, 1.1, 0x6e675c, 7); // enrocamento 48
      cyl(g, x + 4.8, y, z + 1.2, 1.1, 0.9, 0x7a7264, 7);
      cyl(g, x + 6.2, y, z - 1.1, 0.95, 0.75, 0x8d8578, 7);
      if (i % 10 === 0) {
        cyl(g, x - 2, y, z, 0.22, 6.5, 0x8a7355, 7);
        cone(g, x - 2, y + 6.2, z, 2.4, 1.6, 0x3e7a3a); // coqueiro
      }
      if (i % 24 === 0)
        box(g, x + 7, y, z, 12, 0.7, 2.2, 0x777d80); // espigão genérico
      shorePieces++;
    }
  }
  if (shorePieces) built.push(`orla-beach-osm-${shorePieces}`);
  else gaps.push("orla-sem-area-beach");
  g.userData.refino46 = { built, gaps, northGap: NORTH_GAP46,
    northNote: NORTH_GAP_NOTE46 };
  return g;
}
