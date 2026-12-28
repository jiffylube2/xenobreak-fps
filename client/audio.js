// Procedural Web Audio API Sound Engine for XENOBREAK: Neon Carnage
// Zero external audio assets — crisp synthesized CoD weapons, visceral gore, alien horror,
// and unmistakable distinct sound effects for every upgrade and killstreak.

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.muted = false;
    this.volume = 0.72;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;

      // Soft limiter compressor so explosions and rapid fire hit punchily without clipping
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 14;
      comp.ratio.value = 6;
      comp.attack.value = 0.002;
      comp.release.value = 0.12;
      this.master.connect(comp);
      comp.connect(this.ctx.destination);

      this.noiseBuffer = this._createNoiseBuffer(2.0);
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(m) {
    this.muted = m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.master && this.ctx && !this.muted) {
      this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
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

  _noise(duration, filterType, freqStart, freqEnd, gainPeak, delay = 0, q = 1.0) {
    if (!this.ctx || !this.noiseBuffer) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(20, freqStart), t);
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + duration);
    }

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainPeak, t + Math.min(0.008, duration * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start(t);
    src.stop(t + duration + 0.02);
  }

  _tone(type, fStart, fEnd, duration, gainPeak, delay = 0, attack = 0.005) {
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

    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  playWeaponFire(weaponId, overclockLevel = 0) {
    this.unlock();
    if (!this.ctx) return;
    const ocPitch = 1 + overclockLevel * 0.08;

    if (weaponId === 'pulse_rifle') {
      // Crisp CoD assault rifle punch + neon plasma overtone
      this._tone('triangle', 155 * ocPitch, 42, 0.11, 0.55, 0, 0.003);
      this._noise(0.11, 'bandpass', 1800, 420, 0.45, 0, 0.8);
      this._noise(0.045, 'highpass', 3200, 1800, 0.28, 0, 1.0);
      if (overclockLevel > 0) {
        this._tone('sawtooth', 880 * ocPitch, 260, 0.09, 0.16, 0, 0.002);
      }
    } else if (weaponId === 'shotgun') {
      // Thunderous pump shotgun blast + delayed mechanical pump rack
      this._tone('sine', 110, 26, 0.26, 0.85, 0, 0.003);
      this._tone('sawtooth', 92 * ocPitch, 32, 0.18, 0.45, 0, 0.002);
      this._noise(0.28, 'lowpass', 2400, 190, 0.72, 0, 0.7);
      this._noise(0.09, 'highpass', 2200, 1100, 0.35, 0, 0.9);
      // Pump rack: chk-chk
      this._noise(0.055, 'bandpass', 2600, 1800, 0.22, 0.26, 2.2);
      this._noise(0.06, 'bandpass', 3400, 2100, 0.25, 0.34, 2.4);
      if (overclockLevel > 0) {
        this._tone('square', 640 * ocPitch, 140, 0.15, 0.18, 0, 0.002);
      }
    } else if (weaponId === 'smg') {
      // Rapid futuristic neon Vector snap
      this._tone('triangle', 220 * ocPitch, 68, 0.065, 0.42, 0, 0.002);
      this._noise(0.065, 'bandpass', 2800, 900, 0.36, 0, 1.2);
      this._tone('sawtooth', 520 * ocPitch, 190, 0.045, 0.14, 0, 0.002);
    } else if (weaponId === 'railgun') {
      // Massive piercing railgun thunder + electric harmonic whine
      this._tone('sawtooth', 1400 * ocPitch, 95, 0.32, 0.42, 0, 0.002);
      this._tone('sine', 160, 28, 0.38, 0.8, 0, 0.003);
      this._noise(0.32, 'bandpass', 3600, 300, 0.6, 0, 0.9);
      this._tone('triangle', 2200 * ocPitch, 880, 0.25, 0.18, 0.02, 0.004);
    }
  }

  playMelee(hit = false) {
    this.unlock();
    if (!this.ctx) return;
    this._noise(0.14, 'bandpass', 2400, 500, 0.35, 0, 1.8);
    this._tone('sawtooth', 320, 110, 0.1, 0.2, 0);
    if (hit) {
      this._noise(0.16, 'lowpass', 900, 180, 0.55, 0.02, 1.0);
      this._tone('sine', 120, 38, 0.15, 0.55, 0.02);
    }
  }

  playHitmarker(headshot = false, kill = false) {
    this.unlock();
    if (!this.ctx) return;
    // Iconic crisp CoD hitmarker tick
    this._noise(0.028, 'bandpass', 3600, 2800, 0.36, 0, 3.0);
    this._tone('triangle', 1850, 1250, 0.032, 0.28, 0, 0.001);

    if (headshot) {
      // Crunchy metallic headshot DINK!
      this._tone('sine', 2480, 1780, 0.14, 0.38, 0.01, 0.002);
      this._tone('triangle', 3720, 2950, 0.12, 0.25, 0.012, 0.002);
      this._noise(0.06, 'bandpass', 1400, 600, 0.32, 0, 1.5);
    }
    if (kill) {
      // Visceral wet gore splatter + bass confirm punch
      this._tone('sine', 135, 42, 0.16, 0.45, 0.01, 0.003);
      this._noise(0.18, 'bandpass', 1200, 260, 0.4, 0.02, 1.4);
    }
  }

  playScorePopup(combo = 1) {
    this.unlock();
    if (!this.ctx) return;
    const base = 520 * Math.pow(1.12, Math.min(combo - 1, 6));
    this._tone('triangle', base, base * 1.25, 0.11, 0.18, 0.02, 0.004);
    if (combo >= 2) {
      this._tone('sine', base * 1.5, base * 1.5, 0.16, 0.2, 0.08, 0.005);
    }
    if (combo >= 3) {
      this._tone('triangle', base * 2.0, base * 2.05, 0.24, 0.22, 0.14, 0.005);
    }
  }

  playReload(stage = 'start') {
    this.unlock();
    if (!this.ctx) return;
    if (stage === 'start') {
      // Mag release click & slide out
      this._noise(0.05, 'bandpass', 2400, 1200, 0.22, 0, 2.5);
      this._tone('square', 420, 210, 0.06, 0.12, 0.03);
    } else if (stage === 'end') {
      // Mag slam in + bolt rack
      this._tone('triangle', 190, 85, 0.08, 0.28, 0);
      this._noise(0.06, 'bandpass', 3000, 1700, 0.26, 0.08, 2.2);
      this._tone('square', 680, 960, 0.05, 0.12, 0.12);
    }
  }

  playExplosion() {
    this.unlock();
    if (!this.ctx) return;
    this._tone('sine', 95, 22, 0.65, 0.9, 0, 0.004);
    this._tone('sawtooth', 75, 24, 0.45, 0.45, 0, 0.003);
    this._noise(0.75, 'lowpass', 1800, 110, 0.85, 0, 0.6);
    this._noise(0.35, 'bandpass', 900, 200, 0.4, 0.06, 1.0);
  }

  playSlide() {
    this.unlock();
    if (!this.ctx) return;
    this._noise(0.38, 'bandpass', 1400, 320, 0.3, 0, 1.4);
    this._tone('sine', 160, 62, 0.24, 0.22, 0);
  }

  playJump() {
    this.unlock();
    if (!this.ctx) return;
    this._tone('sine', 110, 230, 0.1, 0.16, 0, 0.005);
    this._noise(0.07, 'lowpass', 600, 240, 0.14, 0);
  }

  playFootstep(sprinting = false) {
    this.unlock();
    if (!this.ctx) return;
    const f = sprinting ? 145 : 105;
    this._tone('sine', f, 48, 0.055, sprinting ? 0.13 : 0.08, 0, 0.003);
    this._noise(0.04, 'lowpass', sprinting ? 950 : 620, 200, sprinting ? 0.11 : 0.06, 0);
  }

  playPlayerHurt() {
    this.unlock();
    if (!this.ctx) return;
    this._tone('sawtooth', 140, 48, 0.22, 0.45, 0, 0.004);
    this._noise(0.18, 'lowpass', 820, 180, 0.4, 0);
  }

  playAlienSound(alienType, kind = 'attack') {
    this.unlock();
    if (!this.ctx) return;
    if (kind === 'death') {
      if (alienType === 'tyrant') {
        this._tone('sawtooth', 190, 34, 0.9, 0.65, 0, 0.01);
        this._tone('square', 135, 28, 0.85, 0.4, 0.05, 0.01);
        this._noise(0.6, 'bandpass', 900, 140, 0.5, 0, 1.8);
      } else if (alienType === 'mauler') {
        this._tone('sawtooth', 160, 42, 0.36, 0.38, 0);
        this._noise(0.28, 'bandpass', 720, 180, 0.3, 0, 2.0);
      } else if (alienType === 'spitter') {
        this._tone('triangle', 680, 140, 0.28, 0.28, 0);
        this._noise(0.24, 'bandpass', 2200, 420, 0.28, 0, 3.0);
      } else {
        // Skitterfiend shrill shriek
        this._tone('sawtooth', 1120, 240, 0.22, 0.24, 0);
        this._noise(0.18, 'highpass', 1800, 700, 0.2, 0);
      }
      return;
    }

    if (kind === 'roar') {
      // Terrifying Boss Apex Xeno-Tyrant spawn roar
      this._tone('sawtooth', 125, 38, 1.1, 0.65, 0, 0.04);
      this._tone('sawtooth', 131, 35, 1.1, 0.55, 0.02, 0.05);
      this._noise(0.95, 'bandpass', 640, 160, 0.55, 0.04, 2.2);
      return;
    }

    if (kind === 'spit') {
      this._tone('sine', 420, 980, 0.14, 0.22, 0);
      this._noise(0.16, 'bandpass', 1600, 480, 0.26, 0.02, 2.5);
      return;
    }

    // Melee screech/growl
    if (alienType === 'mauler') {
      this._tone('sawtooth', 130, 62, 0.24, 0.32, 0);
    } else {
      this._tone('sawtooth', 780, 320, 0.14, 0.18, 0);
    }
  }

  // DISTINCT SIGNATURE SOUND EFFECTS FOR EVERY UPGRADE & WEAPON UNLOCK
  playUpgradeSfx(sfxId) {
    this.unlock();
    if (!this.ctx) return;

    switch (sfxId) {
      case 'upgrade_overclock':
        // Pack-a-Punch style high-energy sci-fi power surge + harmonic triad + metallic lock
        this._tone('sawtooth', 180, 720, 0.34, 0.28, 0, 0.01);
        this._tone('sawtooth', 184, 732, 0.34, 0.22, 0.02, 0.01);
        this._noise(0.22, 'bandpass', 1200, 4200, 0.26, 0.04, 2.0);
        this._tone('triangle', 523.25, 523.25, 0.35, 0.32, 0.26, 0.006);
        this._tone('triangle', 659.25, 659.25, 0.38, 0.32, 0.33, 0.006);
        this._tone('triangle', 1046.5, 1046.5, 0.55, 0.36, 0.40, 0.006);
        this._tone('sine', 130.8, 65.4, 0.32, 0.48, 0.40, 0.005);
        break;

      case 'upgrade_jugger':
        // Heavy hydraulic armor lock + pressurized hiss + low brassy power chime
        this._tone('sine', 110, 42, 0.32, 0.65, 0, 0.005);
        this._noise(0.24, 'highpass', 2400, 1200, 0.25, 0.05, 1.5);
        this._tone('square', 220, 220, 0.22, 0.2, 0.16, 0.005);
        this._tone('triangle', 329.6, 329.6, 0.36, 0.3, 0.24, 0.005);
        this._tone('triangle', 440, 440, 0.45, 0.32, 0.32, 0.005);
        break;

      case 'upgrade_sleight':
        // Snappy mechanical triple-ratchet + crisp rapid arpeggio
        for (let i = 0; i < 4; i++) {
          this._noise(0.035, 'bandpass', 2800 + i * 500, 1900, 0.24, i * 0.055, 3.0);
          this._tone('triangle', 660 * Math.pow(1.25, i), 680 * Math.pow(1.25, i), 0.1, 0.22, i * 0.06, 0.003);
        }
        break;

      case 'upgrade_doubletap':
        // Electric dual-pulse zap + energetic twin synth bells
        this._tone('sawtooth', 320, 980, 0.11, 0.26, 0, 0.003);
        this._tone('sawtooth', 320, 1240, 0.12, 0.28, 0.11, 0.003);
        this._tone('sine', 880, 880, 0.22, 0.3, 0.22, 0.003);
        this._tone('sine', 1320, 1320, 0.34, 0.32, 0.30, 0.003);
        break;

      case 'upgrade_deadshot':
        // Precision optical zoom sweep + sniper radar lock-on beep-beep-BING!
        this._tone('sine', 340, 1480, 0.18, 0.2, 0, 0.005);
        this._tone('sine', 1760, 1760, 0.06, 0.24, 0.18, 0.002);
        this._tone('sine', 1760, 1760, 0.06, 0.24, 0.26, 0.002);
        this._tone('triangle', 2637, 2637, 0.36, 0.32, 0.34, 0.002);
        break;

      case 'upgrade_stamin':
        // Turbo jet turbine spool-up + neon glide chord
        this._noise(0.42, 'bandpass', 450, 3400, 0.3, 0, 2.2);
        this._tone('sawtooth', 160, 880, 0.36, 0.22, 0, 0.01);
        this._tone('triangle', 587.3, 1174.6, 0.32, 0.26, 0.24, 0.006);
        break;

      case 'upgrade_ammo':
        // Heavy ammo crate clang + satisfying full-reload brassy triad
        this._tone('triangle', 240, 90, 0.12, 0.4, 0, 0.003);
        this._noise(0.08, 'bandpass', 2200, 900, 0.28, 0.02, 2.0);
        this._tone('triangle', 440, 440, 0.18, 0.26, 0.1, 0.004);
        this._tone('triangle', 554.37, 554.37, 0.22, 0.26, 0.18, 0.004);
        this._tone('triangle', 659.25, 659.25, 0.34, 0.3, 0.26, 0.004);
        break;

      case 'weapon_unlock':
        // Gun-rack unlock clack + slide rack + triumphant synth stinger
        this._noise(0.06, 'bandpass', 2800, 1400, 0.3, 0, 2.4);
        this._noise(0.07, 'bandpass', 3600, 1800, 0.3, 0.1, 2.6);
        this._tone('sawtooth', 261.6, 523.25, 0.25, 0.25, 0.14, 0.005);
        this._tone('triangle', 783.99, 783.99, 0.42, 0.32, 0.24, 0.005);
        this._tone('sine', 130.8, 65.4, 0.28, 0.45, 0.24, 0.005);
        break;

      default:
        // Error / insufficient points buzzer
        this._tone('sawtooth', 165, 130, 0.15, 0.25, 0, 0.004);
        this._tone('sawtooth', 140, 115, 0.16, 0.22, 0.12, 0.004);
        break;
    }
  }

  playKillstreak(streakId) {
    this.unlock();
    if (!this.ctx) return;
    if (streakId === 'uav') {
      // Tactical radar sonar sweeps
      this._tone('sine', 1320, 1980, 0.18, 0.28, 0);
      this._tone('sine', 1980, 1980, 0.26, 0.24, 0.2);
      this._tone('triangle', 990, 1485, 0.24, 0.2, 0.42);
    } else if (streakId === 'overdrive') {
      // Stim injection hiss + hyper neon bass surge
      this._noise(0.24, 'highpass', 3000, 1600, 0.32, 0, 1.5);
      this._tone('sawtooth', 120, 960, 0.42, 0.32, 0.06, 0.01);
      this._tone('triangle', 523.25, 1046.5, 0.45, 0.34, 0.25, 0.008);
    } else if (streakId === 'orbital') {
      // Apocalyptic orbital sky-beam charge + mega blast
      this._tone('sawtooth', 180, 1600, 0.55, 0.35, 0, 0.02);
      this._noise(0.5, 'bandpass', 600, 3800, 0.32, 0.05, 2.0);
      this._tone('sine', 110, 18, 1.1, 0.95, 0.52, 0.005);
      this._noise(1.1, 'lowpass', 2400, 90, 0.9, 0.52, 0.5);
    } else if (streakId === 'ready') {
      this._tone('triangle', 587.3, 587.3, 0.12, 0.25, 0);
      this._tone('triangle', 880, 880, 0.18, 0.28, 0.1);
      this._tone('triangle', 1174.6, 1174.6, 0.3, 0.32, 0.2);
    }
  }

  playWaveStart(isBoss = false) {
    this.unlock();
    if (!this.ctx) return;
    if (isBoss) {
      this.playAlienSound('tyrant', 'roar');
      this._tone('sawtooth', 220, 110, 0.6, 0.28, 0.1);
      this._tone('sawtooth', 233, 116, 0.6, 0.26, 0.12);
    } else {
      this._tone('triangle', 293.66, 293.66, 0.18, 0.26, 0);
      this._tone('triangle', 440, 440, 0.24, 0.28, 0.14);
      this._tone('triangle', 587.33, 587.33, 0.42, 0.32, 0.28);
    }
  }
}
