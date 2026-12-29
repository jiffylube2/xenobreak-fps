// High-Impact Realistic Ballistic & Procedural Web Audio Engine for XENOBREAK
// Features physical-acoustic firearm synthesis (Friedlander muzzle shockwaves, supersonic crack,
// asymmetric gunpowder saturation, steel modal bolt/pump mechanics, concrete bunker early reflections,
// ejected brass/hull casing bounces, low-ammo bolt-lock cues, weapon-specific reloads & bullet ricochets),
// stereo arena reverb convolver, visceral gore & alien SFX, and unmistakable upgrade SFX.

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
    this.bossMusicNodes = null;
    this.bossMusicGain = null;
    this.bossMusicTimer = null;
    this.activeBossMusic = null;
    this.menuPianoNodes = null;
    this.menuPianoGain = null;
    this.menuPianoReverbSend = null;
    this.menuPianoTimer = null;
    this.menuPianoActive = false;
    this._wantMenuPiano = false;
    this._pianoReverbBuffer = null;
    this._activeVoices = 0;
    this._gunBanks = {};
    this._shellBanks = null;
    this._lastShellTime = 0;
    this._lastImpactTime = 0;

    // Live Tactical Battle Voice (Sgt. Vance) state
    this.voiceEnabled = true;
    this._preferredVoice = null;
    this._voiceInitialized = false;
    this._voiceLastSpokenAt = 0;
    this._voiceActiveUntil = 0;
    this._voiceCurrentPriority = 0;
    this._voiceCatCooldowns = {};
    this._voiceLastLine = {};
    this._voiceCallback = null;
  }

  unlock() {
    try {
      this._initBattleVoice();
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
        lowShelf.gain.value = 4.2;

        const highShelf = this.ctx.createBiquadFilter();
        highShelf.type = 'highshelf';
        highShelf.frequency.value = 4400;
        highShelf.gain.value = 2.6;

        this.warmCurve = this._makeSoftClipCurve(1.42);
        const warmSat = this.ctx.createWaveShaper();
        warmSat.curve = this.warmCurve;
        warmSat.oversample = '2x';

        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -10;
        comp.knee.value = 10;
        comp.ratio.value = 5.2;
        comp.attack.value = 0.003; // Preserve razor-sharp <3ms supersonic gunfire cracks
        comp.release.value = 0.105;

        const makeup = this.ctx.createGain();
        makeup.gain.value = 1.24;

        // Transparent brickwall output limiter to eliminate digital clipping/crackling during heavy combat
        const limiter = this.ctx.createDynamicsCompressor();
        limiter.threshold.value = -1.5;
        limiter.knee.value = 2.0;
        limiter.ratio.value = 18.0;
        limiter.attack.value = 0.001;
        limiter.release.value = 0.055;

        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : this.volume;

        this.sfxBus.connect(lowShelf);
        lowShelf.connect(highShelf);
        highShelf.connect(warmSat);
        warmSat.connect(comp);
        comp.connect(makeup);
        makeup.connect(limiter);
        limiter.connect(this.master);
        this.master.connect(this.ctx.destination);

        // Parallel Stereo Concrete/Steel Arena Convolver Reverb for rich cinematic space & ballistic tails
        this.reverbSend = this.ctx.createGain();
        this.reverbSend.gain.value = 0.28;
        const convolver = this.ctx.createConvolver();
        convolver.buffer = this._createArenaImpulse(0.68, 2.65);
        const revTone = this.ctx.createBiquadFilter();
        revTone.type = 'lowpass';
        revTone.frequency.value = 3400;
        this.reverbSend.connect(convolver);
        convolver.connect(revTone);
        revTone.connect(lowShelf);

        this.noiseBuffer = this._createNoiseBuffer(3.0);
        this.distCurve = this._makeDistortionCurve(85);
        this._gunBanks = {};
        this._shellBanks = null;

        // Pre-warm the default starter rifle bank on unlock for zero-latency first shot
        this._getGunBank('pulse_rifle');
        this._ensureShellBanks();
      }
      if (this.ctx && (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted')) {
        this.ctx.resume().then(() => {
          if (this._wantMenuPiano && !this.menuPianoActive && !this.ambientNodes && !this.bossMusicNodes) {
            this.startMenuPiano();
          }
        }).catch(() => {});
      } else if (this.ctx && this.ctx.state === 'running' && this._wantMenuPiano && !this.menuPianoActive && !this.ambientNodes && !this.bossMusicNodes) {
        this.startMenuPiano();
      }
      // iOS Safari hardware audio unlock pulse (plays 1 silent sample once per gesture if needed)
      if (this.ctx && !this._iosPrimed) {
        this._iosPrimed = true;
        try {
          const silentBuf = this.ctx.createBuffer(1, 1, this.ctx.sampleRate || 44100);
          const s = this.ctx.createBufferSource();
          s.buffer = silentBuf;
          s.connect(this.ctx.destination);
          s.start(0);
        } catch {}
      }
    } catch {
      // Audio unavailable or blocked; keep gameplay running silently
    }
  }

  setMuted(m) {
    this.muted = m;
    if (m) this.stopBattleVoice();
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
  }

  setVolume(v) {
    const clamped = Math.max(0, Math.min(1, Number(v) || 0));
    this.volume = clamped;
    if (clamped > 0 && this.muted) {
      this.muted = false;
    }
    if (clamped <= 0.005) this.stopBattleVoice();
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.025);
    }
  }

  setVoiceEnabled(enabled) {
    this.voiceEnabled = Boolean(enabled);
    if (!this.voiceEnabled) this.stopBattleVoice();
  }

  setVoiceCallback(cb) {
    this._voiceCallback = typeof cb === 'function' ? cb : null;
  }

  playUiTick() {
    if (this.muted || this.volume <= 0.005 || !this.ctx || !this.sfxBus || this.ctx.state !== 'running') return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(280, now + 0.035);
      g.gain.setValueAtTime(0.08, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);
      osc.connect(g);
      g.connect(this.sfxBus);
      osc.onended = () => {
        try { osc.disconnect(); } catch {}
        try { g.disconnect(); } catch {}
      };
      osc.start(now);
      osc.stop(now + 0.045);
    } catch {}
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

  // Synthesize stereo concrete & steel tactical bunker impulse response with realistic early reflections
  _createArenaImpulse(duration = 0.68, decay = 2.65) {
    const sr = this.ctx.sampleRate;
    const len = Math.floor(sr * duration);
    const buf = this.ctx.createBuffer(2, len, sr);
    const tapTimesL = [0.011, 0.023, 0.039, 0.061, 0.094];
    const tapTimesR = [0.014, 0.029, 0.047, 0.072, 0.108];
    const tapGains = [0.55, 0.42, 0.30, 0.21, 0.14];

    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      const taps = ch === 0 ? tapTimesL : tapTimesR;
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const progress = i / len;
        const env = Math.pow(1 - progress, decay);
        const white = Math.random() * 2 - 1;
        // Progressive air + concrete HF damping over tail lifetime
        const alpha = 0.42 - progress * 0.34;
        lp += alpha * (white - lp);
        data[i] = lp * env * 0.52;
      }
      // Stamp diffused concrete wall early reflections
      for (let tIdx = 0; tIdx < taps.length; tIdx++) {
        const start = Math.floor(sr * taps[tIdx]);
        const spread = Math.floor(sr * 0.0045);
        for (let j = 0; j < spread && start + j < len; j++) {
          const w = (1 - j / spread) * tapGains[tIdx];
          data[start + j] += (Math.random() * 2 - 1) * w * 0.45;
        }
      }
    }
    return buf;
  }

  // ===== REALISTIC PHYSICAL-ACOUSTIC FIREARM PCM SYNTHESIS =====

  _getGunBank(weaponId) {
    if (!this.ctx) return null;
    const key = (weaponId === 'shotgun' || weaponId === 'smg' || weaponId === 'railgun' || weaponId === 'deagle_akimbo') ? weaponId : 'pulse_rifle';
    if (!this._gunBanks[key]) {
      const count = (key === 'shotgun' || key === 'railgun') ? 3 : 4;
      const bank = [];
      for (let i = 0; i < count; i++) {
        bank.push(this._synthesizeGunshotBuffer(key, i));
      }
      this._gunBanks[key] = bank;
    }
    return this._gunBanks[key];
  }

  _ensureShellBanks() {
    if (!this.ctx || this._shellBanks) return this._shellBanks;
    this._shellBanks = {
      brass: [
        this._synthesizeShellBuffer('brass', 0),
        this._synthesizeShellBuffer('brass', 1),
        this._synthesizeShellBuffer('brass', 2),
      ],
      hull: [
        this._synthesizeShellBuffer('hull', 0),
        this._synthesizeShellBuffer('hull', 1),
      ],
    };
    return this._shellBanks;
  }

  // Synthesize a complete stereo firearm discharge (Friedlander shockwave + supersonic crack +
  // asymmetric gunpowder bark + steel modal action + stereo concrete bunker reflections & tail)
  _synthesizeGunshotBuffer(weaponId, variantIndex = 0) {
    const sr = this.ctx.sampleRate || 44100;
    const vJitter = 0.94 + ((variantIndex * 0.043 + Math.random() * 0.06) % 0.12);

    const profiles = {
      // VX-47 PULSE: Heavy 7.62mm NATO military battle rifle (deep chest thump + gritty low-mid bark)
      pulse_rifle: {
        duration: 0.58,
        riseTime: 0.00028,
        tPos: 0.0052 * vJitter,
        shockDecay: 1.48,
        shockAmp: 1.05,
        subFreq: 64 * vJitter,
        subDecay: 0.048,
        subAmp: 0.88,
        crackDecay: 0.0085,
        crackAmp: 0.92,
        crackHp: 980,
        bodyStartHz: 1380 * vJitter,
        bodyEndHz: 185,
        bodyQ: 0.84,
        bodyDecay: 0.068,
        bodyAmp: 1.92,
        crackleProb: 0.026,
        crackleDecay: 0.032,
        crackleAmp: 0.42,
        drivePos: 2.75,
        driveNeg: 2.0,
        boltEvents: [
          { t: 0.0006, baseHz: 980, amp: 0.24, decay: 0.007 },
          { t: 0.018, baseHz: 540 * vJitter, amp: 0.36, decay: 0.016 },
          { t: 0.050, baseHz: 660 * vJitter, amp: 0.28, decay: 0.014 },
        ],
        tailDecay: 0.175,
        tailAmp: 0.50,
        tailStartHz: 740,
        tailEndHz: 112,
        reflScale: 0.48,
        normPeak: 0.96,
      },
      // M880 BREACHER: Deep, booming 12-gauge military combat shotgun (massive sub slam + heavy low-mid roar)
      shotgun: {
        duration: 0.92,
        riseTime: 0.00038,
        tPos: 0.0094 * vJitter,
        shockDecay: 1.32,
        shockAmp: 1.25,
        subFreq: 44 * vJitter,
        subDecay: 0.092,
        subAmp: 1.15,
        crackDecay: 0.015,
        crackAmp: 0.98,
        crackHp: 720,
        bodyStartHz: 1050 * vJitter,
        bodyEndHz: 95,
        bodyQ: 0.72,
        bodyDecay: 0.125,
        bodyAmp: 2.25,
        crackleProb: 0.038,
        crackleDecay: 0.064,
        crackleAmp: 0.56,
        drivePos: 3.3,
        driveNeg: 2.35,
        boltEvents: [
          { t: 0.0007, baseHz: 740, amp: 0.30, decay: 0.010 },
          { t: 0.026, baseHz: 430 * vJitter, amp: 0.34, decay: 0.020 },
        ],
        tailDecay: 0.29,
        tailAmp: 0.72,
        tailStartHz: 600,
        tailEndHz: 76,
        reflScale: 0.58,
        normPeak: 0.99,
      },
      // KR-9 VECTOR: Heavy .45 ACP tactical military SMG (punchy, deep, aggressive rapid-fire thump)
      smg: {
        duration: 0.38,
        riseTime: 0.00024,
        tPos: 0.0033 * vJitter,
        shockDecay: 1.65,
        shockAmp: 0.90,
        subFreq: 86 * vJitter,
        subDecay: 0.030,
        subAmp: 0.72,
        crackDecay: 0.0058,
        crackAmp: 0.90,
        crackHp: 1320,
        bodyStartHz: 1780 * vJitter,
        bodyEndHz: 275,
        bodyQ: 0.92,
        bodyDecay: 0.042,
        bodyAmp: 1.72,
        crackleProb: 0.022,
        crackleDecay: 0.022,
        crackleAmp: 0.36,
        drivePos: 2.45,
        driveNeg: 1.85,
        boltEvents: [
          { t: 0.0005, baseHz: 1180, amp: 0.24, decay: 0.006 },
          { t: 0.012, baseHz: 720 * vJitter, amp: 0.36, decay: 0.011 },
          { t: 0.028, baseHz: 860 * vJitter, amp: 0.30, decay: 0.010 },
        ],
        tailDecay: 0.115,
        tailAmp: 0.38,
        tailStartHz: 860,
        tailEndHz: 145,
        reflScale: 0.40,
        normPeak: 0.92,
      },
      // X-99 RAIL: Earth-shaking .50 BMG military anti-materiel cannon (colossal bass boom + heavy steel ring)
      railgun: {
        duration: 1.18,
        riseTime: 0.00026,
        tPos: 0.0112 * vJitter,
        shockDecay: 1.22,
        shockAmp: 1.32,
        subFreq: 36 * vJitter,
        subDecay: 0.145,
        subAmp: 1.25,
        crackDecay: 0.020,
        crackAmp: 1.05,
        crackHp: 820,
        bodyStartHz: 1520 * vJitter,
        bodyEndHz: 76,
        bodyQ: 0.74,
        bodyDecay: 0.165,
        bodyAmp: 2.35,
        crackleProb: 0.042,
        crackleDecay: 0.09,
        crackleAmp: 0.58,
        drivePos: 3.45,
        driveNeg: 2.5,
        boltEvents: [
          { t: 0.0006, baseHz: 560, amp: 0.38, decay: 0.018 },
          { t: 0.010, baseHz: 1180 * vJitter, amp: 0.30, decay: 0.034 },
        ],
        railRing: true,
        tailDecay: 0.42,
        tailAmp: 0.80,
        tailStartHz: 740,
        tailEndHz: 62,
        reflScale: 0.65,
        normPeak: 0.99,
      },
      // DUAL DESERT EAGLES (.50 AE): Louder, hyper-realistic modern semi-auto handgun report
      // (instantaneous supersonic uncorking CRACK, short-barrel overpressure blast, dry propellant bark, crisp steel slide snap)
      deagle_akimbo: {
        duration: 0.68,
        riseTime: 0.00016,
        tPos: 0.0042 * vJitter,
        shockDecay: 1.55,
        shockAmp: 1.42,
        subFreq: 74 * vJitter,
        subDecay: 0.042,
        subAmp: 1.02,
        crackDecay: 0.0095,
        crackAmp: 1.48,
        crackHp: 1350,
        bodyStartHz: 2450 * vJitter,
        bodyEndHz: 240,
        bodyQ: 0.88,
        bodyDecay: 0.052,
        bodyAmp: 2.38,
        crackleProb: 0.046,
        crackleDecay: 0.030,
        crackleAmp: 0.64,
        drivePos: 3.40,
        driveNeg: 2.45,
        boltEvents: [
          { t: 0.0003, baseHz: 1550, amp: 0.30, decay: 0.005 },
          { t: 0.015, baseHz: 940 * vJitter, amp: 0.44, decay: 0.012 },
          { t: 0.048, baseHz: 1280 * vJitter, amp: 0.36, decay: 0.011 },
        ],
        tailDecay: 0.21,
        tailAmp: 0.54,
        tailStartHz: 1120,
        tailEndHz: 145,
        reflScale: 0.58,
        normPeak: 0.99,
      },
    };

    const p = profiles[weaponId] || profiles.pulse_rifle;
    const len = Math.floor(sr * p.duration);
    const dry = new Float32Array(len);
    const mech = new Float32Array(len);

    // Filter state variables (Cytomic TPT 2-pole SVF for combustion body, 1-pole filters for crack/sub/tail)
    let bIc1 = 0;
    let bIc2 = 0;
    let crackLp = 0;
    let subLp = 0;
    let tailLp = 0;
    let pink0 = 0;
    let pink1 = 0;
    let pink2 = 0;

    const crackAlpha = Math.exp((-2 * Math.PI * Math.min(sr * 0.42, p.crackHp)) / sr);
    const subAlpha = 1 - Math.exp((-2 * Math.PI * Math.min(sr * 0.42, p.subFreq * 1.45)) / sr);
    const kBody = 1 / p.bodyQ;
    const invSr = 1 / sr;

    // Precompute damped modal ratios for heavy gunmetal steel action & deep anti-materiel barrel ring
    const steelRatios = [1.0, 1.63, 2.57, 3.89, 5.41];
    const railFreqs = [340 * vJitter, 695 * vJitter, 1240 * vJitter, 1980 * vJitter, 2860 * vJitter];

    // Update filter coefficients at control rate (every 16 samples = ~3 kHz) for 10x faster zero-hitch synthesis
    let a1 = 0, a2 = 0, a3 = 0, tAlpha = 0.05;
    const subDecayStep = Math.exp(-invSr / p.subDecay);
    const crackDecayStep = Math.exp(-invSr / p.crackDecay);
    const crackleDecayStep = Math.exp(-invSr / p.crackleDecay);
    const bodyDecayStep = Math.exp(-invSr / p.bodyDecay);
    const tailDecayStep = Math.exp(-invSr / p.tailDecay);
    let subEnv = 1.0;
    let crackEnv = 1.0;
    let crackleEnv = 1.0;
    let bodyEnv = 1.0;
    let tailEnv = 1.0;
    const shockEndSample = Math.min(len, Math.ceil(p.tPos * 7.5 * sr));
    const crackleEndSample = Math.min(len, Math.ceil(p.crackleDecay * 4.5 * sr));
    const tailStartSample = Math.floor(0.008 * sr);
    const subWaveEndSample = Math.floor(0.012 * sr);
    const twoPiSub = 2 * Math.PI * p.subFreq * invSr;

    for (let i = 0; i < len; i++) {
      const t = i * invSr;
      const white = Math.random() * 2 - 1;

      // Fast 3-pole pink noise approximation for realistic turbulent propellant roar
      pink0 = 0.997 * pink0 + white * 0.029;
      pink1 = 0.985 * pink1 + white * 0.062;
      pink2 = 0.950 * pink2 + white * 0.140;
      const pink = (pink0 + pink1 + pink2 + white * 0.18) * 1.65;

      // Control-rate filter cutoff updates (every 16 samples)
      if ((i & 15) === 0) {
        if (bodyEnv > 0.0008) {
          const fc = Math.min(sr * 0.42, p.bodyEndHz + (p.bodyStartHz - p.bodyEndHz) * Math.exp(-t / (p.bodyDecay * 0.42)));
          const g = Math.tan(Math.PI * fc * invSr);
          a1 = 1 / (1 + g * (g + kBody));
          a2 = g * a1;
          a3 = g * a2;
        }
        if (i >= tailStartSample) {
          const tailFc = Math.min(sr * 0.42, p.tailEndHz + (p.tailStartHz - p.tailEndHz) * Math.exp(-t / (p.tailDecay * 0.55)));
          tAlpha = 1 - Math.exp(-2 * Math.PI * tailFc * invSr);
        }
      }

      // 1) Friedlander Muzzle Overpressure Blast Wave (authentic asymmetric N-wave shockfront)
      let shock = 0;
      if (i < shockEndSample) {
        if (t < p.riseTime) {
          shock = t / p.riseTime;
        } else {
          const u = (t - p.riseTime) / p.tPos;
          shock = (1 - u) * Math.exp(-p.shockDecay * u);
        }
        shock *= p.shockAmp;
      }

      // Secondary Mach shockwave doublet for hypersonic railgun slug
      if (p.railRing && t >= 0.0052 && t < 0.028) {
        const tm = t - 0.0052;
        const um = tm / 0.0026;
        shock += (1 - um) * Math.exp(-1.9 * um) * 0.72;
      }

      // 2) Tight Low-End Muzzle Pressure Thump (filtered impulse + tight damped chest body, not an 808 sine)
      const subExc = (i < subWaveEndSample ? (Math.sin(twoPiSub * i) * 0.75 + pink * 0.55) : pink * 0.45) * subEnv;
      subLp += subAlpha * (subExc - subLp);
      const subLayer = subLp * p.subAmp;
      subEnv *= subDecayStep;

      // 3) Supersonic Uncorking Crack (razor-sharp high-passed broadband burst)
      crackLp = crackAlpha * crackLp + (1 - crackAlpha) * white;
      const crackHpOut = white - crackLp;
      let crackLayer = crackHpOut * crackEnv * p.crackAmp;
      crackEnv *= crackDecayStep;

      // 4) Gunpowder Micro-Crackle (sparse velvet impulses that give real smokeless powder its dry tear)
      if (i < crackleEndSample) {
        if (Math.random() < p.crackleProb * crackleEnv) {
          crackLayer += (Math.random() > 0.5 ? 1 : -1) * (0.65 + Math.random() * 0.7) * crackleEnv * p.crackleAmp;
        }
        crackleEnv *= crackleDecayStep;
      }

      // 5) Turbulent Propellant Combustion Bark (Cytomic TPT SVF sweeping bandpass as muzzle gas expands)
      let bodyLayer = 0;
      if (bodyEnv > 0.0008) {
        const v3 = pink - bIc2;
        const v1 = a1 * bIc1 + a2 * v3;
        const v2 = bIc2 + a2 * bIc1 + a3 * v3;
        bIc1 = 2 * v1 - bIc1;
        bIc2 = 2 * v2 - bIc2;
        bodyLayer = v1 * bodyEnv * p.bodyAmp;
        bodyEnv *= bodyDecayStep;
      }

      // 6) Distant Rolling Low-Passed Thunder / Propellant Tail
      let tailLayer = 0;
      if (i >= tailStartSample) {
        const ramp = Math.min(1, (t - 0.008) / 0.022);
        tailLp += tAlpha * (pink - tailLp);
        tailLayer = tailLp * tailEnv * ramp * p.tailAmp;
        tailEnv *= tailDecayStep;
      }

      // Asymmetric acoustic overload / hot-mic waveshaping on core muzzle discharge
      const rawCore = shock + subLayer + crackLayer + bodyLayer;
      const shapedCore = rawCore >= 0
        ? Math.tanh(rawCore * p.drivePos)
        : Math.tanh(rawCore * p.driveNeg) * 0.88;

      dry[i] = shapedCore + tailLayer;
    }

    // 7) Mechanical Gunmetal Action (dedicated damped-phasor modal loops over active sample windows)
    for (let e = 0; e < p.boltEvents.length; e++) {
      const ev = p.boltEvents[e];
      const startIdx = Math.max(0, Math.floor(ev.t * sr));
      const endIdx = Math.min(len, Math.ceil((ev.t + ev.decay * 5.5) * sr));
      const impEnd = Math.min(endIdx, startIdx + Math.floor(0.0022 * sr));
      for (let i = startIdx; i < impEnd; i++) {
        const frac = 1 - (i - startIdx) / Math.max(1, impEnd - startIdx);
        mech[i] += (Math.random() * 2 - 1) * frac * 0.9 * ev.amp;
      }
      for (let m = 0; m < steelRatios.length; m++) {
        const mf = ev.baseHz * steelRatios[m];
        if (mf >= sr * 0.44) continue;
        const w = 2 * Math.PI * mf * invSr;
        const decayTau = (ev.decay * (1.15 - m * 0.16)) / 2;
        const r = Math.exp(-invSr / Math.max(0.002, decayTau));
        const cosW = Math.cos(w) * r;
        const sinW = Math.sin(w) * r;
        const modeAmp = (0.28 / (1 + m * 0.45)) * ev.amp;
        let re = 1.0, im = 0.0;
        for (let i = startIdx; i < endIdx; i++) {
          mech[i] += im * modeAmp;
          const nRe = re * cosW - im * sinW;
          im = re * sinW + im * cosW;
          re = nRe;
        }
      }
    }

    // Titanium electromagnetic accelerator rail ringing + thermal gas vent hiss for X-99 Railgun
    if (p.railRing) {
      const ringEnd = Math.min(len, Math.floor(0.42 * sr));
      for (let rIdx = 0; rIdx < railFreqs.length; rIdx++) {
        const rf = railFreqs[rIdx];
        if (rf >= sr * 0.44) continue;
        const w = 2 * Math.PI * rf * invSr;
        const r = Math.exp(-invSr / Math.max(0.02, (0.105 * (0.14 - rIdx * 0.02)) / (0.105 + 0.14 - rIdx * 0.02)));
        const cosW = Math.cos(w) * r;
        const sinW = Math.sin(w) * r;
        const modeAmp = 0.11 / (1 + rIdx * 0.4);
        let re = 1.0, im = 0.0;
        const rampSamples = Math.max(1, Math.floor(0.0025 * sr));
        for (let i = 0; i < ringEnd; i++) {
          const ramp = i < rampSamples ? i / rampSamples : 1.0;
          mech[i] += im * modeAmp * ramp;
          const nRe = re * cosW - im * sinW;
          im = re * sinW + im * cosW;
          re = nRe;
        }
      }
      // High-pressure thermal barrel vent hiss after massive rail discharge
      const vStart = Math.floor(0.21 * sr);
      const vEnd = Math.min(len, Math.floor(0.56 * sr));
      let vLp = 0;
      for (let i = vStart; i < vEnd; i++) {
        const vt = (i - vStart) * invSr;
        const vEnv = Math.sin(Math.min(1, vt / 0.05) * Math.PI * 0.5) * Math.exp(-vt / 0.095);
        const w = Math.random() * 2 - 1;
        vLp = crackAlpha * vLp + (1 - crackAlpha) * w;
        mech[i] += (w - vLp) * vEnv * 0.16;
      }
    }

    // 8) Stereo Concrete & Steel Bunker Early Reflections + Diffuse Slapback
    const buf = this.ctx.createBuffer(2, len, sr);
    const outL = buf.getChannelData(0);
    const outR = buf.getChannelData(1);

    const tapsL = [
      { delay: Math.floor(sr * (0.013 + variantIndex * 0.0007)), gain: 0.30 * p.reflScale, damp: 0.55 },
      { delay: Math.floor(sr * 0.031), gain: 0.23 * p.reflScale, damp: 0.36 },
      { delay: Math.floor(sr * 0.058), gain: 0.18 * p.reflScale, damp: 0.24 },
      { delay: Math.floor(sr * 0.096), gain: 0.13 * p.reflScale, damp: 0.16 },
      { delay: Math.floor(sr * 0.148), gain: 0.09 * p.reflScale, damp: 0.11 },
    ];
    const tapsR = [
      { delay: Math.floor(sr * (0.017 + variantIndex * 0.0006)), gain: 0.30 * p.reflScale, damp: 0.52 },
      { delay: Math.floor(sr * 0.037), gain: 0.22 * p.reflScale, damp: 0.34 },
      { delay: Math.floor(sr * 0.067), gain: 0.17 * p.reflScale, damp: 0.22 },
      { delay: Math.floor(sr * 0.112), gain: 0.12 * p.reflScale, damp: 0.15 },
      { delay: Math.floor(sr * 0.169), gain: 0.085 * p.reflScale, damp: 0.10 },
    ];

    const stateL = new Float32Array(tapsL.length);
    const stateR = new Float32Array(tapsR.length);
    let dcPrevInL = 0, dcPrevOutL = 0;
    let dcPrevInR = 0, dcPrevOutR = 0;
    let maxAbs = 0.0001;

    for (let i = 0; i < len; i++) {
      let reflL = 0;
      let reflR = 0;
      for (let k = 0; k < tapsL.length; k++) {
        const idxL = i - tapsL[k].delay;
        if (idxL >= 0) {
          stateL[k] += tapsL[k].damp * (dry[idxL] - stateL[k]);
          reflL += stateL[k] * tapsL[k].gain;
        }
        const idxR = i - tapsR[k].delay;
        if (idxR >= 0) {
          stateR[k] += tapsR[k].damp * (dry[idxR] - stateR[k]);
          reflR += stateR[k] * tapsR[k].gain;
        }
      }

      // Direct core centered + mechanical action subtly right-biased (ejection/bolt port on right)
      const rawL = dry[i] + mech[i] * 0.82 + reflL;
      const rawR = dry[i] + mech[i] * 1.05 + reflR;

      // 1-pole DC blocker (~22Hz) so asymmetric clipping leaves zero DC pop
      const yL = rawL - dcPrevInL + 0.996 * dcPrevOutL;
      dcPrevInL = rawL;
      dcPrevOutL = yL;
      const yR = rawR - dcPrevInR + 0.996 * dcPrevOutR;
      dcPrevInR = rawR;
      dcPrevOutR = yR;

      outL[i] = yL;
      outR[i] = yR;
      const aL = Math.abs(yL);
      const aR = Math.abs(yR);
      if (aL > maxAbs) maxAbs = aL;
      if (aR > maxAbs) maxAbs = aR;
    }

    // Normalize cleanly to target peak + smooth 20ms tail fade-out
    const scale = p.normPeak / maxAbs;
    const fadeLen = Math.min(Math.floor(sr * 0.022), Math.floor(len * 0.2));
    for (let i = 0; i < len; i++) {
      let env = scale;
      if (i >= len - fadeLen) {
        env *= (len - i) / fadeLen;
      }
      outL[i] *= env;
      outR[i] *= env;
    }

    return buf;
  }

  // Synthesize realistic ejected brass shell casing or 12-gauge plastic/brass hull bouncing on concrete
  _synthesizeShellBuffer(kind = 'brass', variant = 0) {
    const sr = this.ctx.sampleRate || 44100;
    const duration = kind === 'hull' ? 0.34 : 0.28;
    const len = Math.floor(sr * duration);
    const buf = this.ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    const invSr = 1 / sr;
    const vPitch = 0.92 + variant * 0.075 + Math.random() * 0.04;

    // 3-4 physically decaying concrete micro-bounces
    const bounces = kind === 'hull'
      ? [
          { t: 0.0, amp: 1.0 },
          { t: 0.095 + variant * 0.015, amp: 0.56 },
          { t: 0.165 + variant * 0.018, amp: 0.30 },
          { t: 0.215 + variant * 0.014, amp: 0.15 },
        ]
      : [
          { t: 0.0, amp: 1.0 },
          { t: 0.078 + variant * 0.014, amp: 0.60 },
          { t: 0.132 + variant * 0.016, amp: 0.34 },
          { t: 0.172 + variant * 0.012, amp: 0.18 },
        ];

    // Inharmonic thin-walled brass cylinder modes vs hollow polymer 12ga shotgun hull + brass base
    const modes = kind === 'hull'
      ? [
          { f: 420 * vPitch, d: 0.014, a: 0.62 },
          { f: 785 * vPitch, d: 0.011, a: 0.45 },
          { f: 1390 * vPitch, d: 0.008, a: 0.32 },
          { f: 3920 * vPitch, d: 0.016, a: 0.24 },
          { f: 6450 * vPitch, d: 0.012, a: 0.16 },
        ]
      : [
          { f: 3580 * vPitch, d: 0.022, a: 0.52 },
          { f: 5290 * vPitch, d: 0.019, a: 0.65 },
          { f: 7420 * vPitch, d: 0.016, a: 0.56 },
          { f: 9980 * vPitch, d: 0.012, a: 0.38 },
          { f: 12650 * vPitch, d: 0.009, a: 0.22 },
        ];

    let maxAbs = 0.0001;
    for (let i = 0; i < len; i++) {
      const t = i * invSr;
      let s = 0;
      for (let b = 0; b < bounces.length; b++) {
        const dt = t - bounces[b].t;
        if (dt >= 0 && dt < 0.09) {
          let hit = dt < 0.0012 ? (Math.random() * 2 - 1) * (1 - dt / 0.0012) * 0.35 : 0;
          for (let m = 0; m < modes.length; m++) {
            const md = modes[m];
            if (md.f < sr * 0.45) {
              hit += Math.sin(2 * Math.PI * md.f * dt + b * 1.1) * Math.exp(-dt / md.d) * md.a;
            }
          }
          s += hit * bounces[b].amp;
        }
      }
      data[i] = s;
      const a = Math.abs(s);
      if (a > maxAbs) maxAbs = a;
    }

    const scale = 0.85 / maxAbs;
    const fadeLen = Math.min(Math.floor(sr * 0.015), Math.floor(len * 0.2));
    for (let i = 0; i < len; i++) {
      let env = scale;
      if (i >= len - fadeLen) env *= (len - i) / fadeLen;
      data[i] *= env;
    }
    return buf;
  }

  // Play a pre-synthesized AudioBuffer with pitch micro-variation, stereo pan, reverb send, & voice cleanup
  _playBuffer(buffer, gainVal = 1.0, delay = 0, playbackRate = 1.0, reverbAmt = 0.2, pan = 0, highpassHz = 0, lowpassHz = 0, priority = false) {
    if (this.muted || this.volume <= 0.005 || !this.ctx || this.ctx.state !== 'running' || !buffer) return;
    if (!priority && this._activeVoices >= 42) return;
    if (priority && this._activeVoices >= 54) return;
    const t = this.ctx.currentTime + Math.max(0, Number(delay) || 0);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = Math.max(0.45, Math.min(2.2, Number(playbackRate) || 1.0));

    let cur = src;
    const nodes = [src];
    if (highpassHz > 20) {
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = highpassHz;
      cur.connect(hp);
      cur = hp;
      nodes.push(hp);
    }
    if (lowpassHz > 80) {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = lowpassHz;
      cur.connect(lp);
      cur = lp;
      nodes.push(lp);
    }

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.001, Number(gainVal) || 0.001), t);
    cur.connect(g);
    nodes.push(g);
    nodes.push(...this._connectOut(g, reverbAmt, pan));
    this._bindVoiceCleanup(src, nodes);
    src.start(t);
  }

  // Realistic inharmonic gunmetal click/clack modal burst (for reloads, bolt locks, dry fire, pump action)
  _metalClick(baseHz = 1200, duration = 0.045, gainPeak = 0.35, delay = 0, reverb = 0.16, pan = 0.06) {
    if (this.muted || this.volume <= 0.005 || !this.ctx || this.ctx.state !== 'running' || this._activeVoices >= 44) return;
    const t = this.ctx.currentTime + Math.max(0, Number(delay) || 0);
    const dur = Math.max(0.015, Number(duration) || 0.04);
    const peak = Math.max(0.001, Number(gainPeak) || 0.25);

    // Tight high-frequency steel impact burst + 3 inharmonic damped steel partials
    this._noise(Math.min(0.025, dur * 0.55), 'bandpass', Math.min(6200, baseHz * 2.4), Math.max(400, baseHz * 1.1), peak * 0.72, delay, 3.2, false, reverb, pan);

    const ratios = [1.0, 1.71, 2.83];
    for (let i = 0; i < ratios.length; i++) {
      if (this._activeVoices >= 46) break;
      const osc = this.ctx.createOscillator();
      osc.type = i === 0 ? 'triangle' : 'sine';
      const freq = Math.min(9500, Math.max(120, baseHz * ratios[i]));
      osc.frequency.setValueAtTime(freq, t);
      const g = this.ctx.createGain();
      const pDur = dur * (1.0 - i * 0.22);
      const pGain = peak * (0.34 / (1 + i * 0.55));
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(pGain, t + 0.0012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + pDur);
      osc.connect(g);
      const extra = this._connectOut(g, reverb, pan);
      this._bindVoiceCleanup(osc, [osc, g, ...extra]);
      osc.start(t);
      osc.stop(t + pDur + 0.02);
    }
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
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      this._activeVoices = Math.max(0, this._activeVoices - 1);
      for (const n of nodes) {
        try { n.disconnect(); } catch {}
      }
    };
    srcNode.onended = cleanup;
    // Failsafe timer prevents stuck voice counts if Safari/WebKit drops onended during backgrounding
    setTimeout(cleanup, 6500);
  }

  // Synthesize a haunting, slightly detuned abandoned-hall acoustic horror piano note
  // with felt-hammer transient, steel-string inharmonic partials, dynamic dark lowpass bloom,
  // subtle eerie pitch sag, stereo keyboard panning, and deep cathedral reverb send.
  _playEeriePianoNote(freq, velocity = 0.24, duration = 3.8, delay = 0, pan = 0, detuneCents = 5.5) {
    if (
      this.muted ||
      this.volume <= 0.005 ||
      !this.ctx ||
      this.ctx.state !== 'running' ||
      !this.menuPianoGain ||
      this._activeVoices >= 42
    ) {
      return;
    }
    const f0 = Math.max(27.5, Number(freq) || 220);
    const dur = Math.max(0.45, Number(duration) || 3.2);
    const vel = Math.max(0.01, Math.min(0.65, Number(velocity) || 0.22));
    const t = this.ctx.currentTime + Math.max(0, Number(delay) || 0);

    // Subtle pitch sag over the decay tail gives the eerie warped/haunted piano feel
    const sagRatio = f0 > 320 ? 0.9945 : 0.9965;
    const detuneRatio = Math.pow(2, detuneCents / 1200);

    // Dynamic hammer-strike lowpass filter (bright attack -> dark resonant wood body)
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    const openHz = Math.min(5200, Math.max(680, f0 * (4.6 + vel * 5.0)));
    const darkHz = Math.min(1350, Math.max(210, f0 * 1.48));
    lp.frequency.setValueAtTime(openHz, t);
    lp.frequency.exponentialRampToValueAtTime(darkHz, t + Math.min(dur * 0.45, 0.85));
    lp.Q.value = 0.95;

    // Master acoustic piano amplitude envelope (crisp 4ms hammer strike -> long natural decay)
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(vel, t + 0.0045);
    env.gain.exponentialRampToValueAtTime(vel * 0.44, t + Math.min(0.32, dur * 0.22));
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    // 1) Primary detuned piano unison strings (triangle + sine pair for warm acoustic body)
    const oscA = this.ctx.createOscillator();
    oscA.type = 'triangle';
    oscA.frequency.setValueAtTime(f0, t);
    oscA.frequency.exponentialRampToValueAtTime(f0 * sagRatio, t + dur);
    const gA = this.ctx.createGain();
    gA.gain.value = 0.62;

    const oscB = this.ctx.createOscillator();
    oscB.type = 'sine';
    oscB.frequency.setValueAtTime(f0 * detuneRatio, t);
    oscB.frequency.exponentialRampToValueAtTime(f0 * detuneRatio * sagRatio, t + dur);
    const gB = this.ctx.createGain();
    gB.gain.value = 0.56;

    // 2) Warm 2nd harmonic partial (gives upright/grand piano richness)
    const osc2 = this.ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(f0 * 2.0018, t);
    osc2.frequency.exponentialRampToValueAtTime(f0 * 2.0018 * sagRatio, t + dur);
    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.28, t);
    g2.gain.exponentialRampToValueAtTime(0.001, t + dur * 0.68);

    // 3) Slightly inharmonic 3rd steel-string partial (authentic piano string stiffness)
    const osc3 = this.ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(f0 * 3.0065, t);
    osc3.frequency.exponentialRampToValueAtTime(f0 * 3.0065 * sagRatio, t + dur * 0.55);
    const g3 = this.ctx.createGain();
    g3.gain.setValueAtTime(f0 < 600 ? 0.14 : 0.08, t);
    g3.gain.exponentialRampToValueAtTime(0.0008, t + dur * 0.42);

    oscA.connect(gA); gA.connect(lp);
    oscB.connect(gB); gB.connect(lp);
    osc2.connect(g2); g2.connect(lp);
    osc3.connect(g3); g3.connect(lp);

    const nodes = [oscA, gA, oscB, gB, osc2, g2, osc3, g3, lp, env];

    // 4) Subtle felt-hammer wooden key impact transient
    if (this.noiseBuffer) {
      const hammer = this.ctx.createBufferSource();
      hammer.buffer = this.noiseBuffer;
      const hFilt = this.ctx.createBiquadFilter();
      hFilt.type = 'bandpass';
      hFilt.frequency.value = Math.min(2600, Math.max(420, f0 * 2.9));
      hFilt.Q.value = 2.4;
      const hGain = this.ctx.createGain();
      hGain.gain.setValueAtTime(0.0001, t);
      hGain.gain.linearRampToValueAtTime(vel * 0.24, t + 0.0025);
      hGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.024);
      hammer.connect(hFilt);
      hFilt.connect(hGain);
      hGain.connect(env);
      const offset = Math.random() * Math.max(0, (this.noiseBuffer.duration || 3.0) - 0.1);
      hammer.start(t, offset);
      hammer.stop(t + 0.032);
      nodes.push(hammer, hFilt, hGain);
    }

    lp.connect(env);

    // Stereo keyboard placement (bass left, treble right) + dry/wet haunted hall routing
    let outNode = env;
    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));
      env.connect(panner);
      outNode = panner;
      nodes.push(panner);
    }
    outNode.connect(this.menuPianoGain);
    if (this.menuPianoReverbSend) {
      const wet = this.ctx.createGain();
      wet.gain.value = 0.88;
      outNode.connect(wet);
      wet.connect(this.menuPianoReverbSend);
      nodes.push(wet);
    }

    this._bindVoiceCleanup(oscA, nodes);
    oscA.start(t);
    oscB.start(t);
    osc2.start(t);
    osc3.start(t);
    oscA.stop(t + dur + 0.06);
    oscB.stop(t + dur + 0.06);
    osc2.stop(t + dur * 0.72 + 0.06);
    osc3.stop(t + dur * 0.48 + 0.06);
  }

  // Eerie, scary horror piano theme for the main menu screen:
  // Slow, haunting, slightly out-of-tune abandoned-hall D minor / Phrygian / tritone piano
  // with deep resonant bass tolls, sparse ghostly high-register notes, and cold empty reverb.
  startMenuPiano() {
    this._wantMenuPiano = true;
    this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (this.menuPianoActive && this.menuPianoNodes) return;
    if (this.ambientNodes || this.bossMusicNodes) return;

    this.menuPianoActive = true;
    const t = this.ctx.currentTime;

    const menuBus = this.ctx.createGain();
    menuBus.gain.setValueAtTime(0.0001, t);
    menuBus.gain.linearRampToValueAtTime(0.54, t + 1.1);
    menuBus.connect(this.sfxBus);

    // Dedicated dark cathedral / abandoned-asylum stereo reverb tail for the horror piano
    if (!this._pianoReverbBuffer) {
      this._pianoReverbBuffer = this._createArenaImpulse(2.75, 2.05);
    }
    const revSend = this.ctx.createGain();
    revSend.gain.value = 0.62;
    const convolver = this.ctx.createConvolver();
    convolver.buffer = this._pianoReverbBuffer;
    const revHP = this.ctx.createBiquadFilter();
    revHP.type = 'highpass';
    revHP.frequency.value = 95;
    const revLP = this.ctx.createBiquadFilter();
    revLP.type = 'lowpass';
    revLP.frequency.value = 1950;
    revSend.connect(convolver);
    convolver.connect(revHP);
    revHP.connect(revLP);
    revLP.connect(menuBus);

    // Ultra-subtle eerie dark-room dread bed (keeps piano unmistakable while adding chills)
    const subBed = this.ctx.createOscillator();
    subBed.type = 'sine';
    subBed.frequency.value = 36.71; // D1 deep floor rumble
    const subBedGain = this.ctx.createGain();
    subBedGain.gain.value = 0.075;
    subBed.connect(subBedGain);
    subBedGain.connect(menuBus);

    const ghostAir = this.ctx.createBufferSource();
    ghostAir.buffer = this.noiseBuffer;
    ghostAir.loop = true;
    const airBP = this.ctx.createBiquadFilter();
    airBP.type = 'bandpass';
    airBP.frequency.value = 310;
    airBP.Q.value = 5.2;
    const airLfo = this.ctx.createOscillator();
    airLfo.type = 'sine';
    airLfo.frequency.value = 0.07;
    const airLfoGain = this.ctx.createGain();
    airLfoGain.gain.value = 120;
    airLfo.connect(airLfoGain);
    airLfoGain.connect(airBP.frequency);
    const airGain = this.ctx.createGain();
    airGain.gain.value = 0.055;
    ghostAir.connect(airBP);
    airBP.connect(airGain);
    airGain.connect(menuBus);

    subBed.start(t);
    ghostAir.start(t);
    airLfo.start(t);

    this.menuPianoGain = menuBus;
    this.menuPianoReverbSend = revSend;
    this.menuPianoNodes = [subBed, ghostAir, airLfo];

    // 32-step haunting horror piano score (~1.12s/step, ~36s eerie cycle) in D minor / Phrygian / tritone
    // Each step can have bass (left hand), lead (right hand), and optional eerie cluster/grace note.
    const score = [
      // Phrase A: Lonely haunted music-box motif over deep D2 toll
      { bass: [73.42, 146.83], lead: [587.33], dur: 4.6, vel: 0.28 },            // 0: D2+D3, D5
      { lead: [622.25], dur: 3.4, vel: 0.21 },                                  // 1: Eb5 (Phrygian chill)
      { lead: [587.33], dur: 3.8, vel: 0.23 },                                  // 2: D5
      { lead: [440.00], dur: 4.2, vel: 0.22 },                                  // 3: A4
      { bass: [58.27], lead: [466.16], dur: 4.5, vel: 0.24 },                   // 4: Bb1, Bb4
      { lead: [440.00], dur: 3.6, vel: 0.20 },                                  // 5: A4
      { lead: [349.23], dur: 4.4, vel: 0.22 },                                  // 6: F4
      { lead: [311.13], dur: 4.2, vel: 0.19 },                                  // 7: Eb4 (unsettled)

      // Phrase B: Creeping tritone & minor-second dread
      { bass: [51.91, 103.83], lead: [587.33], dur: 4.8, vel: 0.27 },           // 8: G#1+G#2 (tritone!), D5
      { lead: [622.25], dur: 3.4, vel: 0.22 },                                  // 9: Eb5
      { lead: [415.30], dur: 4.6, vel: 0.24 },                                  // 10: G#4 (haunted tritone)
      { /* haunting silence */ },                                                // 11: breath
      { bass: [55.00], lead: [440.00], dur: 4.4, vel: 0.24 },                   // 12: A1, A4
      { lead: [554.37, 587.33], dur: 4.0, vel: 0.20, detune: 8.5 },             // 13: C#5 + D5 minor-2nd shiver!
      { lead: [440.00], dur: 4.2, vel: 0.21 },                                  // 14: A4
      { /* silence */ },                                                         // 15: tension pause

      // Phrase C: Abandoned conservatory descent & sudden low-key horror slam
      { bass: [73.42], lead: [698.46], dur: 4.4, vel: 0.25 },                   // 16: D2, F5
      { lead: [659.25], dur: 3.4, vel: 0.20 },                                  // 17: E5
      { lead: [622.25], dur: 3.8, vel: 0.22 },                                  // 18: Eb5
      { lead: [554.37], dur: 4.2, vel: 0.23 },                                  // 19: C#5
      { bass: [77.78, 110.00], lead: [587.33], dur: 4.6, vel: 0.25 },           // 20: Eb2+A2 tritone bass, D5
      { lead: [415.30], dur: 3.8, vel: 0.21 },                                  // 21: G#4
      { bass: [36.71, 51.91, 73.42], dur: 5.4, vel: 0.34, detune: 9.0 },        // 22: Scary deep D1+G#1+D2 slam!
      { /* reverberating darkness */ },                                          // 23: tail rings out

      // Phrase D: Fragile high ghostly echo fading into the void
      { lead: [880.00], dur: 4.4, vel: 0.17, detune: 7.5 },                     // 24: A5 fragile whisper
      { lead: [830.61], dur: 4.0, vel: 0.16, detune: 8.0 },                     // 25: G#5
      { bass: [69.30], lead: [698.46], dur: 4.6, vel: 0.21 },                   // 26: C#2, F5
      { lead: [622.25], dur: 4.2, vel: 0.19 },                                  // 27: Eb5
      { bass: [55.00], lead: [587.33], dur: 4.8, vel: 0.22 },                   // 28: A1, D5
      { lead: [440.00], dur: 4.4, vel: 0.18 },                                  // 29: A4
      { lead: [311.13, 329.63], dur: 4.6, vel: 0.16, detune: 8.5 },             // 30: Eb4+E4 eerie rub
      { /* cold empty silence before loop */ },                                  // 31: breath
    ];

    let step = 0;
    const playStep = () => {
      if (!this.ctx || this.ctx.state !== 'running' || this.muted || !this.menuPianoActive || !this.menuPianoGain) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      const ev = score[step % score.length];
      step++;
      if (!ev) return;

      // Subtle human rubato timing jitter so the piano feels like ghostly fingers, not a metronome
      const rubato = Math.random() * 0.045;
      const baseDetune = ev.detune || (4.5 + Math.random() * 2.8);

      if (ev.bass) {
        ev.bass.forEach((hz, idx) => {
          const pan = -0.34 + idx * 0.12;
          this._playEeriePianoNote(hz, (ev.vel || 0.26) * (idx === 0 ? 1.05 : 0.72), ev.dur || 4.8, rubato + idx * 0.032, pan, baseDetune);
        });
      }
      if (ev.lead) {
        ev.lead.forEach((hz, idx) => {
          const pan = 0.22 + (idx % 2) * 0.18 + (Math.random() - 0.5) * 0.16;
          this._playEeriePianoNote(hz, (ev.vel || 0.22) * (idx === 0 ? 1.0 : 0.82), ev.dur || 3.8, rubato + 0.018 + idx * 0.048, pan, baseDetune + idx * 1.6);
        });
      }
    };

    // Strike the opening haunted piano toll immediately after a brief 90ms fade-in
    setTimeout(() => {
      if (this.menuPianoActive) playStep();
    }, 90);

    this.menuPianoTimer = setInterval(playStep, 1120);
  }

  stopMenuPiano() {
    this._wantMenuPiano = false;
    this.menuPianoActive = false;
    if (this.menuPianoTimer) {
      clearInterval(this.menuPianoTimer);
      this.menuPianoTimer = null;
    }
    if (!this.menuPianoNodes || !this.ctx) {
      this.menuPianoNodes = null;
      this.menuPianoGain = null;
      this.menuPianoReverbSend = null;
      return;
    }
    const t = this.ctx.currentTime;
    const bus = this.menuPianoGain;
    const rev = this.menuPianoReverbSend;
    const nodes = this.menuPianoNodes;
    this.menuPianoNodes = null;
    this.menuPianoGain = null;
    this.menuPianoReverbSend = null;
    if (bus) {
      try { bus.gain.setTargetAtTime(0.0001, t, 0.18); } catch {}
    }
    setTimeout(() => {
      for (const n of nodes) {
        try { n.stop(); n.disconnect(); } catch {}
      }
      try { rev?.disconnect(); } catch {}
      try { bus?.disconnect(); } catch {}
    }, 420);
  }

  // Scary dark-fantasy horror background music: ominous sub-bass organ drone,
  // dissonant tritone bowed-string swells, and ghostly echoing chimes!
  startAmbientHorror() {
    this.stopMenuPiano();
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
      if (!this.ctx || this.ctx.state !== 'running' || this.muted || !this.ambientNodes || this.activeBossMusic) return;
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
    this.stopBossMusic();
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

  // Special Boss Music: "Hollow Celestial" — Ancient Desert Scorpion Sovereign
  // Driving D Phrygian Dominant (Hijaz) percussion, sharp plucked desert oud ostinato,
  // hollow celestial bell counter-melodies, swirling sandstorm drone & resonant brass stabs!
  startBossMusic(theme = 'hollow_celestial') {
    this.stopMenuPiano();
    this.unlock();
    if (!this.ctx) return;
    if (this.activeBossMusic === theme && this.bossMusicNodes) return;
    this.stopBossMusic();
    this.activeBossMusic = theme;
    const t = this.ctx.currentTime;

    // Smoothly duck background horror drone so the special boss music takes center stage
    if (this.ambientGain && this.ambientNodes) {
      this.ambientGain.gain.setTargetAtTime(0.015, t, 0.45);
    }

    // Special Boss Music: "Mother of Nothing" — Distinct 30-Second Slow, Eerie, Ominous Horror Reveal Tune
    if (theme === 'mother_of_nothing') {
      // Slow creeping abyssal pressure swell & distant bowed-glass horror harmonic
      this._tone('sine', 32.70, 30.87, 6.2, 0.46, 0, 1.4, false, 0.75);
      this._tone('sine', 523.25, 493.88, 5.8, 0.14, 0.6, 2.2, false, 0.92, -0.25);
      this._noise(4.2, 'bandpass', 240, 560, 0.24, 0, 3.8, false, 0.85);

      const bus = this.ctx.createGain();
      bus.gain.setValueAtTime(0.0001, t);
      bus.gain.linearRampToValueAtTime(0.30, t + 3.2);
      bus.connect(this.sfxBus);

      // Slow detuned C1 / Db1 horror void drones (creates eerie ~1.9 Hz acoustic beating)
      const voidSub = this.ctx.createOscillator();
      voidSub.type = 'sine';
      voidSub.frequency.value = 32.70; // C1

      const voidDissonant = this.ctx.createOscillator();
      voidDissonant.type = 'triangle';
      voidDissonant.frequency.value = 34.65; // Db1 minor-second dread rub

      const ghostBow = this.ctx.createOscillator();
      ghostBow.type = 'sine';
      ghostBow.frequency.value = 185.0; // Gb3 tritone shimmer

      const bowLfo = this.ctx.createOscillator();
      bowLfo.type = 'sine';
      bowLfo.frequency.value = 0.14;
      const bowLfoGain = this.ctx.createGain();
      bowLfoGain.gain.value = 4.5;
      bowLfo.connect(bowLfoGain);
      bowLfoGain.connect(ghostBow.frequency);

      const droneLP = this.ctx.createBiquadFilter();
      droneLP.type = 'lowpass';
      droneLP.frequency.value = 210;
      droneLP.Q.value = 2.6;

      const bowGain = this.ctx.createGain();
      bowGain.gain.value = 0.12;

      voidSub.connect(droneLP);
      voidDissonant.connect(droneLP);
      droneLP.connect(bus);
      ghostBow.connect(bowGain);
      bowGain.connect(bus);

      // Eerie hollow corridor breath wind
      const voidWind = this.ctx.createBufferSource();
      voidWind.buffer = this.noiseBuffer;
      voidWind.loop = true;
      const windBP = this.ctx.createBiquadFilter();
      windBP.type = 'bandpass';
      windBP.frequency.value = 380;
      windBP.Q.value = 4.8;
      const windLfo = this.ctx.createOscillator();
      windLfo.type = 'sine';
      windLfo.frequency.value = 0.09;
      const windLfoG = this.ctx.createGain();
      windLfoG.gain.value = 190;
      windLfo.connect(windLfoG);
      windLfoG.connect(windBP.frequency);
      const windGain = this.ctx.createGain();
      windGain.gain.value = 0.18;
      voidWind.connect(windBP);
      windBP.connect(windGain);
      windGain.connect(bus);

      voidSub.start(t);
      voidDissonant.start(t);
      ghostBow.start(t);
      bowLfo.start(t);
      voidWind.start(t);
      windLfo.start(t);

      // Distinct 30-second slow eerie horror movement: 24 steps x 1250ms = exact 30.0 seconds
      // C Locrian / Phrygian sparse haunted chime-box + creeping tritone cello swells + hollow slow pulse
      const eerieLead = [
        261.63, 0,      277.18, 0,      185.00, 0,      0,      246.94,
        261.63, 0,      311.13, 277.18, 0,      185.00, 174.61, 0,
        369.99, 0,      349.23, 277.18, 0,      261.63, 185.00, 0,
      ];
      const deepSwell = [
        65.41, 0, 0, 0, 69.30, 0, 0, 0,
        61.74, 0, 0, 0, 65.41, 0, 0, 0,
        92.50, 0, 0, 0, 69.30, 0, 65.41, 0,
      ];
      let step = 0;
      this.bossMusicTimer = setInterval(() => {
        if (!this.ctx || this.ctx.state !== 'running' || this.muted || !this.bossMusicNodes) return;
        if (typeof document !== 'undefined' && document.hidden) return;
        const idx = step % 24;

        // 1. Slow eerie distant heartbeat / abyssal thud every 2 steps (2.5s apart)
        if (idx % 2 === 0) {
          this._tone('sine', 54, 25, 0.58, 0.44, 0, 0.015, false, 0.55);
          this._tone('sine', 48, 22, 0.42, 0.28, 0.34, 0.015, false, 0.52);
        }

        // 2. Haunted detuned music-box / glass-bell horror motif (long reverberant decay)
        const leadHz = eerieLead[idx];
        if (leadHz) {
          const pan = Math.sin(idx * 0.65) * 0.48;
          this._tone('sine', leadHz, leadHz * 0.992, 2.25, 0.20, 0.02, 0.04, false, 0.92, pan);
          this._tone('triangle', leadHz * 2.004, leadHz * 1.988, 1.45, 0.075, 0.05, 0.03, false, 0.90, -pan * 0.7);
        }

        // 3. Ominous slow bowed-cello / void horn dissonant swells
        const bassHz = deepSwell[idx];
        if (bassHz) {
          this._tone('sawtooth', bassHz, bassHz * 0.985, 3.6, 0.22, 0, 0.85, true, 0.80);
          this._tone('sine', bassHz * 1.414, bassHz * 1.402, 3.2, 0.12, 0.25, 0.95, false, 0.85);
        }

        // 4. Subtle eerie wet pale-worm slither & breath whisper during climax of the 30s phrase
        if (idx === 6 || idx === 14 || idx === 21) {
          this._noise(1.35, 'bandpass', 1450, 480, 0.14, 0.1, 4.5, false, 0.78, (idx === 14 ? -0.4 : 0.4));
        }

        step++;
      }, 1250);

      this.bossMusicGain = bus;
      this.bossMusicNodes = [voidSub, voidDissonant, ghostBow, bowLfo, voidWind, windLfo];
      return;
    }

    // Spawn Fanfare: Sandstorm surge + resonant desert horn fifth + shimmering Hijaz celestial cascade + scorpion rattle
    this._noise(1.85, 'bandpass', 420, 2200, 0.44, 0, 2.4, false, 0.72);
    this._tone('sawtooth', 73.42, 73.42, 2.2, 0.42, 0.04, 0.22, true, 0.68);
    this._tone('sawtooth', 110.0, 110.0, 2.1, 0.34, 0.08, 0.24, true, 0.68);
    this._tone('sine', 36.71, 36.71, 2.3, 0.52, 0, 0.15, false, 0.45);
    const introChimes = [587.33, 554.37, 466.16, 440.0, 369.99, 311.13, 293.66];
    introChimes.forEach((hz, idx) => {
      this._tone('sine', hz, hz * 0.997, 1.35, 0.22, 0.18 + idx * 0.11, 0.008, false, 0.88);
      this._tone('triangle', hz * 2.0, hz * 1.995, 0.72, 0.09, 0.19 + idx * 0.11, 0.006, false, 0.85);
    });
    this._bugChitter(7, 2300, 0.36, 0.032);

    // Continuous Desert-Celestial Drone Bed (D1 + A1 + hollow shimmering F#3 + swirling sand wind)
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(0.0001, t);
    bus.gain.linearRampToValueAtTime(0.32, t + 1.4);
    bus.connect(this.sfxBus);

    const droneLow = this.ctx.createOscillator();
    droneLow.type = 'sawtooth';
    droneLow.frequency.value = 36.71; // D1

    const droneFifth = this.ctx.createOscillator();
    droneFifth.type = 'triangle';
    droneFifth.frequency.value = 55.0; // A1

    const celestialShimmer = this.ctx.createOscillator();
    celestialShimmer.type = 'sine';
    celestialShimmer.frequency.value = 185.0; // F#3 (Hijaz major 3rd)

    const shimmerHarm = this.ctx.createOscillator();
    shimmerHarm.type = 'sine';
    shimmerHarm.frequency.value = 293.66; // D4

    const droneLP = this.ctx.createBiquadFilter();
    droneLP.type = 'lowpass';
    droneLP.frequency.value = 260;
    droneLP.Q.value = 3.2;

    const droneLfo = this.ctx.createOscillator();
    droneLfo.type = 'sine';
    droneLfo.frequency.value = 0.26;
    const droneLfoGain = this.ctx.createGain();
    droneLfoGain.gain.value = 110;
    droneLfo.connect(droneLfoGain);
    droneLfoGain.connect(droneLP.frequency);

    const shimGain = this.ctx.createGain();
    shimGain.gain.value = 0.18;

    droneLow.connect(droneLP);
    droneFifth.connect(droneLP);
    celestialShimmer.connect(shimGain);
    shimmerHarm.connect(shimGain);
    shimGain.connect(bus);
    droneLP.connect(bus);

    // Swirling desert sandstorm air bed
    const sandWind = this.ctx.createBufferSource();
    sandWind.buffer = this.noiseBuffer;
    sandWind.loop = true;
    const sandBP = this.ctx.createBiquadFilter();
    sandBP.type = 'bandpass';
    sandBP.frequency.value = 780;
    sandBP.Q.value = 3.8;
    const sandLfo = this.ctx.createOscillator();
    sandLfo.type = 'sine';
    sandLfo.frequency.value = 0.18;
    const sandLfoG = this.ctx.createGain();
    sandLfoG.gain.value = 320;
    sandLfo.connect(sandLfoG);
    sandLfoG.connect(sandBP.frequency);
    const sandGain = this.ctx.createGain();
    sandGain.gain.value = 0.16;
    sandWind.connect(sandBP);
    sandBP.connect(sandGain);
    sandGain.connect(bus);

    droneLow.start(t);
    droneFifth.start(t);
    celestialShimmer.start(t);
    shimmerHarm.start(t);
    droneLfo.start(t);
    sandWind.start(t);
    sandLfo.start(t);

    // Driving 32-step D Phrygian Dominant (Hijaz) Boss Battle Sequencer (~128 BPM)
    const bassOstinato = [
      73.42, 73.42, 77.78, 73.42, 55.00, 58.27, 69.30, 73.42,
      73.42, 92.50, 98.00, 92.50, 77.78, 73.42, 69.30, 58.27,
      73.42, 73.42, 77.78, 92.50, 110.0, 92.50, 77.78, 73.42,
      116.54, 110.0, 92.50, 77.78, 73.42, 69.30, 58.27, 69.30,
    ];
    const celestialLead = [
      587.33, 0, 739.99, 622.25, 587.33, 0, 554.37, 440.00,
      466.16, 0, 587.33, 0, 622.25, 587.33, 554.37, 0,
      739.99, 0, 783.99, 739.99, 622.25, 587.33, 466.16, 440.00,
      554.37, 0, 587.33, 0, 880.00, 0, 739.99, 0,
    ];
    const dumSteps = new Set([0, 5, 8, 10, 16, 21, 24, 26, 30]);
    const tekSteps = new Set([3, 7, 12, 14, 19, 23, 28, 31]);

    let step = 0;
    this.bossMusicTimer = setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running' || this.muted || !this.bossMusicNodes) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      const idx = step % 32;
      const barStart = idx === 0 || idx === 16;

      // 1. Desert War-Drum / Darbuka Percussion
      if (dumSteps.has(idx)) {
        this._tone('sine', 92, 34, 0.20, barStart ? 0.56 : 0.42, 0, 0.004, false, 0.28);
        this._noise(0.06, 'lowpass', 360, 120, 0.24, 0, 1.0, false, 0.22);
      }
      if (tekSteps.has(idx)) {
        this._noise(0.045, 'bandpass', 2600, 1400, 0.22, 0, 2.8, false, 0.30, (idx % 2 ? -0.35 : 0.35));
        this._tone('triangle', 680, 320, 0.045, 0.16, 0, 0.002, false, 0.24, (idx % 2 ? -0.35 : 0.35));
      }
      // Subtle scorpion chitin shaker on off-beats
      if (idx % 2 === 1) {
        this._noise(0.028, 'highpass', 5400, 3200, 0.10, 0, 1.5, false, 0.20, (idx % 4 === 1 ? -0.45 : 0.45));
      }

      // 2. Sharp Plucked Desert Oud / Stinger Ostinato
      const bassHz = bassOstinato[idx];
      if (bassHz) {
        this._tone('sawtooth', bassHz * 2, bassHz * 1.98, 0.19, 0.24, 0, 0.004, true, 0.38);
        this._tone('triangle', bassHz, bassHz * 0.995, 0.21, 0.28, 0, 0.004, false, 0.24);
      }

      // 3. Ethereal Hollow Celestial Chime Lead
      const leadHz = celestialLead[idx];
      if (leadHz) {
        this._tone('sine', leadHz, leadHz * 0.996, 0.62, 0.18, 0.01, 0.008, false, 0.84, Math.sin(idx * 0.7) * 0.4);
        this._tone('triangle', leadHz * 1.5, leadHz * 1.495, 0.34, 0.07, 0.02, 0.006, false, 0.80, -Math.sin(idx * 0.7) * 0.35);
      }

      // 4. Heavy Brass Power Stab on Bar Downbeats
      if (barStart) {
        const root = idx === 0 ? 73.42 : 58.27;
        this._tone('sawtooth', root, root * 0.99, 0.88, 0.28, 0, 0.05, true, 0.62);
        this._tone('sawtooth', root * 1.5, root * 1.49, 0.82, 0.20, 0.02, 0.06, true, 0.62);
      }

      step++;
    }, 235);

    this.bossMusicGain = bus;
    this.bossMusicNodes = [droneLow, droneFifth, celestialShimmer, shimmerHarm, droneLfo, sandWind, sandLfo];
  }

  stopBossMusic() {
    this.activeBossMusic = null;
    if (this.bossMusicTimer) {
      clearInterval(this.bossMusicTimer);
      this.bossMusicTimer = null;
    }
    if (this.ctx && this.ambientGain && this.ambientNodes) {
      this.ambientGain.gain.setTargetAtTime(0.22, this.ctx.currentTime, 0.45);
    }
    if (!this.bossMusicNodes || !this.ctx) return;
    const t = this.ctx.currentTime;
    if (this.bossMusicGain) {
      this.bossMusicGain.gain.setTargetAtTime(0.0001, t, 0.25);
    }
    const nodes = this.bossMusicNodes;
    this.bossMusicNodes = null;
    this.bossMusicGain = null;
    setTimeout(() => {
      for (const n of nodes) {
        try { n.stop(); n.disconnect(); } catch {}
      }
    }, 450);
  }

  playHeartbeat() {
    this.unlock();
    if (!this.ctx) return;
    this._tone('sine', 68, 32, 0.18, 0.62, 0, 0.008, false, 0.12);
    this._tone('sine', 58, 28, 0.22, 0.46, 0.18, 0.008, false, 0.12);
  }

  _noise(duration, filterType, freqStart, freqEnd, gainPeak, delay = 0, q = 1.0, distort = false, reverb = 0.22, pan = 0) {
    if (this.muted || this.volume <= 0.005 || !this.ctx || this.ctx.state !== 'running' || !this.noiseBuffer || this._activeVoices >= 42) return;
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
    const maxOffset = Math.max(0, (this.noiseBuffer.duration || 3.0) - dur - 0.08);
    const offset = maxOffset > 0 ? Math.random() * maxOffset : 0;
    src.loop = dur > (this.noiseBuffer.duration || 3.0) - 0.1;
    src.start(t, offset);
    src.stop(t + dur + 0.04);
  }

  _tone(type, fStart, fEnd, duration, gainPeak, delay = 0, attack = 0.004, distort = false, reverb = 0.2, pan = 0) {
    if (this.muted || this.volume <= 0.005 || !this.ctx || this.ctx.state !== 'running' || this._activeVoices >= 42) return;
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
    if (this.muted || this.volume <= 0.005 || !this.ctx || this.ctx.state !== 'running' || this._activeVoices >= 42) return;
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
    if (this.muted || this.volume <= 0.005 || !this.ctx || this.ctx.state !== 'running' || this._activeVoices >= 42) return;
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

  // REALISTIC PHYSICAL-ACOUSTIC GUNFIRE: Friedlander shockwave, supersonic crack, gunpowder bark,
  // steel bolt/pump mechanics, concrete bunker reflections, ejected brass/hull bounces & low-ammo cues
  playWeaponFire(weaponId, overclockLevel = 0, opts = {}) {
    this.unlock();
    if (!this.ctx) return;
    if (weaponId === 'rpg') {
      // RPG-7 Grenade Launcher: deep hollow launch tube THOOMP + blazing rocket booster whoosh!
      const oc = Math.max(0, Number(overclockLevel) || 0);
      this._tone('sine', 128, 34, 0.28, 0.92, 0, 0.004, true, 0.36, 0);
      this._tone('triangle', 220, 58, 0.16, 0.54, 0, 0.003, true, 0.28, 0);
      this._noise(0.52, 'bandpass', 920, 260, 0.78, 0.012, 0.85, true, 0.42, 0);
      this._noise(0.22, 'lowpass', 480, 110, 0.70, 0, 0.7, true, 0.36, 0);
      this._metalClick(460, 0.045, 0.32, 0.004, 0.22, 0.06);
      if (oc > 0) {
        this._tone('sawtooth', 180 * (1 + oc * 0.06), 46, 0.18, 0.24, 0.005, 0.004, true, 0.26, 0);
      }
      return;
    }
    if (weaponId === 'deagle_akimbo') {
      // DUAL DESERT EAGLES (.50 AE): Loud, realistic modern semi-auto pistol discharge
      const bank = this._getGunBank('deagle_akimbo');
      const oc = Math.max(0, Number(overclockLevel) || 0);
      const jitter = 0.95 + Math.random() * 0.10;
      const gainJitter = 0.97 + Math.random() * 0.06;
      const pan = typeof opts.akimboSide === 'number'
        ? (opts.akimboSide ? 0.15 : -0.15)
        : (Math.random() - 0.5) * 0.24;

      if (bank && bank.length) {
        let idx = Math.floor(Math.random() * bank.length);
        if (bank.length > 1 && idx === this._lastGunVariant) idx = (idx + 1) % bank.length;
        this._lastGunVariant = idx;
        // High-output priority ballistic report with wide upper bandwidth (7200 Hz) for realistic modern pistol crack
        this._playBuffer(bank[idx], 1.56 * gainJitter, 0, jitter, 0.30, pan, 0, 7200, true);
      }
      // Instantaneous dry supersonic muzzle uncorking snap + crisp mid-high transient bark
      this._noise(0.022, 'highpass', 2350 * jitter, 980, 0.68, 0, 0.85, true, 0.28, pan);
      this._noise(0.065, 'bandpass', 1820 * jitter, 480, 0.56, 0.002, 0.9, true, 0.32, pan);
      // Heavy machined steel slide blowback & return lockup
      this._metalClick(1180 * jitter, 0.036, 0.38, 0.016, 0.18, pan * 0.8);
      this._metalClick(1640 * jitter, 0.030, 0.30, 0.050, 0.16, pan * 0.8);
      if (oc > 0) {
        this._noise(0.065, 'bandpass', 1600 * (1 + oc * 0.05), 420, Math.min(0.28, 0.14 + oc * 0.045), 0.003, 1.4, true, 0.26, pan);
      }
      // Empty-mag steel slide-lock clack
      if (typeof opts.magLeft === 'number' && opts.magLeft === 0) {
        this._metalClick(1120, 0.050, 0.44, 0.020, 0.18, pan * 0.7);
        this._metalClick(1620, 0.038, 0.30, 0.030, 0.16, pan * 0.7);
      }
      // Heavy .50 AE brass shell casing clinking onto concrete
      const shells = this._ensureShellBanks();
      if (shells) {
        const sBuf = shells.brass[Math.floor(Math.random() * shells.brass.length)];
        this._playBuffer(sBuf, 0.26, 0.28 + Math.random() * 0.12, 0.84 + Math.random() * 0.10, 0.22, pan + 0.28);
      }
      return;
    }
    const key = (weaponId === 'shotgun' || weaponId === 'smg' || weaponId === 'railgun') ? weaponId : 'pulse_rifle';
    const bank = this._getGunBank(key);
    if (!bank || !bank.length) return;

    // Pick a different variation than the previous shot for zero machine-gun repetition
    let idx = Math.floor(Math.random() * bank.length);
    if (bank.length > 1 && idx === this._lastGunVariant) {
      idx = (idx + 1) % bank.length;
    }
    this._lastGunVariant = idx;

    const rateJitter = 0.75 + Math.random() * 0.055; // Dropped pitch for heavier, authoritative military firearms
    const gainJitter = 0.96 + Math.random() * 0.08;
    const oc = Math.max(0, Number(overclockLevel) || 0);
    const ocPitch = 1 + oc * 0.03;
    const now = this.ctx.currentTime;

    // Main stereo ballistic discharge (priority voice + military low-pass shaping to remove brittle highs)
    if (key === 'pulse_rifle') {
      this._playBuffer(bank[idx], 1.18 * gainJitter, 0, rateJitter, 0.22, 0, 0, 3200, true);
    } else if (key === 'shotgun') {
      this._playBuffer(bank[idx], 1.28 * gainJitter, 0, rateJitter * 0.96, 0.28, 0, 0, 2700, true);
      // Heavy 12-gauge steel pump-action rack: deep CHAK -> CHUK
      this._noise(0.058, 'bandpass', 1480, 760, 0.36, 0.225, 2.4, false, 0.16, 0.08);
      this._metalClick(640, 0.042, 0.38, 0.23, 0.16, 0.08);
      this._noise(0.064, 'bandpass', 1920, 980, 0.40, 0.345, 2.2, false, 0.18, 0.08);
      this._metalClick(860, 0.048, 0.46, 0.355, 0.18, 0.08);
      this._tone('sine', 118, 40, 0.055, 0.34, 0.355, 0.002, false, 0.14, 0.08);
    } else if (key === 'smg') {
      this._playBuffer(bank[idx], 1.04 * gainJitter, 0, rateJitter * 1.04, 0.16, 0, 0, 3600, true);
    } else if (key === 'railgun') {
      this._playBuffer(bank[idx], 1.30 * gainJitter, 0, rateJitter * 0.94, 0.34, 0, 0, 2900, true);
      // Heavy .50-cal anti-materiel breech thud + deep mechanical discharge snap
      this._noise(0.048, 'bandpass', 1650, 520, 0.36, 0, 1.2, true, 0.32, 0);
      this._metalClick(820, 0.075, 0.32, 0.004, 0.28, 0);
    }

    // Overclock heavy overpressure military punch (deep gritty growl instead of high-pitched laser)
    if (oc > 0) {
      const ocGain = Math.min(0.26, 0.13 + oc * 0.045);
      this._noise(0.075, 'bandpass', 1450 * ocPitch, 380, ocGain, 0.003, 1.6, true, 0.26, 0);
      this._tone('sawtooth', 240 * ocPitch * rateJitter, 68, 0.085, ocGain * 0.65, 0.002, 0.002, true, 0.24, 0);
    }

    // Low-ammo metallic magazine spring cue + final-round bolt-catch lock-open clack (deeper military steel)
    if (typeof opts.magLeft === 'number' && typeof opts.magSize === 'number' && opts.magSize > 0) {
      const lowThreshold = opts.magSize <= 8 ? 2 : 6;
      if (opts.magLeft === 0) {
        // Distinct empty-magazine bolt-catch lock-open heavy steel clack
        this._metalClick(980, 0.055, 0.42, 0.022, 0.18, 0.12);
        this._metalClick(1460, 0.04, 0.26, 0.032, 0.16, 0.14);
      } else if (opts.magLeft <= lowThreshold) {
        // Subtle low-profile steel follower/spring click warning the player mag is almost dry
        const urgency = 1 - (opts.magLeft - 1) / Math.max(1, lowThreshold);
        const pingHz = (key === 'smg' ? 1320 : 1080) + urgency * 420;
        this._metalClick(pingHz, 0.034, 0.14 + urgency * 0.12, 0.015, 0.12, 0.12);
      }
    }

    // Ejected brass shell casings / 12ga shotgun hulls bouncing on concrete floor (panned right)
    const shells = this._ensureShellBanks();
    if (shells && key !== 'railgun') {
      const minGap = key === 'shotgun' ? 0.25 : 0.095;
      if (now - this._lastShellTime >= minGap) {
        this._lastShellTime = now;
        const isHull = key === 'shotgun';
        const list = isHull ? shells.hull : shells.brass;
        const sBuf = list[Math.floor(Math.random() * list.length)];
        const dropDelay = isHull
          ? (0.44 + Math.random() * 0.10) // ejected during pump stroke
          : (0.31 + Math.random() * 0.15);
        const shellRate = isHull
          ? (0.82 + Math.random() * 0.10)
          : (key === 'smg' ? 0.94 + Math.random() * 0.12 : 0.78 + Math.random() * 0.12);
        const shellGain = isHull ? 0.24 : (key === 'smg' ? 0.14 : 0.18);
        const shellPan = 0.36 + Math.random() * 0.28;
        this._playBuffer(sBuf, shellGain, dropDelay, shellRate, 0.22, shellPan);
      }
    }
  }

  // Spatialized realistic bullet impacts on concrete walls, steel decks, & supply crates + ricochets
  playBulletImpact(material = 'concrete', dist = 10, pan = 0) {
    this.unlock();
    if (!this.ctx || this._activeVoices >= 36) return;
    const now = this.ctx.currentTime;
    if (now - this._lastImpactTime < 0.038) return;
    this._lastImpactTime = now;

    const d = Math.max(1.0, Number(dist) || 10);
    const atten = Math.max(0.10, Math.min(0.68, 1.05 / (1 + d * 0.12)));
    const safePan = Math.max(-0.85, Math.min(0.85, Number(pan) || 0));
    const jitter = 0.88 + Math.random() * 0.24;

    if (material === 'metal') {
      // Crisp steel bullet strike + spark snap
      this._metalClick(1480 * jitter, 0.055, 0.42 * atten, 0, 0.24, safePan);
      this._noise(0.032, 'highpass', 3200, 1400, 0.34 * atten, 0, 1.6, true, 0.20, safePan);
      // 30% chance of classic high-velocity bullet ricochet whine
      if (Math.random() < 0.30) {
        const ricStart = (2900 + Math.random() * 1400) * jitter;
        const ricEnd = ricStart * (0.34 + Math.random() * 0.18);
        this._tone('sine', ricStart, ricEnd, 0.17, 0.22 * atten, 0.006, 0.003, false, 0.42, safePan);
        this._tone('triangle', ricStart * 1.48, ricEnd * 1.32, 0.11, 0.10 * atten, 0.008, 0.003, false, 0.36, safePan);
      }
    } else if (material === 'crate') {
      // Hollow composite/wood crate thwack + dry splinter crack
      this._tone('triangle', 260 * jitter, 82, 0.045, 0.36 * atten, 0, 0.001, false, 0.18, safePan);
      this._noise(0.055, 'bandpass', 1850 * jitter, 480, 0.42 * atten, 0, 1.8, true, 0.20, safePan);
    } else {
      // Concrete wall/pillar/floor chip + brief stone debris grit
      this._noise(0.036, 'bandpass', 2400 * jitter, 640, 0.46 * atten, 0, 1.3, true, 0.24, safePan);
      this._noise(0.085, 'highpass', 2800, 1200, 0.22 * atten, 0.014, 1.2, false, 0.22, safePan);
      this._tone('sine', 190 * jitter, 62, 0.035, 0.26 * atten, 0, 0.001, false, 0.16, safePan);
      if (Math.random() < 0.12) {
        const ricStart = (2600 + Math.random() * 1100) * jitter;
        this._tone('sine', ricStart, ricStart * 0.42, 0.14, 0.16 * atten, 0.008, 0.003, false, 0.38, safePan);
      }
    }
  }

  // Realistic weapon switch / draw foley (tactical sling rustle + safety/selector click + receiver heft)
  playWeaponEquip(weaponId = 'pulse_rifle') {
    this.unlock();
    if (!this.ctx) return;
    // Pre-warm the equipped weapon's gunshot bank so its first shot is instant
    this._getGunBank(weaponId);
    const heavy = weaponId === 'shotgun' || weaponId === 'railgun';
    const light = weaponId === 'smg';
    // Tactical gear / glove brush
    this._noise(heavy ? 0.11 : 0.08, 'bandpass', light ? 1250 : 880, 310, heavy ? 0.28 : 0.22, 0, 1.4, false, 0.14, 0.06);
    // Solid steel receiver heft
    this._tone('sine', heavy ? 86 : 112, heavy ? 32 : 48, heavy ? 0.08 : 0.055, heavy ? 0.38 : 0.26, 0.035, 0.002, false, 0.12, 0.06);
    // Heavy metallic safety / fire-selector click
    this._metalClick(light ? 1280 : (heavy ? 720 : 960), 0.036, 0.32, 0.068, 0.14, 0.10);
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

  // Extra-wet splashy arterial splatter, liquid squelch, droplet pops & meaty gore burst
  playBloodGore(heavy = false) {
    this.unlock();
    if (!this.ctx) return;
    const jitter = 0.88 + Math.random() * 0.24;

    // 1. Resonant wet liquid squelch sweep (high-Q downward fluid filter sweep)
    this._noise(heavy ? 0.28 : 0.16, 'bandpass', 1850 * jitter, 240, heavy ? 0.82 : 0.56, 0, 3.8, true, 0.26);
    this._noise(heavy ? 0.24 : 0.14, 'bandpass', 3600 * jitter, 680, heavy ? 0.62 : 0.42, 0.008, 3.4, false, 0.24);

    // 2. Crisp wet splash spray burst (high-frequency liquid splatter hiss + staggered splash bounces)
    this._noise(heavy ? 0.22 : 0.12, 'highpass', 4200 * jitter, 1850, heavy ? 0.46 : 0.30, 0.004, 1.8, false, 0.28);
    this._noise(heavy ? 0.18 : 0.10, 'bandpass', 2600 * jitter, 980, heavy ? 0.44 : 0.28, 0.032, 2.6, false, 0.26);

    // 3. Authentic liquid splash droplet "bloop-splat" pops (rapid upward-chirping bubble harmonics!)
    const dropCount = heavy ? 6 : 3;
    for (let i = 0; i < dropCount; i++) {
      const delay = 0.012 + i * (heavy ? 0.028 : 0.024) + Math.random() * 0.016;
      const f0 = (260 + Math.random() * 340) * jitter;
      const f1 = f0 * (2.2 + Math.random() * 0.85);
      const dur = 0.024 + Math.random() * 0.022;
      const vol = (heavy ? 0.32 : 0.22) * (1 - i * 0.10);
      this._tone('sine', f0, f1, dur, vol, delay, 0.001, false, 0.22, (Math.random() - 0.5) * 0.5);
    }

    // 4. Heavy arterial gush + secondary wet floor splash tail on kills/headshots/melee
    if (heavy) {
      this._tone('sawtooth', 168 * jitter, 36, 0.17, 0.50, 0.004, 0.002, true, 0.26);
      this._noise(0.38, 'bandpass', 1420 * jitter, 310, 0.58, 0.048, 2.9, false, 0.34);
      this._noise(0.30, 'highpass', 3400, 1450, 0.34, 0.085, 1.6, false, 0.32);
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

  playReload(stage = 'start', weaponId = 'pulse_rifle') {
    this.unlock();
    if (!this.ctx) return;
    const key = (weaponId === 'shotgun' || weaponId === 'smg' || weaponId === 'railgun') ? weaponId : 'pulse_rifle';

    if (key === 'shotgun') {
      if (stage === 'start') {
        // Breech / loading-gate flip + shell rattle
        this._metalClick(740, 0.045, 0.42, 0, 0.16, 0.08);
        this._noise(0.09, 'bandpass', 1240, 520, 0.30, 0.035, 2.0, false, 0.15, 0.08);
      } else if (stage === 'mid') {
        // Firm 12ga shells thumb-pressed into magazine tube (double shell feed clack)
        this._tone('sine', 120, 48, 0.06, 0.46, 0, 0.002, false, 0.14, 0.08);
        this._metalClick(920, 0.038, 0.40, 0.006, 0.16, 0.08);
        this._tone('sine', 128, 52, 0.06, 0.44, 0.13, 0.002, false, 0.14, 0.08);
        this._metalClick(1020, 0.038, 0.42, 0.136, 0.16, 0.08);
      } else if (stage === 'end') {
        // Heavy steel forend pump rack locking shell into chamber (deep CHAK-CHUK!)
        this._noise(0.06, 'bandpass', 1520, 780, 0.42, 0, 2.4, false, 0.18, 0.08);
        this._metalClick(640, 0.044, 0.44, 0.01, 0.18, 0.08);
        this._noise(0.068, 'bandpass', 1980, 1020, 0.46, 0.115, 2.3, false, 0.20, 0.08);
        this._metalClick(880, 0.05, 0.52, 0.125, 0.20, 0.08);
        this._tone('sine', 112, 38, 0.065, 0.40, 0.125, 0.002, false, 0.16, 0.08);
      }
      return;
    }

    if (key === 'railgun') {
      if (stage === 'start') {
        // Heavy steel breech/mag latch release + pressurized vent hiss
        this._metalClick(580, 0.058, 0.48, 0, 0.20, 0.06);
        this._noise(0.18, 'bandpass', 1650, 620, 0.32, 0.025, 1.4, false, 0.22, 0.06);
      } else if (stage === 'mid') {
        // Heavy anti-materiel magazine/cell slammed into receiver + solid steel catch
        this._tone('sine', 98, 32, 0.10, 0.68, 0, 0.002, false, 0.20, 0.06);
        this._metalClick(720, 0.054, 0.50, 0.012, 0.20, 0.06);
      } else if (stage === 'end') {
        // Heavy bolt/breech clamp lock
        this._metalClick(820, 0.058, 0.52, 0, 0.22, 0.06);
        this._tone('sine', 118, 42, 0.085, 0.48, 0.008, 0.002, false, 0.18, 0.06);
        this._noise(0.065, 'bandpass', 1550, 760, 0.36, 0.10, 2.2, false, 0.22, 0.06);
        this._metalClick(1080, 0.044, 0.40, 0.14, 0.20, 0.06);
      }
      return;
    }

    // Military Assault Rifle (pulse_rifle) & Tactical SMG (smg) mechanical magazine reload
    const smg = key === 'smg';
    const pitchScale = smg ? 1.18 : 1.0;

    if (stage === 'start') {
      // Heavy thumb mag-release click + magazine sliding cleanly out of magwell
      this._metalClick(920 * pitchScale, 0.038, 0.40, 0, 0.16, 0.08);
      this._noise(smg ? 0.075 : 0.10, 'bandpass', 1480 * pitchScale, 540, 0.34, 0.032, 2.0, false, 0.16, 0.08);
      this._tone('sine', 135 * pitchScale, 54, 0.05, 0.28, 0.04, 0.002, false, 0.12, 0.08);
    } else if (stage === 'mid') {
      // Solid loaded steel magazine seated into magwell + heavy mag-catch snap
      this._noise(0.06, 'bandpass', 1240 * pitchScale, 620, 0.38, 0, 2.0, false, 0.16, 0.08);
      this._tone('sine', 128 * pitchScale, 40, 0.09, 0.62, 0.006, 0.002, false, 0.16, 0.08);
      this._metalClick(1060 * pitchScale, 0.046, 0.48, 0.014, 0.18, 0.08);
    } else if (stage === 'end') {
      // Heavy steel charging-handle pull-back + bolt-carrier slam forward into battery (CHAK-CLACK!)
      this._noise(0.058, 'bandpass', 1850 * pitchScale, 920, 0.44, 0, 2.5, false, 0.18, 0.08);
      this._metalClick(780 * pitchScale, 0.042, 0.46, 0.008, 0.18, 0.08);
      this._noise(0.056, 'bandpass', 2250 * pitchScale, 1180, 0.46, smg ? 0.088 : 0.112, 2.6, false, 0.20, 0.08);
      this._metalClick(1040 * pitchScale, 0.052, 0.54, smg ? 0.095 : 0.12, 0.20, 0.08);
      this._tone('sine', 122 * pitchScale, 42, 0.06, 0.42, smg ? 0.095 : 0.12, 0.002, false, 0.16, 0.08);
    }
  }

  playDryFire(weaponId = 'pulse_rifle') {
    this.unlock();
    if (!this.ctx) return;
    // Heavy metallic firing pin / hammer click on an empty chamber
    const base = weaponId === 'smg' ? 1320 : (weaponId === 'shotgun' ? 840 : 1080);
    this._metalClick(base, 0.032, 0.46, 0, 0.12, 0.08);
    this._noise(0.02, 'bandpass', 2200, 1050, 0.34, 0, 2.4, false, 0.10, 0.08);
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

  playCryoExplosion() {
    this.unlock();
    if (!this.ctx) return;
    // Sub-zero pressurized cryo burst + cascading crystalline ice shatter + deep frost shimmer
    this._tone('sine', 180, 42, 0.55, 0.82, 0, 0.002, false, 0.45);
    this._noise(0.75, 'highpass', 4200, 1400, 0.78, 0, 1.2, false, 0.58);
    this._noise(0.45, 'bandpass', 2800, 6200, 0.64, 0.03, 2.4, false, 0.52);
    const notes = [1760, 2349.3, 2793.8, 3520, 4186];
    for (let i = 0; i < notes.length; i++) {
      this._tone('triangle', notes[i], notes[i] * 0.96, 0.28, 0.28, i * 0.028, 0.002, false, 0.58);
    }
  }

  playShockExplosion() {
    this.unlock();
    if (!this.ctx) return;
    // High-voltage Tesla discharge crack + sub-bass arc punch + crackling electric plasma snaps
    this._tone('sine', 220, 46, 0.48, 0.86, 0, 0.002, false, 0.42);
    this._tone('sawtooth', 120, 240, 0.36, 0.36, 0.01, 0.002, true, 0.35);
    this._noise(0.62, 'bandpass', 4600, 1900, 0.88, 0, 2.2, false, 0.48);
    this._noise(0.42, 'highpass', 6200, 2400, 0.72, 0.03, 1.8, false, 0.52);
    const zapFreqs = [1320, 2640, 1980, 3520, 2960, 4186];
    for (let i = 0; i < zapFreqs.length; i++) {
      this._tone('sawtooth', zapFreqs[i], zapFreqs[i] * 0.55, 0.085, 0.24, i * 0.038, 0.001, true, 0.46);
    }
  }

  playShockArc() {
    this.unlock();
    if (!this.ctx) return;
    // Crisp crackling chain-lightning arc zap between strung enemies
    const base = 1150 + Math.random() * 900;
    this._noise(0.11, 'bandpass', 4800, 2200, 0.44, 0, 2.6, false, 0.32);
    this._tone('sawtooth', base, base * 0.48, 0.09, 0.18, 0, 0.001, true, 0.30);
    this._tone('square', base * 1.45, base * 0.72, 0.06, 0.12, 0.025, 0.001, false, 0.32);
  }

  playChallengeComplete() {
    this.unlock();
    if (!this.ctx) return;
    this._tone('triangle', 587.33, 587.33, 0.16, 0.36, 0, 0.003, false, 0.42);
    this._tone('triangle', 880, 880, 0.2, 0.4, 0.09, 0.003, false, 0.46);
    this._tone('sine', 1174.66, 1174.66, 0.42, 0.44, 0.18, 0.004, false, 0.52);
  }

  playGoldMilestone() {
    this.unlock();
    if (!this.ctx) return;
    // Radiant golden 75-kill fanfare chord + shimmering bells
    this._tone('sine', 130.81, 44, 0.55, 0.78, 0, 0.003, false, 0.4);
    this._tone('triangle', 523.25, 523.25, 0.28, 0.42, 0.0, 0.004, false, 0.52);
    this._tone('triangle', 659.25, 659.25, 0.34, 0.42, 0.08, 0.004, false, 0.54);
    this._tone('triangle', 783.99, 783.99, 0.42, 0.46, 0.16, 0.004, false, 0.56);
    this._tone('sine', 1046.5, 1046.5, 0.72, 0.5, 0.24, 0.005, false, 0.62);
    this._tone('sine', 1567.98, 1567.98, 0.65, 0.34, 0.30, 0.005, false, 0.64);
  }

  // Physically modeled AudioBuffer simulating a heavy cloth/leather pouch full of metallic gold coins clinking & rattling together
  _buildCoinBagBuffer(kind = 'drop', variant = 0) {
    if (!this.ctx) return null;
    const sr = this.ctx.sampleRate || 44100;
    const isDrop = kind === 'drop';
    const dur = isDrop ? 1.05 : 0.42;
    const len = Math.floor(sr * dur);
    const buf = this.ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    const invSr = 1 / sr;

    // Deterministic seeded PRNG so each variant is crisp, repeatable, and rich
    let seed = (isDrop ? 7193 : 3541) + variant * 997;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    // Build clustered metallic coin-on-coin strikes (waves of dense jostling inside a bag + trailing settle clinks)
    const strikes = [];
    if (isDrop) {
      // Wave 1 (0.00 - 0.16s): heavy sack hit & burst of coins slamming together
      for (let i = 0; i < 16; i++) {
        strikes.push({
          t: i * 0.0085 + rand() * 0.014,
          amp: 0.65 + rand() * 0.45,
          pitch: 0.86 + rand() * 0.32,
          decay: 0.032 + rand() * 0.028,
          phase: rand() * Math.PI * 2,
        });
      }
      // Wave 2 (0.15 - 0.46s): dense spilling cascade of coins rattling over each other
      for (let i = 0; i < 18; i++) {
        strikes.push({
          t: 0.14 + i * 0.017 + rand() * 0.022,
          amp: 0.48 + rand() * 0.42,
          pitch: 0.84 + rand() * 0.36,
          decay: 0.028 + rand() * 0.034,
          phase: rand() * Math.PI * 2,
        });
      }
      // Wave 3 (0.46 - 0.88s): individual coins bouncing & settling on stone floor
      for (let i = 0; i < 10; i++) {
        strikes.push({
          t: 0.45 + i * 0.042 + rand() * 0.025,
          amp: (0.42 - i * 0.03) * (0.7 + rand() * 0.45),
          pitch: 0.88 + rand() * 0.30,
          decay: 0.034 + rand() * 0.026,
          phase: rand() * Math.PI * 2,
        });
      }
    } else {
      // Compact heavy coin-pouch jingle (like tossing/shaking coins inside a full coin bag)
      for (let i = 0; i < 14; i++) {
        const wave = i < 7 ? i * 0.011 : 0.095 + (i - 7) * 0.024;
        strikes.push({
          t: wave + rand() * 0.012,
          amp: (i < 7 ? 0.78 : 0.44) * (0.7 + rand() * 0.4),
          pitch: 0.87 + rand() * 0.32,
          decay: 0.024 + rand() * 0.026,
          phase: rand() * Math.PI * 2,
        });
      }
    }

    // Authentic stamped brass/gold coin inharmonic circular-plate modal frequencies
    const baseModes = [
      { f: 2840, a: 0.46, dMult: 1.15 },
      { f: 4460, a: 0.68, dMult: 1.00 },
      { f: 6380, a: 0.60, dMult: 0.86 },
      { f: 8620, a: 0.42, dMult: 0.70 },
      { f: 11140, a: 0.24, dMult: 0.52 },
    ];

    // Pre-generate gentle leather/canvas bag friction rustle + initial pouch weight thump
    let lpState = 0;
    let bpState = 0;
    for (let i = 0; i < len; i++) {
      const t = i * invSr;
      // Soft heavy pouch thump at impact (very brief damped leather sack weight)
      let bagBody = 0;
      if (t < 0.085) {
        const thumpEnv = Math.exp(-t / 0.018);
        bagBody += Math.sin(2 * Math.PI * (128 - t * 480) * t) * thumpEnv * (isDrop ? 0.42 : 0.26);
      }
      // Canvas/leather coin-bag fabric rustle envelope
      const rustleEnv = isDrop
        ? (t < 0.38 ? Math.sin(Math.min(1, t / 0.04) * Math.PI * 0.5) * Math.exp(-Math.max(0, t - 0.06) / 0.14) : 0)
        : (t < 0.22 ? Math.sin(Math.min(1, t / 0.025) * Math.PI * 0.5) * Math.exp(-Math.max(0, t - 0.04) / 0.075) : 0);
      const wn = rand() * 2 - 1;
      lpState += 0.24 * (wn - lpState);
      bpState += 0.07 * (lpState - bpState);
      const bagRustle = (lpState - bpState) * rustleEnv * (isDrop ? 0.55 : 0.42);
      data[i] = bagBody + bagRustle;
    }

    // Add every metallic coin-on-coin modal ring into the sample buffer
    for (let k = 0; k < strikes.length; k++) {
      const st = strikes[k];
      const startIdx = Math.max(0, Math.floor(st.t * sr));
      const ringSamples = Math.min(len - startIdx, Math.floor((st.decay * 5.2 + 0.012) * sr));
      for (let j = 0; j < ringSamples; j++) {
        const dt = j * invSr;
        // Crisp 0.9ms metal-on-metal contact tick
        let hit = dt < 0.0009 ? (rand() * 2 - 1) * (1 - dt / 0.0009) * 0.36 : 0;
        for (let m = 0; m < baseModes.length; m++) {
          const md = baseModes[m];
          const freq = md.f * st.pitch;
          if (freq < sr * 0.45) {
            hit += Math.sin(2 * Math.PI * freq * dt + st.phase + m * 0.9) * Math.exp(-dt / (st.decay * md.dMult)) * md.a;
          }
        }
        data[startIdx + j] += hit * st.amp * 0.24;
      }
    }

    // Normalize with clean smooth fade-out
    let maxAbs = 0.0001;
    for (let i = 0; i < len; i++) {
      const a = Math.abs(data[i]);
      if (a > maxAbs) maxAbs = a;
    }
    const scale = 0.92 / maxAbs;
    const fadeLen = Math.min(Math.floor(sr * 0.025), Math.floor(len * 0.15));
    for (let i = 0; i < len; i++) {
      let env = scale;
      if (i >= len - fadeLen) env *= (len - i) / fadeLen;
      data[i] *= env;
    }
    return buf;
  }

  _getCoinBagBuffer(kind = 'drop', variant = 0) {
    if (!this.ctx) return null;
    if (!this._coinBagBuffers) this._coinBagBuffers = {};
    const key = `${kind}_${variant}`;
    if (!this._coinBagBuffers[key]) {
      this._coinBagBuffers[key] = this._buildCoinBagBuffer(kind, variant);
    }
    return this._coinBagBuffers[key];
  }

  // Heavy bag-of-coins spill & rattle cascade when a Boss is defeated and drops gold coins
  playCoinBagDrop() {
    this.unlock();
    if (!this.ctx) return;
    const bufA = this._getCoinBagBuffer('drop', 0);
    const bufB = this._getCoinBagBuffer('drop', 1);
    // Stereo layered double-bag cascade so the floor erupts with heavy jingling gold coins
    this._playBuffer(bufA, 1.05, 0.0, 0.98 + Math.random() * 0.06, 0.28, -0.24, 0, 0, true);
    this._playBuffer(bufB, 0.88, 0.075, 1.03 + Math.random() * 0.07, 0.30, 0.28, 0, 0, true);
    // Subtle warm low sack thump underneath
    this._tone('sine', 135, 52, 0.14, 0.34, 0, 0.004, false, 0.22);
  }

  // Rich heavy pouch-of-coins jingle when collecting boss gold coins
  playCoinBagPickup(combo = 1) {
    this.unlock();
    if (!this.ctx) return;
    const now = performance.now();
    if (this._lastCoinSfxTime && now - this._lastCoinSfxTime < 62) return;
    this._lastCoinSfxTime = now;
    const variant = Math.floor(Math.random() * 3);
    const buf = this._getCoinBagBuffer('pickup', variant);
    const pitchBoost = Math.min(0.18, Math.max(0, (combo - 1) * 0.016));
    const rate = 0.96 + pitchBoost + (Math.random() - 0.5) * 0.06;
    const pan = (Math.random() - 0.5) * 0.36;
    this._playBuffer(buf, 0.92, 0, rate, 0.22, pan, 0, 0, true);
  }

  // Prestigious relic acquisition chime when claiming a Boss Trophy (Fangtooth, Red Eyeball, etc.)
  playTrophyPickup() {
    this.unlock();
    if (!this.ctx) return;
    // Deep weighty relic boom + shimmering metallic bronze-gold harmonic chord
    this._tone('sine', 146.83, 55, 0.55, 0.65, 0, 0.004, false, 0.42);
    this._tone('triangle', 440.0, 440.0, 0.32, 0.42, 0.0, 0.004, false, 0.52);
    this._tone('triangle', 554.37, 554.37, 0.38, 0.42, 0.07, 0.004, false, 0.54);
    this._tone('triangle', 659.25, 659.25, 0.46, 0.46, 0.14, 0.004, false, 0.56);
    this._tone('sine', 880.0, 880.0, 0.72, 0.50, 0.21, 0.005, false, 0.62);
    this._tone('sine', 1318.51, 1318.51, 0.68, 0.34, 0.28, 0.005, false, 0.64);
    // Subtle metallic relic shimmer ring
    this._metalClick(3200, 0.09, 0.32, 0.02, 0.42, 0);
  }


  playShieldHit(broken = false, tierRemaining = 0, tierCracked = false) {
    this.unlock();
    if (!this.ctx) return;
    if (broken) {
      // LAST TIER CRACKING & BREAKING: Louder, unmistakable unique crystalline-ceramic shatter + metallic clink-snap + shield collapse!
      // 1. Sharp loud high-resonance metallic CLINK-SNAP at impact
      this._tone('sine', 2960, 1820, 0.24, 0.82, 0, 0.001, false, 0.42);
      this._tone('triangle', 4180, 2240, 0.18, 0.70, 0.004, 0.001, false, 0.46);
      // 2. Loud multi-shard crystalline armor glass/ceramic SHATTER cascade
      this._noise(0.56, 'highpass', 3800, 1100, 1.0, 0, 1.2, false, 0.58);
      this._noise(0.42, 'bandpass', 5600, 1900, 0.88, 0.02, 2.2, false, 0.52);
      const shardHz = [3620, 2890, 4480, 2340, 3180];
      shardHz.forEach((hz, i) => {
        this._tone('sine', hz, hz * 0.78, 0.14, 0.42, 0.025 + i * 0.032, 0.001, false, 0.50, (i % 2 ? -0.45 : 0.45));
      });
      // 3. Unique deep resonant power-down electric shield collapse + sub impact
      this._tone('sawtooth', 920, 118, 0.52, 0.66, 0.01, 0.002, true, 0.54);
      this._tone('sine', 165, 38, 0.46, 0.86, 0, 0.003, false, 0.40);
    } else if (tierCracked) {
      // ARMOR TIER CRACKED (stepping through tiers 5 -> 4 -> 3 -> 2 -> 1):
      // Clear, crisp, distinct metallic-ceramic CLINK + sharp crack tuned to remaining tier!
      const tierStep = Math.max(1, Math.min(4, tierRemaining || 1));
      const baseClink = 1650 + tierStep * 240; // Clear descending clink pitch as tiers crack down
      // Crisp bright metallic plate CLINK (two clean bell-like partials)
      this._tone('sine', baseClink, baseClink * 0.96, 0.22, 0.66, 0, 0.001, false, 0.40);
      this._tone('triangle', baseClink * 1.52, baseClink * 1.46, 0.17, 0.52, 0.003, 0.001, false, 0.44);
      this._tone('sine', baseClink * 2.18, baseClink * 2.04, 0.11, 0.36, 0.006, 0.001, false, 0.46);
      // Distinct ceramic plate CRACK snap immediately after the clink
      this._noise(0.14, 'bandpass', 4200, 1750, 0.72, 0.012, 2.6, false, 0.36);
      this._tone('triangle', 980, 440, 0.14, 0.34, 0.015, 0.002, false, 0.34);
    } else {
      // Standard armor shield deflection: clear distinct metallic CLINK ping
      const tierStep = Math.max(1, Math.min(5, tierRemaining || 1));
      const pingHz = 1850 + tierStep * 170;
      this._tone('sine', pingHz, pingHz * 0.94, 0.13, 0.48, 0, 0.001, false, 0.34);
      this._tone('triangle', pingHz * 1.58, pingHz * 1.48, 0.09, 0.34, 0.003, 0.001, false, 0.36);
      this._noise(0.065, 'bandpass', 3200, 1600, 0.42, 0, 2.4, false, 0.28);
    }
  }

  playCountdownTick(sec = 3) {
    this.unlock();
    if (!this.ctx) return;
    const freq = sec <= 1 ? 1046.5 : sec === 2 ? 880 : 698.46;
    this._tone('triangle', freq, freq, 0.11, 0.28, 0, 0.002, false, 0.36);
  }

  playSlide() {
    this.unlock();
    if (!this.ctx) return;
    this._noise(0.44, 'bandpass', 1450, 280, 0.52, 0, 1.3, false, 0.22);
    this._tone('sine', 145, 48, 0.3, 0.38, 0, 0.005, false, 0.18);
  }

  playDashWhoosh(isSecondDash = false) {
    this.unlock();
    if (!this.ctx) return;
    const pitchBoost = isSecondDash ? 1.24 : 1.0;
    // Layered rushing air WHOOSH (bandpass noise sweep + airy highpass tail)
    this._noise(0.32, 'bandpass', 420 * pitchBoost, 2650 * pitchBoost, 0.72, 0, 1.6, false, 0.26);
    this._noise(0.28, 'bandpass', 2400 * pitchBoost, 340 * pitchBoost, 0.62, 0.06, 1.4, false, 0.24);
    this._noise(0.22, 'highpass', 2200 * pitchBoost, 4800 * pitchBoost, 0.34, 0.02, 1.2, false, 0.20);
    // Kinetic sub-bass propulsion kick
    this._tone('sine', 165 * pitchBoost, 42, 0.24, 0.68, 0, 0.004, false, 0.22);
    // Sleek neon-pink phase shimmer harmonic (extra punch on 2nd dash!)
    this._tone('triangle', 320 * pitchBoost, 780 * pitchBoost, 0.18, 0.26, 0.01, 0.006, false, 0.28);
    if (isSecondDash) {
      this._tone('sine', 640, 1280, 0.20, 0.24, 0.03, 0.005, false, 0.32);
    }
  }

  playJump() {
    this.unlock();
    if (!this.ctx) return;
    this._tone('sine', 110, 210, 0.13, 0.3, 0, 0.004, false, 0.15);
    this._noise(0.09, 'lowpass', 620, 220, 0.26, 0, 1.0, false, 0.15);
  }

  playDoubleJump() {
    this.unlock();
    if (!this.ctx) return;
    // Deep kinetic lift thump + rushing upward air burst + reddish-purple aura harmonic shimmer
    this._tone('sine', 95, 290, 0.24, 0.56, 0, 0.004, false, 0.24);
    this._noise(0.28, 'bandpass', 480, 2950, 0.54, 0, 1.5, false, 0.28);
    this._tone('triangle', 260, 620, 0.26, 0.32, 0.02, 0.005, false, 0.36);
    this._tone('sine', 520, 1080, 0.34, 0.26, 0.05, 0.006, false, 0.44);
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
    // Level 100 Final Boss Maul the Unending is completely, eerily SILENT
    if (alienType === 'maul_unending') return;
    this.unlock();
    if (!this.ctx) return;
    const v = 0.82 + Math.random() * 0.38; // Organic pitch/formant variation per scream
    const variant = Math.floor(Math.random() * 3);
    const pan = typeof opts.pan === 'number' ? Math.max(-0.95, Math.min(0.95, opts.pan)) : null;
    const pistolBoost = Boolean(opts.pistolScream);
    const baseVol = typeof opts.vol === 'number' ? Math.max(0.18, Math.min(1.25, opts.vol)) : 1.0;
    const vol = pistolBoost ? Math.min(1.88, baseVol * 1.68) : baseVol;

    // Extra loud visceral agony shriek layer whenever Dual Desert Eagles hit or kill an enemy!
    if (pistolBoost && (kind === 'hurt' || kind === 'death')) {
      const dur = kind === 'death' ? 0.72 : 0.34;
      this._monsterVocal(1480 * v, 310 * v, 155, 360, dur, Math.min(1.15, 0.78 * vol), 0, 0.54, pan);
      this._tone('sawtooth', 1820 * v, 440 * v, dur * 0.82, Math.min(0.85, 0.52 * vol), 0.01, 0.003, true, 0.48, pan || 0);
      this._noise(dur * 0.58, 'bandpass', 2900 * v, 860, Math.min(0.75, 0.46 * vol), 0.015, 2.0, true, 0.40, pan || 0);
    }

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

    // 2. Crawling Xeno-Mite, Flesheater Spider & Deformed Bug — frantic wet chittering squeals & carapace crunches
    if (alienType === 'crawler' || alienType === 'flesheater_spider' || alienType === 'deformed_bug') {
      const pitchMul = alienType === 'deformed_bug' ? 0.72 : 1.0;
      if (kind === 'ambient') {
        this._bugChitter(6, 1850 * v * pitchMul, 0.38 * vol, 0.036);
      } else if (kind === 'lunge') {
        this._bugChitter(5, 2400 * v * pitchMul, 0.54 * vol, 0.02);
        this._monsterVocal(1320 * v * pitchMul, 520 * v * pitchMul, 125, 260, 0.24, 0.48 * vol, 0.01, 0.32, pan);
      } else if (kind === 'hurt') {
        this.playBloodGore(false);
        this._tone('sawtooth', 980 * v * pitchMul, 1480 * v * pitchMul, 0.13, 0.42 * vol, 0, 0.002, true, 0.28, pan || 0);
        this._bugChitter(3, 1650 * v * pitchMul, 0.42 * vol, 0.022);
      } else if (kind === 'death') {
        this.playBloodGore(true);
        this._bugChitter(4, 1300 * v * pitchMul, 0.52 * vol, 0.024);
        this._monsterVocal(1120 * v * pitchMul, 190 * v * pitchMul, 95, 240, 0.34, 0.54 * vol, 0.01, 0.38, pan);
        this._noise(0.18, 'bandpass', 2800 * pitchMul, 680 * pitchMul, 0.62 * vol, 0, 2.2, true, 0.25, pan || 0);
      } else {
        this._bugChitter(4, 2150 * v * pitchMul, 0.48 * vol, 0.028);
        this._noise(0.18, 'bandpass', 3100 * pitchMul, 1200 * pitchMul, 0.46 * vol, 0.02, 2.4, true, 0.24, pan || 0);
      }
      return;
    }

    // 2B. Hollow Celestial (Round 30 Desert Scorpion Sovereign) — razor chitin clacks, hollow celestial chimes & venom hiss
    if (alienType === 'hollow_celestial') {
      if (kind === 'ambient') {
        this._bugChitter(5, 1950 * v, 0.34 * vol, 0.04);
        this._tone('sine', 293.66 * v, 277.18 * v, 0.65, 0.16 * vol, 0.04, 0.04, false, 0.72, pan || 0);
      } else if (kind === 'lunge' || kind === 'attack') {
        this._bugChitter(6, 2500 * v, 0.56 * vol, 0.022);
        this._monsterVocal(210 * v, 62 * v, 58, 150, 0.48, 0.74 * vol, 0, 0.52, pan);
        this._noise(0.24, 'bandpass', 3200, 950, 0.42 * vol, 0.02, 2.2, true, 0.38, pan || 0);
      } else if (kind === 'spit') {
        // Sharp scorpion stinger whip-crack + glowing celestial venom hiss!
        this._noise(0.18, 'highpass', 3600, 1200, 0.54 * vol, 0, 2.0, true, 0.34, pan || 0);
        this._tone('triangle', 739.99 * v, 311.13 * v, 0.24, 0.38 * vol, 0.01, 0.004, false, 0.55, pan || 0);
        this._bugChitter(3, 2700 * v, 0.42 * vol, 0.018);
      } else if (kind === 'hurt') {
        this.playBloodGore(false);
        this._bugChitter(4, 2100 * v, 0.48 * vol, 0.025);
        this._monsterVocal(280 * v, 110 * v, 62, 130, 0.28, 0.58 * vol, 0, 0.44, pan);
      } else if (kind === 'death') {
        this.playBloodGore(true);
        this._bugChitter(9, 1750 * v, 0.62 * vol, 0.028);
        this._monsterVocal(260 * v, 28 * v, 54, 145, 1.65, 0.94 * vol, 0, 0.72, pan);
        this._tone('sine', 587.33, 146.83, 1.55, 0.34 * vol, 0.05, 0.02, false, 0.85, pan || 0);
        this._tone('sine', 110, 22, 1.45, 0.88 * vol, 0.02, 0.005, false, 0.55, pan || 0);
      } else if (kind === 'roar') {
        this._bugChitter(8, 2400 * v, 0.56 * vol, 0.026);
        this._monsterVocal(178 * v, 42 * v, 52, 140, 1.38, 0.88 * vol, 0, 0.68, pan);
        this._tone('sine', 739.99, 293.66, 1.25, 0.26 * vol, 0.04, 0.03, false, 0.82, pan || 0);
      }
      return;
    }

    // 2C. Mother of Nothing (Round 10 Pale Upright Worm Boss) — eerie hollow moans, smiling lunge shriek & wet mouth poison spit
    if (alienType === 'mother_of_nothing') {
      if (kind === 'ambient') {
        this._monsterVocal(142 * v, 98 * v, 18, 42, 1.05, 0.34 * vol, 0, 0.72, pan);
        this._noise(0.55, 'bandpass', 720, 260, 0.16 * vol, 0.08, 3.8, false, 0.65, pan || 0);
      } else if (kind === 'lunge') {
        // Uncanny smiling-jaw snap + rushing wet hiss + chilling high hollow horror shriek!
        this._noise(0.10, 'highpass', 3400, 1600, 0.56 * vol, 0, 2.2, false, 0.42, pan || 0);
        this._monsterVocal(920 * v, 210 * v, 84, 210, 0.62, 0.78 * vol, 0.02, 0.64, pan);
        this._tone('sine', 1320 * v, 540 * v, 0.46, 0.24 * vol, 0.03, 0.01, false, 0.78, pan || 0);
      } else if (kind === 'spit') {
        // Wet pressurized venomous mouth-poison spit!
        this._noise(0.24, 'bandpass', 2400, 680, 0.64 * vol, 0, 2.6, true, 0.44, pan || 0);
        this._tone('sawtooth', 420 * v, 130 * v, 0.22, 0.34 * vol, 0.01, 0.004, true, 0.42, pan || 0);
        this._tone('sine', 780 * v, 290 * v, 0.16, 0.22 * vol, 0.04, 0.004, false, 0.48, pan || 0);
      } else if (kind === 'attack') {
        this._monsterVocal(340 * v, 92 * v, 44, 110, 0.36, 0.72 * vol, 0, 0.50, pan);
        this._noise(0.18, 'bandpass', 2100, 620, 0.46 * vol, 0, 2.0, true, 0.36, pan || 0);
      } else if (kind === 'hurt') {
        this.playBloodGore(false);
        this._monsterVocal(460 * v, 190 * v, 36, 85, 0.32, 0.52 * vol, 0, 0.60, pan);
      } else if (kind === 'death') {
        this.playBloodGore(true);
        this._monsterVocal(360 * v, 36 * v, 28, 72, 1.85, 0.92 * vol, 0, 0.82, pan);
        this._tone('sine', 493.88, 65.41, 1.75, 0.32 * vol, 0.04, 0.02, false, 0.88, pan || 0);
        this._tone('sine', 96, 22, 1.55, 0.86 * vol, 0.02, 0.005, false, 0.60, pan || 0);
      } else if (kind === 'roar') {
        // Slow, haunting hollow void-groan during her ominous horror reveal
        this._monsterVocal(132 * v, 54 * v, 22, 58, 2.15, 0.76 * vol, 0.15, 0.82, pan);
        this._tone('sine', 277.18, 185.0, 2.1, 0.20 * vol, 0.22, 0.45, false, 0.88, pan || 0);
      }
      return;
    }

    const isBoss = ['mother_of_nothing', 'tyrant', 'broodmother', 'hollow_celestial', 'butcher', 'leviathan', 'reaper', 'juggernaut', 'overlord'].includes(alienType);

    // 3. Larger Alien Horror Screams, Stalking Hisses & Predatory Lunge Shrieks
    if (kind === 'ambient') {
      if (alienType === 'mauler' || isBoss) {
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
      if (alienType === 'mauler' || isBoss) {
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
      if (isBoss || alienType === 'mauler') {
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
      if (isBoss) {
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

    if (alienType === 'mauler' || isBoss) {
      this._monsterVocal(135 * v, 50 * v, 38, 76, 0.38, 0.62 * vol, 0, 0.36, pan);
    } else {
      this._monsterVocal(920 * v, 260 * v, 112, 230, 0.28, 0.48 * vol, 0, 0.34, pan);
    }
  }

  // Loud, guttural, intimidating dog growl + aggressive snarl when Spark deploys or lunges to attack!
  playSparkGrowl(intense = false, pan = 0) {
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const dur = intense ? 0.92 : 0.62;
    const vol = intense ? 1.15 : 0.92;
    const v = 0.94 + Math.random() * 0.12;

    // 1. Deep resonant canine chest rumble with rolling 28 Hz guttural throat flutter
    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(84 * v, now);
    osc.frequency.exponentialRampToValueAtTime(118 * v, now + dur * 0.28);
    osc.frequency.exponentialRampToValueAtTime(54 * v, now + dur);

    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(46 * v, now);
    osc2.frequency.exponentialRampToValueAtTime(64 * v, now + dur * 0.32);
    osc2.frequency.exponentialRampToValueAtTime(34 * v, now + dur);

    lfo.type = 'sawtooth';
    lfo.frequency.setValueAtTime(intense ? 31 : 26, now);
    lfo.frequency.linearRampToValueAtTime(21, now + dur);
    lfoGain.gain.setValueAtTime(32, now);
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(320 * v, now);
    filter.frequency.exponentialRampToValueAtTime(540 * v, now + dur * 0.3);
    filter.frequency.exponentialRampToValueAtTime(210 * v, now + dur);
    filter.Q.value = 2.4;

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.76 * vol, now + 0.045);
    gain.gain.setValueAtTime(0.72 * vol, now + dur * 0.62);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    osc.start(now);
    osc2.start(now);
    lfo.start(now);
    osc.stop(now + dur + 0.04);
    osc2.stop(now + dur + 0.04);
    lfo.stop(now + dur + 0.04);

    // 2. Aggressive snarling breath rasp + sub-bass chest thump + optional fierce bark snap
    this._noise(dur * 0.85, 'bandpass', 1150 * v, 420 * v, 0.58 * vol, 0.02, 1.9, true, 0.32, pan || 0);
    this._tone('sine', 78, 32, dur * 0.72, 0.68 * vol, 0, 0.006, false, 0.28, pan || 0);
    if (intense) {
      this._monsterVocal(210 * v, 88 * v, 36, 95, 0.42, 0.74 * vol, 0.06, 0.34, pan || 0);
    }
  }

  // Gruesome jaw-clamp + wet flesh tear crunch when Spark chews up enemies
  playSparkBite(pan = 0) {
    this.unlock();
    if (!this.ctx) return;
    this.playBloodGore(true);
    this._noise(0.16, 'bandpass', 2400, 520, 0.68, 0, 2.0, true, 0.28, pan || 0);
    this._tone('sawtooth', 148, 52, 0.14, 0.58, 0, 0.003, true, 0.24, pan || 0);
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

  // Wet ripping flesh tear + splashy arterial splatter + razor bone-claw scrape when a monster slashes the player
  playClawSlash() {
    this.unlock();
    if (!this.ctx) return;
    this.playBloodGore(false);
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

      case 'upgrade_dash':
        // Pink Double Dash unlock: twin crisp whoosh surges + shimmering high neon chord!
        this._noise(0.24, 'bandpass', 520, 3200, 0.56, 0, 1.7, false, 0.28);
        this._noise(0.24, 'bandpass', 780, 4200, 0.58, 0.14, 1.7, false, 0.30);
        this._tone('triangle', 523.25, 783.99, 0.22, 0.40, 0.08, 0.004, false, 0.44);
        this._tone('sine', 783.99, 1046.5, 0.28, 0.38, 0.20, 0.004, false, 0.48);
        this._tone('sine', 1046.5, 1567.98, 0.34, 0.32, 0.28, 0.005, false, 0.52);
        break;

      case 'upgrade_double_jump':
        // Deep purple-red Double Jump unlock: twin rising kinetic lifts + arcane crimson-violet chord
        this._tone('sine', 110, 260, 0.20, 0.58, 0, 0.004, false, 0.28);
        this._tone('sine', 220, 520, 0.26, 0.50, 0.12, 0.004, false, 0.34);
        this._noise(0.28, 'bandpass', 620, 3400, 0.46, 0.06, 1.6, false, 0.30);
        this._tone('triangle', 440, 659.25, 0.28, 0.36, 0.18, 0.004, false, 0.46);
        this._tone('sine', 880, 1318.5, 0.38, 0.32, 0.24, 0.005, false, 0.52);
        break;

      case 'upgrade_immunity':
        // Dark-green Aegis Immunity 5s shield activation: resonant emerald sub-barrier + harmonic shimmer
        this._tone('sine', 92, 184, 0.32, 0.66, 0, 0.006, false, 0.36);
        this._tone('triangle', 329.63, 493.88, 0.36, 0.42, 0.05, 0.006, false, 0.48);
        this._tone('sine', 659.25, 987.77, 0.44, 0.34, 0.14, 0.006, false, 0.56);
        this._noise(0.26, 'bandpass', 920, 2800, 0.32, 0.03, 2.2, false, 0.36);
        break;

      case 'upgrade_revive':
        // Revival Bandage medical defibrillator pulse + warm life-restoring major chord
        this._tone('sine', 165, 330, 0.18, 0.58, 0, 0.004, false, 0.32);
        this._tone('triangle', 523.25, 659.25, 0.32, 0.42, 0.06, 0.004, false, 0.46);
        this._tone('sine', 783.99, 1046.5, 0.46, 0.38, 0.14, 0.005, false, 0.54);
        this._noise(0.16, 'bandpass', 1800, 3200, 0.24, 0.02, 2.0, false, 0.26);
        break;

      case 'upgrade_ammo':
        this._tone('sine', 145, 40, 0.2, 0.72, 0, 0.002, false, 0.25);
        this._noise(0.1, 'bandpass', 2000, 780, 0.5, 0.02, 2.1, false, 0.22);
        this._noise(0.07, 'bandpass', 3200, 1650, 0.44, 0.13, 2.8, false, 0.24);
        this._tone('triangle', 392, 587.33, 0.32, 0.38, 0.2, 0.004, false, 0.38);
        break;

      case 'upgrade_cryo':
        // Crystalline sub-zero cryo armory unlock chime
        this._noise(0.32, 'highpass', 3400, 1600, 0.45, 0, 1.5, false, 0.42);
        this._tone('sine', 1046.5, 1318.5, 0.22, 0.36, 0.02, 0.003, false, 0.52);
        this._tone('triangle', 1567.98, 2093.0, 0.36, 0.40, 0.10, 0.003, false, 0.56);
        this._tone('sine', 2637.0, 2637.0, 0.50, 0.34, 0.18, 0.004, false, 0.60);
        break;

      case 'upgrade_shock':
        // High-voltage Tesla capacitor charge + snappy electric arc chime
        this._noise(0.18, 'bandpass', 5200, 2400, 0.48, 0, 2.5, false, 0.35);
        this._tone('sawtooth', 440, 880, 0.14, 0.28, 0.01, 0.002, true, 0.42);
        this._tone('triangle', 1318.5, 1975.5, 0.22, 0.36, 0.08, 0.002, false, 0.48);
        this._tone('sine', 2349.3, 2793.8, 0.32, 0.32, 0.15, 0.003, false, 0.52);
        break;

      case 'upgrade_shield':
        // Ballistic armor plate slide-in clack + rising tactical shield charge hum
        this._noise(0.08, 'bandpass', 1800, 900, 0.52, 0, 2.4, false, 0.25);
        this._tone('sine', 165, 58, 0.22, 0.72, 0.02, 0.002, false, 0.3);
        this._tone('triangle', 329.63, 493.88, 0.26, 0.42, 0.10, 0.004, false, 0.46);
        this._tone('sine', 659.25, 987.77, 0.38, 0.38, 0.18, 0.004, false, 0.54);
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

  playWaveStart(isBoss = false, isSilentBoss = false, bossType = null) {
    this.unlock();
    if (!this.ctx) return;
    if (bossType === 'mother_of_nothing') {
      this.startBossMusic('mother_of_nothing');
      this.playAlienSound('mother_of_nothing', 'roar');
      return;
    }
    if (bossType === 'hollow_celestial') {
      this.startBossMusic('hollow_celestial');
      this.playAlienSound('hollow_celestial', 'roar');
      return;
    }
    this.stopBossMusic();
    if (isSilentBoss) {
      // Maul the Unending arrives in eerie, dead silence — only a faint sub-bass pressure drop
      this._tone('sine', 42, 22, 1.4, 0.32, 0, 0.25, false, 0.55);
      return;
    }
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

  playGasPour() {
    this.unlock();
    if (!this.ctx) return;
    // Glugging liquid gasoline pour from metal jerrycan + splash
    for (let i = 0; i < 6; i++) {
      const delay = i * 0.085;
      const f0 = 260 + (i % 2) * 90 + Math.random() * 40;
      this._tone('sine', f0, f0 * 1.42, 0.075, 0.32, delay, 0.006, false, 0.25);
      this._noise(0.09, 'bandpass', 1100 + i * 120, 680, 0.22, delay, 2.2, false, 0.28);
    }
  }

  playFireBlast() {
    this.unlock();
    if (!this.ctx) return;
    // Massive gasoline circular WHOOSH-BOOM ignition + roaring 5-second crackling inferno!
    this._tone('sine', 110, 28, 0.55, 0.95, 0, 0.006, false, 0.52);
    this._noise(0.75, 'bandpass', 420, 1450, 0.92, 0, 0.9, true, 0.62);
    this._noise(0.42, 'lowpass', 1800, 180, 0.85, 0.02, 0.6, true, 0.50);
    // Sustained 4.8s roaring fire crackle
    this._noise(4.6, 'bandpass', 620, 320, 0.34, 0.28, 1.1, false, 0.45);
    for (let i = 0; i < 12; i++) {
      const d = 0.35 + i * 0.38 + Math.random() * 0.12;
      this._noise(0.06, 'highpass', 2400 + Math.random() * 1400, 1600, 0.26, d, 1.8, false, 0.25);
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

  // ===== TACTICAL BATTLE VOICE & MILITARY RADIO COMMS ENGINE =====

  _initBattleVoice() {
    if (this._voiceInitialized) return;
    this._voiceInitialized = true;
    try {
      const synth = window.speechSynthesis;
      if (!synth) return;
      const pickVoice = () => {
        const voices = synth.getVoices ? synth.getVoices() : [];
        if (!voices || voices.length === 0) return;
        const preferredNames = [
          'daniel', 'alex', 'aaron', 'arthur', 'oliver', 'david', 'mark', 'fred',
          'google uk english male', 'google us english', 'microsoft david', 'microsoft mark',
          'ralph', 'gordon', 'male',
        ];
        const enVoices = voices.filter((v) => /^en/i.test(v.lang || ''));
        const pool = enVoices.length > 0 ? enVoices : voices;
        let best = null;
        let bestScore = -1;
        for (const v of pool) {
          const nm = (v.name || '').toLowerCase();
          let score = 0;
          if (/en[-_]us/i.test(v.lang || '')) score += 4;
          else if (/en[-_]gb/i.test(v.lang || '')) score += 3;
          if (v.localService) score += 2;
          for (let i = 0; i < preferredNames.length; i++) {
            if (nm.includes(preferredNames[i])) {
              score += 20 - i;
              break;
            }
          }
          if (/samantha|victoria|karen|moira|tessa|fiona|female|zira/i.test(nm)) score -= 6;
          if (score > bestScore) {
            bestScore = score;
            best = v;
          }
        }
        this._preferredVoice = best;
      };
      pickVoice();
      if (typeof synth.addEventListener === 'function') {
        synth.addEventListener('voiceschanged', pickVoice);
      } else if ('onvoiceschanged' in synth) {
        synth.onvoiceschanged = pickVoice;
      }
    } catch {}
  }

  stopBattleVoice() {
    try {
      if (window.speechSynthesis && (window.speechSynthesis.speaking || window.speechSynthesis.pending)) {
        window.speechSynthesis.cancel();
      }
    } catch {}
    this._voiceActiveUntil = 0;
    this._voiceCurrentPriority = 0;
  }

  // Authentic military VHF push-to-talk click + bandpass static squelch + tactical pip
  playRadioChirp(kind = 'open', urgent = false) {
    if (this.muted || this.volume <= 0.005 || !this.ctx || !this.sfxBus) return;
    try {
      if (kind === 'open') {
        this._noise(0.055, 'bandpass', 2100, 1450, 0.24, 0, 2.8, false, 0.08);
        this._tone('triangle', urgent ? 1180 : 940, urgent ? 1480 : 1120, 0.042, 0.14, 0.008, 0.002, false, 0.08);
        if (urgent) {
          this._tone('triangle', 1480, 1480, 0.04, 0.13, 0.06, 0.002, false, 0.08);
        }
      } else {
        this._noise(0.048, 'bandpass', 1800, 1100, 0.20, 0, 2.5, false, 0.06);
        this._tone('sine', 780, 560, 0.036, 0.10, 0.004, 0.002, false, 0.06);
      }
    } catch {}
  }

  // Trigger a context-aware spoken military callout driven by live gameplay detection!
  playBattleVoice(category, opts = {}) {
    if (!this.voiceEnabled || this.muted || this.volume <= 0.005) return false;
    const now = performance.now();

    const CATALOG = {
      deploy: {
        priority: 3, cooldown: 10000, tag: 'DEPLOY',
        lines: [
          'Lock and load. Sector nine is crawling with hostiles.',
          'Weapons hot. Keep your head on a swivel.',
          'Breach confirmed. Light them up, soldier!',
        ],
      },
      behind_you: {
        priority: 3, cooldown: 5800, tag: 'SIX O\'CLOCK',
        lines: [
          'Contact six o\'clock! Right behind you!',
          'Check your six! Hostile on your back!',
          'Behind you! Turn around now!',
        ],
      },
      flank_left: {
        priority: 2, cooldown: 6800, tag: 'LEFT FLANK',
        lines: [
          'Left flank! Hostile closing on your left!',
          'Watch your left side — movement!',
        ],
      },
      flank_right: {
        priority: 2, cooldown: 6800, tag: 'RIGHT FLANK',
        lines: [
          'Right flank! Contact on your right!',
          'Watch your right — hostile coming in hot!',
        ],
      },
      swarm: {
        priority: 2, cooldown: 9500, tag: 'SWARM ALERT',
        lines: [
          'They\'re swarming us! Hold the line!',
          'Multiple hostiles closing fast — mow them down!',
          'We\'re getting boxed in! Keep moving and fire!',
        ],
      },
      flyers: {
        priority: 2, cooldown: 12000, tag: 'AIRBORNE',
        lines: [
          'Eyes up! Plasma wasps overhead!',
          'Airborne hostiles! Shoot them out of the sky!',
        ],
      },
      crawlers: {
        priority: 1, cooldown: 12000, tag: 'LOW CONTACT',
        lines: [
          'Watch the floor! Flesheaters rushing low!',
          'Crawlers at your boots — stomp them out!',
        ],
      },
      boss_mother_of_nothing: {
        priority: 4, cooldown: 8000, tag: 'ROUND 10 // SOLO BOSS',
        lines: [
          'Wait... every other hostile just vanished. Something pale and nine feet tall is rising... Mother of Nothing!',
          'Do not look at that smile! Mother of Nothing is alone in the hall — watch the poison spit and her lunges!',
        ],
      },
      boss_tyrant: {
        priority: 3, cooldown: 8000, tag: 'BOSS BREACH',
        lines: [
          'Massive heat signature! Apex Tyrant breaching the hall!',
          'Four-armed demon incoming — aim for the skull!',
        ],
      },
      boss_broodmother: {
        priority: 4, cooldown: 8000, tag: 'ROUND 20 // SOLO BOSS',
        lines: [
          'The Endless Hunger is in the sector — massive hairy spider hunting alone! Stay off its fangs!',
          'Contact! Colossal spider boss breached solo! Do not let those jaws close!',
        ],
      },
      spark_deploy: {
        priority: 3, cooldown: 6000, tag: 'SPARK DEPLOYED',
        lines: [
          'Spark is out of the armored box! Tear them apart, boy!',
          'Spark unleashed! Go get them!',
        ],
      },
      boss_hollow_celestial: {
        priority: 4, cooldown: 8000, tag: 'ROUND 30 // SOLO BOSS',
        lines: [
          'Sandstorm surge in Sector Nine! Hollow Celestial — colossal scorpion sovereign, and it is coming alone!',
          'Contact! Hollow Celestial breached solo! Watch that overhead stinger and razor claws!',
        ],
      },
      boss_butcher: {
        priority: 3, cooldown: 8000, tag: 'BOSS BREACH',
        lines: [
          'The Flesh Butcher is loose! Keep clear of that cleaver!',
          'Heavy slaughterhouse titan charging — do not let him close!',
        ],
      },
      boss_leviathan: {
        priority: 3, cooldown: 8000, tag: 'BOSS BREACH',
        lines: [
          'Plague Leviathan detected! Dodge the acid barrages!',
          'Floating necrotic horror inbound — pour fire into that core!',
        ],
      },
      boss_reaper: {
        priority: 3, cooldown: 8000, tag: 'BOSS BREACH',
        lines: [
          'Nightmare Reaper on the hunt! Fast mover — stay sharp!',
          'Twin-scythe assassin in the dark! Don\'t let it flank you!',
        ],
      },
      boss_juggernaut: {
        priority: 3, cooldown: 8000, tag: 'BOSS BREACH',
        lines: [
          'Obsidian Juggernaut breaching! Heavy armor — aim for the visor!',
          'Armored siege titan inbound! Unload everything you\'ve got!',
        ],
      },
      boss_overlord: {
        priority: 3, cooldown: 8000, tag: 'BOSS BREACH',
        lines: [
          'Void Overlord airborne! Bring heavy firepower to the sky!',
          'Apex deity in the sector — take that winged monster down!',
        ],
      },
      boss_maul_unending: {
        priority: 4, cooldown: 10000, tag: 'LEVEL 55 // FINAL BOSS',
        lines: [
          'Dead silence... oh god. Maul the Unending is here. It is wrapped around itself!',
          'Not a single sound... Level fifty-five. Maul the Unending just breached the floor!',
        ],
      },
      pickup_mega: {
        priority: 4, cooldown: 5000, tag: 'DISMEMBER',
        lines: [
          'Dismember triggered! Every hostile in the round torn to shreds!',
          'Total dismemberment! Sector nine painted red!',
        ],
      },
      gas_ignite: {
        priority: 2, cooldown: 4500, tag: 'INFERNO',
        lines: [
          'Have a smoke on me! Burn in hell!',
          'Gas down — light them up!',
          'Circle of fire! Watch them roast!',
        ],
      },
      boss_half_hp: {
        priority: 3, cooldown: 10000, tag: 'BOSS WOUNDED',
        lines: [
          'Armor cracked! Halfway down — finish that beast!',
          'It\'s bleeding out! Keep hammering it!',
        ],
      },
      boss_slain: {
        priority: 3, cooldown: 5000, tag: 'BOSS KILLED',
        lines: [
          'Boss eliminated! That ugly bastard is down!',
          'Target neutralized! Hell of a fight, soldier!',
          'Nightmare obliterated! Sector holds!',
        ],
      },
      low_hp: {
        priority: 3, cooldown: 8500, tag: 'CRITICAL HP',
        lines: [
          'I\'m hit bad! Fall back and recover!',
          'Critical damage! Break contact and breathe!',
          'Bleeding out — get some distance now!',
        ],
      },
      hp_recovered: {
        priority: 1, cooldown: 11000, tag: 'VITALS OK',
        lines: [
          'Still standing. Back in the fight.',
          'Patched up — let\'s pay them back.',
        ],
      },
      reload_under_fire: {
        priority: 2, cooldown: 7500, tag: 'RELOADING',
        lines: [
          'Reloading under fire — stay back!',
          'Swapping mag! Give me a second!',
          'Fresh mag going in!',
        ],
      },
      ammo_dry: {
        priority: 2, cooldown: 6500, tag: 'AMMO DRY',
        lines: [
          'Dry mag! Grab ammo or hit the wall buy!',
          'Out of rounds! Switch weapons now!',
        ],
      },
      headshot: {
        priority: 1, cooldown: 7000, tag: 'HEADSHOT',
        lines: [
          'Clean dome shot!',
          'Right between the eyes!',
          'Lights out!',
        ],
      },
      headshot_streak: {
        priority: 2, cooldown: 7000, tag: 'DEADSHOT',
        lines: [
          'Surgical! Headshot streak!',
          'Dead-eye shooting — keep stacking them!',
          'Nothing but skull shots!',
        ],
      },
      double_kill: {
        priority: 1, cooldown: 6500, tag: 'DOUBLE KILL',
        lines: ['Two down!', 'Double kill!'],
      },
      triple_kill: {
        priority: 2, cooldown: 6000, tag: 'TRIPLE KILL',
        lines: ['Triple kill! Keep mowing them down!', 'Three in the dirt!'],
      },
      mega_kill: {
        priority: 2, cooldown: 5500, tag: 'MEGA KILL',
        lines: ['Mega kill! Absolute carnage!', 'Tearing right through the swarm!'],
      },
      ultra_kill: {
        priority: 3, cooldown: 5500, tag: 'ULTRA CARNAGE',
        lines: ['Ultra carnage! They can\'t touch us!', 'Unstoppable! Paint the walls red!'],
      },
      killstreak_10: {
        priority: 2, cooldown: 15000, tag: '10 STREAK',
        lines: ['Ten confirmed! Stay frosty!'],
      },
      killstreak_20: {
        priority: 2, cooldown: 15000, tag: '20 STREAK',
        lines: ['Twenty hostiles down! Keep the pressure on!'],
      },
      killstreak_35: {
        priority: 3, cooldown: 15000, tag: 'RAMPAGE',
        lines: ['Thirty five kills and still rolling! Pure firepower!'],
      },
      point_blank: {
        priority: 1, cooldown: 8500, tag: 'CLOSE RANGE',
        lines: ['Too close! Eat lead!', 'Get off me!'],
      },
      melee_kill: {
        priority: 2, cooldown: 6500, tag: 'BLADE KILL',
        lines: ['Up close and personal!', 'Blade work — messy!'],
      },
      frag_out: {
        priority: 1, cooldown: 5500, tag: 'FRAG OUT',
        lines: ['Frag out! Fire in the hole!', 'Grenade away!'],
      },
      frag_multikill: {
        priority: 2, cooldown: 6000, tag: 'DIRECT HIT',
        lines: ['Direct hit! Blew them to pieces!', 'Good frag — cleared the pack!'],
      },
      pickup_ammo: {
        priority: 2, cooldown: 5000, tag: 'MAX AMMO',
        lines: ['Max ammo! Locked and loaded!', 'Fresh magazines — let\'s go!'],
      },
      pickup_health: {
        priority: 2, cooldown: 5000, tag: 'MAX HEALTH',
        lines: ['Full vitals! Back at one hundred percent!', 'Stimmed up and ready to fight!'],
      },
      pickup_nuke: {
        priority: 3, cooldown: 5000, tag: 'NUKE',
        lines: ['Tactical nuke detonated! Vaporize them all!', 'Nuke away! Sector wiped clean!'],
      },
      weapon_buy: {
        priority: 2, cooldown: 5000, tag: 'ORDNANCE',
        lines: ['Heavy iron acquired. Let\'s test it.', 'New hardware online!'],
      },
      upgrade_buy: {
        priority: 1, cooldown: 6000, tag: 'UPGRADE',
        lines: ['System upgraded. Feeling the boost!', 'Gear dialed in — bring them on!'],
      },
      wave_clear: {
        priority: 2, cooldown: 5000, tag: 'ROUND CLEAR',
        lines: [
          'Sector clear. Reload and gear up.',
          'Wave neutralized. Catch your breath — more inbound.',
        ],
      },
      boss_incoming: {
        priority: 3, cooldown: 6000, tag: 'BOSS WARNING',
        lines: [
          'Brace yourself! Something massive is breaching next round!',
          'Warning — apex bio-signature approaching. Reload everything!',
        ],
      },
      kia: {
        priority: 3, cooldown: 4000, tag: 'K.I.A.',
        lines: [
          'Man down... Sector nine is lost.',
          'Overrun... going dark.',
        ],
      },
    };

    const entry = CATALOG[category];
    if (!entry && !opts.text) return false;
    const priority = opts.priority ?? (entry ? entry.priority : 1);
    const catCooldown = opts.cooldown ?? (entry ? entry.cooldown : 6000);
    const tag = opts.tag || (entry ? entry.tag : 'COMMS');

    // Enforce per-category cooldown
    const lastCatAt = this._voiceCatCooldowns[category] || 0;
    if (now - lastCatAt < catCooldown) return false;

    // Enforce global spacing & priority preemption (critical callouts can interrupt lower priority chatter)
    const minGlobalGap = priority >= 3 ? 1150 : priority === 2 ? 2300 : 3400;
    if (now - this._voiceLastSpokenAt < minGlobalGap) return false;
    if (now < this._voiceActiveUntil && priority <= this._voiceCurrentPriority) return false;

    let text = opts.text;
    if (!text && entry) {
      const lines = entry.lines;
      const prev = this._voiceLastLine[category];
      const candidates = lines.length > 1 ? lines.filter((l) => l !== prev) : lines;
      text = candidates[Math.floor(Math.random() * candidates.length)];
    }
    if (!text) return false;

    this._voiceLastLine[category] = text;
    this._voiceCatCooldowns[category] = now;
    this._voiceLastSpokenAt = now;
    this._voiceCurrentPriority = priority;

    // Estimate duration for comms HUD banner & overlap guard
    const estMs = Math.max(1500, Math.min(4400, 950 + text.length * 46));
    this._voiceActiveUntil = now + estMs;

    this.unlock();
    this.playRadioChirp('open', priority >= 3);

    // Notify HUD to display sleek tactical live comms strip
    if (this._voiceCallback) {
      try {
        this._voiceCallback({
          speaker: 'SGT. VANCE',
          tag,
          text,
          priority,
          durationMs: estMs,
        });
      } catch {}
    }

    // Speak through Web Speech Synthesis with deep tactical cadence
    try {
      const synth = window.speechSynthesis;
      if (synth && typeof SpeechSynthesisUtterance !== 'undefined') {
        if (synth.speaking || synth.pending) {
          synth.cancel();
        }
        const utt = new SpeechSynthesisUtterance(text);
        if (this._preferredVoice) utt.voice = this._preferredVoice;
        utt.lang = (this._preferredVoice && this._preferredVoice.lang) || 'en-US';
        utt.pitch = priority >= 3 ? 0.84 : 0.89;
        utt.rate = priority >= 3 ? 1.15 : 1.09;
        utt.volume = Math.max(0.15, Math.min(1.0, this.volume));
        utt.onend = () => {
          this._voiceActiveUntil = Math.min(this._voiceActiveUntil, performance.now() + 250);
          this._voiceCurrentPriority = 0;
          this.unlock();
          this.playRadioChirp('close', false);
        };
        utt.onerror = () => {
          this._voiceCurrentPriority = 0;
          this.unlock();
        };
        synth.speak(utt);
      }
    } catch {}

    return true;
  }
}
