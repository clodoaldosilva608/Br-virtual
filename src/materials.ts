import * as THREE from "three";

/**
 * Refino 5 — mapas PBR baratos derivados do canvas procedural.
 *
 * Antes o mesmo desenho colorido servia de bump E de roughnessMap:
 * junta escura virava "lisa" e pedra clara virava "áspera", o
 * inverso do material real, e o brilho do sol lia como plástico.
 * Aqui roughness e normal nascem da luminância em meia resolução
 * (512 p/ canvas 1024, 256 p/ 512): custo de GPU declarado em
 * tools/refino5_audit.py, 0 draw call novo, sem asset externo.
 *
 * Refino 13 — variação multi-escala sem textura nova (mesmos
 * tamanhos, 0 byte de GPU a mais, 0 draw novo):
 * - a luminância passa por um esticamento suave de percentis
 *   (5–95%): textura de contraste baixo (reboco quase branco,
 *   areia, folhagem) usa a faixa de roughness inteira em vez de
 *   ficar toda no meio da faixa, que lia como chapado;
 * - um borrão largo com wrap (escala ~1/16 do tile) entra no
 *   roughness e na altura do normal: mancha de umidade/desgaste e
 *   ondulação larga (reboco ondulado, areia/lama assentada, copa
 *   com volume) quebram a repetição do tile sem custo por frame;
 * - saturação escura ganha um brilho úmido contido (folha, lama,
 *   madeira envernizada refletem um pouco mais onde a cor é densa
 *   e escura), sem transformar reboco/areia em espelho.
 * Tudo é calculado uma vez no boot, nas texturas em cache.
 */
export interface PbrOptions {
  /** Faixa de roughness: escuro (junta/umidade) -> claro (topo gasto). */
  roughDark: number;
  roughLight: number;
  /** Força do normal derivado (0 = sem normalMap). */
  normalStrength?: number;
  /**
   * Amplitude da variação multi-escala do Refino 13 (0 = só a
   * luminância fina, como no Refino 5; 1 = padrão; até ~1,5 em
   * superfície naturalmente manchada, ex.: lama/mangue).
   */
  variation?: number;
  /**
   * Brilho úmido onde a cor é saturada e escura (0–1, padrão
   * 0,55). Alto em folhagem/lama, baixo em reboco/areia seca.
   */
  wetSheen?: number;
}

export interface PbrMaps {
  rough: THREE.CanvasTexture;
  normal?: THREE.CanvasTexture;
}

/**
 * Presets por superfície para os chamadores ligarem quando
 * editarem os próprios materiais (streets/buildings/main). Os
 * valores partem das faixas já usadas hoje nesses lugares; o que
 * muda é variation/wetSheen declarados por material. Enquanto um
 * chamador não adota o preset, ele recebe o padrão (variation 1,
 * wetSheen 0,55) sobre a faixa que já passava.
 */
export const PBR_PRESETS = {
  /** Reboco/parede pintada (hoje: stucco em buildings.ts). */
  reboco: {
    roughDark: 0.72, roughLight: 0.97, normalStrength: 1.2,
    variation: 0.9, wetSheen: 0.25,
  },
  /** Copa/coqueiro/mangue (hoje: leaf em streets.ts, sem normal). */
  folhagem: {
    roughDark: 0.74, roughLight: 0.97, normalStrength: 0.7,
    variation: 1.1, wetSheen: 0.8,
  },
  /** Areia seca de praia/terra (hoje: grain/path). */
  areia: {
    roughDark: 0.80, roughLight: 0.99, normalStrength: 0.9,
    variation: 1.0, wetSheen: 0.15,
  },
  /** Lama de estuário/mangue: escura, manchada, com brilho úmido. */
  lama: {
    roughDark: 0.38, roughLight: 0.78, normalStrength: 0.8,
    variation: 1.3, wetSheen: 1.0,
  },
  /**
   * Água de área (rio/estuário): roughnessMap derivado do grain
   * com roughness escalar 1 no material, para o brilho variar com
   * a ondulação em vez de ser um 0,32 chapado.
   */
  agua: {
    roughDark: 0.08, roughLight: 0.30, normalStrength: 0.5,
    variation: 0.8, wetSheen: 0,
  },
  // Refino 16: presets restantes adotados nos chamadores que
  // ainda passavam faixa solta (telha/esquadria/terreno/vias) —
  // mesma faixa de roughness, variação multi-escala declarada,
  // 0 byte de GPU e 0 draw a mais.
  telha: {
    roughDark: 0.62, roughLight: 0.94, normalStrength: 2.4,
    variation: 1.15, wetSheen: 0.35,
  },
  esquadria: {
    roughDark: 0.48, roughLight: 0.82, normalStrength: 1.0,
    variation: 0.7, wetSheen: 0.45,
  },
  terreno: {
    roughDark: 0.78, roughLight: 0.99, normalStrength: 0.9,
    variation: 1.25, wetSheen: 0.3,
  },
  paralelepipedo: {
    roughDark: 0.58, roughLight: 0.92, normalStrength: 2.6,
    variation: 1.0, wetSheen: 0.5,
  },
  asfalto: {
    roughDark: 0.74, roughLight: 0.97, normalStrength: 1.1,
    variation: 1.2, wetSheen: 0.35,
  },
  calcada: {
    roughDark: 0.70, roughLight: 0.96, normalStrength: 1.7,
    variation: 1.1, wetSheen: 0.3,
  },
} satisfies Record<string, PbrOptions>;

