import * as THREE from "three";

/**
 * Refino 7 — ciclo de luz coerente com Recife/Olinda.
 * Refino 13 — curvas por elevação solar sem salto: paleta com mais
 * paradas e interpolação suavizada (smoothstep) entre elas, cor da
 * luz direcional separada da cor do disco solar no céu, direção
 * dominante que migra do sol para a lua sem pop de sombra, sombra
 * noturna/crepuscular contida (shadow.intensity/radius), reflexo
 * ambiente contido no crepúsculo (o PMREM é de céu diurno) e girado
 * para acompanhar o azimute da luz, névoa casada com o horizonte e
 * mar com brilho especular proporcional à luz dominante.
 *
 * A hora manual é interpretada como hora local de Recife. No modo
 * automático vale o relógio real do aparelho, declarado na HUD; a
 * posição solar usa latitude/longitude aproximadas da cidade e a
 * longitude do fuso do aparelho para converter relógio em hora
 * solar. Não é efeméride de precisão astronômica: é direção de luz,
 * cor e intensidade plausíveis para o lugar, sem inventar medição.
 */

export type DaylightMode = "auto" | number;

export interface DaylightState {
  mode: DaylightMode;
  /** Hora local usada no cálculo (0–24). */
  hour: number;
  label: string;
  sunDirection: THREE.Vector3;
  moonDirection: THREE.Vector3;
  /** Direção da luz dominante (sol de dia, lua à noite). */
  lightDirection: THREE.Vector3;
  sunElevationDeg: number;
  /** 0 = dia pleno, 1 = noite fechada. */
  night: number;
  /** 0–1, pico no amanhecer/entardecer. */
  twilight: number;
  /** 0–1, quanto a iluminação artificial deve estar acesa. */
  artificial: number;
  /**
   * Refino 13: escala da distância de névoa por elevação (1 = dia,
   * ~0,86 no horizonte, 0,72 à noite). Quem manda em fog.near/far a
   * cada frame é o main (chão × vista aérea); ele deve multiplicar
   * os valores dele por esta escala — sem isso a névoa só muda de
   * cor, não de alcance.
   */
  fogScale: number;
}

interface NightEntry {
  ref: WeakRef<THREE.Material>;
  day: number;
  night: number;
  kind: "emissive" | "opacity" | "color" | "uniform";
  dayColor?: THREE.Color;
  nightColor?: THREE.Color;
}

const nightEntries: NightEntry[] = [];
let currentArtificial = 0;

/**
 * Registra material que muda com a noite (luminária, janela, farol,
 * halo). WeakRef evita segurar material de tile já descartado pelo
 * streaming. Aplicar de novo no registro cobre tile que nasce à
 * noite, depois que o ciclo já foi calculado.
 */
export function registerNightMaterial(
  material: THREE.Material,
  options: {
    day?: number;
    night?: number;
    kind?: NightEntry["kind"];
    dayColor?: number;
    nightColor?: number;
  } = {},
): void {
  const entry: NightEntry = {
    ref: new WeakRef(material),
    day: options.day ?? 0,
    night: options.night ?? 1,
    kind: options.kind ?? "emissive",
    dayColor: options.dayColor === undefined
      ? undefined : new THREE.Color(options.dayColor),
    nightColor: options.nightColor === undefined
      ? undefined : new THREE.Color(options.nightColor),
  };
  nightEntries.push(entry);
  applyNightEntry(entry, currentArtificial);
}

function applyNightEntry(entry: NightEntry, artificial: number): boolean {
  const material = entry.ref.deref();
  if (!material) return false;
  // Refino 9: postes/janelas/faróis ganham um reforço contido no
  // auge da noite (emissivo +30%, halo/poça +30% com teto, uniform
  // de janela até 1,25) para a rua ler como iluminada sem lavar a
  // cena — quem sobe de verdade é o piso de luz ambiente/lua da
  // paleta abaixo, não o brilho pontual. Cor (farol/lanterna do
  // tráfego) não é reforçada: já é toneMapped=false.
  const boost = entry.kind === "color"
    ? artificial
    : artificial * (1 + 0.3 * artificial);
  let value = entry.day + (entry.night - entry.day) * boost;
  if (entry.kind === "opacity") value = Math.min(0.30, value); // Refino 18: disco de poste sem estourar
  if (entry.kind === "uniform") value = Math.min(1.25, value);
  if (entry.kind === "uniform") {
    const uniform = (material.userData as {
      nightUniform?: { value: number };
    }).nightUniform;
    if (uniform) uniform.value = value;
  } else if (entry.kind === "emissive") {
    const standard = material as THREE.MeshStandardMaterial;
    if ("emissiveIntensity" in standard) standard.emissiveIntensity = value;
  } else if (entry.kind === "opacity") {
    material.transparent = true;
    material.opacity = value;
    material.visible = value > 0.003;
  }
  if (entry.dayColor && entry.nightColor) {
    const colored = material as THREE.MeshBasicMaterial;
    if ("color" in colored) {
      colored.color.copy(entry.dayColor).lerp(entry.nightColor, artificial);
    }
  }
  return true;
}

