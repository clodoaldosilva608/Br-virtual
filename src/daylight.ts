import * as THREE from "three";

/**
 * Refino 7 — ciclo de luz coerente com Recife/Olinda.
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
  if (entry.kind === "opacity") value = Math.min(0.45, value);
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
    lightDirection: night > 0.72 ? moonDirection : sun.direction,
    sunElevationDeg: elevation,
    night,
    twilight,
    artificial,
  };
}

interface PaletteStop {
  elevation: number;
  top: number; mid: number; horizon: number;
  fog: number; sun: number; hemiSky: number; hemiGround: number;
  sunIntensity: number; hemiIntensity: number;
  exposure: number; environment: number;
}

// Refino 9: a noite estava escura demais (avatar quase invisível
// no A56). O piso noturno sobe — lua 0,34→0,62, hemisfério
// 0,16→0,34 com céu/chão mais claros, exposição 0,92→1,02 e
// reflexo ambiente 0,05→0,14 — e o crepúsculo acompanha em menor
// grau. Os stops de dia (0/10/35°) não mudam: nada de lavar o dia
// para compensar a noite. Céu/névoa noturnos clareiam um degrau
// (azul de lua cheia urbana), sem virar entardecer.
const PALETTE: PaletteStop[] = [
  { elevation: -18, top: 0x081120, mid: 0x12233a, horizon: 0x22344c,
    fog: 0x1a2a3f, sun: 0xa9c4e8, hemiSky: 0x35507a, hemiGround: 0x2a2118,
    sunIntensity: 0.62, hemiIntensity: 0.34, exposure: 1.02, environment: 0.14 },
  { elevation: -6, top: 0x142440, mid: 0x35496a, horizon: 0x96634e,
    fog: 0x454c60, sun: 0xff9a5c, hemiSky: 0x4a6288, hemiGround: 0x362a1e,
    sunIntensity: 0.80, hemiIntensity: 0.38, exposure: 1.0, environment: 0.16 },
  { elevation: 0, top: 0x315f92, mid: 0x7d9db8, horizon: 0xf2b27c,
    fog: 0xb8a58e, sun: 0xffb36b, hemiSky: 0x7fa3c4, hemiGround: 0x5c4a36,
    sunIntensity: 1.65, hemiIntensity: 0.34, exposure: 1.0, environment: 0.18 },
  { elevation: 10, top: 0x2f74b8, mid: 0x79b4dd, horizon: 0xe8dfc8,
    fog: 0xc4d6da, sun: 0xffe3b0, hemiSky: 0xa9d2ea, hemiGround: 0x77664e,
    sunIntensity: 2.85, hemiIntensity: 0.40, exposure: 1.03, environment: 0.30 },
  { elevation: 35, top: 0x2f7fc4, mid: 0x7fbde4, horizon: 0xe6eef0,
    fog: 0xd3e4ec, sun: 0xfff1d6, hemiSky: 0xbfe3f2, hemiGround: 0x8a7a63,
    sunIntensity: 3.35, hemiIntensity: 0.42, exposure: 1.04, environment: 0.36 },
];

function paletteAt(elevation: number): PaletteStop {
  if (elevation <= PALETTE[0].elevation) return PALETTE[0];
  for (let i = 1; i < PALETTE.length; i++) {
    const b = PALETTE[i];
    if (elevation > b.elevation) continue;
    const a = PALETTE[i - 1];
    const t = (elevation - a.elevation) / (b.elevation - a.elevation);
    const mixColor = (x: number, y: number): number =>
      new THREE.Color(x).lerp(new THREE.Color(y), t).getHex();
    const mix = (x: number, y: number): number => x + (y - x) * t;
    return {
      elevation,
      top: mixColor(a.top, b.top), mid: mixColor(a.mid, b.mid),
      horizon: mixColor(a.horizon, b.horizon), fog: mixColor(a.fog, b.fog),
      sun: mixColor(a.sun, b.sun), hemiSky: mixColor(a.hemiSky, b.hemiSky),
      hemiGround: mixColor(a.hemiGround, b.hemiGround),
      sunIntensity: mix(a.sunIntensity, b.sunIntensity),
      hemiIntensity: mix(a.hemiIntensity, b.hemiIntensity),
      exposure: mix(a.exposure, b.exposure),
      environment: mix(a.environment, b.environment),
    };
  }
  return PALETTE[PALETTE.length - 1];
}

export interface DaylightTargets {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  sky: THREE.Mesh;
  sun: THREE.DirectionalLight;
  hemisphere: THREE.HemisphereLight;
}

/** Aplica o estado a céu, luz, névoa, mar e disco distante. */
export function applyDaylight(
  state: DaylightState,
  targets: DaylightTargets,
): void {
  const palette = paletteAt(state.sunElevationDeg);
  const { renderer, scene, sky, sun, hemisphere } = targets;
  renderer.toneMappingExposure = palette.exposure;
  scene.background = new THREE.Color(palette.fog);
  scene.environmentIntensity = palette.environment;
  if (scene.fog instanceof THREE.Fog) scene.fog.color.setHex(palette.fog);

  sun.color.setHex(palette.sun);
  sun.intensity = palette.sunIntensity;
  hemisphere.color.setHex(palette.hemiSky);
  hemisphere.groundColor.setHex(palette.hemiGround);
  hemisphere.intensity = palette.hemiIntensity;

  const skyUniforms = (sky.material as THREE.ShaderMaterial).uniforms;
  const setColor = (name: string, hex: number): void => {
    const uniform = skyUniforms[name];
    if (uniform?.value instanceof THREE.Color) uniform.value.setHex(hex);
  };
  setColor("topColor", palette.top);
  setColor("midColor", palette.mid);
  setColor("horizonColor", palette.horizon);
  setColor("sunColor", palette.sun);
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

  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const material = object.material as THREE.ShaderMaterial;
    if (!material?.uniforms) return;
    if (object.name === "ocean") {
      const u = material.uniforms;
      if (u.uSun) u.uSun.value.copy(state.lightDirection);
      if (u.uNight) u.uNight.value = state.night;
      if (u.uTwilight) u.uTwilight.value = state.twilight;
      if (u.uFogColor) u.uFogColor.value.setHex(palette.fog);
      if (u.uSunColor) u.uSunColor.value.setHex(palette.sun);
      if (u.uSkyColor) u.uSkyColor.value.setHex(palette.mid);
    } else if (object.name === "distant-ground") {
      const u = material.uniforms;
      if (u.uHaze) u.uHaze.value.setHex(palette.fog);
      if (u.uLand) {
        u.uLand.value.setHex(0x4e5f4c)
          .lerp(new THREE.Color(palette.fog), 0.25 + state.night * 0.55);
      }
    }
  });

  applyArtificialLight(state.artificial);
}

/** Janela acesa via uniform uNight injetado por onBeforeCompile. */
export function registerNightUniform(material: THREE.Material): void {
  registerNightMaterial(material, { kind: "uniform", day: 0, night: 1 });
}