/**
 * Bytes de GPU estimados dos mapas derivados de um canvas
 * quadrado: RGBA8 em meia resolução + cadeia de mipmaps (×4/3).
 * É a conta do relatório do Refino 13 — o Refino 13 não muda
 * tamanho nenhum, então o delta é 0; a função existe para a
 * auditoria conferir sem re-derivar a fórmula.
 */
export function pbrDerivedBytes(
  canvasSize: number,
  withNormal: boolean,
): number {
  const size = Math.max(64, Math.floor(canvasSize / 2));
  const oneMap = size * size * 4 * (4 / 3);
  return Math.round(oneMap * (withNormal ? 2 : 1));
}

const coarse = (): boolean =>
  typeof window !== "undefined" &&
  window.matchMedia("(pointer: coarse)").matches;

/**
 * Borrão de caixa separável com wrap (tile sem costura), raio em
 * pixels do mapa derivado. O(n) por passe com soma deslizante:
 * a escala larga custa o mesmo que a fina, uma vez no boot.
 */
function boxBlurWrap(src: Float32Array, size: number, radius: number):
  Float32Array {
  const tmp = new Float32Array(size * size);
  const out = new Float32Array(size * size);
  const span = radius * 2 + 1;
  // Índices com wrap sem operador % no loop quente (boot no A56).
  const wrap = (v: number): number =>
    v < 0 ? v + size : v >= size ? v - size : v;
  for (let y = 0; y < size; y++) {
    const row = y * size;
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += src[row + wrap(k)];
    for (let x = 0; x < size; x++) {
      tmp[row + x] = sum / span;
      sum += src[row + wrap(x + radius + 1)] - src[row + wrap(x - radius)];
    }
  }
  for (let x = 0; x < size; x++) {
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += tmp[wrap(k) * size + x];
    for (let y = 0; y < size; y++) {
      out[y * size + x] = sum / span;
      sum += tmp[wrap(y + radius + 1) * size + x] -
        tmp[wrap(y - radius) * size + x];
    }
  }
  return out;
}

