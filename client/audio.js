// High-Impact Procedural Web Audio Engine for XENOBREAK: Neon Carnage
// Features stereo arena reverb convolver, bass/presence mastering EQ + soft-clip punch bus,
// thunderous multi-layered gunfire, visceral gore & carapace crunches, distinct buzzing/chittering
// SFX for flying & crawling alien bugs, and unmistakable energetic SFX for every upgrade.

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfxBus = null;
    this.reverbSend = null;
    this.noiseBuffer = null;
    this.distCurve = null;
    this.warmCurve = null;
    this.muted = false;
    this.volume = 1.0;
    this.ambientNodes = null;
    this.ambientGain = null;
    this._activeVoices = 0;
  }

  unlock() {
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();

        // Master bus chain: sfxBus (+ parallel stereo reverb) -> Bass/Presence EQ -> Warmth -> Compressor -> Makeup -> Master
        this.sfxBus = this.ctx.createGain();
        this.sfxBus.gain.value = 1.05;

        const lowShelf = this.ctx.createBiquadFilter();
        lowShelf.type = 'lowshelf';
        lowShelf.frequency.value = 105;
        lowShelf.gain.value = 4.5;

        const highShelf = this.ctx.createBiquadFilter();
        highShelf.type = 'highshelf';
        highShelf.frequency.value = 4200;
        highShelf.gain.value = 3.0;

        this.warmCurve = this._makeSoftClipCurve(1.45);
        const warmSat = this.ctx.createWaveShaper();
        warmSat.curve = this.warmCurve;
        warmSat.oversample = '2x';

        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -10;
        comp.knee.value = 10;
        comp.ratio.value = 5.5;
        comp.attack.value = 0.002;
        comp.release.value = 0.11;

        const makeup = this.ctx.createGain();
        makeup.gain.value = 1.38;

        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : this.volume;

        this.sfxBus.connect(lowShelf);
        lowShelf.connect(highShelf);
        highShelf.connect(warmSat);
        warmSat.connect(comp);
        comp.connect(makeup);
        makeup.connect(this.master);
        this.master.connect(this.ctx.destination);

        // Parallel Stereo Arena Convolver Reverb for rich cinematic space & impact tails
        this.reverbSend = this.ctx.createGain();
        this.reverbSend.gain.value = 0.3;
        const convolver = this.ctx.createConvolver();
        convolver.buffer = this._createArenaImpulse(0.58, 2.8);
        const revTone = this.ctx.createBiquadFilter();
        revTone.type = 'lowpass';
        revTone.frequency.value = 3600;
        this.reverbSend.connect(convolver);
        convolver.connect(revTone);
        revTone.connect(lowShelf);

        this.noiseBuffer = this._createNoiseBuffer(3.0);
        this.distCurve = this._makeDistortionCurve(85);
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    } catch {
      // Audio unavailable or blocked; keep gameplay running silently
    }
  }

  setMuted(m) {
    this.muted = m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
  }

  _makeSoftClipCurve(drive = 1.4) {
    const n = 2048;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = ((i * 2) / n - 1) * drive;
      curve[i] = Math.tanh(x);
    }
    return curve;
  }

  _makeDistortionCurve(amount = 75) {
    const n = 2048;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x));
    }
    return curve;
  }

  _createNoiseBuffer(seconds) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  // Synthesize stereo metallic sci-fi arena impulse response for rich reverb depth
  _createArenaImpulse(duration = 0.58, decay = 2.8) {
    const sr = this.ctx.sampleRate;
    const len = Math.floor(sr * duration);
    const buf = this.ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, decay);
        // Subtle early reflections + dense diffuse tail
        const early = (i === Math.floor(sr * (0.018 + ch * 0.004)) || i === Math.floor(sr * (0.041 - ch * 0.005))) ? 0.85 : 0;
        data[i] = ((Math.random() * 2 - 1) * env + early) * 0.55;
      }
    }
    return buf;
  }

  _connectOut(node, reverbAmt = 0.22, pan = 0) {
    const extra = [];
    let out = node;
    const safePan = Number.isFinite(pan) ? Math.max(-0.85, Math.min(0.85, pan)) : 0;
    if (Math.abs(safePan) > 0.01 && typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = safePan;
      node.connect(panner);
      out = panner;
      extra.push(panner);
    }
    out.connect(this.sfxBus);
    if (reverbAmt > 0 && this.reverbSend) {
      if (reverbAmt >= 0.99) {
        out.connect(this.reverbSend);
      } else {
        const rg = this.ctx.createGain();
        rg.gain.value = reverbAmt;
        out.connect(rg);
        rg.connect(this.reverbSend);
        extra.push(rg);
      }
    }
    return extra;
  }

  _bindVoiceCleanup(srcNode, nodes) {
    this._activeVoices++;
    let cleaned = false;
    srcNode.onended = () => {
      if (cleaned) return;
      cleaned = true;
      this._activeVoices = Math.max(0, this._activeVoices - 1);
      for (const n of nodes) {
        try { n.disconnect(); } catch {}
      }
    };
  }

  // Scary dark-fantasy horror background music: ominous sub-bass organ drone,
  // dissonant tritone bowed-string swells, and ghostly echoing chimes!
  startAmbientHorror() {
    this.unlock();
    if (!this.ctx || this.ambientNodes) return;
    const t = this.ctx.currentTime;

    const ambGain = this.ctx.createGain();
    ambGain.gain.setValueAtTime(0.0001, t);
    ambGain.gain.linearRampToValueAtTime(0.22, t + 1.8);
    ambGain.connect(this.sfxBus);

    // Ominous beating sub-bass organ / cello pedal (D1 = 36.7 Hz)
    const osc1 = this.ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 36.71;

    const osc2 = this.ctx.createOscillator();
    osc2.type = 'sawtooth';
    osc2.frequency.value = 37.25; // creepy slow detuned beat

    // Eerie dissonant tritone ghost pad (G#2 = 103.8 Hz + Eb3 = 155.56 Hz)
    const osc3 = this.ctx.createOscillator();
    osc3.type = 'triangle';
    osc3.frequency.value = 103.83;

    const osc4 = this.ctx.createOscillator();
    osc4.type = 'sine';
    osc4.frequency.value = 155.56;

    const droneFilter = this.ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 190;
    droneFilter.Q.value = 4.2;

    // Slow breathing horror filter LFO
    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.14;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 95;
    lfo.connect(lfoGain);
    lfoGain.connect(droneFilter.frequency);

    const padGain = this.ctx.createGain();
    padGain.gain.value = 0.34;

    osc1.connect(droneFilter);
    osc2.connect(droneFilter);
    osc3.connect(padGain);
    osc4.connect(padGain);
    padGain.connect(droneFilter);
    droneFilter.connect(ambGain);

    // Creepy hollow crypt wind howl
    const wind = this.ctx.createBufferSource();
    wind.buffer = this.noiseBuffer;
    wind.loop = true;
    const windFilter = this.ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 340;
    windFilter.Q.value = 5.5;
    const windLfo = this.ctx.createOscillator();
    windLfo.type = 'sine';
    windLfo.frequency.value = 0.09;
    const windLfoGain = this.ctx.createGain();
    windLfoGain.gain.value = 140;
    windLfo.connect(windLfoGain);
    windLfoGain.connect(windFilter.frequency);
    const windGain = this.ctx.createGain();
    windGain.gain.value = 0.20;
    wind.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(ambGain);

    osc1.start(t);
    osc2.start(t);
    osc3.start(t);
    osc4.start(t);
    lfo.start(t);
    wind.start(t);
    windLfo.start(t);

    // Sparse haunting Phrygian/tritone horror piano/bell stabs & eerie bowed swells!
    const eerieScale = [293.66, 311.13, 415.30, 440.0, 220.0, 233.08, 349.23, 554.37];
    let step = 0;
    this.horrorMusicTimer = setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running' || this.muted || !this.ambientNodes) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      const note = eerieScale[(step + Math.floor(Math.random() * 2)) % eerieScale.length];
      step++;
      // Ghostly reverberant music-box / haunted bell note
      this._tone('sine', note, note * 0.992, 2.2, 0.14, 0, 0.02, false, 0.82);
      this._tone('triangle', note * 2.005, note * 1.99, 1.4, 0.06, 0.02, 0.015, false, 0.85);
      // Occasional scary dissonant low bowed-string stab
      if (step % 3 === 0) {
        this._tone('sawtooth', 73.42, 69.3, 1.8, 0.16, 0.1, 0.25, true, 0.72);
      }
    }, 2400);

    this.ambientGain = ambGain;
    this.ambientNodes = [osc1, osc2, osc3, osc4, lfo, wind, windLfo];
  }

  stopAmbientHorror() {
    if (this.horrorMusicTimer) {
      clearInterval(this.horrorMusicTimer);
      this.horrorMusicTimer = null;
    }
    if (!this.ambientNodes || !this.ctx) return;
    const t = this.ctx.currentTime;
    if (this.ambientGain) {
      this.ambientGain.gain.setTargetAtTime(0.0001, t, 0.2);
    }
    const nodes = this.ambientNodes;
    this.ambientNodes = null;
    setTimeout(() => {
      for (const n of nodes) {
        try { n.stop(); n.disconnect(); } catch {}
      }
    }, 350);
  }

  playHeartbeat() {
    this.unlock();
    if (!this.ctx) return;
    this._tone('sine', 68, 32, 0.18, 0.62, 0, 0.008, false, 0.12);
    this._tone('sine', 58, 28, 0.22, 0.46, 0.18, 0.008, false, 0.12);
  }

  _noise(duration, filterType, freqStart, freqEnd, gainPeak, delay = 0, q = 1.0, distort = false, reverb = 0.22, pan = 0) {
    if (!this.ctx || !this.noiseBuffer || this._activeVoices >= 42) return;
    const dur = Math.max(0.015, Number(duration) || 0.05);
    const peak = Math.max(0.001, Number(gainPeak) || 0.001);
    const t = this.ctx.currentTime + Math.max(0, Number(delay) || 0);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    const f0 = Math.max(25, Number(freqStart) || 200);
    const f1 = Math.max(25, Number(freqEnd) || f0);
    filter.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) {
      filter.frequency.exponentialRampToValueAtTime(f1, t + dur);
    }

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + Math.min(0.005, dur * 0.18));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    const nodes = [src, filter, g];
    src.connect(filter);
    if (distort && this.distCurve) {
      const shaper = this.ctx.createWaveShaper();
      shaper.curve = this.distCurve;
      filter.connect(shaper);
      shaper.connect(g);
      nodes.push(shaper);
    } else {
      filter.connect(g);
    }
    nodes.push(...this._connectOut(g, reverb, pan));
    this._bindVoiceCleanup(src, nodes);
    src.start(t);
    src.stop(t + dur + 0.04);
  }

  _tone(type, fStart, fEnd, duration, gainPeak, delay = 0, attack = 0.004, distort = false, reverb = 0.2, pan = 0) {
    if (!this.ctx || this._activeVoices >= 42) return;
    const dur = Math.max(0.015, Number(duration) || 0.05);
    const peak = Math.max(0.001, Number(gainPeak) || 0.001);
    const att = Math.min(Math.max(0.001, Number(attack) || 0.004), dur * 0.45);
    const t = this.ctx.currentTime + Math.max(0, Number(delay) || 0);
    const osc = this.ctx.createOscillator();
    osc.type = type;
    const f0 = Math.max(20, Number(fStart) || 100);
    const f1 = Math.max(20, Number(fEnd) || f0);
    osc.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) {
      osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
    }

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + att);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    const nodes = [osc, g];
    if (distort && this.distCurve) {
      const shaper = this.ctx.createWaveShaper();
      shaper.curve = this.distCurve;
      osc.connect(shaper);
      shaper.connect(g);
      nodes.push(shaper);
    } else {
      osc.connect(g);
    }
    nodes.push(...this._connectOut(g, reverb, pan));
    this._bindVoiceCleanup(osc, nodes);
    osc.start(t);
    osc.stop(t + dur + 0.04);
  }

  // Disturbing FM-modulated monstrous vocal shriek/growl with stereo room reverb & directional panning
  _monsterVocal(carrierStart, carrierEnd, modFreq, modDepth, duration, gainPeak, delay = 0, reverb = 0.35, pan = null) {
    if (!this.ctx || this._activeVoices >= 42) return;
    const dur = Math.max(0.04, Number(duration) || 0.2);
    const peak = Math.max(0.001, Number(gainPeak) || 0.001);
    const t = this.ctx.currentTime + Math.max(0, Number(delay) || 0);
    const carrier = this.ctx.createOscillator();
    const mod = this.ctx.createOscillator();
    const modGain = this.ctx.createGain();
    const shaper = this.ctx.createWaveShaper();
    const bp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    const c0 = Math.max(30, Number(carrierStart) || 120);
    const c1 = Math.max(28, Number(carrierEnd) || 60);
    carrier.type = 'sawtooth';
    carrier.frequency.setValueAtTime(c0, t);
    carrier.frequency.exponentialRampToValueAtTime(c1, t + dur);

    mod.type = 'sawtooth';
    mod.frequency.setValueAtTime(Math.max(1, Number(modFreq) || 40), t);
    modGain.gain.setValueAtTime(Number(modDepth) || 80, t);

    shaper.curve = this.distCurve;
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(Math.min(2800, c0 * 1.9), t);
    bp.Q.value = 1.8;

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + Math.min(0.035, dur * 0.16));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(shaper);
    shaper.connect(bp);
    bp.connect(g);
    const outPan = pan !== null ? Math.max(-0.95, Math.min(0.95, pan)) : (Math.random() - 0.5) * 0.45;
    const extra = this._connectOut(g, reverb, outPan);
    this._bindVoiceCleanup(carrier, [carrier, mod, modGain, shaper, bp, g, ...extra]);

    carrier.start(t);
    mod.start(t);
    carrier.stop(t + dur + 0.04);
    mod.stop(t + dur + 0.04);
  }

  // High-frequency buzzing alien wasp wing flutter (AM-modulated buzz)
  _insectBuzz(freqStart, freqEnd, flutterHz, duration, gainPeak, delay = 0) {
    if (!this.ctx || this._activeVoices >= 42) return;
    const dur = Math.max(0.04, Number(duration) || 0.2);
    const peak = Math.max(0.001, Number(gainPeak) || 0.001);
    const t = this.ctx.currentTime + Math.max(0, Number(delay) || 0);
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const amGain = this.ctx.createGain();
    const bp = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();

    const f0 = Math.max(60, Number(freqStart) || 260);
    const f1 = Math.max(60, Number(freqEnd) || 260);
    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(f0, t);
    osc1.frequency.exponentialRampToValueAtTime(f1, t + dur);
    osc2.frequency.setValueAtTime(f0 * 1.52, t);
    osc2.frequency.exponentialRampToValueAtTime(Math.max(90, f1 * 1.52), t + dur);

    lfo.type = 'sine';
    lfo.frequency.value = flutterHz;
    lfoGain.gain.value = 0.45;
    amGain.gain.value = 0.55;
    lfo.connect(lfoGain);
    lfoGain.connect(amGain.gain);

    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(Math.min(3400, f0 * 3.4), t);
    bp.Q.value = 2.4;

    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + Math.min(0.03, dur * 0.2));
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc1.connect(bp);
    osc2.connect(bp);
    bp.connect(amGain);
    amGain.connect(env);
    const extra = this._connectOut(env, 0.25, (Math.random() - 0.5) * 0.7);
    this._bindVoiceCleanup(osc1, [osc1, osc2, lfo, lfoGain, amGain, bp, env, ...extra]);

    osc1.start(t);
    osc2.start(t);
    lfo.start(t);
    osc1.stop(t + dur + 0.04);
    osc2.stop(t + dur + 0.04);
    lfo.stop(t + dur + 0.04);
  }

  // Rapid chitinous mandible clicking / skittering for crawling Xeno-Mites
  _bugChitter(clicks = 5, baseFreq = 1650, gainPeak = 0.42, spread = 0.042) {
    if (!this.ctx) return;
    const pan = (Math.random() - 0.5) * 0.65;
    for (let i = 0; i < clicks; i++) {
      const d = i * spread + Math.random() * 0.012;
      const f = baseFreq * (0.85 + Math.random() * 0.45);
      this._noise(0.022, 'bandpass', f * 1.6, f * 0.8, gainPeak, d, 4.2, true, 0.18, pan);
      this._tone('square', f, f * 0.55, 0.02, gainPeak * 0.5, d, 0.001, false, 0.15, pan);
    }
  }

  // THUNDEROUS, MULTI-LAYERED, LOUD TACTICAL & PLASMA GUNFIRE WITH STEREO ARENA REVERB
  playWeaponFire(weaponId, overclockLevel = 0) {
    this.unlock();
    if (!this.ctx) return;
    const ocPitch = 1 + overclockLevel * 0.08;
    const jitter = 0.96 + Math.random() * 0.08;

    if (weaponId === 'pulse_rifle') {
      // Heavy punchy assault rifle sub-kick + crisp plasma-bolt snap + loud crack + stereo room tail
      this._tone('sine', 165 * jitter, 34, 0.14, 0.92, 0, 0.001, false, 0.22);
      this._tone('triangle', 340 * jitter, 72, 0.08, 0.55, 0, 0.001, true, 0.25);
      this._noise(0.105, 'bandpass', 1850 * jitter, 360, 0.84, 0, 0.68, true, 0.42);
      this._noise(0.04, 'highpass', 3200, 1500, 0.56, 0, 0.9, false, 0.3);
      // Subtle sci-fi pulse harmonic zing + brass bolt click
      this._tone('sawtooth', 780 * ocPitch * jitter, 220, 0.055, 0.26, 0, 0.001, false, 0.28);
      this._noise(0.28, 'lowpass', 820, 190, 0.3, 0.04, 0.75, false, 0.5);
      if (overclockLevel > 0) {
        this._tone('sawtooth', 640 * ocPitch, 130, 0.14, 0.36, 0, 0.002, true, 0.4);
        this._tone('sine', 1480 * ocPitch, 520, 0.09, 0.24, 0.005, 0.002, false, 0.35);
      }
    } else if (weaponId === 'shotgun') {
      // EARTH-SHAKING 12-GAUGE COMBAT BREACHER + CRISP METALLIC PUMP RACK
      this._tone('sine', 118 * jitter, 20, 0.38, 1.0, 0, 0.001, false, 0.28);
      this._tone('sawtooth', 92 * jitter, 24, 0.26, 0.75, 0, 0.001, true, 0.32);
      this._noise(0.36, 'lowpass', 2400, 145, 0.98, 0, 0.62, true, 0.55);
      this._noise(0.08, 'highpass', 2600, 900, 0.62, 0, 0.85, true, 0.38);
      this._noise(0.52, 'lowpass', 640, 110, 0.38, 0.05, 0.7, false, 0.65);
      if (overclockLevel > 0) {
        this._tone('sawtooth', 420 * ocPitch, 85, 0.22, 0.38, 0, 0.002, true, 0.45);
      }
      // Loud iconic metallic pump rack: CHAK-CHUK!
      this._noise(0.06, 'bandpass', 2400, 1350, 0.42, 0.24, 2.8, false, 0.22);
      this._tone('triangle', 480, 290, 0.05, 0.24, 0.24, 0.002, false, 0.18);
      this._noise(0.07, 'bandpass', 3200, 1650, 0.48, 0.33, 2.6, false, 0.24);
      this._tone('triangle', 620, 860, 0.055, 0.26, 0.33, 0.002, false, 0.2);
    } else if (weaponId === 'smg') {
      // Punchy high-rate electric neon carbine bark
      this._tone('sine', 210 * jitter, 48, 0.08, 0.72, 0, 0.001, false, 0.18);
      this._tone('sawtooth', 520 * ocPitch * jitter, 140, 0.05, 0.32, 0, 0.001, true, 0.22);
      this._noise(0.075, 'bandpass', 2450 * jitter, 680, 0.68, 0, 0.95, true, 0.32);
      this._noise(0.16, 'lowpass', 720, 240, 0.2, 0.025, 0.85, false, 0.36);
    } else if (weaponId === 'railgun') {
      // APOCALYPTIC MAGNETIC RAILGUN THUNDERCLAP + HIGH-VOLTAGE HARMONIC SCREAM
      this._tone('sine', 148, 18, 0.56, 1.0, 0, 0.001, false, 0.38);
      this._tone('sawtooth', 1240 * ocPitch, 58, 0.42, 0.62, 0, 0.001, true, 0.55);
      this._tone('triangle', 2480 * ocPitch, 420, 0.28, 0.38, 0.01, 0.002, false, 0.6);
      this._noise(0.46, 'bandpass', 3200, 180, 0.92, 0, 0.75, true, 0.65);
      this._noise(0.72, 'lowpass', 580, 90, 0.42, 0.07, 0.7, false, 0.72);
    }
  }

  playMelee(hit = false) {
    this.unlock();
    if (!this.ctx) return;
    // Sharp metallic blade whoosh
    this._noise(0.15, 'bandpass', 2600, 420, 0.55, 0, 1.6, false, 0.22);
    this._tone('sine', 420, 140, 0.11, 0.24, 0, 0.004, false, 0.15);
    if (hit) {
      // Heavy wet flesh cleave + sub impact
      this.playBloodGore(true);
      this._tone('sine', 115, 26, 0.22, 0.86, 0.008, 0.002, false, 0.25);
      this._tone('sawtooth', 260, 72, 0.14, 0.42, 0.01, 0.002, true, 0.22);
    }
  }

  // Juicy wet arterial splatter, meaty crunch & carapace pop
  playBloodGore(heavy = false) {
    this.unlock();
    if (!this.ctx) return;
    this._noise(heavy ? 0.3 : 0.16, 'bandpass', 1100, 190, heavy ? 0.78 : 0.48, 0, 1.5, true, 0.28);
    this._noise(heavy ? 0.24 : 0.12, 'bandpass', 2900, 740, heavy ? 0.48 : 0.3, 0.012, 2.3, false, 0.24);
    if (heavy) {
      this._tone('sawtooth', 185, 38, 0.16, 0.52, 0.004, 0.002, true, 0.26);
      this._noise(0.36, 'lowpass', 680, 160, 0.42, 0.045, 1.1, false, 0.32);
    }
  }

  playHitmarker(headshot = false, kill = false) {
    this.unlock();
    if (!this.ctx) return;
    // Ultra-crisp CoD tactical hit tick
    this._noise(0.028, 'bandpass', 3800, 2400, 0.52, 0, 2.8, false, 0.08);
    this._tone('triangle', 1780, 1120, 0.032, 0.36, 0, 0.001, false, 0.1);
    this.playBloodGore(kill || headshot);

    if (headshot) {
      // Unmistakable crystalline cranial crunch + bright resonant headshot ding!
      this._noise(0.085, 'bandpass', 2100, 560, 0.68, 0, 1.7, true, 0.24);
      this._tone('sine', 2480, 1860, 0.19, 0.48, 0.008, 0.001, false, 0.35);
      this._tone('triangle', 3320, 2640, 0.14, 0.32, 0.014, 0.001, false, 0.38);
    }
    if (kill) {
      // Deep satisfying kill-confirm bass thump
      this._tone('sine', 118, 28, 0.24, 0.78, 0.008, 0.002, false, 0.22);
    }
  }

  playScorePopup(combo = 1) {
    this.unlock();
    if (!this.ctx) return;
    // Vibrant escalating neon-arcade kill chime!
    const base = 330 * Math.pow(1.12, Math.min(combo - 1, 6));
    this._tone('triangle', base, base * 1.25, 0.16, 0.32, 0.015, 0.003, false, 0.32);
    this._tone('sine', base * 1.5, base * 1.5, 0.2, 0.24, 0.06, 0.003, false, 0.36);
    if (combo >= 2) {
      this._tone('sawtooth', base * 2.0, base * 2.02, 0.24, 0.22, 0.1, 0.004, false, 0.4);
    }
    if (combo >= 3) {
      this._tone('sine', 96, 36, 0.38, 0.58, 0.04, 0.003, false, 0.3);
    }
  }

  playReload(stage = 'start') {
    this.unlock();
    if (!this.ctx) return;
    if (stage === 'start') {
      // Crisp mag release latch + metallic slide-out
      this._noise(0.06, 'bandpass', 2700, 1050, 0.52, 0, 2.8, false, 0.18);
      this._tone('square', 390, 155, 0.07, 0.24, 0.018, 0.002, false, 0.15);
      this._noise(0.08, 'bandpass', 1550, 650, 0.34, 0.065, 2.0, false, 0.18);
    } else if (stage === 'mid') {
      // Heavy loaded magazine slapped solidly into magwell
      this._tone('sine', 185, 62, 0.1, 0.62, 0, 0.002, false, 0.18);
      this._noise(0.065, 'bandpass', 2350, 1050, 0.54, 0.008, 2.4, false, 0.2);
    } else if (stage === 'end') {
      // Loud heavy steel charging-handle bolt rack (CHAK-CLACK!)
      this._tone('triangle', 175, 74, 0.09, 0.52, 0, 0.002, false, 0.2);
      this._noise(0.07, 'bandpass', 3100, 1600, 0.56, 0.035, 2.8, false, 0.22);
      this._noise(0.065, 'bandpass', 3900, 2100, 0.52, 0.115, 3.2, false, 0.24);
      this._tone('square', 580, 840, 0.048, 0.2, 0.125, 0.002, false, 0.22);
    }
  }

  playDryFire() {
    this.unlock();
    if (!this.ctx) return;
    this._noise(0.03, 'bandpass', 4100, 2500, 0.52, 0, 4.0, false, 0.12);
    this._tone('square', 1020, 460, 0.028, 0.26, 0, 0.001, false, 0.12);
  }

  playMaxAmmoDrop() {
    this.unlock();
    if (!this.ctx) return;
    // Bright shimmering golden power-up spawn beacon
    this._tone('sine', 392, 784, 0.4, 0.34, 0, 0.015, false, 0.45);
    this._tone('triangle', 587.33, 1174.66, 0.45, 0.3, 0.07, 0.015, false, 0.5);
    this._tone('sine', 1567.98, 1567.98, 0.52, 0.24, 0.16, 0.015, false, 0.55);
  }

  playMaxAmmoPickup() {
    this.unlock();
    if (!this.ctx) return;
    // Huge iconic CoD-style MAX AMMO! booming fanfare + rapid ammo rack cascade
    this._tone('sine', 110, 24, 0.68, 0.96, 0, 0.003, false, 0.35);
    this._tone('sawtooth', 146.83, 146.83, 0.48, 0.36, 0.02, 0.008, true, 0.4);
    this._tone('triangle', 293.66, 293.66, 0.42, 0.44, 0.05, 0.008, false, 0.45);
    this._tone('triangle', 440, 440, 0.5, 0.48, 0.13, 0.008, false, 0.48);
    this._tone('triangle', 587.33, 587.33, 0.78, 0.54, 0.22, 0.008, false, 0.55);
    this._tone('sine', 880, 1174.66, 0.82, 0.42, 0.3, 0.008, false, 0.6);
    this._noise(0.09, 'bandpass', 2400, 980, 0.56, 0.03, 2.2, false, 0.24);
    this._noise(0.07, 'bandpass', 3300, 1700, 0.52, 0.14, 2.8, false, 0.24);
    this._noise(0.08, 'bandpass', 3900, 2000, 0.54, 0.24, 3.0, false, 0.26);
  }

  playExplosion() {
    this.unlock();
    if (!this.ctx) return;
    // Massive concussive bass shockwave + tearing debris blast + long arena rumble
    this._tone('sine', 105, 16, 0.95, 1.0, 0, 0.002, false, 0.45);
    this._tone('sawtooth', 76, 18, 0.65, 0.74, 0, 0.002, true, 0.5);
    this._noise(1.1, 'lowpass', 2200, 75, 1.0, 0, 0.55, true, 0.68);
    this._noise(0.58, 'bandpass', 920, 150, 0.6, 0.06, 0.95, true, 0.62);
    this._noise(0.22, 'highpass', 2600, 900, 0.45, 0.01, 0.8, false, 0.42);
  }

  playSlide() {
    this.unlock();
    if (!this.ctx) return;
    this._noise(0.44, 'bandpass', 1450, 280, 0.52, 0, 1.3, false, 0.22);
    this._tone('sine', 145, 48, 0.3, 0.38, 0, 0.005, false, 0.18);
  }

  playJump() {
    this.unlock();
    if (!this.ctx) return;
    this._tone('sine', 110, 210, 0.13, 0.3, 0, 0.004, false, 0.15);
    this._noise(0.09, 'lowpass', 620, 220, 0.26, 0, 1.0, false, 0.15);
  }

  playFootstep(sprinting = false) {
    this.unlock();
    if (!this.ctx) return;
    this._tone('sine', sprinting ? 118 : 92, 34, 0.07, sprinting ? 0.28 : 0.17, 0, 0.002, false, 0.14);
    this._noise(0.05, 'bandpass', sprinting ? 960 : 620, 190, sprinting ? 0.24 : 0.13, 0, 1.4, false, 0.16);
  }

  playPlayerHurt() {
    this.unlock();
    if (!this.ctx) return;
    this._tone('sawtooth', 135, 32, 0.32, 0.78, 0, 0.002, true, 0.25);
    this._noise(0.28, 'bandpass', 1150, 190, 0.72, 0, 1.15, true, 0.28);
  }

  // DISTINCT VARIED ENEMY SCREAMS, BLOOD GORE, & MONSTER VOCALS (Spatialized + No two screams identical!)
  playAlienSound(alienType, kind = 'attack', opts = {}) {
    this.unlock();
    if (!this.ctx) return;
    const v = 0.82 + Math.random() * 0.38; // Organic pitch/formant variation per scream
    const variant = Math.floor(Math.random() * 3);
    const pan = typeof opts.pan === 'number' ? Math.max(-0.95, Math.min(0.95, opts.pan)) : null;
    const vol = typeof opts.vol === 'number' ? Math.max(0.18, Math.min(1.25, opts.vol)) : 1.0;

    // 1. Flying Plasma Wasp — piercing banshee insect shrieks
    if (alienType === 'wasp') {
      if (kind === 'ambient') {
        this._insectBuzz(255 * v, 295 * v, 32, 0.48, 0.34 * vol);
      } else if (kind === 'lunge') {
        this._insectBuzz(360 * v, 980 * v, 52, 0.28, 0.56 * vol);
        this._tone('sawtooth', 1950 * v, 680 * v, 0.22, 0.42 * vol, 0, 0.002, true, 0.36, pan || 0);
      } else if (kind === 'hurt') {
        this.playBloodGore(false);
        this._tone('sawtooth', 1650 * v, 980 * v, 0.16, 0.44 * vol, 0, 0.003, true, 0.32, pan || 0);
        this._insectBuzz(520 * v, 860 * v, 44, 0.16, 0.38 * vol);
      } else if (kind === 'death') {
        this.playBloodGore(true);
        this._tone('sawtooth', 2100 * v, 340 * v, 0.42, 0.56 * vol, 0, 0.003, true, 0.44, pan || 0);
        this._monsterVocal(1450 * v, 280 * v, 110, 290, 0.38, 0.52 * vol, 0.01, 0.42, pan);
        this._noise(0.24, 'highpass', 3200, 950, 0.48 * vol, 0.02, 1.8, true, 0.30, pan || 0);
      } else {
        this._insectBuzz(320 * v, 680 * v, 38, 0.24, 0.52 * vol);
        this._tone('sawtooth', 1350 * v, 420 * v, 0.14, 0.36 * vol, 0.03, 0.002, true, 0.25, pan || 0);
      }
      return;
    }

    // 2. Crawling Xeno-Mite — frantic wet chittering squeals & carapace crunches
    if (alienType === 'crawler') {
      if (kind === 'ambient') {
        this._bugChitter(6, 1850 * v, 0.38 * vol, 0.036);
      } else if (kind === 'lunge') {
        this._bugChitter(5, 2400 * v, 0.54 * vol, 0.02);
        this._monsterVocal(1320 * v, 520 * v, 125, 260, 0.24, 0.48 * vol, 0.01, 0.32, pan);
      } else if (kind === 'hurt') {
        this.playBloodGore(false);
        this._tone('sawtooth', 980 * v, 1480 * v, 0.13, 0.42 * vol, 0, 0.002, true, 0.28, pan || 0);
        this._bugChitter(3, 1650 * v, 0.42 * vol, 0.022);
      } else if (kind === 'death') {
        this.playBloodGore(true);
        this._bugChitter(4, 1300 * v, 0.52 * vol, 0.024);
        this._monsterVocal(1120 * v, 190 * v, 95, 240, 0.34, 0.54 * vol, 0.01, 0.38, pan);
        this._noise(0.18, 'bandpass', 2800, 680, 0.62 * vol, 0, 2.2, true, 0.25, pan || 0);
      } else {
        this._bugChitter(4, 2150 * v, 0.48 * vol, 0.028);
        this._noise(0.18, 'bandpass', 3100, 1200, 0.46 * vol, 0.02, 2.4, true, 0.24, pan || 0);
      }
      return;
    }

    // 3. Larger Alien Horror Screams, Stalking Hisses & Predatory Lunge Shrieks
    if (kind === 'ambient') {
      if (alienType === 'mauler' || alienType === 'tyrant') {
        // Low chest-rattling guttural stalking growl + wet breath
        this._monsterVocal(96 * v, 44 * v, 32, 58, 0.85, 0.40 * vol, 0, 0.52, pan);
        this._noise(0.45, 'bandpass', 620, 240, 0.22 * vol, 0.08, 2.6, false, 0.45, pan || 0);
      } else {
        // Uncanny xenomorph stalking hiss + eerie clicking vocal
        this._noise(0.42, 'bandpass', 2900 * v, 1100, 0.26 * vol, 0, 3.2, true, 0.48, pan || 0);
        this._monsterVocal(780 * v, 240 * v, 96, 210, 0.38, 0.28 * vol, 0.06, 0.46, pan);
      }
      return;
    }

    if (kind === 'lunge') {
      if (alienType === 'mauler' || alienType === 'tyrant') {
        // Terrifying predatory charging bellow!
        this._monsterVocal(168 * v, 46 * v, 48, 130, 0.56, 0.78 * vol, 0, 0.48, pan);
        this._tone('sine', 92, 28, 0.45, 0.65 * vol, 0, 0.004, false, 0.35, pan || 0);
      } else {
        // Blood-curdling sudden banshee ambush shriek!
        this._monsterVocal(1380 * v, 360 * v, 145, 340, 0.38, 0.72 * vol, 0, 0.44, pan);
        this._noise(0.28, 'highpass', 2600, 900, 0.42 * vol, 0.02, 1.8, true, 0.35, pan || 0);
      }
      return;
    }

    if (kind === 'hurt') {
      this.playBloodGore(false);
      if (alienType === 'tyrant' || alienType === 'mauler') {
        this._monsterVocal(195 * v, 82 * v, 42, 95, 0.28, 0.58 * vol, 0, 0.36, pan);
      } else if (alienType === 'spitter') {
        this._monsterVocal(480 * v, 790 * v, 82, 165, 0.22, 0.50 * vol, 0, 0.34, pan);
      } else {
        this._monsterVocal((880 + variant * 180) * v, 340 * v, 115, 240, 0.22, 0.52 * vol, 0, 0.34, pan);
      }
      return;
    }

    if (kind === 'death') {
      this.playBloodGore(true);
      if (alienType === 'tyrant') {
        this._monsterVocal(220 * v, 24 * v, 52, 130, 1.55, 0.94 * vol, 0, 0.65, pan);
        this._monsterVocal(680 * v, 110 * v, 98, 250, 1.12, 0.62 * vol, 0.06, 0.58, pan);
        this._tone('sine', 108, 18, 1.35, 0.92 * vol, 0.02, 0.004, false, 0.48, pan || 0);
      } else if (alienType === 'mauler') {
        this._monsterVocal((175 + variant * 25) * v, 34 * v, 38, 92, 0.82, 0.76 * vol, 0, 0.48, pan);
        this._tone('sawtooth', 260 * v, 58 * v, 0.55, 0.46 * vol, 0.04, 0.006, true, 0.44, pan || 0);
      } else if (alienType === 'spitter') {
        this._monsterVocal(620 * v, 95 * v, 102, 230, 0.62, 0.62 * vol, 0, 0.44, pan);
        this._noise(0.36, 'bandpass', 1800, 320, 0.52 * vol, 0.04, 3.0, false, 0.38, pan || 0);
      } else {
        if (variant === 0) {
          this._monsterVocal(1220 * v, 210 * v, 130, 290, 0.56, 0.64 * vol, 0, 0.44, pan);
        } else if (variant === 1) {
          this._monsterVocal(740 * v, 1380 * v, 110, 250, 0.24, 0.58 * vol, 0, 0.40, pan);
          this._monsterVocal(1320 * v, 180 * v, 125, 280, 0.42, 0.62 * vol, 0.18, 0.44, pan);
        } else {
          this._monsterVocal(960 * v, 145 * v, 145, 310, 0.64, 0.66 * vol, 0, 0.46, pan);
        }
      }
      return;
    }

    if (kind === 'roar') {
      this._monsterVocal(138 * v, 34 * v, 44, 125, 1.48, 0.92 * vol, 0, 0.65, pan);
      this._monsterVocal(460 * v, 115 * v, 102, 245, 1.05, 0.52 * vol, 0.07, 0.55, pan);
      this._tone('sine', 88, 18, 1.32, 0.92 * vol, 0, 0.005, false, 0.5, pan || 0);
      return;
    }

    if (kind === 'spit') {
      this._monsterVocal(380 * v, 840 * v, 72, 135, 0.25, 0.42 * vol, 0, 0.3, pan);
      this._noise(0.24, 'bandpass', 1950, 440, 0.48 * vol, 0.025, 2.1, false, 0.28, pan || 0);
      return;
    }

    if (alienType === 'mauler' || alienType === 'tyrant') {
      this._monsterVocal(135 * v, 50 * v, 38, 76, 0.38, 0.62 * vol, 0, 0.36, pan);
    } else {
      this._monsterVocal(920 * v, 260 * v, 112, 230, 0.28, 0.48 * vol, 0, 0.34, pan);
    }
  }

  // Spine-chilling horror film violin/metal stinger + sub-bass dread boom on close-range ambush!
  playHorrorStinger(intensity = 1.0, pan = 0) {
    this.unlock();
    if (!this.ctx) return;
    const g = Math.max(0.25, Math.min(1.1, intensity));
    // Sub-bass dread impact
    this._tone('sine', 78, 22, 0.62, 0.72 * g, 0, 0.003, false, 0.45, pan);
    // Dissonant tritone / minor-second bowed metal screech
    this._tone('sawtooth', 1480, 1620, 0.44, 0.24 * g, 0, 0.008, true, 0.68, pan - 0.18);
    this._tone('sawtooth', 1568, 1410, 0.48, 0.22 * g, 0.015, 0.008, true, 0.68, pan + 0.18);
    this._noise(0.32, 'bandpass', 3600, 1400, 0.32 * g, 0.01, 4.5, true, 0.55, pan);
  }

  // Wet ripping flesh tear + razor bone-claw scrape when a monster slashes the player
  playClawSlash() {
    this.unlock();
    if (!this.ctx) return;
    this._noise(0.16, 'bandpass', 2400, 520, 0.78, 0, 1.4, true, 0.28, 0);
    this._noise(0.12, 'highpass', 3800, 1600, 0.56, 0.02, 2.2, true, 0.25, 0.15);
    this._tone('sawtooth', 620, 120, 0.15, 0.44, 0, 0.002, true, 0.24, -0.15);
    this._tone('sine', 110, 32, 0.18, 0.72, 0, 0.002, false, 0.2, 0);
  }

  // DISTINCT, LOUD, ENERGETIC SOUND EFFECTS FOR EVERY UPGRADE & WEAPON UNLOCK
  playUpgradeSfx(sfxId) {
    this.unlock();
    if (!this.ctx) return;

    switch (sfxId) {
      case 'upgrade_overclock':
        // High-voltage Overclock turbine spin-up + electric power chord + bass slam
        this._tone('sawtooth', 110, 480, 0.42, 0.48, 0, 0.008, true, 0.45);
        this._noise(0.28, 'bandpass', 900, 4200, 0.42, 0.04, 2.2, false, 0.38);
        this._tone('sine', 124, 34, 0.48, 0.88, 0.32, 0.003, false, 0.38);
        this._tone('triangle', 392, 392, 0.38, 0.42, 0.33, 0.004, false, 0.45);
        this._tone('triangle', 587.33, 587.33, 0.52, 0.44, 0.4, 0.004, false, 0.5);
        this._tone('sine', 784, 1174.66, 0.48, 0.34, 0.46, 0.004, false, 0.55);
        break;

      case 'upgrade_jugger':
        // Heavy Exo-Armor hydraulic lockdown + pressurized seal + resonant titanium chord
        this._tone('sine', 102, 26, 0.44, 0.92, 0, 0.003, false, 0.35);
        this._noise(0.32, 'highpass', 2100, 820, 0.46, 0.05, 1.5, false, 0.28);
        this._tone('sawtooth', 164.8, 164.8, 0.3, 0.34, 0.16, 0.004, true, 0.38);
        this._tone('triangle', 246.94, 246.94, 0.48, 0.42, 0.26, 0.004, false, 0.44);
        this._tone('sine', 329.63, 329.63, 0.52, 0.36, 0.34, 0.004, false, 0.48);
        break;

      case 'upgrade_sleight':
        // Ultra-crisp rapid speed-loader mechanical ratchet cascade!
        for (let i = 0; i < 4; i++) {
          this._noise(0.04, 'bandpass', 2600 + i * 520, 1400, 0.46, i * 0.052, 3.0, false, 0.22);
          this._tone('triangle', 480 * Math.pow(1.2, i), 540 * Math.pow(1.2, i), 0.12, 0.34, i * 0.052, 0.002, false, 0.32);
        }
        break;

      case 'upgrade_doubletap':
        // Twin super-capacitor discharge + double heavy chamber hammer
        this._tone('sawtooth', 240, 840, 0.13, 0.44, 0, 0.002, true, 0.35);
        this._tone('sawtooth', 260, 1040, 0.14, 0.46, 0.11, 0.002, true, 0.38);
        this._tone('sine', 135, 38, 0.26, 0.72, 0.22, 0.003, false, 0.32);
        break;

      case 'upgrade_deadshot':
        // Neon cyber-optic laser zoom + triple target-acquisition lock chime
        this._tone('sine', 280, 1480, 0.2, 0.34, 0, 0.004, false, 0.35);
        this._tone('sine', 1480, 1480, 0.06, 0.38, 0.19, 0.002, false, 0.35);
        this._tone('sine', 1480, 1480, 0.06, 0.38, 0.27, 0.002, false, 0.35);
        this._tone('triangle', 2217.46, 2217.46, 0.42, 0.44, 0.35, 0.002, false, 0.48);
        break;

      case 'upgrade_stamin':
        // High-pressure adrenaline stim hiss + rising turbo synth surge
        this._noise(0.4, 'bandpass', 800, 3800, 0.5, 0, 1.8, false, 0.3);
        this._tone('sine', 85, 240, 0.36, 0.54, 0.03, 0.008, false, 0.32);
        this._tone('triangle', 440, 659.25, 0.34, 0.38, 0.24, 0.005, false, 0.42);
        this._tone('sine', 880, 1318.5, 0.36, 0.3, 0.3, 0.005, false, 0.46);
        break;

      case 'upgrade_ammo':
        this._tone('sine', 145, 40, 0.2, 0.72, 0, 0.002, false, 0.25);
        this._noise(0.1, 'bandpass', 2000, 780, 0.5, 0.02, 2.1, false, 0.22);
        this._noise(0.07, 'bandpass', 3200, 1650, 0.44, 0.13, 2.8, false, 0.24);
        this._tone('triangle', 392, 587.33, 0.32, 0.38, 0.2, 0.004, false, 0.38);
        break;

      case 'weapon_unlock':
        // Heavy armory steel rack unlock + crisp slide rack + triumphant cyber power chord!
        this._noise(0.08, 'bandpass', 2600, 1200, 0.5, 0, 2.5, false, 0.24);
        this._noise(0.09, 'bandpass', 3500, 1600, 0.52, 0.1, 2.8, false, 0.26);
        this._tone('sawtooth', 196, 293.66, 0.36, 0.38, 0.16, 0.004, true, 0.42);
        this._tone('triangle', 392, 587.33, 0.42, 0.4, 0.22, 0.004, false, 0.48);
        this._tone('sine', 110, 34, 0.44, 0.82, 0.22, 0.003, false, 0.35);
        break;

      default:
        this._tone('sawtooth', 120, 86, 0.18, 0.42, 0, 0.004, true, 0.2);
        this._tone('sawtooth', 102, 76, 0.2, 0.36, 0.12, 0.004, true, 0.2);
        break;
    }
  }

  playKillstreak(streakId) {
    this.unlock();
    if (!this.ctx) return;
    if (streakId === 'uav') {
      this._tone('sine', 1046.5, 1567.98, 0.24, 0.42, 0, 0.005, false, 0.48);
      this._tone('sine', 1567.98, 2093, 0.38, 0.38, 0.22, 0.005, false, 0.55);
    } else if (streakId === 'overdrive') {
      this._noise(0.32, 'highpass', 2600, 1100, 0.54, 0, 1.4, false, 0.32);
      this._tone('sawtooth', 96, 420, 0.48, 0.54, 0.05, 0.008, true, 0.45);
      this._tone('sine', 112, 26, 0.52, 0.88, 0.28, 0.003, false, 0.4);
      this._tone('triangle', 523.25, 1046.5, 0.42, 0.42, 0.32, 0.005, false, 0.5);
    } else if (streakId === 'orbital') {
      this._tone('sawtooth', 140, 1480, 0.64, 0.56, 0, 0.015, true, 0.55);
      this._noise(0.58, 'bandpass', 580, 3600, 0.52, 0.05, 1.9, false, 0.5);
      this._tone('sine', 105, 14, 1.48, 1.0, 0.54, 0.003, false, 0.58);
      this._noise(1.45, 'lowpass', 2500, 68, 1.0, 0.54, 0.5, true, 0.72);
    } else if (streakId === 'ready') {
      this._tone('triangle', 523.25, 523.25, 0.14, 0.38, 0, 0.003, false, 0.38);
      this._tone('triangle', 783.99, 783.99, 0.26, 0.44, 0.1, 0.003, false, 0.45);
      this._tone('sine', 1046.5, 1046.5, 0.34, 0.36, 0.18, 0.003, false, 0.5);
    }
  }

  playWaveStart(isBoss = false) {
    this.unlock();
    if (!this.ctx) return;
    if (isBoss) {
      this._tone('sawtooth', 82, 76, 1.32, 0.68, 0, 0.06, true, 0.6);
      this._tone('sawtooth', 123, 114, 1.32, 0.52, 0.04, 0.06, true, 0.6);
      this.playAlienSound('tyrant', 'roar');
    } else {
      this._tone('sawtooth', 98, 90, 0.92, 0.52, 0, 0.05, true, 0.52);
      this._tone('sine', 64, 34, 0.98, 0.72, 0.04, 0.03, false, 0.42);
      this._tone('triangle', 620, 460, 0.3, 0.32, 0.1, 0.004, false, 0.48);
      this._tone('triangle', 620, 460, 0.3, 0.32, 0.44, 0.004, false, 0.48);
    }
  }

  playMaxHealthPickup() {
    this.unlock();
    if (!this.ctx) return;
    // Radiant ascending crystal-harp vitality heal arpeggio + warm sub pulse
    this._tone('sine', 110, 165, 0.32, 0.55, 0, 0.01, false, 0.4);
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, idx) => {
      this._tone('triangle', f, f * 1.01, 0.46, 0.38, idx * 0.065, 0.005, false, 0.58);
      this._tone('sine', f * 2, f * 2, 0.36, 0.18, idx * 0.065 + 0.01, 0.005, false, 0.62);
    });
  }

  playNukeExplosion() {
    this.unlock();
    if (!this.ctx) return;
    // Colossal nuclear detonation: blinding high flash crack + sub-bass drop + cavernous shockwave roar!
    this._tone('sine', 165, 16, 1.85, 1.0, 0, 0.003, false, 0.65);
    this._tone('sawtooth', 120, 22, 1.55, 0.72, 0.02, 0.004, true, 0.70);
    this._noise(1.9, 'lowpass', 3600, 58, 1.0, 0, 0.55, true, 0.82);
    this._noise(0.55, 'highpass', 2400, 820, 0.68, 0.02, 1.4, false, 0.6);
    this._tone('triangle', 880, 1760, 0.65, 0.32, 0.08, 0.01, false, 0.72);
  }
}
