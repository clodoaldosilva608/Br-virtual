/**
 * Refino 6 — som ambiente procedural livre; Refino 13 — tráfego
 * por proximidade/velocidade.
 *
 * Nenhum arquivo de áudio de terceiros: mar, vento, rua, pássaros,
 * passos, motor e a passagem de carros próximos são síntese
 * WebAudio gerada no aparelho. O contexto só nasce/resume após
 * gesto explícito no botão Som do painel.
 *
 * Refino 20: murmúrio de pedestres ganha pan do aglomerado e
 * abafamento pela distância do pedestre mais próximo (perto =
 * banda de voz aberta, longe = presença abafada), sempre
 * síntese sem voz inteligível e sem nó novo além do panner.
 *
 * Refino 13: até 3 vozes de passagem (ruído filtrado + pan +
 * Doppler contido) alimentadas pelo snapshot de life.ts
 * (`audioSnapshot`), murmúrio de pedestres próximos sem voz
 * inteligível, motor com faixas de marcha e vento em rajadas.
 * Sem `trafficVoices` no estado, o fundo de rua volta ao nível
 * médio de antes (compatível com o chamador atual).
 */

export interface TrafficVoiceState {
  distance: number;
  speed: number;
  /** + aproximando do ouvinte, - afastando. */
  radialSpeed: number;
  /** -1 esquerda, +1 direita. */
  pan: number;
}

export interface AmbienceState {
  mode: "andar" | "carro" | "voar";
  playerSpeed: number;
  grounded: boolean;
  carSpeed: number;
  /** 0 = interior/oeste, 1 = junto à orla. */
  seaProximity: number;
  /** 0 = rua calma, 1 = avenida movimentada. */
  streetActivity: number;
  hour: number;
  /**
   * Carros próximos (life.audioSnapshot). Opcional: sem isto,
   * só o fundo distante de rua toca, como antes do Refino 13.
   */
  trafficVoices?: readonly TrafficVoiceState[];
  /** 0..1, pedestres perto do ouvinte (life.audioSnapshot). */
  pedestrianLevel?: number;
  /** Pan -1..1 do aglomerado de pedestres (Refino 20). */
  pedestrianPan?: number;
  /** Distância (m) do pedestre mais próximo (Refino 20). */
  nearestPedestrian?: number;
  /** Seta do carro do jogador, se o chamador souber (-1/0/1). */
  turnSignal?: -1 | 0 | 1;
  /**
   * Refino 15: dentro de interior público detalhado — rua/mar/
   * vento recuam, murmúrio contido de recepção/espera e chamada
   * de senha suave ocasional assumem. Síntese, sem voz inteligível.
   */
  interior?: boolean;
  /**
   * Refino 16: junto à orla/rio/mangue pela superfície física
   * (areia/água/lama) — espuma/margem assumem mesmo fora do
   * eixo leste onde seaProximity (por x) não ouve mar.
   */
  shoreProximity?: number;
  /** 0..1, vento exposto (altura/torre/vista aérea), contido. */
  windExposure?: number;
  /** Refino 28: chuva simulada 0..1 (síntese, não observação). */
  rainLevel?: number;
  /** Refino 28: vento simulado 0..1 além da exposição local. */
  windLevel?: number;
  /** Refino 28: chuva no telhado/teto do carro 0..1. */
  roofRainLevel?: number;
  /** Refino 28: dentro do carro, chuva abafada pelo vidro/teto. */
  carInterior?: boolean;
  /**
   * Refino 59: bloco de frevo perto (0..1 pela distância).
   * Metais/percussão sintetizados, frase original; só toca com
   * o Som ligado pelo gesto do jogador, como todo o resto.
   */
  frevoLevel?: number;
  /** Pan -1..1 do bloco em relação ao ouvinte. */
  frevoPan?: number;
}

export interface Ambience {
  toggle: () => Promise<boolean>;
  setVolume: (value: number) => void;
  update: (dt: number, state: AmbienceState) => void;
  readonly enabled: boolean;
  readonly nodeCount: number;
}

