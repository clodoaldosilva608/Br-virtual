import * as THREE from "three";
import { derivePbr, PBR_PRESETS, type PbrOptions } from "./materials";
import { currentArtificialLight, registerNightUniform } from "./daylight";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { StaticCollider } from "./physics";
import {
  planBuilding16, type ColorRole,
} from "./urban-core";

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

export interface Building {
  id: number;
  name: string | null;
  kind: string;
  height: number;
  base: number;
  polygon: Vec2[];
  /** Origem da altura/planta: "pe3d" medido, "estimado" declarado,
   *  "pe3d-derivado" planta+altura do nDSM LiDAR (Refino 1). */
  hSrc?: string;
  src?: string;
  /** Cor média do telhado medida na ortoimagem PE3D (hex), quando há. */
  roof?: string;
}

export interface Road {
  id: number;
  name: string | null;
  kind: string;
  width: number;
  points: Vec3[];
}

/**
 * Fidelidade dos casarões e igrejas do Sítio Histórico.
 *
 * Referência visual (fotos reais de Olinda): fachadas em cores vivas
 * (amarelo, azul, verde, rosa, laranja, vermelho) com molduras brancas,
 * portas e janelas em arco com venezianas, cornija branca e telhado
 * inclinado de telha cerâmica. Igrejas brancas com detalhes amarelos,
 * torres sineiras com aberturas em arco, cúpula/pirâmide e cruz.
 *
 * A planta e a posição continuam sendo as reais do OpenStreetMap; o que
 * esta camada adiciona é a arquitetura colonial sobre essa planta.
 * Fora do núcleo histórico, a paleta fica mais sóbria e parte dos
 * telhados é plana, como nos bairros do entorno.
 */

// Centro aproximado do núcleo histórico (Quatro Cantos), em metros locais.
const HISTORIC_CENTER = { x: -33, z: 78 };
const HISTORIC_RADIUS = 720;

/**
 * Paleta colonial realista: as cores de Olinda são vivas na foto, mas
 * o render chapado saturava como desenho. Dessaturar ~20% e baixar
 * um pouco a luz aproxima do reboco caiado sob sol forte.
 */
function muted(hex: number): THREE.Color {
  return new THREE.Color(hex).offsetHSL(0, -0.2, -0.025);
}

/**
 * Famílias de fachada do dossiê (REFERENCIAS-SITIO-HISTORICO.md):
 * fresca + desbotada (mistura com cal #E8E0D0), peso de ocorrência
 * e moldura complementar. A maioria nasce desbotada/pastel gasto;
 * saturação alta é minoria recém-pintada.
 */
interface WallFamily {
  fresh: number[]; faded: number; weight: number;
  light: boolean; // parede clara pede moldura escura complementar
}
const WALL_FAMILIES: WallFamily[] = [
  { fresh: [0xe3a82b, 0xd98e2b], faded: 0xe8c97a, weight: 18, light: true },
  { fresh: [0x3e7cb1, 0x2e9cca, 0x35b5ac], faded: 0x9fc3d8, weight: 18, light: false },
  { fresh: [0xe58aa5, 0xf0a488], faded: 0xefc3c0, weight: 14, light: true },
  { fresh: [0x5fa86b, 0x2f7d5b], faded: 0xa8c3a0, weight: 12, light: false },
  { fresh: [0xf4efe3], faded: 0xe3dac6, weight: 20, light: true },
  { fresh: [0xe07b39], faded: 0xd9a07a, weight: 8, light: false },
  { fresh: [0xb84a39], faded: 0xc0806e, weight: 5, light: false },
  { fresh: [0x8e6bb8], faded: 0xb9a3d4, weight: 5, light: false },
];
const CAL = new THREE.Color(0xe8e0d0);
const TRIM_WHITE = new THREE.Color(0xf7f3e8);
const TRIM_DARK = [0x24466b, 0x1f5c46, 0x6b4232].map((c) => new THREE.Color(c));
const PLINTHS = [0x8a8378, 0x7a5a44, 0x6e6257].map((c) => new THREE.Color(c));

// Refino 4: bairro comum nao e so bege palido (o eixo lia lavado
// contra a camada antiga). Quentes, cinzas e cores de bairro
// dessaturadas entram na mesma paleta dos dois lados da costura.
const MODERN_WALLS = [
  0xf2ede2, 0xe8dfce, 0xdfe5e8, 0xe6d5c3, 0xd9e2d0,
  0xead9d9, 0xf6e7c8, 0xd7dee6, 0xe3c9a8, 0xc9d4c5,
  0xd8c7b8, 0xbccbd4, 0xe8d8b0, 0xd4b8a6,
].map((c) => muted(c));

// Subpaletas modernas por quarteirão (Refino 8): um trecho de rua
// tende a repetir a mesma família de tinta (quente, fria, pastel ou
// terrosa), variando o tom casa a casa — em vez de sortear as 14
// cores em cada imóvel, o que lia como confete sem rua nenhuma.
const MODERN_PALETTES: number[][] = [
  [0, 1, 3, 6, 8, 12], // quentes / areia
  [2, 7, 11, 4, 9], // frias / azuladas e verdes claros
  [5, 6, 3, 13, 1], // pastel gasto
  [10, 13, 8, 9, 4], // terrosas / cinza quente
];

// Terracota do dossiê por família de quarteirão: telha nova clara,
// terracota média, marrom velho e cinza-musgo. Sem medição de orto
// a família é típica declarada; com `building.roof` medido, a cor
// medida manda e só a água varia (ver buildingStyle).
const ROOF_FAMILIES: THREE.Color[][] = [
  [0xb96f45, 0xc07a4e, 0xa85a38],
  [0xa85a38, 0x9c5638, 0xb06540],
  [0x8a4a30, 0x7d4a34, 0x96604a],
  [0x8a6a52, 0x6e6b4a, 0x7a6250],
].map((family) => family.map((c) => muted(c)));
const RIDGE = new THREE.Color(0x7c3a24);
const SHUTTERS = [0x1e5b43, 0x26547c, 0x5c3a28, 0x7a2e2e, 0xf4efe3]
  .map((c) => new THREE.Color(c));
const WHITE = TRIM_WHITE;
const CHURCH_WHITE = new THREE.Color(0xf2eddf);
const CHURCH_YELLOW = new THREE.Color(0xc9a35c); // pedra arenito ocre
const DARK = new THREE.Color(0x2b2118);
const RECESS = new THREE.Color(0x1c2226); // sombra do recesso do vão
const IRON = new THREE.Color(0x1c1c1e);
const PLINTH = new THREE.Color(0x8a8378);

function seeded(id: number, salt = 0): number {
  const x = Math.sin((id + salt * 7919) * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

/** Normal da fachada principal, conferida no mapa real (x=leste, z=sul). */
const CHURCH_FRONT: Record<number, Vec2> = {
  104589661: [-1, 0.15], // Igreja do Carmo: fachada para a praça, a oeste
  129449842: [-0.25, 1], // Catedral da Sé: fachada para o Alto da Sé, ao sul
  9795484: [-1, -0.1], // Mosteiro de São Bento: fachada a oeste
  8162230: [-0.4, 1], // Convento de São Francisco: fachada ao sul
  574202822: [0.2, 1], // Igreja da Misericórdia: fachada ao sul
};

function isChurch(building: Building): boolean {
  if (building.kind === "church") return true;
  const name = (building.name ?? "").toLowerCase();
  return /^(igreja|convento|mosteiro|catedral|capela|santuário|santuario)\b/.test(name);
}

// ---------------------------------------------------------------------------
// Refino 8 — variação correlacionada por quarteirão + imóvel.
//
// Antes cada prédio sorteava cor/telhado/ritmo só pelo id: vizinhos
// não tinham relação nenhuma e, ao mesmo tempo, todo telhado era o
// mesmo quatro-águas e toda fachada o mesmo carimbo de vãos. Agora
// uma célula espacial de ~112 m (ordem de grandeza de um quarteirão)
// define o caráter do trecho — famílias de tinta favorecidas, idade
// aparente, tom de telha, ritmo de vãos, tendência de platibanda e
// de veneziana — e o imóvel varia dentro desse caráter pelo id.
// Tudo determinístico pela posição/id: o mesmo prédio nasce igual
// em qualquer lote do streaming e no impostor (antes a regra de
// "vizinho nunca igual" dependia da composição do lote e a cor
// mudava ao trocar de LOD).
//
// Idade/uso aqui são INFERÊNCIA DECLARADA para ritmo típico, não
// dado cadastral: uso vem do `kind` OSM quando existe; sem ele,
// só altura/área da planta sugerem casa, prédio ou galpão. Nada
// disto inventa comércio, morador ou ano de construção — só evita
// que uma casa térrea, um prédio de 8 andares e um galpão recebam
// a mesma fachada colonial com sacada.
// ---------------------------------------------------------------------------

/** Hash inteiro estável de célula espacial (sem Math.sin gigante). */
function cellHash(ix: number, iz: number, salt: number): number {
  let h = (ix * 374761393 + iz * 668265263 + salt * 974634211) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

interface BlockProfile {
  age: number; // 0 recém-pintado .. 1 bem gasto
  favFamily: number; // família colonial favorecida no trecho
  favFamily2: number;
  modernPalette: number;
  roofFamily: number;
  trimDarkBias: number;
  shutterBias: number;
  parapetBias: number;
  spacingScale: number;
  tileScale: number; // escala da canaleta da telha (m por repetição)
  hueShift: number;
  // Refino 12 (fachada de rua): caráter do trecho para alpendre,
  // tubo de queda e grade térrea — um trecho tende a repetir a
  // solução, o imóvel varia dentro dela. Salts novos (12–14): os
  // campos antigos não mudam, cor/telhado/ritmo ficam idênticos.
  porchBias: number;
  pipeBias: number;
  grilleBias: number;
}

const BLOCK_SIZE = 112; // ~um quarteirão

function blockProfile(x: number, z: number): BlockProfile {
  const ix = Math.floor((x + BLOCK_SIZE / 2) / BLOCK_SIZE);
  const iz = Math.floor((z + BLOCK_SIZE / 2) / BLOCK_SIZE);
  const favFamily = Math.floor(cellHash(ix, iz, 1) * WALL_FAMILIES.length);
  let favFamily2 = Math.floor(cellHash(ix, iz, 2) * WALL_FAMILIES.length);
  if (favFamily2 === favFamily) {
    favFamily2 = (favFamily2 + 3) % WALL_FAMILIES.length;
  }
  return {
    age: 0.12 + cellHash(ix, iz, 3) * 0.76,
    favFamily,
    favFamily2,
    modernPalette: Math.floor(cellHash(ix, iz, 4) * MODERN_PALETTES.length),
    roofFamily: Math.floor(cellHash(ix, iz, 5) * ROOF_FAMILIES.length),
    trimDarkBias: cellHash(ix, iz, 6),
    shutterBias: cellHash(ix, iz, 7),
    parapetBias: cellHash(ix, iz, 8),
    spacingScale: 0.9 + cellHash(ix, iz, 9) * 0.24,
    tileScale: 1.28 + cellHash(ix, iz, 10) * 0.4,
    hueShift: (cellHash(ix, iz, 11) - 0.5) * 0.016,
    porchBias: cellHash(ix, iz, 12),
    pipeBias: cellHash(ix, iz, 13),
    grilleBias: cellHash(ix, iz, 14),
  };
}

type RoofForm = "hip" | "half-hip" | "gable" | "pyramid" | "shed" | "flat";
type UseClass =
  | "historic-house" | "house" | "apartment" | "commercial"
  | "institutional" | "service";

interface RoofFrame {
  axis: Vec2; perp: Vec2; halfLen: number; halfWid: number;
  /** Centro do retângulo envolvente (não o centroide de vértices). */
  center: Vec2;
}

/**
 * Eixo da cumeeira pelo retângulo envolvente de área mínima
 * alinhado a uma aresta da planta (Refino 9). Antes o eixo era a
 * maior aresta: em planta quase quadrada ou em L a extensão
 * perpendicular passava da longitudinal, a cumeeira colapsava num
 * ápice e a casa virava pirâmide grande e pontiaguda sobre o
 * vizinho (13,6 mil plantas do eixo nessa condição). O retângulo
 * de área mínima garante halfLen >= halfWid e o centro real da
 * planta, então a cumeeira nasce dentro do lote.
 */
function roofFrame(polygon: Vec2[], centroid: Vec2): RoofFrame {
  let best: RoofFrame | null = null;
  let bestArea = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 0.5) continue;
    const axis: Vec2 = [dx / len, dz / len];
    const perp: Vec2 = [-axis[1], axis[0]];
    let minA = Infinity, maxA = -Infinity, minP = Infinity, maxP = -Infinity;
    for (const p of polygon) {
      const da = (p[0] - centroid[0]) * axis[0] + (p[1] - centroid[1]) * axis[1];
      const dp = (p[0] - centroid[0]) * perp[0] + (p[1] - centroid[1]) * perp[1];
      minA = Math.min(minA, da); maxA = Math.max(maxA, da);
      minP = Math.min(minP, dp); maxP = Math.max(maxP, dp);
    }
    const halfLen = (maxA - minA) / 2, halfWid = (maxP - minP) / 2;
    const area = halfLen * halfWid;
    if (area >= bestArea) continue;
    bestArea = area;
    const midA = (minA + maxA) / 2, midP = (minP + maxP) / 2;
    best = {
      axis, perp, halfLen, halfWid,
      center: [
        centroid[0] + axis[0] * midA + perp[0] * midP,
        centroid[1] + axis[1] * midA + perp[1] * midP,
      ],
    };
  }
  return best ?? {
    axis: [1, 0], perp: [0, 1], halfLen: 1, halfWid: 1, center: centroid,
  };
}

/** Ponto dentro da planta (centroide de área pode cair fora em L). */
function pointInPlant(x: number, z: number, polygon: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, zi] = polygon[i];
    const [xj, zj] = polygon[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Centro seguro do telhado: centro do retângulo envolvente se
 * estiver na planta; senão o ponto interior mais afastado das
 * bordas numa grade 7x7 da caixa (só planta côncava paga a busca).
 */
function roofCenter(polygon: Vec2[], frame: RoofFrame): Vec2 {
  if (pointInPlant(frame.center[0], frame.center[1], polygon)) {
    return frame.center;
  }
  const xs = polygon.map((p) => p[0]), zs = polygon.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minZ = Math.min(...zs), maxZ = Math.max(...zs);
  let best: Vec2 = frame.center;
  let bestDist = -1;
  for (let i = 1; i < 7; i++) {
    for (let j = 1; j < 7; j++) {
      const x = minX + ((maxX - minX) * i) / 7;
      const z = minZ + ((maxZ - minZ) * j) / 7;
      if (!pointInPlant(x, z, polygon)) continue;
      let dist = Infinity;
      for (let k = 0; k < polygon.length; k++) {
        const a = polygon[k], b = polygon[(k + 1) % polygon.length];
        const ex = b[0] - a[0], ez = b[1] - a[1];
        const len2 = ex * ex + ez * ez || 1;
        const t = THREE.MathUtils.clamp(
          ((x - a[0]) * ex + (z - a[1]) * ez) / len2, 0, 1,
        );
        dist = Math.min(dist, Math.hypot(x - (a[0] + ex * t), z - (a[1] + ez * t)));
      }
      if (dist > bestDist) { bestDist = dist; best = [x, z]; }
    }
  }
  return best;
}

/**
 * Refino 55: altura realmente desenhada (piso histórico de
 * 7,6 m, igreja 13 m). Câmera/colisão que usavam `building.height`
 * cru enxergavam um prédio até 3,9 m mais baixo que o desenhado
 * no entorno do spawn (40 dos 64 prédios a 60 m dos Quatro
 * Cantos têm altura crua < 7,6 m) e punham a câmera dentro do
 * telhado/parede desenhados. Fonte única: buildingStyle usa isto.
 */
export function drawnBuildingHeight(building: Building): number {
  const centroid: Vec2 = [
    building.polygon.reduce((s, p) => s + p[0], 0) /
      Math.max(1, building.polygon.length),
    building.polygon.reduce((s, p) => s + p[1], 0) /
      Math.max(1, building.polygon.length),
  ];
  const historic =
    Math.hypot(centroid[0] - HISTORIC_CENTER.x,
      centroid[1] - HISTORIC_CENTER.z) < HISTORIC_RADIUS;
  return isChurch(building)
    ? Math.max(building.height, 13)
    : historic
      ? Math.max(building.height, 7.6)
      : Math.max(building.height, 1.8);
}

/** Planta côncava (algum vértice reflexo): leque vaza p/ fora. */
function isConcavePlant(polygon: Vec2[]): boolean {
  let sign = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[(i + polygon.length - 1) % polygon.length];
    const b = polygon[i];
    const c = polygon[(i + 1) % polygon.length];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) -
      (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cross) < 1e-9) continue;
    if (sign === 0) sign = cross > 0 ? 1 : -1;
    else if ((cross > 0) !== (sign > 0)) return true;
  }
  return false;
}

/** Distância ponto→planta (0 dentro). */
function plantDistance(x: number, z: number, polygon: Vec2[]): number {
  if (pointInPlant(x, z, polygon)) return 0;
  let best = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const ex = b[0] - a[0], ez = b[1] - a[1];
    const len2 = ex * ex + ez * ez || 1;
    const t = THREE.MathUtils.clamp(
      ((x - a[0]) * ex + (z - a[1]) * ez) / len2, 0, 1);
    best = Math.min(best,
      Math.hypot(x - (a[0] + ex * t), z - (a[1] + ez * t)));
  }
  return best;
}

/**
 * Triangulação real da planta (earcut via ShapeUtils), não leque
 * do vértice 0: em planta côncava o leque desenhava laje/forro
 * fora do lote (Carmo: ~65 m² de telhado a >0,55 m da planta na
 * auditoria do Refino 55). Devolve triângulos de índices.
 */
function triangulatePlant(polygon: Vec2[]): [number, number, number][] {
  const contour = polygon.map(([x, z]) => new THREE.Vector2(x, z));
  try {
    return THREE.ShapeUtils.triangulateShape(contour, [])
      .map((tri) => [tri[0], tri[1], tri[2]] as [number, number, number]);
  } catch {
    const fan: [number, number, number][] = [];
    for (let i = 1; i < polygon.length - 1; i++) fan.push([0, i, i + 1]);
    return fan;
  }
}

interface BuildingStyle {
  wall: THREE.Color; trim: THREE.Color; plinth: THREE.Color;
  roof: THREE.Color; shutter: THREE.Color;
  glassTop: THREE.Color; glassBottom: THREE.Color;
  totalHeight: number; roofHeight: number; wallHeight: number;
  roofForm: RoofForm; parapet: boolean; eave: number;
  age: number; useClass: UseClass; frame: RoofFrame;
  spacing: number; floorHeight: number;
  windowW: number; windowH: number; arched: boolean;
  shutterMode: 0 | 1 | 2; // 0 sem, 1 aberta, 2 mista/fechada
  balcony: 0 | 1 | 2 | 3; // 0 sem, 1 sacada, 2 contínua, 3 gradil julieta
  cornice: 0 | 1 | 2;
  doorBias: number; gate: boolean; storefront: boolean;
  tileScale: number; sideBlank: boolean;
  // Refino 12 — fachada de rua. Campos novos lidos só pelo build
  // completo e pelo derivado nDSM (detalhe perto do jogador); o
  // impostor ignora, como já ignora sacada/muro/vitrine, então a
  // troca de LOD não muda cor/forma/ritmo. Tudo determinístico
  // por id+quarteirão e derivado da paleta existente: nenhuma cor,
  // foto, marca ou texto novo (placa de número é lisa, sem dígito).
  porch: 0 | 1 | 2; // 0 só soleira, 1 degrau+soleira, 2 marquise/alpendre leve
  downpipe: boolean; // tubo de queda pluvial no canto da fachada
  meter: boolean; // caixa de medidor/quadro discreto ao lado da porta
  plate: boolean; // placa lisa pequena (número sem texto)
  stain: number; // 0..1 escorrimento contido sob peitoril/platibanda
  grilleFull: boolean; // grade térrea completa (trilhos + barras)
  // Refino 17: fase do ritmo de vãos (0..1). Antes todo vão
  // nascia centrado na fração da fachada — fileiras de casas
  // vizinhas alinhavam janela com janela (carimbo). A fase
  // desloca o ritmo dentro da margem, sem sair da fachada.
  phase: number;
}

/**
 * Refino 17: assinatura serializável do estilo p/ auditoria
 * medir diversidade de fachada/telhado nos dados reais (cor
 * quantizada, forma, ritmo, fase) sem inventar cor real.
 */
export function buildingStyleProbe17(
  building: Building, centroid: Vec2, historic: boolean, church: boolean,
): {
  signature: string; wall: string; roof: string; roofForm: string;
  spacing: number; phase: number; windowW: number;
} {
  const style = buildingStyle(building, centroid, historic, church);
  const quantize = (color: THREE.Color): string => {
    const hsl = { h: 0, s: 0, l: 0 };
    color.getHSL(hsl);
    return `${Math.round(hsl.h * 24)}/${Math.round(hsl.s * 8)}/` +
      `${Math.round(hsl.l * 10)}`;
  };
  const wall = quantize(style.wall);
  const roof = quantize(style.roof);
  return {
    signature: [wall, roof, style.roofForm, style.useClass,
      Math.round(style.spacing * 4), Math.round(style.phase * 6),
      style.balcony, style.shutterMode, style.cornice,
      style.porch].join("|"),
    wall, roof, roofForm: style.roofForm,
    spacing: style.spacing, phase: style.phase,
    windowW: style.windowW,
  };
}