export function currentArtificialLight(): number {
  return currentArtificial;
}

export function applyArtificialLight(artificial: number): number {
  currentArtificial = THREE.MathUtils.clamp(artificial, 0, 1);
  let alive = 0;
  for (let i = nightEntries.length - 1; i >= 0; i--) {
    if (applyNightEntry(nightEntries[i], currentArtificial)) alive++;
    else nightEntries.splice(i, 1);
  }
  return alive;
}

const RECIFE_LAT = -8.05;
const RECIFE_LON = -34.90;
const DEG = Math.PI / 180;

function dayOfYear(date: Date): number {
  const start = new Date(date.getFullYear(), 0, 0);
  return Math.floor((date.getTime() - start.getTime()) / 86400000);
}

/**
 * Direção do sol no sistema do mundo: x = leste, z = sul, y = cima.
 * Azimute medido do norte para leste; vetor aponta da terra ao sol.
 */
export function sunDirectionFor(
  date: Date,
  localHour: number,
  manual: boolean,
): { direction: THREE.Vector3; elevationDeg: number } {
  const declination = -23.44 * Math.cos(
    (360 / 365) * (dayOfYear(date) + 10) * DEG,
  );
  // Hora solar: relógio do aparelho corrigido pela diferença entre
  // a longitude de Recife e o meridiano do fuso do aparelho. Na
  // hora manual, o dono escolhe hora de Recife (meridiano -45°).
  const timezoneMeridian = manual
    ? -45
    : -date.getTimezoneOffset() / 4;
  const solarHour = localHour +
    (RECIFE_LON - timezoneMeridian) / 15;
  const hourAngle = 15 * (solarHour - 12) * DEG;
  const lat = RECIFE_LAT * DEG;
  const dec = declination * DEG;
  const sinAlt = Math.sin(lat) * Math.sin(dec) +
    Math.cos(lat) * Math.cos(dec) * Math.cos(hourAngle);
  const altitude = Math.asin(THREE.MathUtils.clamp(sinAlt, -1, 1));
  const azimuth = Math.atan2(
    Math.sin(hourAngle),
    Math.cos(hourAngle) * Math.sin(lat) -
      Math.tan(dec) * Math.cos(lat),
  ) + Math.PI; // do norte, para leste
  const cosAlt = Math.cos(altitude);
  return {
    direction: new THREE.Vector3(
      Math.sin(azimuth) * cosAlt,
      Math.sin(altitude),
      -Math.cos(azimuth) * cosAlt,
    ).normalize(),
    elevationDeg: altitude / DEG,
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function daylightState(
  mode: DaylightMode,
  now = new Date(),
): DaylightState {
  const manual = mode !== "auto";
  const hour = manual
    ? ((mode % 24) + 24) % 24
    : now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;
  const sun = sunDirectionFor(now, hour, manual);
  const elevation = sun.elevationDeg;
  const night = 1 - smoothstep(-7, 4, elevation);
  const twilight = Math.exp(-((elevation + 1.5) ** 2) / 18);
  const artificial = smoothstep(7, -2, elevation);
  // Lua simplificada: oposta ao sol, com altura mínima útil para a
  // sombra noturna não virar luz rasante impossível de ler.
  const moonDirection = sun.direction.clone().multiplyScalar(-1);
  moonDirection.y = Math.max(0.38, moonDirection.y);
  moonDirection.normalize();
  // Refino 13: a direção dominante migra do sol para a lua entre
  // +2° e -10° de elevação, em vez de trocar de uma vez (o corte
  // antigo em night>0,72 fazia a sombra pular de lado no
  // crepúsculo). A migração interpola o azimute, não o vetor:
  // interpolar vetores quase opostos cancela a componente
  // horizontal no meio do caminho e a sombra gira de repente.
  // O piso de altura (~8°) mantém a sombra legível e longe do
  // acne de luz rasante no amanhecer/entardecer; o disco solar
  // no céu segue a direção real (sunDirection), sem piso.
  const moonWeight = smoothstep(2, -10, elevation);
  const sunAzimuth = Math.atan2(sun.direction.x, -sun.direction.z);
  const moonAzimuth = Math.atan2(moonDirection.x, -moonDirection.z);
  // Delta sempre positivo (~180°, lua oposta ao sol): o caminho
  // mais curto trocaria de sinal no meio da janela e o azimute
  // pularia. Girar sempre no sentido crescente do azimute (o
  // mesmo do percurso diário do sol) é contínuo nos dois
  // crepúsculos.
  const azimuthDelta = ((moonAzimuth - sunAzimuth) % (Math.PI * 2) +
    Math.PI * 2) % (Math.PI * 2);
  const azimuth = sunAzimuth + azimuthDelta * moonWeight;
  const lightY = Math.max(0.14, sun.direction.y) *
    (1 - moonWeight) + moonDirection.y * moonWeight;
  const horizontal = Math.sqrt(Math.max(0, 1 - lightY * lightY));
  const lightDirection = new THREE.Vector3(
    Math.sin(azimuth) * horizontal, lightY,
    -Math.cos(azimuth) * horizontal,
  ).normalize();
  const label = elevation > 32 ? "dia"
    : elevation > 10 ? (hour < 12 ? "manhã" : "tarde")
    : elevation > -1 ? (hour < 12 ? "amanhecer" : "entardecer")
    : elevation > -8 ? "crepúsculo"
    : "noite";
  return {
    mode,
    hour,
    label,
    sunDirection: sun.direction,
    moonDirection,
    lightDirection,
    sunElevationDeg: elevation,
    night,
    twilight,
    artificial,
    fogScale: paletteAt(elevation).fogScale,
  };
}

interface PaletteStop {
  elevation: number;
  top: number; mid: number; horizon: number;
  fog: number;
  /** Cor do disco/auréola do sol no céu (segue o sol real). */
  sun: number;
  /** Cor da luz direcional dominante (sol de dia, lua à noite). */
  light: number;
  hemiSky: number; hemiGround: number;
  lightIntensity: number; hemiIntensity: number;
  exposure: number; environment: number;
  fogScale: number;
  /** Escuridão da sombra dinâmica (1 = sombra cheia do meio-dia). */
  shadowIntensity: number;
}

// Refino 9: a noite estava escura demais (avatar quase invisível
// no A56). O piso noturno sobe — lua 0,34→0,62, hemisfério
// 0,16→0,34 com céu/chão mais claros, exposição 0,92→1,02 e
// reflexo ambiente 0,05→0,14 — e o crepúsculo acompanha em menor
// grau. Céu/névoa noturnos clareiam um degrau (azul de lua cheia
// urbana), sem virar entardecer. A parada de -18° abaixo é esse
// piso, intocado no Refino 13.
//
// Refino 13: paradas intermediárias (-12/-3/+4/+20°) e curvas
// monótonas onde a física pede — hemisfério sobe sem o mergulho
// que tinha no nascer do sol (0,38→0,34→0,40), a luz direcional
// no horizonte cai de 1,65 para 1,30 (sol rasante não lava a rua
// de laranja nem estoura a sombra longa) e o reflexo ambiente
// mergulha no crepúsculo (0,13): o PMREM é céu de meio-dia e é
// justamente no amanhecer/entardecer que ele mais destoa. A cor
// da luz (light) desatura no crepúsculo e vira azul de lua,
// enquanto a cor do disco (sun) continua laranja perto do
// horizonte — antes as duas eram a mesma e a rua inteira ficava
// laranja com o sol já posto. Meio-dia (10°/35°) não muda.
const PALETTE: PaletteStop[] = [
  // Refino 37: piso noturno mais legível (oeste da aérea/mapa
  // lia como plano preto vazio, prova local 12) — hemisfério,
  // exposição e névoa sobem contidos, sem virar entardecer e
  // sem inventar geografia.
  { elevation: -18, top: 0x0a1626, mid: 0x182c46, horizon: 0x2c425e,
    fog: 0x24364e, sun: 0xa9c4e8, light: 0xa9c4e8,
    hemiSky: 0x45638e, hemiGround: 0x362a1e,
    lightIntensity: 0.92, hemiIntensity: 0.66, exposure: 1.15,
    environment: 0.22, fogScale: 0.80, shadowIntensity: 0.5 },
  { elevation: -12, top: 0x101f36, mid: 0x273d5e, horizon: 0x584552,
    fog: 0x31425c, sun: 0xd98a63, light: 0xaec6e2,
    hemiSky: 0x4c6a96, hemiGround: 0x382c20,
    lightIntensity: 0.90, hemiIntensity: 0.62, exposure: 1.14,
    environment: 0.135, fogScale: 0.74, shadowIntensity: 0.60 },
  { elevation: -6, top: 0x142440, mid: 0x35496a, horizon: 0x96634e,
    fog: 0x454c60, sun: 0xff9a5c, light: 0xc4a58c,
    hemiSky: 0x4a6288, hemiGround: 0x362a1e,
    lightIntensity: 0.72, hemiIntensity: 0.35, exposure: 1.0,
    environment: 0.13, fogScale: 0.78, shadowIntensity: 0.68 },
  { elevation: -3, top: 0x1d3557, mid: 0x546a86, horizon: 0xc47e58,
    fog: 0x6b5f5e, sun: 0xff9f63, light: 0xe0aa7e,
    hemiSky: 0x5f7ea3, hemiGround: 0x40311f,
    lightIntensity: 0.82, hemiIntensity: 0.36, exposure: 1.005,
    environment: 0.14, fogScale: 0.82, shadowIntensity: 0.78 },
  { elevation: -1.5, top: 0x24466e, mid: 0x49678a, horizon: 0xd98a5e,
    fog: 0x8a7a72, sun: 0xffa468, light: 0xd9a87e,
    hemiSky: 0x6884a8, hemiGround: 0x46382a,
    lightIntensity: 1.02, hemiIntensity: 0.38, exposure: 1.01,
    environment: 0.15, fogScale: 0.84, shadowIntensity: 0.82 },
  { elevation: 0, top: 0x315f92, mid: 0x7d9db8, horizon: 0xf2b27c,
    fog: 0xb8a58e, sun: 0xffb36b, light: 0xffc184,
    hemiSky: 0x7fa3c4, hemiGround: 0x5c4a36,
    lightIntensity: 1.30, hemiIntensity: 0.37, exposure: 1.01,
    environment: 0.17, fogScale: 0.86, shadowIntensity: 0.88 },
  { elevation: 2, top: 0x30679c, mid: 0x7ba6c2, horizon: 0xf0c08a,
    fog: 0xbcae9c, sun: 0xffc07c, light: 0xffc98e,
    hemiSky: 0x87b2d2, hemiGround: 0x60503e,
    lightIntensity: 1.72, hemiIntensity: 0.38, exposure: 1.015,
    environment: 0.20, fogScale: 0.90, shadowIntensity: 0.92 },
  { elevation: 4, top: 0x306da6, mid: 0x7aa8c6, horizon: 0xf0c391,
    fog: 0xc0b49c, sun: 0xffc98a, light: 0xffd09a,
    hemiSky: 0x93bcd8, hemiGround: 0x66553d,
    lightIntensity: 2.15, hemiIntensity: 0.39, exposure: 1.02,
    environment: 0.24, fogScale: 0.93, shadowIntensity: 0.95 },
  { elevation: 10, top: 0x2f74b8, mid: 0x79b4dd, horizon: 0xe8dfc8,
    fog: 0xc4d6da, sun: 0xffe3b0, light: 0xffe3b0,
    hemiSky: 0xa9d2ea, hemiGround: 0x77664e,
    lightIntensity: 2.85, hemiIntensity: 0.40, exposure: 1.03,
    environment: 0.30, fogScale: 1.0, shadowIntensity: 1.0 },
  { elevation: 20, top: 0x2f7ab6, mid: 0x7db6e0, horizon: 0xe9e6d4,
    fog: 0xccdce2, sun: 0xffe9c4, light: 0xffe9c4,
    hemiSky: 0xb2d8ec, hemiGround: 0x807257,
    lightIntensity: 3.18, hemiIntensity: 0.415, exposure: 1.04,
    environment: 0.34, fogScale: 1.0, shadowIntensity: 1.0 },
  { elevation: 35, top: 0x2f7fc4, mid: 0x7fbde4, horizon: 0xe6eef0,
    fog: 0xd3e4ec, sun: 0xfff1d6, light: 0xfff1d6,
    hemiSky: 0xbfe3f2, hemiGround: 0x8a7a63,
    lightIntensity: 3.35, hemiIntensity: 0.42, exposure: 1.04,
    environment: 0.36, fogScale: 1.0, shadowIntensity: 1.0 },
];

type PaletteColors = {
  [K in "top" | "mid" | "horizon" | "fog" | "sun" | "light" |
    "hemiSky" | "hemiGround"]: THREE.Color;
};
interface Palette extends PaletteColors {
  lightIntensity: number; hemiIntensity: number;
  exposure: number; environment: number;
  fogScale: number; shadowIntensity: number;
}

// Cores das paradas pré-convertidas: applyDaylight roda a cada
// 20 s no modo automático e não precisa alocar dezenas de Color.
const PALETTE_COLORS: PaletteColors[] = PALETTE.map((stop) => ({
  top: new THREE.Color(stop.top), mid: new THREE.Color(stop.mid),
  horizon: new THREE.Color(stop.horizon), fog: new THREE.Color(stop.fog),
  sun: new THREE.Color(stop.sun), light: new THREE.Color(stop.light),
  hemiSky: new THREE.Color(stop.hemiSky),
  hemiGround: new THREE.Color(stop.hemiGround),
}));
const paletteScratch: Palette = {
  top: new THREE.Color(), mid: new THREE.Color(),
  horizon: new THREE.Color(), fog: new THREE.Color(),
  sun: new THREE.Color(), light: new THREE.Color(),
  hemiSky: new THREE.Color(), hemiGround: new THREE.Color(),
  lightIntensity: 0, hemiIntensity: 0, exposure: 0, environment: 0,
  fogScale: 1, shadowIntensity: 1,
};

/**
 * Paleta na elevação dada, interpolada com smoothstep entre
 * paradas (derivada zero nas paradas: sem quina de exposição/
 * intensidade ao cruzar uma parada, que a interpolação linear
 * antiga desenhava no amanhecer). Retorna um objeto reaproveitado:
 * copiar o que for guardar.
 */
function paletteAt(elevation: number): Palette {
  let a = PALETTE[0];
  let b = PALETTE[PALETTE.length - 1];
  let ai = 0;
  let bi = PALETTE.length - 1;
  let t = elevation <= a.elevation ? 0 : 1;
  if (elevation > a.elevation && elevation < b.elevation) {
    for (let i = 1; i < PALETTE.length; i++) {
      if (elevation > PALETTE[i].elevation) continue;
      ai = i - 1; bi = i; a = PALETTE[ai]; b = PALETTE[bi];
      const raw = (elevation - a.elevation) / (b.elevation - a.elevation);
      t = raw * raw * (3 - 2 * raw);
      break;
    }
  } else if (elevation <= a.elevation) {
    b = a; bi = ai;
  } else {
    a = b; ai = bi;
  }
  const ca = PALETTE_COLORS[ai];
  const cb = PALETTE_COLORS[bi];
  const out = paletteScratch;
  out.top.copy(ca.top).lerp(cb.top, t);
  out.mid.copy(ca.mid).lerp(cb.mid, t);
  out.horizon.copy(ca.horizon).lerp(cb.horizon, t);
  out.fog.copy(ca.fog).lerp(cb.fog, t);
  out.sun.copy(ca.sun).lerp(cb.sun, t);
  out.light.copy(ca.light).lerp(cb.light, t);
  out.hemiSky.copy(ca.hemiSky).lerp(cb.hemiSky, t);
  out.hemiGround.copy(ca.hemiGround).lerp(cb.hemiGround, t);
  const mix = (x: number, y: number): number => x + (y - x) * t;
  out.lightIntensity = mix(a.lightIntensity, b.lightIntensity);
  out.hemiIntensity = mix(a.hemiIntensity, b.hemiIntensity);
  out.exposure = mix(a.exposure, b.exposure);
  out.environment = mix(a.environment, b.environment);
  out.fogScale = mix(a.fogScale, b.fogScale);
  out.shadowIntensity = mix(a.shadowIntensity, b.shadowIntensity);
  return out;
}

// Azimute do sol assado no PMREM do main (SUN_DIRECTION inicial
// (0,62; 1,02; -0,30) antes do primeiro refreshDaylight). Girar o
// environment por (azimute da luz - este) faz o brilho refletido
// acompanhar sol/lua em vez de ficar pregado na manhã. Se o main
// mudar a direção inicial, este valor muda junto.
const BAKED_ENV_AZIMUTH = Math.atan2(0.62, 0.30);

export interface DaylightTargets {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  sky: THREE.Mesh;
  sun: THREE.DirectionalLight;
  hemisphere: THREE.HemisphereLight;
}

// Mar e disco distante são meshes únicos e persistentes: cachear
// em vez de varrer a cena inteira (tiles de streaming inclusos) a
// cada refresh. A ancestralidade é conferida antes de reusar.
const sceneMeshCache = new WeakMap<THREE.Scene, {
  ocean?: THREE.Mesh; distant?: THREE.Mesh;
}>();

function inScene(scene: THREE.Scene, object?: THREE.Mesh): boolean {
  let node: THREE.Object3D | null = object ?? null;
  while (node) {
    if (node === scene) return true;
    node = node.parent;
  }
  return false;
}

const scratchColor = new THREE.Color();
const scratchColor2 = new THREE.Color();

/** Aplica o estado a céu, luz, névoa, mar e disco distante. */
export function applyDaylight(
  state: DaylightState,
  targets: DaylightTargets,
): void {
  const palette = paletteAt(state.sunElevationDeg);
  const { renderer, scene, sky, sun, hemisphere } = targets;
  renderer.toneMappingExposure = palette.exposure;
  scene.environmentIntensity = palette.environment;
  // Reflexo ambiente acompanha o azimute da luz dominante (o PMREM
  // em si é céu diurno; a intensidade da paleta o contém à noite e
  // no crepúsculo, o giro só reposiciona o brilho).
  const lightAzimuth = Math.atan2(
    state.lightDirection.x, -state.lightDirection.z);
  scene.environmentRotation.set(0, lightAzimuth - BAKED_ENV_AZIMUTH, 0);
  // Névoa casada com o horizonte do céu: a cor da parada puxa para
  // a cor do horizonte, mais no crepúsculo (haze quente). Sem isso
  // o fundo distante desbotava para um cinza que não existia no
  // céu logo acima dele — costura visível na orla/estuário.
  const fogColor = scratchColor.copy(palette.fog)
    .lerp(palette.horizon, 0.18 + 0.18 * state.twilight);
  if (scene.background instanceof THREE.Color) {
    scene.background.copy(fogColor);
  } else {
    scene.background = fogColor.clone();
  }
  if (scene.fog instanceof THREE.Fog) scene.fog.color.copy(fogColor);

  sun.color.copy(palette.light);
  // Mergulho contido na troca sol→lua (elevação +2° a -10°): a
  // sombra gira de lado nessa janela e lê melhor fraca, com a
  // iluminação artificial já acesa carregando a rua, do que
  // varrendo o chão em força cheia.
  const crossover = smoothstep(2, -10, state.sunElevationDeg);
  const effectiveIntensity = palette.lightIntensity *
    (1 - 0.45 * Math.sin(Math.PI * crossover));
  sun.intensity = effectiveIntensity;
  // Sombra contida fora do dia pleno: lua/crepúsculo não desenham
  // mancha preta no chão (shadow.intensity) e o raio maior amacia
  // a borda da sombra longa no PCF do celular (PCFSoft do desktop
  // ignora radius). Bias/normalBias seguem no main, por frame.
  sun.shadow.intensity = palette.shadowIntensity;
  sun.shadow.radius = 2 + (1 - palette.shadowIntensity) * 2.2;
  hemisphere.color.copy(palette.hemiSky);
  hemisphere.groundColor.copy(palette.hemiGround);
  hemisphere.intensity = palette.hemiIntensity;

  const skyUniforms = (sky.material as THREE.ShaderMaterial).uniforms;
  const setColor = (name: string, color: THREE.Color): void => {
    const uniform = skyUniforms[name];
    if (uniform?.value instanceof THREE.Color) uniform.value.copy(color);
  };
  setColor("topColor", palette.top);
  setColor("midColor", palette.mid);
  setColor("horizonColor", palette.horizon);
  // Disco/auréola desbotam com o sol abaixo do horizonte (rescaldo
  // contido), mas nascem cheios no horizonte.
  const sunGlow = THREE.MathUtils.clamp(
    (state.sunElevationDeg + 8) / 8, 0.2, 1);
  setColor("sunColor",
    scratchColor2.copy(palette.sun).multiplyScalar(sunGlow));
  if (skyUniforms.sunDirection) {
    skyUniforms.sunDirection.value.copy(state.sunDirection);
  }
  if (skyUniforms.moonDirection) {
    skyUniforms.moonDirection.value.copy(state.moonDirection);
  }
  if (skyUniforms.nightFactor) skyUniforms.nightFactor.value = state.night;
  if (skyUniforms.twilightFactor) {
    skyUniforms.twilightFactor.value = state.twilight;
  }

  let cached = sceneMeshCache.get(scene);
  if (!cached || !inScene(scene, cached.ocean) ||
      !inScene(scene, cached.distant)) {
    cached = {};
    scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      if (object.name === "ocean") cached!.ocean = object;
      else if (object.name === "distant-ground") cached!.distant = object;
    });
    sceneMeshCache.set(scene, cached);
  }
  const ocean = cached.ocean;
  if (ocean) {
    const u = (ocean.material as THREE.ShaderMaterial).uniforms;
    if (u) {
      if (u.uSun) u.uSun.value.copy(state.lightDirection);
      if (u.uNight) u.uNight.value = state.night;
      if (u.uTwilight) u.uTwilight.value = state.twilight;
      if (u.uFogColor) u.uFogColor.value.copy(fogColor);
      // Caminho de brilho proporcional à luz dominante: meio-dia
      // cheio, crepúsculo contido, luar discreto. Antes o mar
      // especulava com a cor cheia também à noite (fator 0,95 do
      // shader) e lia como glitter sobre água escura.
      if (u.uSunColor) {
        const specScale = 0.25 + 0.75 *
          THREE.MathUtils.clamp(effectiveIntensity / 3.35, 0, 1);
        u.uSunColor.value.copy(palette.light)
          .multiplyScalar(specScale);
      }
      // Reflexo de céu na água puxa para o horizonte quente no
      // crepúsculo, em vez de ficar no azul do meio do céu.
      if (u.uSkyColor) {
        u.uSkyColor.value.copy(palette.mid)
          .lerp(palette.horizon, state.twilight * 0.55);
      }
    }
  }
  const distant = cached.distant;
  if (distant) {
    const u = (distant.material as THREE.ShaderMaterial).uniforms;
    if (u) {
      // Refino 51: disco distante nunca desbota p/ névoa clara
      // (placa branca ao sul no A56) — teto escuro de estuário.
      if (u.uHaze) u.uHaze.value.copy(fogColor)
        .lerp(scratchColor2.setHex(0x24382f), 0.82);
      if (u.uLand) {
        u.uLand.value.setHex(0x4e5f4c)
          .lerp(fogColor, 0.25 + state.night * 0.55)
          // Rescaldo quente contido sobre a terra distante.
          .lerp(palette.horizon, state.twilight * 0.15);
      }
    }
  }

  applyArtificialLight(state.artificial);
}

/** Janela acesa via uniform uNight injetado por onBeforeCompile. */
export function registerNightUniform(material: THREE.Material): void {
  registerNightMaterial(material, { kind: "uniform", day: 0, night: 1 });
}

/**
 * Refino 16 (P0): sonda da paleta p/ auditoria de continuidade —
 * intensidade/exposição/hemisfério por elevação, sem aplicar nada.
 * O salto dia→noite provado no preview vinha do refresh a cada
 * 20 s + troca manual instantânea + trechos íngremes da paleta;
 * a sonda mede o degrau máximo por grau de elevação.
 */
export function daylightPaletteProbe(elevation: number): {
  lightIntensity: number; hemiIntensity: number; exposure: number;
  environment: number; fogScale: number;
} {
  const p = paletteAt(elevation);
  return {
    lightIntensity: p.lightIntensity,
    hemiIntensity: p.hemiIntensity,
    exposure: p.exposure,
    environment: p.environment,
    fogScale: p.fogScale,
  };
}
