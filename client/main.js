// Main Game Controller for XENOBREAK: Neon Carnage
// Combines CoD-style FPS mechanics, visceral gore, score popups, distinct upgrade SFX,
// walkable 3D arena physics, solo alien horde AI, and live WebSocket multiplayer sync.

import {
  ALIEN_TYPES,
  BOSS_COIN_CONFIG,
  BOSS_TROPHIES,
  CHALLENGES,
  CRYO_BLAST_RADIUS,
  CRYO_FREEZE_DURATION,
  DEFORMED_BUG_COUNT_PER_WAVE,
  DEFORMED_BUG_START_WAVE,
  DOUBLE_DASH_CHARGES,
  DOUBLE_DASH_COOLDOWN,
  DOUBLE_DASH_DURATION,
  DOUBLE_DASH_SPEED,
  DOUBLE_JUMP_AURA_DURATION,
  DOUBLE_JUMP_VELOCITY,
  DOUBLE_TAP_WINDOW_MS,
  GAME_UPDATES,
  GAS_CAN_PACK_COUNT,
  GOLD_KILL_MILESTONE,
  GRENADE_PACK_COUNT,
  IMMUNITY_COOLDOWN,
  IMMUNITY_DURATION,
  JUMP_GRAVITY,
  MAP_CONFIG,
  MEGA_POWERUP_POINTS,
  MODES,
  MSG,
  ARENA_CEILING_Y,
  NORMAL_JUMP_VELOCITY,
  POWERUP_DROP_CONFIG,
  REVIVAL_IMMUNITY_DURATION,
  SHIELD_VEST_COST,
  SHIELD_VEST_MAX_TIER,
  SHIELD_VEST_PER_TIER,
  SHOCK_BLAST_RADIUS,
  SHOCK_CHAIN_RADIUS,
  SHOCK_DURATION,
  SHOCK_GRENADE_PACK_COUNT,
  SHOCK_GRENADE_START_COUNT,
  SHOCK_INITIAL_DAMAGE,
  SHOCK_MAX_CHAIN_TARGETS,
  SHOCK_TICK_DAMAGE,
  SHOCK_TICK_INTERVAL,
  TEAMS,
  UPGRADES,
  WEAPONS,
  WEAPON_ORDER,
  clampToArenaBounds,
  findSpawnOutsidePlayerView,
  getBossForWave,
  getBossTrophy,
  getEnemySpeedMultiplier,
  getFloorHeightAt,
  getUpgradeCost,
  getWaveEnemyCount,
  getWaveIntermissionDuration,
  getWaveOverlapKillThreshold,
  raycastMap,
  resolveHorizontalCollision,
  resolveSmoothMovement,
} from '../shared/protocol.js';
import { SoundEngine } from './audio.js';
import { GameRenderer } from './engine.js';
import { ENEMY_LOG_ENTRIES, STORY_CHAPTERS } from './lore.js';
import { NetworkClient } from './network.js';