function inferUseClass(
  building: Building, historic: boolean, area: number,
): UseClass {
  const kind = building.kind;
  if (["apartments", "residential"].includes(kind) && building.height >= 9) {
    return "apartment";
  }
  if (["retail", "commercial", "office"].includes(kind)) return "commercial";
  if (["school", "hospital", "public", "university", "college"].includes(kind)) {
    return "institutional";
  }
  if (["industrial", "warehouse", "service", "garage", "roof"].includes(kind)) {
    return "service";
  }
  if (historic) return "historic-house";
  // Sem kind útil ("yes" é a maioria): só altura/área sugerem.
  if (building.height >= 12 || (building.height >= 9 && area >= 300)) {
    return "apartment";
  }
  if (area >= 520 && building.height <= 8) return "service";
  if (area >= 300 && building.height <= 7) return "commercial";
  return "house";
}

/**
 * Estilo completo do imóvel: mesma função para o build completo e
 * para o impostor, então cor/forma/altura não pulam na troca de LOD.
 */
function buildingStyle(
  building: Building, centroid: Vec2, historic: boolean, church: boolean,
): BuildingStyle {
  const block = blockProfile(centroid[0], centroid[1]);
  const polygon = building.polygon;
  let twiceArea = 0;
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i], q = polygon[(i + 1) % polygon.length];
    twiceArea += p[0] * q[1] - q[0] * p[1];
  }
  const area = Math.abs(twiceArea) / 2;
  const frame = roofFrame(polygon, centroid);
  const useClass = church ? "institutional"
    : inferUseClass(building, historic, area);
  const age = THREE.MathUtils.clamp(
    block.age * 0.68 + seeded(building.id, 61) * 0.44 - 0.06, 0, 1,
  );
  const totalHeight = drawnBuildingHeight(building);

  // --- Forma do telhado coerente com altura/uso/planta ---
  // Pirâmide só em planta pequena e quase quadrada (Refino 9):
  // planta grande "quadrada" com ápice único era o telhado
  // pontiagudo de Campo Grande/Arruda. Planta larga vira laje,
  // meia-água cortada ou quatro águas com cumeeira de verdade.
  const squareish = frame.halfWid > 0 &&
    frame.halfLen / frame.halfWid < 1.28;
  const wideSpan = frame.halfWid > 6.2;
  const roll = seeded(building.id, 62);
  let roofForm: RoofForm;
  if (church) roofForm = "hip";
  else if (useClass === "apartment" || totalHeight >= 13) {
    roofForm = roll < 0.88 ? "flat" : "half-hip";
  } else if (useClass === "service") {
    roofForm = roll < 0.45 ? "shed" : roll < 0.8 ? "flat" : "gable";
  } else if (useClass === "commercial" || useClass === "institutional") {
    roofForm = wideSpan
      ? (roll < 0.62 ? "flat" : roll < 0.82 ? "half-hip" : "shed")
      : roll < 0.42 ? "flat"
        : roll < 0.58 ? "shed"
        : roll < 0.82 ? "hip" : "half-hip";
  } else if (squareish && area < 115 && frame.halfWid <= 5.4 && roll < 0.26) {
    roofForm = "pyramid";
  } else if (wideSpan && !historic) {
    roofForm = roll < 0.45 ? "flat" : roll < 0.78 ? "half-hip" : "hip";
  } else if (historic) {
    roofForm = roll < 0.52 ? "hip" : roll < 0.78 ? "half-hip" : "gable";
  } else {
    roofForm = roll < 0.36 ? "hip"
      : roll < 0.58 ? "half-hip"
      : roll < 0.8 ? "gable"
      : roll < 0.9 ? "shed" : "flat";
  }
  const parapet = roofForm === "flat"
    ? useClass !== "service" || seeded(building.id, 63) < 0.5
    : historic && !church
      ? seeded(building.id, 15) < 0.3 + block.parapetBias * 0.34
      : seeded(building.id, 63) < 0.1 + block.parapetBias * 0.12;
  // Inclinação por vão real (Refino 9): a altura do telhado cresce
  // com o vão mas com retorno decrescente — vão largo achata a
  // inclinação em vez de subir um chapéu de 3,1 m, e pirâmide tem
  // teto próprio baixo. Casa estreita mantém a água íngreme típica.
  const slope = historic || church
    ? 0.42 + seeded(building.id, 64) * 0.14
    : 0.34 + seeded(building.id, 64) * 0.13;
  const spanDamping = THREE.MathUtils.clamp(5.2 / Math.max(1, frame.halfWid), 0.52, 1);
  let roofHeight: number;
  if (roofForm === "flat") roofHeight = 0.22;
  else if (roofForm === "shed") {
    roofHeight = THREE.MathUtils.clamp(frame.halfWid * 0.26, 0.5, 1.35);
  } else if (roofForm === "pyramid") {
    roofHeight = THREE.MathUtils.clamp(frame.halfWid * slope * 0.82, 0.65, 1.85);
  } else {
    roofHeight = THREE.MathUtils.clamp(
      frame.halfWid * slope * spanDamping, 0.65, church ? 4.2 : 2.35,
    );
  }
  roofHeight = Math.min(roofHeight, Math.max(0.35, totalHeight - 2.3));
  const wallHeight = totalHeight - roofHeight;
  // Beiral contido: dois beirais vizinhos não se sobrepõem em
  // lote geminado nem avançam sobre a calçada estreita.
  const eave = parapet ? 0.1
    : roofForm === "shed" ? 0.24
    : 0.26 + seeded(building.id, 65) * 0.18;

  // --- Cor da parede: família do quarteirão + idade do imóvel ---
  let wall: THREE.Color;
  let trim: THREE.Color;
  let plinth: THREE.Color;
  if (church) {
    wall = CHURCH_WHITE.clone();
    trim = CHURCH_YELLOW;
    plinth = PLINTH.clone();
  } else if (historic) {
    const weights = WALL_FAMILIES.map((family, i) =>
      family.weight * (i === block.favFamily ? 2.5
        : i === block.favFamily2 ? 1.6 : 0.68));
    const totalWeight = weights.reduce((sum, w) => sum + w, 0);
    let pick = seeded(building.id) * totalWeight;
    let familyIndex = 0;
    while (familyIndex < weights.length - 1 && pick > weights[familyIndex]) {
      pick -= weights[familyIndex];
      familyIndex++;
    }
    const family = WALL_FAMILIES[familyIndex];
    const fresh = new THREE.Color(
      family.fresh[Math.floor(seeded(building.id, 1) * family.fresh.length)],
    );
    const pilot = Math.hypot(
      centroid[0] - HISTORIC_CENTER.x, centroid[1] - HISTORIC_CENTER.z,
    ) < 240;
    // Idade manda no desbotado: trecho gasto é pastel gasto, trecho
    // repintado mantém cor; o piloto segue mais saturado (foto real).
    const fadedShare = THREE.MathUtils.clamp(
      0.24 + age * 0.58 - (pilot ? 0.2 : 0), 0.08, 0.9,
    );
    wall = seeded(building.id, 2) < fadedShare
      ? fresh.lerp(new THREE.Color(family.faded), pilot ? 0.42 : 0.66)
          .lerp(CAL, age * 0.16)
      : fresh.lerp(CAL, 0.03 + age * 0.08);
    // Refino 17: jitter contínuo mais largo por imóvel — a
    // paleta discreta + jitter estreito fazia vizinhos gêmeos.
    wall.offsetHSL(
      block.hueShift + (seeded(building.id, 7) - 0.5) * 0.030,
      (seeded(building.id, 8) - 0.5) * 0.11 - age * 0.03,
      (seeded(building.id, 10) - 0.5) * 0.085,
    );
    const darkTrimProb = family.light
      ? 0.3 + block.trimDarkBias * 0.45 : 0.12 + block.trimDarkBias * 0.2;
    trim = seeded(building.id, 11) < darkTrimProb
      ? TRIM_DARK[Math.floor(seeded(building.id, 12) * TRIM_DARK.length)]
      : TRIM_WHITE;
    plinth = seeded(building.id, 13) < 0.4
      ? trim.clone().multiplyScalar(0.62)
      : PLINTHS[Math.floor(seeded(building.id, 13) * PLINTHS.length)].clone();
  } else {
    const palette = MODERN_PALETTES[block.modernPalette];
    wall = MODERN_WALLS[
      palette[Math.floor(seeded(building.id) * palette.length)]
    ].clone();
    wall.lerp(new THREE.Color(0x9a958a), age * 0.22);
    wall.offsetHSL(
      block.hueShift + (seeded(building.id, 17) - 0.5) * 0.034,
      (seeded(building.id, 18) - 0.5) * 0.12 - age * 0.02,
      (seeded(building.id, 10) - 0.5) * 0.095 - age * 0.02,
    );
    trim = useClass === "apartment" && seeded(building.id, 11) < 0.55
      ? new THREE.Color(0xd8dde0)
      : seeded(building.id, 11) < block.trimDarkBias * 0.3
        ? TRIM_DARK[Math.floor(seeded(building.id, 12) * TRIM_DARK.length)]
        : TRIM_WHITE;
    plinth = PLINTHS[
      Math.floor(seeded(building.id, 13) * PLINTHS.length)
    ].clone();
  }
  plinth.multiplyScalar(1 - age * 0.18);
  // Piso de luminosidade (Refino 9): idade + sorteio não podem
  // fechar a parede num bloco escuro sem leitura (Encruzilhada).
  // Reboco pintado sob sol forte nunca lê quase preto.
  if (!church) {
    const hsl = { h: 0, s: 0, l: 0 };
    wall.getHSL(hsl);
    if (hsl.l < 0.44) wall.offsetHSL(0, -0.04, 0.44 - hsl.l);
  }

  // Telhado: cor medida na orto manda; senão família do quarteirão
  // com tom do imóvel e gasto pela idade (musgo entra por água).
  const roof = building.roof
    ? new THREE.Color(building.roof)
    : ROOF_FAMILIES[block.roofFamily][
        Math.floor(seeded(building.id, 9) *
          ROOF_FAMILIES[block.roofFamily].length)
      ].clone()
        .lerp(new THREE.Color(0x8a7a68), age * 0.2)
        .offsetHSL(
          (seeded(building.id, 199) - 0.5) * 0.05,
          -age * 0.04 + (seeded(building.id, 200) - 0.5) * 0.14,
          (seeded(building.id, 66) - 0.5) * 0.12);
  // Cor medida na orto pode vir em sombra e fechar a laje num
  // retângulo preto; levanta o piso sem trocar o matiz medido.
  {
    const hsl = { h: 0, s: 0, l: 0 };
    roof.getHSL(hsl);
    if (hsl.l < 0.21) roof.offsetHSL(0, -0.05, 0.21 - hsl.l);
  }
  const shutter = SHUTTERS[
    Math.floor(seeded(building.id, 3) * SHUTTERS.length)
  ].clone().lerp(CAL, age * 0.18);
  const glassTop = new THREE.Color(
    useClass === "commercial" ? 0x8fb6c9 : 0x9fc3d8,
  ).lerp(new THREE.Color(0x2a3b42), 0.42 + seeded(building.id, 14) * 0.22)
    .lerp(new THREE.Color(0x8a8d84), age * 0.12);
  const glassBottom = new THREE.Color(0x22313a);

  // --- Ritmo de fachada por uso/altura, modulado pelo quarteirão ---
  const spacingBase = useClass === "historic-house" ? 2.85
    : useClass === "apartment" ? 3.35
    : useClass === "commercial" || useClass === "institutional" ? 3.55
    : useClass === "service" ? 4.0 : 3.1;
  const spacing = spacingBase * block.spacingScale *
    (0.88 + seeded(building.id, 67) * 0.26);
  const floorHeight = useClass === "historic-house" ? 3.15
    : useClass === "apartment" ? 2.95
    : useClass === "commercial" || useClass === "service" ? 3.5 : 3.05;
  // Refino 17: vão com tamanho do imóvel (±10%), não da classe.
  const windowW = (useClass === "historic-house" ? 0.94
    : useClass === "apartment" ? 1.38
    : useClass === "commercial" ? 1.5
    : useClass === "service" ? 0.95 : 1.12) *
    (0.90 + seeded(building.id, 201) * 0.20);
  const windowH = (useClass === "historic-house" ? 1.75
    : useClass === "apartment" ? 1.35
    : useClass === "commercial" ? 1.5
    : useClass === "service" ? 0.95 : 1.35) *
    (0.92 + seeded(building.id, 202) * 0.16);
  const arched = historic ||
    (useClass === "house" && seeded(building.id, 68) < 0.16);
  const shutterMode: 0 | 1 | 2 = historic
    ? (seeded(building.id, 69) < 0.3 + block.shutterBias * 0.3 ? 2 : 1)
    : useClass === "house" && seeded(building.id, 69) < 0.35 + block.shutterBias * 0.3
      ? (seeded(building.id, 70) < 0.4 ? 2 : 1)
      : 0;
  const balcony: 0 | 1 | 2 | 3 = church ? 0
    : historic
      ? (seeded(building.id, 71) < 0.3 ? 0
        : seeded(building.id, 71) < 0.72 ? 1 : 2)
      : useClass === "apartment"
        ? (seeded(building.id, 71) < 0.55 ? 1 : 3)
        : useClass === "house" && seeded(building.id, 71) < 0.22 ? 3 : 0;
  const cornice: 0 | 1 | 2 = historic ? 2
    : useClass === "apartment" ? (seeded(building.id, 72) < 0.5 ? 0 : 1)
    : useClass === "service" ? 0 : 1;
  // Refino 12: solução de entrada por uso + caráter do quarteirão.
  // Casarão colonial quase nunca tem marquise (degrau de pedra);
  // casa de bairro mistura alpendre leve e só degrau conforme o
  // trecho; prédio/institucional ganha marquise de portaria/entrada;
  // comércio com vitrine usa marquise corrida (fora daqui), serviço
  // só degrau. Tubo de queda é quase certo com platibanda/laje e
  // comum no beiral de bairro, raro no casarão.
  const porchRoll = seeded(building.id, 90);
  const porch: 0 | 1 | 2 = church ? 0
    : useClass === "institutional" || useClass === "apartment"
      ? (porchRoll < 0.82 ? 2 : 1)
    : useClass === "commercial" ? (porchRoll < 0.6 ? 2 : 1)
    : useClass === "service" ? 1
    : historic ? (porchRoll < 0.06 ? 2 : porchRoll < 0.84 ? 1 : 0)
    : porchRoll < 0.14 + block.porchBias * 0.34 ? 2
    : porchRoll < 0.78 ? 1 : 0;
  const downpipe = !church && seeded(building.id, 91) <
    (parapet ? 0.86
      : historic ? 0.38
      : 0.42 + block.pipeBias * 0.34);
  const meter = !church && useClass !== "service" &&
    seeded(building.id, 92) < (historic ? 0.42 : 0.68);
  const plate = !church && useClass !== "service" &&
    seeded(building.id, 93) < 0.74;
  return {
    wall, trim, plinth, roof, shutter, glassTop, glassBottom,
    totalHeight, roofHeight, wallHeight, roofForm, parapet, eave,
    age, useClass, frame, spacing, floorHeight, windowW, windowH,
    arched, shutterMode, balcony, cornice,
    doorBias: seeded(building.id, 73),
    gate: (useClass === "house" || useClass === "historic-house") &&
      seeded(building.id, 74) < 0.34,
    storefront: (building.kind === "retail" || building.kind === "commercial") ||
      (useClass === "commercial" && seeded(building.id, 75) < 0.55),
    tileScale: block.tileScale,
    // Refino 9: lateral "cega" vira lateral esparsa (ritmo ralo),
    // nunca parede lisa sem nenhum vão — fachada cega de verdade
    // só existe onde a planta não tem parede para a rua.
    sideBlank: seeded(building.id, 76) < 0.16,
    porch, downpipe, meter, plate,
    stain: THREE.MathUtils.clamp(age * 1.18 - 0.16, 0, 1),
    grilleFull: seeded(building.id, 94) < 0.3 + block.grilleBias * 0.5,
    phase: seeded(building.id, 197),
  };
}

/**
 * Troca cor Float32 por Uint8 normalizado e normal Float32 por
 * Int8 normalizado numa geometria já com normais calculadas.
 */
function compactColorNormal(
  geometry: THREE.BufferGeometry, colors: ArrayLike<number>,
): void {
  const colorBytes = new Uint8Array(colors.length);
  for (let i = 0; i < colors.length; i++) {
    colorBytes[i] = Math.round(THREE.MathUtils.clamp(colors[i], 0, 1) * 255);
  }
  geometry.setAttribute(
    "color", new THREE.Uint8BufferAttribute(colorBytes, 3, true),
  );
  const normalAttr = geometry.attributes.normal;
  const normalBytes = new Int8Array(normalAttr.count * 3);
  for (let i = 0; i < normalAttr.count; i++) {
    normalBytes[i * 3] = Math.round(normalAttr.getX(i) * 127);
    normalBytes[i * 3 + 1] = Math.round(normalAttr.getY(i) * 127);
    normalBytes[i * 3 + 2] = Math.round(normalAttr.getZ(i) * 127);
  }
  geometry.setAttribute(
    "normal", new THREE.Int8BufferAttribute(normalBytes, 3, true),
  );
}

/** Acumula triângulos coloridos num único BufferGeometry (performance). */
class MeshBuilder {
  positions: number[] = [];
  colors: number[] = [];
  uvs: number[] = [];
  indices: number[] = [];
  private vertex = 0;

  tri(a: Vec3, b: Vec3, c: Vec3, color: THREE.Color): void {
    this.positions.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.colors.push(color.r, color.g, color.b);
    this.uvs.push(a[0] * 0.3, a[2] * 0.3, b[0] * 0.3, b[2] * 0.3, c[0] * 0.3, c[2] * 0.3);
    this.indices.push(this.vertex, this.vertex + 1, this.vertex + 2);
    this.vertex += 3;
  }

  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, color: THREE.Color): void {
    // a-b-c-d em volta do quadrilátero
    this.tri(a, b, c, color);
    this.tri(a, c, d, color);
  }

  /** Triângulo com cor por vértice (gradiente) e UV explícito. */
  triGrad(
    a: Vec3, b: Vec3, c: Vec3,
    ca: THREE.Color, cb: THREE.Color, cc: THREE.Color,
    uvs?: [number, number][],
  ): void {
    this.positions.push(...a, ...b, ...c);
    this.colors.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cc.r, cc.g, cc.b);
    if (uvs) this.uvs.push(...uvs[0], ...uvs[1], ...uvs[2]);
    else this.uvs.push(a[0] * 0.3, a[2] * 0.3, b[0] * 0.3, b[2] * 0.3, c[0] * 0.3, c[2] * 0.3);
    this.indices.push(this.vertex, this.vertex + 1, this.vertex + 2);
    this.vertex += 3;
  }

  /** Quad a-b-c-d com cor de baixo (a,b) e de cima (c,d) + UV local. */
  quadGrad(
    a: Vec3, b: Vec3, c: Vec3, d: Vec3,
    bottom: THREE.Color, top: THREE.Color,
    uv?: [number, number, number, number], // u0,u1,v0,v1
  ): void {
    const uvs: [number, number][] | undefined = uv
      ? [[uv[0], uv[2]], [uv[1], uv[2]], [uv[1], uv[3]], [uv[0], uv[3]]]
      : undefined;
    this.triGrad(a, b, c, bottom, bottom, top,
      uvs ? [uvs[0], uvs[1], uvs[2]] : undefined);
    this.triGrad(a, c, d, bottom, top, top,
      uvs ? [uvs[0], uvs[2], uvs[3]] : undefined);
  }

  /** Caixa orientada por eixos locais (tangente/normal da fachada). */
  box(
    center: Vec3, tangent: Vec2, normal: Vec2,
    width: number, depth: number, y0: number, y1: number,
    color: THREE.Color,
  ): void {
    const corner = (tw: number, nd: number, y: number): Vec3 => [
      center[0] + tangent[0] * tw + normal[0] * nd,
      y,
      center[2] + tangent[1] * tw + normal[1] * nd,
    ];
    const hw = width / 2, hd = depth / 2;
    const f = [corner(-hw, hd, y0), corner(hw, hd, y0), corner(hw, hd, y1), corner(-hw, hd, y1)];
    const bk = [corner(hw, -hd, y0), corner(-hw, -hd, y0), corner(-hw, -hd, y1), corner(hw, -hd, y1)];
    this.quad(f[0], f[1], f[2], f[3], color);
    this.quad(bk[0], bk[1], bk[2], bk[3], color);
    this.quad(bk[1], f[0], f[3], bk[2], color);
    this.quad(f[1], bk[0], bk[3], f[2], color);
    this.quad(f[3], f[2], bk[3], bk[2], color);
  }

  build(material: THREE.Material): THREE.Mesh {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    // Atributos compactos (cor Uint8, normal Int8, UV só se o
    // material tem textura): 18-26 B/vértice em vez de 44. O detalhe
    // de fachada do núcleo histórico é a maior geometria do jogo;
    // sem isto ele sozinho passava de 300 MB de atributos.
    compactColorNormal(geometry, this.colors);
    if ((material as THREE.MeshStandardMaterial).map) {
      geometry.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
    }
    // Libera os arrays JS (number[]) já copiados: sem isto o pico de
    // heap da construção fica retido até o GC passar — no celular
    // esse pico derrubava a aba (ver docs/PERF-FIX-A56.md).
    this.positions = []; this.colors = []; this.uvs = []; this.indices = [];
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }
}