const clamp01 = (value: number): number =>
  Math.max(0, Math.min(1, value));
const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

interface PassByVoice {
  source: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  panner: StereoPannerNode;
}

export function createAmbience(): Ambience {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let seaGain: GainNode | null = null;
  let windGain: GainNode | null = null;
  let rainGain: GainNode | null = null;
  let rainFilter: BiquadFilterNode | null = null;
  let roofGain: GainNode | null = null;
  let roofFilter: BiquadFilterNode | null = null;
  let streetGain: GainNode | null = null;
  let murmurGain: GainNode | null = null;
  let murmurFilter: BiquadFilterNode | null = null;
  let murmurPanner: StereoPannerNode | null = null;
  let engineGain: GainNode | null = null;
  let engineOsc: OscillatorNode | null = null;
  let engineOsc2: OscillatorNode | null = null;
  let engineFilter: BiquadFilterNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  const passBy: PassByVoice[] = [];
  let enabled = false;
  let volume = 0.35;
  let stepDistance = 0;
  let stepSide = 1;
  let birdTimer = 4;
  let gustTimer = 0;
  let gustLevel = 1;
  let clickTimer = 0;
  let chimeTimer = 14;
  // Refino 59: sequenciador do bloco de frevo (colcheias).
  let frevoStep = 0;
  let frevoTimer = 0;
  let nodeCount = 0;

  const makeNoiseBuffer = (context: AudioContext): AudioBuffer => {
    const seconds = 2;
    const buffer = context.createBuffer(
      1, context.sampleRate * seconds, context.sampleRate,
    );
    const data = buffer.getChannelData(0);
    let brown = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      brown = (brown + 0.02 * white) / 1.02;
      data[i] = brown * 3.2 + white * 0.08;
    }
    return buffer;
  };

  const noiseLoop = (
    context: AudioContext, destination: AudioNode,
    type: BiquadFilterType, frequency: number, q = 0.7,
  ): GainNode => {
    const source = context.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;
    const filter = context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = context.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(destination);
    source.start();
    nodeCount += 3;
    return gain;
  };

  const ensureGraph = (): AudioContext => {
    if (ctx) return ctx;
    const context = new AudioContext({ latencyHint: "interactive" });
    ctx = context;
    noiseBuffer = makeNoiseBuffer(context);

    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.ratio.value = 5;
    compressor.connect(context.destination);
    master = context.createGain();
    master.gain.value = volume;
    master.connect(compressor);
    nodeCount += 2;

    // Mar: ruído grave com respiração lenta de arrebentação.
    seaGain = noiseLoop(context, master, "lowpass", 520);
    const seaLfo = context.createOscillator();
    seaLfo.frequency.value = 0.09;
    const seaLfoGain = context.createGain();
    seaLfoGain.gain.value = 0.018;
    seaLfo.connect(seaLfoGain).connect(seaGain.gain);
    seaLfo.start();
    nodeCount += 2;

    // Vento nas copas/fios e fundo distante de rua.
    windGain = noiseLoop(context, master, "bandpass", 780, 0.45);
    streetGain = noiseLoop(context, master, "lowpass", 360);

    // Refino 28: chuva simulada em duas camadas sintetizadas —
    // chuvisco agudo no ar/rua e batida grave em telhado/teto.
    // Mesmo buffer livre, sem gravação nem arquivo externo.
    {
      const source = context.createBufferSource();
      source.buffer = noiseBuffer;
      source.loop = true;
      source.playbackRate.value = 1.37;
      rainFilter = context.createBiquadFilter();
      rainFilter.type = "highpass";
      rainFilter.frequency.value = 1450;
      rainGain = context.createGain();
      rainGain.gain.value = 0;
      source.connect(rainFilter).connect(rainGain).connect(master);
      source.start(0, 0.91);
      nodeCount += 3;
    }
    {
      const source = context.createBufferSource();
      source.buffer = noiseBuffer;
      source.loop = true;
      source.playbackRate.value = 0.83;
      roofFilter = context.createBiquadFilter();
      roofFilter.type = "bandpass";
      roofFilter.frequency.value = 620;
      roofFilter.Q.value = 0.42;
      roofGain = context.createGain();
      roofGain.gain.value = 0;
      source.connect(roofFilter).connect(roofGain).connect(master);
      source.start(0, 1.31);
      nodeCount += 3;
    }

    // Murmúrio de pedestres: banda de voz sem voz — só presença,
    // com respiração lenta para não virar chiado constante.
    // Refino 20: cadeia própria p/ pan do aglomerado + filtro
    // que fecha com a distância (abafamento por proximidade).
    {
      const source = context.createBufferSource();
      source.buffer = noiseBuffer;
      source.loop = true;
      murmurFilter = context.createBiquadFilter();
      murmurFilter.type = "bandpass";
      murmurFilter.frequency.value = 950;
      murmurFilter.Q.value = 0.4;
      murmurGain = context.createGain();
      murmurGain.gain.value = 0;
      murmurPanner = context.createStereoPanner();
      source.connect(murmurFilter).connect(murmurGain)
        .connect(murmurPanner).connect(master);
      source.start(0, 0.37);
      nodeCount += 4;
    }
    const murmurLfo = context.createOscillator();
    murmurLfo.frequency.value = 0.23;
    const murmurLfoGain = context.createGain();
    murmurLfoGain.gain.value = 0.006;
    murmurLfo.connect(murmurLfoGain).connect(murmurGain.gain);
    murmurLfo.start();
    nodeCount += 2;

    // Vozes de passagem: pneu/motor de carro próximo. Mesmo
    // buffer de ruído, offsets e taxas diferentes por voz.
    for (let i = 0; i < 3; i++) {
      const source = context.createBufferSource();
      source.buffer = noiseBuffer;
      source.loop = true;
      source.playbackRate.value = 0.92 + i * 0.07;
      const filter = context.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 520;
      filter.Q.value = 0.55;
      const gain = context.createGain();
      gain.gain.value = 0;
      const panner = context.createStereoPanner();
      source.connect(filter).connect(gain).connect(panner).connect(master);
      source.start(0, i * 0.63);
      passBy.push({ source, filter, gain, panner });
      nodeCount += 4;
    }

    // Motor: dois osciladores dessintonizados por filtro passa-baixa.
    engineFilter = context.createBiquadFilter();
    engineFilter.type = "lowpass";
    engineFilter.frequency.value = 420;
    engineGain = context.createGain();
    engineGain.gain.value = 0;
    engineFilter.connect(engineGain).connect(master);
    engineOsc = context.createOscillator();
    engineOsc.type = "sawtooth";
    engineOsc.frequency.value = 52;
    engineOsc2 = context.createOscillator();
    engineOsc2.type = "square";
    engineOsc2.frequency.value = 26;
    const engineOsc2Gain = context.createGain();
    engineOsc2Gain.gain.value = 0.45;
    engineOsc.connect(engineFilter);
    engineOsc2.connect(engineOsc2Gain).connect(engineFilter);
    engineOsc.start();
    engineOsc2.start();
    nodeCount += 5;

    document.addEventListener("visibilitychange", () => {
      if (!ctx || !enabled) return;
      if (document.hidden) void ctx.suspend();
      else void ctx.resume();
    });
    return context;
  };

  const chirp = (): void => {
    if (!ctx || !master || !enabled) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.random() * 1.4 - 0.7;
    const base = 2400 + Math.random() * 1400;
    osc.type = "sine";
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.28, now + 0.07);
    osc.frequency.exponentialRampToValueAtTime(base * 0.92, now + 0.16);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.018, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
    osc.connect(gain).connect(panner).connect(master);
    osc.start(now);
    osc.stop(now + 0.22);
  };

  const footstep = (speed: number, wet = 0): void => {
    if (!ctx || !master || !noiseBuffer || !enabled) return;
    const now = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.playbackRate.value = 1.7 + Math.random() * 0.35;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 520 + Math.random() * 260 + clamp01(wet) * 780;
    filter.Q.value = 0.8;
    const gain = ctx.createGain();
    const peak = (speed > 3.5 ? 0.055 : 0.034) * (1 + clamp01(wet) * 0.35);
    gain.gain.setValueAtTime(peak, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    const panner = ctx.createStereoPanner();
    stepSide = -stepSide;
    panner.pan.value = stepSide * 0.14;
    source.connect(filter).connect(gain).connect(panner).connect(master);
    source.start(now, Math.random() * 1.4, 0.11);
  };

  /** Clique contido da seta do jogador (só se o chamador informar). */
  const indicatorClick = (): void => {
    if (!ctx || !master || !enabled) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "square";
    osc.frequency.value = 1900;
    gain.gain.setValueAtTime(0.012, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
    osc.connect(gain).connect(master);
    osc.start(now);
    osc.stop(now + 0.04);
  };

  /** Chamada de senha contida: dois tons suaves, sem voz. */
  const queueChime = (): void => {
    if (!ctx || !master || !enabled) return;
    for (const [offset, freq] of [[0, 880], [0.16, 1174]] as const) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const start = ctx.currentTime + offset;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.014, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.32);
      osc.connect(gain).connect(master);
      osc.start(start);
      osc.stop(start + 0.36);
    }
  };

  /**
   * Refino 59: uma colcheia do bloco — metal sintetizado
   * (dente de serra por passa-banda, frase original de
   * refino59.ts), surdo grave nos tempos e caixa de ruído nos
   * contratempos. Sem gravação, sem melodia de terceiro.
   */
  const frevoTick = (step: number, level: number, pan: number): void => {
    if (!ctx || !master || !noiseBuffer || !enabled || level <= 0.01) return;
    const now = ctx.currentTime;
    const panner = ctx.createStereoPanner();
    panner.pan.value = clamp(pan, -1, 1) * 0.8;
    panner.connect(master);
    const melody = [12, -1, 16, 19, 16, -1, 12, 9,
      12, -1, 16, 19, 24, 19, 16, 12];
    const note = melody[step % melody.length];
    if (note >= 0) {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = 220 * Math.pow(2, note / 12);
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 1500;
      filter.Q.value = 0.6;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.11 * level, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);
      osc.connect(filter).connect(gain).connect(panner);
      osc.start(now);
      osc.stop(now + 0.2);
    }
    if (step % 2 === 0) {
      // Surdo: seno grave caindo, marca o tempo do bloco.
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(120, now);
      osc.frequency.exponentialRampToValueAtTime(58, now + 0.16);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.16 * level, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
      osc.connect(gain).connect(panner);
      osc.start(now);
      osc.stop(now + 0.22);
    } else {
      // Caixa/tarol: estalo de ruído agudo no contratempo.
      const source = ctx.createBufferSource();
      source.buffer = noiseBuffer;
      source.playbackRate.value = 2.1;
      const filter = ctx.createBiquadFilter();
      filter.type = "highpass";
      filter.frequency.value = 2400;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.05 * level, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
      source.connect(filter).connect(gain).connect(panner);
      source.start(now, Math.random() * 1.2, 0.08);
    }
  };

  const ramp = (param: AudioParam, value: number, seconds = 0.35): void => {
    if (!ctx) return;
    param.setTargetAtTime(value, ctx.currentTime, seconds);
  };

  return {
    get enabled() { return enabled; },
    get nodeCount() { return nodeCount; },
    async toggle(): Promise<boolean> {
      const context = ensureGraph();
      enabled = !enabled;
      if (enabled) {
        await context.resume();
        if (master) ramp(master.gain, volume, 0.08);
      } else if (master) {
        ramp(master.gain, 0, 0.05);
        window.setTimeout(() => {
          if (!enabled && ctx) void ctx.suspend();
        }, 180);
      }
      return enabled;
    },
    setVolume(value: number): void {
      volume = clamp01(value);
      if (enabled && master) ramp(master.gain, volume, 0.05);
    },
    update(dt: number, state: AmbienceState): void {
      if (!ctx || !enabled) return;
      const sea = Math.max(clamp01(state.seaProximity),
        clamp01(state.shoreProximity ?? 0) * 0.82);
      const street = clamp01(state.streetActivity);
      const aerial = state.mode === "voar" ? 0.35 : 1;
      // Interior (Refino 15): mundo lá fora abafado pela parede.
      const indoor = state.interior ? 0.14 : 1;
      if (seaGain) {
        ramp(seaGain.gain, (0.008 + sea * sea * 0.11) * aerial * indoor, 0.8);
      }
      // Rajadas: nível do vento passeia devagar em vez de fixo.
      gustTimer -= dt;
      if (gustTimer <= 0) {
        gustTimer = 2.5 + Math.random() * 4;
        gustLevel = 0.65 + Math.random() * 0.8;
      }
      if (windGain) {
        const carWind = state.mode === "carro"
          ? clamp01(Math.abs(state.carSpeed) / 21) * 0.035 : 0;
        const exposed = 1 + clamp01(state.windExposure ?? 0) * 0.65;
        const simulatedWind = clamp01(state.windLevel ?? 0);
        ramp(windGain.gain,
          (0.012 * gustLevel * exposed + carWind +
            simulatedWind * simulatedWind * 0.052) * aerial * indoor, 0.9);
      }
      // Chuva/telhado do Refino 28. Interior de prédio e do
      // carro fecham o filtro (abafamento), sem apagar a camada
      // de teto que prova que lá fora está chovendo na simulação.
      const rain = clamp01(state.rainLevel ?? 0);
      const roofRain = clamp01(state.roofRainLevel ?? 0);
      const muffled = state.interior || state.carInterior;
      if (rainGain) {
        ramp(rainGain.gain,
          rain * rain * (muffled ? 0.018 : 0.075) * aerial, 0.65);
      }
      if (rainFilter) {
        ramp(rainFilter.frequency, muffled ? 760 : 1450 + rain * 650, 0.65);
      }
      if (roofGain) {
        ramp(roofGain.gain, roofRain * roofRain * 0.058 * aerial, 0.65);
      }
      if (roofFilter) {
        ramp(roofFilter.frequency, muffled ? 520 : 760, 0.65);
      }
      // Passagem de carros próximos; com vozes ativas o fundo
      // distante recua para não dobrar o mesmo tráfego.
      const voices = state.trafficVoices;
      let voiceEnergy = 0;
      passBy.forEach((voice, i) => {
        const info = voices?.[i];
        if (!info || info.distance > 85 || info.speed < 0.4) {
          ramp(voice.gain.gain, 0, 0.25);
          return;
        }
        const speedFactor = 0.22 + 0.78 * clamp01(info.speed / 12);
        const distanceFactor = Math.pow(10 / (10 + info.distance), 1.35);
        const level = 0.17 * speedFactor * distanceFactor * aerial * indoor;
        voiceEnergy += level;
        ramp(voice.gain.gain, level, 0.12);
        ramp(voice.filter.frequency,
          260 + info.speed * 46 + clamp01(1 - info.distance / 40) * 260,
          0.15);
        // Doppler contido: aproxima sobe, afasta desce, sem sirene.
        ramp(voice.source.playbackRate,
          clamp(0.88 + info.speed * 0.016 + info.radialSpeed * 0.014,
            0.72, 1.32), 0.12);
        ramp(voice.panner.pan, clamp(info.pan, -1, 1) * 0.85, 0.1);
      });
      if (streetGain) {
        const distant = voices
          ? 0.004 + street * 0.02
          : 0.006 + street * 0.045;
        ramp(streetGain.gain,
          Math.max(0.002, distant - voiceEnergy * 0.25) * aerial * indoor, 0.7);
      }
      if (murmurGain) {
        const level = clamp01(state.pedestrianLevel ?? 0);
        const quiet = state.mode === "carro" &&
          Math.abs(state.carSpeed) > 6 ? 0.35 : 1;
        ramp(murmurGain.gain,
          level * level * (state.interior ? 0.055 : 0.04) * aerial * quiet,
          0.8);
        if (murmurPanner) {
          ramp(murmurPanner.pan,
            clamp(state.pedestrianPan ?? 0, -1, 1) * 0.7, 0.4);
        }
        if (murmurFilter) {
          // Perto a banda abre (presença), longe fecha (abafado);
          // interior mantém a banda de recepção contida.
          const nearest = state.nearestPedestrian ?? 999;
          const openness = state.interior
            ? 0.75 : clamp01(1 - nearest / 26);
          ramp(murmurFilter.frequency, 620 + openness * 620, 0.5);
        }
      }
      if (engineGain && engineOsc && engineOsc2 && engineFilter) {
        const driving = state.mode === "carro";
        const speed = Math.abs(state.carSpeed);
        // Faixas de marcha: rotação sobe dentro da faixa e cai na
        // troca, em vez de apito monotônico com a velocidade.
        const bands = [0, 5.5, 10, 15.5, 22, 30];
        let band = 0;
        while (band < bands.length - 2 && speed > bands[band + 1]) band++;
        const within = clamp01(
          (speed - bands[band]) / (bands[band + 1] - bands[band]),
        );
        const rpm = driving
          ? 54 + within * 58 + band * 4
          : 52 + speed * 7.5;
        ramp(engineOsc.frequency, rpm, 0.09);
        ramp(engineOsc2.frequency, rpm / 2, 0.09);
        ramp(engineFilter.frequency, 340 + speed * 52 + within * 160, 0.12);
        ramp(engineGain.gain, driving ? 0.035 + clamp01(speed / 21) * 0.05 : 0, 0.12);
      }
      if (state.mode === "carro" && state.turnSignal) {
        clickTimer -= dt;
        if (clickTimer <= 0) {
          clickTimer = 0.85;
          indicatorClick();
        }
      } else {
        clickTimer = 0;
      }
      if (state.mode === "andar" && state.grounded &&
          state.playerSpeed > 0.35) {
        stepDistance += state.playerSpeed * dt;
        const stride = state.playerSpeed > 3.5 ? 1.55 : 0.78;
        if (stepDistance >= stride) {
          stepDistance %= stride;
          footstep(state.playerSpeed, state.rainLevel ?? 0);
        }
      } else {
        stepDistance = 0;
      }
      if (state.interior) {
        chimeTimer -= dt;
        if (chimeTimer <= 0) {
          chimeTimer = 16 + Math.random() * 14;
          queueChime();
        }
      } else {
        chimeTimer = 14;
      }
      // Refino 59: bloco de frevo — sequenciador a 152 bpm em
      // colcheias, nível/pan pela distância que o chamador mediu.
      // Interior abafa o bloco como abafa a rua.
      const frevoLevel = clamp01(state.frevoLevel ?? 0) * indoor;
      if (frevoLevel > 0.01) {
        frevoTimer -= dt;
        const stepSeconds = 60 / 152 / 2;
        while (frevoTimer <= 0) {
          frevoTimer += stepSeconds;
          frevoTick(frevoStep, frevoLevel, state.frevoPan ?? 0);
          frevoStep = (frevoStep + 1) % 16;
        }
      } else {
        frevoTimer = 0;
        frevoStep = 0;
      }
      birdTimer -= dt;
      if (birdTimer <= 0) {
        birdTimer = 3.5 + Math.random() * 8;
        const daytime = state.hour >= 5.5 && state.hour <= 18.5;
        if (!state.interior && daytime && state.mode !== "voar" &&
            (state.rainLevel ?? 0) < 0.12 && Math.random() < 0.72) {
          chirp();
          if (Math.random() < 0.35) {
            window.setTimeout(chirp, 180 + Math.random() * 220);
          }
        }
      }
    },
  };
}
