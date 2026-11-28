import { SOUND } from "../config";

const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);

// F minor, drifting: open fifths and ninths, a Lydian ♭VI, a suspended
// dominant that never lands — cinematic, unresolved, "out there".
const PROGRESSION = [
  { root: 29, pad: [53, 60, 63, 67, 72], arp: [65, 68, 72, 75, 79, 75, 72, 68] }, // Fm(add9)
  { root: 25, pad: [49, 56, 60, 65, 67], arp: [61, 65, 68, 72, 74, 72, 68, 65] }, // D♭maj7♯11
  { root: 34, pad: [46, 53, 56, 61, 63], arp: [58, 61, 65, 68, 72, 68, 65, 61] }, // B♭m9
  { root: 31, pad: [48, 55, 60, 62, 67], arp: [60, 62, 67, 72, 74, 72, 67, 62] }, // Csus4(9)
];

function impulse(ctx, seconds, decay) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
  }
  return buffer;
}

function noiseBuffer(ctx) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

/**
 * The portfolio's soundtrack — a generative space score, synthesised live
 * (no audio files). Layers:
 *
 *   pads     detuned saws + a soft triangle choir, slow swells, breathing filter
 *   sub      a deep sine on each chord's root
 *   pulse    a soft plucked arpeggio through a ping-pong echo (the "engine")
 *   bells    sparse FM glass tones
 *   wind     filtered noise swells (solar wind)
 *   impacts  low booms + a reversed-noise rise for the big moments
 *
 * `setJourney({ open, pulse, space })` (0..1 each) follows the scroll: the
 * master filter opens through the portal, the pulse grows in the fall and over
 * the island. `impact()` fires a boom. Create from a user gesture.
 */