interface SurfaceTexture {
  map: THREE.CanvasTexture; bump: THREE.CanvasTexture;
  rough: THREE.CanvasTexture; normal?: THREE.CanvasTexture;
}

function seededRandom(seedStart: number): () => number {
  let seed = seedStart;
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function makeTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  pbr: PbrOptions = { roughDark: 0.80, roughLight: 0.97 },
): SurfaceTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  draw(canvas.getContext("2d")!, size);
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = typeof window !== "undefined" &&
    window.matchMedia("(pointer: coarse)").matches ? 4 : 8;
  const bump = new THREE.CanvasTexture(canvas);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.anisotropy = typeof window !== "undefined" &&
    window.matchMedia("(pointer: coarse)").matches ? 2 : 4;
  const derived = derivePbr(canvas, pbr);
  return { map, bump, rough: derived.rough, normal: derived.normal };
}

/**
 * Telha cerâmica: canaletas com sombreamento próprio, fiadas com
 * sombra, variação peça a peça e manchas de musgo/poeira. Quase branca
 * porque a cor real vem do vértice (multiplicação).
 */
const textureCache = new Map<string, SurfaceTexture>();
function cachedTexture(key: string, make: () => SurfaceTexture): SurfaceTexture {
  let tex = textureCache.get(key);
  if (!tex) { tex = make(); textureCache.set(key, tex); }
  return tex;
}
function tileTexture(): SurfaceTexture {
  return cachedTexture("tile", () => tileTextureUncached());
}
function tileTextureUncached(): SurfaceTexture {
  return makeTexture(512, (ctx, size) => {
    const random = seededRandom(1234);
    ctx.fillStyle = "#e8e2da";
    ctx.fillRect(0, 0, size, size);
    const cols = 8;
    const rows = 6;
    const w = size / cols;
    const h = size / rows;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const x = col * w;
        const y = row * h;
        // Canaleta: centro claro, bordas em sombra.
        const grad = ctx.createLinearGradient(x, 0, x + w, 0);
        const tone = 0.86 + random() * 0.22;
        const base = Math.floor(238 * tone);
        grad.addColorStop(0, `rgb(${base - 82},${base - 92},${base - 94})`);
        grad.addColorStop(0.42, `rgb(${base},${base - 8},${base - 16})`);
        grad.addColorStop(0.72, `rgb(${base - 18},${base - 26},${base - 30})`);
        grad.addColorStop(1, `rgb(${base - 88},${base - 98},${base - 100})`);
        ctx.fillStyle = grad;
        ctx.fillRect(x, y, w, h);
        // Sombra da fiada de cima sobre esta.
        const shade = ctx.createLinearGradient(0, y, 0, y + h);
        shade.addColorStop(0, "rgba(52,26,14,0.5)");
        shade.addColorStop(0.22, "rgba(52,26,14,0.08)");
        shade.addColorStop(0.85, "rgba(255,246,230,0.10)");
        shade.addColorStop(1, "rgba(52,26,14,0.34)");
        ctx.fillStyle = shade;
        ctx.fillRect(x, y, w, h);
        if (random() > 0.82) { // telha trocada/escura
          ctx.fillStyle = "rgba(70,48,36,0.35)";
          ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
        }
      }
    }
    // Musgo e poeira acumulados.
    for (let i = 0; i < 26; i++) {
      const x = random() * size;
      const y = random() * size;
      const r = 14 + random() * 52;
      const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, i % 2
        ? "rgba(74,84,52,0.20)" : "rgba(96,72,50,0.18)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 5000; i++) {
      const shade = 190 + Math.floor(random() * 60);
      ctx.fillStyle = `rgba(${shade},${shade - 12},${shade - 26},0.5)`;
      ctx.fillRect(random() * size, random() * size, 2, 2);
    }
  }, PBR_PRESETS.telha);
}

/**
 * Reboco caiado: grão fino, manchas de umidade, escorridos verticais
 * e sujeira — sobre a cor da fachada (multiplicação), por isso claro.
 */
function stuccoTexture(): SurfaceTexture {
  return cachedTexture("stucco", () => stuccoTextureUncached());
}
function stuccoTextureUncached(): SurfaceTexture {
  return makeTexture(512, (ctx, size) => {
    const random = seededRandom(777);
    ctx.fillStyle = "#f4f1ea";
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 34; i++) {
      const x = random() * size;
      const y = random() * size;
      const r = 30 + random() * 120;
      const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, i % 3 === 0
        ? "rgba(150,138,112,0.20)"
        : i % 3 === 1 ? "rgba(120,118,104,0.16)" : "rgba(255,255,250,0.18)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // Escorridos de chuva a partir de pontos altos.
    for (let i = 0; i < 22; i++) {
      const x = random() * size;
      const y = random() * size * 0.7;
      const len = 50 + random() * 170;
      const grad = ctx.createLinearGradient(0, y, 0, y + len);
      grad.addColorStop(0, "rgba(104,98,84,0.22)");
      grad.addColorStop(1, "rgba(104,98,84,0)");
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, 2.5 + random() * 5, len);
    }
    // Descascado revelando reboco/tijolo (manchas irregulares).
    for (let i = 0; i < 7; i++) {
      const x = random() * size, y = random() * size;
      ctx.fillStyle = i % 2 ? "rgba(169,113,79,0.30)" : "rgba(203,191,165,0.38)";
      ctx.beginPath();
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2;
        const r = 10 + random() * 30;
        const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r * 0.7;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.fill();
    }
    // Trincas finas.
    ctx.strokeStyle = "rgba(110,102,88,0.35)";
    ctx.lineWidth = 1;
    for (let i = 0; i < 8; i++) {
      let x = random() * size;
      let y = random() * size;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let step = 0; step < 7; step++) {
        x += (random() - 0.5) * 30;
        y += random() * 34;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    for (let i = 0; i < 14000; i++) {
      const shade = 205 + Math.floor(random() * 48);
      ctx.fillStyle = `rgba(${shade},${shade - 6},${shade - 18},0.55)`;
      ctx.fillRect(random() * size, random() * size, 2, 2);
    }
  }, PBR_PRESETS.reboco);
}

/** Atlas de esquadria: metade veneziana (lamelas), metade porta
 * almofadada de 2 folhas. Quase branco: a cor vem do vértice. */