export function derivePbr(canvas: HTMLCanvasElement, opts: PbrOptions): PbrMaps {
  const size = Math.max(64, Math.floor(canvas.width / 2));
  const small = document.createElement("canvas");
  small.width = small.height = size;
  const sctx = small.getContext("2d", { willReadFrequently: true })!;
  sctx.drawImage(canvas, 0, 0, size, size);
  const src = sctx.getImageData(0, 0, size, size).data;
  const count = size * size;
  const lum = new Float32Array(count);
  const sat = new Float32Array(count);
  const histogram = new Uint32Array(256);
  let lumSum = 0;
  for (let i = 0; i < count; i++) {
    const r = src[i * 4] / 255;
    const g = src[i * 4 + 1] / 255;
    const b = src[i * 4 + 2] / 255;
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    lum[i] = l;
    lumSum += l;
    const max = Math.max(r, g, b);
    sat[i] = max > 0 ? (max - Math.min(r, g, b)) / max : 0;
    histogram[Math.min(255, Math.floor(l * 256))]++;
  }
  const lumMean = lumSum / count;
  // Percentis 5/95 da luminância: esticar só o miolo da
  // distribuição, sem deixar meia dúzia de pixels extremos
  // (junta preta, brilho branco) achatar o resto.
  const percentile = (fraction: number): number => {
    const target = count * fraction;
    let seen = 0;
    for (let bin = 0; bin < 256; bin++) {
      seen += histogram[bin];
      if (seen >= target) return bin / 255;
    }
    return 1;
  };
  const p05 = percentile(0.05);
  const p95 = percentile(0.95);
  const stretchable = p95 - p05 > 0.08;
  const variation = THREE.MathUtils.clamp(opts.variation ?? 1, 0, 1.5);
  const wetSheen = THREE.MathUtils.clamp(opts.wetSheen ?? 0.55, 0, 1);
  // Escala larga: raio ~1/32 do mapa (borrão ~1/16 do tile).
  const coarseLum = variation > 0
    ? boxBlurWrap(lum, size, Math.max(2, size >> 5))
    : lum;

  const roughCanvas = document.createElement("canvas");
  roughCanvas.width = roughCanvas.height = size;
  const rctx = roughCanvas.getContext("2d")!;
  const roughImg = rctx.createImageData(size, size);
  for (let i = 0; i < count; i++) {
    // Junta/umidade (escuro) segura água e brilha menos difuso mas
    // reflete mais especular: roughness menor. Topo gasto e poeira
    // (claro) espalham: roughness maior.
    const stretched = stretchable
      ? Math.min(1, Math.max(0, (lum[i] - p05) / (p95 - p05)))
      : lum[i];
    const fine = lum[i] * 0.45 + stretched * 0.55;
    // Mancha larga normalizada em torno da média: trecho úmido/
    // gasto do tile inteiro puxa o roughness junto, em vez de o
    // tile repetir o mesmo valor médio a cada repetição.
    const patch = Math.min(1, Math.max(0,
      0.5 + (coarseLum[i] - lumMean) * 2.2));
    const field = fine * (1 - 0.28 * variation) +
      patch * 0.28 * variation;
    let rough = opts.roughDark +
      (opts.roughLight - opts.roughDark) * field;
    // Brilho úmido contido: cor densa e escura (folha, lama,
    // madeira) reflete um pouco mais; reboco/areia, quase nada.
    rough -= wetSheen * 0.16 * sat[i] * (1 - fine);
    const v = Math.round(255 * Math.min(1, Math.max(0, rough)));
    const o = i * 4;
    roughImg.data[o] = v;
    roughImg.data[o + 1] = v;
    roughImg.data[o + 2] = v;
    roughImg.data[o + 3] = 255;
  }
  rctx.putImageData(roughImg, 0, 0);
  const rough = new THREE.CanvasTexture(roughCanvas);
  rough.wrapS = rough.wrapT = THREE.RepeatWrapping;
  // Mesma anisotropia do map (4 no celular, 8 no desktop): com
  // 2/4 o roughness/normal borravam antes do map no ângulo
  // rasante da rua e a superfície voltava a ler chapada ao longe.
  // Os mapas são meia resolução, então a banda extra é menor que
  // a do próprio map.
  rough.anisotropy = coarse() ? 4 : 8;

  let normal: THREE.CanvasTexture | undefined;
  const strength = opts.normalStrength ?? 0;
  if (strength > 0) {
    // Altura multi-escala: detalhe fino (junta, grão, folha) +
    // ondulação larga do borrão. O fator 0,85 compensa a soma
    // para a força efetiva ficar perto da já aprovada por
    // superfície (cobble 2,6, telha 2,4, reboco 1,2...).
    const height = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      height[i] = (lum[i] * 0.75 +
        coarseLum[i] * 0.65 * variation) * 0.85;
    }
    const nCanvas = document.createElement("canvas");
    nCanvas.width = nCanvas.height = size;
    const nctx = nCanvas.getContext("2d")!;
    const img = nctx.createImageData(size, size);
    // Sobel com wrap (tile sem costura); interior sem wrap nem
    // closure por pixel, bordas pelo caminho geral.
    const writeNormal = (i: number, dx: number, dy: number): void => {
      const nx = -dx * strength;
      const ny = dy * strength; // canvas y p/ baixo, UV v p/ cima
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      const o = i * 4;
      img.data[o] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      img.data[o + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      img.data[o + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      img.data[o + 3] = 255;
    };
    for (let y = 0; y < size; y++) {
      const yUp = (y === 0 ? size - 1 : y - 1) * size;
      const yMid = y * size;
      const yDown = (y === size - 1 ? 0 : y + 1) * size;
      for (let x = 0; x < size; x++) {
        const xL = x === 0 ? size - 1 : x - 1;
        const xR = x === size - 1 ? 0 : x + 1;
        const dx = (height[yUp + xR] + 2 * height[yMid + xR] +
            height[yDown + xR]) -
          (height[yUp + xL] + 2 * height[yMid + xL] +
            height[yDown + xL]);
        const dy = (height[yDown + xL] + 2 * height[yDown + x] +
            height[yDown + xR]) -
          (height[yUp + xL] + 2 * height[yUp + x] + height[yUp + xR]);
        writeNormal(yMid + x, dx, dy);
      }
    }
    nctx.putImageData(img, 0, 0);
    normal = new THREE.CanvasTexture(nCanvas);
    normal.wrapS = normal.wrapT = THREE.RepeatWrapping;
    normal.anisotropy = coarse() ? 4 : 8;
  }
  return { rough, normal };
}
