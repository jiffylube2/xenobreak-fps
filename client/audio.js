// Mature Bio-Horror Procedural Web Audio Engine for XENOBREAK: Sector 09
// Features dark industrial ambient horror drone, low-health heartbeat, FM-distorted alien shrieks,
// heavy concussive gunfire with room-tail reverb, wet bone/arterial gore splatters,
// and unmistakable dark tactical sound effects for every upgrade.

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.distCurve = null;
    this.muted = false;
    this.volume = 0.78;
    this.ambientNodes = null;
    this.ambientGain = null;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;

      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.knee.value = 16;
      comp.ratio.value = 7;
      comp.attack.value = 0.002;
      comp.release.value = 0.14;
      this.master.connect(comp);
      comp.connect(this.ctx.destination);

      this.noiseBuffer = this._createNoiseBuffer(3.0);
      this.distCurve = this._makeDistortionCurve(65);
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(m) {
    this.muted = m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
  }

  _makeDistortionCurve(amount = 50) {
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

  // Eerie dark industrial horror ambient drone (sub-bass tension + dark metallic air)
  startAmbientHorror() {
    this.unlock();
    if (!this.ctx || this.ambientNodes) return;
    const t = this.ctx.currentTime;

    const ambGain = this.ctx.createGain();
    ambGain.gain.setValueAtTime(0.0001, t);
    ambGain.gain.linearRampToValueAtTime(0.16, t + 2.0);
    ambGain.connect(this.master);

    // Detuned ominous dark sub-bass drones (36Hz & 39.2Hz slow eerie beating)
    const osc1 = this.ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 36;

    const osc2 = this.ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 39.3;

    const droneFilter = this.ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 105;
    droneFilter.Q.value = 3.5;

    // Slow LFO modulating filter cutoff for breathing industrial dread
    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.14;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 35;
    lfo.connect(lfoGain);
    lfoGain.connect(droneFilter.frequency);

    osc1.connect(droneFilter);
    osc2.connect(droneFilter);
    droneFilter.connect(ambGain);

    // Cold haunting facility wind/ventilation hiss
    const wind = this.ctx.createBufferSource();
    wind.buffer = this.noiseBuffer;
    wind.loop = true;
    const windFilter = this.ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 340;
    windFilter.Q.value = 4.5;
    const windGain = this.ctx.createGain();
    windGain.gain.value = 0.18;
    wind.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(ambGain);

    osc1.start(t);
    osc2.start(t);
    lfo.start(t);
    wind.start(t);

    this.ambientGain = ambGain;
    this.ambientNodes = [osc1, osc2, lfo, wind];
  }

  stopAmbientHorror() {
    if (!this.ambientNodes || !this.ctx) return;
    const t = this.ctx.currentTime;
    if (this.ambientGain) {
      this.ambientGain.gain.setTargetAtTime(0.0001, t, 0.2);
    }
    const nodes = this.ambientNodes;
    this.ambientNodes = null;
    setTimeout(() => {
      for (const n of nodes) {
        try { n.stop(); } catch {}
      }
    }, 350);
  }

  playHeartbeat() {
    this.unlock();
    if (!this.ctx) return;
    this._tone('sine', 62, 34, 0.16, 0.42, 0, 0.01);
    this._tone('sine', 54, 30, 0.2, 0.3, 0.18, 0.01);
  }

  _noise(duration, filterType, freqStart, freqEnd, gainPeak, delay = 0, q = 1.0, distort = false) {
    if (!this.ctx || !this.noiseBuffer) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(25, freqStart), t);
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(25, freqEnd), t + duration);
    }

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainPeak, t + Math.min(0.006, duration * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    src.connect(filter);
    if (distort && this.distCurve) {
      const shaper = this.ctx.createWaveShaper();
      shaper.curve = this.distCurve;
      filter.connect(shaper);
      shaper.connect(g);
    } else {
      filter.connect(g);
    }
    g.connect(this.master);
    src.start(t);
    src.stop(t + duration + 0.03);
  }

  _tone(type, fStart, fEnd, duration, gainPeak, delay = 0, attack = 0.005, distort = false) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, fStart), t);
    if (fEnd !== fStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, fEnd), t + duration);
    }

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainPeak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    if (distort && this.distCurve) {
      const shaper = this.ctx.createWaveShaper();
      shaper.curve = this.distCurve;
      osc.connect(shaper);
      shaper.connect(g);
    } else {
      osc.connect(g);
    }
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.03);
  }

  // Disturbing FM-modulated monstrous vocal shriek/growl
  _monsterVocal(carrierStart, carrierEnd, modFreq, modDepth, duration, gainPeak, delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const carrier = this.ctx.createOscillator();
    const mod = this.ctx.createOscillator();
    const modGain = this.ctx.createGain();
    const shaper = this.ctx.createWaveShaper();
    const bp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    carrier.type = 'sawtooth';
    carrier.frequency.setValueAtTime(Math.max(30, carrierStart), t);
    carrier.frequency.exponentialRampToValueAtTime(Math.max(28, carrierEnd), t + duration);

    mod.type = 'sawtooth';
    mod.frequency.setValueAtTime(modFreq, t);
    modGain.gain.setValueAtTime(modDepth, t);

    shaper.curve = this.distCurve;
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(Math.min(2400, carrierStart * 1.9), t);
    bp.Q.value = 2.0;

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainPeak, t + Math.min(0.04, duration * 0.18));
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(shaper);
    shaper.connect(bp);
    bp.connect(g);
    g.connect(this.master);

    carrier.start(t);
    mod.start(t);
    carrier.stop(t + duration + 0.04);
    mod.stop(t + duration + 0.04);
  }

  // Heavy, gritty realistic tactical gunfire with concrete hallway reverb tail
  playWeaponFire(weaponId, overclockLevel = 0) {
    this.unlock();
    if (!this.ctx) return;
    const ocPitch = 1 + overclockLevel * 0.06;

    if (weaponId === 'pulse_rifle') {
      // Heavy realistic assault rifle crack + deep chest punch + dark corridor echo
      this._tone('sine', 135, 32, 0.12, 0.72, 0, 0.002);
      this._noise(0.09, 'bandpass', 1500, 320, 0.62, 0, 0.7, true);
      this._noise(0.035, 'highpass', 2800, 1400, 0.38, 0, 0.9);
      this._noise(0.24, 'lowpass', 720, 180, 0.2, 0.045, 0.8); // Concrete room tail
      if (overclockLevel > 0) {
        this._tone('sawtooth', 460 * ocPitch, 110, 0.11, 0.2, 0, 0.002, true);
      }
    } else if (weaponId === 'shotgun') {
      // Brutal booming 12-gauge combat shotgun + metallic slide rack
      this._tone('sine', 96, 22, 0.32, 0.95, 0, 0.002);
      this._tone('sawtooth', 78, 24, 0.22, 0.55, 0, 0.002, true);
      this._noise(0.32, 'lowpass', 1900, 140, 0.88, 0, 0.65, true);
      this._noise(0.45, 'lowpass', 580, 120, 0.28, 0.06, 0.7); // Heavy chamber echo
      // Gritty steel pump rack: CHAK-CHUK
      this._noise(0.055, 'bandpass', 2200, 1300, 0.26, 0.25, 2.8);
      this._noise(0.065, 'bandpass', 2900, 1500, 0.3, 0.34, 2.6);
    } else if (weaponId === 'smg') {
      // Tight suppressed/high-rate tactical carbine punch
      this._tone('triangle', 175, 48, 0.065, 0.52, 0, 0.002);
      this._noise(0.065, 'bandpass', 2100, 620, 0.48, 0, 1.0, true);
      this._noise(0.14, 'lowpass', 640, 220, 0.14, 0.03, 0.9);
    } else if (weaponId === 'railgun') {
      // Terrifying heavy anti-materiel magnetic thunderclap
      this._tone('sine', 130, 20, 0.48, 0.95, 0, 0.002);
      this._tone('sawtooth', 920 * ocPitch, 55, 0.36, 0.45, 0, 0.002, true);
      this._noise(0.42, 'bandpass', 2800, 180, 0.75, 0, 0.8, true);
      this._noise(0.65, 'lowpass', 520, 95, 0.32, 0.08, 0.7);
    }
  }

  playMelee(hit = false) {
    this.unlock();
    if (!this.ctx) return;
    this._noise(0.13, 'bandpass', 2100, 420, 0.38, 0, 1.8);
    if (hit) {
      // Brutal wet flesh cleave + bone thud
      this.playBloodGore(true);
      this._tone('sine', 95, 28, 0.18, 0.65, 0.01);
    }
  }

  // Visceral wet arterial blood splatter & meaty gore crunch
  playBloodGore(heavy = false) {
    this.unlock();
    if (!this.ctx) return;
    this._noise(heavy ? 0.28 : 0.14, 'bandpass', 950, 190, heavy ? 0.62 : 0.34, 0, 1.6, true);
    this._noise(heavy ? 0.22 : 0.11, 'bandpass', 2600, 680, heavy ? 0.36 : 0.2, 0.015, 2.4);
    if (heavy) {
      // Wet bone snap + arterial gush tail
      this._tone('sawtooth', 165, 38, 0.14, 0.38, 0.005, 0.002, true);
      this._noise(0.32, 'lowpass', 620, 160, 0.32, 0.05, 1.2);
    }
  }

  playHitmarker(headshot = false, kill = false) {
    this.unlock();
    if (!this.ctx) return;
    // Crisp dark tactical hit tick
    this._noise(0.025, 'bandpass', 3200, 2200, 0.34, 0, 3.0);
    this._tone('triangle', 1500, 950, 0.028, 0.22, 0, 0.001);
    this.playBloodGore(kill || headshot);

    if (headshot) {
      // Brutal cranial bone crunch + cold metallic ping
      this._noise(0.075, 'bandpass', 1800, 520, 0.52, 0, 1.8, true);
      this._tone('sine', 2150, 1480, 0.16, 0.34, 0.01, 0.002);
    }
    if (kill) {
      // Heavy low-end kill confirmation impact
      this._tone('sine', 96, 28, 0.22, 0.6, 0.01, 0.002);
    }
  }

  playScorePopup(combo = 1) {
    this.unlock();
    if (!this.ctx) return;
    // Dark, ominous tactical kill-confirm pulse (less cartoonish, more intense!)
    const base = 240 * Math.pow(1.08, Math.min(combo - 1, 5));
    this._tone('triangle', base, base * 1.15, 0.14, 0.2, 0.02, 0.005);
    if (combo >= 2) {
      this._tone('sawtooth', base * 1.5, base * 1.48, 0.2, 0.16, 0.08, 0.005);
    }
    if (combo >= 3) {
      this._tone('sine', 78, 36, 0.35, 0.45, 0.05, 0.004);
    }
  }

  playReload(stage = 'start') {
    this.unlock();
    if (!this.ctx) return;
    if (stage === 'start') {
      // Magazine release button click + hollow mag slide-out
      this._noise(0.055, 'bandpass', 2400, 950, 0.34, 0, 2.8);
      this._tone('square', 340, 140, 0.065, 0.16, 0.02);
      this._noise(0.07, 'bandpass', 1400, 620, 0.22, 0.07, 2.0);
    } else if (stage === 'mid') {
      // Fresh loaded magazine slapped firmly into magwell
      this._tone('sine', 165, 58, 0.09, 0.42, 0, 0.002);
      this._noise(0.06, 'bandpass', 2100, 980, 0.36, 0.01, 2.4);
    } else if (stage === 'end') {
      // Crisp heavy steel charging-handle bolt rack (CHAK-CLACK!)
      this._tone('triangle', 150, 68, 0.08, 0.36, 0);
      this._noise(0.065, 'bandpass', 2900, 1500, 0.38, 0.04, 2.8);
      this._noise(0.06, 'bandpass', 3600, 1950, 0.34, 0.12, 3.2);
      this._tone('square', 520, 740, 0.04, 0.11, 0.13);
    }
  }

  playDryFire() {
    this.unlock();
    if (!this.ctx) return;
    // Stark empty-chamber hammer metallic click
    this._noise(0.025, 'bandpass', 3800, 2400, 0.34, 0, 4.0);
    this._tone('square', 920, 420, 0.025, 0.16, 0, 0.001);
  }

  playMaxAmmoDrop() {
    this.unlock();
    if (!this.ctx) return;
    // Eerie hovering golden power-up spawn shimmer + distant metallic resonance
    this._tone('sine', 330, 660, 0.38, 0.2, 0, 0.02);
    this._tone('triangle', 495, 990, 0.42, 0.18, 0.08, 0.02);
    this._tone('sine', 1320, 1320, 0.48, 0.14, 0.18, 0.02);
  }

  playMaxAmmoPickup() {
    this.unlock();
    if (!this.ctx) return;
    // Iconic dramatic CoD Zombies-style MAX AMMO! booming horror-tactical fanfare + ammo rack cascade
    this._tone('sine', 96, 26, 0.62, 0.85, 0, 0.004);
    this._tone('sawtooth', 146.8, 146.8, 0.42, 0.24, 0.02, 0.01, true);
    this._tone('triangle', 293.66, 293.66, 0.38, 0.3, 0.05, 0.01);
    this._tone('triangle', 440, 440, 0.45, 0.32, 0.14, 0.01);
    this._tone('triangle', 587.33, 587.33, 0.72, 0.38, 0.24, 0.01);
    this._tone('sine', 880, 880, 0.78, 0.26, 0.32, 0.01);
    // Heavy steel ammo crate latch + rapid bullet-belt chamber rack!
    this._noise(0.08, 'bandpass', 2200, 950, 0.4, 0.04, 2.2);
    this._noise(0.06, 'bandpass', 3100, 1600, 0.36, 0.16, 2.8);
    this._noise(0.07, 'bandpass', 3600, 1900, 0.38, 0.25, 3.0);
  }

  playExplosion() {
    this.unlock();
    if (!this.ctx) return;
    this._tone('sine', 84, 18, 0.85, 0.98, 0, 0.003);
    this._tone('sawtooth', 62, 20, 0.55, 0.55, 0, 0.003, true);
    this._noise(0.95, 'lowpass', 1500, 85, 0.92, 0, 0.6, true);
    this._noise(0.5, 'bandpass', 720, 140, 0.42, 0.08, 1.0);
  }

  playSlide() {
    this.unlock();
    if (!this.ctx) return;
    this._noise(0.42, 'bandpass', 1100, 260, 0.34, 0, 1.3);
    this._tone('sine', 120, 46, 0.28, 0.24, 0);
  }

  playJump() {
    this.unlock();
    if (!this.ctx) return;
    this._tone('sine', 88, 145, 0.11, 0.18, 0, 0.005);
    this._noise(0.08, 'lowpass', 480, 180, 0.16, 0);
  }

  playFootstep(sprinting = false) {
    this.unlock();
    if (!this.ctx) return;
    // Heavy combat boots on wet steel/concrete
    this._tone('sine', sprinting ? 105 : 82, 34, 0.065, sprinting ? 0.18 : 0.11, 0, 0.003);
    this._noise(0.045, 'bandpass', sprinting ? 820 : 540, 180, sprinting ? 0.15 : 0.08, 0, 1.4);
  }

  playPlayerHurt() {
    this.unlock();
    if (!this.ctx) return;
    // Visceral slash impact + agonizing low sub-thud
    this._tone('sawtooth', 115, 34, 0.28, 0.58, 0, 0.003, true);
    this._noise(0.24, 'bandpass', 950, 180, 0.52, 0, 1.2, true);
  }

  // TERRIFYING, DISTURBING ALIEN HORROR VOCALS (FM-distorted shrieks, wet rasps, sub-roars)
  playAlienSound(alienType, kind = 'attack') {
    this.unlock();
    if (!this.ctx) return;

    if (kind === 'ambient') {
      // Unsettling distant monster hiss/growl in the dark
      if (alienType === 'mauler' || alienType === 'tyrant') {
        this._monsterVocal(105, 58, 38, 45, 0.65, 0.18);
      } else {
        this._monsterVocal(760, 310, 82, 160, 0.32, 0.13);
      }
      return;
    }

    if (kind === 'death') {
      this.playBloodGore(true);
      if (alienType === 'tyrant') {
        this._monsterVocal(165, 28, 46, 95, 1.25, 0.68);
        this._tone('sine', 95, 22, 1.1, 0.65, 0.04);
      } else if (alienType === 'mauler') {
        this._monsterVocal(145, 38, 34, 72, 0.58, 0.48);
      } else if (alienType === 'spitter') {
        this._monsterVocal(520, 95, 92, 185, 0.44, 0.36);
      } else {
        // Horrifying shrill Skitterfiend death screech
        this._monsterVocal(980, 185, 115, 240, 0.38, 0.34);
      }
      return;
    }

    if (kind === 'roar') {
      // Bone-rattling Boss Apex Xeno-Tyrant nightmare shriek + sub-bass shockwave
      this._monsterVocal(130, 36, 42, 110, 1.35, 0.72, 0);
      this._monsterVocal(420, 110, 95, 220, 0.95, 0.35, 0.08);
      this._tone('sine', 80, 20, 1.2, 0.68, 0);
      return;
    }

    if (kind === 'spit') {
      this._monsterVocal(340, 740, 68, 120, 0.22, 0.26);
      this._noise(0.2, 'bandpass', 1700, 420, 0.3, 0.03, 2.2);
      return;
    }

    // Close-range vicious lunge snarl/shriek
    if (alienType === 'mauler' || alienType === 'tyrant') {
      this._monsterVocal(125, 52, 36, 68, 0.34, 0.42);
    } else {
      this._monsterVocal(860, 260, 108, 210, 0.24, 0.3);
    }
  }

  // MATURE, DARK INDUSTRIAL DISTINCT SOUND EFFECTS FOR EVERY UPGRADE
  playUpgradeSfx(sfxId) {
    this.unlock();
    if (!this.ctx) return;

    switch (sfxId) {
      case 'upgrade_overclock':
        // Heavy dark-tech Overclock reactor charge + distorted sub-bass slam + metallic lock
        this._tone('sawtooth', 92, 360, 0.42, 0.32, 0, 0.01, true);
        this._noise(0.26, 'bandpass', 800, 3200, 0.28, 0.05, 2.4);
        this._tone('sine', 110, 38, 0.42, 0.68, 0.34, 0.004);
        this._tone('triangle', 330, 330, 0.32, 0.26, 0.35, 0.005);
        this._tone('triangle', 495, 495, 0.48, 0.28, 0.42, 0.005);
        break;

      case 'upgrade_jugger':
        // Heavy Exo-Armor hydraulic lockdown + pressurized gas hiss + deep titanium boom
        this._tone('sine', 88, 28, 0.38, 0.78, 0, 0.004);
        this._noise(0.3, 'highpass', 1800, 750, 0.32, 0.06, 1.6);
        this._tone('sawtooth', 146.8, 146.8, 0.26, 0.22, 0.18, 0.005);
        this._tone('triangle', 220, 220, 0.44, 0.28, 0.28, 0.005);
        break;

      case 'upgrade_sleight':
        // Rapid precision mechanical speed-loader ratchet clicks + bolt rack
        for (let i = 0; i < 4; i++) {
          this._noise(0.035, 'bandpass', 2400 + i * 450, 1400, 0.3, i * 0.055, 3.2);
          this._tone('triangle', 420 * Math.pow(1.18, i), 440 * Math.pow(1.18, i), 0.09, 0.18, i * 0.055, 0.002);
        }
        break;

      case 'upgrade_doubletap':
        // High-voltage twin capacitor discharge + heavy double chamber hammer
        this._tone('sawtooth', 210, 680, 0.12, 0.28, 0, 0.003, true);
        this._tone('sawtooth', 210, 820, 0.13, 0.3, 0.12, 0.003, true);
        this._tone('sine', 120, 42, 0.22, 0.52, 0.24, 0.003);
        break;

      case 'upgrade_deadshot':
        // Cold military thermal-optic zoom + dark target-acquisition lock
        this._tone('sine', 240, 1180, 0.2, 0.2, 0, 0.005);
        this._tone('sine', 1320, 1320, 0.055, 0.24, 0.2, 0.002);
        this._tone('sine', 1320, 1320, 0.055, 0.24, 0.28, 0.002);
        this._tone('triangle', 1760, 1760, 0.34, 0.28, 0.36, 0.002);
        break;

      case 'upgrade_stamin':
        // Pressurized adrenaline combat-stim injection hiss + deep bass surge
        this._noise(0.38, 'bandpass', 700, 3200, 0.34, 0, 2.0);
        this._tone('sine', 75, 195, 0.34, 0.36, 0.04, 0.01);
        this._tone('triangle', 392, 587.3, 0.28, 0.22, 0.26, 0.006);
        break;

      case 'upgrade_ammo':
        // Heavy steel military ammo crate slam + metallic bolt lock
        this._tone('sine', 130, 42, 0.18, 0.55, 0, 0.002);
        this._noise(0.09, 'bandpass', 1800, 720, 0.34, 0.02, 2.2);
        this._noise(0.06, 'bandpass', 2900, 1600, 0.28, 0.14, 2.8);
        this._tone('triangle', 330, 330, 0.28, 0.24, 0.22, 0.004);
        break;

      case 'weapon_unlock':
        // Heavy armory steel rack unlock + slide rack + ominous power chord
        this._noise(0.07, 'bandpass', 2400, 1100, 0.34, 0, 2.6);
        this._noise(0.08, 'bandpass', 3200, 1500, 0.34, 0.11, 2.8);
        this._tone('sawtooth', 146.8, 220, 0.32, 0.24, 0.18, 0.005, true);
        this._tone('sine', 95, 36, 0.38, 0.62, 0.24, 0.004);
        break;

      default:
        this._tone('sawtooth', 110, 82, 0.16, 0.28, 0, 0.004, true);
        this._tone('sawtooth', 96, 74, 0.18, 0.24, 0.13, 0.004, true);
        break;
    }
  }

  playKillstreak(streakId) {
    this.unlock();
    if (!this.ctx) return;
    if (streakId === 'uav') {
      // Cold military radar sonar sweep
      this._tone('sine', 980, 1480, 0.22, 0.26, 0);
      this._tone('sine', 1480, 1480, 0.32, 0.22, 0.24);
    } else if (streakId === 'overdrive') {
      // Combat adrenaline stim hiss + brutal bass drop
      this._noise(0.28, 'highpass', 2400, 1100, 0.38, 0, 1.5);
      this._tone('sawtooth', 85, 320, 0.45, 0.35, 0.06, 0.01, true);
      this._tone('sine', 95, 28, 0.45, 0.65, 0.3, 0.004);
    } else if (streakId === 'orbital') {
      // Apocalyptic orbital warhead whine + earth-shattering shockwave
      this._tone('sawtooth', 120, 1100, 0.62, 0.38, 0, 0.02, true);
      this._noise(0.55, 'bandpass', 520, 3200, 0.36, 0.06, 2.0);
      this._tone('sine', 92, 16, 1.35, 1.0, 0.56, 0.004);
      this._noise(1.3, 'lowpass', 2100, 75, 0.95, 0.56, 0.5, true);
    } else if (streakId === 'ready') {
      // Dark tactical radio chime
      this._tone('triangle', 440, 440, 0.12, 0.22, 0);
      this._tone('triangle', 659.25, 659.25, 0.22, 0.26, 0.11);
    }
  }

  playWaveStart(isBoss = false) {
    this.unlock();
    if (!this.ctx) return;
    if (isBoss) {
      // Containment breach horn + terrifying Tyrant shriek
      this._tone('sawtooth', 78, 74, 1.2, 0.48, 0, 0.08, true);
      this._tone('sawtooth', 117, 110, 1.2, 0.35, 0.04, 0.08, true);
      this.playAlienSound('tyrant', 'roar');
    } else {
      // Ominous industrial containment alarm + deep horror sub-horn
      this._tone('sawtooth', 92, 86, 0.85, 0.36, 0, 0.06, true);
      this._tone('sine', 58, 34, 0.9, 0.52, 0.05, 0.04);
      this._tone('triangle', 540, 420, 0.28, 0.18, 0.12);
      this._tone('triangle', 540, 420, 0.28, 0.18, 0.48);
    }
  }
}
