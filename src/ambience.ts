/**
 * Refino 6 — som ambiente procedural livre.
 *
 * Nenhum arquivo de áudio de terceiros: mar, vento, rua, pássaros,
 * passos e motor são síntese WebAudio gerada no aparelho. O contexto
 * só nasce/resume após gesto explícito no botão Som do painel.
 */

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

export function createAmbience(): Ambience {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let seaGain: GainNode | null = null;
  let windGain: GainNode | null = null;
  let streetGain: GainNode | null = null;
  let engineGain: GainNode | null = null;
  let engineOsc: OscillatorNode | null = null;
  let engineOsc2: OscillatorNode | null = null;
  let engineFilter: BiquadFilterNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  let enabled = false;
  let volume = 0.35;
  let stepDistance = 0;
  let birdTimer = 4;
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

    // Vento nas copas/fios e fundo de rua (tráfego distante).
    windGain = noiseLoop(context, master, "bandpass", 780, 0.45);
    streetGain = noiseLoop(context, master, "lowpass", 360);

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
    const base = 2400 + Math.random() * 1400;
    osc.type = "sine";
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.28, now + 0.07);
    osc.frequency.exponentialRampToValueAtTime(base * 0.92, now + 0.16);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.018, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
    osc.connect(gain).connect(master);
    osc.start(now);
    osc.stop(now + 0.22);
  };

  const footstep = (speed: number): void => {
    if (!ctx || !master || !noiseBuffer || !enabled) return;
    const now = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.playbackRate.value = 1.7 + Math.random() * 0.35;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 520 + Math.random() * 260;
    filter.Q.value = 0.8;
    const gain = ctx.createGain();
    const peak = speed > 3.5 ? 0.055 : 0.034;
    gain.gain.setValueAtTime(peak, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    source.connect(filter).connect(gain).connect(master);
    source.start(now, Math.random() * 1.4, 0.11);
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
      const sea = clamp01(state.seaProximity);
      const street = clamp01(state.streetActivity);
      const aerial = state.mode === "voar" ? 0.35 : 1;
      if (seaGain) {
        ramp(seaGain.gain, (0.008 + sea * sea * 0.11) * aerial, 0.8);
      }
      if (windGain) {
        const carWind = state.mode === "carro"
          ? clamp01(Math.abs(state.carSpeed) / 21) * 0.035 : 0;
        ramp(windGain.gain, (0.012 + carWind) * aerial, 0.6);
      }
      if (streetGain) {
        ramp(streetGain.gain, (0.006 + street * 0.045) * aerial, 0.7);
      }
      if (engineGain && engineOsc && engineOsc2 && engineFilter) {
        const driving = state.mode === "carro";
        const speed = Math.abs(state.carSpeed);
        const rpm = 52 + speed * 7.5 + (driving ? 8 : 0);
        ramp(engineOsc.frequency, rpm, 0.09);
        ramp(engineOsc2.frequency, rpm / 2, 0.09);
        ramp(engineFilter.frequency, 360 + speed * 55, 0.12);
        ramp(engineGain.gain, driving ? 0.035 + clamp01(speed / 21) * 0.05 : 0, 0.12);
      }
      if (state.mode === "andar" && state.grounded &&
          state.playerSpeed > 0.35) {
        stepDistance += state.playerSpeed * dt;
        const stride = state.playerSpeed > 3.5 ? 1.55 : 0.78;
        if (stepDistance >= stride) {
          stepDistance %= stride;
          footstep(state.playerSpeed);
        }
      } else {
        stepDistance = 0;
      }
      birdTimer -= dt;
      if (birdTimer <= 0) {
        birdTimer = 3.5 + Math.random() * 8;
        const daytime = state.hour >= 5.5 && state.hour <= 18.5;
        if (daytime && state.mode !== "voar" && Math.random() < 0.72) {
          chirp();
          if (Math.random() < 0.35) {
            window.setTimeout(chirp, 180 + Math.random() * 220);
          }
        }
      }
    },
  };
}