export class XenobreakGame {
  constructor() {
    this.glCanvas = document.getElementById('gl-canvas');
    this.hudCanvas = document.getElementById('hud-canvas');
    this.renderer = new GameRenderer(this.glCanvas, this.hudCanvas);
    this.audio = new SoundEngine();
    this.net = new NetworkClient();

    this.mode = 'menu'; // 'menu' | 'playing' | 'paused' | 'challenges' | 'armory' | 'gameover'
    this._pauseReturnMode = 'playing';
    this.isMultiplayer = false;
    this.mpMode = MODES.COOP;
    this.playerTeam = TEAMS.HUMAN;
    this.callsign = 'VANGUARD-' + Math.floor(10 + Math.random() * 89);

    this.keys = {};
    this.mouseDown = false;
    this.rightMouseDown = false;
    this.pointerLocked = false;
    this.dragAiming = false;
    this.lastMouseX = 0;
    this.lastMouseY = 0;
    this.baseMouseSensitivity = 0.0024;
    this.baseTouchSensitivity = 0.0056;
    this.sensitivity = this.baseMouseSensitivity;
    this.menuParallaxX = 0;
    this.menuParallaxY = 0;

    this.settings = {
      sensitivity: 1.0,
      brightness: 1.0,
      volume: 1.0,
      muted: false,
      voiceEnabled: true,
      quality: 'ultra1080',
    };

    // CoD Mobile dual-thumb touch state
    this.touchMode = false;
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchSprint = false;
    this.touchAds = false;
    this.touchFiring = false;
    this.rotateDismissed = false;

    this._resetMatchState();
    this._loadSettings();
    this._bindDOM();
    this._bindTouchControls();
    this._applySettings(false);
    this.audio.setVoiceCallback((info) => this._showBattleComms(info));
    this._initPWA();
    this._bindNetworkEvents();
    this._renderMenuUpdates();
    this._renderArmoryGrid();
    this._refreshHUD();
    this._initMenuAudio();

    this.lastFrame = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  _isInMenuFlow() {
    return (
      this.mode === 'menu' ||
      ((this.mode === 'paused' || this.mode === 'challenges') && this._pauseReturnMode === 'menu')
    );
  }

  _initMenuAudio() {
    // Attempt immediate start (succeeds if browser autoplay policy allows) and queue for first gesture
    this.audio.startMenuPiano();
    const unlockMenuAudio = (e) => {
      // Do not restart menu piano if the user is clicking directly into Solo Play
      const targetBtn = e?.target?.closest?.('#btn-play-solo, #btn-restart');
      if (targetBtn) {
        this.audio.stopMenuPiano();
        return;
      }
      if (this._isInMenuFlow()) {
        this.audio.startMenuPiano();
      }
    };
    window.addEventListener('pointerdown', unlockMenuAudio, { passive: true });
    window.addEventListener('touchstart', unlockMenuAudio, { passive: true });
    window.addEventListener('keydown', unlockMenuAudio, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this._isInMenuFlow() && this.audio.ctx && this.audio.ctx.state !== 'running') {
        this.audio.ctx.resume().catch(() => {});
      }
    });
  }

  _loadSettings() {
    try {
      const raw = localStorage.getItem('xenobreak_settings_v1');
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        if (Number.isFinite(parsed.sensitivity)) {
          this.settings.sensitivity = Math.max(0.3, Math.min(2.5, parsed.sensitivity));
        }
        if (Number.isFinite(parsed.brightness)) {
          this.settings.brightness = Math.max(0.5, Math.min(1.8, parsed.brightness));
        }
        if (Number.isFinite(parsed.volume)) {
          this.settings.volume = Math.max(0, Math.min(1, parsed.volume));
        }
        if (typeof parsed.muted === 'boolean') {
          this.settings.muted = parsed.muted;
        }
        if (typeof parsed.voiceEnabled === 'boolean') {
          this.settings.voiceEnabled = parsed.voiceEnabled;
        }
        if (['ultra1080', 'high1080', 'perf720'].includes(parsed.quality)) {
          this.settings.quality = parsed.quality;
        }
      }
    } catch {}
  }

  _saveSettings() {
    try {
      localStorage.setItem('xenobreak_settings_v1', JSON.stringify(this.settings));
    } catch {}
  }

  _applySettings(save = true) {
    this.sensitivity = this.baseMouseSensitivity * this.settings.sensitivity;
    this.renderer.setBrightness(this.settings.brightness);
    this.renderer.setQualityPreset(this.settings.quality);
    this.audio.setVolume(this.settings.volume);
    this.audio.setMuted(this.settings.muted);
    this.audio.setVoiceEnabled(this.settings.voiceEnabled);
    this._syncSettingsUI();
    if (save) this._saveSettings();
  }

  _syncSettingsUI() {
    const sensEl = document.getElementById('slider-sensitivity');
    const sensVal = document.getElementById('val-sensitivity');
    if (sensEl) sensEl.value = this.settings.sensitivity.toFixed(2);
    if (sensVal) sensVal.textContent = `${this.settings.sensitivity.toFixed(2)}x`;

    const brEl = document.getElementById('slider-brightness');
    const brVal = document.getElementById('val-brightness');
    if (brEl) brEl.value = this.settings.brightness.toFixed(2);
    if (brVal) brVal.textContent = `${Math.round(this.settings.brightness * 100)}%`;

    const volEl = document.getElementById('slider-volume');
    const volVal = document.getElementById('val-volume');
    const pct = Math.round(this.settings.volume * 100);
    if (volEl) volEl.value = String(pct);
    if (volVal) volVal.textContent = this.settings.muted ? 'MUTED' : `${pct}%`;

    const voiceChip = document.getElementById('btn-pause-voice');
    if (voiceChip) {
      voiceChip.textContent = this.settings.voiceEnabled ? 'VOICE ON' : 'VOICE OFF';
      voiceChip.classList.toggle('voice-on', this.settings.voiceEnabled);
      voiceChip.classList.toggle('muted', !this.settings.voiceEnabled);
    }

    const muteChip = document.getElementById('btn-pause-mute');
    if (muteChip) {
      muteChip.textContent = this.settings.muted ? 'UNMUTE' : 'MUTE';
      muteChip.classList.toggle('muted', this.settings.muted);
    }
    const isSilent = this.settings.muted || this.settings.volume <= 0.001;
    document.getElementById('icon-audio-on')?.classList.toggle('hidden', isSilent);
    document.getElementById('icon-audio-off')?.classList.toggle('hidden', !isSilent);

    const resVal = document.getElementById('val-resolution');
    if (resVal && typeof this.renderer.getRenderResolution === 'function') {
      const info = this.renderer.getRenderResolution();
      const tag = this.settings.quality === 'ultra1080' ? 'ULTRA' : this.settings.quality === 'high1080' ? 'HIGH' : 'PERF';
      resVal.textContent = `${info.width}×${info.height} ${tag}`;
    }
    document.querySelectorAll('.quality-pill').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.quality === this.settings.quality);
    });
  }

  _showBattleComms(info) {
    // Keep gameplay screen minimal (voice audio still plays without a text dialogue box)
    const el = document.getElementById('battle-comms-hud');
    if (el) el.classList.add('hidden');
    this._commsTimer = 0;
  }

  _resetMatchState() {
    this.audio?.stopBossMusic?.();
    this.player = {
      x: MAP_CONFIG.playerSpawn.x,
      y: 0,
      z: MAP_CONFIG.playerSpawn.z,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: 0,
      pitch: 0,
      hp: 100,
      maxHp: 100,
      shield: 0,
      maxShield: 0,
      shieldTier: 0,
      grounded: true,
      crouching: false,
      sliding: 0,
      slideDirX: 0,
      slideDirZ: 0,
      dashing: 0,
      dashAnim: 0,
      dashDirX: 0,
      dashDirZ: 0,
      dashCharges: DOUBLE_DASH_CHARGES,
      dashMaxCharges: DOUBLE_DASH_CHARGES,
      dashRechargeTimer: 0,
      dashCombo: 0,
      dashTiltDir: 1,
      lastDownTapAt: 0,
      doubleJumpUsed: false,
      doubleJumpAnim: 0,
      regenDelay: 0,
      score: 500,
      totalScore: 500,
      pointsEarned: 0,
      pointsSpent: 0,
      kills: 0,
      headshots: 0,
      streak: 0,
      bestStreak: 0,
      multiKillCount: 0,
      multiKillTimer: 0,
      grenades: 3,
      gasCans: 0,
      iceGrenades: 0,
      shockGrenades: SHOCK_GRENADE_START_COUNT,
      eyeHeight: 1.62,
      footstepTimer: 0,
      coins: 0,
    };

    this.camera = { x: 0, y: 1.62, z: MAP_CONFIG.playerSpawn.z, yaw: 0, pitch: 0, roll: 0, fov: 74 };
    this.weaponId = 'pulse_rifle';
    this.unlockedWeapons = { pulse_rifle: true, shotgun: false, smg: false, rpg: false, deagle_akimbo: false };
    this.weaponOverclock = { pulse_rifle: 0, shotgun: 0, smg: 0, rpg: 0, deagle_akimbo: 0 };
    this.akimboSide = 0;
    this.immunityTimer = 0;
    this.immunityCooldown = 0;
    if (this.renderer && typeof this.renderer.randomizeWallBloodGashes === 'function') {
      this.renderer.randomizeWallBloodGashes();
    }
    this._megaPowerupsSpawned = 0;
    this.ammo = {};
    for (const id of WEAPON_ORDER) {
      this.ammo[id] = { mag: WEAPONS[id].magSize, reserve: WEAPONS[id].maxReserve };
    }
    this.upgrades = {};

    this.fireTimer = 0;
    this.reloading = false;
    this.reloadTimer = 0;
    this.reloadDuration = 1.5;
    this.meleeAnim = 0;
    this.meleeCooldown = 0;
    this.gasAnim = 0;
    this.gasZones = [];
    this.fireZones = [];
    this.freezeZones = [];
    this.shockZones = [];
    this.shockChains = [];
    this._nextShockChainId = 1;
    this._shockArcSfxCooldown = 0;
    this._pendingGasThrow = null;
    this.adsBlend = 0;
    this.recoilKick = 0;
    this.muzzleFlash = 0;
    this.walkCycle = 0;
    this.moveAmt = 0;
    this.sprinting = false;
    this.swayX = 0;
    this.swayY = 0;
    this.currentSpread = 0.022;
    this.screenShake = 0;

    this.hitmarkerTimer = 0;
    this.hitmarkerKill = false;
    this.hitmarkerHeadshot = false;
    this.damageFlash = 0;
    this.damageDirTimer = 0;
    this.damageAngle = null;
    this.terrorLevel = 0;
    this.clawSlashTimer = 0;
    this.clawSlashDir = 1;
    this.jumpscareFlash = 0;
    this.horrorStingerCooldown = 0;

    this.activeWallBuy = null;
    this.nearShieldStation = false;

    this.wave = 1;
    this.waveTotal = 0;
    this.waveRemaining = 0;
    this.isSoloBossRound = false;
    this.overlapRemaining = 0;
    this.overlapWave = 0;
    this.waveSpawnTimer = 0;
    this.betweenWaveTimer = 0;
    this.betweenWaveDuration = 7.0;
    this._lastCountdownSec = 0;
    this._roundAnimTimer = 0;
    this.nextAlienId = 1;
    this.aliens = [];
    this._lastPerksHtml = '';
    this.remotePlayers = [];
    this.projectiles = [];
    this.pickups = [];
    this.trophies = [];
    this.coins = [];
    this.collectedTrophies = [];
    this._coinCombo = 0;
    this._coinComboTimer = 0;
    this.scorePopups = [];
    this.killFeed = [];
    this.medalBanner = null;
    this.maxAmmoPopupTimer = 0;
    this.maxAmmoFlash = 0;
    this.healthFlash = 0;
    this.shieldFlash = 0;
    this.shieldCrackFlash = 0;
    this.shieldBreakFlash = 0;
    this.nukeFlash = 0;
    this.dismemberTimer = 0;
    this.dismemberSeed = 0;
    this.goldMilestoneFlash = 0;
    this.goldMilestoneKills = 0;
    this._lastGoldMilestone = 0;
    this.challengeIndex = 0;
    this.challengeTier = 1;
    this.challengeProgress = 0;
    this.challengesCompleted = 0;
    this.activeChallenge = this._buildChallenge(0, 1);
    this.waveDropsSpawned = 0;
    this.waveKills = 0;
    this.hurtScreamCooldown = 0;
    this.reloadMidPlayed = false;
    this.dryFireTimer = 0;
    this.killsSinceAmmoDrop = 0;
    this.netSyncTimer = 0;

    // Live Battle Voice gameplay detection telemetry
    this._voiceDetectTimer = 0.5;
    this._consecutiveHeadshots = 0;
    this._wasCriticalHp = false;
    this._bossHalfAnnounced = new Set();
    this._commsTimer = 0;

    document.getElementById('max-ammo-popup')?.classList.add('hidden');
    document.getElementById('wallbuy-prompt')?.classList.add('hidden');
    document.getElementById('shield-prompt')?.classList.add('hidden');
    document.getElementById('kiosk-prompt')?.classList.add('hidden');
    document.getElementById('battle-comms-hud')?.classList.add('hidden');
    document.getElementById('intermission-pill')?.classList.add('hidden');
    document.getElementById('round-banner-anim')?.classList.add('hidden');
    document.getElementById('tb-cryo')?.classList.add('hidden');
    document.getElementById('tb-immunity')?.classList.add('hidden');
    document.getElementById('hud-immunity-btn')?.classList.add('hidden');

    if (this.renderer) {
      this.renderer.bloodDecals = [];
      this.renderer.bloodGibs = [];
      this.renderer.bloodMounds3D = [];
      this.renderer.particles = [];
      this.renderer.explosionEffects = [];
      this.renderer.tracers = [];
      this.renderer.visorBlood = [];
    }
    this._refreshChallengeHUD();
  }

  _bindDOM() {
    window.addEventListener('resize', () => {
      this.renderer.resize();
      this._syncSettingsUI();
    });

    // Keyboard controls
    window.addEventListener('keydown', (e) => {
      if (document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) {
        return;
      }
      const code = e.code;
      this.keys[code] = true;

      if (this.mode === 'playing' || this.mode === 'armory' || this.mode === 'paused' || this.mode === 'challenges') {
        if (code === 'Escape' || code === 'KeyP') {
          e.preventDefault();
          if (this.mode === 'armory') {
            this.toggleArmory(false);
          } else if (this.mode === 'challenges') {
            this.closeChallengesMenu();
          } else {
            this.togglePause();
          }
          return;
        }
        if (this.mode !== 'paused' && this.mode !== 'challenges' && (code === 'KeyB' || code === 'Tab')) {
          e.preventDefault();
          this.toggleArmory();
          return;
        }
      }

      if (this.mode !== 'playing') return;

      if (code === 'KeyR') this.startReload();
      if (code === 'Digit1') this.switchWeapon('pulse_rifle');
      if (code === 'Digit2') this.switchWeapon('shotgun');
      if (code === 'Digit3') this.switchWeapon('smg');
      if (code === 'Digit4') this.switchWeapon('rpg');
      if (code === 'Digit5') this.switchWeapon('deagle_akimbo');
      if (code === 'KeyV') this.performMelee();
      if (code === 'KeyG') this.throwGrenade();
      if (code === 'KeyF') this.throwGasCan();
      if (code === 'KeyQ') this.throwIceGrenade();
      if (code === 'KeyZ') this.throwShockGrenade();
      if (code === 'KeyT' && !e.repeat) {
        this.triggerImmunity();
        return;
      }
      if (code === 'KeyE') {
        const wallWep = this._getNearestWallWeapon();
        if (wallWep) {
          this.buyWallWeapon(wallWep);
          return;
        }
        const ss = MAP_CONFIG.shieldStation;
        if (ss && Math.hypot(this.player.x - ss.x, this.player.z - ss.z) <= ss.radius) {
          this.buyItem('upgrade', 'shield_vest');
          return;
        }
        if (this._isNearArmoryTable(this.player, 3.0)) {
          this.toggleArmory(true);
        } else {
          this.performMelee();
        }
      }
      if (code === 'ArrowDown' && !e.repeat) {
        this._checkDownArrowDoubleTap();
      }
      if ((code === 'KeyC' || code === 'ControlLeft') && !e.repeat) {
        if (!this._checkDownArrowDoubleTap()) {
          this._triggerCrouchOrSlide();
        }
      }
      if (code === 'Space') {
        e.preventDefault();
        if (!e.repeat) {
          this._performJump();
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
      if (e.code === 'KeyC' || e.code === 'ControlLeft') {
        this.player.crouching = false;
      }
    });

    // Clear all held inputs on blur/tab-switch so movement or fire never gets stuck
    window.addEventListener('blur', () => {
      this.keys = {};
      this.mouseDown = false;
      this.rightMouseDown = false;
      this.dragAiming = false;
      this.touchFiring = false;
      this.touchMoveX = 0;
      this.touchMoveY = 0;
      this.touchSprint = false;
      if (this.player) this.player.crouching = false;
    });

    // Pointer lock + seamless fallback drag/hover aim + auto-pause when releasing pointer lock via ESC
    document.addEventListener('pointerlockchange', () => {
      const wasLocked = this.pointerLocked;
      this.pointerLocked = document.pointerLockElement === this.hudCanvas;
      if (wasLocked && !this.pointerLocked && this.mode === 'playing' && !this.touchMode) {
        this.togglePause(true);
      }
      const hint = document.getElementById('aim-hint');
      if (hint) {
        hint.textContent = this.pointerLocked
          ? 'MOUSE LOCKED • ESC to Pause • [B] Armory'
          : 'CLICK ARENA to Lock Aim (or drag / Arrow Keys) • [ESC] Pause • [B] Armory';
      }
    });

    this.hudCanvas.addEventListener('mousedown', (e) => {
      if (this.mode !== 'playing') return;
      this.audio.unlock();
      if (e.button === 0) {
        this.mouseDown = true;
        if (!this.pointerLocked) {
          try { this.hudCanvas.requestPointerLock?.(); } catch {}
          this.dragAiming = true;
          this.lastMouseX = e.clientX;
          this.lastMouseY = e.clientY;
        }
        this.tryFire();
      } else if (e.button === 2) {
        this.rightMouseDown = true;
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) { this.mouseDown = false; this.dragAiming = false; }
      if (e.button === 2) this.rightMouseDown = false;
    });

    this.hudCanvas.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('mousemove', (e) => {
      if (this.mode === 'menu') {
        const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
        const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
        this.menuParallaxX = Math.max(-1, Math.min(1, nx));
        this.menuParallaxY = Math.max(-1, Math.min(1, ny));
        return;
      }
      if (this.mode !== 'playing') return;
      let dx = 0, dy = 0;
      if (this.pointerLocked) {
        dx = e.movementX || 0;
        dy = e.movementY || 0;
      } else if (this.dragAiming) {
        dx = (e.clientX - this.lastMouseX) * 1.65;
        dy = (e.clientY - this.lastMouseY) * 1.65;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
      } else {
        return;
      }
      const adsSens = this.adsBlend > 0.3 ? 0.58 : 1.0;
      this.player.yaw -= dx * this.sensitivity * adsSens;
      this.player.pitch = Math.max(-1.28, Math.min(1.28, this.player.pitch - dy * this.sensitivity * adsSens));
      this.swayX = Math.max(-1, Math.min(1, this.swayX - dx * 0.008));
      this.swayY = Math.max(-1, Math.min(1, this.swayY - dy * 0.008));
    });

    window.addEventListener('wheel', (e) => {
      if (this.mode !== 'playing') return;
      const unlocked = WEAPON_ORDER.filter((id) => this.unlockedWeapons[id]);
      if (unlocked.length <= 1) return;
      const idx = unlocked.indexOf(this.weaponId);
      const next = unlocked[(idx + (e.deltaY > 0 ? 1 : unlocked.length - 1)) % unlocked.length];
      this.switchWeapon(next);
    });

    // Menu & Lobby buttons
    const callsignInput = document.getElementById('callsign-input');
    if (callsignInput) {
      callsignInput.value = this.callsign;
      callsignInput.addEventListener('input', () => {
        this.callsign = callsignInput.value.trim().slice(0, 18) || 'VANGUARD';
      });
    }

    const serverUrlInput = document.getElementById('server-url-input');
    if (serverUrlInput) {
      serverUrlInput.value = this.net.getDefaultUrl();
    }

    document.getElementById('btn-solo-play')?.addEventListener('click', () => {
      this.audio.unlock();
      this.startSoloMatch();
    });

    // Unique 3D Home Menu Drawer Toggles
    const mpToggleBtn = document.getElementById('btn-toggle-mp');
    const mpDrawer = document.getElementById('mp-drawer');
    mpToggleBtn?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playUiTick();
      const willOpen = mpDrawer?.classList.contains('hidden');
      mpDrawer?.classList.toggle('hidden', !willOpen);
      mpToggleBtn.classList.toggle('active', Boolean(willOpen));
    });

    document.getElementById('btn-home-settings')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playUiTick();
      this.togglePause(true, true);
    });

    // Storyline (6 Parts + Animated Scenes) & Enemy Log (Bestiary) Triggers
    document.getElementById('btn-open-storyline')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playUiTick();
      this.openStoryline(0, 'menu');
    });
    document.getElementById('btn-open-enemy-log')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playUiTick();
      this.openEnemyLog('all', 'menu');
    });
    document.getElementById('btn-pause-storyline')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playUiTick();
      this.openStoryline(this._storyIndex || 0, 'paused');
    });
    document.getElementById('btn-pause-enemy-log')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playUiTick();
      this.openEnemyLog(this._enemyLogFilter || 'all', 'paused');
    });
    document.getElementById('btn-storyline-close')?.addEventListener('click', () => {
      this.audio.playUiTick();
      this.closeLoreOverlays();
    });
    document.getElementById('btn-enemy-log-close')?.addEventListener('click', () => {
      this.audio.playUiTick();
      this.closeLoreOverlays();
    });
    document.getElementById('btn-story-to-log')?.addEventListener('click', () => {
      this.audio.playUiTick();
      this.openEnemyLog('boss', this._loreReturnOverlay || 'menu');
    });
    document.getElementById('btn-log-to-story')?.addEventListener('click', () => {
      this.audio.playUiTick();
      this.openStoryline(this._storyIndex || 0, this._loreReturnOverlay || 'menu');
    });
    document.getElementById('btn-story-prev')?.addEventListener('click', () => {
      this.audio.playUiTick();
      const idx = ((this._storyIndex || 0) - 1 + STORY_CHAPTERS.length) % STORY_CHAPTERS.length;
      this.selectStoryPart(idx, true);
    });
    document.getElementById('btn-story-next')?.addEventListener('click', () => {
      this.audio.playUiTick();
      const idx = ((this._storyIndex || 0) + 1) % STORY_CHAPTERS.length;
      this.selectStoryPart(idx, true);
    });
    document.getElementById('btn-story-play')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playUiTick();
      if (this._storyPlaying) {
        this._stopStoryAnimation(false);
      } else {
        this._startStoryAnimation();
      }
    });
    document.getElementById('btn-story-inspect-boss')?.addEventListener('click', () => {
      this.audio.playUiTick();
      const ch = STORY_CHAPTERS[this._storyIndex || 0];
      this.openEnemyLog('boss', this._loreReturnOverlay || 'menu', ch?.bossId || null);
    });
    document.querySelectorAll('#enemy-log-overlay .enemy-filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playUiTick();
        this._renderEnemyLog(btn.dataset.filter || 'all');
      });
    });

    // Controls & Intel menu option removed

    document.getElementById('btn-mp-connect')?.addEventListener('click', () => {
      this.audio.unlock();
      this._connectMultiplayer();
    });

    document.getElementById('btn-mp-create')?.addEventListener('click', () => {
      const modeSel = document.getElementById('mp-mode-select')?.value || MODES.COOP;
      const teamSel = document.getElementById('mp-team-select')?.value || TEAMS.HUMAN;
      this.mpMode = modeSel;
      this.playerTeam = teamSel;
      this.net.createRoom(this.callsign, modeSel, teamSel);
    });

    document.getElementById('btn-mp-join')?.addEventListener('click', () => {
      const code = document.getElementById('room-code-input')?.value?.trim().toUpperCase();
      const teamSel = document.getElementById('mp-team-select')?.value || TEAMS.HUMAN;
      if (!code) return this._setMpStatus('Enter a 4-letter Room Code to join.', true);
      this.playerTeam = teamSel;
      this.net.joinRoom(code, this.callsign, teamSel);
    });

    document.getElementById('btn-armory-close')?.addEventListener('click', () => this.toggleArmory(false));
    document.getElementById('btn-open-armory-hud')?.addEventListener('click', () => this.toggleArmory(true));
    document.getElementById('btn-pause')?.addEventListener('click', () => {
      this.audio.unlock();
      this.togglePause(true);
    });
    document.getElementById('btn-pause-resume')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playUiTick();
      this.togglePause(false);
    });
    document.getElementById('btn-pause-challenges')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playUiTick();
      this.openChallengesMenu();
    });
    document.getElementById('btn-challenges-back')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playUiTick();
      this.closeChallengesMenu();
    });
    document.getElementById('btn-challenges-resume')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playUiTick();
      this.togglePause(false);
    });
    document.getElementById('btn-pause-menu')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playUiTick();
      this.net.leaveRoom();
      this.isMultiplayer = false;
      this.audio.stopAmbientHorror();
      this.audio.stopBattleVoice();
      document.getElementById('battle-comms-hud')?.classList.add('hidden');
      this.mode = 'menu';
      this._pauseReturnMode = 'playing';
      this._showOverlay('menu');
      this.audio.startMenuPiano();
    });
    document.getElementById('btn-settings-reset')?.addEventListener('click', () => {
      this.audio.unlock();
      this.settings.sensitivity = 1.0;
      this.settings.brightness = 1.0;
      this.settings.volume = 1.0;
      this.settings.muted = false;
      this.settings.voiceEnabled = true;
      this.settings.quality = 'ultra1080';
      this._applySettings(true);
      this.audio.playUiTick();
    });

    document.querySelectorAll('.quality-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.unlock();
        const q = btn.dataset.quality;
        if (['ultra1080', 'high1080', 'perf720'].includes(q)) {
          this.settings.quality = q;
          this._applySettings(true);
          this.audio.playUiTick();
        }
      });
    });

    // Pause / Settings Live Sliders (Sensitivity, Brightness, Master Sound)
    document.getElementById('slider-sensitivity')?.addEventListener('input', (e) => {
      this.settings.sensitivity = Math.max(0.3, Math.min(2.5, parseFloat(e.target.value) || 1.0));
      this._applySettings(true);
    });
    document.getElementById('slider-brightness')?.addEventListener('input', (e) => {
      this.settings.brightness = Math.max(0.5, Math.min(1.8, parseFloat(e.target.value) || 1.0));
      this._applySettings(true);
    });
    let lastVolTick = 0;
    document.getElementById('slider-volume')?.addEventListener('input', (e) => {
      this.audio.unlock();
      const pct = Math.max(0, Math.min(100, parseInt(e.target.value, 10) || 0));
      this.settings.volume = pct / 100;
      this.settings.muted = pct === 0;
      this._applySettings(true);
      const tNow = performance.now();
      if (pct > 0 && tNow - lastVolTick > 110) {
        lastVolTick = tNow;
        this.audio.playUiTick();
      }
    });
    document.getElementById('btn-pause-voice')?.addEventListener('click', () => {
      this.audio.unlock();
      this.settings.voiceEnabled = !this.settings.voiceEnabled;
      this._applySettings(true);
      this.audio.playUiTick();
      if (this.settings.voiceEnabled && !this.settings.muted) {
        this.audio.playBattleVoice('deploy', {
          text: 'Battle comms online. Loud and clear.',
          tag: 'COMMS CHECK',
          priority: 3,
          cooldown: 0,
        });
      }
    });
    document.getElementById('btn-pause-mute')?.addEventListener('click', () => {
      this.audio.unlock();
      this.settings.muted = !this.settings.muted;
      if (!this.settings.muted && this.settings.volume <= 0.01) {
        this.settings.volume = 0.7;
      }
      this._applySettings(true);
      if (!this.settings.muted) this.audio.playUiTick();
    });

    document.getElementById('btn-restart')?.addEventListener('click', () => {
      this.audio.unlock();
      if (this.isMultiplayer) {
        this.net.leaveRoom();
        this.isMultiplayer = false;
      }
      this.startSoloMatch();
    });
    document.getElementById('btn-back-menu')?.addEventListener('click', () => {
      this.net.leaveRoom();
      this.isMultiplayer = false;
      this.audio.stopAmbientHorror();
      this.audio.stopBattleVoice();
      document.getElementById('battle-comms-hud')?.classList.add('hidden');
      this.mode = 'menu';
      this._showOverlay('menu');
      this.audio.startMenuPiano();
    });

    document.getElementById('btn-mute')?.addEventListener('click', () => {
      this.audio.unlock();
      this.settings.muted = !this.settings.muted;
      if (!this.settings.muted && this.settings.volume <= 0.01) {
        this.settings.volume = 0.7;
      }
      this._applySettings(true);
    });

    document.getElementById('btn-toggle-touch')?.addEventListener('click', () => {
      this.audio.unlock();
      this.setTouchMode(!this.touchMode);
    });

    const wallBuyBtn = document.getElementById('wallbuy-prompt');
    if (wallBuyBtn) {
      const triggerWallBuy = (e) => {
        if (this.mode !== 'playing' || !this.activeWallBuy) return;
        e.preventDefault();
        e.stopPropagation();
        this.audio.unlock();
        this.buyWallWeapon(this.activeWallBuy);
      };
      wallBuyBtn.addEventListener('touchstart', triggerWallBuy, { passive: false });
      wallBuyBtn.addEventListener('click', triggerWallBuy);
    }

    const shieldBtn = document.getElementById('shield-prompt');
    if (shieldBtn) {
      const triggerShieldBuy = (e) => {
        if (this.mode !== 'playing' || !this.nearShieldStation) return;
        e.preventDefault();
        e.stopPropagation();
        this.audio.unlock();
        this.buyItem('upgrade', 'shield_vest');
      };
      shieldBtn.addEventListener('touchstart', triggerShieldBuy, { passive: false });
      shieldBtn.addEventListener('click', triggerShieldBuy);
    }

    const kioskBtn = document.getElementById('kiosk-prompt');
    if (kioskBtn) {
      const triggerKiosk = (e) => {
        if (this.mode !== 'playing') return;
        e.preventDefault();
        e.stopPropagation();
        this.audio.unlock();
        this.toggleArmory(true);
      };
      kioskBtn.addEventListener('touchstart', triggerKiosk, { passive: false });
      kioskBtn.addEventListener('click', triggerKiosk);
    }
  }

  _initPWA() {
    // Register offline Service Worker and check for live updates immediately on iPhone Home Screen launch
    if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
      const hadController = Boolean(navigator.serviceWorker.controller);
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
        .then((reg) => { try { reg.update(); } catch {} })
        .catch(() => {});
      if (hadController) {
        let reloaded = false;
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          if (!reloaded && this.mode === 'menu') {
            reloaded = true;
            window.location.reload();
          }
        });
      }
    }

    // Show iPhone Home Screen install tip when browsing in iOS Safari (not yet standalone)
    const ua = navigator.userAgent || '';
    const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isStandalone = window.navigator.standalone === true || window.matchMedia?.('(display-mode: fullscreen)').matches || window.matchMedia?.('(display-mode: standalone)').matches;
    if (isIOS && !isStandalone) {
      document.getElementById('ios-install-tip')?.classList.remove('hidden');
    }

    // Unlock Web Audio cleanly on first touch gesture (required by iOS Safari)
    const unlockTouchAudio = () => {
      this.audio.unlock();
    };
    window.addEventListener('touchstart', unlockTouchAudio, { passive: true });
    window.addEventListener('touchend', unlockTouchAudio, { passive: true });

    // Always keep the game horizontal (landscape): if screen is portrait, auto-rotate #game-root 90deg!
    const syncOrientation = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      document.documentElement.style.setProperty('--app-w', `${vw}px`);
      document.documentElement.style.setProperty('--app-h', `${vh}px`);
      const isPortrait = vh > vw;
      this.forceLandscape = isPortrait;
      document.body.classList.toggle('force-landscape', isPortrait);
      document.getElementById('rotate-banner')?.classList.add('hidden');
      requestAnimationFrame(() => this.renderer.resize());
    };
    window.addEventListener('resize', syncOrientation);
    window.visualViewport?.addEventListener('resize', syncOrientation);
    window.addEventListener('orientationchange', () => setTimeout(syncOrientation, 160));

    // Auto-enable touch controls on iPhone/iPad/touchscreen devices
    const hasTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    if (hasTouch) {
      this.setTouchMode(true);
    }
    syncOrientation();
  }

  setTouchMode(enabled) {
    this.touchMode = Boolean(enabled);
    document.body.classList.toggle('touch-active', this.touchMode);
    document.getElementById('touch-controls')?.classList.toggle('hidden', !this.touchMode);
    const btn = document.getElementById('btn-toggle-touch');
    if (btn) btn.style.borderColor = this.touchMode ? '#39ff88' : 'rgba(255, 230, 0, 0.55)';
    document.getElementById('rotate-banner')?.classList.add('hidden');
  }

  cycleWeapon() {
    const unlocked = WEAPON_ORDER.filter((id) => this.unlockedWeapons[id]);
    if (unlocked.length <= 1) return;
    const idx = unlocked.indexOf(this.weaponId);
    this.switchWeapon(unlocked[(idx + 1) % unlocked.length]);
  }

  _bindTouchControls() {
    const moveZone = document.getElementById('touch-move-zone');
    const joyBase = document.getElementById('joy-base');
    const joyKnob = document.getElementById('joy-knob');
    const sprintBadge = document.getElementById('joy-sprint-badge');
    const lookZone = document.getElementById('touch-look-zone');

    let moveTouchId = null;
    let joyCenterX = 0;
    let joyCenterY = 0;
    const maxRadius = 46;

    const resetJoy = () => {
      moveTouchId = null;
      this.touchMoveX = 0;
      this.touchMoveY = 0;
      this.touchSprint = false;
      if (joyKnob) joyKnob.style.transform = 'translate(0px, 0px)';
      sprintBadge?.classList.remove('active');
    };

    const updateJoy = (clientX, clientY) => {
      const rawDx = clientX - joyCenterX;
      const rawDy = clientY - joyCenterY;
      // Map physical screen deltas into rotated horizontal landscape axes when forceLandscape is active
      const dx = this.forceLandscape ? rawDy : rawDx;
      const dy = this.forceLandscape ? -rawDx : rawDy;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(maxRadius, dist);
      const ang = Math.atan2(dy, dx);
      const ox = Math.cos(ang) * clamped;
      const oy = Math.sin(ang) * clamped;

      if (joyKnob) joyKnob.style.transform = `translate(${ox.toFixed(1)}px, ${oy.toFixed(1)}px)`;
      this.touchMoveX = ox / maxRadius;
      this.touchMoveY = -oy / maxRadius; // up on stick = forward (+1)
      this.touchSprint = dist >= maxRadius * 0.82 && this.touchMoveY > 0.45;
      sprintBadge?.classList.toggle('active', this.touchSprint);
    };

    if (moveZone) {
      moveZone.addEventListener('touchstart', (e) => {
        if (this.mode !== 'playing') return;
        e.preventDefault();
        this.audio.unlock();
        if (moveTouchId !== null) return;
        const t = e.changedTouches[0];
        moveTouchId = t.identifier;
        const rect = joyBase ? joyBase.getBoundingClientRect() : null;
        if (rect && rect.width > 0) {
          joyCenterX = rect.left + rect.width * 0.5;
          joyCenterY = rect.top + rect.height * 0.5;
        } else {
          joyCenterX = t.clientX;
          joyCenterY = t.clientY;
        }
        updateJoy(t.clientX, t.clientY);
      }, { passive: false });

      moveZone.addEventListener('touchmove', (e) => {
        if (moveTouchId === null) return;
        e.preventDefault();
        for (const t of e.changedTouches) {
          if (t.identifier === moveTouchId) {
            updateJoy(t.clientX, t.clientY);
            break;
          }
        }
      }, { passive: false });

      const endMove = (e) => {
        for (const t of e.changedTouches) {
          if (t.identifier === moveTouchId) {
            resetJoy();
            break;
          }
        }
      };
      moveZone.addEventListener('touchend', endMove, { passive: true });
      moveZone.addEventListener('touchcancel', endMove, { passive: true });
    }

    // Right-Side Touch-Look Swipe Aim
    let lookTouchId = null;
    let lookLastX = 0;
    let lookLastY = 0;

    const applyTouchLook = (rawDx, rawDy) => {
      const dx = this.forceLandscape ? rawDy : rawDx;
      const dy = this.forceLandscape ? -rawDx : rawDy;
      const adsMult = this.adsBlend > 0.3 ? 0.55 : 1.0;
      const touchSens = this.baseTouchSensitivity * this.settings.sensitivity * adsMult;
      this.player.yaw -= dx * touchSens;
      this.player.pitch = Math.max(-1.25, Math.min(1.25, this.player.pitch - dy * touchSens));
      this.swayX = Math.max(-1, Math.min(1, this.swayX - dx * 0.01));
      this.swayY = Math.max(-1, Math.min(1, this.swayY - dy * 0.01));
    };

    if (lookZone) {
      lookZone.addEventListener('touchstart', (e) => {
        if (this.mode !== 'playing') return;
        e.preventDefault();
        this.audio.unlock();
        if (lookTouchId !== null) return;
        const t = e.changedTouches[0];
        lookTouchId = t.identifier;
        lookLastX = t.clientX;
        lookLastY = t.clientY;
      }, { passive: false });

      lookZone.addEventListener('touchmove', (e) => {
        if (lookTouchId === null) return;
        e.preventDefault();
        for (const t of e.changedTouches) {
          if (t.identifier === lookTouchId) {
            applyTouchLook(t.clientX - lookLastX, t.clientY - lookLastY);
            lookLastX = t.clientX;
            lookLastY = t.clientY;
            break;
          }
        }
      }, { passive: false });

      const endLook = (e) => {
        for (const t of e.changedTouches) {
          if (t.identifier === lookTouchId) {
            lookTouchId = null;
            break;
          }
        }
      };
      lookZone.addEventListener('touchend', endLook, { passive: true });
      lookZone.addEventListener('touchcancel', endLook, { passive: true });
    }

    // CoD Mobile FIRE button: fires AND lets you drag your thumb to track aliens while shooting!
    const fireBtn = document.getElementById('tb-fire');
    let fireTouchId = null;
    let fireLastX = 0;
    let fireLastY = 0;
    if (fireBtn) {
      fireBtn.addEventListener('touchstart', (e) => {
        if (this.mode !== 'playing') return;
        e.preventDefault();
        e.stopPropagation();
        this.audio.unlock();
        const t = e.changedTouches[0];
        fireTouchId = t.identifier;
        fireLastX = t.clientX;
        fireLastY = t.clientY;
        this.touchFiring = true;
        fireBtn.classList.add('active');
        this.tryFire();
      }, { passive: false });

      fireBtn.addEventListener('touchmove', (e) => {
        if (fireTouchId === null) return;
        e.preventDefault();
        e.stopPropagation();
        for (const t of e.changedTouches) {
          if (t.identifier === fireTouchId) {
            applyTouchLook(t.clientX - fireLastX, t.clientY - fireLastY);
            fireLastX = t.clientX;
            fireLastY = t.clientY;
            break;
          }
        }
      }, { passive: false });

      const endFire = (e) => {
        for (const t of e.changedTouches) {
          if (t.identifier === fireTouchId) {
            fireTouchId = null;
            this.touchFiring = false;
            fireBtn.classList.remove('active');
            break;
          }
        }
      };
      fireBtn.addEventListener('touchend', endFire, { passive: true });
      fireBtn.addEventListener('touchcancel', endFire, { passive: true });
    }

    // Helper for crisp tap buttons (supports both touchstart & click for desktop testing!)
    const bindTap = (id, fn) => {
      const el = document.getElementById(id);
      if (!el) return;
      let touched = false;
      el.addEventListener('touchstart', (e) => {
        if (this.mode !== 'playing') return;
        e.preventDefault();
        e.stopPropagation();
        touched = true;
        this.audio.unlock();
        fn(el);
      }, { passive: false });
      el.addEventListener('click', (e) => {
        if (touched) { touched = false; return; }
        if (this.mode !== 'playing') return;
        e.stopPropagation();
        this.audio.unlock();
        fn(el);
      });
    };

    bindTap('tb-jump', () => {
      this._performJump();
    });
    bindTap('tb-slide', () => {
      if (this._checkDownArrowDoubleTap()) return;
      const spd = Math.hypot(this.player.vx, this.player.vz);
      if (this.player.grounded && spd > 3.6 && this.player.sliding <= 0) {
        const dur = this.upgrades.stamin_up ? 0.68 : 0.48;
        this.player.sliding = dur;
        this.player.slideDirX = this.player.vx / spd;
        this.player.slideDirZ = this.player.vz / spd;
        this.audio.playSlide();
      } else {
        this.player.crouching = !this.player.crouching;
      }
    });
    bindTap('tb-reload', () => this.startReload());
    bindTap('tb-melee', () => this.performMelee());
    bindTap('tb-frag', () => this.throwGrenade());
    bindTap('tb-gas', () => this.throwGasCan());
    bindTap('tb-shock', () => this.throwShockGrenade());
    bindTap('tb-cryo', () => this.throwIceGrenade());
    bindTap('tb-immunity', () => this.triggerImmunity());
    document.getElementById('hud-immunity-btn')?.addEventListener('click', () => this.triggerImmunity());
    bindTap('tb-swap', () => this.cycleWeapon());
  }

  _bindNetworkEvents() {
    this.net.on(MSG.ROOM_LIST, (msg) => this._renderRoomList(msg.rooms || []));
    this.net.on(MSG.ROOM_ERROR, (msg) => this._setMpStatus(msg.error || 'Room error', true));
    this.net.on(MSG.ROOM_JOINED, (msg) => {
      this.isMultiplayer = true;
      this.mpMode = msg.room.mode;
      this.playerTeam = msg.team || TEAMS.HUMAN;
      this._resetMatchState();
      this.mode = 'playing';
      this._showOverlay(null);
      this.audio.stopMenuPiano();
      this.audio.startAmbientHorror();
      this._setMpStatus(`Connected to Room ${msg.room.code}`, false);
      const badge = document.getElementById('hud-room-badge');
      if (badge) {
        badge.textContent = `ONLINE • ROOM ${msg.room.code} • ${msg.room.mode.toUpperCase()}`;
        badge.classList.remove('hidden');
      }
      this._pushKillFeed(`JOINED MULTIPLAYER ROOM ${msg.room.code} (${msg.room.mode.toUpperCase()})`, '#00f5ff');
      try { this.hudCanvas.requestPointerLock?.(); } catch {}
    });

    this.net.on(MSG.WORLD_SNAPSHOT, (snap) => {
      if (!this.isMultiplayer) return;
      this.wave = snap.wave;
      if (snap.waveRemaining !== undefined) this.waveRemaining = snap.waveRemaining;
      this.remotePlayers = [];
      for (const p of snap.players || []) {
        if (p.id === this.net.playerId) {
          this.player.hp = p.hp;
          this.player.maxHp = p.maxHp;
          if (p.shield !== undefined) {
            const prevSh = this.player.shield || 0;
            this.player.shield = p.shield;
            if (p.shield < prevSh) {
              const prevTierIdx = Math.ceil(prevSh / SHIELD_VEST_PER_TIER);
              const newTierIdx = Math.ceil(Math.max(0, p.shield) / SHIELD_VEST_PER_TIER);
              const broken = p.shield <= 0;
              const tierCracked = !broken && newTierIdx < prevTierIdx;
              this.shieldFlash = 1.0;
              if (broken) this.shieldBreakFlash = 1.0;
              else if (tierCracked) this.shieldCrackFlash = 0.92;
              this.audio.playShieldHit(broken, newTierIdx, tierCracked);
            }
          }
          if (p.maxShield !== undefined) this.player.maxShield = p.maxShield;
          if (p.shieldTier !== undefined) this.player.shieldTier = p.shieldTier;
          this.player.score = p.score;
          this.player.kills = p.kills;
          this.player.streak = p.streak;
          this._checkGoldMilestone();
        } else {
          this.remotePlayers.push(p);
        }
      }
      // Sync authoritative aliens while preserving client hitFlash smoothness
      const oldFlash = new Map(this.aliens.map((a) => [a.id, a.hitFlash || 0]));
      this.aliens = (snap.aliens || []).map((a) => ({
        ...a,
        hitFlash: oldFlash.get(a.id) || 0,
      }));
      if (
        (this.audio.activeBossMusic === 'hollow_celestial' && !this.aliens.some((a) => a.type === 'hollow_celestial' && a.hp > 0)) ||
        (this.audio.activeBossMusic === 'mother_of_nothing' && !this.aliens.some((a) => a.type === 'mother_of_nothing' && a.hp > 0))
      ) {
        this.audio.stopBossMusic();
      }
    });

    this.net.on(MSG.HIT_CONFIRM, (msg) => {
      this._triggerHitmarker(msg.headshot, msg.kill);
    });

    this.net.on(MSG.BLOOD_EVENT, (ev) => {
      this.renderer.spawnBloodBurst(ev.x, ev.y, ev.z, ev.count || 20, ev.headshot, ev.ichor);
      if (ev.decal) {
        this.renderer.addBloodDecal(ev.x, 0.01, ev.z, [0, 1, 0], ev.headshot ? 2.1 : 1.5, Math.random() < 0.3);
      }
    });

    this.net.on(MSG.KILL_EVENT, (ev) => {
      const isMe = ev.killerId === this.net.playerId;
      const hs = ev.headshot ? ' [HEADSHOT]' : '';
      this._pushKillFeed(`${ev.killerName} ☠ ${ev.victimName}${hs}`, isMe ? '#ffe600' : '#00f5ff');
      if (ev.isBoss) {
        const bType = ev.alienType || getBossForWave(this.wave) || 'mother_of_nothing';
        this.spawnBossDefeatDrops(bType, ev.x || 0, ev.y || 0, ev.z || 0);
      }
      if (isMe) {
        this._registerKillFeedback(ev.victimName, ev.points, ev.headshot, ev.isBoss, ev.x, ev.z);
        this._advanceChallenge('kills', 1);
        if (ev.headshot) this._advanceChallenge('headshots', 1);
        this._checkGoldMilestone();
      }
    });

    this.net.on(MSG.UPGRADE_CONFIRMED, (ev) => {
      if (ev.ok === false) {
        this.audio.playUpgradeSfx('error');
        return;
      }
      this.player.score = ev.score;
      if (ev.kind === 'weapon') {
        this.unlockedWeapons[ev.id] = true;
        this.switchWeapon(ev.id);
        if (ev.sfx) this.audio.playUpgradeSfx(ev.sfx);
      } else if (ev.kind === 'wall_ammo') {
        this._refillWeaponMag(ev.id);
        this.audio.playUpgradeSfx('upgrade_ammo');
        const w = WEAPONS[ev.id];
        if (w) this._showMedal(`${w.name} RESTOCKED`, 'WALL AMMO REFILLED!', '#39ff14');
      } else if (ev.kind === 'upgrade') {
        if (ev.id === 'overclock') {
          this.weaponOverclock[ev.weaponId] = ev.level;
          this._refillWeaponMag(ev.weaponId);
        } else if (ev.id === 'ammo_pack') {
          this._refillAllAmmo();
        } else if (ev.id === 'frag_pack') {
          this.player.grenades = (this.player.grenades || 0) + GRENADE_PACK_COUNT;
          this._showMedal('FRAG GRENADES +3', `${this.player.grenades} FRAGS READY [G]`, '#fbbf24');
        } else if (ev.id === 'shock_pack') {
          this.player.shockGrenades = (this.player.shockGrenades || 0) + SHOCK_GRENADE_PACK_COUNT;
          this._showMedal('SHOCK GRENADES +3', `${this.player.shockGrenades} ELECTRIC SHOCK GRENADES READY [Z]`, '#38f2ff');
        } else if (ev.id === 'cryo_pack') {
          this.player.iceGrenades = (this.player.iceGrenades || 0) + GRENADE_PACK_COUNT;
          this._showMedal('CRYO ICE GRENADES +3', `${this.player.iceGrenades} ICE GRENADES READY [Q]`, '#38bdf8');
        } else if (ev.id === 'gas_can_pack') {
          this.player.gasCans = (this.player.gasCans || 0) + GAS_CAN_PACK_COUNT;
          this._showMedal('GAS CANS +4', `${this.player.gasCans} GAS CANS READY [F]`, '#ff6d00');
        } else if (ev.id === 'shield_vest') {
          this.upgrades.shield_vest = ev.shieldTier || ev.level;
          this.player.shieldTier = ev.shieldTier || ev.level;
          this.player.maxShield = ev.maxShield || this.player.shieldTier * SHIELD_VEST_PER_TIER;
          this.player.shield = ev.shield !== undefined ? ev.shield : this.player.maxShield;
          this._showMedal(`SHIELD VEST TIER ${this.player.shieldTier}/5`, `${this.player.shield} BALLISTIC ARMOR ACTIVE!`, '#38bdf8');
        } else {
          this.upgrades[ev.id] = ev.level;
          if (ev.id === 'cryo_grenade') {
            this.player.iceGrenades = 3;
            this._showMedal('CRYO ICE GRENADE UNLOCKED', 'PRESS [Q] TO FREEZE ENEMIES FOR 3 SECONDS!', '#38bdf8');
          } else if (ev.id === 'double_jump') {
            this.player.doubleJumpUsed = false;
            this._showMedal('DOUBLE JUMP ACQUIRED', 'PRESS JUMP IN MID-AIR FOR 2X HEIGHT & REDDISH-PURPLE AURA!', '#b8256e');
          }
          if (ev.maxHp) { this.player.maxHp = ev.maxHp; this.player.hp = ev.maxHp; }
        }
        if (ev.sfx) this.audio.playUpgradeSfx(ev.sfx);
      }
      this._renderArmoryGrid();
      this._refreshHUD();
    });

    this.net.on(MSG.WAVE_EVENT, (ev) => {
      if (ev.wave > (this.wave || 1)) {
        this._autoCollectRoundEndDrops();
      }
      this.wave = ev.wave;
      const bType = ev.isBoss ? (ev.bossType || getBossForWave(ev.wave)) : null;
      const bSpec = bType ? ALIEN_TYPES[bType] : null;
      this.audio.playWaveStart(ev.isBoss, bType === 'maul_unending', bType);
      if (ev.isBoss) {
        this.audio.playBattleVoice(bType ? `boss_${bType}` : 'boss_tyrant');
      }
      this._playNextRoundAnimation(ev.wave, ev.isBoss, bSpec);
      this._showMedal(
        ev.isBoss ? `BOSS FIGHT — ROUND ${ev.wave}: ${ev.bossName || 'APEX BOSS'}` : `ROUND ${ev.wave}`,
        ev.isBoss
          ? (ev.bossTitle || 'CLASS-V NIGHTMARE DETECTED — SURVIVE!')
          : ev.overlapped
          ? '90% CLEARED — OVERLAPPING WAVE BREACHED!'
          : 'HOSTILE BREACH DETECTED!',
        ev.isBoss ? (bSpec?.sandySharpHud ? '#e8b954' : '#ff1744') : '#39ff14'
      );
    });

    this.net.on(MSG.CHAT_EVENT, (ev) => {
      this._pushKillFeed(ev.sender ? `${ev.sender}: ${ev.text}` : ev.text, ev.color || '#ffffff');
    });

    this.net.on('disconnect', () => {
      if (this.isMultiplayer) {
        this._setMpStatus('Disconnected from server — switched to Menu.', true);
        this.isMultiplayer = false;
        this.audio.stopAmbientHorror();
        this.mode = 'menu';
        this._showOverlay('menu');
        this.audio.startMenuPiano();
      }
    });
  }

  async _connectMultiplayer() {
    const url = document.getElementById('server-url-input')?.value?.trim() || this.net.getDefaultUrl();
    this._setMpStatus(`Connecting to ${url}...`, false);
    try {
      const welcome = await this.net.connect(url);
      this._setMpStatus(`Online! Player ID ${welcome.playerId}. Create or join a room below.`, false);
      document.getElementById('mp-lobby-controls')?.classList.remove('hidden');
      this._renderRoomList(welcome.rooms || []);
    } catch (err) {
      this._setMpStatus(`Server unreachable (${url}). Start server with "npm start" or play Solo Arcade!`, true);
    }
  }

  _setMpStatus(text, isErr = false) {
    const el = document.getElementById('mp-status');
    if (!el) return;
    el.textContent = text;
    el.style.color = isErr ? '#ff5277' : '#39ff88';
  }

  _renderRoomList(rooms) {
    const box = document.getElementById('mp-room-list');
    if (!box) return;
    if (!rooms.length) {
      box.innerHTML = '<div class="room-empty">No active lobbies yet — create one to launch multiplayer!</div>';
      return;
    }
    box.innerHTML = rooms.map((r) => `
      <div class="room-row">
        <div>
          <strong>${r.code}</strong> · ${r.name}
          <span class="room-tag">${r.mode.toUpperCase()} · W${r.wave}</span>
        </div>
        <button class="btn-mini" data-join="${r.code}">JOIN (${r.players}/${r.maxPlayers})</button>
      </div>
    `).join('');
    box.querySelectorAll('[data-join]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const teamSel = document.getElementById('mp-team-select')?.value || TEAMS.HUMAN;
        this.net.joinRoom(btn.dataset.join, this.callsign, teamSel);
      });
    });
  }

  startSoloMatch() {
    this.isMultiplayer = false;
    this.audio.stopMenuPiano();
    this._resetMatchState();
    this.mode = 'playing';
    this._showOverlay(null);
    this.audio.startAmbientHorror();
    document.getElementById('hud-room-badge')?.classList.add('hidden');
    this._startSoloWave(1);
    this.audio.playBattleVoice('deploy');
    this._renderArmoryGrid();
    this._refreshHUD();
    try { screen.orientation?.lock?.('landscape')?.catch?.(() => {}); } catch {}
    if (!this.touchMode) {
      try { this.hudCanvas.requestPointerLock?.(); } catch {}
    }
  }

  _renderMenuUpdates() {
    const listEl = document.getElementById('home-updates-list');
    if (!listEl) return;
    listEl.innerHTML = GAME_UPDATES.map((item) => `
      <li class="update-item">
        <div class="update-item-head">
          <span class="update-tag">${item.tag}</span>
          <span class="update-title">${item.title}</span>
        </div>
        <div class="update-detail">${item.detail}</div>
      </li>
    `).join('');
  }

  _showOverlay(which) {
    document.getElementById('menu-overlay')?.classList.toggle('hidden', which !== 'menu');
    document.getElementById('pause-overlay')?.classList.toggle('hidden', which !== 'paused');
    document.getElementById('challenges-overlay')?.classList.toggle('hidden', which !== 'challenges');
    document.getElementById('armory-overlay')?.classList.toggle('hidden', which !== 'armory');
    document.getElementById('gameover-overlay')?.classList.toggle('hidden', which !== 'gameover');
    document.getElementById('storyline-overlay')?.classList.toggle('hidden', which !== 'storyline');
    document.getElementById('enemy-log-overlay')?.classList.toggle('hidden', which !== 'enemy_log');
    if (which !== 'storyline') this._stopStoryAnimation(true);
    const hideHud =
      which === 'menu' ||
      which === 'storyline' ||
      which === 'enemy_log' ||
      ((which === 'paused' || which === 'challenges') && this._pauseReturnMode === 'menu');
    document.getElementById('hud-overlay')?.classList.toggle('hidden', hideHud);
  }

  // ===== 6-PART ILLUSTRATED & ANIMATED STORYLINE PLAYER =====
  openStoryline(partIndex = 0, returnOverlay = 'menu') {
    this._loreReturnOverlay = returnOverlay;
    this._showOverlay('storyline');
    this._renderStoryTabs();
    this.selectStoryPart(partIndex, true);
  }

  closeLoreOverlays() {
    this._stopStoryAnimation(true);
    const target = this._loreReturnOverlay || 'menu';
    this._showOverlay(target);
  }

  _renderStoryTabs() {
    const tabsEl = document.getElementById('story-part-tabs');
    if (!tabsEl) return;
    tabsEl.innerHTML = STORY_CHAPTERS.map((ch, idx) => `
      <button type="button" class="story-tab-btn ${idx === (this._storyIndex || 0) ? 'active' : ''}" data-part="${idx}" style="--part-accent:${ch.themeColor}">
        <span class="story-tab-roman">${ch.roman}</span>
        <span class="story-tab-boss">${ch.bossName}</span>
      </button>
    `).join('');
    tabsEl.querySelectorAll('.story-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playUiTick();
        this.selectStoryPart(Number(btn.dataset.part) || 0, true);
      });
    });
  }

  selectStoryPart(index, autoPlay = true) {
    const idx = Math.max(0, Math.min(STORY_CHAPTERS.length - 1, index));
    this._storyIndex = idx;
    this._storyBeatIdx = 0;
    const ch = STORY_CHAPTERS[idx];
    if (!ch) return;

    document.querySelectorAll('#story-part-tabs .story-tab-btn').forEach((b, i) => {
      b.classList.toggle('active', i === idx);
    });

    const img = document.getElementById('story-art-img');
    if (img) {
      img.src = ch.art;
      img.alt = `${ch.roman}: ${ch.title} — ${ch.subtitle}`;
    }
    const stage = document.getElementById('story-stage');
    if (stage) stage.style.setProperty('--story-accent', ch.themeColor);

    const setText = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    setText('story-part-badge', `${ch.roman} · ${ch.roundTag}`);
    setText('story-chapter-title', ch.title);
    setText('story-chapter-sub', ch.subtitle);
    setText('story-variation-pill', ch.variation);
    setText('story-narrative', ch.narrative);

    const inspectBtn = document.getElementById('btn-story-inspect-boss');
    if (inspectBtn) inspectBtn.textContent = `INSPECT ${ch.bossName.split('&')[0].trim()} IN LOG`;

    this._initStoryParticles(ch.particleStyle);
    if (autoPlay) {
      this._startStoryAnimation();
    } else {
      this._applyStoryBeat(ch, 0, false);
    }
  }

  _startStoryAnimation() {
    this._stopStoryAnimation(false);
    const ch = STORY_CHAPTERS[this._storyIndex || 0];
    if (!ch || !ch.sceneBeats?.length) return;
    this._storyPlaying = true;
    this._storyBeatIdx = 0;
    const playBtn = document.getElementById('btn-story-play');
    if (playBtn) playBtn.textContent = '❚❚ PAUSE SCENE';
    const statusEl = document.getElementById('story-scene-status');
    if (statusEl) {
      statusEl.textContent = '● PLAYING SCENE';
      statusEl.classList.add('playing');
    }

    const runBeat = (bIdx) => {
      if (!this._storyPlaying) return;
      const chapter = STORY_CHAPTERS[this._storyIndex || 0];
      if (!chapter) return;
      const beat = chapter.sceneBeats[bIdx % chapter.sceneBeats.length];
      this._storyBeatIdx = bIdx % chapter.sceneBeats.length;
      this._applyStoryBeat(chapter, this._storyBeatIdx, true);
      this._storyBeatTimer = setTimeout(() => {
        if (!this._storyPlaying) return;
        runBeat((bIdx + 1) % chapter.sceneBeats.length);
      }, beat.duration);
    };

    runBeat(0);
    this._startStoryParticleLoop();
  }

  _stopStoryAnimation(stopParticles = false) {
    this._storyPlaying = false;
    if (this._storyBeatTimer) {
      clearTimeout(this._storyBeatTimer);
      this._storyBeatTimer = null;
    }
    const playBtn = document.getElementById('btn-story-play');
    if (playBtn) playBtn.textContent = '▶ PLAY SCENE';
    const statusEl = document.getElementById('story-scene-status');
    if (statusEl) {
      statusEl.textContent = 'ANIMATED SCENE';
      statusEl.classList.remove('playing');
    }
    if (stopParticles && this._storyFxRaf) {
      cancelAnimationFrame(this._storyFxRaf);
      this._storyFxRaf = null;
    }
  }

  _applyStoryBeat(ch, beatIdx, animateBar) {
    const beat = ch.sceneBeats[beatIdx] || ch.sceneBeats[0];
    if (!beat) return;
    const spk = document.getElementById('story-caption-speaker');
    const txt = document.getElementById('story-caption-text');
    const fill = document.getElementById('story-beat-fill');
    const artWrap = document.getElementById('story-art-wrap');
    const flash = document.getElementById('story-fx-flash');

    if (spk) spk.textContent = `${beat.speaker} · SCENE ${beatIdx + 1}/${ch.sceneBeats.length}`;
    if (txt) txt.textContent = beat.text;

    if (artWrap) {
      artWrap.className = 'story-art-wrap';
      void artWrap.offsetWidth;
      artWrap.classList.add(`cam-${beat.cam}`);
      if (beat.fx && beat.fx.startsWith('shake')) {
        artWrap.classList.add('fx-shake');
      }
    }
    if (flash) {
      flash.className = 'story-fx-flash';
      void flash.offsetWidth;
      if (beat.fx) flash.classList.add(`fx-${beat.fx}`);
    }
    if (fill) {
      fill.style.transition = 'none';
      fill.style.width = '0%';
      void fill.offsetWidth;
      if (animateBar) {
        fill.style.transition = `width ${beat.duration}ms linear`;
        fill.style.width = '100%';
      }
    }
  }

  _initStoryParticles(style) {
    this._storyParticleStyle = style || 'acid_crimson';
    const count = 42;
    this._storyParticles = [];
    for (let i = 0; i < count; i++) {
      this._storyParticles.push({
        x: Math.random(),
        y: Math.random(),
        vx: (Math.random() - 0.5) * 0.0022,
        vy: (Math.random() - 0.5) * 0.0022,
        r: 1.2 + Math.random() * 2.8,
        a: 0.25 + Math.random() * 0.65,
        phase: Math.random() * Math.PI * 2,
      });
    }
    this._startStoryParticleLoop();
  }

  _startStoryParticleLoop() {
    if (this._storyFxRaf) cancelAnimationFrame(this._storyFxRaf);
    const canvas = document.getElementById('story-fx-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const tick = () => {
      const overlay = document.getElementById('storyline-overlay');
      if (!overlay || overlay.classList.contains('hidden')) {
        this._storyFxRaf = null;
        return;
      }
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(320, Math.floor(rect.width));
      const h = Math.max(180, Math.floor(rect.height));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.clearRect(0, 0, w, h);
      const style = this._storyParticleStyle || 'acid_crimson';
      const now = performance.now() * 0.001;

      for (const p of this._storyParticles || []) {
        if (style === 'sandstorm') {
          p.x += 0.008 + Math.abs(p.vx) * 2.4;
          p.y += Math.sin(now * 2 + p.phase) * 0.0015 + 0.0008;
        } else if (style === 'fire_webs' || style === 'molten_void') {
          p.x += Math.sin(now * 1.8 + p.phase) * 0.0014;
          p.y -= 0.0024 + p.r * 0.0007;
        } else if (style === 'toxic_cryo') {
          p.x += Math.sin(now * 1.3 + p.phase) * 0.001;
          p.y -= 0.0014;
        } else if (style === 'abyss_lightning') {
          p.x += Math.cos(now * 2.4 + p.phase) * 0.0018;
          p.y -= 0.002;
        } else {
          p.x += p.vx;
          p.y += 0.0018;
        }
        if (p.x > 1.05) p.x = -0.05;
        if (p.x < -0.05) p.x = 1.05;
        if (p.y > 1.05) p.y = -0.05;
        if (p.y < -0.05) p.y = 1.05;

        const px = p.x * w;
        const py = p.y * h;
        const pulse = 0.65 + 0.35 * Math.sin(now * 3.2 + p.phase);
        let col = `rgba(132,255,46,${(p.a * pulse).toFixed(2)})`;
        if (style === 'acid_crimson') {
          col = p.phase > 3.1 ? `rgba(239,68,68,${(p.a * pulse).toFixed(2)})` : `rgba(118,255,3,${(p.a * pulse).toFixed(2)})`;
        } else if (style === 'fire_webs') {
          col = p.phase > 2.2 ? `rgba(251,146,60,${(p.a * pulse).toFixed(2)})` : `rgba(226,232,240,${(p.a * 0.45).toFixed(2)})`;
        } else if (style === 'sandstorm') {
          col = `rgba(245,192,98,${(p.a * 0.72).toFixed(2)})`;
        } else if (style === 'toxic_cryo') {
          col = p.phase > 3.0 ? `rgba(56,189,248,${(p.a * pulse).toFixed(2)})` : `rgba(132,255,46,${(p.a * pulse).toFixed(2)})`;
        } else if (style === 'molten_void') {
          col = p.phase > 3.2 ? `rgba(192,132,252,${(p.a * pulse).toFixed(2)})` : `rgba(255,109,0,${(p.a * pulse).toFixed(2)})`;
        } else if (style === 'abyss_lightning') {
          col = p.phase > 3.6 ? `rgba(192,132,252,${(p.a * pulse).toFixed(2)})` : `rgba(163,230,53,${(p.a * pulse).toFixed(2)})`;
        }

        ctx.fillStyle = col;
        ctx.beginPath();
        if (style === 'sandstorm') {
          ctx.ellipse(px, py, p.r * 3.2, p.r * 0.7, 0.12, 0, Math.PI * 2);
        } else {
          ctx.arc(px, py, p.r, 0, Math.PI * 2);
        }
        ctx.fill();
      }
      this._storyFxRaf = requestAnimationFrame(tick);
    };
    this._storyFxRaf = requestAnimationFrame(tick);
  }

  // ===== COMPLETE ENEMY & BOSS LOG (BESTIARY) =====
  openEnemyLog(filter = 'all', returnOverlay = 'menu', highlightId = null) {
    this._loreReturnOverlay = returnOverlay;
    this._showOverlay('enemy_log');
    this._renderEnemyLog(filter, highlightId);
  }

  _renderEnemyLog(filter = 'all', highlightId = null) {
    this._enemyLogFilter = filter;
    document.querySelectorAll('#enemy-log-overlay .enemy-filter-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.filter === filter);
    });
    const grid = document.getElementById('enemy-log-grid');
    if (!grid) return;

    const list = ENEMY_LOG_ENTRIES.filter((entry) => filter === 'all' || entry.category === filter);
    grid.innerHTML = list.map((entry) => {
      const spec = ALIEN_TYPES[entry.id];
      if (!spec) return '';
      const isBoss = Boolean(spec.boss);
      const effectiveHp = spec.healthMult ? Math.round(spec.hp * spec.healthMult) : spec.hp;
      const hpPct = isBoss
        ? Math.min(100, Math.round((effectiveHp / 4200) * 100))
        : Math.min(100, Math.round((effectiveHp / 175) * 100));
      const dmgPct = Math.min(100, Math.round((spec.damage / 60) * 100));
      const spdPct = Math.min(100, Math.round((spec.speed / 5.0) * 100));
      const traitsHtml = (entry.traits || [])
        .map((t) => `<span class="enemy-trait-chip">${t}</span>`)
        .join('');
      const subtitle = spec.bossTitle || entry.threat;
      const rangeLabel = spec.ranged ? `${spec.attackRange}m (RANGED)` : `${spec.attackRange}m (MELEE)`;
      return `
        <article class="enemy-dossier-card ${isBoss ? 'is-boss' : ''} ${highlightId === entry.id ? 'highlighted' : ''}" data-enemy-id="${entry.id}" style="--enemy-accent:${entry.accent}">
          <div class="enemy-portrait-wrap">
            <img class="enemy-portrait-img" src="${entry.image}" alt="${spec.name}" loading="lazy" />
            <span class="enemy-round-pill">${entry.roundInfo}</span>
            ${isBoss ? '<span class="enemy-boss-badge">APEX BOSS</span>' : ''}
          </div>
          <div class="enemy-dossier-body">
            <div class="enemy-dossier-head">
              <h3 class="enemy-dossier-name">${spec.name}</h3>
              <span class="enemy-score-pill">+${spec.score.toLocaleString()} PTS</span>
            </div>
            <div class="enemy-dossier-sub">${subtitle}</div>
            <p class="enemy-dossier-desc">${entry.description}</p>
            <div class="enemy-weakness"><strong>INTEL:</strong> ${entry.weakness}</div>

            <div class="enemy-attr-bars">
              <div class="enemy-attr-row">
                <span>HP</span>
                <div class="enemy-bar-track"><div class="enemy-bar-fill bar-hp" style="width:${hpPct}%"></div></div>
                <strong>${effectiveHp.toLocaleString()}</strong>
              </div>
              <div class="enemy-attr-row">
                <span>DMG</span>
                <div class="enemy-bar-track"><div class="enemy-bar-fill bar-dmg" style="width:${dmgPct}%"></div></div>
                <strong>${spec.damage}${spec.burstCount ? `×${spec.burstCount}` : ''}</strong>
              </div>
              <div class="enemy-attr-row">
                <span>SPD</span>
                <div class="enemy-bar-track"><div class="enemy-bar-fill bar-spd" style="width:${spdPct}%"></div></div>
                <strong>${spec.speed.toFixed(2)}</strong>
              </div>
            </div>

            <div class="enemy-attr-meta">
              <span><strong>REACH:</strong> ${rangeLabel}</span>
              <span><strong>CADENCE:</strong> ${spec.attackCooldown}s</span>
              <span><strong>HEIGHT:</strong> ${spec.height}m</span>
            </div>

            <div class="enemy-traits-row">${traitsHtml}</div>
          </div>
        </article>
      `;
    }).join('');

    if (highlightId) {
      const target = grid.querySelector(`[data-enemy-id="${highlightId}"]`);
      if (target) {
        setTimeout(() => target.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
      }
    }
  }

  togglePause(forceState = null, fromMenu = false) {
    if (this.mode === 'gameover') return;
    if (this.mode === 'menu' && !fromMenu) return;
    const open = forceState !== null ? forceState : this.mode !== 'paused';
    if (open) {
      this._pauseReturnMode = fromMenu || this.mode === 'menu' ? 'menu' : 'playing';
      this.mode = 'paused';
      this.mouseDown = false;
      this.rightMouseDown = false;
      this.dragAiming = false;
      this.touchFiring = false;
      this.keys = {};
      if (document.pointerLockElement) document.exitPointerLock?.();

      const titleEl = document.getElementById('pause-title');
      const resumeBtn = document.getElementById('btn-pause-resume');
      const menuBtn = document.getElementById('btn-pause-menu');
      const challengesBtn = document.getElementById('btn-pause-challenges');
      const isFromMenu = this._pauseReturnMode === 'menu';
      if (titleEl) titleEl.textContent = isFromMenu ? 'SETTINGS' : 'PAUSED';
      if (resumeBtn) resumeBtn.textContent = isFromMenu ? 'BACK TO MENU' : 'RESUME';
      if (menuBtn) menuBtn.classList.toggle('hidden', isFromMenu);
      if (challengesBtn) challengesBtn.classList.toggle('hidden', isFromMenu);

      this._syncSettingsUI();
      this._refreshChallengeHUD();
      this._showOverlay('paused');
    } else {
      const target = this._pauseReturnMode === 'menu' ? 'menu' : 'playing';
      this.mode = target;
      this._showOverlay(target === 'menu' ? 'menu' : null);
      if (target === 'playing' && !this.touchMode) {
        try { this.hudCanvas.requestPointerLock?.(); } catch {}
      }
    }
  }

  openChallengesMenu() {
    if (this.mode !== 'paused' || this._pauseReturnMode === 'menu') return;
    this.mode = 'challenges';
    this._refreshChallengeHUD();
    this._showOverlay('challenges');
  }

  closeChallengesMenu() {
    if (this.mode !== 'challenges') return;
    this.mode = 'paused';
    this._refreshChallengeHUD();
    this._showOverlay('paused');
  }

  toggleArmory(forceState = null) {
    if (this.mode === 'menu' || this.mode === 'gameover' || this.mode === 'paused' || this.mode === 'challenges') return;
    const open = forceState !== null ? forceState : this.mode !== 'armory';
    if (open) {
      this.mode = 'armory';
      this.mouseDown = false;
      this.rightMouseDown = false;
      this.touchFiring = false;
      if (document.pointerLockElement) document.exitPointerLock?.();
      this._renderArmoryGrid();
      this._showOverlay('armory');
    } else {
      this.mode = 'playing';
      this._showOverlay(null);
      if (!this.touchMode) {
        try { this.hudCanvas.requestPointerLock?.(); } catch {}
      }
    }
  }

  _playNextRoundAnimation(waveNum, isBoss = false, bossSpec = null) {
    const el = document.getElementById('round-banner-anim');
    if (!el) return;
    const isSandy = Boolean(isBoss && bossSpec?.sandySharpHud);
    const isVoidMother = Boolean(isBoss && bossSpec?.id === 'mother_of_nothing');
    const titleEl = document.getElementById('round-anim-title');
    if (titleEl) {
      titleEl.textContent = `ROUND ${waveNum}`;
    }
    el.classList.toggle('boss-round', Boolean(isBoss));
    el.classList.toggle('sandy-boss', isSandy);
    el.classList.toggle('void-boss', isVoidMother);
    el.classList.remove('hidden');
    el.style.animation = 'none';
    const flare = el.querySelector('.round-anim-flare');
    if (flare) flare.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
    if (flare) flare.style.animation = '';
    this._roundAnimTimer = isVoidMother ? 4.6 : 2.55;
  }

  _startSoloWave(waveNum, opts = {}) {
    this.wave = waveNum;
    const pillEl = document.getElementById('intermission-pill');
    if (pillEl) {
      pillEl.classList.add('hidden');
      pillEl.classList.remove('urgent');
    }
    if (waveNum > 1) {
      if ((this.player.shockGrenades || 0) < SHOCK_GRENADE_START_COUNT) {
        this.player.shockGrenades = Math.min(SHOCK_GRENADE_START_COUNT, (this.player.shockGrenades || 0) + 1);
      }
      if (this.upgrades.cryo_grenade) {
        this.player.iceGrenades = Math.min(3, (this.player.iceGrenades || 0) + 1);
      }
      this._refreshHUD();
    }
    const bossType = getBossForWave(waveNum);
    const isBoss = Boolean(bossType);
    const bossSpec = bossType ? ALIEN_TYPES[bossType] : null;
    const isSoloBossRound = Boolean(bossSpec && bossSpec.soloRound);
    const spawnDeformedBugs = (!isSoloBossRound && waveNum >= DEFORMED_BUG_START_WAVE) ? DEFORMED_BUG_COUNT_PER_WAVE : 0;
    const totalEnemies = isSoloBossRound ? 1 : getWaveEnemyCount(waveNum);
    const preSpawnedCount = (isBoss ? 1 : 0) + spawnDeformedBugs;
    this.waveTotal = totalEnemies;
    this.isSoloBossRound = isSoloBossRound;
    this.waveRemaining = isSoloBossRound ? 0 : Math.max(0, totalEnemies - preSpawnedCount);
    this.waveSpawnTimer = opts.overlapped ? 0.45 : 0.9;
    this.waveDropsSpawned = 0;
    this.waveKills = 0;
    if (isSoloBossRound) {
      // Clear all other enemies so ONLY the solo boss remains
      this.aliens = [];
      this.overlapRemaining = 0;
      this.overlapWave = 0;
    }
    if (isBoss) {
      const boss = this._spawnSoloAlien(bossType);
      if (bossSpec && bossSpec.spawnWithMinions) {
        const { type: minionType, count: minionCount } = bossSpec.spawnWithMinions;
        for (let i = 0; i < minionCount; i++) {
          this._spawnSoloAlien(minionType, boss);
        }
      }
    }
    if (spawnDeformedBugs > 0) {
      for (let i = 0; i < spawnDeformedBugs; i++) {
        this._spawnSoloAlien('deformed_bug');
      }
    }
    this.audio.playWaveStart(isBoss, bossType === 'maul_unending', bossType);
    if (isBoss && bossType) {
      this.audio.playBattleVoice(`boss_${bossType}`);
    }
    this._playNextRoundAnimation(waveNum, isBoss, bossSpec);
    this._showMedal(
      isBoss ? `BOSS FIGHT — ROUND ${waveNum}: ${bossSpec.name}` : `ROUND ${waveNum}`,
      isBoss
        ? bossSpec.bossTitle
        : opts.overlapped
        ? '90% CLEARED — OVERLAPPING WAVE BREACHED THE ARENA!'
        : spawnDeformedBugs > 0
        ? 'WARNING: 2 PINCHERS (+15% HP) BREACHED THE ARENA!'
        : 'HOSTILE BREACH DETECTED — BUY WEAPONS ON WALLS OR ARMORY',
      isBoss ? (bossSpec?.sandySharpHud ? '#e8b954' : bossType === 'mother_of_nothing' ? '#d9ead3' : '#ff1744') : '#39ff14'
    );
  }

  _spawnSoloAlien(forcedType = null, origin = null, waveOverride = null) {
    const spawnWave = waveOverride != null ? waveOverride : this.wave;
    let type = forcedType;
    if (!type) {
      const r = Math.random();
      if (spawnWave >= 2 && r < 0.16) type = 'spitter';
      else if (spawnWave >= 2 && r < 0.30) type = 'mauler';
      else if (r < 0.54) type = 'crawler';
      else if (r < 0.76) type = 'wasp';
      else type = 'skitter';
    }
    const spec = ALIEN_TYPES[type];
    const scale = spec.boss ? (1 + Math.max(0, Math.floor(spawnWave / 10) - 1) * 0.18) : (1 + (spawnWave - 1) * 0.14);
    const speedBoost = getEnemySpeedMultiplier(spawnWave);
    const healthMult = spec.healthMult || 1.0;
    const hoverHeight = spec.hoverHeight || 0;
    const colRadius = spec.collisionRadius || spec.radius;
    let spawnX;
    let spawnZ;
    let spawnBaseY = 0;
    if (origin) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 2.0 + Math.random() * 7.5;
      spawnX = origin.x + Math.cos(ang) * dist;
      spawnZ = origin.z + Math.sin(ang) * dist;
      spawnBaseY = origin.y || 0;
    } else {
      // Spawn just outside the player's direct view cone inside the circular arena
      const spot = findSpawnOutsidePlayerView([this.player], colRadius, { isBoss: Boolean(spec.boss) });
      spawnX = spot.x;
      spawnZ = spot.z;
      spawnBaseY = spot.y || 0;
    }
    const resolved = resolveHorizontalCollision(spawnX, spawnBaseY, spawnZ, colRadius, 0.75);
    const spawnY = spec.flying
      ? spawnBaseY + hoverHeight
      : getFloorHeightAt(resolved.x, spawnBaseY, resolved.z, colRadius);
    const revealDuration = spec.slowRevealDuration || 0;
    const alien = {
      id: 'solo_' + this.nextAlienId++,
      wave: spawnWave,
      type,
      name: spec.name,
      bossTitle: spec.bossTitle || '',
      widthRatio: spec.widthRatio || 0.86,
      flying: Boolean(spec.flying),
      crawler: Boolean(spec.crawler),
      hoverHeight,
      hopVel: 0,
      hopCooldown: 1 + Math.random() * 1.5,
      x: resolved.x,
      y: spawnY,
      z: resolved.z,
      hp: Math.round(spec.hp * scale * healthMult),
      maxHp: Math.round(spec.hp * scale * healthMult),
      speed: spec.speed * (1 + Math.min(0.4, (spawnWave - 1) * 0.025)) * speedBoost,
      damage: spec.damage,
      poisonDamage: spec.poisonDamage || spec.damage,
      attackRange: spec.attackRange,
      meleeRange: spec.meleeRange || 0,
      attackCooldown: spec.attackCooldown,
      attackTimer: 0.6,
      attackAnim: 0,
      lungeInterval: spec.lungeInterval || 0,
      lungeDuration: spec.lungeDuration || 0.68,
      lungeTimer: 0,
      lungeCooldown: spec.lungeInterval || (1.4 + Math.random() * 2.2),
      revealTimer: revealDuration,
      revealDuration,
      summonCooldown: 5.0,
      burstCount: spec.burstCount || 1,
      summonsMites: Boolean(spec.summonsMites),
      hitFlash: 0,
      frozenTimer: 0,
      radius: spec.radius,
      collisionRadius: colRadius,
      height: spec.height,
      headRatio: spec.headRatio,
      score: spec.score,
      ichorColor: spec.ichorColor,
      boss: Boolean(spec.boss),
      ranged: Boolean(spec.ranged),
      animOffset: Math.random() * 10,
    };
    this.aliens.push(alien);
    return alien;
  }

  _checkDownArrowDoubleTap() {
    if (!this.upgrades.double_dash) return false;
    const now = performance.now();
    const p = this.player;
    const elapsed = now - (p.lastDownTapAt || 0);
    if (elapsed > 0 && elapsed <= DOUBLE_TAP_WINDOW_MS) {
      p.lastDownTapAt = 0;
      return this._performDoubleDash();
    }
    p.lastDownTapAt = now;
    return false;
  }

  _performDoubleDash() {
    const p = this.player;
    if (!this.upgrades.double_dash) return false;
    if ((p.dashCharges || 0) <= 0 || p.dashing > 0.06) return false;

    // Determine dash direction from movement input, or forward along camera yaw
    let fwd = this.touchMoveY;
    let strafe = this.touchMoveX;
    if (this.keys['KeyW']) fwd += 1;
    if (this.keys['KeyS']) fwd -= 1;
    if (this.keys['KeyD']) strafe += 1;
    if (this.keys['KeyA']) strafe -= 1;

    const sinY = Math.sin(p.yaw);
    const cosY = Math.cos(p.yaw);
    let dirX = -sinY * fwd + cosY * strafe;
    let dirZ = -cosY * fwd - sinY * strafe;
    const len = Math.hypot(dirX, dirZ);
    if (len > 0.1) {
      dirX /= len;
      dirZ /= len;
    } else {
      dirX = -sinY;
      dirZ = -cosY;
    }

    p.dashCharges = Math.max(0, (p.dashCharges || 0) - 1);
    if (p.dashRechargeTimer <= 0) {
      p.dashRechargeTimer = DOUBLE_DASH_COOLDOWN;
    }
    p.dashDirX = dirX;
    p.dashDirZ = dirZ;
    p.dashing = DOUBLE_DASH_DURATION;
    p.dashAnim = 0.44;
    p.dashCombo = (p.dashMaxCharges || DOUBLE_DASH_CHARGES) - p.dashCharges;
    p.dashTiltDir = strafe < -0.1 ? -1 : strafe > 0.1 ? 1 : (p.dashCombo % 2 === 1 ? 1 : -1);
    p.crouching = false;
    p.sliding = 0;

    // Instant kinetic impulse + micro screen shake + whoosh SFX
    const staminMult = this.upgrades.stamin_up ? 1.15 : 1.0;
    p.vx = dirX * DOUBLE_DASH_SPEED * staminMult;
    p.vz = dirZ * DOUBLE_DASH_SPEED * staminMult;
    this.screenShake = Math.max(this.screenShake, 0.28);
    this.audio.playDashWhoosh(p.dashCombo >= 2);
    return true;
  }

  _performJump() {
    const p = this.player;
    if (p.grounded) {
      p.vy = NORMAL_JUMP_VELOCITY;
      p.grounded = false;
      p.doubleJumpUsed = false;
      p.sliding = 0;
      this.audio.playJump();
      return true;
    }
    if (this.upgrades.double_jump && !p.doubleJumpUsed) {
      // Double Jump: launches at DOUBLE_JUMP_VELOCITY (2x normal jump height) with reddish-purple aura burst!
      p.vy = DOUBLE_JUMP_VELOCITY;
      p.doubleJumpUsed = true;
      p.doubleJumpAnim = DOUBLE_JUMP_AURA_DURATION;
      p.sliding = 0;
      p.crouching = false;
      this.screenShake = Math.max(this.screenShake, 0.22);
      this.renderer.setDynamicLight(p.x, p.y + 0.85, p.z, [0.76, 0.12, 0.46], 11.0);
      this.renderer.spawnSparks(p.x, p.y + 0.22, p.z, [0.64, 0.12, 0.58], 14);
      this.renderer.spawnSparks(p.x, p.y + 0.36, p.z, [0.88, 0.14, 0.32], 10);
      this.audio.playDoubleJump();
      return true;
    }
    return false;
  }

  _triggerCrouchOrSlide() {
    const spd = Math.hypot(this.player.vx, this.player.vz);
    if (this.player.grounded && this.sprinting && spd > 5.0 && this.player.sliding <= 0) {
      const dur = this.upgrades.stamin_up ? 0.68 : 0.48;
      this.player.sliding = dur;
      this.player.slideDirX = this.player.vx / spd;
      this.player.slideDirZ = this.player.vz / spd;
      this.audio.playSlide();
    } else {
      this.player.crouching = true;
    }
  }

  switchWeapon(id) {
    if (!WEAPONS[id] || !this.unlockedWeapons[id] || this.weaponId === id) return;
    this.weaponId = id;
    this.reloading = false;
    this.fireTimer = 0.14;
    this.audio.playWeaponEquip(id);
    this._refreshHUD();
  }

  startReload() {
    if (this.reloading) return;
    const wep = WEAPONS[this.weaponId];
    const slot = this.ammo[this.weaponId];
    const maxMag = this._getWeaponMagSize(this.weaponId);
    if (slot.mag >= maxMag || slot.reserve <= 0) return;

    this.reloading = true;
    this.reloadMidPlayed = false;
    const speedMult = this.upgrades.sleight_hand ? 0.48 : 1.0;
    this.reloadDuration = wep.reloadTime * speedMult;
    this.reloadTimer = this.reloadDuration;
    this.audio.playReload('start', this.weaponId);

    const underFire = this.aliens.some(
      (a) => a.hp > 0 && Math.hypot(a.x - this.player.x, a.z - this.player.z) < 9.5
    );
    if (underFire) {
      this.audio.playBattleVoice('reload_under_fire');
    }
  }

  _getWeaponMagSize(wId) {
    const wep = WEAPONS[wId];
    const oc = this.weaponOverclock[wId] || 0;
    return Math.round(wep.magSize * (1 + oc * 0.35));
  }

  _refillWeaponMag(wId) {
    const maxMag = this._getWeaponMagSize(wId);
    this.ammo[wId].mag = maxMag;
    this.ammo[wId].reserve = Math.max(this.ammo[wId].reserve, maxMag * 5);
  }

  _refillAllAmmo() {
    for (const id of WEAPON_ORDER) {
      const maxMag = this._getWeaponMagSize(id);
      this.ammo[id].mag = maxMag;
      this.ammo[id].reserve = Math.max(WEAPONS[id].maxReserve, maxMag * 5);
    }
    this.player.grenades = Math.max(3, this.player.grenades || 0);
    this.player.shockGrenades = Math.max(SHOCK_GRENADE_PACK_COUNT, this.player.shockGrenades || 0);
    if (this.upgrades.cryo_grenade) {
      this.player.iceGrenades = Math.max(3, this.player.iceGrenades || 0);
    }
    this.reloading = false;
  }

  _recordPointsSpent(amount) {
    const spent = Math.max(0, Number(amount) || 0);
    if (spent <= 0) return;
    this.player.pointsSpent = (this.player.pointsSpent || 0) + spent;
  }

  _awardPoints(pts, dropPos = null) {
    const gain = Math.max(0, Number(pts) || 0);
    if (gain <= 0) return;
    this.player.score += gain;
    this.player.totalScore += gain;
    this.player.pointsEarned = (this.player.pointsEarned || 0) + gain;

    const nextMilestone = ((this._megaPowerupsSpawned || 0) + 1) * MEGA_POWERUP_POINTS;
    if (!this.isMultiplayer && this.player.pointsEarned >= nextMilestone) {
      this._megaPowerupsSpawned = (this._megaPowerupsSpawned || 0) + 1;
      let sx;
      let sy;
      let sz;
      if (dropPos && Number.isFinite(dropPos.x) && Number.isFinite(dropPos.z)) {
        sx = dropPos.x;
        sy = Math.max(0, dropPos.y || 0);
        sz = dropPos.z;
      } else {
        const fwdX = -Math.sin(this.player.yaw);
        const fwdZ = -Math.cos(this.player.yaw);
        const res = resolveHorizontalCollision(
          this.player.x + fwdX * 4.5,
          this.player.y,
          this.player.z + fwdZ * 4.5,
          0.6
        );
        sx = res.x;
        sz = res.z;
        sy = getFloorHeightAt(sx, this.player.y, sz, 0.5);
      }
      this.spawnMegaPowerup(sx, sy, sz);
    }
  }

  spawnMegaPowerup(x, y, z) {
    this.pickups.push({
      kind: 'mega_wipe',
      x,
      y: Math.max(0, y),
      z,
      life: 45.0,
      phase: Math.random() * Math.PI * 2,
    });
    this.audio.playMaxAmmoDrop();
    this._showMedal(
      'DISMEMBER SPAWNED!',
      `${MEGA_POWERUP_POINTS.toLocaleString()} PTS OBTAINED · GRAB TO DISMEMBER ALL ENEMIES IN ROUND!`,
      '#ff8c00'
    );
    this._pushKillFeed('DISMEMBER SPAWNED — WALK OVER TO DISMEMBER THE ENTIRE ROUND!', '#ff8c00');
  }

  spawnPowerupDrop(x, y, z, forcedKind = null) {
    let kind = forcedKind;
    if (!kind) {
      const hpRatio = this.player.hp / Math.max(1, this.player.maxHp);
      const activeSlot = this.ammo[this.weaponId];
      const lowAmmo = activeSlot && activeSlot.reserve <= WEAPONS[this.weaponId].maxReserve * 0.55;
      const r = Math.random();
      if (hpRatio < 0.65 && r < POWERUP_DROP_CONFIG.lowStatBias) kind = 'max_health';
      else if (lowAmmo && r < POWERUP_DROP_CONFIG.lowStatBias) kind = 'max_ammo';
      else {
        const pool = POWERUP_DROP_CONFIG.pool;
        kind = pool[Math.floor(Math.random() * pool.length)];
        // Decreased nuke drop/popup frequency by 10%
        const nukeMult = POWERUP_DROP_CONFIG.nukeFrequencyMultiplier ?? 0.9;
        if (kind === 'nuke' && Math.random() >= nukeMult) {
          kind = Math.random() < 0.5 ? 'max_ammo' : 'max_health';
        }
      }
    }
    if (this.pickups.length >= POWERUP_DROP_CONFIG.maxActivePickups) {
      const evictIdx = this.pickups.findIndex((p) => p.kind !== 'mega_wipe');
      if (evictIdx >= 0) this.pickups.splice(evictIdx, 1);
    }
    this.pickups.push({
      kind,
      x,
      y: Math.max(0, y),
      z,
      life: kind === 'mega_wipe' ? 45.0 : 26.0,
      phase: Math.random() * Math.PI * 2,
    });
    this.waveDropsSpawned = (this.waveDropsSpawned || 0) + 1;
    this.killsSinceAmmoDrop = 0;
    this.audio.playMaxAmmoDrop();
    const msg = kind === 'max_health'
      ? '+ MAX HEALTH DROPPED — WALK OVER TO HEAL!'
      : kind === 'nuke'
      ? '☢ NUKE BOMB DROPPED — WALK OVER TO DETONATE!'
      : kind === 'mega_wipe'
      ? 'DISMEMBER SPAWNED — WALK OVER TO DISMEMBER THE ENTIRE ROUND!'
      : 'MAX AMMO CRATE DROPPED — WALK OVER TO COLLECT!';
    const col = kind === 'max_health' ? '#22c55e' : kind === 'nuke' ? '#f97316' : kind === 'mega_wipe' ? '#ff8c00' : '#eab308';
    this._pushKillFeed(msg, col);
  }

  spawnMaxAmmoDrop(x, y, z) {
    this.spawnPowerupDrop(x, y, z, 'max_ammo');
  }

  // Drop unique 3D Boss Trophy + bouncing fountain of 3D Gold Coins + bag-of-coins SFX when ANY boss is defeated
  spawnBossDefeatDrops(bossType, x, y, z) {
    const trophySpec = getBossTrophy(bossType) || BOSS_TROPHIES.mother_of_nothing;
    const baseY = Math.max(0, Number(y) || 0);

    // 1. Spawn the unique 3D Boss Trophy slightly offset from powerups so it sits cleanly in view
    const offsetAng = Math.random() * Math.PI * 2;
    const safeT = resolveHorizontalCollision(x + Math.cos(offsetAng) * 1.15, baseY, z + Math.sin(offsetAng) * 1.15, 0.45);
    const floorT = getFloorHeightAt(safeT.x, baseY + 0.5, safeT.z, 0.45);
    this.trophies.push({
      id: trophySpec.id,
      bossId: trophySpec.bossId,
      name: trophySpec.name,
      shortName: trophySpec.shortName,
      desc: trophySpec.desc,
      meshKey: trophySpec.meshKey,
      color: trophySpec.color,
      glowColor: trophySpec.glowColor,
      bonusPoints: trophySpec.bonusPoints || 350,
      x: safeT.x,
      y: Math.max(floorT, baseY) + 0.45,
      z: safeT.z,
      vx: Math.cos(offsetAng) * 1.35,
      vy: 5.2,
      vz: Math.sin(offsetAng) * 1.35,
      grounded: false,
      bounces: 0,
      life: 180.0,
      phase: Math.random() * Math.PI * 2,
      spin: Math.random() * Math.PI * 2,
      tilt: 0.22,
    });
    if (this.renderer) {
      this.renderer.spawnSparks(safeT.x, floorT + 0.65, safeT.z, trophySpec.glowColor || [1.0, 0.85, 0.3], 22);
    }

    // 2. Erupt a generous fountain shower of spinning 3D Gold Coins + play heavy bag-of-coins spill SFX!
    const coinCount = trophySpec.coinCount || BOSS_COIN_CONFIG.defaultCount;
    const coinVal = trophySpec.coinValue || BOSS_COIN_CONFIG.coinValue;
    for (let i = 0; i < coinCount; i++) {
      const ang = (i / coinCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.42;
      const spd = 2.0 + Math.random() * 4.8;
      const safeC = resolveHorizontalCollision(x + Math.cos(ang) * 0.45, baseY, z + Math.sin(ang) * 0.45, 0.24);
      const floorC = getFloorHeightAt(safeC.x, baseY + 0.5, safeC.z, 0.24);
      this.coins.push({
        x: safeC.x,
        y: Math.max(floorC, baseY) + 0.55 + Math.random() * 0.45,
        z: safeC.z,
        vx: Math.cos(ang) * spd,
        vy: 4.4 + Math.random() * 4.2,
        vz: Math.sin(ang) * spd,
        value: coinVal,
        age: 0,
        life: BOSS_COIN_CONFIG.life,
        grounded: false,
        bounces: 0,
        phase: Math.random() * Math.PI * 2,
        spin: Math.random() * Math.PI * 2,
        spinSpeed: 5.0 + Math.random() * 6.0,
        tumble: (Math.random() - 0.5) * 1.1,
        scale: 0.92 + Math.random() * 0.22,
      });
    }
    if (this.renderer) {
      this.renderer.spawnSparks(x, baseY + 1.1, z, [1.0, 0.82, 0.20], 26);
    }
    this.audio.playCoinBagDrop();
  }

  collectBossTrophy(tr) {
    if (!tr) return;
    this.audio.playTrophyPickup();
    const bonus = tr.bonusPoints || 350;
    this._awardPoints(bonus, { x: tr.x, y: tr.y, z: tr.z });

    const existing = this.collectedTrophies.find((item) => item.id === tr.id);
    if (existing) {
      existing.count = (existing.count || 1) + 1;
    } else {
      this.collectedTrophies.push({
        id: tr.id,
        bossId: tr.bossId,
        name: tr.name,
        shortName: tr.shortName,
        meshKey: tr.meshKey,
        color: tr.color,
        count: 1,
      });
    }

    if (this.renderer) {
      this.renderer.spawnSparks(tr.x, tr.y + 0.5, tr.z, tr.glowColor || [1.0, 0.85, 0.25], 28);
    }
    this._showPowerupBanner('BOSS TROPHY CLAIMED', tr.name, `${tr.desc} · +${bonus} PTS`, tr.color || '#ffd54f');
    this._showMedal(`🏆 ${tr.name}`, `BOSS TROPHY CLAIMED · +${bonus} PTS`, tr.color || '#ffd54f');
    this.scorePopups.push({
      pointsText: `+${bonus} 🏆`,
      label: tr.name,
      color: tr.color || '#ffd54f',
      life: 2.2,
      maxLife: 2.2,
      offsetX: 0,
      offsetY: 0,
      rightSide: true,
    });
    this._refreshHUD();
  }

  _getTrophySvg(meshKey) {
    const s = 'viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
    switch (meshKey) {
      case 'fangtooth':
        return `<svg ${s}><path d="M7 20C7.5 13.5 10.5 7.5 17.5 3.5C15.5 9.5 14 14.5 12 20L9.5 18.2Z" fill="currentColor" fill-opacity="0.28"/></svg>`;
      case 'red_eyeball':
        return `<svg ${s}><circle cx="12" cy="12" r="8" fill="currentColor" fill-opacity="0.26"/><circle cx="12" cy="12" r="3.4" fill="currentColor"/><circle cx="13.2" cy="10.6" r="1" fill="#ffffff" stroke="none"/></svg>`;
      case 'stinger':
        return `<svg ${s}><path d="M6 19C6 12 11 7 18.5 5C16.5 9.5 13.5 13 11 17.5"/><circle cx="8" cy="17.5" r="2.8" fill="currentColor" fill-opacity="0.32"/></svg>`;
      case 'acid_core':
        return `<svg ${s}><polygon points="12 3 19 9 16 20 8 20 5 9" fill="currentColor" fill-opacity="0.28"/></svg>`;
      case 'scythe_claw':
        return `<svg ${s}><path d="M6 20C7 11 12 5 20 4C16 8.5 13.5 13 12 20Z" fill="currentColor" fill-opacity="0.28"/></svg>`;
      case 'molten_horn':
        return `<svg ${s}><path d="M6 20C6 12 11 7 19 4C15.5 10 14 15 13 20Z" fill="currentColor" fill-opacity="0.28"/></svg>`;
      case 'void_skull':
        return `<svg ${s}><circle cx="12" cy="11" r="6.5" fill="currentColor" fill-opacity="0.22"/><circle cx="9.6" cy="11" r="1.2" fill="currentColor"/><circle cx="14.4" cy="11" r="1.2" fill="currentColor"/><circle cx="12" cy="8.2" r="1" fill="currentColor"/></svg>`;
      case 'maul_mandible':
        return `<svg ${s}><path d="M6 19C5 12 7 7 11 4"/><path d="M18 19C19 12 17 7 13 4"/><line x1="6" y1="18" x2="18" y2="18"/></svg>`;
      default:
        return `<svg ${s}><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/></svg>`;
    }
  }

  _showPowerupBanner(kicker, title, sub, accentColor = '#eab308') {
    this.powerupBurnDuration = 2.8;
    this.maxAmmoPopupTimer = this.powerupBurnDuration;
    this.powerupBurnAccent = accentColor;
    const el = document.getElementById('max-ammo-popup');
    if (el) {
      const k = el.querySelector('.max-ammo-kicker');
      const t = el.querySelector('.max-ammo-title');
      const s = el.querySelector('.max-ammo-sub');
      if (k) { k.textContent = kicker; k.style.color = accentColor; }
      if (t) t.textContent = title;
      if (s) { s.textContent = sub; s.style.color = accentColor; }
      el.style.borderColor = '#ff7b14';
      el.classList.remove('hidden');
      el.style.animation = 'none';
      void el.offsetWidth;
      el.style.animation = '';
    }
  }

  _autoCollectRoundEndDrops() {
    if (!this.pickups || this.pickups.length === 0) return 0;
    const toCollect = [...this.pickups];
    this.pickups = [];
    // Claim restorative drops first, then offensive powerups (nuke / mega_wipe) before next wave spawns
    const priority = { max_health: 0, max_ammo: 1, nuke: 2, mega_wipe: 3 };
    toCollect.sort((a, b) => (priority[a.kind] ?? 9) - (priority[b.kind] ?? 9));
    let collected = 0;
    for (const pk of toCollect) {
      if (this.renderer) {
        const sparkCol = pk.kind === 'max_health'
          ? [0.18, 0.95, 0.42]
          : pk.kind === 'nuke'
          ? [1.0, 0.58, 0.12]
          : pk.kind === 'mega_wipe'
          ? [1.0, 0.32, 0.08]
          : [1.0, 0.86, 0.25];
        this.renderer.spawnSparks(pk.x, (pk.y || 0) + 0.65, pk.z, sparkCol, 16);
      }
      this.triggerPowerupPickup(pk.kind, { autoCollected: true });
      collected += 1;
    }
    if (collected > 0) {
      this._pushKillFeed(
        `ROUND END AUTO-COLLECT: ${collected} POWERUP${collected > 1 ? 'S' : ''} CLAIMED!`,
        '#38bdf8'
      );
    }
    return collected;
  }

  triggerPowerupPickup(kind, opts = {}) {
    const kickerPrefix = opts.autoCollected ? 'ROUND END AUTO-COLLECT' : 'SUPPLY DROP ACQUIRED';
    if (kind === 'max_health') {
      this.player.hp = this.player.maxHp;
      this.audio.playMaxHealthPickup();
      this.audio.playBattleVoice('pickup_health');
      this.healthFlash = 1.0;
      this._showPowerupBanner(kickerPrefix, 'MAX HEALTH!', '100% HEALTH FULLY RESTORED', '#22c55e');
      this.scorePopups.push({
        pointsText: 'MAX HEALTH!',
        label: opts.autoCollected ? 'AUTO-COLLECTED' : 'HEALTH RESTORED',
        color: '#22c55e',
        life: 1.8,
        maxLife: 1.8,
        offsetX: 0,
        offsetY: 0,
        rightSide: true,
      });
      this._pushKillFeed('+ MAX HEALTH! FULL HP RESTORED', '#22c55e');
      this._refreshHUD();
      return;
    }

    if (kind === 'mega_wipe') {
      this.audio.playNukeExplosion();
      this.audio.playBattleVoice('pickup_mega');
      this.nukeFlash = 0.85;
      this.dismemberTimer = 6.0;
      this.dismemberSeed = Math.floor(Math.random() * 100000) + 1;
      this.screenShake = 1.25;
      this.renderer.setDynamicLight(this.player.x, 6.5, this.player.z, [1.0, 0.08, 0.14], 28.0);
      this._showPowerupBanner(opts.autoCollected ? 'ROUND END AUTO-COLLECT' : 'DISMEMBER ACTIVATED', 'DISMEMBER!', 'ALL ENEMIES TORN APART IN BLOOD!', '#ff8c00');
      this.scorePopups.push({
        pointsText: 'DISMEMBER!',
        label: 'ENTIRE ROUND DISMEMBERED',
        color: '#ff8c00',
        life: 2.5,
        maxLife: 2.5,
        offsetX: 0,
        offsetY: 0,
        rightSide: true,
      });

      // Obliterate every active enemy on the map AND splatter massive 3D blood bursts everywhere!
      const doomed = [...this.aliens];
      const unspawnedLeft = Math.max(0, this.waveRemaining || 0);
      let screamCount = 0;
      for (const a of doomed) {
        this.renderer.spawnExplosion(a.x, a.y + a.height * 0.5, a.z, [0.95, 0.08, 0.15]);
        this.renderer.spawnBloodBurst(a.x, a.y + a.height * 0.5, a.z, 54, true, '#ff0022');
        this.renderer.addBloodDecal(a.x, a.y + 0.012, a.z, [0, 1, 0], 3.8, false);
        if (screamCount < 4) {
          this.audio.playAlienSound(a.type, 'death');
          screamCount++;
        }
        if (a.boss) {
          this.spawnBossDefeatDrops(a.type, a.x, a.y, a.z);
          if (a.type === 'hollow_celestial' || a.type === 'mother_of_nothing') {
            this.audio.stopBossMusic();
          }
        }
        if (a.wave === undefined || a.wave === this.wave) {
          this.waveKills = (this.waveKills || 0) + 1;
        }
        this.player.kills += 1;
        this._advanceChallenge('kills', 1);
        if (a.type === 'wasp') this._advanceChallenge('wasp_kills', 1);
      }
      // Also splatter blood bursts in a ring around the player so the arena erupts in gore even if few enemies were close
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        const bx = this.player.x + Math.cos(ang) * 4.5;
        const bz = this.player.z + Math.sin(ang) * 4.5;
        this.renderer.spawnBloodBurst(bx, this.player.y + 1.4, bz, 32, true, '#dc0020');
        this.renderer.addBloodDecal(bx, this.player.y + 0.015, bz, [0, 1, 0], 3.1, false);
      }
      if (unspawnedLeft > 0) {
        this.player.kills += unspawnedLeft;
        this.waveKills = (this.waveKills || 0) + unspawnedLeft;
        this._advanceChallenge('kills', unspawnedLeft);
      }
      this._checkGoldMilestone();
      this.aliens = [];
      this.waveRemaining = 0;
      this.overlapRemaining = 0;
      this._pushKillFeed('DISMEMBER! ALL ENEMIES IN THE ROUND TORN TO SHREDS!', '#ff8c00');
      this._refreshHUD();
      return;
    }

    if (kind === 'nuke') {
      this.audio.playNukeExplosion();
      this.audio.playBattleVoice('pickup_nuke');
      this.nukeFlash = 1.0;
      this.screenShake = 0.95;
      this.renderer.setDynamicLight(this.player.x, 6.0, this.player.z, [1.0, 0.85, 0.3], 22.0);
      this._showPowerupBanner(opts.autoCollected ? 'ROUND END AUTO-COLLECT' : 'TACTICAL NUKE DETONATED', 'NUKE!', 'ALL HOSTILES VAPORIZED • +400 BONUS', '#f97316');
      this._awardPoints(400);
      this.scorePopups.push({
        pointsText: '+400 NUKE!',
        label: 'HOSTILES ELIMINATED',
        color: '#f97316',
        life: 2.2,
        maxLife: 2.2,
        offsetX: 0,
        offsetY: 0,
        rightSide: true,
      });

      // Obliterate every active enemy on the map with explosions, blood & screams
      const doomed = [...this.aliens];
      let screamCount = 0;
      for (const a of doomed) {
        this.renderer.spawnExplosion(a.x, a.y + a.height * 0.5, a.z, [1.0, 0.52, 0.08]);
        this.renderer.spawnBloodBurst(a.x, a.y + a.height * 0.5, a.z, 32, true, a.ichorColor);
        this.renderer.addBloodDecal(a.x, a.y + 0.012, a.z, [0, 1, 0], 2.8, false);
        if (screamCount < 4) {
          this.audio.playAlienSound(a.type, 'death');
          screamCount++;
        }
        if (a.boss) {
          this.spawnBossDefeatDrops(a.type, a.x, a.y, a.z);
          if (a.type === 'hollow_celestial' || a.type === 'mother_of_nothing') {
            this.audio.stopBossMusic();
          }
        }
        if (a.wave === undefined || a.wave === this.wave) {
          this.waveKills = (this.waveKills || 0) + 1;
        }
        this.player.kills += 1;
        this._advanceChallenge('kills', 1);
        if (a.type === 'wasp') this._advanceChallenge('wasp_kills', 1);
      }
      this._checkGoldMilestone();
      this.aliens = [];
      this._pushKillFeed('☢ NUKE DETONATED! ALL HOSTILES VAPORIZED (+400)', '#f97316');
      this._refreshHUD();
      return;
    }

    this.triggerMaxAmmoPopup(kickerPrefix);
  }

  triggerMaxAmmoPopup(kicker = 'SUPPLY DROP ACQUIRED') {
    this._refillAllAmmo();
    this.audio.playMaxAmmoPickup();
    this.audio.playBattleVoice('pickup_ammo');
    this.maxAmmoFlash = 1.0;
    this._showPowerupBanner(kicker, 'MAX AMMO!', 'ALL WEAPONS & GRENADES RESTOCKED', '#ffd54f');
    this.scorePopups.push({
      pointsText: 'MAX AMMO!',
      label: 'ALL WEAPONS & GRENADES RESTOCKED',
      color: '#ffd54f',
      life: 1.8,
      maxLife: 1.8,
      offsetX: 0,
      offsetY: 0,
      rightSide: true,
    });
    this._pushKillFeed('✦ MAX AMMO! ALL WEAPONS & GRENADES REFILLED', '#ffd54f');
    this._refreshHUD();
  }

  tryFire() {
    if (this.mode !== 'playing' || this.reloading || this.fireTimer > 0) return;
    const wep = WEAPONS[this.weaponId];
    const slot = this.ammo[this.weaponId];
    if (slot.mag <= 0) {
      if (slot.reserve > 0) {
        this.startReload();
      } else if (this.dryFireTimer <= 0) {
        this.dryFireTimer = 0.36;
        this.audio.playDryFire(this.weaponId);
        this.audio.playBattleVoice('ammo_dry');
        // Auto-switch to another unlocked gun that still has ammo if available
        const alt = WEAPON_ORDER.find((id) => id !== this.weaponId && this.unlockedWeapons[id] && (this.ammo[id].mag > 0 || this.ammo[id].reserve > 0));
        if (alt) {
          this.switchWeapon(alt);
        } else {
          this._pushKillFeed('OUT OF AMMO! GRAB A MAX AMMO DROP OR VISIT ARMORY [B]', '#ff5252');
        }
      }
      return;
    }

    slot.mag -= 1;
    if (wep.akimbo) {
      this.akimboSide = this.akimboSide ? 0 : 1;
    }
    const oc = this.weaponOverclock[this.weaponId] || 0;
    const rateMult = (1 + oc * 0.15) * (this.upgrades.double_tap ? 1.3 : 1.0);
    this.fireTimer = wep.fireRate / rateMult;

    this.recoilKick = Math.min(1, this.recoilKick + wep.recoilKick);
    this.player.pitch = Math.min(1.28, this.player.pitch + wep.recoilPitch * (1 - this.adsBlend * 0.35));
    this.muzzleFlash = 1.0;
    this.screenShake = Math.max(this.screenShake, wep.recoilKick * 0.14);

    this.audio.playWeaponFire(this.weaponId, oc, {
      magLeft: slot.mag,
      magSize: this._getWeaponMagSize(this.weaponId),
      akimboSide: this.akimboSide,
    });
    this.renderer.ejectShell(oc > 0 ? '#ff6d00' : '#d4a64a');

    const flashCol = oc > 0 ? [1.0, 0.38, 0.16] : [1.0, 0.70, 0.27];
    const flashIntensity = this.weaponId === 'deagle_akimbo' ? 5.98 * 1.5 : 5.98;
    this.renderer.setDynamicLight(this.camera.x, this.camera.y, this.camera.z, flashCol, flashIntensity);

    const spreadBase = this.adsBlend > 0.4 ? wep.spreadAds : wep.spreadHip;
    const spread = spreadBase * (this.upgrades.deadshot ? 0.55 : 1.0);
    this.currentSpread = Math.min(0.12, spread + this.recoilKick * 0.04);

    if (wep.explosive) {
      const cp = Math.cos(this.camera.pitch);
      const dx = -Math.sin(this.camera.yaw) * cp;
      const dy = Math.sin(this.camera.pitch);
      const dz = -Math.cos(this.camera.yaw) * cp;
      const rightX = Math.cos(this.camera.yaw);
      const rightZ = -Math.sin(this.camera.yaw);
      const spd = wep.projectileSpeed || 36;
      this.projectiles.push({
        kind: 'rpg_rocket',
        x: this.camera.x + rightX * (0.18 * (1 - this.adsBlend)) + dx * 0.75,
        y: this.camera.y - 0.12 + dy * 0.75,
        z: this.camera.z + rightZ * (0.18 * (1 - this.adsBlend)) + dz * 0.75,
        vx: dx * spd,
        vy: dy * spd,
        vz: dz * spd,
        life: 3.2,
        damage: Math.round(wep.damage * (1 + oc * 0.45) * (this.upgrades.double_tap ? 1.2 : 1.0)),
        blastRadius: wep.blastRadius || 8.5,
      });
      this.screenShake = Math.max(this.screenShake, 0.34);
    } else {
      const netHits = [];
      for (let p = 0; p < wep.pellets; p++) {
        const hitInfo = this._castBulletRay(wep, spread, oc, flashCol);
        if (hitInfo) netHits.push(hitInfo);
      }

      if (this.isMultiplayer && netHits.length > 0) {
        this.net.sendShoot(this.weaponId, netHits);
      }
    }

    // Immediate automatic reload when final round of magazine is fired
    if (slot.mag <= 0 && slot.reserve > 0) {
      this.startReload();
    }
    this._refreshHUD();
  }

  _castBulletRay(wep, spread, oc, tracerCol) {
    const yaw = this.camera.yaw + (Math.random() - 0.5) * spread * 2;
    const pitch = this.camera.pitch + (Math.random() - 0.5) * spread * 2;
    const cp = Math.cos(pitch);
    const dx = -Math.sin(yaw) * cp;
    const dy = Math.sin(pitch);
    const dz = -Math.cos(yaw) * cp;

    const ox = this.camera.x;
    const oy = this.camera.y;
    const oz = this.camera.z;

    const wallHit = raycastMap(ox, oy, oz, dx, dy, dz, wep.range);
    let maxDist = wallHit.dist;

    // Check intersections against aliens (cylinder + elevated headshot zone!)
    const hitTargets = [];
    for (const a of this.aliens) {
      if (a.hp <= 0) continue;
      const hit = this._intersectRayCylinder(ox, oy, oz, dx, dy, dz, a.x, a.y, a.z, a.radius * (a.flying || a.crawler ? 1.5 : 1.15), a.height, maxDist);
      if (hit) {
        const localY = hit.y - a.y;
        const headshot = localY >= a.height * (a.headRatio || 0.68);
        hitTargets.push({ kind: 'alien', entity: a, dist: hit.dist, x: hit.x, y: hit.y, z: hit.z, headshot });
      }
    }

    // In Versus PvP multiplayer, also allow hitting enemy-team players
    if (this.isMultiplayer && this.mpMode === MODES.VERSUS) {
      for (const rp of this.remotePlayers) {
        if (!rp.alive || rp.team === this.playerTeam) continue;
        const hit = this._intersectRayCylinder(ox, oy, oz, dx, dy, dz, rp.x, rp.y, rp.z, 0.58, 1.8, maxDist);
        if (hit) {
          const headshot = (hit.y - rp.y) >= 1.25;
          hitTargets.push({ kind: 'player', entity: rp, dist: hit.dist, x: hit.x, y: hit.y, z: hit.z, headshot });
        }
      }
    }

    hitTargets.sort((a, b) => a.dist - b.dist);
    const hitsToProcess = wep.piercing ? hitTargets : hitTargets.slice(0, 1);

    // Compute barrel origin slightly down-right from camera for juicy visible tracers
    const rightX = Math.cos(this.camera.yaw);
    const rightZ = -Math.sin(this.camera.yaw);
    const bx = ox + rightX * (0.24 * (1 - this.adsBlend)) + dx * 0.6;
    const by = oy - 0.16 + dy * 0.6;
    const bz = oz + rightZ * (0.24 * (1 - this.adsBlend)) + dz * 0.6;

    if (hitsToProcess.length > 0) {
      const last = hitsToProcess[hitsToProcess.length - 1];
      this.renderer.addTracer(bx, by, bz, last.x, last.y, last.z, tracerCol);

      let firstNetHit = null;
      for (const ht of hitsToProcess) {
        if (this.isMultiplayer) {
          firstNetHit = {
            targetKind: ht.kind,
            targetId: ht.entity.id,
            headshot: ht.headshot,
            hx: ht.x, hy: ht.y, hz: ht.z,
          };
          ht.entity.hitFlash = 1.0;
          this.renderer.spawnBloodBurst(ht.x, ht.y, ht.z, ht.headshot ? 20 : 12, ht.headshot, ht.entity.ichorColor);
        } else {
          this._applySoloAlienHit(ht.entity, wep, oc, ht.headshot, ht.x, ht.y, ht.z, dx, dy, dz);
        }
      }
      return firstNetHit;
    }

    // Missed aliens — impact wall/floor sparks + spatialized concrete/steel/crate bullet impact & ricochet
    this.renderer.addTracer(bx, by, bz, wallHit.x, wallHit.y, wallHit.z, tracerCol);
    if (wallHit.hit) {
      this.renderer.spawnSparks(wallHit.x, wallHit.y, wallHit.z, tracerCol, 7);
      const tex = wallHit.box && typeof wallHit.box === 'object' ? wallHit.box.tex : 'floor';
      const mat = (tex === 'platform' || tex === 'armory') ? 'metal' : (tex === 'crate' ? 'crate' : 'concrete');
      const spatial = this._getSpatialAudio(wallHit.x, wallHit.z);
      this.audio.playBulletImpact(mat, wallHit.dist, spatial.pan);
    }
    return null;
  }

  _intersectRayCylinder(ox, oy, oz, dx, dy, dz, cx, cy, cz, r, h, maxDist) {
    const rx = ox - cx;
    const rz = oz - cz;
    const a = dx * dx + dz * dz;
    if (a < 1e-6) return null;
    const b = 2 * (rx * dx + rz * dz);
    const c = rx * rx + rz * rz - r * r;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const sq = Math.sqrt(disc);
    let t = (-b - sq) / (2 * a);
    if (t < 0.05) t = (-b + sq) / (2 * a);
    if (t < 0.05 || t > maxDist) return null;
    const hy = oy + dy * t;
    if (hy < cy - 0.1 || hy > cy + h + 0.12) return null;
    return { dist: t, x: ox + dx * t, y: hy, z: oz + dz * t };
  }

  _applySoloAlienHit(alien, wep, oc, headshot, hx, hy, hz, dx, dy, dz, isMelee = false) {
    const doubleTap = this.upgrades.double_tap ? 1.2 : 1.0;
    const deadshot = this.upgrades.deadshot ? 1.5 : 1.0;
    const dmg = Math.round(wep.damage * (1 + oc * 0.45) * doubleTap * (headshot ? wep.headshotMult * deadshot : 1.0));

    alien.hp -= dmg;
    alien.hitFlash = 1.0;

    // Strong blast knockback for Dual Desert Eagles & Shotgun
    const kb = wep.knockback || (wep.id === 'shotgun' ? 0.42 : 0.12);
    const col = resolveHorizontalCollision(alien.x + dx * kb, alien.y, alien.z + dz * kb, alien.collisionRadius || alien.radius);
    alien.x = col.x;
    alien.z = col.z;

    const killed = alien.hp <= 0;
    this._triggerHitmarker(headshot, killed);

    // MASSIVE visceral 3D arterial crimson blood & gore eruption!
    this.renderer.spawnBloodBurst(
      hx, hy, hz,
      killed ? (alien.boss ? 120 : headshot ? 92 : 66) : 26,
      headshot || (killed && alien.boss),
      alien.ichorColor
    );

    // Spray heavy blood splatters & 3D wall drips onto walls, pillars, or crates behind the alien!
    const behind = raycastMap(hx, hy, hz, dx, dy, dz, 9.5);
    if (behind.hit && (killed || Math.random() < 0.82)) {
      this.renderer.addBloodDecal(behind.x, behind.y, behind.z, behind.normal, killed ? (headshot ? 3.2 : 2.55) : 1.55, false);
      if (killed) {
        this.renderer.addBloodDecal(
          behind.x + (Math.random() - 0.5) * 0.9,
          behind.y + (Math.random() - 0.5) * 0.75,
          behind.z + (Math.random() - 0.5) * 0.9,
          behind.normal,
          1.85 + Math.random() * 0.85,
          false
        );
      }
    }

    const pistolScream = Boolean(wep.loudScream || wep.id === 'deagle_akimbo');
    if (!killed && (this.hurtScreamCooldown <= 0 || pistolScream)) {
      this.audio.playAlienSound(alien.type, 'hurt', pistolScream ? { pistolScream: true } : {});
      this.hurtScreamCooldown = pistolScream ? 0.12 : 0.24;
    }

    if (killed) {
      this.audio.playAlienSound(alien.type, 'death', pistolScream ? { pistolScream: true } : {});
      // Dense overlapping arterial floor blood pools + 3D raised coagulating gore mounds!
      const basePool = alien.boss ? 5.2 : (headshot ? 3.4 : 2.75);
      this.renderer.addBloodDecal(alien.x, alien.y + 0.01, alien.z, [0, 1, 0], basePool, false);
      const scatterCount = alien.boss ? 6 : 3;
      for (let s = 0; s < scatterCount; s++) {
        const ang = Math.random() * Math.PI * 2;
        const rad = 0.45 + Math.random() * (alien.boss ? 2.2 : 1.25);
        this.renderer.addBloodDecal(
          alien.x + Math.cos(ang) * rad,
          alien.y + 0.012 + s * 0.002,
          alien.z + Math.sin(ang) * rad,
          [0, 1, 0],
          1.35 + Math.random() * 1.2,
          s === 2 && Math.random() < 0.4
        );
      }

      const dist = Math.hypot(alien.x - this.player.x, alien.z - this.player.z);
      let pts = alien.score;
      if (headshot) pts += 50;
      if (dist < 4.8) pts += 40;

      this._awardPoints(pts, { x: alien.x, y: alien.y, z: alien.z });
      this.player.kills += 1;
      if (headshot) this.player.headshots += 1;
      this.player.streak += 1;
      this.player.bestStreak = Math.max(this.player.bestStreak, this.player.streak);

      this._advanceChallenge('kills', 1);
      if (headshot) this._advanceChallenge('headshots', 1);
      if (isMelee) this._advanceChallenge('melee_kills', 1);
      if (alien.type === 'wasp') this._advanceChallenge('wasp_kills', 1);
      this._checkGoldMilestone();

      this._registerKillFeedback(alien.name, pts, headshot, alien.boss, alien.x, alien.z, dist < 4.8, isMelee);

      // +50% more Max Health & Max Ammo supply drops (up to 2 drops/round + guaranteed boss drops)
      const isCurrentWaveEnemy = alien.wave === undefined || alien.wave === this.wave;
      if (isCurrentWaveEnemy) {
        this.waveKills += 1;
      }
      const remainingAfterKill = this.waveRemaining + (this.aliens.length - 1);
      const overlapTarget = getWaveOverlapKillThreshold(this.waveTotal || 1);
      const roundEndingNow = remainingAfterKill <= 0 || (!this.isSoloBossRound && this.waveKills >= overlapTarget);
      const drops = this.waveDropsSpawned || 0;
      const firstDropTrigger =
        drops === 0 && (roundEndingNow || (this.waveKills >= 2 && Math.random() < POWERUP_DROP_CONFIG.baseDropChance));
      const secondDropTrigger =
        drops > 0 && drops < POWERUP_DROP_CONFIG.maxPerRound &&
        (roundEndingNow || (this.waveKills >= 10 && Math.random() < POWERUP_DROP_CONFIG.secondDropChance));
      if (alien.boss || firstDropTrigger || secondDropTrigger) {
        this.spawnPowerupDrop(alien.x, alien.y, alien.z);
      }
      if (alien.boss) {
        this.spawnBossDefeatDrops(alien.type, alien.x, alien.y, alien.z);
      }

      if (alien.type === 'hollow_celestial' || alien.type === 'mother_of_nothing') {
        this.audio.stopBossMusic();
      }
      this.aliens = this.aliens.filter((a) => a.id !== alien.id);
    }
    return killed;
  }

  _buildChallenge(index, tier = 1) {
    const safeIdx = ((index % CHALLENGES.length) + CHALLENGES.length) % CHALLENGES.length;
    const base = CHALLENGES[safeIdx];
    const mult = 1 + (tier - 1) * 0.45;
    return {
      ...base,
      target: Math.max(1, Math.round(base.target * mult)),
      reward: Math.round((base.reward * mult) / 50) * 50,
      tier,
    };
  }

  _advanceChallenge(eventType, amount = 1) {
    if (!this.activeChallenge || this.activeChallenge.type !== eventType) return;
    this.challengeProgress = Math.min(this.activeChallenge.target, this.challengeProgress + amount);
    if (this.challengeProgress >= this.activeChallenge.target) {
      const done = this.activeChallenge;
      this.challengesCompleted += 1;
      if (!this.isMultiplayer) {
        this._awardPoints(done.reward);
      }
      this.audio.playChallengeComplete();
      this._showMedal(`CHALLENGE COMPLETE: ${done.title}`, `+${done.reward} BONUS PTS`, '#facc15');
      this.scorePopups.push({
        pointsText: `+${done.reward} PTS`,
        label: `CHALLENGE: ${done.title}`,
        color: '#fde047',
        life: 1.9,
        maxLife: 1.9,
        offsetX: 0,
        offsetY: -22,
      });

      // Advance to next eligible challenge (skip cryo challenge until unlocked)
      let nextIdx = this.challengeIndex + 1;
      let nextTier = this.challengeTier;
      for (let tries = 0; tries < CHALLENGES.length + 1; tries++) {
        if (nextIdx >= CHALLENGES.length) {
          nextIdx = 0;
          nextTier += 1;
        }
        const cand = CHALLENGES[nextIdx];
        if (!cand.requiresCryo || this.upgrades.cryo_grenade) break;
        nextIdx += 1;
      }
      this.challengeIndex = nextIdx;
      this.challengeTier = nextTier;
      this.challengeProgress = 0;
      this.activeChallenge = this._buildChallenge(this.challengeIndex, this.challengeTier);
    }
    this._refreshChallengeHUD();
  }

  _checkGoldMilestone() {
    const reached = Math.floor(this.player.kills / GOLD_KILL_MILESTONE) * GOLD_KILL_MILESTONE;
    if (reached > this._lastGoldMilestone && reached > 0) {
      this._lastGoldMilestone = reached;
      this.goldMilestoneKills = reached;
      this.goldMilestoneFlash = 3.4;
      if (!this.isMultiplayer) {
        this.player.score += 1000;
        this.player.totalScore += 1000;
      }
      this.audio.playGoldMilestone();
      this.screenShake = Math.max(this.screenShake, 0.45);
      this.scorePopups.push({
        pointsText: '+1,000 GOLD!',
        label: `${reached} KILL MILESTONE!`,
        color: '#ffd700',
        life: 2.3,
        maxLife: 2.3,
        offsetX: 0,
        offsetY: -28,
      });
    }
    this._refreshChallengeHUD();
  }

  _refreshChallengeHUD() {
    const ch = this.activeChallenge;
    if (!ch) return;
    const romanTier = ch.tier > 1 ? ` T${ch.tier}` : '';
    const titleEl = document.getElementById('challenge-title');
    const descEl = document.getElementById('challenge-desc');
    const countEl = document.getElementById('challenge-count');
    const rewardEl = document.getElementById('challenge-reward');
    const fillEl = document.getElementById('challenge-fill');
    const goldEl = document.getElementById('gold-milestone-count');
    const goldFillEl = document.getElementById('gold-milestone-fill');
    const completedBadge = document.getElementById('challenges-completed-badge');
    const pauseBadge = document.getElementById('pause-challenges-badge');

    if (titleEl) titleEl.textContent = `${ch.title}${romanTier}`;
    if (descEl) descEl.textContent = ch.desc || '';
    if (countEl) countEl.textContent = `${this.challengeProgress}/${ch.target}`;
    if (rewardEl) rewardEl.textContent = `+${ch.reward} PTS`;
    if (pauseBadge) pauseBadge.textContent = `${ch.title} · ${this.challengeProgress}/${ch.target}`;
    if (completedBadge) completedBadge.textContent = `COMPLETED: ${this.challengesCompleted}`;

    if (fillEl) {
      const pct = Math.max(0, Math.min(100, (this.challengeProgress / Math.max(1, ch.target)) * 100));
      fillEl.style.width = `${pct}%`;
    }
    const nextTarget = (Math.floor(this.player.kills / GOLD_KILL_MILESTONE) + 1) * GOLD_KILL_MILESTONE;
    const prevTarget = nextTarget - GOLD_KILL_MILESTONE;
    if (goldEl) {
      goldEl.textContent = `${this.player.kills} / ${nextTarget}`;
    }
    if (goldFillEl) {
      const goldPct = Math.max(0, Math.min(100, ((this.player.kills - prevTarget) / GOLD_KILL_MILESTONE) * 100));
      goldFillEl.style.width = `${goldPct}%`;
    }

    const rosterEl = document.getElementById('challenges-roster');
    if (rosterEl) {
      rosterEl.innerHTML = CHALLENGES.map((base, idx) => {
        const scaled = this._buildChallenge(idx, this.challengeTier);
        const isActive = idx === this.challengeIndex;
        const isLocked = Boolean(base.requiresCryo && !this.upgrades.cryo_grenade);
        const isDone = idx < this.challengeIndex && !isLocked;
        const statusText = isActive
          ? `${this.challengeProgress}/${scaled.target}`
          : isDone
          ? 'DONE'
          : isLocked
          ? 'NEEDS CRYO'
          : `0/${scaled.target}`;
        const cls = isActive ? 'is-active' : isDone ? 'is-done' : isLocked ? 'is-locked' : '';
        return `
          <div class="challenge-roster-item ${cls}">
            <div>
              <div class="challenge-roster-name">${scaled.title}${this.challengeTier > 1 ? ` T${this.challengeTier}` : ''}</div>
              <div class="challenge-roster-desc">${scaled.desc}</div>
            </div>
            <div class="challenge-roster-meta">
              <span class="challenge-roster-status">${statusText}</span>
              <span class="challenge-roster-reward">+${scaled.reward} PTS</span>
            </div>
          </div>
        `;
      }).join('');
    }
  }

  _triggerHitmarker(headshot, kill) {
    this.hitmarkerTimer = kill ? 0.28 : 0.16;
    this.hitmarkerKill = kill;
    this.hitmarkerHeadshot = headshot;
    this.audio.playHitmarker(headshot, kill);
  }

  _registerKillFeedback(victimName, points, headshot, isBoss, kx, kz, pointBlank = false, isMelee = false) {
    // Heavy visceral blood splatter across visor on kills!
    const dist = Math.hypot(kx - this.player.x, kz - this.player.z);
    if (dist < 12.5 || headshot || isBoss) {
      this.renderer.addVisorBloodSplatter(dist < 5.5 || headshot || isBoss ? 2.0 : 1.15);
    }

    // Multi-kill streak window (3.6 seconds)
    this.player.multiKillCount = this.player.multiKillTimer > 0 ? this.player.multiKillCount + 1 : 1;
    this.player.multiKillTimer = 3.6;
    if (this.player.multiKillCount === 2) {
      this._advanceChallenge('multi_kills', 1);
    }
    this._consecutiveHeadshots = headshot ? (this._consecutiveHeadshots || 0) + 1 : 0;

    let label = headshot ? 'HEADSHOT KILL!' : pointBlank ? 'POINT BLANK!' : `${victimName} SLAIN`;
    let color = headshot ? '#ffe600' : '#39ff14';
    let bonus = 0;

    if (this.player.multiKillCount === 2) { label = 'DOUBLE KILL!'; bonus = 75; color = '#39ff14'; }
    else if (this.player.multiKillCount === 3) { label = 'TRIPLE KILL!'; bonus = 150; color = '#ffe600'; }
    else if (this.player.multiKillCount === 4) { label = 'MEGA KILL!'; bonus = 250; color = '#ff6a00'; }
    else if (this.player.multiKillCount >= 5) { label = 'ULTRA CARNAGE!'; bonus = 350; color = '#ff1744'; }

    if (bonus > 0 && !this.isMultiplayer) {
      this.player.score += bonus;
      this.player.totalScore += bonus;
    }

    // Floating Score Popup right beside crosshair!
    this.scorePopups.push({
      pointsText: `+${points + bonus}`,
      label,
      color,
      life: 1.35,
      maxLife: 1.35,
      offsetX: (Math.random() - 0.5) * 22,
      offsetY: (this.scorePopups.length % 3) * 28,
    });
    if (this.scorePopups.length > 5) this.scorePopups.shift();

    this.audio.playScorePopup(this.player.multiKillCount);
    this._pushKillFeed(`${this.callsign} ☠ ${victimName}${headshot ? ' [HEADSHOT]' : ''}`, headshot ? '#ffe600' : '#ff4081');

    // Live Battle Voice Kill Recognition
    if (isBoss) {
      this.audio.playBattleVoice('boss_slain');
    } else if (this.player.multiKillCount >= 5) {
      this.audio.playBattleVoice('ultra_kill');
    } else if (this.player.multiKillCount === 4) {
      this.audio.playBattleVoice('mega_kill');
    } else if (this.player.multiKillCount === 3) {
      this.audio.playBattleVoice('triple_kill');
    } else if (this.player.streak === 35 || this.player.streak === 50) {
      this.audio.playBattleVoice('killstreak_35');
    } else if (this.player.streak === 20) {
      this.audio.playBattleVoice('killstreak_20');
    } else if (this.player.streak === 10) {
      this.audio.playBattleVoice('killstreak_10');
    } else if (isMelee) {
      this.audio.playBattleVoice('melee_kill');
    } else if (this._consecutiveHeadshots >= 2) {
      this.audio.playBattleVoice('headshot_streak');
    } else if (this.player.multiKillCount === 2) {
      this.audio.playBattleVoice('double_kill');
    } else if (headshot && Math.random() < 0.45) {
      this.audio.playBattleVoice('headshot');
    } else if (pointBlank && Math.random() < 0.40) {
      this.audio.playBattleVoice('point_blank');
    }

    if (isBoss) {
      this._showMedal(`BOSS SLAIN: ${victimName}`, `+${points} POINTS — NIGHTMARE OBLITERATED!`, '#39ff14');
    } else if (this.player.multiKillCount >= 3) {
      this._showMedal(label, `${this.player.multiKillCount}X RAPID KILLS (+${bonus} BONUS)`, color);
    }
    this._refreshHUD();
  }

  performMelee() {
    if (this.meleeCooldown > 0) return;
    this.meleeCooldown = 0.55;
    this.meleeAnim = 1.0;

    // Lunge check within 3.2 units in front of player
    const fx = -Math.sin(this.camera.yaw);
    const fz = -Math.cos(this.camera.yaw);
    let hitAny = false;
    for (const a of [...this.aliens]) {
      const dx = a.x - this.player.x;
      const dz = a.z - this.player.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 3.2) continue;
      const dot = (dx * fx + dz * fz) / Math.max(0.01, dist);
      if (dot < 0.45) continue;
      hitAny = true;
      if (this.isMultiplayer) {
        this.net.sendShoot('shotgun', [{ targetKind: 'alien', targetId: a.id, headshot: false, hx: a.x, hy: a.y + 1, hz: a.z }]);
      } else {
        this._applySoloAlienHit(a, { id: 'shotgun', damage: 95, headshotMult: 1.5 }, 0, false, a.x, a.y + 1.0, a.z, fx, 0, fz, true);
      }
    }
    this.audio.playMelee(hitAny);
    if (hitAny) this.screenShake = Math.max(this.screenShake, 0.25);
  }

  throwGrenade() {
    if (this.player.grenades <= 0) return;
    this.player.grenades -= 1;
    const cp = Math.cos(this.camera.pitch);
    const dx = -Math.sin(this.camera.yaw) * cp;
    const dy = Math.sin(this.camera.pitch);
    const dz = -Math.cos(this.camera.yaw) * cp;

    this.projectiles.push({
      kind: 'grenade',
      x: this.camera.x + dx * 0.6,
      y: this.camera.y - 0.1,
      z: this.camera.z + dz * 0.6,
      vx: dx * 16.5,
      vy: dy * 14 + 4.8,
      vz: dz * 16.5,
      fuse: 1.45,
    });
    this.audio.playMelee(false);
    this.audio.playBattleVoice('frag_out');
    this._refreshHUD();
  }

  throwIceGrenade() {
    if (!this.upgrades.cryo_grenade) {
      this._showMedal('CRYO ICE GRENADE LOCKED', 'BUY IN ARMORY [B] FOR 7,500 PTS', '#38bdf8');
      this.audio.playUpgradeSfx('error');
      return;
    }
    if ((this.player.iceGrenades || 0) <= 0) return;
    this.player.iceGrenades -= 1;
    const cp = Math.cos(this.camera.pitch);
    const dx = -Math.sin(this.camera.yaw) * cp;
    const dy = Math.sin(this.camera.pitch);
    const dz = -Math.cos(this.camera.yaw) * cp;

    this.projectiles.push({
      kind: 'ice_grenade',
      x: this.camera.x + dx * 0.6,
      y: this.camera.y - 0.1,
      z: this.camera.z + dz * 0.6,
      vx: dx * 17.5,
      vy: dy * 14 + 4.5,
      vz: dz * 17.5,
      fuse: 1.25,
    });
    this.audio.playMelee(false);
    this._refreshHUD();
  }

  throwShockGrenade() {
    if (this.mode !== 'playing') return;
    if ((this.player.shockGrenades || 0) <= 0) {
      this._showMedal('NO SHOCK GRENADES', 'BUY +3 IN ARMORY [B] FOR 300 PTS', '#38f2ff');
      this.audio.playUpgradeSfx('error');
      return;
    }
    this.player.shockGrenades -= 1;
    const cp = Math.cos(this.camera.pitch);
    const dx = -Math.sin(this.camera.yaw) * cp;
    const dy = Math.sin(this.camera.pitch);
    const dz = -Math.cos(this.camera.yaw) * cp;

    this.projectiles.push({
      kind: 'shock_grenade',
      x: this.camera.x + dx * 0.6,
      y: this.camera.y - 0.1,
      z: this.camera.z + dz * 0.6,
      vx: dx * 18.2,
      vy: dy * 14 + 4.4,
      vz: dz * 18.2,
      fuse: 1.15,
    });
    this.audio.playMelee(false);
    this._refreshHUD();
  }

  _detonateShockGrenade(gx, gy, gz, floorY) {
    this.audio.playShockExplosion();
    this.renderer.spawnShockExplosion(gx, gy, gz);
    this.screenShake = Math.max(this.screenShake, 0.48);
    this.shockZones.push({
      x: gx,
      y: floorY,
      z: gz,
      radius: SHOCK_BLAST_RADIUS,
      life: SHOCK_DURATION,
      maxLife: SHOCK_DURATION,
    });

    // Build connected chain-lightning network: first grab nearby blast targets, then string outward to nearby enemies!
    const alive = this.aliens.filter((a) => a.hp > 0);
    const inBlast = alive
      .map((a) => ({ a, d: Math.hypot(a.x - gx, a.z - gz) }))
      .filter((item) => item.d <= SHOCK_BLAST_RADIUS)
      .sort((u, v) => u.d - v.d);

    const strung = [];
    const strungSet = new Set();
    const links = [];

    for (const item of inBlast) {
      if (strung.length >= SHOCK_MAX_CHAIN_TARGETS) break;
      const a = item.a;
      if (strung.length > 0) {
        // String to nearest already-strung enemy so arcs form a tight connected web
        let bestPrev = strung[strung.length - 1];
        let bestD = Infinity;
        for (const prev of strung) {
          const pd = Math.hypot(prev.x - a.x, prev.z - a.z);
          if (pd < bestD) { bestD = pd; bestPrev = prev; }
        }
        links.push({
          fromId: bestPrev.id,
          toId: a.id,
          fromPos: [bestPrev.x, bestPrev.y + (bestPrev.height || 1.8) * 0.56, bestPrev.z],
          toPos: [a.x, a.y + (a.height || 1.8) * 0.56, a.z],
        });
      }
      strung.push(a);
      strungSet.add(a.id);
    }

    // Chain outward from already-strung enemies to string nearby enemies outside the blast ring!
    let cursor = 0;
    while (cursor < strung.length && strung.length < SHOCK_MAX_CHAIN_TARGETS) {
      const src = strung[cursor++];
      const candidates = alive
        .filter((cand) => !strungSet.has(cand.id))
        .map((cand) => ({ a: cand, d: Math.hypot(cand.x - src.x, cand.z - src.z) }))
        .filter((item) => item.d <= SHOCK_CHAIN_RADIUS)
        .sort((u, v) => u.d - v.d);

      for (const item of candidates) {
        if (strung.length >= SHOCK_MAX_CHAIN_TARGETS) break;
        const next = item.a;
        strung.push(next);
        strungSet.add(next.id);
        links.push({
          fromId: src.id,
          toId: next.id,
          fromPos: [src.x, src.y + (src.height || 1.8) * 0.56, src.z],
          toPos: [next.x, next.y + (next.height || 1.8) * 0.56, next.z],
        });
      }
    }

    // Add close-range cross-links between tightly clustered strung enemies for an unmistakable electric web
    for (let i = 0; i < strung.length; i++) {
      for (let j = i + 2; j < strung.length; j++) {
        if (links.length >= SHOCK_MAX_CHAIN_TARGETS + 4) break;
        const a = strung[i];
        const b = strung[j];
        if (Math.hypot(a.x - b.x, a.z - b.z) <= 5.2) {
          links.push({
            fromId: a.id,
            toId: b.id,
            fromPos: [a.x, a.y + (a.height || 1.8) * 0.56, a.z],
            toPos: [b.x, b.y + (b.height || 1.8) * 0.56, b.z],
          });
        }
      }
    }

    const chainId = this._nextShockChainId++;
    if (strung.length > 0) {
      this.shockChains.push({
        id: chainId,
        origin: [gx, gy + 0.35, gz],
        nodes: strung.map((a) => ({ id: a.id, pos: [a.x, a.y + (a.height || 1.8) * 0.56, a.z] })),
        links,
        life: SHOCK_DURATION,
        maxLife: SHOCK_DURATION,
      });
    }

    if (this.isMultiplayer) {
      this.net.sendGrenade('shock_grenade', gx, gy, gz);
      return;
    }

    let shockedKills = 0;
    for (const a of strung) {
      a.shockTimer = SHOCK_DURATION;
      a.shockTickTimer = SHOCK_TICK_INTERVAL;
      a.shockChainId = chainId;
      this.renderer.spawnSparks(a.x, a.y + a.height * 0.55, a.z, [0.28, 0.96, 1.0], 12);
      const d = Math.max(0.1, Math.hypot(a.x - gx, a.z - gz));
      const killed = this._applySoloAlienHit(
        a,
        { id: 'pulse_rifle', damage: SHOCK_INITIAL_DAMAGE, headshotMult: 1 },
        0,
        false,
        a.x,
        a.y + a.height * 0.55,
        a.z,
        (a.x - gx) / d,
        0.25,
        (a.z - gz) / d
      );
      if (killed) {
        shockedKills++;
        this._advanceChallenge('explosive_kills', 1);
      }
    }

    if (strung.length > 0) {
      this.scorePopups.push({
        pointsText: strung.length >= 2 ? `⚡ ${strung.length} CHAINED!` : '⚡ SHOCKED!',
        label: strung.length >= 2 ? `ELECTRIC CHAIN (${SHOCK_DURATION}s)` : `HIGH VOLTAGE (${SHOCK_DURATION}s)`,
        color: '#38f2ff',
        life: 1.8,
        maxLife: 1.8,
        offsetX: 0,
        offsetY: -18,
      });
      if (shockedKills >= 2) {
        this.audio.playBattleVoice('frag_multikill');
      }
    }
  }

  throwGasCan() {
    if (this.mode !== 'playing' || this.player.gasCans <= 0 || this.gasAnim > 0.05) return;
    this.player.gasCans -= 1;
    this.gasAnim = 1.15;
    this._pendingGasThrow = {
      canThrown: false,
      cigThrown: false,
      targetZone: null,
      pourTick: 0,
    };
    this.audio.playGasPour();
    this._refreshHUD();
  }

  _igniteGasZone(gz) {
    if (!gz || gz.ignited) return;
    gz.ignited = true;
    gz.life = 5.0;
    this.fireZones.push({
      x: gz.x,
      y: gz.y,
      z: gz.z,
      radius: gz.radius,
      life: 5.0,
      maxLife: 5.0,
      tickTimer: 0,
    });
    this.audio.playFireBlast();
    this.audio.playBattleVoice('gas_ignite');
    this.renderer.spawnExplosion(gz.x, gz.y + 0.4, gz.z, [1.0, 0.46, 0.08]);
    this.screenShake = Math.max(this.screenShake, 0.58);
  }

  _getNearestWallWeapon() {
    let best = null;
    let bestDist = 3.8;
    for (const ww of MAP_CONFIG.wallWeapons || []) {
      const [nx, , nz] = ww.normal || [0, 0, 1];
      const dx = this.player.x - ww.x;
      const dz = this.player.z - ww.z;
      const forwardDist = dx * nx + dz * nz;
      if (forwardDist < 0.1) continue;
      const dHoriz = Math.hypot(dx, dz);
      const dVert = Math.abs(this.player.y - (ww.floorY || 0));
      if (dHoriz < bestDist && dVert < 1.6) {
        bestDist = dHoriz;
        best = ww;
      }
    }
    return best;
  }

  buyWallWeapon(ww) {
    if (!ww) return;
    const wep = WEAPONS[ww.id];
    if (!wep) return;
    this.audio.unlock();

    const owned = Boolean(this.unlockedWeapons[ww.id]);
    if (!owned) {
      this.buyItem('weapon', ww.id);
      return;
    }

    // Already owned -> buy full wall ammo refill for this weapon!
    const cost = ww.ammoCost || 300;
    if (this.isMultiplayer) {
      this.net.sendBuyUpgrade('wall_ammo', ww.id, ww.id);
      return;
    }
    if (this.player.score < cost) {
      this.audio.playUpgradeSfx('error');
      this._showMedal('INSUFFICIENT POINTS', `NEED ${cost} PTS FOR ${wep.name} AMMO`, '#ef4444');
      return;
    }
    this.player.score -= cost;
    this._recordPointsSpent(cost);
    this._refillWeaponMag(ww.id);
    if (this.weaponId !== ww.id) this.switchWeapon(ww.id);
    this.audio.playUpgradeSfx('upgrade_ammo');
    this.audio.playBattleVoice('pickup_ammo');
    this._showMedal(`${wep.name} RESTOCKED`, 'FULL WALL AMMO PURCHASED!', '#39ff14');
    this._renderArmoryGrid();
    this._refreshHUD();
  }

  buyItem(kind, id) {
    this.audio.unlock();
    if (this.isMultiplayer) {
      this.net.sendBuyUpgrade(kind, id, this.weaponId);
      return;
    }

    if (kind === 'weapon') {
      const wep = WEAPONS[id];
      if (!wep) return;
      if (this.unlockedWeapons[id]) {
        this.switchWeapon(id);
        this._renderArmoryGrid();
        return;
      }
      if (wep.unlockSpendRequired) {
        const spent = this.player.pointsSpent || 0;
        if (spent < wep.unlockSpendRequired) {
          this.audio.playUpgradeSfx('error');
          const remain = wep.unlockSpendRequired - spent;
          this._showMedal(
            `${wep.name} LOCKED`,
            `SPEND ${remain.toLocaleString()} MORE PTS TO UNLOCK (${spent.toLocaleString()}/${wep.unlockSpendRequired.toLocaleString()})`,
            '#ef4444'
          );
          return;
        }
        this.unlockedWeapons[id] = true;
        this.switchWeapon(id);
        this.audio.playUpgradeSfx('weapon_unlock');
        this.audio.playBattleVoice('weapon_buy');
        this._showMedal(`${wep.name} UNLOCKED`, 'NEW WEAPON EQUIPPED!', wep.color);
      } else {
        if (this.player.score < wep.cost) {
          this.audio.playUpgradeSfx('error');
          return;
        }
        this.player.score -= wep.cost;
        this.unlockedWeapons[id] = true;
        this._recordPointsSpent(wep.cost);
        this.switchWeapon(id);
        this.audio.playUpgradeSfx('weapon_unlock');
        this.audio.playBattleVoice('weapon_buy');
        this._showMedal(`${wep.name} UNLOCKED`, 'NEW WEAPON EQUIPPED!', wep.color);
      }
    } else {
      const upg = UPGRADES[id];
      if (!upg) return;
      if (upg.requiresUpgrade && !this.upgrades[upg.requiresUpgrade]) {
        this.audio.playUpgradeSfx('error');
        const req = UPGRADES[upg.requiresUpgrade];
        this._showMedal('LOCKED ITEM', `UNLOCK ${req ? req.name : 'PREREQUISITE'} FIRST`, '#ef4444');
        return;
      }
      if (id === 'shield_vest') {
        const curTier = this.player.shieldTier || 0;
        const maxSh = this.player.maxShield || 0;
        const curSh = this.player.shield || 0;
        const canUpgrade = curTier < SHIELD_VEST_MAX_TIER;
        const canRefill = curTier >= SHIELD_VEST_MAX_TIER && curSh < maxSh;
        if (!canUpgrade && !canRefill) return;
        const cost = SHIELD_VEST_COST;
        if (this.player.score < cost) {
          this.audio.playUpgradeSfx('error');
          this._showMedal('INSUFFICIENT POINTS', `NEED ${cost} PTS FOR SHIELD VEST`, '#ef4444');
          return;
        }
        this.player.score -= cost;
        this._recordPointsSpent(cost);
        if (canUpgrade) {
          const nextTier = curTier + 1;
          this.player.shieldTier = nextTier;
          this.upgrades.shield_vest = nextTier;
          this.player.maxShield = nextTier * SHIELD_VEST_PER_TIER;
          this.player.shield = this.player.maxShield;
          this._showMedal(
            `SHIELD VEST TIER ${nextTier}/${SHIELD_VEST_MAX_TIER}`,
            `${this.player.maxShield} BALLISTIC ARMOR ACTIVE!`,
            upg.color
          );
        } else {
          this.player.shield = this.player.maxShield;
          this._showMedal(
            `SHIELD VEST TIER ${curTier}/${SHIELD_VEST_MAX_TIER} REFILLED`,
            `${this.player.maxShield} BALLISTIC ARMOR RESTORED!`,
            upg.color
          );
        }
        this.audio.playUpgradeSfx(upg.sfx);
        this.audio.playBattleVoice('upgrade_buy');
        this._renderArmoryGrid();
        this._refreshHUD();
        return;
      }

      const curLvl = id === 'overclock' ? (this.weaponOverclock[this.weaponId] || 0) : (this.upgrades[id] || 0);
      if (!upg.repeatable && curLvl >= upg.maxLevel) return;
      const cost = getUpgradeCost(id, curLvl);
      if (this.player.score < cost) {
        this.audio.playUpgradeSfx('error');
        return;
      }
      this.player.score -= cost;
      this._recordPointsSpent(cost);
      if (id === 'overclock') {
        this.weaponOverclock[this.weaponId] = curLvl + 1;
        this._refillWeaponMag(this.weaponId);
        this._showMedal(`OVERCLOCK TIER ${curLvl + 1}`, `${WEAPONS[this.weaponId].name} SUPERCHARGED!`, upg.color);
      } else if (id === 'ammo_pack') {
        this.triggerMaxAmmoPopup('ARMORY RESUPPLY');
        this._renderArmoryGrid();
        this._refreshHUD();
        return;
      } else if (id === 'frag_pack') {
        this.player.grenades = (this.player.grenades || 0) + GRENADE_PACK_COUNT;
        this._showMedal(`FRAG GRENADES +${GRENADE_PACK_COUNT}`, `${this.player.grenades} FRAGS READY [G]`, upg.color);
      } else if (id === 'shock_pack') {
        this.player.shockGrenades = (this.player.shockGrenades || 0) + SHOCK_GRENADE_PACK_COUNT;
        this._showMedal(`SHOCK GRENADES +${SHOCK_GRENADE_PACK_COUNT}`, `${this.player.shockGrenades} ELECTRIC SHOCK GRENADES READY [Z]`, upg.color);
      } else if (id === 'cryo_pack') {
        this.player.iceGrenades = (this.player.iceGrenades || 0) + GRENADE_PACK_COUNT;
        this._showMedal(`CRYO ICE GRENADES +${GRENADE_PACK_COUNT}`, `${this.player.iceGrenades} ICE GRENADES READY [Q]`, upg.color);
      } else if (id === 'gas_can_pack') {
        this.player.gasCans = (this.player.gasCans || 0) + GAS_CAN_PACK_COUNT;
        this._showMedal(`GAS CAN PACK +${GAS_CAN_PACK_COUNT}`, `${this.player.gasCans} GAS CANS READY [F]`, upg.color);
      } else {
        this.upgrades[id] = curLvl + 1;
        if (id === 'jugger_core') {
          this.player.maxHp = 100 + this.upgrades.jugger_core * 40;
          this.player.hp = this.player.maxHp;
        } else if (id === 'cryo_grenade') {
          this.player.iceGrenades = Math.max(3, (this.player.iceGrenades || 0) + 3);
        } else if (id === 'double_dash') {
          this.player.dashCharges = DOUBLE_DASH_CHARGES;
          this.player.dashMaxCharges = DOUBLE_DASH_CHARGES;
          this.player.dashRechargeTimer = 0;
        } else if (id === 'double_jump') {
          this.player.doubleJumpUsed = false;
        }
        this._showMedal(`${upg.name} ACQUIRED`, upg.desc, upg.color);
      }
      this.audio.playUpgradeSfx(upg.sfx);
      this.audio.playBattleVoice('upgrade_buy');
    }

    this._renderArmoryGrid();
    this._refreshHUD();
  }

  _getPerkSvg(id) {
    const icons = {
      overclock: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
      jugger_core: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 2L4 5v6c0 5.5 3.4 9.5 8 11 4.6-1.5 8-5.5 8-11V5l-8-3z"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>',
      sleight_hand: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 12a9 9 0 1 1-2.6-6.4"/><polyline points="21 3 21 9 15 9"/></svg>',
      double_tap: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="5 17 11 12 5 7"/><polyline points="13 17 19 12 13 7"/></svg>',
      deadshot: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5"/><line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/><line x1="2" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="22" y2="12"/></svg>',
      stamin_up: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="6 15 12 9 18 15"/><polyline points="6 20 12 14 18 20"/></svg>',
      ammo_pack: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="12" y1="11" x2="12" y2="16"/><line x1="9.5" y1="13.5" x2="14.5" y2="13.5"/></svg>',
      frag_pack: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="14" r="7"/><path d="M10 7V4h4v3"/><path d="M14 5l3-1"/></svg>',
      shock_pack: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="#38f2ff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 4 14 11.5 14 10.5 22 20 10 12.5 10 13 2" fill="rgba(254,240,138,0.35)"/></svg>',
      cryo_pack: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="12" y1="2" x2="12" y2="22"/><line x1="3.34" y1="7" x2="20.66" y2="17"/><line x1="20.66" y1="7" x2="3.34" y2="17"/></svg>',
      gas_can_pack: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="5" y="7" width="14" height="14" rx="2"/><path d="M9 7V4h6v3"/><path d="M9 12l6 5M15 12l-6 5"/></svg>',
      shield_vest: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 2L4 5v6c0 5.5 3.4 9.5 8 11 4.6-1.5 8-5.5 8-11V5l-8-3z"/><path d="M8 10h8M9 14h6"/></svg>',
      cryo_grenade: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="12" y1="2" x2="12" y2="22"/><line x1="3.34" y1="7" x2="20.66" y2="17"/><line x1="20.66" y1="7" x2="3.34" y2="17"/></svg>',
      double_dash: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 12 4 7"/><polyline points="12 17 18 12 12 7"/><line x1="19" y1="12" x2="22" y2="12"/></svg>',
      double_jump: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="5 12 12 5 19 12" stroke="#f43f5e"/><polyline points="5 19 12 12 19 19" stroke="#9333ea"/><line x1="12" y1="10" x2="12" y2="21" stroke="#c026d3" stroke-width="1.8" opacity="0.85"/></svg>',
      immunity_shield: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="#86efac" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2L4 5.5v5.5c0 5 3.3 9.2 8 10.5 4.7-1.3 8-5.5 8-10.5V5.5L12 2z" fill="rgba(20,83,45,0.65)"/><path d="M12 7.5v7M8.5 11h7"/></svg>',
      revival_bandage: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none"><rect x="3" y="3" width="18" height="18" rx="2.5" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.6"/><rect x="10" y="6" width="4" height="12" rx="0.6" fill="#dc2626"/><rect x="6" y="10" width="12" height="4" rx="0.6" fill="#dc2626"/></svg>',
    };
    return icons[id] || '';
  }

  triggerImmunity() {
    if (this.mode !== 'playing' || !this.upgrades.immunity_shield) return;
    if (this.immunityTimer > 0) return;
    if (this.immunityCooldown > 0) {
      this._showMedal('IMMUNITY RECHARGING', `READY IN ${Math.ceil(this.immunityCooldown)}s`, '#15803d');
      return;
    }
    this.immunityTimer = IMMUNITY_DURATION;
    this.immunityCooldown = IMMUNITY_COOLDOWN;
    this.audio.playUpgradeSfx('upgrade_immunity');
    this._showMedal('AEGIS IMMUNITY ACTIVE', '5 SECONDS OF FULL DAMAGE IMMUNITY', '#22c55e');
    this._refreshHUD();
  }

  _renderArmoryGrid() {
    const wepGrid = document.getElementById('armory-weapons');
    const upgGrid = document.getElementById('armory-upgrades');
    const ptsEl = document.getElementById('armory-points');
    if (ptsEl) ptsEl.textContent = `${this.player.score.toLocaleString()} PTS`;

    if (wepGrid) {
      const spent = this.player.pointsSpent || 0;
      const weaponDescriptions = {
        pulse_rifle: 'Full-auto tactical assault rifle engineered for steady mid-range precision.',
        shotgun: 'Heavy 12-gauge pump-action scattergun that shreds hostiles up close.',
        smg: 'High-RPM .45 ACP submachine gun with rapid reload and tight handling.',
        rpg: 'Shoulder-fired explosive rocket launcher that clears swarms in one blast.',
        deagle_akimbo: 'Dual matte-black .50 AE skull hand cannons with massive stopping power.',
      };
      wepGrid.innerHTML = WEAPON_ORDER.map((id) => {
        const w = WEAPONS[id];
        const owned = this.unlockedWeapons[id];
        const equipped = this.weaponId === id;
        const oc = this.weaponOverclock[id] || 0;
        const isSpendUnlock = Boolean(w.unlockSpendRequired);
        const canUnlock = isSpendUnlock ? spent >= w.unlockSpendRequired : this.player.score >= w.cost;
        const priceLabel = owned
          ? (equipped ? 'EQUIPPED' : 'EQUIP')
          : isSpendUnlock
          ? `SPEND ${spent.toLocaleString()}/${w.unlockSpendRequired.toLocaleString()} PTS`
          : `${w.cost} PTS`;
        const descText = weaponDescriptions[id] || w.category;
        const descExtra = w.explosive ? ` · BLAST ${w.blastRadius}M` : (w.akimbo ? ' · DUAL AKIMBO' : '');
        return `
          <button class="shop-card ${equipped ? 'equipped' : ''} ${!owned && !canUnlock ? 'locked' : ''}" data-kind="weapon" data-id="${id}">
            <div class="shop-top">
              <span class="shop-tag">${w.category}</span>
              <span class="shop-price">${priceLabel}</span>
            </div>
            <div class="shop-name">${w.name} ${oc > 0 ? `<span class="oc-stars">MK.${oc}</span>` : ''}</div>
            <div class="shop-desc">${descText}</div>
            <div class="shop-stats">DMG ${w.damage}${w.pellets > 1 ? '×' + w.pellets : ''}${descExtra} · MAG ${this._getWeaponMagSize(id)} · [${w.slot}]</div>
          </button>
        `;
      }).join('');
    }

    if (upgGrid) {
      upgGrid.innerHTML = Object.values(UPGRADES).map((u) => {
        const isShield = u.id === 'shield_vest';
        const lvl = u.id === 'overclock'
          ? (this.weaponOverclock[this.weaponId] || 0)
          : isShield
          ? (this.player.shieldTier || 0)
          : (this.upgrades[u.id] || 0);
        const needsShieldRefill = isShield && lvl >= SHIELD_VEST_MAX_TIER && (this.player.shield || 0) < (this.player.maxShield || 0);
        const missingReq = Boolean(u.requiresUpgrade && !this.upgrades[u.requiresUpgrade]);
        const maxed = !u.repeatable && lvl >= u.maxLevel && !needsShieldRefill;
        const cost = isShield ? SHIELD_VEST_COST : getUpgradeCost(u.id, lvl);
        const canAfford = this.player.score >= cost;
        const title = u.id === 'overclock'
          ? `${u.name} (${WEAPONS[this.weaponId].name})`
          : isShield
          ? (lvl >= SHIELD_VEST_MAX_TIER ? 'SHIELD VEST TIER 5 (REFILL)' : `SHIELD VEST TIER ${lvl + 1}/${SHIELD_VEST_MAX_TIER}`)
          : u.name;
        const tagText = missingReq
          ? 'LOCKED'
          : maxed
          ? 'MAXED'
          : needsShieldRefill
          ? `TIER ${lvl}/${u.maxLevel} · DMG`
          : (u.maxLevel > 1 && !u.repeatable ? `TIER ${lvl}/${u.maxLevel}` : (u.repeatable ? 'SUPPLY' : 'PERK'));
        const priceText = missingReq
          ? 'NEEDS CRYO'
          : maxed
          ? 'OWNED'
          : needsShieldRefill
          ? `REFILL ${cost} PTS`
          : `${cost.toLocaleString()} PTS`;
        const iconHtml = u.doubleJumpTheme
          ? `<span class="double-jump-icon-badge" aria-hidden="true">${this._getPerkSvg(u.id)}</span>`
          : u.immunityTheme
          ? `<span class="immunity-icon-badge" aria-hidden="true">${this._getPerkSvg(u.id)}</span>`
          : this._getPerkSvg(u.id);
        const themeClass = u.pinkTheme
          ? 'shop-card-pink'
          : u.doubleJumpTheme
          ? 'shop-card-double-jump'
          : u.immunityTheme
          ? 'shop-card-immunity'
          : u.revivalTheme
          ? 'shop-card-revival'
          : '';
        const model3dHtml = u.revivalTheme
          ? `<div class="revival-3d-stage" aria-hidden="true">
               <div class="revival-3d-cube">
                 <div class="revival-face rf-front"><span class="rf-cross-v"></span><span class="rf-cross-h"></span></div>
                 <div class="revival-face rf-back"><span class="rf-cross-v"></span><span class="rf-cross-h"></span></div>
                 <div class="revival-face rf-right"></div>
                 <div class="revival-face rf-left"></div>
                 <div class="revival-face rf-top"></div>
                 <div class="revival-face rf-bottom"></div>
               </div>
             </div>`
          : '';
        return `
          <button class="shop-card ${themeClass} ${maxed ? 'maxed' : ''} ${(missingReq || (!maxed && !canAfford)) ? 'locked' : ''}" data-kind="upgrade" data-id="${u.id}">
            <div class="shop-top">
              <span class="shop-tag perk-tag-inline" style="color:${u.color}">${iconHtml} ${tagText}</span>
              <span class="shop-price">${priceText}</span>
            </div>
            <div class="shop-body-row">
              <div class="shop-body-copy">
                <div class="shop-name">${title}</div>
                <div class="shop-desc">${u.desc}</div>
              </div>
              ${model3dHtml}
            </div>
          </button>
        `;
      }).join('');
    }

    document.querySelectorAll('#armory-overlay .shop-card').forEach((btn) => {
      btn.addEventListener('click', () => this.buyItem(btn.dataset.kind, btn.dataset.id));
    });
  }

  _showMedal(title, subtitle, color = '#ffb300') {
    this.medalBanner = { title, subtitle, color, life: 2.3 };
    const el = document.getElementById('medal-banner');
    if (el) {
      el.innerHTML = `<div class="medal-title" style="color:${color}">${title}</div><div class="medal-sub">${subtitle}</div>`;
      el.classList.remove('hidden');
    }
  }

  _pushKillFeed() {
    // Left-side kill feed removed intentionally for an uncluttered tactical horror view.
  }

  _refreshHUD() {
    const wep = WEAPONS[this.weaponId];
    const slot = this.ammo[this.weaponId];
    const oc = this.weaponOverclock[this.weaponId] || 0;

    const set = (id, text) => { const e = document.getElementById(id); if (e) e.textContent = text; };
    set('hud-score', this.player.score.toLocaleString());
    if (this._lastHudWave !== this.wave) {
      this._lastHudWave = this.wave;
      const brand = document.getElementById('hud-wave-brand');
      if (brand) {
        brand.classList.remove('wave-bump');
        void brand.offsetWidth;
        brand.classList.add('wave-bump');
      }
    }
    set('hud-wave', `ROUND ${this.wave}`);
    set('hud-kills', `${this.player.kills}K`);
    set('hud-hp-text', `${Math.ceil(this.player.hp)}`);
    set('hud-ammo-mag', String(slot.mag));
    set('hud-ammo-res', `/ ${slot.reserve}`);
    set('hud-weapon-name', `${wep.name}${oc > 0 ? ' MK.' + oc : ''}`);

    const grenEl = document.getElementById('hud-grenades');
    const shockCnt = this.player.shockGrenades || 0;
    if (grenEl) {
      const shockHtml = `<span style="color:#38f2ff">⚡ ${shockCnt}</span>`;
      if (this.upgrades.cryo_grenade) {
        grenEl.innerHTML = `FRAG ${this.player.grenades} · GAS ${this.player.gasCans} · ${shockHtml} · <span style="color:#38bdf8">❄ ${this.player.iceGrenades || 0}</span>`;
      } else {
        grenEl.innerHTML = `FRAG ${this.player.grenades} · GAS ${this.player.gasCans} · ${shockHtml}`;
      }
    }
    const tbShock = document.getElementById('tb-shock');
    if (tbShock) tbShock.classList.toggle('empty', shockCnt <= 0);
    const tbShockCount = document.getElementById('tb-shock-count');
    if (tbShockCount) tbShockCount.textContent = String(shockCnt);
    document.getElementById('tb-cryo')?.classList.toggle('hidden', !this.upgrades.cryo_grenade);
    document.getElementById('tb-slide')?.classList.toggle('dash-unlocked', Boolean(this.upgrades.double_dash));
    document.getElementById('tb-jump')?.classList.toggle('double-jump-unlocked', Boolean(this.upgrades.double_jump));

    // Dark green 5s Immunity icon in bottom-right controls (both touch & desktop)
    const hasImmunity = Boolean(this.upgrades.immunity_shield);
    const immActive = this.immunityTimer > 0;
    const immCd = !immActive && this.immunityCooldown > 0;
    const tbImm = document.getElementById('tb-immunity');
    if (tbImm) {
      tbImm.classList.toggle('hidden', !hasImmunity);
      tbImm.classList.toggle('immunity-active', immActive);
      tbImm.classList.toggle('immunity-cooldown', immCd);
      const tEl = document.getElementById('tb-immunity-timer');
      if (tEl) tEl.textContent = immActive ? `${this.immunityTimer.toFixed(1)}s` : (immCd ? `${Math.ceil(this.immunityCooldown)}s` : '');
    }
    const hudImm = document.getElementById('hud-immunity-btn');
    if (hudImm) {
      hudImm.classList.toggle('hidden', !hasImmunity);
      hudImm.classList.toggle('immunity-active', immActive);
      hudImm.classList.toggle('immunity-cooldown', immCd);
      const lEl = document.getElementById('hud-immunity-label');
      if (lEl) lEl.textContent = immActive ? `${this.immunityTimer.toFixed(1)}s` : (immCd ? `${Math.ceil(this.immunityCooldown)}s` : '5s');
    }

    // 5-Tier Ballistic Shield Vest HUD
    const shieldTier = this.player.shieldTier || 0;
    const shieldVal = Math.max(0, this.player.shield || 0);
    const maxShieldVal = this.player.maxShield || shieldTier * SHIELD_VEST_PER_TIER;
    set('hud-shield-tier', `T${shieldTier}/${SHIELD_VEST_MAX_TIER}`);
    set('hud-shield-text', maxShieldVal > 0 ? `${Math.ceil(shieldVal)}/${maxShieldVal}` : '0');
    const segsEl = document.getElementById('hud-shield-segs');
    if (segsEl) {
      const segs = segsEl.querySelectorAll('.shield-seg');
      segs.forEach((seg, i) => {
        seg.classList.toggle('unlocked', i < shieldTier);
        const fill = seg.querySelector('.shield-seg-fill');
        if (fill) {
          const segFill = Math.max(0, Math.min(1, (shieldVal - i * SHIELD_VEST_PER_TIER) / SHIELD_VEST_PER_TIER));
          fill.style.width = `${(segFill * 100).toFixed(1)}%`;
        }
      });
    }

    const hpBar = document.getElementById('hud-hp-fill');
    if (hpBar) {
      const pct = Math.max(0, Math.min(100, (this.player.hp / this.player.maxHp) * 100));
      hpBar.style.width = pct + '%';
      hpBar.style.background = pct < 35
        ? 'linear-gradient(90deg, #166534, #16a34a, #22c55e)'
        : 'linear-gradient(90deg, #15803d, #22c55e, #4ade80)';
    }

    // Compact mature SVG perk pills + Boss Trophy badges (dirty-checked so 60Hz HP regen never thrashes DOM/layout)
    const perkRow = document.getElementById('hud-perks');
    if (perkRow) {
      const badges = [];
      for (const [id, lvl] of Object.entries(this.upgrades)) {
        if (!lvl || !UPGRADES[id]) continue;
        const u = UPGRADES[id];
        badges.push(`<span class="perk-pill" style="border-color:${u.color};color:${u.color}" title="${u.name}">${this._getPerkSvg(id)}${lvl > 1 ? `<span>${lvl}</span>` : ''}</span>`);
      }
      for (const tr of this.collectedTrophies || []) {
        badges.push(`<span class="perk-pill trophy-pill" style="border-color:${tr.color};color:${tr.color}" title="BOSS TROPHY: ${tr.name}">${this._getTrophySvg(tr.meshKey)}<span>${tr.shortName}${tr.count > 1 ? ` ×${tr.count}` : ''}</span></span>`);
      }
      const nextHtml = badges.join('');
      if (nextHtml !== this._lastPerksHtml) {
        this._lastPerksHtml = nextHtml;
        perkRow.innerHTML = nextHtml;
      }
    }
    this._refreshChallengeHUD();
  }

  _updatePlayer(dt) {
    const p = this.player;

    // Arrow key aiming fallback (great for laptops / touchpads / iframe play!)
    const turnSpd = 2.4;
    if (this.keys['ArrowLeft']) p.yaw += turnSpd * dt;
    if (this.keys['ArrowRight']) p.yaw -= turnSpd * dt;
    if (this.keys['ArrowUp']) p.pitch = Math.min(1.25, p.pitch + 1.6 * dt);
    if (this.keys['ArrowDown']) p.pitch = Math.max(-1.25, p.pitch - 1.6 * dt);

    // Subtle CoD Mobile touch aim-assist magnetism when aiming closely at an alien
    if (this.touchMode && (this.touchFiring || this.touchAds)) {
      let bestAngleDiff = 0.14;
      let targetYaw = null;
      for (const a of this.aliens) {
        if (a.hp <= 0) continue;
        const dx = a.x - p.x;
        const dz = a.z - p.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 28 || dist < 0.8) continue;
        const desiredYaw = Math.atan2(-dx, -dz);
        let diff = desiredYaw - p.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        if (Math.abs(diff) < bestAngleDiff) {
          bestAngleDiff = Math.abs(diff);
          targetYaw = diff;
        }
      }
      if (targetYaw !== null) {
        p.yaw += targetYaw * Math.min(1, dt * 6.5);
      }
    }

    // ADS Smooth Blend (desktop RMB or mobile ADS toggle)
    const wantAds = (this.rightMouseDown || this.touchAds) && !this.reloading && p.sliding <= 0;
    this.adsBlend += ((wantAds ? 1 : 0) - this.adsBlend) * Math.min(1, dt * 14);

    // Movement Input (WASD + Virtual Analog Joystick)
    let fwd = this.touchMoveY;
    let strafe = this.touchMoveX;
    if (this.keys['KeyW']) fwd += 1;
    if (this.keys['KeyS']) fwd -= 1;
    if (this.keys['KeyD']) strafe += 1;
    if (this.keys['KeyA']) strafe -= 1;

    const inputLen = Math.hypot(fwd, strafe);
    if (inputLen > 1) { fwd /= inputLen; strafe /= inputLen; }

    this.sprinting = (Boolean(this.keys['ShiftLeft'] || this.keys['ShiftRight']) || this.touchSprint) && fwd > 0.3 && !wantAds && !p.crouching;

    const sinY = Math.sin(p.yaw);
    const cosY = Math.cos(p.yaw);
    // Forward is (-sinY, -cosY), Right is (cosY, -sinY)
    const dirX = -sinY * fwd + cosY * strafe;
    const dirZ = -cosY * fwd - sinY * strafe;

    const staminMult = this.upgrades.stamin_up ? 1.25 : 1.0;

    // Double Dash & Double Jump visual animation decay
    if (p.dashAnim > 0) p.dashAnim = Math.max(0, p.dashAnim - dt);
    if (p.doubleJumpAnim > 0) p.doubleJumpAnim = Math.max(0, p.doubleJumpAnim - dt);
    if (this.upgrades.double_dash && (p.dashCharges || 0) < (p.dashMaxCharges || DOUBLE_DASH_CHARGES)) {
      p.dashRechargeTimer -= dt;
      if (p.dashRechargeTimer <= 0) {
        p.dashCharges = Math.min(p.dashMaxCharges || DOUBLE_DASH_CHARGES, (p.dashCharges || 0) + 1);
        p.dashRechargeTimer = p.dashCharges < (p.dashMaxCharges || DOUBLE_DASH_CHARGES) ? DOUBLE_DASH_COOLDOWN : 0;
      }
    }

    if (p.dashing > 0) {
      p.dashing = Math.max(0, p.dashing - dt);
      const dashRatio = p.dashing / DOUBLE_DASH_DURATION;
      const dashSpd = DOUBLE_DASH_SPEED * (0.72 + 0.42 * dashRatio) * (this.upgrades.stamin_up ? 1.15 : 1.0);
      p.vx = p.dashDirX * dashSpd;
      p.vz = p.dashDirZ * dashSpd;
    } else if (p.sliding > 0) {
      p.sliding = Math.max(0, p.sliding - dt);
      const slideSpd = (12.8 + p.sliding * 4.5) * staminMult;
      p.vx = p.slideDirX * slideSpd;
      p.vz = p.slideDirZ * slideSpd;
    } else {
      let targetSpd = 6.6;
      if (this.sprinting) targetSpd = 10.2 * staminMult;
      else if (p.crouching) targetSpd = 3.8;
      else if (wantAds) targetSpd = 4.5;

      const accel = p.grounded ? 14 : 4.5;
      p.vx += (dirX * targetSpd - p.vx) * Math.min(1, dt * accel);
      p.vz += (dirZ * targetSpd - p.vz) * Math.min(1, dt * accel);
    }

    // Gravity, Smooth Sub-Stepped Protective Wall Sliding & Vertical Physics
    p.vy -= JUMP_GRAVITY * dt;
    const moved = resolveSmoothMovement(p.x, p.y, p.z, p.vx, p.vz, dt, 0.44, 0.58);
    p.x = moved.x;
    p.z = moved.z;
    p.vx = moved.vx;
    p.vz = moved.vz;

    const floorY = getFloorHeightAt(p.x, p.y, p.z, 0.44);
    p.y += p.vy * dt;
    if (p.y > ARENA_CEILING_Y) {
      p.y = ARENA_CEILING_Y;
      if (p.vy > 0) p.vy = 0;
    }
    if (p.y <= floorY) {
      p.y = floorY;
      p.vy = 0;
      p.grounded = true;
      p.doubleJumpUsed = false;
    } else {
      p.grounded = false;
    }

    // Smooth crouch / slide / dash camera height
    const targetEye = p.dashing > 0 ? 1.44 : p.sliding > 0 ? 0.92 : p.crouching ? 1.08 : 1.62;
    p.eyeHeight += (targetEye - p.eyeHeight) * Math.min(1, dt * 15);
    document.getElementById('tb-slide')?.classList.toggle('dashing', p.dashing > 0);
    document.getElementById('tb-jump')?.classList.toggle('double-jumping', p.doubleJumpAnim > 0.05);

    // Weapon bob & footsteps
    const horizSpd = Math.hypot(p.vx, p.vz);
    this.moveAmt = Math.min(1, horizSpd / 9);
    if (p.grounded && horizSpd > 1.2 && p.sliding <= 0 && p.dashing <= 0) {
      this.walkCycle += dt * (this.sprinting ? 13.5 : 9.2);
      p.footstepTimer -= dt;
      if (p.footstepTimer <= 0) {
        this.audio.playFootstep(this.sprinting);
        p.footstepTimer = this.sprinting ? 0.31 : 0.44;
      }
    }

    // CoD Health Regeneration (4s delay after taking damage; 25% slower regen rate)
    if (!this.isMultiplayer && p.hp < p.maxHp) {
      p.regenDelay -= dt;
      if (p.regenDelay <= 0) {
        const prevInt = Math.ceil(p.hp);
        const rate = (this.upgrades.jugger_core ? 32 : 20) * 0.75; // 24 / 15 HP/s
        p.hp = Math.min(p.maxHp, p.hp + rate * dt);
        if (Math.ceil(p.hp) !== prevInt || p.hp >= p.maxHp) {
          this._refreshHUD();
        }
      }
    }

    // Proximity 3D Wall-Buy Weapon Prompt (takes priority when near a mounted wall weapon!)
    const nearestWall = this._getNearestWallWeapon();
    this.activeWallBuy = nearestWall;
    const wallPrompt = document.getElementById('wallbuy-prompt');
    if (wallPrompt) {
      if (nearestWall) {
        const wep = WEAPONS[nearestWall.id];
        const owned = Boolean(this.unlockedWeapons[nearestWall.id]);
        const cost = owned ? nearestWall.ammoCost : wep.cost;
        const action = this.touchMode ? 'TAP' : '[E]';
        wallPrompt.textContent = owned
          ? `${action} AMMO · ${cost}`
          : `${action} ${wep.name} · ${cost}`;
        wallPrompt.classList.remove('hidden');
      } else {
        wallPrompt.classList.add('hidden');
      }
    }

    // Proximity 5-Tier Shield Vest Display Station (beside South Armory Box)
    const ss = MAP_CONFIG.shieldStation;
    const nearShield = Boolean(
      ss &&
      !nearestWall &&
      Math.hypot(p.x - ss.x, p.z - ss.z) <= ss.radius &&
      Math.abs(p.y - (ss.y || 0)) < 1.6
    );
    this.nearShieldStation = nearShield;
    const shieldPrompt = document.getElementById('shield-prompt');
    if (shieldPrompt) {
      const curTier = p.shieldTier || 0;
      const maxSh = p.maxShield || 0;
      const curSh = p.shield || 0;
      const needsRefill = curTier >= SHIELD_VEST_MAX_TIER && curSh < maxSh;
      if (nearShield && (curTier < SHIELD_VEST_MAX_TIER || needsRefill)) {
        const action = this.touchMode ? 'TAP' : '[E]';
        shieldPrompt.textContent = needsRefill
          ? `${action} REFILL · ${SHIELD_VEST_COST}`
          : `${action} SHIELD T${curTier + 1} · ${SHIELD_VEST_COST}`;
        shieldPrompt.classList.remove('hidden');
      } else {
        shieldPrompt.classList.add('hidden');
      }
    }

    // Proximity Long Armory Weapons Table Prompt
    const nearKiosk = !nearestWall && !nearShield && this._isNearArmoryTable(p, 2.9);
    const kioskPrompt = document.getElementById('kiosk-prompt');
    if (kioskPrompt) kioskPrompt.classList.toggle('hidden', !nearKiosk);

    // Update Camera with FOV kick, ADS zoom, strafe roll & screen shake
    const wep = WEAPONS[this.weaponId];
    const dashFovBoost = p.dashAnim > 0 ? Math.min(1, p.dashAnim / 0.30) * (p.dashCombo >= 2 ? 22 : 16) : 0;
    const jumpFovBoost = p.doubleJumpAnim > 0 ? Math.min(1, p.doubleJumpAnim / 0.55) * 10 : 0;
    const baseFov = (this.sprinting ? 82 : p.sliding > 0 ? 85 : 74) + dashFovBoost + jumpFovBoost;
    const targetFov = baseFov + (wep.adsZoom - baseFov) * this.adsBlend;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * (p.dashing > 0 ? 22 : 12));

    const targetRoll = p.dashing > 0
      ? (p.dashTiltDir || 1) * 0.11
      : (p.sliding > 0 ? 0.08 : -strafe * 0.025);
    this.camera.roll += (targetRoll - this.camera.roll) * Math.min(1, dt * (p.dashing > 0 ? 18 : 10));

    const shakeX = this.screenShake > 0 ? (Math.random() - 0.5) * this.screenShake * 0.12 : 0;
    const shakeY = this.screenShake > 0 ? (Math.random() - 0.5) * this.screenShake * 0.12 : 0;
    this.camera.x = p.x + shakeX;
    this.camera.y = p.y + p.eyeHeight + shakeY;
    this.camera.z = p.z;
    this.camera.yaw = p.yaw;
    this.camera.pitch = p.pitch;
  }

  _isNearArmoryTable(p, maxDist = 2.9) {
    const ak = MAP_CONFIG.armoryKiosk;
    if (!ak || !p) return false;
    const tx = ak.tableX ?? ak.x;
    const tz = ak.tableZ ?? ak.z;
    const halfW = (ak.tableW || 6.6) * 0.5;
    const closestX = Math.max(tx - halfW, Math.min(p.x, tx + halfW));
    return Math.hypot(p.x - closestX, p.z - tz) <= maxDist && Math.abs((p.y || 0) - (ak.y || 0)) < 1.8;
  }

  _updateSoloAI(dt) {
    // Wave progression (7s intermission through Round 15, shortening to 4s after Round 15)
    const activeCap = Math.min(32, 16 + Math.floor(this.wave / 4));
    const pillEl = document.getElementById('intermission-pill');
    const numEl = document.getElementById('inter-num');
    const fillEl = document.getElementById('inter-fill');
    const nextLblEl = document.getElementById('inter-next-label');
    if (this.betweenWaveTimer > 0) {
      this.betweenWaveTimer -= dt;
      const secs = Math.max(1, Math.ceil(this.betweenWaveTimer));
      if (pillEl) {
        pillEl.classList.remove('hidden');
        pillEl.classList.toggle('urgent', secs <= 3);
      }
      if (fillEl) {
        const pct = Math.max(0, Math.min(100, (this.betweenWaveTimer / Math.max(1, this.betweenWaveDuration || 7)) * 100));
        fillEl.style.width = `${pct.toFixed(1)}%`;
      }
      if (secs !== this._lastCountdownSec && this.betweenWaveTimer > 0) {
        this._lastCountdownSec = secs;
        if (numEl) {
          numEl.textContent = String(secs);
          numEl.classList.remove('tick-pop');
          void numEl.offsetWidth;
          numEl.classList.add('tick-pop');
        }
        if (secs <= 3) {
          this.audio.playCountdownTick(secs);
        }
      }
      if (this.betweenWaveTimer <= 0) {
        this._lastCountdownSec = 0;
        if (pillEl) {
          pillEl.classList.add('hidden');
          pillEl.classList.remove('urgent');
        }
        this._startSoloWave(this.wave + 1);
      }
    } else {
      const overlapThreshold = getWaveOverlapKillThreshold(this.waveTotal || 1);
      const reachedOverlap = !this.isSoloBossRound && this.waveTotal > 0 && this.waveKills >= overlapThreshold;
      const clearedAll = this.waveRemaining === 0 && (this.overlapRemaining || 0) === 0 && this.aliens.length === 0;

      if (reachedOverlap) {
        this.audio.stopBossMusic();
        this._autoCollectRoundEndDrops();
        this._advanceChallenge('rounds_cleared', 1);
        const nextWave = this.wave + 1;
        const nextBoss = getBossForWave(nextWave);
        const nextBossSpec = nextBoss ? ALIEN_TYPES[nextBoss] : null;
        const nextIsSoloBoss = Boolean(nextBossSpec && nextBossSpec.soloRound);
        if (!nextIsSoloBoss && this.waveRemaining > 0) {
          this.overlapRemaining = (this.overlapRemaining || 0) + this.waveRemaining;
          this.overlapWave = this.wave;
        }
        const hadStragglers = this.aliens.length > 0;
        this._pushKillFeed(
          `ROUND ${this.wave} 90% CLEARED — OVERLAPPING INTO ROUND ${nextWave}!`,
          '#38bdf8'
        );
        this.audio.playBattleVoice(nextBoss ? 'boss_incoming' : 'wave_clear');
        this._startSoloWave(nextWave, { overlapped: hadStragglers && !nextIsSoloBoss });
      } else if (clearedAll) {
        this.audio.stopBossMusic();
        this._autoCollectRoundEndDrops();
        const intermissionSec = getWaveIntermissionDuration(this.wave);
        this.betweenWaveTimer = intermissionSec;
        this.betweenWaveDuration = intermissionSec;
        this._lastCountdownSec = Math.ceil(intermissionSec);
        this._advanceChallenge('rounds_cleared', 1);
        const nextWave = this.wave + 1;
        const nextBoss = getBossForWave(nextWave);
        if (nextLblEl) nextLblEl.textContent = `ROUND ${nextWave}`;
        if (numEl) {
          numEl.textContent = String(Math.ceil(intermissionSec));
          numEl.classList.remove('tick-pop');
          void numEl.offsetWidth;
          numEl.classList.add('tick-pop');
        }
        if (fillEl) fillEl.style.width = '100%';
        if (pillEl) {
          pillEl.classList.remove('hidden', 'urgent');
        }
        this.audio.playBattleVoice(nextBoss ? 'boss_incoming' : 'wave_clear');
      } else if (((this.overlapRemaining || 0) > 0 || this.waveRemaining > 0) && this.aliens.length < activeCap) {
        this.waveSpawnTimer -= dt;
        if (this.waveSpawnTimer <= 0) {
          if ((this.overlapRemaining || 0) > 0) {
            this._spawnSoloAlien(null, null, this.overlapWave || Math.max(1, this.wave - 1));
            this.overlapRemaining -= 1;
          } else {
            this._spawnSoloAlien();
            this.waveRemaining -= 1;
          }
          this.waveSpawnTimer = Math.max(0.22, 1.15 - this.wave * 0.04);
        }
      }
    }

    // Alien AI steering, predatory lunges, boss abilities & ranged barrages
    for (const a of [...this.aliens]) {
      if (a.hitFlash > 0) a.hitFlash = Math.max(0, a.hitFlash - dt * 6);
      if (a.frozenTimer > 0) {
        a.frozenTimer = Math.max(0, a.frozenTimer - dt);
        if (Math.random() < 0.16) {
          this.renderer.spawnSparks(
            a.x + (Math.random() - 0.5) * a.radius,
            a.y + Math.random() * a.height,
            a.z + (Math.random() - 0.5) * a.radius,
            [0.45, 0.90, 1.0],
            1
          );
        }
        continue;
      }
      if (a.revealTimer > 0) {
        a.revealTimer = Math.max(0, a.revealTimer - dt);
        continue;
      }
      let isShocked = false;
      if (a.shockTimer > 0) {
        isShocked = true;
        a.shockTimer = Math.max(0, a.shockTimer - dt);
        a.shockTickTimer = (a.shockTickTimer !== undefined ? a.shockTickTimer : SHOCK_TICK_INTERVAL) - dt;
        if (Math.random() < 0.42) {
          this.renderer.spawnSparks(
            a.x + (Math.random() - 0.5) * Math.max(0.7, a.radius),
            a.y + (0.25 + Math.random() * 0.65) * a.height,
            a.z + (Math.random() - 0.5) * Math.max(0.7, a.radius),
            Math.random() < 0.3 ? [1.0, 0.96, 0.55] : [0.24, 0.94, 1.0],
            2
          );
        }
        if (a.shockTickTimer <= 0) {
          a.shockTickTimer = SHOCK_TICK_INTERVAL;
          const chainPeers = a.shockChainId
            ? this.aliens.filter((other) => other.id !== a.id && other.hp > 0 && other.shockChainId === a.shockChainId && other.shockTimer > 0).length
            : 0;
          const tickDmg = SHOCK_TICK_DAMAGE + chainPeers * 6;
          if (this._shockArcSfxCooldown <= 0) {
            this.audio.playShockArc();
            this._shockArcSfxCooldown = 0.24;
          }
          const killedByShock = this._applySoloAlienHit(
            a,
            { id: 'pulse_rifle', damage: tickDmg, headshotMult: 1 },
            0,
            false,
            a.x,
            a.y + a.height * 0.55,
            a.z,
            0,
            0.2,
            0
          );
          if (killedByShock) {
            this._advanceChallenge('explosive_kills', 1);
            continue;
          }
        }
        // Regular enemies lock up in electric convulsions; bosses remain heavily slowed
        if (!a.boss) {
          a.attackAnim = 0;
          continue;
        }
      }
      if (a.attackAnim > 0) a.attackAnim = Math.max(0, a.attackAnim - dt * 2.5);
      if (a.attackTimer > 0) a.attackTimer -= dt;
      if (a.lungeTimer > 0) a.lungeTimer = Math.max(0, a.lungeTimer - dt);
      if (a.lungeCooldown > 0) a.lungeCooldown -= dt;

      // Boss 2 (Broodmother) periodically spawns additional Flesheater Spiders!
      if (a.summonsMites) {
        a.summonCooldown = (a.summonCooldown || 5.0) - dt;
        if (a.summonCooldown <= 0 && this.aliens.length < Math.max(24, activeCap)) {
          a.summonCooldown = 6.5;
          this._spawnSoloAlien('flesheater_spider', a);
        }
      }

      const dx = this.player.x - a.x;
      const dz = this.player.z - a.z;
      const dist = Math.max(0.01, Math.hypot(dx, dz));
      const moveRadius = a.collisionRadius || a.radius;
      const t = this.renderer.time;

      // Mother of Nothing: lunges every 3.5 seconds with her distinct grotesque smile!
      if (a.type === 'mother_of_nothing' && a.lungeCooldown <= 0 && !isShocked) {
        a.lungeTimer = a.lungeDuration || 0.88;
        a.lungeCooldown = a.lungeInterval || 3.5;
        const spatial = this._getSpatialAudio(a.x, a.z);
        this.audio.playAlienSound('mother_of_nothing', 'lunge', spatial);
        if (dist < 10.5 && this.horrorStingerCooldown <= 0) {
          this.audio.playHorrorStinger(Math.min(1.0, (11.0 - dist) / 6.5), spatial.pan);
          this.jumpscareFlash = Math.max(this.jumpscareFlash, 0.52);
          this.horrorStingerCooldown = 3.2;
        }
      } else if (!a.ranged && !a.crawler && !isShocked && dist < 8.8 && dist > a.attackRange * 1.1 && a.lungeCooldown <= 0) {
        // Predatory ambush lunge! Melee monsters suddenly screech & burst-charge straight at your face!
        a.lungeTimer = a.boss ? 0.68 : 0.52;
        a.lungeCooldown = (a.type === 'reaper' ? 2.2 : a.boss ? 3.2 : 2.5) + Math.random() * 2.0;
        const spatial = this._getSpatialAudio(a.x, a.z);
        this.audio.playAlienSound(a.type, 'lunge', spatial);
        if (a.type !== 'maul_unending' && dist < 6.5 && this.horrorStingerCooldown <= 0) {
          this.audio.playHorrorStinger(Math.min(1.0, (7.0 - dist) / 4.2), spatial.pan);
          this.jumpscareFlash = Math.max(this.jumpscareFlash, 0.72);
          this.horrorStingerCooldown = 3.8;
        }
      }

      const stopDist = (a.type === 'mother_of_nothing' && a.lungeTimer > 0)
        ? (a.meleeRange || 2.6) * 0.72
        : a.ranged ? 11.5 : a.attackRange * 0.8;
      const baseSpeedMult = a.lungeTimer > 0
        ? (a.type === 'mother_of_nothing' ? 2.15 : a.type === 'reaper' ? 1.92 : a.boss ? 1.68 : 1.85)
        : 1.0;
      const speedMult = isShocked ? baseSpeedMult * 0.45 : baseSpeedMult;

      if (a.flying) {
        // Plasma Wasps & Boss VII Void Overlord swoop & weave through 3D airspace
        const weave = Math.sin(t * (a.boss ? 3.2 : 5.2) + a.animOffset) * 0.62;
        if (dist > stopDist) {
          const nx = (dx / dist) - (dz / dist) * weave;
          const nz = (dz / dist) + (dx / dist) * weave;
          const len = Math.max(0.01, Math.hypot(nx, nz));
          const col = resolveHorizontalCollision(
            a.x + (nx / len) * a.speed * speedMult * dt, a.y, a.z + (nz / len) * a.speed * speedMult * dt, moveRadius, 0.75
          );
          a.x = col.x;
          a.z = col.z;
        }
        const floorY = getFloorHeightAt(a.x, a.y, a.z, moveRadius);
        const swoopY = dist < 7.5 && !a.ranged
          ? this.player.y + 1.25 + Math.sin(t * 7.5 + a.animOffset) * 0.35
          : Math.max(floorY + 1.7, a.hoverHeight + Math.sin(t * 3.8 + a.animOffset) * 0.75);
        a.y += (Math.min(6.0, swoopY) - a.y) * Math.min(1, dt * 4.2);
      } else {
        if (dist > stopDist) {
          // Erratic lateral weave for Skitterfiends, Reaper & 15% slower Xeno-Mites!
          const weave = a.lungeTimer > 0 ? 0.08 : (
            a.type === 'skitter' || a.type === 'reaper'
              ? Math.sin(t * 7.5 + a.animOffset) * 0.52
              : a.crawler ? Math.sin(t * 8.9 + a.animOffset) * 0.55 : 0
          );
          const nx = (dx / dist) - (dz / dist) * weave;
          const nz = (dz / dist) + (dx / dist) * weave;
          const len = Math.max(0.01, Math.hypot(nx, nz));
          const col = resolveHorizontalCollision(
            a.x + (nx / len) * a.speed * speedMult * dt,
            a.y,
            a.z + (nz / len) * a.speed * speedMult * dt,
            moveRadius,
            0.75
          );
          a.x = col.x;
          a.z = col.z;
        }
        const floorY = getFloorHeightAt(a.x, a.y, a.z, moveRadius);
        if (a.crawler) {
          // Mites & Flesheater Spiders pounce directly toward the player's visor when close
          a.hopCooldown -= dt;
          if (a.y <= floorY + 0.02 && dist < 8.0 && a.hopCooldown <= 0) {
            a.hopVel = 4.9;
            a.lungeTimer = 0.40;
            a.hopCooldown = 1.45 + Math.random() * 1.4;
            const spatial = this._getSpatialAudio(a.x, a.z);
            this.audio.playAlienSound(a.type, 'lunge', spatial);
          }
          a.hopVel -= 16.5 * dt;
          a.y += a.hopVel * dt;
          if (a.y <= floorY) {
            a.y = floorY;
            a.hopVel = 0;
          }
        } else {
          a.y = floorY;
        }
      }

      const attackDist = a.flying
        ? Math.hypot(dx, (this.player.y + 1.1) - (a.y + a.height * 0.5), dz)
        : dist;
      if (attackDist <= a.attackRange && a.attackTimer <= 0) {
        a.attackTimer = a.attackCooldown;
        a.attackAnim = 1.0;
        const spatial = this._getSpatialAudio(a.x, a.z);

        if (a.ranged && !(a.meleeRange && attackDist <= a.meleeRange)) {
          this.audio.playAlienSound(a.type, 'spit', spatial);
          const burst = a.burstCount || 1;
          const baseYaw = Math.atan2(dx, dz);
          const spawnY = Math.min(
            a.y + a.height * (a.type === 'mother_of_nothing' ? 0.86 : a.type === 'hollow_celestial' ? 0.86 : a.type === 'broodmother' ? 0.46 : 0.62),
            (MAP_CONFIG.wallHeight || 8.4) - 0.6
          );
          const dy = (this.player.y + 1.15) - spawnY;
          const horiz = Math.max(0.1, dist);
          const pitch = Math.atan2(dy, horiz);
          const projSpd = a.type === 'mother_of_nothing' ? 14.5 : a.type === 'hollow_celestial' ? 14.1 : a.boss ? 12.8 : 11.4;
          const projCol = a.type === 'mother_of_nothing'
            ? [0.46, 1.0, 0.14, 1.0]
            : a.type === 'hollow_celestial'
            ? [1.0, 0.80, 0.28, 1.0]
            : a.type === 'overlord'
            ? [1.0, 0.22, 0.82, 1.0]
            : [1, 1, 1, 1];
          for (let b = 0; b < burst; b++) {
            const spreadAng = burst > 1 ? ((b / (burst - 1)) - 0.5) * 0.34 : 0;
            const ang = baseYaw + spreadAng;
            const cp = Math.cos(pitch);
            this.projectiles.push({
              kind: 'acid',
              x: a.x,
              y: spawnY,
              z: a.z,
              vx: Math.sin(ang) * cp * projSpd,
              vy: Math.sin(pitch) * projSpd,
              vz: Math.cos(ang) * cp * projSpd,
              damage: a.type === 'mother_of_nothing' ? (a.poisonDamage || 18) : a.damage,
              size: a.type === 'mother_of_nothing' ? 0.88 : a.boss ? 0.92 : 0.65,
              color: projCol,
              life: 3.6,
            });
          }
        } else {
          this.audio.playAlienSound(a.type, 'attack', spatial);
          this._damageLocalPlayer(a.damage, a.x, a.z, true);
        }
      }
    }
  }

  _getSpatialAudio(x, z) {
    const dx = x - this.player.x;
    const dz = z - this.player.z;
    const dist = Math.max(0.1, Math.hypot(dx, dz));
    // Camera right vector for yaw (forward is -sin(yaw), -cos(yaw); right is cos(yaw), -sin(yaw))
    const rx = Math.cos(this.player.yaw);
    const rz = -Math.sin(this.player.yaw);
    const pan = Math.max(-0.92, Math.min(0.92, (dx * rx + dz * rz) / dist));
    const vol = Math.max(0.28, Math.min(1.22, 1.25 - dist * 0.042));
    return { pan, vol };
  }

  _damageLocalPlayer(amount, srcX, srcZ, isMelee = false) {
    if (this.immunityTimer > 0) {
      // Full 5-second Aegis Immunity: deflect all incoming damage!
      this.shieldFlash = Math.max(this.shieldFlash || 0, 0.35);
      return;
    }
    let remDmg = amount;
    let shieldAbsorbed = false;
    if ((this.player.shield || 0) > 0) {
      const prevShield = this.player.shield;
      const absorbed = Math.min(this.player.shield, remDmg);
      this.player.shield = Math.max(0, this.player.shield - absorbed);
      remDmg -= absorbed;
      shieldAbsorbed = true;
      const prevTierIdx = Math.ceil(prevShield / SHIELD_VEST_PER_TIER);
      const newTierIdx = Math.ceil(this.player.shield / SHIELD_VEST_PER_TIER);
      const broken = this.player.shield <= 0;
      const tierCracked = !broken && newTierIdx < prevTierIdx;
      this.shieldFlash = 1.0;
      if (broken) {
        this.shieldBreakFlash = 1.0;
      } else if (tierCracked) {
        this.shieldCrackFlash = 0.92;
      }
      this.audio.playShieldHit(broken, newTierIdx, tierCracked);
    }

    if (remDmg > 0) {
      this.player.hp -= remDmg;
      this.player.regenDelay = this.upgrades.jugger_core ? 2.6 : 4.0;
      this.damageFlash = 1.0;
    }
    this.damageDirTimer = 1.1;
    this.damageAngle = Math.atan2(-(srcX - this.player.x), -(srcZ - this.player.z));
    this.screenShake = Math.max(this.screenShake, isMelee ? (remDmg > 0 ? 0.56 : 0.34) : (remDmg > 0 ? 0.35 : 0.22));
    if (isMelee && remDmg > 0) {
      this.clawSlashTimer = 0.72;
      this.clawSlashDir = Math.random() < 0.5 ? 1 : -1;
      this.audio.playClawSlash();
      this.renderer.addVisorBloodSplatter(1.45);
    }
    if (remDmg > 0 || !shieldAbsorbed) {
      this.audio.playPlayerHurt();
    }

    if (this.player.hp <= 0) {
      if (this.upgrades.revival_bandage > 0) {
        // Consume Revival Bandage: full HP restore, 3s immunity, shockwave knockback!
        this.upgrades.revival_bandage = 0;
        this.player.hp = this.player.maxHp;
        this.player.regenDelay = 0;
        this.immunityTimer = Math.max(this.immunityTimer || 0, REVIVAL_IMMUNITY_DURATION);
        this.damageFlash = 0;
        this.screenShake = 0.45;
        this.audio.playUpgradeSfx('upgrade_revive');
        this.audio.playBattleVoice('hp_recovered');
        // Knock back nearby aliens with sterile shockwave
        if (this.aliens) {
          for (const a of this.aliens) {
            if (a.hp <= 0) continue;
            const dx = a.x - this.player.x;
            const dz = a.z - this.player.z;
            const dist = Math.hypot(dx, dz);
            if (dist < 9.5 && dist > 0.01) {
              const push = (9.5 - dist) * 0.72;
              a.x += (dx / dist) * push;
              a.z += (dz / dist) * push;
            }
          }
        }
        this.renderer.spawnSparks(this.player.x, this.player.y + 1.0, this.player.z, [1.0, 0.98, 0.98], 18);
        this.renderer.spawnSparks(this.player.x, this.player.y + 1.0, this.player.z, [0.95, 0.12, 0.14], 16);
        this._showMedal('✚ REVIVAL BANDAGE TRIGGERED!', 'FULL HP RESTORED + 3s IMMUNITY (RE-BUY IN ARMORY FOR 500 PTS)', '#ef4444');
        this._refreshHUD();
        return;
      }
      this.player.hp = 0;
      this.mode = 'gameover';
      this.audio.stopBossMusic();
      this.audio.playBattleVoice('kia');
      if (document.pointerLockElement) document.exitPointerLock?.();
      const trophyCount = (this.collectedTrophies || []).reduce((sum, t) => sum + (t.count || 1), 0);
      document.getElementById('go-stats').innerHTML = `
        <div>ROUND REACHED: <strong>${this.wave}</strong></div>
        <div>ALIENS SLAIN: <strong>${this.player.kills}</strong> (${this.player.headshots} HEADSHOTS)</div>
        <div>BOSS TROPHIES: <strong>${trophyCount}</strong> · GOLD COINS: <strong>${this.player.coins || 0}</strong></div>
        <div>CHALLENGES COMPLETED: <strong>${this.challengesCompleted}</strong></div>
        <div>TOTAL SCORE: <strong>${this.player.totalScore.toLocaleString()}</strong></div>
      `;
      this._showOverlay('gameover');
    }
    this._refreshHUD();
  }

  // Real-time Tactical Battlefield Detection Engine driving live Sgt. Vance battle voice callouts!
  _updateLiveBattleDetection(dt) {
    this._voiceDetectTimer -= dt;
    if (this._voiceDetectTimer > 0) return;
    this._voiceDetectTimer = 0.28;

    const hpRatio = this.player.hp / Math.max(1, this.player.maxHp);
    if (hpRatio > 0 && hpRatio < 0.28) {
      this._wasCriticalHp = true;
      this.audio.playBattleVoice('low_hp');
    } else if (this._wasCriticalHp && hpRatio >= 0.85) {
      this._wasCriticalHp = false;
      this.audio.playBattleVoice('hp_recovered');
    }

    if (!this.aliens || this.aliens.length === 0) return;

    // Player horizontal look forward & right unit vectors
    const fx = -Math.sin(this.camera.yaw);
    const fz = -Math.cos(this.camera.yaw);
    const rx = Math.cos(this.camera.yaw);
    const rz = -Math.sin(this.camera.yaw);

    let behindThreat = false;
    let leftFlankThreat = false;
    let rightFlankThreat = false;
    let closeSwarmCount = 0;
    let closeFlyers = 0;
    let closeCrawlers = 0;
    let bossHalfTriggered = false;

    for (const a of this.aliens) {
      if (a.hp <= 0) continue;
      const dx = a.x - this.player.x;
      const dz = a.z - this.player.z;
      const dist = Math.hypot(dx, dz);

      if (a.boss && a.maxHp > 0 && a.hp <= a.maxHp * 0.5 && !this._bossHalfAnnounced.has(a.id)) {
        this._bossHalfAnnounced.add(a.id);
        bossHalfTriggered = true;
      }

      if (dist < 9.5) closeSwarmCount++;
      if (a.flying && dist < 14.5) closeFlyers++;
      if (a.crawler && dist < 7.8) closeCrawlers++;

      if (dist > 0.2 && dist < 6.8) {
        const nx = dx / dist;
        const nz = dz / dist;
        const fDot = nx * fx + nz * fz;
        const rDot = nx * rx + nz * rz;
        if (fDot < -0.35) {
          behindThreat = true;
        } else if (dist < 5.8 && Math.abs(rDot) > 0.72 && fDot < 0.45) {
          if (rDot < 0) leftFlankThreat = true;
          else rightFlankThreat = true;
        }
      }
    }

    // Dispatch highest-urgency live battlefield callout!
    if (bossHalfTriggered) {
      this.audio.playBattleVoice('boss_half_hp');
    } else if (behindThreat) {
      this.audio.playBattleVoice('behind_you');
    } else if (closeSwarmCount >= 4) {
      this.audio.playBattleVoice('swarm');
    } else if (leftFlankThreat) {
      this.audio.playBattleVoice('flank_left');
    } else if (rightFlankThreat) {
      this.audio.playBattleVoice('flank_right');
    } else if (closeFlyers >= 2) {
      this.audio.playBattleVoice('flyers');
    } else if (closeCrawlers >= 2) {
      this.audio.playBattleVoice('crawlers');
    }
  }

  _updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      if (pr.kind === 'acid') {
        pr.life -= dt;
        pr.x += pr.vx * dt;
        pr.y += pr.vy * dt;
        pr.z += pr.vz * dt;
        const hitWall = raycastMap(pr.x, pr.y, pr.z, pr.vx * dt, pr.vy * dt, pr.vz * dt, 0.65);
        if (Math.hypot(pr.x - this.player.x, pr.z - this.player.z) < 0.95 && Math.abs(pr.y - (this.player.y + 1.1)) < 1.1) {
          this._damageLocalPlayer(pr.damage, pr.x, pr.z);
          this.renderer.spawnSparks(pr.x, pr.y, pr.z, [0.46, 1.0, 0.05], 12);
          this.projectiles.splice(i, 1);
        } else if (pr.life <= 0 || pr.y <= 0.05 || hitWall.hit) {
          this.renderer.spawnSparks(pr.x, Math.max(0.1, pr.y), pr.z, [0.46, 1.0, 0.05], 10);
          this.projectiles.splice(i, 1);
        }
      } else if (pr.kind === 'rpg_rocket') {
        pr.life -= dt;
        const stepLen = Math.hypot(pr.vx * dt, pr.vy * dt, pr.vz * dt);
        const dirX = pr.vx / Math.max(0.001, Math.hypot(pr.vx, pr.vy, pr.vz));
        const dirY = pr.vy / Math.max(0.001, Math.hypot(pr.vx, pr.vy, pr.vz));
        const dirZ = pr.vz / Math.max(0.001, Math.hypot(pr.vx, pr.vy, pr.vz));
        const hitWall = raycastMap(pr.x, pr.y, pr.z, dirX, dirY, dirZ, stepLen + 0.45);
        pr.x += pr.vx * dt;
        pr.y += pr.vy * dt;
        pr.z += pr.vz * dt;
        // Blazing rocket booster trail sparks
        this.renderer.spawnSparks(pr.x, pr.y, pr.z, [1.0, 0.56, 0.14], 2);

        let impactAlien = false;
        for (const a of this.aliens) {
          if (a.hp <= 0) continue;
          if (
            Math.hypot(a.x - pr.x, a.z - pr.z) < (a.radius || 0.6) + 0.75 &&
            pr.y >= a.y - 0.3 &&
            pr.y <= a.y + a.height + 0.4
          ) {
            impactAlien = true;
            break;
          }
        }
        const fy = getFloorHeightAt(pr.x, pr.y, pr.z, 0.2);
        if (pr.life <= 0 || hitWall.hit || impactAlien || pr.y <= fy + 0.12) {
          const ex = hitWall.hit ? hitWall.x : pr.x;
          const ey = hitWall.hit ? hitWall.y : Math.max(fy + 0.2, pr.y);
          const ez = hitWall.hit ? hitWall.z : pr.z;
          const radius = pr.blastRadius || 8.5;
          this.audio.playExplosion();
          this.renderer.spawnExplosion(ex, ey, ez, [1.0, 0.42, 0.06]);
          this.renderer.setDynamicLight(ex, ey + 1.2, ez, [1.0, 0.55, 0.12], 18.0);
          this.screenShake = Math.max(this.screenShake, 0.68);
          let rpgKills = 0;
          const netHits = [];
          for (const a of [...this.aliens]) {
            const d = Math.hypot(a.x - ex, a.z - ez);
            if (d <= radius) {
              const falloff = Math.max(0.35, 1 - (d / (radius * 1.15)));
              const dmg = Math.round((pr.damage || 340) * falloff);
              if (this.isMultiplayer) {
                netHits.push({ targetKind: 'alien', targetId: a.id, headshot: false, hx: a.x, hy: a.y + 1, hz: a.z });
              } else {
                const killed = this._applySoloAlienHit(
                  a,
                  { id: 'rpg', damage: dmg, headshotMult: 1 },
                  0,
                  false,
                  a.x,
                  a.y + a.height * 0.5,
                  a.z,
                  (a.x - ex) / Math.max(0.1, d),
                  0.4,
                  (a.z - ez) / Math.max(0.1, d)
                );
                if (killed) {
                  rpgKills++;
                  this._advanceChallenge('explosive_kills', 1);
                }
              }
            }
          }
          if (this.isMultiplayer && netHits.length > 0) {
            this.net.sendShoot('rpg', netHits);
          }
          if (rpgKills >= 2) {
            this.audio.playBattleVoice('frag_multikill');
          }
          this.projectiles.splice(i, 1);
        }
      } else if (pr.kind === 'grenade') {
        pr.fuse -= dt;
        pr.vy -= 18 * dt;
        pr.x += pr.vx * dt;
        pr.y += pr.vy * dt;
        pr.z += pr.vz * dt;
        if (Math.random() < 0.45) {
          this.renderer.spawnSparks(pr.x, pr.y, pr.z, [1.0, 0.65, 0.14], 1);
        }
        const fy = getFloorHeightAt(pr.x, pr.y, pr.z, 0.2);
        if (pr.y < fy + 0.15) {
          pr.y = fy + 0.15;
          pr.vy *= -0.45;
          pr.vx *= 0.72;
          pr.vz *= 0.72;
        }
        if (pr.fuse <= 0) {
          this.audio.playExplosion();
          this.renderer.spawnExplosion(pr.x, pr.y, pr.z, [1.0, 0.48, 0.08]);
          this.screenShake = Math.max(this.screenShake, 0.55);
          let fragKills = 0;
          for (const a of [...this.aliens]) {
            const d = Math.hypot(a.x - pr.x, a.z - pr.z);
            if (d <= 7.2) {
              const dmg = Math.round(230 * (1 - d / 8.5));
              if (this.isMultiplayer) {
                this.net.sendShoot('pulse_rifle', [{ targetKind: 'alien', targetId: a.id, headshot: false, hx: a.x, hy: a.y + 1, hz: a.z }]);
              } else {
                const killed = this._applySoloAlienHit(a, { id: 'pulse_rifle', damage: dmg, headshotMult: 1 }, 0, false, a.x, a.y + 1, a.z, (a.x - pr.x) / Math.max(0.1, d), 0.3, (a.z - pr.z) / Math.max(0.1, d));
                if (killed) {
                  fragKills++;
                  this._advanceChallenge('explosive_kills', 1);
                }
              }
            }
          }
          if (fragKills >= 2) {
            this.audio.playBattleVoice('frag_multikill');
          }
          this.projectiles.splice(i, 1);
        }
      } else if (pr.kind === 'ice_grenade') {
        pr.fuse -= dt;
        pr.vy -= 17.5 * dt;
        pr.x += pr.vx * dt;
        pr.y += pr.vy * dt;
        pr.z += pr.vz * dt;
        // Shimmering ice-blue frost sparkles while arcing through the air
        if (Math.random() < 0.72) {
          this.renderer.spawnSparks(pr.x, pr.y, pr.z, [0.38, 0.88, 1.0], 2);
        }
        const fy = getFloorHeightAt(pr.x, pr.y, pr.z, 0.22);
        let impactAlien = false;
        for (const a of this.aliens) {
          if (a.hp <= 0) continue;
          if (Math.hypot(a.x - pr.x, a.z - pr.z) < (a.radius || 0.6) + 0.65 && Math.abs((a.y + a.height * 0.5) - pr.y) < a.height * 0.65 + 0.5) {
            impactAlien = true;
            break;
          }
        }
        if (pr.y < fy + 0.16) {
          pr.y = fy + 0.16;
          pr.vy *= -0.35;
          pr.vx *= 0.65;
          pr.vz *= 0.65;
        }
        if (pr.fuse <= 0 || impactAlien) {
          this.audio.playCryoExplosion();
          this.renderer.spawnFreezeExplosion(pr.x, pr.y, pr.z);
          this.screenShake = Math.max(this.screenShake, 0.42);
          this.freezeZones.push({
            x: pr.x,
            y: fy,
            z: pr.z,
            radius: CRYO_BLAST_RADIUS,
            life: CRYO_FREEZE_DURATION,
            maxLife: CRYO_FREEZE_DURATION,
          });
          if (this.isMultiplayer) {
            this.net.sendGrenade('ice_grenade', pr.x, pr.y, pr.z);
          } else {
            let frozenCount = 0;
            for (const a of [...this.aliens]) {
              if (a.hp <= 0) continue;
              const d = Math.hypot(a.x - pr.x, a.z - pr.z);
              if (d <= CRYO_BLAST_RADIUS) {
                a.frozenTimer = CRYO_FREEZE_DURATION;
                a.frozenPhase = (this.renderer.time * 8 + (a.animOffset || 0) * 6.28);
                frozenCount++;
                this.renderer.spawnSparks(a.x, a.y + a.height * 0.5, a.z, [0.45, 0.92, 1.0], 8);
                this._applySoloAlienHit(a, { id: 'pulse_rifle', damage: 45, headshotMult: 1 }, 0, false, a.x, a.y + 1, a.z, (a.x - pr.x) / Math.max(0.1, d), 0.25, (a.z - pr.z) / Math.max(0.1, d));
              }
            }
            if (frozenCount > 0) {
              this._advanceChallenge('cryo_freezes', frozenCount);
              this.scorePopups.push({
                pointsText: `❄ ${frozenCount} FROZEN!`,
                label: 'CRYO FREEZE (3s)',
                color: '#38bdf8',
                life: 1.6,
                maxLife: 1.6,
                offsetX: 0,
                offsetY: -16,
              });
            }
          }
          this.projectiles.splice(i, 1);
        }
      } else if (pr.kind === 'shock_grenade') {
        pr.fuse -= dt;
        pr.vy -= 17.8 * dt;
        pr.x += pr.vx * dt;
        pr.y += pr.vy * dt;
        pr.z += pr.vz * dt;
        // Crackling high-voltage cyan & gold sparks trailing the thrown shock grenade
        if (Math.random() < 0.82) {
          this.renderer.spawnSparks(
            pr.x, pr.y, pr.z,
            Math.random() < 0.28 ? [1.0, 0.95, 0.45] : [0.24, 0.94, 1.0],
            2
          );
        }
        const fy = getFloorHeightAt(pr.x, pr.y, pr.z, 0.22);
        let impactAlien = false;
        for (const a of this.aliens) {
          if (a.hp <= 0) continue;
          if (Math.hypot(a.x - pr.x, a.z - pr.z) < (a.radius || 0.6) + 0.72 && Math.abs((a.y + a.height * 0.5) - pr.y) < a.height * 0.65 + 0.55) {
            impactAlien = true;
            break;
          }
        }
        if (pr.y < fy + 0.16) {
          pr.y = fy + 0.16;
          pr.vy *= -0.38;
          pr.vx *= 0.68;
          pr.vz *= 0.68;
        }
        if (pr.fuse <= 0 || impactAlien) {
          this._detonateShockGrenade(pr.x, pr.y, pr.z, fy);
          this.projectiles.splice(i, 1);
        }
      } else if (pr.kind === 'gas_can') {
        pr.vy -= 17.5 * dt;
        pr.x += pr.vx * dt;
        pr.y += pr.vy * dt;
        pr.z += pr.vz * dt;
        // Trail dark gasoline droplets while the thrown gas can arcs through the air!
        if (Math.random() < 0.65) {
          this.renderer.spawnSparks(pr.x, pr.y, pr.z, [0.35, 0.25, 0.48], 2);
        }
        const fy = getFloorHeightAt(pr.x, pr.y, pr.z, 0.25);
        const clampedGas = clampToArenaBounds(pr.x, pr.z, 0.8);
        const clampedX = clampedGas.x;
        const clampedZ = clampedGas.z;
        if (pr.y <= fy + 0.22 || clampedGas.clamped) {
          const gz = {
            x: clampedX,
            y: fy,
            z: clampedZ,
            radius: 6.5,
            spread: 0.28,
            ignited: false,
            life: 14.0,
          };
          this.gasZones.push(gz);
          if (this._pendingGasThrow && !this._pendingGasThrow.targetZone) {
            this._pendingGasThrow.targetZone = gz;
          }
          this.renderer.spawnSparks(clampedX, fy + 0.15, clampedZ, [0.32, 0.55, 0.62], 14);
          this.projectiles.splice(i, 1);
        }
      } else if (pr.kind === 'cigarette') {
        pr.life -= dt;
        pr.vy -= 14.0 * dt;
        pr.x += pr.vx * dt;
        pr.y += pr.vy * dt;
        pr.z += pr.vz * dt;
        // Glowing orange ember & smoke trail from Sgt. Vance's flicked cigarette
        this.renderer.setDynamicLight(pr.x, pr.y, pr.z, [1.0, 0.45, 0.10], 2.2);
        if (Math.random() < 0.8) {
          this.renderer.spawnSparks(pr.x, pr.y, pr.z, [1.0, 0.55, 0.12], 1);
        }
        const fy = getFloorHeightAt(pr.x, pr.y, pr.z, 0.12);
        // Ignite any poured gas circle the lit cigarette touches!
        let ignitedAny = false;
        for (const gz of this.gasZones) {
          if (!gz.ignited && Math.hypot(pr.x - gz.x, pr.z - gz.z) <= gz.radius + 1.2 && pr.y <= gz.y + 1.2) {
            this._igniteGasZone(gz);
            ignitedAny = true;
          }
        }
        if (ignitedAny || pr.y <= fy + 0.08 || pr.life <= 0) {
          if (!ignitedAny) {
            // If cigarette landed near a gas pool (or while can just landed), ignite nearest unignited pool!
            let nearest = null;
            let bestD = 12.0;
            for (const gz of this.gasZones) {
              if (gz.ignited) continue;
              const d = Math.hypot(pr.x - gz.x, pr.z - gz.z);
              if (d < bestD) { bestD = d; nearest = gz; }
            }
            if (nearest) this._igniteGasZone(nearest);
          }
          this.projectiles.splice(i, 1);
        }
      }
    }

    // Drive Sgt. Vance's Gas Pour -> Throw Gas Can -> Cigarette Flick Animation Sequence
    if (this.gasAnim > 0) {
      this.gasAnim = Math.max(0, this.gasAnim - dt);
      const p = this._pendingGasThrow;
      if (p) {
        const cp = Math.cos(this.camera.pitch);
        const dx = -Math.sin(this.camera.yaw) * cp;
        const dy = Math.sin(this.camera.pitch);
        const dz = -Math.cos(this.camera.yaw) * cp;

        // Pouring liquid splash sparks while sweeping gas can in a circle
        if (this.gasAnim > 0.65) {
          p.pourTick -= dt;
          if (p.pourTick <= 0) {
            p.pourTick = 0.07;
            this.renderer.spawnSparks(
              this.camera.x + dx * 1.4 + (Math.random() - 0.5) * 0.6,
              this.camera.y - 0.5,
              this.camera.z + dz * 1.4 + (Math.random() - 0.5) * 0.6,
              [0.35, 0.45, 0.58],
              3
            );
          }
        }

        // At gasAnim <= 0.62: heave the throwable gas can forward!
        if (!p.canThrown && this.gasAnim <= 0.62) {
          p.canThrown = true;
          this.projectiles.push({
            kind: 'gas_can',
            x: this.camera.x + dx * 0.7,
            y: this.camera.y - 0.12,
            z: this.camera.z + dz * 0.7,
            vx: dx * 13.5,
            vy: dy * 10.5 + 3.4,
            vz: dz * 13.5,
          });
          this.audio.playMelee(false);
        }

        // At gasAnim <= 0.26: Sgt. Vance flicks his lit cigarette straight into the poured gas circle!
        if (!p.cigThrown && this.gasAnim <= 0.26) {
          p.cigThrown = true;
          const tz = p.targetZone;
          let vx = dx * 15.0;
          let vy = dy * 9.0 + 2.8;
          let vz = dz * 15.0;
          if (tz) {
            const flightT = 0.42;
            vx = (tz.x - this.camera.x) / flightT;
            vz = (tz.z - this.camera.z) / flightT;
            vy = (tz.y + 0.15 - (this.camera.y - 0.08) + 0.5 * 14.0 * flightT * flightT) / flightT;
          }
          this.projectiles.push({
            kind: 'cigarette',
            x: this.camera.x + dx * 0.55,
            y: this.camera.y - 0.08,
            z: this.camera.z + dz * 0.55,
            vx,
            vy,
            vz,
            life: 1.6,
          });
        }
        if (this.gasAnim <= 0) {
          this._pendingGasThrow = null;
        }
      }
    }

    // Update poured gasoline circles on the ground
    for (let i = this.gasZones.length - 1; i >= 0; i--) {
      const gz = this.gasZones[i];
      gz.spread = Math.min(1.0, (gz.spread || 0.3) + dt * 2.4);
      gz.life -= dt;
      if (gz.life <= 0) {
        this.gasZones.splice(i, 1);
      }
    }

    // Update frozen cryo frost rings on the ground
    for (let i = this.freezeZones.length - 1; i >= 0; i--) {
      const cz = this.freezeZones[i];
      cz.life -= dt;
      if (Math.random() < 0.32) {
        const ang = Math.random() * Math.PI * 2;
        const rad = Math.random() * cz.radius;
        this.renderer.spawnSparks(
          cz.x + Math.cos(ang) * rad,
          cz.y + 0.18 + Math.random() * 0.8,
          cz.z + Math.sin(ang) * rad,
          [0.45, 0.92, 1.0],
          1
        );
      }
      if (cz.life <= 0) {
        this.freezeZones.splice(i, 1);
      }
    }

    // Update electrified shock ground rings and live chain-lightning tethers stringing enemies together
    if (this._shockArcSfxCooldown > 0) this._shockArcSfxCooldown = Math.max(0, this._shockArcSfxCooldown - dt);
    for (let i = this.shockZones.length - 1; i >= 0; i--) {
      const sz = this.shockZones[i];
      sz.life -= dt;
      if (Math.random() < 0.42) {
        const ang = Math.random() * Math.PI * 2;
        const rad = Math.random() * sz.radius;
        this.renderer.spawnSparks(
          sz.x + Math.cos(ang) * rad,
          sz.y + 0.22 + Math.random() * 0.9,
          sz.z + Math.sin(ang) * rad,
          Math.random() < 0.25 ? [1.0, 0.95, 0.55] : [0.22, 0.94, 1.0],
          1
        );
      }
      if (sz.life <= 0) {
        this.shockZones.splice(i, 1);
      }
    }
    for (let i = this.shockChains.length - 1; i >= 0; i--) {
      const ch = this.shockChains[i];
      ch.life -= dt;
      // Keep fallback positions synced to live enemies so chains stay glued while they move or convulse
      for (const n of (ch.nodes || [])) {
        const live = this.aliens.find((a) => a.id === n.id && a.hp > 0);
        if (live) {
          n.pos = [live.x, live.y + (live.height || 1.8) * 0.56, live.z];
        }
      }
      for (const lk of (ch.links || [])) {
        const aFrom = this.aliens.find((a) => a.id === lk.fromId && a.hp > 0);
        const aTo = this.aliens.find((a) => a.id === lk.toId && a.hp > 0);
        if (aFrom) lk.fromPos = [aFrom.x, aFrom.y + (aFrom.height || 1.8) * 0.56, aFrom.z];
        if (aTo) lk.toPos = [aTo.x, aTo.y + (aTo.height || 1.8) * 0.56, aTo.z];
      }
      if (ch.life <= 0) {
        this.shockChains.splice(i, 1);
      }
    }

    // Update active 5-second circular fire blasts engulfing enemies inside!
    for (let i = this.fireZones.length - 1; i >= 0; i--) {
      const fz = this.fireZones[i];
      fz.life -= dt;
      fz.tickTimer -= dt;
      // Flickering warm orange inferno illumination across the arena
      this.renderer.setDynamicLight(
        fz.x, fz.y + 1.8, fz.z,
        [1.0, 0.42 + Math.random() * 0.18, 0.06],
        6.5 * Math.min(1, fz.life / 0.7)
      );
      // Continuous rising embers & flame sparks around the circular fire blast
      if (Math.random() < 0.75) {
        const ang = Math.random() * Math.PI * 2;
        const rad = Math.random() * fz.radius;
        this.renderer.spawnSparks(
          fz.x + Math.cos(ang) * rad,
          fz.y + 0.4 + Math.random() * 1.4,
          fz.z + Math.sin(ang) * rad,
          [1.0, 0.58, 0.10],
          2
        );
      }
      // Engulf & burn all enemies inside the circular fire blast every 0.25s for 5 seconds!
      if (fz.tickTimer <= 0) {
        fz.tickTimer = 0.25;
        for (const a of [...this.aliens]) {
          if (a.hp <= 0) continue;
          const d = Math.hypot(a.x - fz.x, a.z - fz.z);
          if (d <= fz.radius + (a.radius || 0.6)) {
            const burnDmg = a.boss ? 42 : 34;
            this.renderer.spawnSparks(a.x, a.y + a.height * 0.5, a.z, [1.0, 0.45, 0.05], 4);
            if (this.isMultiplayer) {
              this.net.sendShoot('pulse_rifle', [{ targetKind: 'alien', targetId: a.id, headshot: false, hx: a.x, hy: a.y + 1, hz: a.z }]);
            } else {
              const killed = this._applySoloAlienHit(
                a,
                { id: 'pulse_rifle', damage: burnDmg, headshotMult: 1 },
                0,
                false,
                a.x, a.y + a.height * 0.5, a.z,
                0, 0.6, 0
              );
              if (killed) this._advanceChallenge('explosive_kills', 1);
            }
          }
        }
      }
      if (fz.life <= 0) {
        this.fireZones.splice(i, 1);
      }
    }
  }

  _loop(now) {
    try {
      this._tickFrame(now);
    } catch (err) {
      console.error('[STOLEN WORLD] Frame error:', err);
    } finally {
      requestAnimationFrame((t) => this._loop(t));
    }
  }

  _tickFrame(now) {
    const dt = Math.min(0.05, Math.max(0, (now - this.lastFrame) / 1000));
    this.lastFrame = now;

    // Smooth decay timers
    if (this.fireTimer > 0) this.fireTimer = Math.max(0, this.fireTimer - dt);
    if (this.meleeCooldown > 0) this.meleeCooldown = Math.max(0, this.meleeCooldown - dt);
    if (this.meleeAnim > 0) this.meleeAnim = Math.max(0, this.meleeAnim - dt * 3.8);
    if (this.muzzleFlash > 0) this.muzzleFlash = Math.max(0, this.muzzleFlash - dt * 13.0);
    if (this.recoilKick > 0) this.recoilKick = Math.max(0, this.recoilKick - dt * 5.2);
    if (this.hitmarkerTimer > 0) this.hitmarkerTimer = Math.max(0, this.hitmarkerTimer - dt);
    if (this.damageFlash > 0) this.damageFlash = Math.max(0, this.damageFlash - dt * 2.5);
    if (this.damageDirTimer > 0) this.damageDirTimer = Math.max(0, this.damageDirTimer - dt);
    if (this.clawSlashTimer > 0) this.clawSlashTimer = Math.max(0, this.clawSlashTimer - dt * 1.65);
    if (this.jumpscareFlash > 0) this.jumpscareFlash = Math.max(0, this.jumpscareFlash - dt * 2.4);
    if (this.horrorStingerCooldown > 0) this.horrorStingerCooldown = Math.max(0, this.horrorStingerCooldown - dt);
    if (this.screenShake > 0) this.screenShake = Math.max(0, this.screenShake - dt * 2.8);
    if (this.player.multiKillTimer > 0) this.player.multiKillTimer = Math.max(0, this.player.multiKillTimer - dt);

    this.swayX *= Math.pow(0.04, dt);
    this.swayY *= Math.pow(0.04, dt);

    for (let i = this.scorePopups.length - 1; i >= 0; i--) {
      this.scorePopups[i].life -= dt;
      if (this.scorePopups[i].life <= 0) this.scorePopups.splice(i, 1);
    }

    if (this.medalBanner) {
      this.medalBanner.life -= dt;
      if (this.medalBanner.life <= 0) {
        this.medalBanner = null;
        document.getElementById('medal-banner')?.classList.add('hidden');
      }
    }

    if (this._commsTimer > 0) {
      this._commsTimer -= dt;
      if (this._commsTimer <= 0) {
        this._commsTimer = 0;
        document.getElementById('battle-comms-hud')?.classList.add('hidden');
      }
    }

    if (this.dryFireTimer > 0) this.dryFireTimer = Math.max(0, this.dryFireTimer - dt);
    if (this.hurtScreamCooldown > 0) this.hurtScreamCooldown = Math.max(0, this.hurtScreamCooldown - dt);
    if (this.maxAmmoFlash > 0) this.maxAmmoFlash = Math.max(0, this.maxAmmoFlash - dt * 1.4);
    if (this.healthFlash > 0) this.healthFlash = Math.max(0, this.healthFlash - dt * 1.4);
    if (this.nukeFlash > 0) this.nukeFlash = Math.max(0, this.nukeFlash - dt * 0.95);
    if (this.dismemberTimer > 0) this.dismemberTimer = Math.max(0, this.dismemberTimer - dt);
    if (this.shieldFlash > 0) this.shieldFlash = Math.max(0, this.shieldFlash - dt * 2.2);
    if (this.shieldCrackFlash > 0) this.shieldCrackFlash = Math.max(0, this.shieldCrackFlash - dt * 1.6);
    if (this.shieldBreakFlash > 0) this.shieldBreakFlash = Math.max(0, this.shieldBreakFlash - dt * 0.92);
    if (this.goldMilestoneFlash > 0) this.goldMilestoneFlash = Math.max(0, this.goldMilestoneFlash - dt);
    if (this._roundAnimTimer > 0) {
      this._roundAnimTimer -= dt;
      if (this._roundAnimTimer <= 0) {
        this._roundAnimTimer = 0;
        document.getElementById('round-banner-anim')?.classList.add('hidden');
      }
    }
    if (this.maxAmmoPopupTimer > 0) {
      this.maxAmmoPopupTimer -= dt;
      if (this.maxAmmoPopupTimer <= 0) {
        document.getElementById('max-ammo-popup')?.classList.add('hidden');
      }
    }

    if (this.mode === 'playing') {
      this._updatePlayer(dt);
      this._updateLiveBattleDetection(dt);

      // Compute proximity stalker terror level from closest living alien & boss presence!
      let minAlienDist = 999;
      let bossNearby = false;
      for (const a of this.aliens) {
        if (a.hp <= 0) continue;
        const d = Math.hypot(a.x - this.player.x, a.z - this.player.z);
        if (d < minAlienDist) minAlienDist = d;
        if (a.boss && d < 22) bossNearby = true;
      }
      const targetTerror = Math.min(
        1.0,
        (minAlienDist < 8.5 ? Math.pow((8.5 - minAlienDist) / 8.5, 1.35) : 0) + (bossNearby ? 0.24 : 0)
      );
      this.terrorLevel += (targetTerror - this.terrorLevel) * Math.min(1, dt * 5.0);

      // Escalating horror heartbeat when low HP OR when a monster is stalking right next to you!
      this.heartbeatTimer = (this.heartbeatTimer || 0) - dt;
      const hpRatio = this.player.hp / this.player.maxHp;
      if ((hpRatio < 0.45 || this.terrorLevel > 0.32) && this.heartbeatTimer <= 0) {
        this.audio.playHeartbeat();
        const urgency = Math.max(hpRatio < 0.25 ? 1 : 0, this.terrorLevel);
        this.heartbeatTimer = urgency > 0.65 ? 0.50 : urgency > 0.35 ? 0.68 : 0.92;
      }
      this.ambientAlienTimer = (this.ambientAlienTimer || 2.8) - dt;
      if (this.aliens.length > 0 && this.ambientAlienTimer <= 0) {
        const sorted = [...this.aliens].sort(
          (a, b) => Math.hypot(a.x - this.player.x, a.z - this.player.z) - Math.hypot(b.x - this.player.x, b.z - this.player.z)
        );
        const pick = sorted[Math.floor(Math.random() * Math.min(3, sorted.length))];
        this.audio.playAlienSound(pick.type, 'ambient', this._getSpatialAudio(pick.x, pick.z));
        this.ambientAlienTimer = 2.8 + Math.random() * 3.6;
      }

      // Automatic reload guarantee: whenever active mag hits 0 with reserve available, reload automatically!
      const curSlot = this.ammo[this.weaponId];
      if (!this.reloading && curSlot && curSlot.mag <= 0 && curSlot.reserve > 0 && this.fireTimer <= 0.02) {
        this.startReload();
      }

      // 3-Stage mechanical reload progression (mag out -> mag slap in -> bolt rack)
      if (this.reloading) {
        this.reloadTimer -= dt;
        const progress = 1 - this.reloadTimer / Math.max(0.01, this.reloadDuration);
        if (!this.reloadMidPlayed && progress >= 0.54) {
          this.reloadMidPlayed = true;
          this.audio.playReload('mid', this.weaponId);
        }
        if (this.reloadTimer <= 0) {
          this.reloading = false;
          const slot = this.ammo[this.weaponId];
          const maxMag = this._getWeaponMagSize(this.weaponId);
          const need = Math.min(maxMag - slot.mag, slot.reserve);
          slot.mag += need;
          slot.reserve -= need;
          this.audio.playReload('end', this.weaponId);
          this._refreshHUD();
        }
      }

      // Update glowing 3D Power-Up pickups (Max Ammo, Max Health, Nuke Bomb) & collect on walk-over!
      for (let i = this.pickups.length - 1; i >= 0; i--) {
        const pk = this.pickups[i];
        pk.life -= dt;
        if (pk.life <= 0) {
          this.pickups.splice(i, 1);
          continue;
        }
        const dist = Math.hypot(this.player.x - pk.x, this.player.z - pk.z);
        if (dist <= 2.45 && Math.abs(this.player.y - pk.y) <= 1.8) {
          this.pickups.splice(i, 1);
          this.triggerPowerupPickup(pk.kind);
        }
      }

      // Update dropped 3D Boss Trophies (pop arc, bounce, hover & walk-over claim)
      for (let i = this.trophies.length - 1; i >= 0; i--) {
        const tr = this.trophies[i];
        tr.life -= dt;
        if (tr.life <= 0) {
          this.trophies.splice(i, 1);
          continue;
        }
        if (!tr.grounded) {
          tr.vy -= 18.5 * dt;
          const nextX = tr.x + tr.vx * dt;
          const nextZ = tr.z + tr.vz * dt;
          const col = resolveHorizontalCollision(nextX, tr.y, nextZ, 0.36);
          tr.x = col.x;
          tr.z = col.z;
          tr.y += tr.vy * dt;
          tr.tilt += dt * 4.2;
          const floorY = getFloorHeightAt(tr.x, tr.y + 0.4, tr.z, 0.36);
          if (tr.y <= floorY) {
            tr.y = floorY;
            if (Math.abs(tr.vy) > 1.8 && tr.bounces < 2) {
              tr.vy = -tr.vy * 0.42;
              tr.vx *= 0.55;
              tr.vz *= 0.55;
              tr.bounces += 1;
            } else {
              tr.vy = 0;
              tr.vx = 0;
              tr.vz = 0;
              tr.grounded = true;
            }
          }
        }
        const dist = Math.hypot(this.player.x - tr.x, this.player.z - tr.z);
        if (dist <= 2.35 && Math.abs(this.player.y - tr.y) <= 2.1) {
          this.trophies.splice(i, 1);
          this.collectBossTrophy(tr);
        }
      }

      // Update dropped 3D Boss Gold Coins (fountain physics, bounces, magnetic pull & bag-of-coins pickup SFX)
      if (this._coinComboTimer > 0) {
        this._coinComboTimer = Math.max(0, this._coinComboTimer - dt);
        if (this._coinComboTimer <= 0) this._coinCombo = 0;
      }
      let coinsCollectedThisFrame = 0;
      let coinPointsThisFrame = 0;
      for (let i = this.coins.length - 1; i >= 0; i--) {
        const c = this.coins[i];
        c.age += dt;
        c.life -= dt;
        if (c.life <= 0) {
          this.coins.splice(i, 1);
          continue;
        }
        if (!c.grounded) {
          c.vy -= 19.5 * dt;
          const nextX = c.x + c.vx * dt;
          const nextZ = c.z + c.vz * dt;
          const col = resolveHorizontalCollision(nextX, c.y, nextZ, 0.20);
          c.x = col.x;
          c.z = col.z;
          c.y += c.vy * dt;
          c.tumble += dt * 7.5;
          const floorY = getFloorHeightAt(c.x, c.y + 0.35, c.z, 0.20);
          if (c.y <= floorY) {
            c.y = floorY;
            if (Math.abs(c.vy) > 1.35 && c.bounces < 3) {
              c.vy = -c.vy * 0.48;
              c.vx *= 0.66;
              c.vz *= 0.66;
              c.bounces += 1;
            } else {
              c.vy = 0;
              c.vx = 0;
              c.vz = 0;
              c.grounded = true;
            }
          }
        }
        const dx = this.player.x - c.x;
        const dz = this.player.z - c.z;
        const dist = Math.hypot(dx, dz);
        // Smooth magnetic pull once the coin burst has fanned out
        if (c.age >= 0.28 && dist > 0.05 && dist <= BOSS_COIN_CONFIG.magnetRadius && Math.abs(this.player.y - c.y) <= 2.6) {
          const pull = (1 - dist / BOSS_COIN_CONFIG.magnetRadius) * 14.0 + 4.5;
          c.x += (dx / dist) * pull * dt;
          c.z += (dz / dist) * pull * dt;
          c.y += (this.player.y + 0.55 - c.y) * Math.min(1, dt * 7.0);
        }
        if (c.age >= 0.22 && dist <= BOSS_COIN_CONFIG.collectRadius && Math.abs(this.player.y - c.y) <= 2.2) {
          this.coins.splice(i, 1);
          coinsCollectedThisFrame += 1;
          coinPointsThisFrame += c.value || BOSS_COIN_CONFIG.coinValue;
        }
      }
      if (coinsCollectedThisFrame > 0) {
        this.player.coins = (this.player.coins || 0) + coinsCollectedThisFrame;
        this._coinCombo = (this._coinCombo || 0) + coinsCollectedThisFrame;
        this._coinComboTimer = 0.9;
        this._awardPoints(coinPointsThisFrame);
        this.audio.playCoinBagPickup(this._coinCombo);
        this.scorePopups.push({
          pointsText: `+${coinPointsThisFrame} 🪙`,
          label: coinsCollectedThisFrame > 1 ? `${coinsCollectedThisFrame} BOSS COINS` : 'BOSS GOLD COIN',
          color: '#facc15',
          life: 1.15,
          maxLife: 1.15,
          offsetX: (Math.random() - 0.5) * 44,
          offsetY: -8 - Math.random() * 14,
        });
        this._refreshHUD();
      }

      if (this.immunityTimer > 0) {
        const prevTenth = Math.ceil(this.immunityTimer * 2);
        this.immunityTimer = Math.max(0, this.immunityTimer - dt);
        if (Math.ceil(this.immunityTimer * 2) !== prevTenth || this.immunityTimer <= 0) {
          this._refreshHUD();
        }
      } else if (this.immunityCooldown > 0) {
        const prevSec = Math.ceil(this.immunityCooldown);
        this.immunityCooldown = Math.max(0, this.immunityCooldown - dt);
        if (Math.ceil(this.immunityCooldown) !== prevSec) {
          this._refreshHUD();
        }
      }

      // Full-auto firing while mouse is held, or continuous fire while holding mobile FIRE button
      if ((this.mouseDown && WEAPONS[this.weaponId].auto) || this.touchFiring) {
        this.tryFire();
      }

      if (!this.isMultiplayer) {
        this._updateSoloAI(dt);
      } else {
        for (const a of this.aliens) {
          if (a.hitFlash > 0) a.hitFlash = Math.max(0, a.hitFlash - dt * 6);
        }
        // Send local player transform to multiplayer server at 20Hz
        this.netSyncTimer -= dt;
        if (this.netSyncTimer <= 0) {
          this.netSyncTimer = 0.05;
          this.net.sendState({
            x: this.player.x,
            y: this.player.y,
            z: this.player.z,
            yaw: this.player.yaw,
            pitch: this.player.pitch,
            weaponId: this.weaponId,
          });
        }
      }
      this._updateProjectiles(dt);
    }

    const isMenuDiorama = this.mode === 'menu' || (this.mode === 'paused' && this._pauseReturnMode === 'menu');
    if (isMenuDiorama) {
      this.renderer.updateEffects(dt);
      this.renderer.updateMenuDiorama(dt);
      const t = now * 0.001;
      const aspect = (this.renderer.width || 1280) / Math.max(1, this.renderer.height || 720);
      const wide = aspect >= 1.15;
      const swayX = Math.sin(t * 0.55) * 0.14 + this.menuParallaxX * 0.18;
      const swayY = Math.sin(t * 0.85) * 0.045 - this.menuParallaxY * 0.08;
      this.camera.x = (wide ? -0.62 : 0.35) + swayX;
      this.camera.y = 1.24 + swayY;
      this.camera.z = wide ? 14.2 : 14.9;
      this.camera.yaw = (wide ? -0.14 : -0.04) - this.menuParallaxX * 0.04;
      this.camera.pitch = 0.03 - this.menuParallaxY * 0.025;
      this.camera.roll = Math.sin(t * 0.4) * 0.012;
      this.camera.fov = wide ? 48 : 54;
    } else if (this.mode !== 'paused' && this.mode !== 'challenges') {
      this.renderer.updateEffects(dt);
    }

    this.renderer.render({
      isMenu: isMenuDiorama,
      camera: this.camera,
      player: this.player,
      aliens: this.aliens,
      waveRemaining: this.waveRemaining + (this.overlapRemaining || 0),
      remotePlayers: this.remotePlayers,
      projectiles: this.projectiles,
      gasZones: this.gasZones,
      fireZones: this.fireZones,
      freezeZones: this.freezeZones,
      shockZones: this.shockZones,
      shockChains: this.shockChains,
      pickups: this.pickups,
      trophies: this.trophies,
      coins: this.coins,
      maxAmmoFlash: this.maxAmmoFlash,
      healthFlash: this.healthFlash,
      nukeFlash: this.nukeFlash,
      powerupBurnTimer: this.maxAmmoPopupTimer || 0,
      powerupBurnDuration: this.powerupBurnDuration || 2.8,
      powerupBurnAccent: this.powerupBurnAccent || '#ff6d00',
      dismemberTimer: this.dismemberTimer,
      dismemberSeed: this.dismemberSeed,
      shieldFlash: this.shieldFlash,
      shieldCrackFlash: this.shieldCrackFlash,
      shieldBreakFlash: this.shieldBreakFlash,
      goldMilestoneFlash: this.goldMilestoneFlash,
      goldMilestoneKills: this.goldMilestoneKills,
      weaponId: this.weaponId,
      akimboSide: this.akimboSide,
      immunityTimer: this.immunityTimer,
      unlockedWeapons: this.unlockedWeapons,
      weaponOverclock: this.weaponOverclock,
      adsBlend: this.adsBlend,
      recoilKick: this.recoilKick,
      muzzleFlash: this.muzzleFlash,
      walkCycle: this.walkCycle,
      moveAmt: this.moveAmt,
      sprinting: this.sprinting,
      reloading: this.reloading,
      reloadProgress: this.reloading ? 1 - this.reloadTimer / Math.max(0.01, this.reloadDuration) : 0,
      meleeAnim: this.meleeAnim,
      gasAnim: this.gasAnim,
      dashAnim: this.player.dashAnim || 0,
      dashCombo: this.player.dashCombo || 0,
      dashing: this.player.dashing || 0,
      dashCharges: this.player.dashCharges || 0,
      hasDoubleDash: Boolean(this.upgrades.double_dash),
      doubleJumpAnim: this.player.doubleJumpAnim || 0,
      hasDoubleJump: Boolean(this.upgrades.double_jump),
      swayX: this.swayX,
      swayY: this.swayY,
      currentSpread: this.currentSpread,
      hitmarkerTimer: this.hitmarkerTimer,
      hitmarkerKill: this.hitmarkerKill,
      hitmarkerHeadshot: this.hitmarkerHeadshot,
      damageFlash: this.damageFlash,
      damageDirTimer: this.damageDirTimer,
      damageAngle: this.damageAngle,
      terrorLevel: this.terrorLevel,
      clawSlashTimer: this.clawSlashTimer,
      clawSlashDir: this.clawSlashDir,
      jumpscareFlash: this.jumpscareFlash,
      scorePopups: this.scorePopups,
    });
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    const game = new XenobreakGame();
    window.xenobreak = game;
    const resumeAudio = () => {
      if (document.visibilityState === 'visible' && game.audio) {
        game.audio.unlock();
      }
    };
    document.addEventListener('visibilitychange', resumeAudio);
    window.addEventListener('pageshow', () => game.audio?.unlock());
  });
}
