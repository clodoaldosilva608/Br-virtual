import * as THREE from "three";
import { derivePbr, type PbrOptions } from "./materials";
import { currentArtificialLight, registerNightUniform } from "./daylight";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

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

// Terracota do dossiê: base/clara/escura + musgo raro.
// Telha sem medicao de orto aproxima da media medida (mais
// marrom/cinza, menos laranja de desenho).
const ROOFS = [0xa85a38, 0xb96f45, 0x8a4a30, 0xa85a38, 0x9c6a4a, 0x6e6b4a]
  .map((c) => muted(c));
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
  }, { roughDark: 0.62, roughLight: 0.94, normalStrength: 2.4 });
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
  }, { roughDark: 0.72, roughLight: 0.97, normalStrength: 1.2 });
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
  }, { roughDark: 0.48, roughLight: 0.82, normalStrength: 1.0 });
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

/**
 * Janela barata de lateral/fundo (Refino 4): recesso + vidro +
 * peitoril = 6 triangulos, sem moldura/arco. Ritmo tipico
 * declarado, como o restante do detalhe fora do nucleo.
 */
function sideWindow(
  details: MeshBuilder, glazing: MeshBuilder, edge: Edge,
  along: number, wy0: number, wy1: number,
  trim: THREE.Color, glassBottom: THREE.Color, glassTop: THREE.Color,
  dark: boolean,
): void {
  facadeQuad(details, edge, along, wy0 - 0.04, wy1 + 0.04, 1.08, 0.05, RECESS);
  facadeQuadGrad(glazing, edge, along, wy0, wy1, 0.94, 0.075,
    dark ? RECESS : glassBottom, dark ? RECESS : glassTop);
  facadeQuad(details, edge, along, wy0 - 0.15, wy0 - 0.05, 1.24, 0.13, trim);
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
  // Vizinho nunca igual (barato): grade de centroides já pintados;
  // se família igual a <22 m, avança para a próxima família.
  const painted = new Map<string, { x: number; z: number; fam: number }[]>();
  const familyConflicts = (x: number, z: number, fam: number): boolean => {
    const cx = Math.floor(x / 22), cz = Math.floor(z / 22);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const n of painted.get(`${cx + i},${cz + j}`) ?? []) {
        if (n.fam === fam && Math.hypot(n.x - x, n.z - z) < 22) return true;
      }
    }
    return false;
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

    // Altura: igreja mais alta; casarão de dois pavimentos no núcleo.
    const totalHeight = church
      ? Math.max(building.height, 13)
      : historic
        ? Math.max(building.height, 7.6)
        : building.height;
    const pitched = church || historic || seeded(building.id, 5) > 0.35;
    const roofHeight = pitched
      ? Math.min(church ? 4.4 : 3.0, totalHeight * (church ? 0.34 : 0.3))
      : 0.25;
    const wallHeight = totalHeight - roofHeight;
    const wallTop = base + wallHeight;

    // Família ponderada do dossiê + variante desbotada (maioria).
    let familyIndex = -1;
    let wallColor: THREE.Color;
    let trim: THREE.Color;
    let plinthColor: THREE.Color;
    if (church) {
      wallColor = CHURCH_WHITE.clone();
      trim = CHURCH_YELLOW;
      plinthColor = PLINTH;
    } else if (historic) {
      const totalWeight = WALL_FAMILIES.reduce((sum, f) => sum + f.weight, 0);
      let pick = seeded(building.id) * totalWeight;
      familyIndex = 0;
      while (pick > WALL_FAMILIES[familyIndex].weight) {
        pick -= WALL_FAMILIES[familyIndex].weight;
        familyIndex++;
      }
      for (let tries = 0; tries < WALL_FAMILIES.length &&
           familyConflicts(centroid[0], centroid[1], familyIndex); tries++) {
        familyIndex = (familyIndex + 1) % WALL_FAMILIES.length;
      }
      const family = WALL_FAMILIES[familyIndex];
      const fresh = new THREE.Color(
        family.fresh[Math.floor(seeded(building.id, 1) * family.fresh.length)],
      );
      // Piloto Etapa 2 (Quatro Cantos/Amparo/Prudente, raio 240 m):
      // foto real da rua mostra casarão de esquina mais saturado e
      // vizinho de outra cor; aqui a maioria nasce fresca com gasto
      // leve. Fora do piloto segue 62% desbotada. Cor por imóvel
      // continua paleta amostrada da rua, não medição casa a casa
      // (fonte livre não cobre imóvel a imóvel — ver doc do piloto).
      const pilot = Math.hypot(
        centroid[0] - HISTORIC_CENTER.x, centroid[1] - HISTORIC_CENTER.z,
      ) < 240;
      const fadedShare = pilot ? 0.34 : 0.62;
      wallColor = seeded(building.id, 2) < fadedShare
        ? fresh.lerp(new THREE.Color(family.faded), pilot ? 0.5 : 0.72)
            .lerp(CAL, seeded(building.id, 6) * 0.14)
        : fresh.lerp(CAL, 0.04 + seeded(building.id, 6) * 0.10);
      wallColor.offsetHSL(
        (seeded(building.id, 7) - 0.5) * 0.012,
        (seeded(building.id, 8) - 0.5) * 0.05,
        (seeded(building.id, 10) - 0.5) * 0.045,
      );
      // Moldura nunca da cor da parede: branca sobre saturada,
      // complementar escura sobre clara (55%).
      trim = family.light && seeded(building.id, 11) < 0.55
        ? TRIM_DARK[Math.floor(seeded(building.id, 12) * TRIM_DARK.length)]
        : TRIM_WHITE;
      plinthColor = seeded(building.id, 13) < 0.4
        ? trim.clone().multiplyScalar(0.62)
        : PLINTHS[Math.floor(seeded(building.id, 13) * PLINTHS.length)].clone();
      const key = `${Math.floor(centroid[0] / 22)},${Math.floor(centroid[1] / 22)}`;
      const list = painted.get(key) ?? [];
      list.push({ x: centroid[0], z: centroid[1], fam: familyIndex });
      painted.set(key, list);
    } else {
      wallColor = MODERN_WALLS[
        Math.floor(seeded(building.id) * MODERN_WALLS.length)
      ].clone();
      wallColor.offsetHSL(
        (seeded(building.id, 17) - 0.5) * 0.02,
        (seeded(building.id, 18) - 0.5) * 0.06,
        (seeded(building.id, 10) - 0.5) * 0.05,
      );
      trim = TRIM_WHITE;
      plinthColor = PLINTH;
    }
    // Telhado: cor média medida na orto PE3D quando o dado traz
    // (Refino 1); senão paleta terracota sorteada como antes.
    const roofColor = building.roof
      ? new THREE.Color(building.roof)
      : ROOFS[Math.floor(seeded(building.id, 9) * ROOFS.length)];
    const shutter = SHUTTERS[Math.floor(seeded(building.id, 3) * SHUTTERS.length)];
    // Vidro escuro azulado com reflexo de céu (gradiente no vão).
    const glassTop = new THREE.Color(0x9fc3d8)
      .lerp(new THREE.Color(0x2a3b42), 0.45 + seeded(building.id, 14) * 0.2);
    const glassBottom = new THREE.Color(0x22313a);
    const parapet = historic && !church && seeded(building.id, 15) > 0.5;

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

    // Telhado inclinado (quatro águas) sobre a planta, com beiral.
    if (pitched) {
      // Eixo principal pela maior aresta: cumeeira ao longo dele.
      const longest = [...edges].sort((a, b) => b.length - a.length)[0];
      const axis = longest.tangent;
      const proj = polygon.map(
        (p) => (p[0] - centroid[0]) * axis[0] + (p[1] - centroid[1]) * axis[1],
      );
      const halfLen = (Math.max(...proj) - Math.min(...proj)) / 2;
      const perp: Vec2 = [-axis[1], axis[0]];
      const projPerp = polygon.map(
        (p) => (p[0] - centroid[0]) * perp[0] + (p[1] - centroid[1]) * perp[1],
      );
      const halfWid = (Math.max(...projPerp) - Math.min(...projPerp)) / 2;
      const ridgeHalf = Math.max(0, halfLen - halfWid * 0.85);
      const ridgeA: Vec3 = [
        centroid[0] - axis[0] * ridgeHalf, wallTop + roofHeight,
        centroid[1] - axis[1] * ridgeHalf,
      ];
      const ridgeB: Vec3 = [
        centroid[0] + axis[0] * ridgeHalf, wallTop + roofHeight,
        centroid[1] + axis[1] * ridgeHalf,
      ];
      const eave = polygon.map((p): Vec3 => {
        const dx = p[0] - centroid[0], dz = p[1] - centroid[1];
        const d = Math.hypot(dx, dz) || 1;
        // Platibanda esconde o beiral; casa colonial mostra beiral
        // saliente com sombra sobre a fachada.
        const grow = parapet ? Math.min(0.14, d * 0.02) : Math.min(0.62, d * 0.07);
        return [p[0] + (dx / d) * grow, wallTop + 0.05, p[1] + (dz / d) * grow];
      });
      const underRoof = roofColor.clone().multiplyScalar(0.72);
      for (let i = 1; i < eave.length - 1; i++) {
        roofs.tri(eave[0], eave[i], eave[i + 1], underRoof);
      }
      for (let i = 0; i < eave.length; i++) {
        const a = eave[i], b = eave[(i + 1) % eave.length];
        // Ponto da cumeeira mais próximo do meio da aresta do beiral.
        const midProj = ((a[0] + b[0]) / 2 - centroid[0]) * axis[0] +
          ((a[2] + b[2]) / 2 - centroid[1]) * axis[1];
        const t = ridgeHalf === 0 ? 0.5
          : THREE.MathUtils.clamp((midProj + ridgeHalf) / (2 * ridgeHalf), 0, 1);
        const ridge: Vec3 = [
          ridgeA[0] + (ridgeB[0] - ridgeA[0]) * t,
          ridgeA[1],
          ridgeA[2] + (ridgeB[2] - ridgeA[2]) * t,
        ];
        // UV por água: u ao longo do beiral (canais descem a
        // inclinação), v subindo a água (fiadas paralelas ao
        // beiral) + variação de tom por água/casa.
        const eaveLen = Math.hypot(b[0] - a[0], b[2] - a[2]);
        const midX = (a[0] + b[0]) / 2, midZ = (a[2] + b[2]) / 2;
        const slopeLen = Math.hypot(
          ridge[0] - midX, ridge[1] - a[1], ridge[2] - midZ,
        );
        const ridgeU = eaveLen > 0
          ? ((ridge[0] - a[0]) * (b[0] - a[0]) +
             (ridge[2] - a[2]) * (b[2] - a[2])) / eaveLen
          : 0;
        const slopeColor = roofColor.clone().offsetHSL(
          (seeded(building.id + i, 21) - 0.5) * 0.015,
          (seeded(building.id + i, 22) - 0.5) * 0.06,
          (seeded(building.id + i, 23) - 0.5) * 0.07,
        );
        roofs.triGrad(a, b, ridge, slopeColor, slopeColor, slopeColor, [
          [0, 0], [eaveLen / 1.44, 0], [ridgeU / 1.44, slopeLen / 2.1],
        ]);
      }
      // Cumeeira escura simples sobre o eixo do telhado.
      roofs.box(
        [centroid[0], 0, centroid[1]], axis, perp,
        ridgeHalf * 2 + 0.55, 0.36,
        wallTop + roofHeight - 0.07, wallTop + roofHeight + 0.11,
        RIDGE,
      );
    } else {
      // Telhado plano: laje na cor de telha desbotada.
      const flat = building.roof
        ? roofColor.clone()
        : roofColor.clone().lerp(new THREE.Color(0xcfc4b0), 0.55);
      for (let i = 1; i < polygon.length - 1; i++) {
        roofs.tri(
          [polygon[0][0], wallTop + 0.05, polygon[0][1]],
          [polygon[i][0], wallTop + 0.05, polygon[i][1]],
          [polygon[i + 1][0], wallTop + 0.05, polygon[i + 1][1]],
          flat,
        );
      }
    }

    if (building.src === "pe3d-ndsm") {
      // Refino 3: derivado nDSM nao e mais parede chapada. Sao
      // 18.621 de 30.504 edificacoes (61%; em Peixinhos, 4.736 de
      // 4.828) e todas nasciam sem janela/porta nenhuma. Detalhe
      // barato so nas paredes voltadas para a rua: recesso + vidro
      // + peitoril por janela (6 tris), porta no centro do terreo,
      // rodapé e cornija simples. Planta/altura continuam as
      // medidas do LiDAR; o ritmo de vaos e tipico declarado, sem
      // fonte casa a casa (ver docs/REFINO-3.md).
      const derivedFloors = Math.max(1, Math.round(wallHeight / 3.0));
      // Refino 4: lateral/fundo tambem ganha janela barata, com
      // teto por predio para o lote completo nao explodir no A56.
      let derivedSideWindows = 0;
      for (const edge of edges) {
        const isFront = edge === front;
        const streetFacing =
          distanceToRoad(grid, edge.mid[0], edge.mid[1]) <= 11;
        if (edge.length < 3.4) continue;
        facadeQuad(details, edge, edge.length / 2, wallTop - 0.32,
          wallTop - 0.04, edge.length, 0.07, trim);
        facadeQuadGrad(details, edge, edge.length / 2, bottom - 0.05,
          base + 0.55, edge.length, 0.05,
          plinthColor.clone().multiplyScalar(0.45), plinthColor);
        const slots = Math.max(1, Math.floor(
          (edge.length - 1.4) / (isFront || streetFacing ? 3.4 : 4.8),
        ));
        for (let sIdx = 0; sIdx < slots; sIdx++) {
          const along = ((sIdx + 0.5) / slots) * edge.length;
          const centerSlot = Math.abs(along - edge.length / 2) < 1.7;
          for (let floor = 0; floor < derivedFloors; floor++) {
            const floorBase = base + floor * (wallHeight / derivedFloors);
            if (!isFront && !streetFacing) {
              if (derivedSideWindows >= 12) continue;
              const sy0 = floorBase + (floor === 0 ? 1.0 : 0.8);
              const sy1 = Math.min(sy0 + 1.3, wallTop - 0.6);
              if (sy1 - sy0 < 0.6) continue;
              sideWindow(details, glazing, edge, along, sy0, sy1,
                trim, glassBottom, glassTop,
                seeded(building.id + sIdx * 41 + floor * 103, 33) > 0.88);
              derivedSideWindows++;
              continue;
            }
            if (floor === 0 && isFront && centerSlot) {
              facadeQuad(details, edge, along, base + 0.02, base + 2.25,
                1.15, 0.06, RECESS);
              facadeQuadGrad(joinery, edge, along, base + 0.02, base + 2.18,
                1.0, 0.09, shutter, shutter, [0.5, 1, 0, 1]);
              facadeQuad(details, edge, along, base - 0.02, base + 0.09,
                1.45, 0.18, PLINTH);
              continue;
            }
            const wy0 = floorBase + (floor === 0 ? 1.0 : 0.8);
            const wy1 = Math.min(wy0 + 1.35, wallTop - 0.6);
            if (wy1 - wy0 < 0.6) continue;
            facadeQuad(details, edge, along, wy0 - 0.05, wy1 + 0.05,
              1.12, 0.05, RECESS);
            facadeQuadGrad(glazing, edge, along, wy0, wy1, 0.98, 0.08,
              glassBottom, glassTop);
            facadeQuad(details, edge, along, wy0 - 0.16, wy0 - 0.05,
              1.3, 0.14, trim);
          }
        }
      }
      continue;
    }

    // Cornija e rodapé em todas as paredes.
    for (const edge of edges) {
      facadeQuad(details, edge, edge.length / 2, wallTop - 0.5, wallTop - 0.06,
        edge.length, 0.09, trim);
      if (parapet) {
        // Platibanda: parede sobe escondendo o telhado + filete
        // de cornija saliente no topo.
        facadeQuad(details, edge, edge.length / 2, wallTop - 0.06, wallTop + 0.38,
          edge.length, 0.07, wallColor);
        facadeQuad(details, edge, edge.length / 2, wallTop + 0.38, wallTop + 0.52,
          edge.length, 0.13, trim);
      }
      // Rodapé/soco escuro com gradiente de umidade na base:
      // saia de fundação do terreno até ~0,65 m, escurecendo
      // para baixo (respingo de lama).
      facadeQuadGrad(details, edge, edge.length / 2, bottom - 0.05, base + 0.65,
        edge.length, 0.06,
        plinthColor.clone().multiplyScalar(0.42).lerp(new THREE.Color(0x3f4438), 0.35),
        plinthColor);
    }
    if (historic && !church) {
      // Pilastras de canto + cinta entre pavimentos na fachada,
      // na cor da moldura.
      for (const along of [0.22, front.length - 0.22]) {
        facadeQuad(details, front, along, base + 0.65, wallTop - 0.5,
          0.34, 0.07, trim);
      }
      const floorCount = Math.max(1, Math.round(wallHeight / 3.1));
      for (let floor = 1; floor < floorCount; floor++) {
        const y = base + floor * (wallHeight / floorCount);
        facadeQuad(details, front, front.length / 2, y - 0.09, y + 0.09,
          front.length, 0.07, trim);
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

    // Portas e janelas: vão alto e estreito, moldura saliente em
    // tiras (recesso de verdade atrás dela), vidro no builder de
    // vidro, veneziana/porta almofadada no builder de esquadria.
    const floors = Math.max(1, Math.round(wallHeight / 3.1));
    let sideWindows = 0;
    for (const edge of edges) {
      if (edge.length < 3.2) continue;
      const isFront = edge === front;
      // Refino 4: fora do nucleo, lateral/fundo ganha janela
      // barata (6 tris) com teto por predio; fachada da rua e
      // nucleo historico seguem com detalhe completo abaixo.
      if (!historic && !isFront) {
        if (sideWindows >= 16) continue;
        const sideFloors = Math.max(1, Math.round(wallHeight / 3.1));
        const sideSlots = Math.max(1, Math.floor((edge.length - 1.6) / 4.8));
        for (let sIdx = 0; sIdx < sideSlots && sideWindows < 16; sIdx++) {
          const along = ((sIdx + 0.5) / sideSlots) * edge.length;
          for (let floor = 0; floor < sideFloors && sideWindows < 16; floor++) {
            const floorBase = base + floor * (wallHeight / sideFloors);
            const wy0 = floorBase + (floor === 0 ? 1.05 : 0.85);
            const wy1 = Math.min(wy0 + 1.35, wallTop - 0.75);
            if (wy1 - wy0 < 0.65) continue;
            sideWindow(details, glazing, edge, along, wy0, wy1,
              trim, glassBottom, glassTop,
              seeded(building.id + sIdx * 43 + floor * 107, 35) > 0.88);
            sideWindows++;
          }
        }
        continue;
      }
      const slots = Math.max(
        1, Math.floor((edge.length - 1.6) / (historic ? 2.9 : 3.6)),
      );
      for (let sIdx = 0; sIdx < slots; sIdx++) {
        const along = ((sIdx + 0.5) / slots) * edge.length;
        const centerSlot = Math.abs(along - edge.length / 2) < 1.5;
        for (let floor = 0; floor < floors; floor++) {
          const floorBase = base + floor * (wallHeight / floors);
          const slotSeed = seeded(building.id + sIdx * 37 + floor * 101, 31);
          if (floor === 0 && isFront && centerSlot) {
            // Porta principal: recesso escuro, folha almofadada
            // (atlas, metade direita), moldura em tiras + arco.
            facadeQuad(details, edge, along, base + 0.02, base + 2.42, 1.42, 0.055, RECESS);
            facadeArch(details, edge, along, base + 2.42, 0.71, 0.055, RECESS);
            facadeQuadGrad(joinery, edge, along, base + 0.02, base + 2.38, 1.24, 0.085,
              shutter, shutter, [0.5, 1, 0, 1]);
            facadeArch(joinery, edge, along, base + 2.38, 0.62, 0.085, shutter);
            for (const side of [-1, 1]) {
              facadeQuad(details, edge, along + side * 0.71, base + 0.02, base + 2.42,
                0.18, 0.13, trim);
            }
            facadeArchBand(details, edge, along, base + 2.42, 0.62, 0.80, 0.13, trim);
            // Soleira de pedra.
            facadeQuad(details, edge, along, base - 0.02, base + 0.10, 1.7, 0.20, PLINTH);
          } else {
            const wy0 = floorBase + (floor === 0 ? 1.05 : 0.85);
            // Refino 3: ritmo de vaos nao e carimbo — altura e
            // largura variam por vao (semeado), ~12% das janelas
            // nascem fechadas/escuras e fora do nucleo parte ganha
            // caixa de ar-condicionado sob o peitoril.
            const winH = historic ? 1.75 : 1.35 + slotSeed * 0.35;
            const winW = historic ? 0.94 : 0.95 + slotSeed * 0.45;
            const wy1 = Math.min(wy0 + winH, wallTop - 0.75);
            if (wy1 - wy0 < 0.7) continue;
            const closedDark = slotSeed > 0.88;
            // Recesso + vidro recuado atrás da moldura saliente.
            facadeQuad(details, edge, along, wy0 - 0.04, wy1 + 0.04, winW + 0.14, 0.05, RECESS);
            facadeArch(details, edge, along, wy1 + 0.04, (winW + 0.14) / 2, 0.05, RECESS);
            facadeQuadGrad(glazing, edge, along, wy0, wy1, winW, 0.075,
              closedDark ? RECESS : glassBottom,
              closedDark ? RECESS : glassTop);
            facadeArch(glazing, edge, along, wy1, winW / 2, 0.075,
              closedDark ? RECESS : glassTop);
            // Guilhotina: travessa horizontal + montante central.
            facadeQuad(details, edge, along, wy0 + (wy1 - wy0) * 0.52,
              wy0 + (wy1 - wy0) * 0.52 + 0.06, winW, 0.09, trim);
            facadeQuad(details, edge, along, wy0, wy1, 0.06, 0.09, trim);
            // Moldura: laterais, verga e faixa de arco salientes.
            for (const side of [-1, 1]) {
              facadeQuad(details, edge, along + side * (winW / 2 + 0.09),
                wy0 - 0.06, wy1 + 0.06, 0.16, 0.14, trim);
            }
            facadeQuad(details, edge, along, wy1 + 0.02, wy1 + 0.18,
              winW + 0.36, 0.14, trim);
            facadeArchBand(details, edge, along, wy1 + 0.06,
              winW / 2, winW / 2 + 0.17, 0.14, trim);
            // Peitoril saliente + sombra fina abaixo dele.
            facadeQuad(details, edge, along, wy0 - 0.20, wy0 - 0.06,
              winW + 0.42, 0.18, trim);
            facadeQuad(details, edge, along, wy0 - 0.30, wy0 - 0.20,
              winW + 0.26, 0.06, RECESS);
            if (!historic && floor > 0 && slotSeed > 0.55 && slotSeed < 0.8) {
              // Caixa de ar-condicionado sob a janela (bairro comum).
              const acX = edge.a[0] + edge.tangent[0] * along +
                edge.normal[0] * 0.22;
              const acZ = edge.a[1] + edge.tangent[1] * along +
                edge.normal[1] * 0.22;
              details.box([acX, 0, acZ], edge.tangent, edge.normal,
                0.72, 0.34, wy0 - 0.72, wy0 - 0.34,
                new THREE.Color(0xd8d5cc));
            }
            if (historic && floor === 0) {
              // Gradil térreo de ferro.
              for (let bar = -2; bar <= 2; bar++) {
                facadeQuad(details, edge, along + bar * 0.20, wy0, wy1,
                  0.035, 0.16, IRON);
              }
            } else if (historic) {
              // Veneziana: 25% fechada sobre o vidro, senão aberta
              // rente à parede dos dois lados (atlas, metade esq.).
              if (slotSeed < 0.25) {
                facadeQuadGrad(joinery, edge, along, wy0, wy1, 0.98, 0.12,
                  shutter, shutter, [0, 0.5, 0, 1]);
              } else {
                for (const side of [-1, 1]) {
                  facadeQuadGrad(joinery, edge, along + side * 0.86, wy0, wy1,
                    0.42, 0.08, shutter, shutter, [0, 0.5, 0, 1]);
                }
              }
              if (isFront && floor === 1) {
                // Sacada de ferro: laje fina + gradil rente.
                const cx = edge.a[0] + edge.tangent[0] * along + edge.normal[0] * 0.26;
                const cz = edge.a[1] + edge.tangent[1] * along + edge.normal[1] * 0.26;
                details.box([cx, 0, cz], edge.tangent, edge.normal,
                  1.55, 0.52, wy0 - 0.34, wy0 - 0.24, PLINTH);
                facadeQuad(details, edge, along, wy0 + 0.52, wy0 + 0.58,
                  1.55, 0.50, IRON);
                for (let bar = -3; bar <= 3; bar++) {
                  facadeQuad(details, edge, along + bar * 0.21, wy0 - 0.24,
                    wy0 + 0.52, 0.03, 0.50, IRON);
                }
              }
            }
          }
        }
      }
    }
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
    const capColor = ROOFS[Math.floor(seeded(building.id, 9) * ROOFS.length)];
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
 * + ápice no centroide = 3n+1 vértices indexados, sem UV, sem
 * ExtrudeGeometry/earcut e sem detalhe de fachada. É ~15-20x menos
 * vértice que o build completo (que continua existindo perto do
 * jogador, trocado por tile conforme o foco anda). Planta, altura,
 * cor de parede (mesma paleta semeada) e cor de telhado (medida na
 * orto PE3D quando há) são as mesmas do build completo; o telhado
 * vira leque até o ápice em vez de quatro águas com cumeeira.
 */
let volumeMaterial: THREE.MeshStandardMaterial | null = null;
let facadeAtlas: THREE.CanvasTexture | null = null;

/**
 * Atlas procedural de fachada do impostor (Refino 4): um vao por
 * celula de 3,2 x 3,0 m desenhado em canvas compartilhado
 * (512x256, ~0,5 MB de GPU, 0 triangulo/draw call novo). A faixa
 * direita e lisa (telhado, via UV sentinela v<0 no shader).
 * A cor do vertice tinge a parede; janela nasce escura no atlas.
 */
function facadeAtlasTexture(): THREE.CanvasTexture {
  if (facadeAtlas) return facadeAtlas;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#f4f1ea";
  ctx.fillRect(0, 0, 512, 256);
  // Grao/sujeira leve da parede.
  let seed = 777;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 2600; i++) {
    const shade = 205 + Math.floor(random() * 45);
    ctx.fillStyle = `rgba(${shade},${shade - 6},${shade - 18},0.35)`;
    ctx.fillRect(random() * 384, random() * 256, 2, 2);
  }
  // Rodape e cinta do pavimento.
  ctx.fillStyle = "rgba(90,82,72,0.55)";
  ctx.fillRect(0, 238, 384, 18);
  ctx.fillStyle = "rgba(255,255,255,0.65)";
  ctx.fillRect(0, 0, 384, 7);
  // Vao: recesso, moldura, vidro com reflexo e peitoril.
  const wx = 128, wy = 62, ww = 128, wh = 138;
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
  ctx.moveTo(wx + 12, wy + wh);
  ctx.lineTo(wx + 62, wy);
  ctx.lineTo(wx + 92, wy);
  ctx.lineTo(wx + 42, wy + wh);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#e9e4d8";
  ctx.fillRect(wx + ww / 2 - 3, wy, 6, wh);
  ctx.fillRect(wx, wy + wh * 0.52, ww, 6);
  ctx.fillRect(wx - 14, wy + wh + 8, ww + 28, 10);
  ctx.fillStyle = "rgba(30,34,36,0.45)";
  ctx.fillRect(wx - 10, wy + wh + 18, ww + 20, 8);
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
    const totalHeight = church
      ? Math.max(building.height, 13)
      : historic
        ? Math.max(building.height, 7.6)
        : building.height;
    const pitched = church || historic || seeded(building.id, 5) > 0.35;
    const roofHeight = pitched
      ? Math.min(church ? 4.4 : 3.0, totalHeight * (church ? 0.34 : 0.3))
      : 0.25;
    const wallTop = base + totalHeight - roofHeight;

    let wallColor: THREE.Color;
    if (church) {
      wallColor = CHURCH_WHITE.clone();
    } else if (historic) {
      const totalWeight = WALL_FAMILIES.reduce((sum, f) => sum + f.weight, 0);
      let pick = seeded(building.id) * totalWeight;
      let familyIndex = 0;
      while (pick > WALL_FAMILIES[familyIndex].weight) {
        pick -= WALL_FAMILIES[familyIndex].weight;
        familyIndex++;
      }
      const family = WALL_FAMILIES[familyIndex];
      const fresh = new THREE.Color(
        family.fresh[Math.floor(seeded(building.id, 1) * family.fresh.length)],
      );
      const pilot = Math.hypot(
        centroid[0] - HISTORIC_CENTER.x, centroid[1] - HISTORIC_CENTER.z,
      ) < 240;
      wallColor = seeded(building.id, 2) < (pilot ? 0.34 : 0.62)
        ? fresh.lerp(new THREE.Color(family.faded), pilot ? 0.5 : 0.72)
        : fresh;
    } else {
      wallColor = MODERN_WALLS[
        Math.floor(seeded(building.id) * MODERN_WALLS.length)
      ].clone();
      wallColor.offsetHSL(
        (seeded(building.id, 17) - 0.5) * 0.02,
        (seeded(building.id, 18) - 0.5) * 0.06,
        (seeded(building.id, 10) - 0.5) * 0.05,
      );
    }
    const roofColor = building.roof
      ? new THREE.Color(building.roof)
      : ROOFS[Math.floor(seeded(building.id, 9) * ROOFS.length)];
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
    // UV do atlas: u anda pelo perimetro (1 vao a cada 3,2 m),
    // v sobe por pavimento (3,0 m). Telhado usa sentinela v=-1.
    const wallUvTop = Math.max(0.35, (wallTop - base) / 3.0);
    let perimeterU = seeded(building.id, 41);
    const ringU: number[] = [];
    for (let i = 0; i < n; i++) {
      ringU.push(perimeterU);
      const q = polygon[(i + 1) % n];
      perimeterU += Math.hypot(q[0] - polygon[i][0], q[1] - polygon[i][1]) / 3.2;
    }
    polygon.forEach(([x, z], i) => {
      bottomRing.push(pushVert(x, bottom, z, wallBottom, ringU[i], 0));
    });
    polygon.forEach(([x, z], i) => {
      topRing.push(pushVert(x, wallTop, z, wallColor, ringU[i], wallUvTop));
    });
    for (const [x, z] of polygon) {
      roofRing.push(pushVert(x, wallTop + 0.05, z, roofColor, 0.875, -1));
    }
    const apex = pushVert(
      centroid[0], wallTop + roofHeight, centroid[1], roofColor, 0.875, -1,
    );
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      // Parede (quad indexado) + água do telhado (leque ao ápice).
      indices.push(bottomRing[i], bottomRing[j], topRing[j]);
      indices.push(bottomRing[i], topRing[j], topRing[i]);
      indices.push(roofRing[i], roofRing[j], apex);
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
            vec2 atlasUv = vMapUv.y < -0.5
              ? vec2(0.875, 0.5)
              : vec2(fract(vMapUv.x) * 0.75, fract(vMapUv.y));
            diffuseColor *= texture2D(map, atlasUv);
          #endif`,
        )
        .replace("#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
           vec2 atlasCell = floor(vMapUv);
           vec2 atlasFrac = vec2(fract(vMapUv.x) * 0.75, fract(vMapUv.y));
           float windowMask = step(0.25, atlasFrac.x) *
             step(atlasFrac.x, 0.50) * step(0.20, atlasFrac.y) *
             step(atlasFrac.y, 0.76) * step(-0.5, vMapUv.y);
           float litAtlas = step(atlasNightHash(atlasCell), 0.36);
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