function joineryTexture(): SurfaceTexture {
  return cachedTexture("joinery", () => joineryTextureUncached());
}
function joineryTextureUncached(): SurfaceTexture {
  return makeTexture(512, (ctx, size) => {
    const random = seededRandom(31337);
    ctx.fillStyle = "#f2efe9";
    ctx.fillRect(0, 0, size, size);
    // Veneziana (x 0..256): lamelas horizontais com sombra.
    for (let y = 0; y < size; y += 16) {
      const grad = ctx.createLinearGradient(0, y, 0, y + 16);
      grad.addColorStop(0, "rgba(255,255,255,0.55)");
      grad.addColorStop(0.55, "rgba(120,115,105,0.18)");
      grad.addColorStop(1, "rgba(30,28,24,0.62)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, y, 256, 16);
    }
    ctx.fillStyle = "rgba(40,36,30,0.75)";
    ctx.fillRect(124, 0, 8, size); // montante central
    ctx.fillRect(0, 0, 10, size); ctx.fillRect(246, 0, 10, size);
    ctx.fillRect(0, 0, 256, 12); ctx.fillRect(0, size - 12, 256, 12);
    // Porta (x 256..512): 2 folhas, almofadas em relevo, bandeira.
    ctx.fillStyle = "rgba(40,36,30,0.8)";
    ctx.fillRect(380, 0, 8, size);
    ctx.fillRect(256, 0, 10, size); ctx.fillRect(502, 0, 10, size);
    ctx.fillRect(256, 0, 256, 12); ctx.fillRect(256, size - 12, 256, 12);
    ctx.fillRect(256, 62, 256, 10); // travessa da bandeira
    for (const px of [282, 404]) {
      for (const py of [96, 300]) {
        ctx.strokeStyle = "rgba(35,30,24,0.65)";
        ctx.lineWidth = 7;
        ctx.strokeRect(px, py, 82, 168);
        ctx.strokeStyle = "rgba(255,255,255,0.5)";
        ctx.lineWidth = 3;
        ctx.strokeRect(px + 8, py + 8, 66, 152);
        ctx.fillStyle = "rgba(90,82,70,0.16)";
        ctx.fillRect(px + 10, py + 10, 62, 148);
      }
    }
    // Veio de madeira: linhas verticais onduladas claras/escuras
    // sobre veneziana e porta (a cor pintada vem do vértice).
    for (let i = 0; i < 90; i++) {
      const x0 = random() * size;
      ctx.strokeStyle = i % 2
        ? "rgba(80,64,44,0.20)" : "rgba(255,250,238,0.20)";
      ctx.lineWidth = 1 + random() * 1.6;
      ctx.beginPath();
      ctx.moveTo(x0, 0);
      for (let y = 0; y <= size; y += 42) {
        ctx.lineTo(x0 + Math.sin(y * 0.02 + i) * 3.5, y);
      }
      ctx.stroke();
    }
    for (let i = 0; i < 6000; i++) {
      const shade = 190 + Math.floor(random() * 55);
      ctx.fillStyle = `rgba(${shade},${shade - 5},${shade - 14},0.4)`;
      ctx.fillRect(random() * size, random() * size, 2, 2);
    }
  }, PBR_PRESETS.esquadria);
}

interface Edge {
  a: Vec2; b: Vec2; length: number;
  tangent: Vec2; normal: Vec2; mid: Vec2;
}

function polygonEdges(polygon: Vec2[], centroid: Vec2): Edge[] {
  const edges: Edge[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const length = Math.hypot(dx, dz);
    if (length < 0.5) continue;
    const tangent: Vec2 = [dx / length, dz / length];
    let normal: Vec2 = [tangent[1], -tangent[0]];
    const mid: Vec2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if ((mid[0] - centroid[0]) * normal[0] + (mid[1] - centroid[1]) * normal[1] < 0) {
      normal = [-normal[0], -normal[1]];
    }
    edges.push({ a, b, length, tangent, normal, mid });
  }
  return edges;
}

/** Grade espacial dos pontos de via, para achar a fachada da rua. */
export type RoadGrid = Map<string, Vec2[]>;
export function createRoadGrid(roads: Road[]): RoadGrid {
  const grid = new Map<string, Vec2[]>();
  for (const road of roads) {
    for (const p of road.points) {
      const key = `${Math.floor(p[0] / 30)},${Math.floor(p[2] / 30)}`;
      const list = grid.get(key) ?? [];
      list.push([p[0], p[2]]);
      grid.set(key, list);
    }
  }
  return grid;
}

function distanceToRoad(grid: RoadGrid, x: number, z: number): number {
  let best = Infinity;
  const cx = Math.floor(x / 30), cz = Math.floor(z / 30);
  for (let i = -2; i <= 2; i++) {
    for (let j = -2; j <= 2; j++) {
      for (const [px, pz] of grid.get(`${cx + i},${cz + j}`) ?? []) {
        const d = (px - x) ** 2 + (pz - z) ** 2;
        if (d < best) best = d;
      }
    }
  }
  return Math.sqrt(best);
}

/** Quad de fachada: centro sobre a parede, deslocado para fora. */
function facadeQuad(
  builder: MeshBuilder, edge: Edge, along: number,
  y0: number, y1: number, width: number, offset: number,
  color: THREE.Color,
): void {
  const cx = edge.a[0] + edge.tangent[0] * along + edge.normal[0] * offset;
  const cz = edge.a[1] + edge.tangent[1] * along + edge.normal[1] * offset;
  const hw = width / 2;
  builder.quad(
    [cx - edge.tangent[0] * hw, y0, cz - edge.tangent[1] * hw],
    [cx + edge.tangent[0] * hw, y0, cz + edge.tangent[1] * hw],
    [cx + edge.tangent[0] * hw, y1, cz + edge.tangent[1] * hw],
    [cx - edge.tangent[0] * hw, y1, cz - edge.tangent[1] * hw],
    color,
  );
}

/** Arco (semicírculo) sobre porta/janela sineira. */
function facadeArch(
  builder: MeshBuilder, edge: Edge, along: number,
  yBase: number, radius: number, offset: number,
  color: THREE.Color,
): void {
  const cx = edge.a[0] + edge.tangent[0] * along + edge.normal[0] * offset;
  const cz = edge.a[1] + edge.tangent[1] * along + edge.normal[1] * offset;
  const steps = 5;
  for (let i = 0; i < steps; i++) {
    const a0 = (i / steps) * Math.PI;
    const a1 = ((i + 1) / steps) * Math.PI;
    builder.tri(
      [cx, yBase, cz],
      [cx + edge.tangent[0] * Math.cos(a0) * radius, yBase + Math.sin(a0) * radius,
       cz + edge.tangent[1] * Math.cos(a0) * radius],
      [cx + edge.tangent[0] * Math.cos(a1) * radius, yBase + Math.sin(a1) * radius,
       cz + edge.tangent[1] * Math.cos(a1) * radius],
      color,
    );
  }
}

/** Quad de fachada com gradiente vertical (rodapé/umidade, vidro). */
function facadeQuadGrad(
  builder: MeshBuilder, edge: Edge, along: number,
  y0: number, y1: number, width: number, offset: number,
  bottom: THREE.Color, top: THREE.Color,
  uv?: [number, number, number, number],
): void {
  const cx = edge.a[0] + edge.tangent[0] * along + edge.normal[0] * offset;
  const cz = edge.a[1] + edge.tangent[1] * along + edge.normal[1] * offset;
  const hw = width / 2;
  builder.quadGrad(
    [cx - edge.tangent[0] * hw, y0, cz - edge.tangent[1] * hw],
    [cx + edge.tangent[0] * hw, y0, cz + edge.tangent[1] * hw],
    [cx + edge.tangent[0] * hw, y1, cz + edge.tangent[1] * hw],
    [cx - edge.tangent[0] * hw, y1, cz - edge.tangent[1] * hw],
    bottom, top, uv,
  );
}

/** Faixa de arco (moldura) entre raio interno e externo. */
function facadeArchBand(
  builder: MeshBuilder, edge: Edge, along: number,
  yBase: number, rInner: number, rOuter: number, offset: number,
  color: THREE.Color,
): void {
  const cx = edge.a[0] + edge.tangent[0] * along + edge.normal[0] * offset;
  const cz = edge.a[1] + edge.tangent[1] * along + edge.normal[1] * offset;
  const steps = 7;
  const pt = (angle: number, r: number): Vec3 => [
    cx + edge.tangent[0] * Math.cos(angle) * r,
    yBase + Math.sin(angle) * r,
    cz + edge.tangent[1] * Math.cos(angle) * r,
  ];
  for (let i = 0; i < steps; i++) {
    const a0 = (i / steps) * Math.PI;
    const a1 = ((i + 1) / steps) * Math.PI;
    builder.quad(pt(a0, rInner), pt(a1, rInner), pt(a1, rOuter), pt(a0, rOuter), color);
  }
}

// ---------------------------------------------------------------------------
// Refino 12 — fachada de rua perto do jogador.
//
// O vão era um carimbo plano: quad de recesso + quad de vidro +
// moldura, todos paralelos à parede. Aqui o vão ganha profundidade
// real com planos perpendiculares baratos (ombreira, soffit da
// verga, topo do peitoril com pingadeira), a entrada ganha
// degrau/marquise conforme uso+quarteirão, comércio/institucional
// ganha marquise corrida genérica sem placa, e platibanda/tubo de
// queda/medidor/placa lisa fecham a leitura de rua. Cores sempre
// derivadas da paleta do imóvel (parede/moldura/soco/veneziana
// escurecidos) — nenhuma cor, foto, marca ou texto inventado.
//
// Teto medido por prédio (só tris EXTRAS do Refino 12, fundidos
// nos MeshBuilders existentes = 0 draw call novo):
//   build completo <= 384 tris/prédio, derivado nDSM <= 128.
// O orçamento é gasto nesta ordem: platibanda/cornija, entrada
// (degrau/marquise/placa/medidor), tubo de queda, marquise
// corrida, recesso dos vãos, grade/varanda. O nível de recesso é
// escolhido ANTES do loop pelo nº estimado de vãos da frente
// (tier), então prédio alto não detalha só os primeiros vãos e
// deixa o resto liso: a fachada inteira cai de nível junta.
// Custos por peça (quad = 2 tris): vão nível 2 = 10 (ombreiras 4
// + verga 2 + peitoril 2 + mancha 2; arqueado 8, sem verga reta),
// nível 1 = 8, nível 0 = 2; porta = ombreiras/verga 6 + degrau 8
// + marquise 12 + placa 2 + medidor 8; marquise corrida = 10 +
// até 6 apoios; tubo de queda = 12; platibanda = 2/aresta de
// pingadeira + mancha 2/faixa; sacada = 6, julieta = 4, grade
// térrea completa = +8. Derivado: verga em sombra 2/vão, marquise
// de porta 6, tubo 4, placa/medidor 2+2 — teto menor, mesma regra.
// ---------------------------------------------------------------------------

/** Orçamento de tris extras do Refino 12 por prédio. */
interface FacadeBudget { left: number }

function budgetTake(budget: FacadeBudget, tris: number): boolean {
  if (budget.left < tris) return false;
  budget.left -= tris;
  return true;
}

/** Ponto na fachada: `along` na parede, `offset` para fora dela. */
function facadePoint(
  edge: Edge, along: number, y: number, offset: number,
): Vec3 {
  return [
    edge.a[0] + edge.tangent[0] * along + edge.normal[0] * offset,
    y,
    edge.a[1] + edge.tangent[1] * along + edge.normal[1] * offset,
  ];
}

/** Plano perpendicular à fachada (ombreira do vão, lateral de laje). */
function facadeJamb(
  builder: MeshBuilder, edge: Edge, along: number,
  y0: number, y1: number, off0: number, off1: number,
  color: THREE.Color,
): void {
  builder.quad(
    facadePoint(edge, along, y0, off0),
    facadePoint(edge, along, y0, off1),
    facadePoint(edge, along, y1, off1),
    facadePoint(edge, along, y1, off0),
    color,
  );
}

/** Plano horizontal rente à fachada (verga, topo de peitoril). */
function facadeSoffit(
  builder: MeshBuilder, edge: Edge, along: number, width: number,
  y: number, off0: number, off1: number, color: THREE.Color,
): void {
  const hw = width / 2;
  builder.quad(
    facadePoint(edge, along - hw, y, off0),
    facadePoint(edge, along + hw, y, off0),
    facadePoint(edge, along + hw, y, off1),
    facadePoint(edge, along - hw, y, off1),
    color,
  );
}

interface SlabColors {
  top: THREE.Color; face: THREE.Color;
  under?: THREE.Color; sides?: THREE.Color;
}

/**
 * Laje fina rente à fachada (marquise, degrau, soleira): topo +
 * frente sempre; fundo em sombra e laterais conforme o nível.
 * Custo: 4 tris (topo+frente), 6 (+fundo), 8 (+laterais), 10 tudo.
 * Sem face de trás/fundo oculto — a caixa genérica gastaria 10
 * tris e ainda deixaria a marquise sem fundo visível da rua.
 */
function facadeSlab(
  builder: MeshBuilder, edge: Edge, along: number, width: number,
  off0: number, off1: number, y0: number, y1: number,
  colors: SlabColors,
): void {
  facadeSoffit(builder, edge, along, width, y1, off0, off1, colors.top);
  if (colors.under) {
    facadeSoffit(builder, edge, along, width, y0, off0, off1, colors.under);
  }
  facadeQuad(builder, edge, along, y0, y1, width, off1, colors.face);
  if (colors.sides) {
    facadeJamb(builder, edge, along - width / 2, y0, y1, off0, off1, colors.sides);
    facadeJamb(builder, edge, along + width / 2, y0, y1, off0, off1, colors.sides);
  }
}

/** Mancha de escorrimento contida: escura no topo, some na parede. */
function stainQuad(
  builder: MeshBuilder, edge: Edge, along: number,
  yBottom: number, yTop: number, width: number,
  wall: THREE.Color, amount: number,
): void {
  const damp = new THREE.Color(0x3f4438);
  facadeQuadGrad(builder, edge, along, yBottom, yTop, width, 0.075,
    wall, wall.clone().lerp(damp, 0.34 + amount * 0.34));
}

/**
 * Recesso profundo de um vão da frente/rua. Nível 2: ombreiras +
 * verga em sombra + topo do peitoril (pingadeira) + mancha;
 * nível 1: sem mancha; nível 0: só a sombra da verga (arqueado:
 * só o topo do peitoril, a verga reta cortaria o arco).
 */
function addWindowRecess(
  details: MeshBuilder, edge: Edge, along: number,
  wy0: number, wy1: number, winW: number, level: 0 | 1 | 2,
  arched: boolean, minY: number, style: BuildingStyle,
  budget: FacadeBudget,
): void {
  const stainLen = level === 2 && style.stain > 0.22
    ? Math.min(0.32 + style.stain * 0.55, wy0 - 0.26 - (minY + 0.08))
    : 0;
  const cost = level === 0 ? 2
    : 4 + (arched ? 0 : 2) + 2 + (stainLen > 0.16 ? 2 : 0);
  if (!budgetTake(budget, cost)) {
    if (level > 0) {
      addWindowRecess(details, edge, along, wy0, wy1, winW, 0,
        arched, minY, style, budget);
    }
    return;
  }
  const jamb = style.wall.clone().multiplyScalar(0.48).lerp(RECESS, 0.35);
  const shadow = RECESS.clone().lerp(style.wall, 0.2);
  if (level === 0) {
    if (arched) {
      facadeSoffit(details, edge, along, winW + 0.42, wy0 - 0.06,
        0.05, 0.2, style.trim);
    } else {
      facadeSoffit(details, edge, along, winW + 0.24, wy1 + 0.02,
        0.05, 0.17, shadow);
    }
    return;
  }
  for (const side of [-1, 1]) {
    facadeJamb(details, edge, along + side * (winW / 2 + 0.01),
      wy0, wy1, 0.05, 0.145, jamb);
  }
  if (!arched) {
    facadeSoffit(details, edge, along, winW + 0.24, wy1 + 0.02,
      0.05, 0.17, shadow);
  }
  // Topo do peitoril avançando 2 cm além da face: a pingadeira.
  facadeSoffit(details, edge, along, winW + 0.42, wy0 - 0.06,
    0.05, 0.2, style.trim);
  if (stainLen > 0.16) {
    stainQuad(details, edge, along, wy0 - 0.26 - stainLen, wy0 - 0.26,
      winW * (0.5 + style.stain * 0.25), style.wall, style.stain);
  }
}

/**
 * Entrada de rua: ombreiras/verga da porta, degrau+soleira ou
 * marquise/alpendre leve conforme o estilo, placa lisa e caixa
 * de medidor. `cheap` é a versão do derivado (sem ombreiras,
 * marquise sem laterais/apoios, medidor só a frente).
 */
function addDoorStreetDetails(
  details: MeshBuilder, edge: Edge, along: number,
  base: number, doorTop: number, wallTop: number,
  style: BuildingStyle, budget: FacadeBudget,
  cheap: boolean, marqueeCorrida: boolean,
): void {
  const jamb = style.wall.clone().multiplyScalar(0.48).lerp(RECESS, 0.35);
  const shadow = RECESS.clone().lerp(style.wall, 0.2);
  if (!cheap && budgetTake(budget, style.arched ? 4 : 6)) {
    for (const side of [-1, 1]) {
      facadeJamb(details, edge, along + side * 0.63,
        base + 0.02, doorTop, 0.05, 0.14, jamb);
    }
    if (!style.arched) {
      facadeSoffit(details, edge, along, 1.5, doorTop + 0.01,
        0.05, 0.16, shadow);
    }
  }
  // Degrau+soleira (porch 1/2) ou só soleira rasa (porch 0).
  const stepW = Math.min(style.porch === 0 ? 1.6 : 1.85, edge.length - 0.3);
  if (stepW > 0.9 && budgetTake(budget, cheap || style.porch === 0 ? 4 : 8)) {
    facadeSlab(details, edge, along, stepW, 0.02,
      style.porch === 0 ? 0.24 : 0.4,
      base - 0.04, base + (style.porch === 0 ? 0.05 : 0.09),
      {
        top: style.plinth.clone().lerp(style.trim, 0.3),
        face: style.plinth,
        sides: cheap || style.porch === 0
          ? undefined : style.plinth.clone().multiplyScalar(0.8),
      });
  }
  // Marquise/alpendre leve sobre a porta (comércio com vitrine
  // recebe a corrida no lugar; aqui é portaria/entrada/casa).
  if (style.porch === 2 && !marqueeCorrida &&
      doorTop + 0.48 < wallTop && edge.length >= 3) {
    const wide = style.useClass === "institutional" ||
      style.useClass === "apartment";
    const width = Math.min(wide ? 2.7 : 2.05, edge.length - 0.4);
    const center = THREE.MathUtils.clamp(
      along, width / 2 + 0.08, edge.length - width / 2 - 0.08);
    if (budgetTake(budget, cheap ? 6 : 12)) {
      const y0 = doorTop + 0.3, y1 = doorTop + 0.41;
      facadeSlab(details, edge, center, width, 0.02, cheap ? 0.8 : 0.92,
        y0, y1, {
          top: style.trim.clone().lerp(style.wall, 0.35),
          face: style.trim,
          under: shadow,
          sides: cheap ? undefined : style.trim.clone().multiplyScalar(0.82),
        });
      if (!cheap) {
        // Apoios triangulares nas pontas (1 tri cada).
        for (const side of [-1, 1]) {
          const x = center + side * (width / 2 - 0.2);
          details.tri(
            facadePoint(edge, x, doorTop + 0.02, 0.06),
            facadePoint(edge, x, y0, 0.06),
            facadePoint(edge, x, y0, 0.78),
            style.trim.clone().multiplyScalar(0.7),
          );
        }
      }
    }
  }
  // Placa lisa do número (sem texto) de um lado, medidor do outro;
  // lado que não cabe na frente é simplesmente omitido.
  const plateSide = along + 1.06 < edge.length - 0.15 ? 1
    : along - 1.06 > 0.15 ? -1 : 0;
  if (style.plate && plateSide !== 0 && budgetTake(budget, 2)) {
    facadeQuad(details, edge, along + plateSide * 1.02,
      base + 1.52, base + 1.82, 0.24, 0.1,
      style.shutter.clone().multiplyScalar(0.8));
  }
  const meterSide = plateSide === 1 ? -1 : 1;
  const meterAlong = along + meterSide * 1.1;
  if (style.meter && meterAlong > 0.28 &&
      meterAlong < edge.length - 0.28 &&
      budgetTake(budget, cheap ? 2 : 8)) {
    const boxColor = style.plinth.clone().lerp(style.trim, 0.45);
    facadeQuad(details, edge, meterAlong, base + 0.95, base + 1.58,
      0.44, 0.16, boxColor);
    if (!cheap) {
      facadeSoffit(details, edge, meterAlong, 0.48, base + 1.58,
        0.03, 0.19, boxColor.clone().multiplyScalar(0.9));
      facadeJamb(details, edge, meterAlong + meterSide * 0.22,
        base + 0.95, base + 1.58, 0.03, 0.16,
        boxColor.clone().multiplyScalar(0.78));
      facadeQuad(details, edge, meterAlong, base + 1.03, base + 1.5,
        0.33, 0.175, boxColor.clone().multiplyScalar(0.72));
    }
  }
}

/**
 * Marquise corrida genérica de comércio/institucional: laje
 * contínua sobre vitrine/entrada, sem placa nem marca. Apoios
 * triangulares a cada ~3,2 m (teto 6) no build completo.
 */
function addMarqueeCorrida(
  details: MeshBuilder, edge: Edge, base: number, wallTop: number,
  style: BuildingStyle, budget: FacadeBudget, cheap: boolean,
): void {
  if (edge.length < 5 || base + 3.25 > wallTop) return;
  const width = edge.length - 0.7;
  const brackets = cheap ? 0
    : Math.min(6, Math.floor(width / 3.2) + 1);
  if (!budgetTake(budget, (cheap ? 6 : 10) + brackets)) return;
  const y0 = base + 2.9, y1 = base + 3.02;
  facadeSlab(details, edge, edge.length / 2, width, 0.02, 0.95,
    y0, y1, {
      top: style.trim.clone().lerp(style.wall, 0.4),
      face: style.trim,
      under: RECESS.clone().lerp(style.wall, 0.22),
      sides: cheap ? undefined : style.trim.clone().multiplyScalar(0.82),
    });
  for (let i = 0; i < brackets; i++) {
    const x = 0.55 + (i / Math.max(1, brackets - 1)) * (width - 0.4);
    details.tri(
      facadePoint(edge, x, base + 2.42, 0.06),
      facadePoint(edge, x, y0, 0.06),
      facadePoint(edge, x, y0, 0.82),
      style.trim.clone().multiplyScalar(0.7),
    );
  }
}

/**
 * Tubo de queda pluvial no canto da fachada com mais folga dos
 * vãos (centros aproximados dos slots); sem folga, não entra —
 * tubo sobre moldura de janela lê como erro, não como detalhe.
 */
function addDownpipe(
  details: MeshBuilder, edge: Edge, base: number, topY: number,
  slotCenters: number[], style: BuildingStyle,
  budget: FacadeBudget, cheap: boolean,
): void {
  if (!style.downpipe || edge.length < 4.2 || topY - base < 2.4) return;
  const candidates = [0.3, edge.length - 0.3];
  const clearance = candidates.map((c) =>
    Math.min(...slotCenters.map((s) => Math.abs(s - c)), 99));
  const pick = clearance[1] > clearance[0] ? 1 : 0;
  if (clearance[pick] < 0.6) return;
  const along = candidates[pick];
  const pipe = style.plinth.clone().lerp(style.trim, 0.35);
  const brackets = cheap ? 0 : topY - base > 5.5 ? 3 : 2;
  if (!budgetTake(budget, cheap ? 4 : 6 + brackets * 2)) return;
  facadeQuad(details, edge, along, base + 0.28, topY, 0.11, 0.17, pipe);
  // Cotovelo/joelho na base jogando a água para fora do soco.
  facadeQuad(details, edge, along, base + 0.03, base + 0.3, 0.11, 0.21,
    pipe.clone().multiplyScalar(0.9));
  if (!cheap) {
    facadeJamb(details, edge, along + (pick === 0 ? 0.055 : -0.055),
      base + 0.28, topY, 0.05, 0.17, pipe.clone().multiplyScalar(0.8));
    for (let i = 0; i < brackets; i++) {
      const y = base + 0.75 +
        (i / Math.max(1, brackets - 1)) * Math.max(0.6, topY - base - 1.5);
      facadeQuad(details, edge, along, y, y + 0.055, 0.17, 0.185,
        pipe.clone().multiplyScalar(0.62));
    }
  }
}

/** Tier de detalhe pelo nº estimado de vãos da frente. */
function facadeDetailTier(estFrontWindows: number): 0 | 1 | 2 {
  return estFrontWindows <= 28 ? 0 : estFrontWindows <= 55 ? 1 : 2;
}

/** Nível de recesso do vão por tier/pavimento (-1 = sem extra). */
function windowRecessLevel(
  tier: 0 | 1 | 2, floor: number,
): 0 | 1 | 2 | -1 {
  if (tier === 0) return floor <= 2 ? 2 : 0;
  if (tier === 1) return floor <= 1 ? 2 : floor === 2 ? 1 : -1;
  return floor === 0 ? 2 : floor === 1 ? 1 : -1;
}

/**
 * Janela barata de lateral/fundo (Refino 4): recesso + vidro +
 * peitoril = 6 triangulos, sem moldura/arco. Ritmo tipico
 * declarado, como o restante do detalhe fora do nucleo.
 */
function sideWindow(
  details: MeshBuilder, glazing: MeshBuilder, edge: Edge,
  along: number, wy0: number, wy1: number,
  trim: THREE.Color, glassBottom: THREE.Color, glassTop: THREE.Color,
  dark: boolean, width = 0.94, lintel = false,
): void {
  facadeQuad(details, edge, along, wy0 - 0.04, wy1 + 0.04, width + 0.14, 0.05, RECESS);
  facadeQuadGrad(glazing, edge, along, wy0, wy1, width, 0.075,
    dark ? RECESS : glassBottom, dark ? RECESS : glassTop);
  facadeQuad(details, edge, along, wy0 - 0.15, wy0 - 0.05, width + 0.3, 0.13, trim);
  if (lintel) {
    facadeQuad(details, edge, along, wy1 + 0.05, wy1 + 0.17, width + 0.3, 0.11, trim);
  }
}

export interface BuildBuildingsOptions {
  /** Grade de vias pré-computada (streaming por tile reutiliza). */
  roadGrid?: RoadGrid;
}

export function buildBuildings(
  buildings: Building[], roads: Road[],
  heightAt: (x: number, z: number) => number = () => 0,
  options: BuildBuildingsOptions = {},
): THREE.Group {
  const group = new THREE.Group();
  const wallGeometries: THREE.BufferGeometry[] = [];
  const roofs = new MeshBuilder();
  const details = new MeshBuilder();
  const glazing = new MeshBuilder(); // vidro: material próprio (+1 draw)
  const joinery = new MeshBuilder(); // veneziana/porta com textura (+1 draw)
  const grid = options.roadGrid ?? createRoadGrid(roads);
  // Refino 14: muro/portão/retorno de lote desenhados viram
  // colisor sólido (segmento com altura real); o streaming
  // registra via userData e o PhysicsWorld deduplica por id.
  const physicsColliders: StaticCollider[] = [];
  // Refino 16: contadores do lote (P3 casa/conjunto, P4 torre)
  // p/ o streaming acumular sem replanejar o mapa inteiro.
  const refino16Stats = {
    casa: 0, conjunto: 0, torre: 0, tris: 0, colliders: 0,
  };

  for (const building of buildings) {
    const polygon = building.polygon;
    const centroid: Vec2 = [
      polygon.reduce((s, p) => s + p[0], 0) / polygon.length,
      polygon.reduce((s, p) => s + p[1], 0) / polygon.length,
    ];
    const historic =
      Math.hypot(centroid[0] - HISTORIC_CENTER.x, centroid[1] - HISTORIC_CENTER.z) <
      HISTORIC_RADIUS;
    const church = isChurch(building);
    const base = building.base;

    // Estilo correlacionado por quarteirão + imóvel (Refino 8),
    // compartilhado com o impostor: cor, forma do telhado, ritmo.
    const style = buildingStyle(building, centroid, historic, church);
    const roofHeight = style.roofHeight;
    const wallHeight = style.wallHeight;
    const wallTop = base + wallHeight;
    const wallColor = style.wall;
    const trim = style.trim;
    const plinthColor = style.plinth;
    const roofColor = style.roof;
    const shutter = style.shutter;
    const glassTop = style.glassTop;
    const glassBottom = style.glassBottom;
    const parapet = style.parapet;

    // Paredes: extrusão da planta real.
    const shape = new THREE.Shape();
    polygon.forEach(([x, z], index) => {
      if (index === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    });
    shape.closePath();
    // Fundação: a parede desce até abaixo do terreno mais baixo da
    // planta. Antes descia só 1 m a partir da base (centro) e 225
    // prédios em ladeira flutuavam >0,5 m na borda de baixo. O
    // perímetro é amostrado a cada ≤2 m (vértice + ponto médio
    // perdia a queda no meio de paredes longas) e o teto antigo de
    // base-7 virou base-12: em ladeira forte ele ainda deixava a
    // fundação suspensa sobre o terreno de baixo.
    let terrainMin = Math.min(base, heightAt(centroid[0], centroid[1]));
    for (let i = 0; i < polygon.length; i++) {
      const p = polygon[i];
      const q = polygon[(i + 1) % polygon.length];
      const edgeLength = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const steps = Math.max(1, Math.ceil(edgeLength / 2));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        terrainMin = Math.min(
          terrainMin,
          heightAt(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t),
        );
      }
    }
    const bottom = Math.max(base - 12, Math.min(base - 1, terrainMin - 0.45));
    try {
      const geometry = new THREE.ExtrudeGeometry(shape, {
        depth: wallTop - bottom, bevelEnabled: false,
      });
      geometry.rotateX(-Math.PI / 2);
      geometry.translate(0, bottom, 0);
      const count = geometry.attributes.position.count;
      const colors = new Float32Array(count * 3);
      const posAttr = geometry.attributes.position;
      for (let i = 0; i < count; i++) {
        // Oclusão de contato: escurece perto do chão (sujeira/sombra
        // acumulada na base), sem custo de geometria.
        const y = posAttr.getY(i);
        const t = THREE.MathUtils.clamp((y - (base - 0.4)) / 2.2, 0, 1);
        const f = 0.84 + 0.16 * t;
        // Umidade esverdeada subindo da base.
        const damp = (1 - t) * 0.22;
        colors.set([
          (wallColor.r * (1 - damp) + 0.36 * damp) * f,
          (wallColor.g * (1 - damp) + 0.38 * damp) * f,
          (wallColor.b * (1 - damp) + 0.30 * damp) * f,
        ], i * 3);
      }
      compactColorNormal(geometry, colors);
      wallGeometries.push(geometry);
    } catch {
      continue;
    }

    const edges = polygonEdges(polygon, centroid);
    if (!edges.length) continue;
    // Fachada principal = parede mais perto de uma rua (desempate: a maior).
    const front = church
      ? // Fachada da igreja é a parede voltada para a rua/praça,
        // não a lateral longa do convento. Igrejas principais têm a
        // direção real da fachada registrada em CHURCH_FRONT.
        [...edges]
          .filter((e) => e.length >= 7)
          .sort((e1, e2) => {
            const dir = CHURCH_FRONT[building.id];
            if (dir) {
              const score = (e: Edge) =>
                -(e.normal[0] * dir[0] + e.normal[1] * dir[1]) * 40 +
                Math.abs(e.length - 26) * 0.4;
              return score(e1) - score(e2);
            }
            return (
              distanceToRoad(grid, e1.mid[0], e1.mid[1]) + e1.length * 0.9 -
              (distanceToRoad(grid, e2.mid[0], e2.mid[1]) + e2.length * 0.9)
            );
          })[0] ?? edges[0]
      : [...edges].sort((e1, e2) => {
          const d = distanceToRoad(grid, e1.mid[0], e1.mid[1]) -
            distanceToRoad(grid, e2.mid[0], e2.mid[1]);
          return Math.abs(d) > 2 ? d : e2.length - e1.length;
        })[0];

    // Telhado por forma (Refino 8): quatro águas, meia-água
    // cortada, duas águas, pirâmide, uma água ou laje com
    // platibanda — conforme uso/altura/planta do estilo, não o
    // mesmo chapéu em todo imóvel. A geometria continua leque de
    // águas até a cumeeira (n triângulos + cumeeira), sem custo
    // novo por forma; o que muda é onde a cumeeira começa/termina.
    const { axis, perp, halfLen, halfWid } = style.frame;
    if (style.roofForm !== "flat") {
      // Cumeeira com comprimento mínimo (Refino 9): quatro águas
      // de planta quase quadrada mantém trecho reto em vez de
      // colapsar no ápice da pirâmide.
      const ridgeHalf = style.roofForm === "pyramid" ? 0
        : style.roofForm === "gable" ? Math.max(0.3, halfLen * 0.9)
        : style.roofForm === "half-hip"
          ? Math.max(halfLen * 0.55, halfLen - halfWid * 0.42)
          : style.roofForm === "shed" ? Math.max(0.2, halfLen * 0.86)
          : Math.max(halfLen * 0.4, halfLen - halfWid * 0.85);
      // Uma água: cumeeira deslocada para um lado, água longa
      // dominante e água curta do outro (sem íngreme de pirâmide).
      const ridgeOffset = style.roofForm === "shed"
        ? (seeded(building.id, 77) > 0.5 ? 1 : -1) * halfWid * 0.42
        : 0;
      const center = roofCenter(polygon, style.frame);
      const ridgeCx = center[0] + perp[0] * ridgeOffset;
      const ridgeCz = center[1] + perp[1] * ridgeOffset;
      const ridgeA: Vec3 = [
        ridgeCx - axis[0] * ridgeHalf, wallTop + roofHeight,
        ridgeCz - axis[1] * ridgeHalf,
      ];
      const ridgeB: Vec3 = [
        ridgeCx + axis[0] * ridgeHalf, wallTop + roofHeight,
        ridgeCz + axis[1] * ridgeHalf,
      ];
      // Extremo de cumeeira fora da planta (planta em L) recolhe
      // até entrar: água nenhuma nasce sobre o lote vizinho.
      for (const ridgeEnd of [ridgeA, ridgeB]) {
        for (let shrink = 0; shrink < 6 &&
             !pointInPlant(ridgeEnd[0], ridgeEnd[2], polygon); shrink++) {
          ridgeEnd[0] = ridgeCx + (ridgeEnd[0] - ridgeCx) * 0.72;
          ridgeEnd[2] = ridgeCz + (ridgeEnd[2] - ridgeCz) * 0.72;
        }
      }
      // Beiral pela bissetriz das arestas do vértice (Refino 9):
      // o avanço radial a partir do centroide empurrava canto
      // côncavo para dentro da rua e canto agudo sobre o vizinho.
      // A bissetriz segue a planta; em canto côncavo não avança.
      const eave = polygon.map((pt, i): Vec3 => {
        const prev = polygon[(i + polygon.length - 1) % polygon.length];
        const next = polygon[(i + 1) % polygon.length];
        const edgeNormal = (a: Vec2, b: Vec2): Vec2 => {
          const dx = b[0] - a[0], dz = b[1] - a[1];
          const len = Math.hypot(dx, dz) || 1;
          let nx = dz / len, nz = -dx / len;
          const mx = (a[0] + b[0]) / 2 - center[0];
          const mz = (a[1] + b[1]) / 2 - center[1];
          if (mx * nx + mz * nz < 0) { nx = -nx; nz = -nz; }
          return [nx, nz];
        };
        const n1 = edgeNormal(prev, pt);
        const n2 = edgeNormal(pt, next);
        let bx = n1[0] + n2[0], bz = n1[1] + n2[1];
        const bl = Math.hypot(bx, bz);
        if (bl < 0.35) return [pt[0], wallTop + 0.05, pt[1]]; // côncavo
        bx /= bl; bz /= bl;
        const grow = style.eave * Math.min(1, bl / 1.6);
        return [pt[0] + bx * grow, wallTop + 0.05, pt[1] + bz * grow];
      });
      const underRoof = roofColor.clone().multiplyScalar(0.72);
      // Refino 55: forro triangulado de verdade (leque vazava em
      // planta côncava). Índices da planta valem p/ o anel do
      // beiral, que é a planta deslocada vértice a vértice.
      for (const [i0, i1, i2] of triangulatePlant(polygon)) {
        roofs.tri(eave[i0], eave[i1], eave[i2], underRoof);
      }
      const concaveRoof = isConcavePlant(polygon);
      const moss = new THREE.Color(0x5d6b48);
      for (let i = 0; i < eave.length; i++) {
        const a = eave[i], b = eave[(i + 1) % eave.length];
        const midProj = ((a[0] + b[0]) / 2 - ridgeCx) * axis[0] +
          ((a[2] + b[2]) / 2 - ridgeCz) * axis[1];
        const t = ridgeHalf === 0 ? 0.5
          : THREE.MathUtils.clamp((midProj + ridgeHalf) / (2 * ridgeHalf), 0, 1);
        const ridge: Vec3 = [
          ridgeA[0] + (ridgeB[0] - ridgeA[0]) * t,
          ridgeA[1],
          ridgeA[2] + (ridgeB[2] - ridgeA[2]) * t,
        ];
        const eaveLen = Math.hypot(b[0] - a[0], b[2] - a[2]);
        const midX = (a[0] + b[0]) / 2, midZ = (a[2] + b[2]) / 2;
        const slopeLen = Math.hypot(
          ridge[0] - midX, ridge[1] - a[1], ridge[2] - midZ,
        );
        const ridgeU = eaveLen > 0
          ? ((ridge[0] - a[0]) * (b[0] - a[0]) +
             (ridge[2] - a[2]) * (b[2] - a[2])) / eaveLen
          : 0;
        // Água voltada ao sul (z+) pega menos sol no hemisfério
        // sul: mais musgo/umidade conforme a idade; água ao norte
        // desbota. Variação física declarada, não sorteio por água.
        const outX = midX - centroid[0], outZ = midZ - centroid[1];
        const outLen = Math.hypot(outX, outZ) || 1;
        const southness = Math.max(0, outZ / outLen);
        const northness = Math.max(0, -outZ / outLen);
        const slopeColor = roofColor.clone()
          .lerp(moss, southness * style.age * 0.22)
          .offsetHSL(
            (seeded(building.id + i, 21) - 0.5) * 0.01,
            (seeded(building.id + i, 22) - 0.5) * 0.04,
            northness * 0.025 - southness * 0.02 +
              (seeded(building.id + i, 23) - 0.5) * 0.04,
          );
        // Refino 55: água de planta côncava subdivide (prof. 3) e
        // descarta sub-triângulo cujo centroide está a >0,55 m da
        // planta (beiral legítimo ≤0,44 m): a água não atravessa o
        // entalhe do L sobre o vizinho/rua. O forro triangulado
        // acima fecha o buraco no nível do topo da parede.
        const emitSlope = (
          p: Vec3, q: Vec3, r: Vec3,
          up: [number, number], uq: [number, number],
          ur: [number, number], depth: number,
        ): void => {
          // Só subdivide água que realmente cruza p/ fora da
          // planta (amostra vértices/meios/centroide): côncavo
          // com água contida não paga 64x triângulos.
          const crosses = concaveRoof && [
            p, q, r,
            [(p[0] + q[0]) / 2, 0, (p[2] + q[2]) / 2],
            [(q[0] + r[0]) / 2, 0, (q[2] + r[2]) / 2],
            [(r[0] + p[0]) / 2, 0, (r[2] + p[2]) / 2],
            [(p[0] + q[0] + r[0]) / 3, 0, (p[2] + q[2] + r[2]) / 3],
          ].some((pt) => plantDistance(pt[0], pt[2], polygon) > 0.55);
          if (crosses && depth < 3) {
            const mid = (m: Vec3, n: Vec3): Vec3 => [
              (m[0] + n[0]) / 2, (m[1] + n[1]) / 2, (m[2] + n[2]) / 2];
            const midUv = (
              m: [number, number], n: [number, number],
            ): [number, number] => [(m[0] + n[0]) / 2, (m[1] + n[1]) / 2];
            const pq = mid(p, q), qr = mid(q, r), rp = mid(r, p);
            const upq = midUv(up, uq), uqr = midUv(uq, ur),
              urp = midUv(ur, up);
            emitSlope(p, pq, rp, up, upq, urp, depth + 1);
            emitSlope(pq, q, qr, upq, uq, uqr, depth + 1);
            emitSlope(rp, qr, r, urp, uqr, ur, depth + 1);
            emitSlope(pq, qr, rp, upq, uqr, urp, depth + 1);
            return;
          }
          if (concaveRoof && plantDistance(
            (p[0] + q[0] + r[0]) / 3, (p[2] + q[2] + r[2]) / 3,
            polygon) > 0.55) return;
          roofs.triGrad(p, q, r, slopeColor, slopeColor, slopeColor,
            [up, uq, ur]);
        };
        emitSlope(a, b, ridge, [0, 0],
          [eaveLen / style.tileScale, 0],
          [ridgeU / style.tileScale,
            slopeLen / (style.tileScale * 1.45)], 0);
        if (!parapet) {
          // Testeira do beiral: faixa escura sob a borda da telha
          // (2 tris/aresta) — sem ela a água flutua sobre a parede.
          const fascia = trim.clone().multiplyScalar(0.55)
            .lerp(new THREE.Color(0x4a3826), 0.45);
          details.quad(
            [a[0], a[1] - 0.14, a[2]], [b[0], b[1] - 0.14, b[2]],
            b, a, fascia,
          );
        }
      }
      const ridgeSpan = Math.hypot(ridgeB[0] - ridgeA[0], ridgeB[2] - ridgeA[2]);
      if (ridgeSpan > 0.7) {
        // Cumeeira com tampa cerâmica no trecho real (já recolhido
        // para dentro da planta); pirâmide não ganha caixa no ápice.
        roofs.box(
          [(ridgeA[0] + ridgeB[0]) / 2, 0, (ridgeA[2] + ridgeB[2]) / 2],
          axis, perp,
          ridgeSpan + 0.3, 0.32,
          wallTop + roofHeight - 0.07, wallTop + roofHeight + 0.11,
          RIDGE.clone().lerp(roofColor, 0.35),
        );
      }
    } else {
      // Laje: cor de laje gasta (não telha desbotada uniforme),
      // gradiente de mancha por vértice e volume técnico típico
      // (caixa d'água/casa de máquinas) em laje grande — silhueta
      // de bairro brasileiro em vez de tampa lisa. Platibanda vem
      // na faixa de cornija abaixo.
      const flat = building.roof
        ? roofColor.clone()
        : roofColor.clone().lerp(new THREE.Color(0xcfc4b0), 0.55);
      // Refino 55: laje triangulada (leque do vértice 0 vazava
      // fora da planta côncava, sobre a fachada vizinha).
      for (const [i0, i1, i2] of triangulatePlant(polygon)) {
        const shade = (k: number) => flat.clone().offsetHSL(
          0, 0, (seeded(building.id + k, 78) - 0.5) * 0.07 - style.age * 0.03,
        );
        roofs.triGrad(
          [polygon[i0][0], wallTop + 0.05, polygon[i0][1]],
          [polygon[i1][0], wallTop + 0.05, polygon[i1][1]],
          [polygon[i2][0], wallTop + 0.05, polygon[i2][1]],
          shade(i0), shade(i1), shade(i2),
        );
      }
      const footprint = halfLen * halfWid * 4;
      if (!church && footprint > 170 && seeded(building.id, 79) < 0.62) {
        const back = Math.min(halfWid * 0.4, 2.4);
        const tx = centroid[0] - front.normal[0] * back;
        const tz = centroid[1] - front.normal[1] * back;
        const tankW = THREE.MathUtils.clamp(halfWid * 0.55, 1.1, 2.6);
        details.box(
          [tx, 0, tz], axis, perp, tankW * 1.5, tankW,
          wallTop + 0.05, wallTop + 1.05 + seeded(building.id, 80) * 0.5,
          wallColor.clone().multiplyScalar(0.88),
        );
        details.box(
          [tx, 0, tz], axis, perp, tankW * 1.56, tankW * 1.06,
          wallTop + 1.05 + seeded(building.id, 80) * 0.5,
          wallTop + 1.16 + seeded(building.id, 80) * 0.5,
          plinthColor.clone(),
        );
      }
    }

    // Muro de lote onde há recuo real da rua (Refino 8): integra
    // lote/calçada/fachada sem invadir a via — só com distância do
    // eixo à fachada > 6,2 m, muro a 1,0–1,7 m da fachada, portão
    // no vão da porta e retornos laterais curtos. Teto: ~11 caixas
    // (110 tris) só no imóvel elegível sorteado; o resto não paga.
    const addLotWall = (doorAlong: number): void => {
      if (church || style.storefront || front.length < 6) return;
      const frontDist = distanceToRoad(grid, front.mid[0], front.mid[1]);
      if (frontDist < 6.2 || seeded(building.id, 81) > 0.74) return;
      const offset = frontDist > 7.6 ? 1.7 : 1.05;
      const wallH = 0.62 + seeded(building.id, 82) * 0.42;
      const wallColorLot = seeded(building.id, 83) < 0.5
        ? wallColor.clone().multiplyScalar(0.94)
        : plinthColor.clone().lerp(wallColor, 0.35);
      const gateHalf = 0.62;
      const segments: [number, number][] = [
        [0.35, Math.max(0.35, doorAlong - gateHalf)],
        [Math.min(front.length - 0.35, doorAlong + gateHalf),
          front.length - 0.35],
      ];
      const pointAt = (along: number, out: number): Vec3 => [
        front.a[0] + front.tangent[0] * along + front.normal[0] * out,
        0,
        front.a[1] + front.tangent[1] * along + front.normal[1] * out,
      ];
      for (const [from, to] of segments) {
        if (to - from < 0.5) continue;
        const center = pointAt((from + to) / 2, offset);
        details.box(center, front.tangent, front.normal,
          to - from, 0.15, base - 0.45, base + wallH, wallColorLot);
        {
          const a = pointAt(from, offset), b = pointAt(to, offset);
          physicsColliders.push({
            id: `muro-lote:${building.id}:${from.toFixed(1)}-${to.toFixed(1)}`,
            shape: "segment", kind: "muro", x: a[0], z: a[2],
            bx: b[0], bz: b[2], radius: 0.09,
            minY: base - 0.45, maxY: base + wallH + 0.09,
          });
        }
        details.box(center, front.tangent, front.normal,
          to - from, 0.24, base + wallH, base + wallH + 0.09, trim);
        // Sebe baixa dentro do lote, atrás do muro (Refino 9):
        // o recuo deixa de ler como faixa verde vazia entre
        // calçada e fachada. Fica 0,42 m para dentro do muro,
        // nunca sobre a calçada, e não inventa uso do lote.
        if (to - from > 1.6 && seeded(building.id, 87) < 0.68) {
          const hedge = pointAt((from + to) / 2, offset - 0.42);
          details.box(hedge, front.tangent, front.normal,
            to - from - 0.3, 0.4, base - 0.2,
            base + wallH + 0.34 + seeded(building.id, 88) * 0.22,
            new THREE.Color(0x3d6038).lerp(wallColor, 0.08)
              .offsetHSL(0, 0, (seeded(building.id, 89) - 0.5) * 0.05));
        }
      }
      // Pilares do portão e dos cantos + folha do portão.
      for (const along of [0.35, doorAlong - gateHalf,
                           doorAlong + gateHalf, front.length - 0.35]) {
        if (along < 0.2 || along > front.length - 0.2) continue;
        details.box(pointAt(along, offset), front.tangent, front.normal,
          0.26, 0.26, base - 0.45, base + wallH + 0.2, wallColorLot);
      }
      details.box(pointAt(doorAlong, offset), front.tangent, front.normal,
        gateHalf * 2 - 0.08, 0.06, base + 0.04, base + wallH + 0.06,
        shutter.clone().multiplyScalar(0.8));
      {
        const a = pointAt(doorAlong - gateHalf, offset);
        const b = pointAt(doorAlong + gateHalf, offset);
        physicsColliders.push({
          id: `portao-lote:${building.id}`,
          shape: "segment", kind: "grade", x: a[0], z: a[2],
          bx: b[0], bz: b[2], radius: 0.05,
          minY: base, maxY: base + wallH + 0.06, restitution: 0.04,
        });
      }
      // Retornos laterais fechando o lote até a fachada.
      for (const along of [0.35, front.length - 0.35]) {
        const center = pointAt(along, offset / 2);
        details.box(center, front.normal, front.tangent,
          offset, 0.14, base - 0.45, base + wallH * 0.92, wallColorLot);
        {
          const a = pointAt(along, 0), b = pointAt(along, offset);
          physicsColliders.push({
            id: `muro-retorno:${building.id}:${along.toFixed(1)}`,
            shape: "segment", kind: "muro", x: a[0], z: a[2],
            bx: b[0], bz: b[2], radius: 0.08,
            minY: base - 0.45, maxY: base + wallH * 0.92,
          });
        }
      }
    };

    // Refino 16 — miolo residencial P3 + torres P4 (urban-core
    // puro planeja; aqui só desenha nos builders fundidos
    // existentes = 0 draw novo e registra colisor de cada peça
    // sólida/alcançável ou acima da cabeça). Recuo, planta e
    // tetos são provados no plano; sem prova a peça não nasce.
    const addRefino16 = (doorAlong: number): void => {
      const plan = planBuilding16(building, {
        a: front.a, tangent: front.tangent, normal: front.normal,
        length: front.length, doorAlong,
        frontDist: distanceToRoad(grid, front.mid[0], front.mid[1]),
        centroid, wallTop, roofForm: style.roofForm,
        historic, church, storefront: style.storefront,
        balcony: style.balcony,
      });
      if (plan.cls === "nenhuma" || !plan.pieces.length) return;
      refino16Stats[plan.cls]++;
      refino16Stats.tris += plan.tris;
      const roleColor = (role: ColorRole): THREE.Color => {
        switch (role) {
          case "wall": return wallColor;
          case "trim": return trim;
          case "plinth": return plinthColor;
          case "shutter": return shutter;
          case "glass": return glassTop;
          case "roof": return roofColor;
          case "green": return new THREE.Color(0x3d6038)
            .lerp(wallColor, 0.08);
          case "greenDark": return new THREE.Color(0x2e4d30)
            .lerp(wallColor, 0.06);
          case "wood": return new THREE.Color(0x6b4a33)
            .lerp(plinthColor, 0.25);
          case "metal": return IRON;
          case "dark": return RECESS;
          default: return PLINTH.clone().lerp(wallColor, 0.3);
        }
      };
      const pointAt16 = (u: number, v: number): Vec3 => [
        front.a[0] + front.tangent[0] * u + front.normal[0] * v,
        0,
        front.a[1] + front.tangent[1] * u + front.normal[1] * v,
      ];
      for (const piece of plan.pieces) {
        const color = roleColor(piece.color);
        if (piece.shape === "box") {
          details.box(pointAt16(piece.u, piece.v),
            front.tangent, front.normal,
            piece.halfU * 2, piece.halfV * 2,
            piece.y0, piece.y1, color);
        } else if (piece.shape === "quad") {
          facadeQuad(
            piece.color === "glass" ? glazing : details,
            front, piece.u, piece.y0, piece.y1,
            piece.halfU * 2, piece.v, color);
        } else {
          const c = (du: number, dv: number): Vec3 => {
            const pt = pointAt16(piece.u + du, piece.v + dv);
            return [pt[0], piece.y0, pt[2]];
          };
          details.quad(
            c(-piece.halfU, -piece.halfV), c(piece.halfU, -piece.halfV),
            c(piece.halfU, piece.halfV), c(-piece.halfU, piece.halfV),
            color);
        }
        // Colisor casa com desenho: sólido/macio/acima da cabeça.
        // Barras/esquadria/grelha são parte da peça-mãe (gradil/
        // vão) cujo segmento já cobre o conjunto. Transponível
        // (topo <= degrau) e plano rente não ganham colisor.
        if (piece.collider === "none" ||
            piece.collider === "steppable" ||
            /barra|esquadria|grelha|grade$/.test(piece.kind)) continue;
        const a = pointAt16(piece.u - piece.halfU, piece.v);
        const b = pointAt16(piece.u + piece.halfU, piece.v);
        physicsColliders.push({
          id: `r16:${building.id}:${piece.kind}:` +
            `${piece.u.toFixed(1)}:${piece.y0.toFixed(1)}`,
          shape: "segment",
          kind: piece.collider === "soft" ? "sebe"
            : piece.kind.includes("arvore") ? "arvore"
            : piece.kind.includes("gradil") ||
              piece.kind.includes("julieta") ? "grade" : "muro",
          x: a[0], z: a[2], bx: b[0], bz: b[2],
          radius: Math.max(0.05, Math.min(piece.halfV, 0.6)),
          minY: piece.y0, maxY: piece.y1,
          soft: piece.collider === "soft" || undefined,
        });
        refino16Stats.colliders++;
      }
    };

    if (building.src === "pe3d-ndsm") {
      // Refino 3/8: derivado nDSM com o mesmo estilo correlacionado
      // do build completo (ritmo/porta/portão/vitrine por uso e
      // quarteirão), em versão barata: recesso + vidro + peitoril
      // (6 tris, +verga na rua = 8). Planta/altura continuam as
      // medidas do LiDAR; o ritmo de vãos é típico declarado.
      // Teto rígido por prédio (Refino 9): 110 janelas de rua +
      // 28 laterais. O teto antigo (56+12) esgotava nos primeiros
      // vãos e deixava prédio alto/largo com parede lisa.
      const derivedFloors = Math.max(
        1, Math.round(wallHeight / style.floorHeight),
      );
      // Refino 12 derivado (teto 128 tris extras/prédio): sombra
      // de verga nos vãos da frente, marquise de porta/corrida
      // barata, tubo de queda, placa/medidor só a frente. Entrada
      // e tubo são pagos antes do loop de vãos (posição da porta
      // replicada da mesma fórmula do loop), então o teto corta
      // verga de pavimento alto, nunca a entrada.
      const derivedBudget: FacadeBudget = { left: 128 };
      const derivedFrontSlotsEst = front.length >= 2.4
        ? Math.max(1, Math.min(
            Math.floor((front.length - 1.2) / style.spacing),
            Math.floor((front.length - 1) / 2.15),
          ))
        : 0;
      const derivedTier = facadeDetailTier(
        derivedFrontSlotsEst * derivedFloors);
      if (!church && derivedFrontSlotsEst > 0) {
        const doorSlotEst = Math.round(
          style.doorBias * (derivedFrontSlotsEst - 1));
        const doorAlongEst = THREE.MathUtils.clamp(
          ((doorSlotEst + 0.5) / derivedFrontSlotsEst) * front.length +
            (seeded(building.id + doorSlotEst * 37, 84) - 0.5) * 0.3,
          0.9, front.length - 0.9,
        );
        const corrida = style.storefront ||
          style.useClass === "institutional";
        if (corrida) {
          addMarqueeCorrida(details, front, base, wallTop, style,
            derivedBudget, true);
        }
        addDoorStreetDetails(details, front, doorAlongEst, base,
          base + 2.32, wallTop, style, derivedBudget, true, corrida);
        const centers = Array.from(
          { length: derivedFrontSlotsEst },
          (_, sIdx) => ((sIdx + 0.5) / derivedFrontSlotsEst) * front.length,
        );
        addDownpipe(details, front, base,
          parapet ? wallTop + 0.44 : wallTop - 0.12,
          centers, style, derivedBudget, true);
      }
      let derivedSideWindows = 0;
      let derivedWindows = 0;
      let derivedDoorAlong = front.length / 2;
      let derivedFrontSlots = 0;
      for (const edge of edges) {
        const isFront = edge === front;
        const streetFacing =
          distanceToRoad(grid, edge.mid[0], edge.mid[1]) <= 11;
        if (edge.length < (isFront ? 2.4 : 3.4)) continue;
        // Cornija/platibanda conforme o estilo, não faixa única.
        if (parapet) {
          facadeQuad(details, edge, edge.length / 2, wallTop - 0.04,
            wallTop + 0.44, edge.length, 0.07, wallColor);
          facadeQuad(details, edge, edge.length / 2, wallTop + 0.44,
            wallTop + 0.56, edge.length, 0.13, trim);
          // Pingadeira da platibanda + escorrimento contido só na
          // frente/rua do derivado (2+2 tris, teto do Refino 12).
          if ((isFront || streetFacing) && budgetTake(derivedBudget, 2)) {
            facadeSoffit(details, edge, edge.length / 2, edge.length,
              wallTop + 0.56, 0.02, 0.19, trim);
          }
          if (isFront && style.stain > 0.3 &&
              budgetTake(derivedBudget, 2)) {
            const streakAlong = edge.length *
              (0.22 + seeded(building.id, 95) * 0.56);
            stainQuad(details, edge, streakAlong,
              wallTop - 0.35 - style.stain * 0.8, wallTop - 0.02,
              0.55 + style.stain * 0.4, wallColor, style.stain);
          }
        } else if (style.cornice > 0) {
          facadeQuad(details, edge, edge.length / 2, wallTop - 0.3,
            wallTop - 0.04, edge.length, 0.07, trim);
        }
        facadeQuadGrad(details, edge, edge.length / 2, bottom - 0.05,
          base + 0.55, edge.length, 0.05,
          plinthColor.clone().multiplyScalar(0.45), plinthColor);
        // Lateral esparsa (sideBlank) espaça o ritmo, não apaga.
        const spacing = isFront || streetFacing
          ? style.spacing
          : style.spacing * (style.sideBlank ? 2.4 : 1.5);
        const slots = Math.max(1, Math.min(
          Math.floor((edge.length - 1.2) / spacing),
          Math.floor((edge.length - 1) / 2.15),
        ));
        if (isFront) derivedFrontSlots = slots;
        const doorSlot = isFront
          ? Math.round(style.doorBias * (slots - 1)) : -1;
        const gateSlot = isFront && style.gate && slots >= 3
          ? (doorSlot < slots / 2 ? slots - 1 : 0) : -1;
        for (let sIdx = 0; sIdx < slots; sIdx++) {
          // Vão não é carimbo: fase por vão dentro da margem.
          const jitter = (seeded(building.id + sIdx * 37, 84) - 0.5) * 0.3;
          const along = THREE.MathUtils.clamp(
            ((sIdx + 0.5) / slots) * edge.length + jitter +
              (style.phase - 0.5) * spacing * 0.55,
            0.9, edge.length - 0.9,
          );
          if (isFront && sIdx === doorSlot) derivedDoorAlong = along;
          for (let floor = 0; floor < derivedFloors; floor++) {
            const floorBase = base + floor * (wallHeight / derivedFloors);
            if (!isFront && !streetFacing) {
              if (derivedSideWindows >= 28) continue;
              const sy0 = floorBase + (floor === 0 ? 1.05 : 0.85);
              const sy1 = Math.min(sy0 + style.windowH * 0.9, wallTop - 0.6);
              if (sy1 - sy0 < 0.55) continue;
              sideWindow(details, glazing, edge, along, sy0, sy1,
                trim, glassBottom, glassTop,
                seeded(building.id + sIdx * 41 + floor * 103, 33) > 0.88,
                style.windowW * 0.92);
              derivedSideWindows++;
              continue;
            }
            if (derivedWindows >= 110) continue;
            if (floor === 0 && isFront && sIdx === doorSlot) {
              facadeQuad(details, edge, along, base + 0.02, base + 2.32,
                1.18, 0.06, RECESS);
              facadeQuadGrad(joinery, edge, along, base + 0.02, base + 2.24,
                1.02, 0.09, shutter, shutter, [0.5, 1, 0, 1]);
              facadeQuad(details, edge, along, base - 0.02, base + 0.09,
                1.45, 0.18, PLINTH);
              continue;
            }
            if (floor === 0 && isFront && sIdx === gateSlot) {
              // Portão de garagem/lote: folha larga de esquadria.
              const gateW = Math.min(2.6, spacing * 0.84);
              facadeQuad(details, edge, along, base + 0.02, base + 2.3,
                gateW + 0.16, 0.055, RECESS);
              facadeQuadGrad(joinery, edge, along, base + 0.02, base + 2.22,
                gateW, 0.085, shutter.clone().multiplyScalar(0.85),
                shutter.clone().multiplyScalar(0.85), [0, 0.5, 0, 1]);
              // Sombra da verga do portão (Refino 12, 2 tris).
              if (budgetTake(derivedBudget, 2)) {
                facadeSoffit(details, edge, along, gateW + 0.2,
                  base + 2.3, 0.05, 0.16,
                  RECESS.clone().lerp(wallColor, 0.2));
              }
              continue;
            }
            if (floor === 0 && isFront && style.storefront) {
              // Vitrine típica de uso comercial declarado pelo kind:
              // vidro largo com verga, sem placa/marca inventada.
              const shopW = Math.min(spacing * 0.78, 2.7);
              facadeQuad(details, edge, along, base + 0.35, base + 2.62,
                shopW + 0.14, 0.055, RECESS);
              facadeQuadGrad(glazing, edge, along, base + 0.42, base + 2.52,
                shopW, 0.08, glassBottom, glassTop);
              facadeQuad(details, edge, along, base + 2.62, base + 2.8,
                shopW + 0.3, 0.12, trim);
              // Montantes da vitrine (Refino 12, 4 tris).
              if (budgetTake(derivedBudget, 4)) {
                for (const side of [-1, 1]) {
                  facadeQuad(details, edge, along + side * shopW * 0.25,
                    base + 0.42, base + 2.52, 0.06, 0.1, trim);
                }
              }
              derivedWindows++;
              continue;
            }
            const topFloor = floor === derivedFloors - 1 && derivedFloors > 1;
            const wy0 = floorBase + (floor === 0 ? 1.05 : 0.85);
            const winH = style.windowH * (topFloor ? 0.88 : 1) *
              (0.94 + seeded(building.id + sIdx * 43 + floor * 107, 85) * 0.12);
            const wy1 = Math.min(wy0 + winH, wallTop - 0.6);
            if (wy1 - wy0 < 0.55) continue;
            sideWindow(details, glazing, edge, along, wy0, wy1,
              trim, glassBottom, glassTop,
              seeded(building.id + sIdx * 41 + floor * 103, 33) > 0.9,
              style.windowW, isFront);
            // Refino 12 barato: sombra da verga nos pavimentos
            // baixos da frente (lateral de rua só no térreo) e
            // mancha contida sob o peitoril quando a idade pede.
            const soffitFloor = derivedTier === 0 ? 2
              : derivedTier === 1 ? 1 : 0;
            if ((isFront && floor <= soffitFloor) ||
                (streetFacing && floor === 0)) {
              addWindowRecess(details, edge, along, wy0, wy1,
                style.windowW, 0, false, floorBase, style,
                derivedBudget);
            }
            if (isFront && floor <= 1 && style.stain > 0.35 &&
                budgetTake(derivedBudget, 2)) {
              stainQuad(details, edge, along,
                Math.max(floorBase + 0.1, wy0 - 0.85), wy0 - 0.18,
                style.windowW * 0.55, wallColor, style.stain);
            }
            derivedWindows++;
          }
        }
      }
      // Frente de um vão só não fica só com a porta (fachada cega
      // térrea): janela ao lado da porta quando a frente comporta.
      if (derivedFrontSlots <= 1 && front.length >= 4.6 && !style.storefront) {
        const side = derivedDoorAlong < front.length / 2 ? 1 : -1;
        const along = THREE.MathUtils.clamp(
          derivedDoorAlong + side * 1.55, 0.85, front.length - 0.85,
        );
        if (Math.abs(along - derivedDoorAlong) > 1.25) {
          const wy1 = Math.min(
            base + 1.05 + style.windowH, wallTop - 0.6);
          sideWindow(details, glazing, front, along, base + 1.05,
            wy1, trim, glassBottom, glassTop, false, style.windowW, true);
          addWindowRecess(details, front, along, base + 1.05, wy1,
            style.windowW, 0, false, base, style, derivedBudget);
        }
      }
      addLotWall(derivedDoorAlong);
      addRefino16(derivedDoorAlong);
      continue;
    }

    // Cornija/platibanda/rodapé por estilo (Refino 8): casarão
    // ganha cornija dupla, prédio moderno faixa fina ou nenhuma,
    // laje ganha platibanda com pingadeira. Antes toda parede de
    // todo imóvel tinha a mesma faixa de 0,44 m.
    const edgeStreet = edges.map((edge) =>
      distanceToRoad(grid, edge.mid[0], edge.mid[1]) <= 11);
    // Refino 12 build completo: teto de 384 tris extras/prédio.
    // Tier pelo nº estimado de vãos da frente (casarão de esquina
    // conta a lateral de rua também) para a fachada cair de nível
    // junta em prédio alto, sem detalhar só os primeiros vãos.
    const budget: FacadeBudget = { left: 384 };
    const floorsEst = Math.max(
      1, Math.round(wallHeight / style.floorHeight));
    const frontSlotsEst = front.length >= 2.4
      ? Math.max(1, Math.min(
          Math.round((front.length - 1.2) / style.spacing),
          Math.floor((front.length - 1) / 2.1),
        ))
      : 0;
    const tier = facadeDetailTier(
      frontSlotsEst * floorsEst * (historic ? 1.6 : 1));
    edges.forEach((edge, edgeIndex) => {
      const streetEdge = edge === front || edgeStreet[edgeIndex];
      if (parapet) {
        const parapetH = style.roofForm === "flat" ? 0.52 : 0.42;
        facadeQuad(details, edge, edge.length / 2, wallTop - 0.06,
          wallTop + parapetH, edge.length, 0.07, wallColor);
        facadeQuad(details, edge, edge.length / 2, wallTop + parapetH,
          wallTop + parapetH + 0.13, edge.length, 0.14, trim);
        // Pingadeira da platibanda (topo da capa avançando) e
        // escorrimento contido sob ela, só frente/rua (Refino 12).
        if (!church && streetEdge && budgetTake(budget, 2)) {
          facadeSoffit(details, edge, edge.length / 2, edge.length,
            wallTop + parapetH + 0.13, 0.02, 0.2, trim);
        }
        if (!church && streetEdge && style.stain > 0.28) {
          const streaks = edge === front && edge.length > 8 ? 2 : 1;
          for (let s = 0; s < streaks; s++) {
            if (!budgetTake(budget, 2)) break;
            const streakAlong = edge.length *
              (0.2 + seeded(building.id + s * 17, 95) * 0.6);
            stainQuad(details, edge, streakAlong,
              wallTop - 0.3 - style.stain * 0.85, wallTop - 0.02,
              0.55 + style.stain * 0.45, wallColor, style.stain);
          }
        }
      } else if (style.cornice === 2) {
        facadeQuad(details, edge, edge.length / 2, wallTop - 0.52,
          wallTop - 0.34, edge.length, 0.08, trim);
        facadeQuad(details, edge, edge.length / 2, wallTop - 0.22,
          wallTop - 0.05, edge.length, 0.12, trim);
        if (!church && streetEdge && budgetTake(budget, 2)) {
          facadeSoffit(details, edge, edge.length / 2, edge.length,
            wallTop - 0.52, 0.02, 0.13,
            RECESS.clone().lerp(wallColor, 0.25));
        }
      } else if (style.cornice === 1) {
        facadeQuad(details, edge, edge.length / 2, wallTop - 0.3,
          wallTop - 0.05, edge.length, 0.09, trim);
        if (!church && streetEdge && budgetTake(budget, 2)) {
          facadeSoffit(details, edge, edge.length / 2, edge.length,
            wallTop - 0.3, 0.02, 0.14,
            RECESS.clone().lerp(wallColor, 0.25));
        }
      } else if (streetEdge) {
        facadeQuad(details, edge, edge.length / 2, wallTop - 0.16,
          wallTop - 0.04, edge.length, 0.06,
          trim.clone().multiplyScalar(0.9));
      }
      // Rodapé/soco com umidade conforme a idade do imóvel.
      facadeQuadGrad(details, edge, edge.length / 2, bottom - 0.05, base + 0.65,
        edge.length, 0.06,
        plinthColor.clone().multiplyScalar(0.42 - style.age * 0.08)
          .lerp(new THREE.Color(0x3f4438), 0.3 + style.age * 0.25),
        plinthColor);
    });
    if (!church && (historic || style.useClass === "commercial" ||
        style.useClass === "institutional" ||
        style.useClass === "apartment")) {
      // Pilastras no ritmo dos vãos e cinta entre pavimentos
      // (Refino 9: prédio alto dos Aflitos também ganha ritmo —
      // antes só casarão/comércio, e a torre lia como bloco liso).
      // Pilastra moderna usa a parede escurecida, não moldura
      // branca sobre parede clara sem contraste.
      const bandColor = historic ? trim
        : wallColor.clone().multiplyScalar(0.8).lerp(trim, 0.25);
      const pilasterStep = Math.max(3.6, style.spacing * 1.35);
      for (let along = 0.24; along < front.length - 0.1; along += pilasterStep) {
        facadeQuad(details, front, Math.min(along, front.length - 0.24),
          base + 0.65, wallTop - 0.52, 0.36, 0.07, bandColor);
      }
      const floorCount = Math.max(1, Math.round(wallHeight / style.floorHeight));
      for (let floor = 1; floor < floorCount; floor++) {
        const y = base + floor * (wallHeight / floorCount);
        facadeQuad(details, front, front.length / 2, y - 0.09, y + 0.09,
          front.length, 0.07, bandColor);
        // Cinta também na lateral voltada à rua (esquina não
        // volta a ser parede lisa de lado).
        edges.forEach((edge, edgeIndex) => {
          if (edge === front || !edgeStreet[edgeIndex] || edge.length < 4) return;
          facadeQuad(details, edge, edge.length / 2, y - 0.09, y + 0.09,
            edge.length, 0.06, bandColor);
        });
      }
    }

    if (church) {
      for (const edge of edges) {
        if (edge === front || edge.length < 11) continue;
        const slots = Math.floor(edge.length / 6.5);
        for (let i = 0; i < slots; i++) {
          const along = ((i + 0.5) / slots) * edge.length;
          facadeQuad(details, edge, along, base + 4.4, base + 6.6, 1.15, 0.09, CHURCH_YELLOW);
          facadeArch(details, edge, along, base + 6.6, 0.575, 0.09, CHURCH_YELLOW);
          facadeQuadGrad(glazing, edge, along, base + 4.5, base + 6.55, 0.9, 0.11,
            glassBottom, glassTop);
          facadeArch(glazing, edge, along, base + 6.55, 0.45, 0.11, glassTop);
        }
      }
      buildChurchDetails(details, roofs, glazing, building, front, base, wallTop, roofHeight);
      continue;
    }

    // Portas/janelas com ritmo do estilo (Refino 8). Detalhe
    // completo só na fachada e em parede voltada à rua; lateral/
    // fundo usa janela barata (6–8 tris) com teto de 16 — antes
    // parede de fundo histórica custava ~54 tris/janela igual à
    // fachada, e era esse o maior custo do lote. O orçamento
    // liberado paga muro, sacada contínua e vitrine na rua.
    const floors = Math.max(1, Math.round(wallHeight / style.floorHeight));
    // Refino 12: entrada, marquise corrida e tubo de queda pagos
    // antes do loop de vãos (posição da porta replicada da mesma
    // fórmula do loop) — o teto corta recesso de pavimento alto,
    // nunca a entrada da rua.
    if (frontSlotsEst > 0) {
      const doorSlotEst = Math.round(style.doorBias * (frontSlotsEst - 1));
      const doorAlongEst = THREE.MathUtils.clamp(
        ((doorSlotEst + 0.5) / frontSlotsEst) * front.length +
          (seeded(building.id + doorSlotEst * 37, 86) - 0.5) * 0.26,
        0.95, front.length - 0.95,
      );
      const corrida = style.storefront ||
        style.useClass === "institutional";
      if (corrida) {
        addMarqueeCorrida(details, front, base, wallTop, style,
          budget, false);
      }
      addDoorStreetDetails(details, front, doorAlongEst, base,
        base + (historic ? 2.42 : 2.24), wallTop, style, budget,
        false, corrida);
      const centers = Array.from(
        { length: frontSlotsEst },
        (_, sIdx) => ((sIdx + 0.5) / frontSlotsEst) * front.length,
      );
      addDownpipe(details, front, base,
        parapet
          ? wallTop + (style.roofForm === "flat" ? 0.52 : 0.42)
          : wallTop - 0.12,
        centers, style, budget, false);
    }
    let sideWindows = 0;
    let frontWindows = 0;
    let doorAlong = front.length / 2;
    let frontSlots = 0;
    edges.forEach((edge, edgeIndex) => {
      const isFront = edge === front;
      if (edge.length < (isFront ? 2.4 : 3.2)) return;
      const streetFacing = edgeStreet[edgeIndex];
      if (!isFront && !streetFacing) {
        // Lateral esparsa espaça o ritmo, nunca apaga a parede.
        const sideSlots = Math.max(1, Math.floor(
          (edge.length - 1.4) /
            (style.spacing * (style.sideBlank ? 2.4 : 1.5)),
        ));
        for (let sIdx = 0; sIdx < sideSlots && sideWindows < 28; sIdx++) {
          const along = ((sIdx + 0.5) / sideSlots) * edge.length;
          for (let floor = 0; floor < floors && sideWindows < 28; floor++) {
            const floorBase = base + floor * (wallHeight / floors);
            const wy0 = floorBase + (floor === 0 ? 1.05 : 0.85);
            const wy1 = Math.min(wy0 + style.windowH * 0.9, wallTop - 0.7);
            if (wy1 - wy0 < 0.6) continue;
            sideWindow(details, glazing, edge, along, wy0, wy1,
              trim, glassBottom, glassTop,
              seeded(building.id + sIdx * 43 + floor * 107, 35) > 0.88,
              style.windowW * 0.92);
            sideWindows++;
          }
        }
        return;
      }
      if (!isFront && !historic) {
        // Lateral de rua moderna: janela média com verga (8 tris).
        const sideSlots = Math.max(1, Math.floor(
          (edge.length - 1.4) / (style.spacing * 1.15),
        ));
        for (let sIdx = 0; sIdx < sideSlots && sideWindows < 32; sIdx++) {
          const along = THREE.MathUtils.clamp(
            ((sIdx + 0.5) / sideSlots) * edge.length +
              (style.phase - 0.5) * style.spacing * 0.5,
            0.9, edge.length - 0.9);
          for (let floor = 0; floor < floors && sideWindows < 32; floor++) {
            const floorBase = base + floor * (wallHeight / floors);
            const wy0 = floorBase + (floor === 0 ? 1.05 : 0.85);
            const wy1 = Math.min(wy0 + style.windowH, wallTop - 0.7);
            if (wy1 - wy0 < 0.6) continue;
            sideWindow(details, glazing, edge, along, wy0, wy1,
              trim, glassBottom, glassTop,
              seeded(building.id + sIdx * 43 + floor * 107, 35) > 0.9,
              style.windowW, true);
            // Refino 12: lateral de rua também ganha profundidade
            // nos pavimentos baixos (frente tem prioridade no teto).
            const sideLevel = tier === 0
              ? (floor === 0 ? 1 : floor === 1 ? 0 : -1)
              : tier === 1 ? (floor === 0 ? 0 : -1) : -1;
            if (sideLevel >= 0) {
              addWindowRecess(details, edge, along, wy0, wy1,
                style.windowW, sideLevel as 0 | 1, false, floorBase,
                style, budget);
            }
            sideWindows++;
          }
        }
        return;
      }
      const slots = Math.max(1, Math.min(
        Math.round((edge.length - 1.2) / style.spacing),
        Math.floor((edge.length - 1) / 2.1),
      ));
      if (isFront) frontSlots = slots;
      const doorSlot = isFront ? Math.round(style.doorBias * (slots - 1)) : -1;
      const gateSlot = isFront && style.gate && slots >= 3
        ? (doorSlot < slots / 2 ? slots - 1 : 0) : -1;
      for (let sIdx = 0; sIdx < slots; sIdx++) {
        const jitter = (seeded(building.id + sIdx * 37, 86) - 0.5) * 0.26;
        const along = THREE.MathUtils.clamp(
          ((sIdx + 0.5) / slots) * edge.length + jitter +
            (style.phase - 0.5) * style.spacing * 0.55,
          0.95, edge.length - 0.95,
        );
        if (isFront && sIdx === doorSlot) doorAlong = along;
        for (let floor = 0; floor < floors; floor++) {
          if (frontWindows >= 120) break;
          const floorBase = base + floor * (wallHeight / floors);
          const slotSeed = seeded(building.id + sIdx * 37 + floor * 101, 31);
          if (floor === 0 && isFront && sIdx === doorSlot) {
            // Porta fora do centro quando o lote pede; arco só no
            // estilo arqueado, verga reta no moderno.
            const doorH = historic ? 2.42 : 2.24;
            facadeQuad(details, edge, along, base + 0.02, base + doorH,
              1.42, 0.055, RECESS);
            if (style.arched) {
              facadeArch(details, edge, along, base + doorH, 0.71, 0.055, RECESS);
            }
            facadeQuadGrad(joinery, edge, along, base + 0.02, base + doorH - 0.04,
              1.24, 0.085, shutter, shutter, [0.5, 1, 0, 1]);
            if (style.arched) {
              facadeArch(joinery, edge, along, base + doorH - 0.04, 0.62, 0.085, shutter);
            }
            for (const side of [-1, 1]) {
              facadeQuad(details, edge, along + side * 0.71, base + 0.02,
                base + doorH, 0.18, 0.13, trim);
            }
            if (style.arched) {
              facadeArchBand(details, edge, along, base + doorH, 0.62, 0.8, 0.13, trim);
            } else {
              facadeQuad(details, edge, along, base + doorH, base + doorH + 0.16,
                1.6, 0.13, trim);
            }
            facadeQuad(details, edge, along, base - 0.02, base + 0.1,
              1.7, 0.2, PLINTH);
            continue;
          }
          if (floor === 0 && isFront && sIdx === gateSlot) {
            const gateW = Math.min(2.7, style.spacing * 0.86);
            facadeQuad(details, edge, along, base + 0.02, base + 2.34,
              gateW + 0.18, 0.055, RECESS);
            facadeQuadGrad(joinery, edge, along, base + 0.02, base + 2.26,
              gateW, 0.085, shutter.clone().multiplyScalar(0.85),
              shutter.clone().multiplyScalar(0.85), [0, 0.5, 0, 1]);
            facadeQuad(details, edge, along, base + 2.34, base + 2.5,
              gateW + 0.34, 0.12, trim);
            // Ombreiras + sombra da verga do portão (Refino 12).
            if (budgetTake(budget, 6)) {
              const jamb = wallColor.clone().multiplyScalar(0.48)
                .lerp(RECESS, 0.35);
              for (const side of [-1, 1]) {
                facadeJamb(details, edge, along + side * (gateW / 2 + 0.02),
                  base + 0.02, base + 2.34, 0.05, 0.14, jamb);
              }
              facadeSoffit(details, edge, along, gateW + 0.24,
                base + 2.34, 0.05, 0.16,
                RECESS.clone().lerp(wallColor, 0.2));
            }
            continue;
          }
          if (floor === 0 && isFront && style.storefront) {
            const shopW = Math.min(style.spacing * 0.8, 2.85);
            facadeQuad(details, edge, along, base + 0.32, base + 2.66,
              shopW + 0.16, 0.055, RECESS);
            facadeQuadGrad(glazing, edge, along, base + 0.4, base + 2.56,
              shopW, 0.08, glassBottom, glassTop);
            facadeQuad(details, edge, along, base + 0.4, base + 2.56,
              0.07, 0.1, trim);
            facadeQuad(details, edge, along, base + 2.66, base + 2.86,
              shopW + 0.32, 0.13, trim);
            // Vitrine com montantes, travessa, ombreiras e rodapé
            // de vidro (Refino 12, 12 tris; sem teto, só montantes).
            // A porta do comércio é o vão da porta, recuada sob a
            // marquise corrida — sem placa/marca inventada.
            if (budgetTake(budget, 12)) {
              for (const side of [-1, 1]) {
                facadeQuad(details, edge, along + side * shopW * 0.25,
                  base + 0.4, base + 2.56, 0.06, 0.1, trim);
                facadeJamb(details, edge, along + side * (shopW / 2 + 0.01),
                  base + 0.4, base + 2.56, 0.05, 0.13,
                  wallColor.clone().multiplyScalar(0.48).lerp(RECESS, 0.35));
              }
              facadeQuad(details, edge, along, base + 2.16, base + 2.23,
                shopW, 0.1, trim);
              facadeQuad(details, edge, along, base + 0.4, base + 0.62,
                shopW, 0.095, trim.clone().multiplyScalar(0.72));
            } else if (budgetTake(budget, 4)) {
              for (const side of [-1, 1]) {
                facadeQuad(details, edge, along + side * shopW * 0.25,
                  base + 0.4, base + 2.56, 0.06, 0.1, trim);
              }
            }
            frontWindows++;
            continue;
          }
          const topFloor = floor === floors - 1 && floors > 1;
          const wy0 = floorBase + (floor === 0 ? 1.02 : 0.82);
          const winH = style.windowH * (floor === 0 ? 1.06 : topFloor ? 0.88 : 1) *
            (0.95 + slotSeed * 0.1);
          const winW = style.windowW * (0.94 + slotSeed * 0.14);
          const wy1 = Math.min(wy0 + winH, wallTop - 0.72);
          if (wy1 - wy0 < 0.62) continue;
          frontWindows++;
          const closedDark = slotSeed > 0.9;
          facadeQuad(details, edge, along, wy0 - 0.04, wy1 + 0.04,
            winW + 0.14, 0.05, RECESS);
          if (style.arched) {
            facadeArch(details, edge, along, wy1 + 0.04, (winW + 0.14) / 2, 0.05, RECESS);
          }
          facadeQuadGrad(glazing, edge, along, wy0, wy1, winW, 0.075,
            closedDark ? RECESS : glassBottom,
            closedDark ? RECESS : glassTop);
          if (style.arched) {
            facadeArch(glazing, edge, along, wy1, winW / 2, 0.075,
              closedDark ? RECESS : glassTop);
          }
          // Caixilharia por uso: guilhotina colonial/casa, faixa
          // horizontal em prédio, sem montante em vitrine/serviço.
          if (style.useClass !== "service") {
            facadeQuad(details, edge, along, wy0 + (wy1 - wy0) * 0.52,
              wy0 + (wy1 - wy0) * 0.52 + 0.06, winW, 0.09, trim);
          }
          if (historic || style.useClass === "house") {
            facadeQuad(details, edge, along, wy0, wy1, 0.06, 0.09, trim);
          }
          for (const side of [-1, 1]) {
            facadeQuad(details, edge, along + side * (winW / 2 + 0.09),
              wy0 - 0.06, wy1 + 0.06, 0.16, 0.14, trim);
          }
          facadeQuad(details, edge, along, wy1 + 0.02, wy1 + 0.18,
            winW + 0.36, 0.14, trim);
          if (style.arched) {
            facadeArchBand(details, edge, along, wy1 + 0.06,
              winW / 2, winW / 2 + 0.17, 0.14, trim);
          }
          facadeQuad(details, edge, along, wy0 - 0.2, wy0 - 0.06,
            winW + 0.42, 0.18, trim);
          facadeQuad(details, edge, along, wy0 - 0.3, wy0 - 0.2,
            winW + 0.26, 0.06, RECESS);
          // Refino 12: recesso profundo do vão (ombreiras, verga
          // em sombra, pingadeira, mancha) no nível do tier.
          const recessLevel = windowRecessLevel(tier, floor);
          if (recessLevel >= 0) {
            addWindowRecess(details, edge, along, wy0, wy1, winW,
              recessLevel as 0 | 1 | 2, style.arched, floorBase,
              style, budget);
          }
          if (!historic && floor > 0 && slotSeed > 0.52 && slotSeed < 0.74) {
            const acX = edge.a[0] + edge.tangent[0] * along +
              edge.normal[0] * 0.22;
            const acZ = edge.a[1] + edge.tangent[1] * along +
              edge.normal[1] * 0.22;
            details.box([acX, 0, acZ], edge.tangent, edge.normal,
              0.72, 0.34, wy0 - 0.72, wy0 - 0.34,
              new THREE.Color(0xd8d5cc).multiplyScalar(1 - style.age * 0.15));
          }
          if (floor === 0 && slotSeed < 0.72 &&
              (historic || style.useClass === "house" ||
               ((style.useClass === "apartment" ||
                 style.useClass === "institutional") &&
                style.grilleFull))) {
            // Grade térrea: 3 barras de base; onde o quarteirão
            // pede grade completa (Refino 12, +8 tris), entram
            // trilhos superior/inferior e barras de fechamento.
            // Prédio/institucional só ganha grade completa, nunca
            // as 3 barras soltas de casa.
            // Custo no teto: +8 do fechamento; em prédio/
            // institucional as 3 barras-base também são novas
            // (+6), em casa/casarão elas já existiam.
            const grilleCost = historic || style.useClass === "house"
              ? 8 : 14;
            const complete = style.grilleFull &&
              budgetTake(budget, grilleCost);
            if (complete || historic || style.useClass === "house") {
              for (let bar = -1; bar <= 1; bar++) {
                facadeQuad(details, edge, along + bar * (winW * 0.3),
                  wy0, wy1, 0.035, 0.16, IRON);
              }
            }
            if (complete) {
              for (const side of [-1, 1]) {
                facadeQuad(details, edge, along + side * winW * 0.46,
                  wy0, wy1, 0.035, 0.16, IRON);
              }
              facadeQuad(details, edge, along, wy1 - 0.05, wy1,
                winW + 0.08, 0.165, IRON);
              facadeQuad(details, edge, along, wy0, wy0 + 0.05,
                winW + 0.08, 0.165, IRON);
            }
          }
          if (style.shutterMode > 0 && floor > 0) {
            const closed = style.shutterMode === 2 && slotSeed < 0.34;
            if (closed) {
              facadeQuadGrad(joinery, edge, along, wy0, wy1, winW + 0.04, 0.12,
                shutter, shutter, [0, 0.5, 0, 1]);
            } else {
              for (const side of [-1, 1]) {
                facadeQuadGrad(joinery, edge,
                  along + side * (winW / 2 + 0.34), wy0, wy1,
                  0.42, 0.08, shutter, shutter, [0, 0.5, 0, 1]);
              }
            }
          }
          // Sacada individual / gradil julieta conforme o estilo;
          // sacada contínua é uma peça só depois do loop.
          if (isFront && floor >= 1 && style.balcony === 1 &&
              (historic ? floor === 1 : slotSeed < 0.8)) {
            const cx = edge.a[0] + edge.tangent[0] * along + edge.normal[0] * 0.3;
            const cz = edge.a[1] + edge.tangent[1] * along + edge.normal[1] * 0.3;
            details.box([cx, 0, cz], edge.tangent, edge.normal,
              winW + 0.62, 0.6, wy0 - 0.36, wy0 - 0.25, PLINTH);
            facadeQuad(details, edge, along, wy0 + 0.52, wy0 + 0.58,
              winW + 0.62, 0.58, IRON);
            for (let bar = -2; bar <= 2; bar++) {
              facadeQuad(details, edge, along + bar * (winW * 0.24),
                wy0 - 0.25, wy0 + 0.52, 0.03, 0.58, IRON);
            }
            // Refino 12 sacada: sombra sob a laje + corrimão com
            // topo e trilho inferior do balizamento (6 tris nos
            // pavimentos baixos; tier 2 só a sombra no 1º andar).
            const sacadaCost = tier === 2 ? (floor === 1 ? 2 : 0)
              : floor <= 2 ? 6 : 0;
            if (sacadaCost > 0 && budgetTake(budget, sacadaCost)) {
              facadeSoffit(details, edge, along, winW + 0.62,
                wy0 - 0.36, 0.02, 0.6,
                RECESS.clone().lerp(wallColor, 0.3));
              if (sacadaCost === 6) {
                facadeSoffit(details, edge, along, winW + 0.62,
                  wy0 + 0.58, 0.53, 0.63, IRON);
                facadeQuad(details, edge, along, wy0 - 0.18, wy0 - 0.13,
                  winW + 0.62, 0.58, IRON);
              }
            }
          } else if (isFront && floor >= 1 && style.balcony === 3) {
            facadeQuad(details, edge, along, wy0 + 0.5, wy0 + 0.56,
              winW + 0.3, 0.2, IRON);
            for (let bar = -2; bar <= 2; bar++) {
              facadeQuad(details, edge, along + bar * (winW * 0.24),
                wy0 - 0.18, wy0 + 0.5, 0.03, 0.2, IRON);
            }
            // Refino 12 julieta: corrimão com topo + trilho
            // inferior fechando o balizamento (4 tris, idem sacada).
            if (tier < 2 && floor <= 2 && budgetTake(budget, 4)) {
              facadeSoffit(details, edge, along, winW + 0.3,
                wy0 + 0.56, 0.15, 0.25, IRON);
              facadeQuad(details, edge, along, wy0 - 0.12, wy0 - 0.07,
                winW + 0.3, 0.2, IRON);
            }
          }
        }
      }
    });
    if (style.balcony === 2 && floors >= 2 && front.length >= 6.5) {
      // Sacada contínua do pavimento nobre: laje corrida + gradil
      // com barras a cada ~0,62 m (teto ~44 tris numa fachada de
      // 12 m, menos que sacada por janela em toda a frente).
      const slabY = base + wallHeight / floors + 0.48;
      const cx = front.a[0] + front.tangent[0] * (front.length / 2) +
        front.normal[0] * 0.32;
      const cz = front.a[1] + front.tangent[1] * (front.length / 2) +
        front.normal[1] * 0.32;
      details.box([cx, 0, cz], front.tangent, front.normal,
        front.length - 0.9, 0.64, slabY, slabY + 0.11, PLINTH);
      facadeQuad(details, front, front.length / 2, slabY + 0.82,
        slabY + 0.88, front.length - 0.9, 0.62, IRON);
      const bars = Math.min(22, Math.floor((front.length - 0.9) / 0.62));
      for (let bar = 0; bar <= bars; bar++) {
        const along = 0.45 + (bar / Math.max(1, bars)) * (front.length - 0.9);
        facadeQuad(details, front, along, slabY + 0.11, slabY + 0.82,
          0.03, 0.62, IRON);
      }
      // Refino 12: sombra sob a laje corrida, corrimão com topo,
      // trilho inferior e fechamentos laterais do gradil (10 tris).
      if (budgetTake(budget, 10)) {
        facadeSoffit(details, front, front.length / 2, front.length - 0.9,
          slabY, 0.02, 0.64, RECESS.clone().lerp(wallColor, 0.3));
        facadeSoffit(details, front, front.length / 2, front.length - 0.9,
          slabY + 0.88, 0.57, 0.67, IRON);
        facadeQuad(details, front, front.length / 2,
          slabY + 0.18, slabY + 0.23, front.length - 0.9, 0.62, IRON);
        for (const endAlong of [0.45, front.length - 0.45]) {
          facadeJamb(details, front, endAlong, slabY + 0.11, slabY + 0.88,
            0.05, 0.62, IRON);
        }
      }
    }
    // Frente de um vão só ganha janela ao lado da porta (sem
    // fachada cega térrea quando a frente comporta os dois).
    if (frontSlots <= 1 && front.length >= 4.6 && !style.storefront) {
      const side = doorAlong < front.length / 2 ? 1 : -1;
      const along = THREE.MathUtils.clamp(
        doorAlong + side * 1.55, 0.85, front.length - 0.85,
      );
      if (Math.abs(along - doorAlong) > 1.25) {
        const wy1 = Math.min(
          base + 1.02 + style.windowH, wallTop - 0.7);
        sideWindow(details, glazing, front, along, base + 1.02,
          wy1, trim, glassBottom, glassTop, false, style.windowW, true);
        const extraLevel = windowRecessLevel(tier, 0);
        if (extraLevel >= 0) {
          addWindowRecess(details, front, along, base + 1.02, wy1,
            style.windowW, extraLevel as 0 | 1 | 2, false, base,
            style, budget);
        }
      }
    }
    addLotWall(doorAlong);
    addRefino16(doorAlong);
  }

  if (wallGeometries.length) {
    const stucco = stuccoTexture();
    stucco.map.repeat.set(0.12, 0.12);
    stucco.bump.repeat.set(0.12, 0.12);
    stucco.rough.repeat.set(0.12, 0.12);
    stucco.normal?.repeat.set(0.12, 0.12);
    const walls = new THREE.Mesh(
      mergeGeometries(wallGeometries, false)!,
      new THREE.MeshStandardMaterial({
        vertexColors: true, roughness: 1,
        map: stucco.map, bumpMap: stucco.bump, bumpScale: 0.3,
        normalMap: stucco.normal, normalScale: new THREE.Vector2(0.5, 0.5),
        roughnessMap: stucco.rough, envMapIntensity: 0.26,
      }),
    );
    walls.name = "walls";
    walls.castShadow = true;
    walls.receiveShadow = true;
    group.add(walls);
  }
  const tile = tileTexture();
  const roofsMesh = roofs.build(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 1,
    map: tile.map, bumpMap: tile.bump, bumpScale: 0.45,
    normalMap: tile.normal, normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: tile.rough, envMapIntensity: 0.30,
    side: THREE.DoubleSide,
  }));
  roofsMesh.name = "roofs";
  if (roofsMesh.geometry.index && roofsMesh.geometry.index.count) group.add(roofsMesh);
  const detailsMesh = details.build(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.82, side: THREE.DoubleSide,
  }));
  detailsMesh.castShadow = false;
  detailsMesh.name = "details";
  if (detailsMesh.geometry.index && detailsMesh.geometry.index.count) group.add(detailsMesh);
  // Vidro fundido separado: reflexo de céu (env) e roughness
  // baixa, sem contaminar os detalhes foscos.
  const glazingMaterial = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.08, metalness: 0,
    clearcoat: 1, clearcoatRoughness: 0.10,
    envMapIntensity: 1.35, side: THREE.DoubleSide,
    emissive: 0xffb45e, emissiveIntensity: 1,
  });
  // Refino 7: parte das janelas acende a noite. Hash pela posicao
  // mundial da celula (fachada/pavimento), sem geometria nova e
  // sem acender a cidade inteira como vitrine.
  glazingMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = { value: currentArtificialLight() };
    glazingMaterial.userData.nightUniform = shader.uniforms.uNight;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>",
        "#include <common>\nvarying vec3 vNightWorld;")
      .replace("#include <begin_vertex>",
        "#include <begin_vertex>\nvNightWorld = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>",
        `#include <common>
         uniform float uNight;
         varying vec3 vNightWorld;
         float nightHash(vec3 p) {
           return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453);
         }`)
      .replace("#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
         vec3 nightCell = floor(vec3(vNightWorld.x / 3.1,
           vNightWorld.y / 2.9, vNightWorld.z / 3.1));
         float litWindow = step(nightHash(nightCell), 0.38);
         totalEmissiveRadiance *= uNight * litWindow * 0.85;`);
  };
  registerNightUniform(glazingMaterial);
  const glazingMesh = glazing.build(glazingMaterial);
  glazingMesh.castShadow = false;
  glazingMesh.name = "glazing";
  if (glazingMesh.geometry.index && glazingMesh.geometry.index.count) group.add(glazingMesh);
  const joineryTex = joineryTexture();
  const joineryMesh = joinery.build(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 1, side: THREE.DoubleSide,
    map: joineryTex.map, bumpMap: joineryTex.bump, bumpScale: 0.25,
    normalMap: joineryTex.normal, normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: joineryTex.rough, envMapIntensity: 0.38,
  }));
  joineryMesh.castShadow = false;
  joineryMesh.name = "joinery";
  if (joineryMesh.geometry.index && joineryMesh.geometry.index.count) group.add(joineryMesh);
  group.userData.physicsColliders = physicsColliders;
  group.userData.refino16 = refino16Stats;
  return group;
}

/** Torres sineiras, portas em arco, óculo e cruzes da igreja. */
function buildChurchDetails(
  details: MeshBuilder, roofs: MeshBuilder, glazing: MeshBuilder,
  building: Building, front: Edge,
  base: number, wallTop: number, roofHeight: number,
): void {
  const mid = front.length / 2;
  // Três portas em arco na fachada.
  const doorSpread = Math.min(front.length / 4, 6.5);
  const doorOffsets = front.length > 13 ? [-doorSpread, 0, doorSpread] : [0];
  // Sé: porta vermelho-vinho; São Francisco: verde-escura;
  // demais: madeira escura (dossiê).
  const doorColor = new THREE.Color(
    building.id === 129449842 ? 0x8e2434
      : building.id === 8162230 ? 0x1f5c46 : 0x3e2c22,
  );
  for (const offset of doorOffsets) {
    const along = mid + offset;
    facadeQuad(details, front, along, base, base + 3.4, 2.0, 0.09, CHURCH_YELLOW);
    facadeArch(details, front, along, base + 3.4, 1.0, 0.09, CHURCH_YELLOW);
    facadeQuad(details, front, along, base, base + 3.3, 1.65, 0.14,
      doorColor);
    facadeArch(details, front, along, base + 3.3, 0.825, 0.14,
      doorColor);
  }
  // Óculo redondo acima da porta central.
  const ocY = Math.min(wallTop - 1.6, base + 7.2);
  for (const [radius, color, offset] of [
    [1.05, CHURCH_YELLOW, 0.1], [0.8, RECESS, 0.14],
  ] as const) {
    const cx = front.a[0] + front.tangent[0] * mid + front.normal[0] * offset;
    const cz = front.a[1] + front.tangent[1] * mid + front.normal[1] * offset;
    for (let i = 0; i < 14; i++) {
      const a0 = (i / 14) * Math.PI * 2;
      const a1 = ((i + 1) / 14) * Math.PI * 2;
      details.tri(
        [cx, ocY, cz],
        [cx + front.tangent[0] * Math.cos(a0) * radius, ocY + Math.sin(a0) * radius,
         cz + front.tangent[1] * Math.cos(a0) * radius],
        [cx + front.tangent[0] * Math.cos(a1) * radius, ocY + Math.sin(a1) * radius,
         cz + front.tangent[1] * Math.cos(a1) * radius],
        color,
      );
    }
  }
  // Janelas altas nas laterais da fachada.
  for (const offset of [-front.length * 0.38, front.length * 0.38]) {
    if (Math.abs(offset) < 3) continue;
    facadeQuad(details, front, mid + offset, base + 4.6, base + 6.8, 1.15, 0.09, CHURCH_YELLOW);
    facadeArch(details, front, mid + offset, base + 6.8, 0.575, 0.09, CHURCH_YELLOW);
    facadeQuad(glazing, front, mid + offset, base + 4.7, base + 6.75, 0.9, 0.11,
      new THREE.Color(0x22313a));
    facadeArch(glazing, front, mid + offset, base + 6.75, 0.45, 0.11,
      new THREE.Color(0x5d7d90));
  }

  // Torres: duas quando a fachada é larga (Sé, Carmo), uma nas capelas.
  const towerTop = wallTop + 7.5;
  const towerHalf = Math.min(front.length / 2 - 2.1, 11);
  const towerPositions = front.length > 12
    ? [mid - towerHalf, mid + towerHalf]
    : [2.1];
  for (const along of towerPositions) {
    // Centro a 1,95 m para dentro: a torre tem 3,9 m de profundidade,
    // então a face da frente fica rente ao plano da fachada (antes o
    // centro a -0,6 m deixava a torre 1,35 m saliente da parede, como
    // uma caixa colada na frente da igreja). As faixas amarelas
    // (4,08 m) e a abertura do sino (+2,0 m) continuam levemente
    // salientes, como moldura.
    const cx = front.a[0] + front.tangent[0] * along - front.normal[0] * 1.95;
    const cz = front.a[1] + front.tangent[1] * along - front.normal[1] * 1.95;
    const center: Vec3 = [cx, 0, cz];
    details.box(center, front.tangent, front.normal, 3.9, 3.9, base - 0.5, towerTop, CHURCH_WHITE);
    // Faixas amarelas da torre.
    for (const y of [base + 4.2, wallTop - 0.4, towerTop - 0.55]) {
      details.box(center, front.tangent, front.normal, 4.08, 4.08, y, y + 0.42, CHURCH_YELLOW);
    }
    // Abertura do sino em arco, na frente da torre.
    const bellEdge: Edge = {
      a: [cx - front.tangent[0] * 1.95, cz - front.tangent[1] * 1.95],
      b: [cx + front.tangent[0] * 1.95, cz + front.tangent[1] * 1.95],
      length: 3.9, tangent: front.tangent, normal: front.normal,
      mid: [cx, cz],
    };
    facadeQuad(details, bellEdge, 1.95, towerTop - 3.1, towerTop - 1.15, 1.5, 2.0, CHURCH_YELLOW);
    facadeArch(details, bellEdge, 1.95, towerTop - 1.15, 0.75, 2.0, CHURCH_YELLOW);
    facadeQuad(details, bellEdge, 1.95, towerTop - 3.0, towerTop - 1.2, 1.18, 2.05, RECESS);
    facadeArch(details, bellEdge, 1.95, towerTop - 1.2, 0.59, 2.05, RECESS);
    // Sino.
    details.box(
      [cx + front.normal[0] * 2.02, 0, cz + front.normal[1] * 2.02],
      front.tangent, front.normal, 0.72, 0.18,
      towerTop - 2.15, towerTop - 1.35, new THREE.Color(0x4e6b5a), // sino bronze esverdeado
    );
    // Cobertura piramidal da torre + cruz.
    const hw = 2.25;
    const corners: Vec3[] = [
      [cx - front.tangent[0] * hw + front.normal[0] * hw, towerTop,
       cz - front.tangent[1] * hw + front.normal[1] * hw],
      [cx + front.tangent[0] * hw + front.normal[0] * hw, towerTop,
       cz + front.tangent[1] * hw + front.normal[1] * hw],
      [cx + front.tangent[0] * hw - front.normal[0] * hw, towerTop,
       cz + front.tangent[1] * hw - front.normal[1] * hw],
      [cx - front.tangent[0] * hw - front.normal[0] * hw, towerTop,
       cz - front.tangent[1] * hw - front.normal[1] * hw],
    ];
    const apex: Vec3 = [cx, towerTop + 3.1, cz];
    const capColor = ROOF_FAMILIES[1][Math.floor(seeded(building.id, 9) * 3)];
    for (let i = 0; i < 4; i++) {
      roofs.tri(corners[i], corners[(i + 1) % 4], apex, capColor);
    }
    // Pináculos nos cantos da torre (cubo + pirâmide de pedra).
    for (const corner of corners) {
      details.box(corner, front.tangent, front.normal, 0.3, 0.3,
        towerTop - 0.1, towerTop + 0.55, CHURCH_YELLOW);
      const pinApex: Vec3 = [corner[0], towerTop + 1.25, corner[2]];
      const pw = 0.24;
      const pinCorners: Vec3[] = [
        [corner[0] - front.tangent[0] * pw + front.normal[0] * pw, towerTop + 0.55,
         corner[2] - front.tangent[1] * pw + front.normal[1] * pw],
        [corner[0] + front.tangent[0] * pw + front.normal[0] * pw, towerTop + 0.55,
         corner[2] + front.tangent[1] * pw + front.normal[1] * pw],
        [corner[0] + front.tangent[0] * pw - front.normal[0] * pw, towerTop + 0.55,
         corner[2] + front.tangent[1] * pw - front.normal[1] * pw],
        [corner[0] - front.tangent[0] * pw - front.normal[0] * pw, towerTop + 0.55,
         corner[2] - front.tangent[1] * pw - front.normal[1] * pw],
      ];
      for (let i = 0; i < 4; i++) {
        roofs.tri(pinCorners[i], pinCorners[(i + 1) % 4], pinApex, CHURCH_YELLOW);
      }
    }
    addCross(details, [cx, towerTop + 3.1, cz], front, 1.5);
  }

  // Cruz no frontão, sobre a porta central.
  const crossX = front.a[0] + front.tangent[0] * mid + front.normal[0] * 0.4;
  const crossZ = front.a[1] + front.tangent[1] * mid + front.normal[1] * 0.4;
  addCross(details, [crossX, wallTop + roofHeight * 0.55, crossZ], front, 1.9);
}

function addCross(
  details: MeshBuilder, at: Vec3, front: Edge, size: number,
): void {
  const color = new THREE.Color(0xf3ead2);
  details.box(at, front.tangent, front.normal, 0.16, 0.16, at[1], at[1] + size, color);
  details.box(at, front.tangent, front.normal, size * 0.62, 0.16,
    at[1] + size * 0.58, at[1] + size * 0.58 + 0.16, color);
}

/**
 * Volume simplificado (impostor) de um conjunto de prédios — a camada
 * que representa TODAS as edificações longe do jogador e na vista
 * aérea afastada (streaming por tile, docs/PERF-FIX-A56.md).
 *
 * Por prédio: anel de baixo + anel de cima (parede) + anel do telhado
 * + 2 extremos de cumeeira = 3n+2 vértices indexados, sem UV, sem
 * ExtrudeGeometry/earcut e sem detalhe de fachada. É ~15-20x menos
 * vértice que o build completo (que continua existindo perto do
 * jogador, trocado por tile conforme o foco anda). Planta, altura,
 * cor de parede/telhado e forma são as mesmas do build completo
 * (buildingStyle compartilhado, Refino 8); o telhado vira leque
 * até a cumeeira segmentada, sem beiral/testeira.
 */
let volumeMaterial: THREE.MeshStandardMaterial | null = null;
let facadeAtlas: THREE.CanvasTexture | null = null;

/**
 * Atlas procedural de fachada do impostor (Refino 4/8): duas
 * variantes de vão no mesmo canvas 512x256 (~0,5 MB de GPU, 0
 * triângulo/draw novo) — A alta e estreita (casarão/casa), B larga
 * e baixa com veneziana lateral (prédio/comércio). A variante do
 * imóvel vai codificada no UV (v + 10), o ritmo vem do spacing/
 * floorHeight do estilo e o shader ainda apaga ~16% dos vãos
 * (fechados) por hash de célula. Telhado usa sentinela v<0 e
 * amostra o canto liso do atlas.
 */
function facadeAtlasTexture(): THREE.CanvasTexture {
  if (facadeAtlas) return facadeAtlas;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#f4f1ea";
  ctx.fillRect(0, 0, 512, 256);
  let seed = 777;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 3400; i++) {
    const shade = 205 + Math.floor(random() * 45);
    ctx.fillStyle = `rgba(${shade},${shade - 6},${shade - 18},0.35)`;
    ctx.fillRect(random() * 512, random() * 256, 2, 2);
  }
  // Manchas de umidade escorrendo (idade média do atlas).
  for (let i = 0; i < 14; i++) {
    const x = random() * 512;
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, "rgba(110,102,86,0.16)");
    grad.addColorStop(1, "rgba(110,102,86,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(x, 0, 3 + random() * 7, 256);
  }
  ctx.fillStyle = "rgba(90,82,72,0.55)";
  ctx.fillRect(0, 238, 512, 18);
  ctx.fillStyle = "rgba(255,255,255,0.65)";
  ctx.fillRect(0, 0, 512, 7);
  const drawWindow = (
    wx: number, wy: number, ww: number, wh: number, shutters: boolean,
  ): void => {
    ctx.fillStyle = "#2a3136";
    ctx.fillRect(wx - 10, wy - 10, ww + 20, wh + 20);
    ctx.fillStyle = "#e9e4d8";
    ctx.fillRect(wx - 5, wy - 5, ww + 10, wh + 10);
    const glass = ctx.createLinearGradient(0, wy, 0, wy + wh);
    glass.addColorStop(0, "#5d7d8c");
    glass.addColorStop(0.45, "#2e414c");
    glass.addColorStop(1, "#1d2a32");
    ctx.fillStyle = glass;
    ctx.fillRect(wx, wy, ww, wh);
    ctx.fillStyle = "rgba(220,238,248,0.28)";
    ctx.beginPath();
    ctx.moveTo(wx + ww * 0.1, wy + wh);
    ctx.lineTo(wx + ww * 0.48, wy);
    ctx.lineTo(wx + ww * 0.72, wy);
    ctx.lineTo(wx + ww * 0.34, wy + wh);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#e9e4d8";
    ctx.fillRect(wx + ww / 2 - 3, wy, 6, wh);
    ctx.fillRect(wx, wy + wh * 0.52, ww, 6);
    ctx.fillRect(wx - 14, wy + wh + 8, ww + 28, 10);
    ctx.fillStyle = "rgba(30,34,36,0.45)";
    ctx.fillRect(wx - 10, wy + wh + 18, ww + 20, 8);
    if (shutters) {
      // Venezianas abertas rente à parede dos dois lados.
      for (const sx of [wx - 44, wx + ww + 12]) {
        ctx.fillStyle = "rgba(70,84,74,0.85)";
        ctx.fillRect(sx, wy, 32, wh);
        ctx.fillStyle = "rgba(20,26,22,0.55)";
        for (let y = wy + 6; y < wy + wh; y += 11) {
          ctx.fillRect(sx + 2, y, 28, 3);
        }
      }
    }
  };
  drawWindow(88, 52, 80, 150, false); // A: alta/estreita
  drawWindow(320, 78, 128, 104, true); // B: larga/baixa
  // Canto liso para o telhado (sentinela): sem grão nem vão.
  ctx.fillStyle = "#f4f1ea";
  ctx.fillRect(0, 0, 28, 28);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  facadeAtlas = texture;
  return texture;
}

export function buildBuildingVolumes(
  buildings: Building[],
  heightAt: (x: number, z: number) => number = () => 0,
): THREE.Mesh {
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vertex = 0;
  const pushVert = (
    x: number, y: number, z: number, c: THREE.Color,
    u = 0, v = -1,
  ): number => {
    positions.push(x, y, z);
    colors.push(c.r, c.g, c.b);
    uvs.push(u, v);
    return vertex++;
  };

  for (const building of buildings) {
    const polygon = building.polygon;
    if (polygon.length < 3) continue;
    const centroid: Vec2 = [
      polygon.reduce((s, p) => s + p[0], 0) / polygon.length,
      polygon.reduce((s, p) => s + p[1], 0) / polygon.length,
    ];
    const historic =
      Math.hypot(centroid[0] - HISTORIC_CENTER.x, centroid[1] - HISTORIC_CENTER.z) <
      HISTORIC_RADIUS;
    const church = isChurch(building);
    const base = building.base;
    // Mesmo estilo do build completo (Refino 8): cor, forma do
    // telhado e ritmo do atlas não pulam na troca de LOD.
    const style = buildingStyle(building, centroid, historic, church);
    const roofHeight = style.roofHeight;
    const wallTop = base + style.wallHeight;
    const wallColor = style.wall;
    const roofColor = style.roof;
    const wallBottom = wallColor.clone().multiplyScalar(0.82);

    let terrainMin = Math.min(base, heightAt(centroid[0], centroid[1]));
    for (const [x, z] of polygon) {
      terrainMin = Math.min(terrainMin, heightAt(x, z));
    }
    const bottom = Math.max(base - 12, Math.min(base - 1, terrainMin - 0.45));

    const n = polygon.length;
    const bottomRing: number[] = [];
    const topRing: number[] = [];
    const roofRing: number[] = [];
    // UV do atlas: u anda pelo perímetro no ritmo do estilo, v
    // sobe por pavimento; variante B soma 10 ao v. Telhado v=-1.
    const variant = style.useClass === "apartment" ||
      style.useClass === "commercial" || style.useClass === "institutional"
      ? 10 : 0;
    const wallUvTop = Math.max(0.35, style.wallHeight / style.floorHeight);
    let perimeterU = seeded(building.id, 41);
    const ringU: number[] = [];
    for (let i = 0; i < n; i++) {
      ringU.push(perimeterU);
      const q = polygon[(i + 1) % n];
      perimeterU += Math.hypot(q[0] - polygon[i][0], q[1] - polygon[i][1]) /
        style.spacing;
    }
    polygon.forEach(([x, z], i) => {
      bottomRing.push(pushVert(x, bottom, z, wallBottom, ringU[i], variant));
    });
    polygon.forEach(([x, z], i) => {
      topRing.push(pushVert(
        x, wallTop, z, wallColor, ringU[i], variant + wallUvTop,
      ));
    });
    // Anel do telhado na altura da platibanda quando há: a silhueta
    // longe já mostra laje recolhida atrás da platibanda.
    const roofRingY = wallTop + (style.parapet ? 0.5 : 0.05);
    for (const [x, z] of polygon) {
      roofRing.push(pushVert(x, roofRingY, z, roofColor, 0.02, -1));
    }
    // Cumeeira segmentada (Refino 8): leque até o extremo mais
    // próximo + 2 triângulos de transição = n+2 tris de telhado,
    // em vez do ápice único que fazia toda casa virar pirâmide.
    const { axis, perp, halfLen, halfWid } = style.frame;
    // Mesma cumeeira do build completo (Refino 9): comprimento
    // mínimo e centro dentro da planta, sem ápice de pirâmide
    // reaparecendo na troca de LOD.
    const ridgeHalf = style.roofForm === "pyramid" ? 0
      : style.roofForm === "flat" ? halfLen * 0.9
      : style.roofForm === "gable" ? Math.max(0.3, halfLen * 0.9)
      : style.roofForm === "half-hip"
        ? Math.max(halfLen * 0.55, halfLen - halfWid * 0.42)
        : style.roofForm === "shed" ? Math.max(0.2, halfLen * 0.86)
        : Math.max(halfLen * 0.4, halfLen - halfWid * 0.85);
    const ridgeOffset = style.roofForm === "shed"
      ? (seeded(building.id, 77) > 0.5 ? 1 : -1) * halfWid * 0.42 : 0;
    const center = roofCenter(polygon, style.frame);
    const ridgeCx = center[0] + perp[0] * ridgeOffset;
    const ridgeCz = center[1] + perp[1] * ridgeOffset;
    const ridgeY = wallTop + roofHeight;
    const ridgeEnd = (sign: number): Vec2 => {
      let x = ridgeCx + axis[0] * ridgeHalf * sign;
      let z = ridgeCz + axis[1] * ridgeHalf * sign;
      for (let shrink = 0; shrink < 6 && !pointInPlant(x, z, polygon); shrink++) {
        x = ridgeCx + (x - ridgeCx) * 0.72;
        z = ridgeCz + (z - ridgeCz) * 0.72;
      }
      return [x, z];
    };
    const endA = ridgeEnd(-1), endB = ridgeEnd(1);
    const ridgeA = pushVert(endA[0], ridgeY, endA[1], roofColor, 0.02, -1);
    const ridgeB = pushVert(endB[0], ridgeY, endB[1], roofColor, 0.02, -1);
    const edgeRidge: number[] = [];
    // Refino 55: impostor côncavo subdivide a água e descarta o
    // que cai a >0,55 m da planta (mesma regra do build completo;
    // sem isto o telhado duplo voltava na troca de LOD).
    const concaveVolume = isConcavePlant(polygon);
    const emitVolumeRoof = (
      p: Vec3, q: Vec3, r: Vec3, depth: number,
    ): void => {
      const crosses = [
        p, q, r,
        [(p[0] + q[0]) / 2, 0, (p[2] + q[2]) / 2],
        [(q[0] + r[0]) / 2, 0, (q[2] + r[2]) / 2],
        [(r[0] + p[0]) / 2, 0, (r[2] + p[2]) / 2],
        [(p[0] + q[0] + r[0]) / 3, 0, (p[2] + q[2] + r[2]) / 3],
      ].some((pt) => plantDistance(pt[0], pt[2], polygon) > 0.55);
      if (crosses && depth < 3) {
        const mid = (m: Vec3, nn: Vec3): Vec3 => [
          (m[0] + nn[0]) / 2, (m[1] + nn[1]) / 2, (m[2] + nn[2]) / 2];
        const pq = mid(p, q), qr = mid(q, r), rp = mid(r, p);
        emitVolumeRoof(p, pq, rp, depth + 1);
        emitVolumeRoof(pq, q, qr, depth + 1);
        emitVolumeRoof(rp, qr, r, depth + 1);
        emitVolumeRoof(pq, qr, rp, depth + 1);
        return;
      }
      if (plantDistance((p[0] + q[0] + r[0]) / 3,
        (p[2] + q[2] + r[2]) / 3, polygon) > 0.55) return;
      indices.push(
        pushVert(p[0], p[1], p[2], roofColor, 0.02, -1),
        pushVert(q[0], q[1], q[2], roofColor, 0.02, -1),
        pushVert(r[0], r[1], r[2], roofColor, 0.02, -1));
    };
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      indices.push(bottomRing[i], bottomRing[j], topRing[j]);
      indices.push(bottomRing[i], topRing[j], topRing[i]);
      const midX = (polygon[i][0] + polygon[j][0]) / 2 - ridgeCx;
      const midZ = (polygon[i][1] + polygon[j][1]) / 2 - ridgeCz;
      const ridge = midX * axis[0] + midZ * axis[1] < 0 ? ridgeA : ridgeB;
      edgeRidge.push(ridge);
      if (concaveVolume) {
        const end = ridge === ridgeA ? endA : endB;
        emitVolumeRoof(
          [polygon[i][0], roofRingY, polygon[i][1]],
          [polygon[j][0], roofRingY, polygon[j][1]],
          [end[0], ridgeY, end[1]], 0);
      } else {
        indices.push(roofRing[i], roofRing[j], ridge);
      }
    }
    if (ridgeHalf > 0.05) {
      for (let i = 0; i < n; i++) {
        const prev = edgeRidge[(i + n - 1) % n];
        if (prev !== edgeRidge[i]) {
          indices.push(roofRing[i], ridgeA, ridgeB);
        }
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position", new THREE.Float32BufferAttribute(positions, 3),
  );
  // UV em half-float: metade da memoria do Float32 no impostor.
  geometry.setAttribute("uv", new THREE.Float16BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  // Atributos compactos (18 B/vértice): o impostor do mapa inteiro
  // fica em dezenas de MB, não centenas.
  compactColorNormal(geometry, colors);
  if (!volumeMaterial) {
    volumeMaterial = new THREE.MeshStandardMaterial({
      // DoubleSide: a orientação dos polígonos OSM/nDSM varia; sem
      // isto metade das paredes do impostor sumiria de fora.
      vertexColors: true, roughness: 0.95, envMapIntensity: 0.3,
      side: THREE.DoubleSide,
      map: facadeAtlasTexture(),
    });
    // Atlas: parede amostra a faixa de vao (u/v fracionados),
    // telhado (v sentinela < 0) amostra a faixa lisa.
    volumeMaterial.emissive.setHex(0xffb45e);
    volumeMaterial.emissiveIntensity = 1;
    volumeMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.uNight = { value: currentArtificialLight() };
      volumeMaterial!.userData.nightUniform = shader.uniforms.uNight;
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>",
          `#include <common>
           uniform float uNight;
           float atlasNightHash(vec2 p) {
             return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
           }`)
        .replace(
          "#include <map_fragment>",
          `#ifdef USE_MAP
            float atlasVariant = step(5.0, vMapUv.y);
            vec2 atlasCellUv = vec2(vMapUv.x, vMapUv.y - atlasVariant * 10.0);
            vec2 atlasFrac = vec2(fract(atlasCellUv.x), fract(atlasCellUv.y));
            vec2 atlasUv = vMapUv.y < -0.5
              ? vec2(0.023, 0.95)
              : vec2(atlasVariant * 0.5 + atlasFrac.x * 0.5, atlasFrac.y);
            diffuseColor *= texture2D(map, atlasUv);
            float winHalfW = mix(0.16, 0.25, atlasVariant);
            vec2 winY = mix(vec2(0.21, 0.80), vec2(0.29, 0.70), atlasVariant);
            float windowMask = step(0.5 - winHalfW, atlasFrac.x) *
              step(atlasFrac.x, 0.5 + winHalfW) *
              step(winY.x, atlasFrac.y) * step(atlasFrac.y, winY.y) *
              step(-0.5, vMapUv.y);
            float closedWin = step(0.84,
              atlasNightHash(floor(atlasCellUv) + 31.7));
            diffuseColor.rgb *= 1.0 - windowMask * closedWin * 0.45;
          #endif`,
        )
        .replace("#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
           float litAtlas = step(
             atlasNightHash(floor(atlasCellUv)), 0.36) * (1.0 - closedWin);
           totalEmissiveRadiance *= uNight * windowMask * litAtlas * 0.75;`);
    };
    registerNightUniform(volumeMaterial);
  }
  const mesh = new THREE.Mesh(geometry, volumeMaterial);
  mesh.name = "volumes";
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // Material compartilhado entre tiles: o streaming não pode dispor.
  mesh.userData.sharedMaterial = true;
  return mesh;
}