export function createPortalMusic() {
  const ctx = new AudioContext();
  const noise = noiseBuffer(ctx);
  const journey = { open: 0.3, pulse: 0, space: 0.5 };
  let playing = false;

  // ── Mix ──────────────────────────────────────────────────────────────
  const master = new GainNode(ctx, { gain: 0 });
  const tone = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 1200, Q: 0.5 }); // opens with the journey
  const compressor = new DynamicsCompressorNode(ctx, { threshold: -16, ratio: 3, attack: 0.02, release: 0.4 });
  const analyser = new AnalyserNode(ctx, { fftSize: 256 });
  tone.connect(master).connect(compressor).connect(analyser).connect(ctx.destination);

  const reverb = new ConvolverNode(ctx, { buffer: impulse(ctx, 10, 2.4) });
  const reverbReturn = new GainNode(ctx, { gain: 0.9 });
  reverb.connect(reverbReturn).connect(tone);

  const delayL = new DelayNode(ctx, { maxDelayTime: 4 });
  const delayR = new DelayNode(ctx, { maxDelayTime: 4 });
  const feedback = new GainNode(ctx, { gain: 0.42 });
  const echoTone = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 2600 });
  const panL = new StereoPannerNode(ctx, { pan: -0.75 });
  const panR = new StereoPannerNode(ctx, { pan: 0.75 });
  delayL.connect(panL).connect(tone);
  delayR.connect(panR).connect(tone);
  delayL.connect(delayR);
  delayR.connect(echoTone).connect(feedback).connect(delayL);
  panL.connect(reverb);
  panR.connect(reverb);

  const padFilter = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 900, Q: 0.7 });
  const padBus = new GainNode(ctx, { gain: 0.06 });
  padFilter.connect(padBus).connect(tone);
  const padSend = new GainNode(ctx, { gain: 0.8 });
  padBus.connect(padSend).connect(reverb);
  const breath = new OscillatorNode(ctx, { frequency: 0.04 });
  breath.connect(new GainNode(ctx, { gain: 420 })).connect(padFilter.frequency);
  breath.start();
  const drift = new OscillatorNode(ctx, { frequency: 0.09 });
  const driftDepth = new GainNode(ctx, { gain: 6 });
  drift.connect(driftDepth);
  drift.start();

  const subBus = new GainNode(ctx, { gain: 0.15 });
  subBus.connect(tone);
  const pulseBus = new GainNode(ctx, { gain: 0 });
  pulseBus.connect(tone);
  pulseBus.connect(delayL);
  pulseBus.connect(new GainNode(ctx, { gain: 0.5 })).connect(reverb);
  const bellBus = new GainNode(ctx, { gain: 0.04 });
  bellBus.connect(tone);
  bellBus.connect(delayL);
  bellBus.connect(new GainNode(ctx, { gain: 0.7 })).connect(reverb);
  const windBus = new GainNode(ctx, { gain: 1 });
  windBus.connect(reverb);
  windBus.connect(tone);
  const impactBus = new GainNode(ctx, { gain: 0.5 });
  impactBus.connect(master); // (past the journey filter: the boom is always full)
  impactBus.connect(reverb);

  // ── Voices ───────────────────────────────────────────────────────────
  function pad(t, notes, duration) {
    const end = t + duration * 1.6;
    notes.forEach((midi, i) => {
      const pan = new StereoPannerNode(ctx, { pan: ((i / (notes.length - 1)) * 2 - 1) * 0.65 });
      const env = new GainNode(ctx, { gain: 0.0001 });
      env.gain.setValueAtTime(0.0001, t);
      env.gain.exponentialRampToValueAtTime(0.3, t + duration * 0.45);
      env.gain.setTargetAtTime(0.0001, t + duration, duration * 0.18);
      env.connect(pan).connect(padFilter);
      for (const [type, detune, level] of [
        ["sawtooth", -9, 1],
        ["sawtooth", 9, 1],
        ["triangle", 1200, 0.5], // an airy octave above
      ]) {
        const osc = new OscillatorNode(ctx, { type, frequency: midiToHz(midi), detune });
        driftDepth.connect(osc.detune);
        osc.onended = () => driftDepth.disconnect(osc.detune);
        const g = new GainNode(ctx, { gain: level });
        osc.connect(g).connect(env);
        osc.start(t);
        osc.stop(end);
      }
    });
  }

  function sub(t, root, duration) {
    const osc = new OscillatorNode(ctx, { type: "sine", frequency: midiToHz(root) });
    const env = new GainNode(ctx, { gain: 0.0001 });
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(1, t + duration * 0.3);
    env.gain.setTargetAtTime(0.0001, t + duration, duration * 0.15);
    osc.connect(env).connect(subBus);
    osc.start(t);
    osc.stop(t + duration * 1.6);
  }

  // a soft pluck: saw through a closing low-pass
  function pluck(t, midi, accent) {
    const osc = new OscillatorNode(ctx, { type: "sawtooth", frequency: midiToHz(midi) });
    const osc2 = new OscillatorNode(ctx, { type: "square", frequency: midiToHz(midi), detune: 5 });
    const filter = new BiquadFilterNode(ctx, { type: "lowpass", Q: 6 });
    filter.frequency.setValueAtTime(400 + accent * 2600 * (0.5 + journey.open), t);
    filter.frequency.exponentialRampToValueAtTime(220, t + 0.35);
    const env = new GainNode(ctx, { gain: 0.0001 });
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.5 + accent * 0.5, t + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    const mix = new GainNode(ctx, { gain: 0.25 });
    osc.connect(filter);
    osc2.connect(mix).connect(filter);
    filter.connect(env).connect(new StereoPannerNode(ctx, { pan: Math.sin(t * 1.3) * 0.5 })).connect(pulseBus);
    osc.start(t);
    osc2.start(t);
    osc.stop(t + 0.6);
    osc2.stop(t + 0.6);
  }

  function bell(t, midi) {
    const f = midiToHz(midi);
    const carrier = new OscillatorNode(ctx, { frequency: f });
    const modulator = new OscillatorNode(ctx, { frequency: f * 2.76 });
    const index = new GainNode(ctx, { gain: f * 1.4 });
    index.gain.setValueAtTime(f * 1.4, t);
    index.gain.exponentialRampToValueAtTime(f * 0.04, t + 2);
    modulator.connect(index).connect(carrier.frequency);
    const env = new GainNode(ctx, { gain: 0.0001 });
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(1, t + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 6);
    carrier.connect(env).connect(new StereoPannerNode(ctx, { pan: Math.random() * 1.6 - 0.8 })).connect(bellBus);
    carrier.start(t);
    modulator.start(t);
    carrier.stop(t + 6.1);
    modulator.stop(t + 6.1);
  }

  function wind(t, duration) {
    const src = new AudioBufferSourceNode(ctx, { buffer: noise, loop: true });
    const filter = new BiquadFilterNode(ctx, { type: "bandpass", Q: 4 });
    filter.frequency.setValueAtTime(200, t);
    filter.frequency.exponentialRampToValueAtTime(1200 + Math.random() * 1400, t + duration * 0.55);
    filter.frequency.exponentialRampToValueAtTime(240, t + duration);
    const env = new GainNode(ctx, { gain: 0.0001 });
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.05, t + duration * 0.5);
    env.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    src.connect(filter).connect(env).connect(new StereoPannerNode(ctx, { pan: Math.random() * 1.2 - 0.6 })).connect(windBus);
    src.start(t, Math.random());
    src.stop(t + duration + 0.1);
  }

  /** A big moment: a noise rise into a deep boom with a falling pitch. */
  function boom(t) {
    const rise = new AudioBufferSourceNode(ctx, { buffer: noise, loop: true });
    const rf = new BiquadFilterNode(ctx, { type: "bandpass", Q: 2, frequency: 300 });
    rf.frequency.setValueAtTime(300, t);
    rf.frequency.exponentialRampToValueAtTime(4000, t + 1.2);
    const re = new GainNode(ctx, { gain: 0.0001 });
    re.gain.setValueAtTime(0.0001, t);
    re.gain.exponentialRampToValueAtTime(0.12, t + 1.15);
    re.gain.exponentialRampToValueAtTime(0.0001, t + 1.35);
    rise.connect(rf).connect(re).connect(impactBus);
    rise.start(t);
    rise.stop(t + 1.4);
    const hit = t + 1.2;
    const osc = new OscillatorNode(ctx, { type: "sine", frequency: 90 });
    osc.frequency.setValueAtTime(90, hit);
    osc.frequency.exponentialRampToValueAtTime(32, hit + 1.8);
    const env = new GainNode(ctx, { gain: 0.0001 });
    env.gain.setValueAtTime(0.0001, hit);
    env.gain.exponentialRampToValueAtTime(1, hit + 0.02);
    env.gain.exponentialRampToValueAtTime(0.0001, hit + 3);
    osc.connect(env).connect(impactBus);
    osc.start(hit);
    osc.stop(hit + 3.1);
  }

  // ── Live settings + journey ──────────────────────────────────────────
  function apply(force = false) {
    const now = ctx.currentTime;
    if (playing) master.gain.setTargetAtTime(SOUND.volume, now, force ? SOUND.fadeIn / 4 : 0.3);
    tone.frequency.setTargetAtTime(500 + journey.open * 7000, now, 0.5);
    reverbReturn.gain.setTargetAtTime(0.4 + SOUND.space * (0.5 + journey.space * 0.6), now, 0.6);
    pulseBus.gain.setTargetAtTime(SOUND.pulse * 0.1 * journey.pulse, now, 0.8);
    impactBus.gain.setTargetAtTime(0.5 * SOUND.impacts, now, 0.2);
  }

  // ── Scheduler (look-ahead) ───────────────────────────────────────────
  let chordIndex = 0;
  let nextChord = 0;
  let nextStep = 0;
  let step = 0;
  let nextBell = 0;
  let nextWind = 0;
  let timer = null;
  const LOOKAHEAD = 1;
  const beat = () => 60 / SOUND.bpm;
  const chordSeconds = () => beat() * 4 * SOUND.chordBars;

  function tick() {
    const now = ctx.currentTime;
    const horizon = now + LOOKAHEAD;
    apply();
    while (nextChord < horizon) {
      const { root, pad: notes } = PROGRESSION[chordIndex % PROGRESSION.length];
      pad(nextChord, notes, chordSeconds());
      sub(nextChord, root, chordSeconds());
      nextChord += chordSeconds();
      chordIndex += 1;
    }
    // eighth notes; only sounded once the journey has some pulse
    while (nextStep < horizon) {
      if (journey.pulse > 0.02) {
        const { arp } = PROGRESSION[Math.max(chordIndex - 1, 0) % PROGRESSION.length];
        const accent = step % 4 === 0 ? 1 : step % 2 === 0 ? 0.55 : 0.3;
        if (step % 8 !== 7 || Math.random() < 0.5) pluck(nextStep, arp[step % arp.length], accent);
      }
      step += 1;
      nextStep += beat() / 2;
    }
    while (nextBell < horizon) {
      const { pad: notes } = PROGRESSION[Math.max(chordIndex - 1, 0) % PROGRESSION.length];
      bell(nextBell, notes[Math.floor(Math.random() * notes.length)] + (Math.random() < 0.5 ? 12 : 24));
      nextBell += -Math.log(1 - Math.random()) / Math.max(SOUND.shimmer, 0.01);
    }
    while (nextWind < horizon) {
      const duration = 8 + Math.random() * 7;
      wind(nextWind, duration);
      nextWind += duration + 5 + Math.random() * 9;
    }
  }

  return {
    analyser,
    /** 0..1 each: open (brightness), pulse (arpeggio), space (reverb). */
    setJourney(values) {
      Object.assign(journey, values);
    },
    impact() {
      if (playing && SOUND.impacts > 0) boom(ctx.currentTime + 0.02);
    },
    async start() {
      await ctx.resume();
      playing = true;
      if (!timer) {
        const t = ctx.currentTime + 0.05;
        nextChord = t;
        nextStep = t;
        nextBell = t + 3;
        nextWind = t + 5;
        timer = setInterval(tick, 200);
        tick();
      }
      apply(true);
    },
    stop() {
      playing = false;
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setTargetAtTime(0, ctx.currentTime, SOUND.fadeOut / 4);
      setTimeout(() => {
        if (!playing) {
          clearInterval(timer);
          timer = null;
        }
      }, SOUND.fadeOut * 1000 + 300);
    },
    dispose() {
      clearInterval(timer);
      ctx.close();
    },
  };
}
