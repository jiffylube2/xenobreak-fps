// Authoritative Multiplayer Game Room (Co-Op Horde & Humans vs. Aliens PvP framework)
// Runs a 20Hz simulation loop syncing players, aliens, hit validation, blood bursts,
// score popups, upgrades, and killstreaks across all connected WebSocket clients.

import {
  ALIEN_TYPES,
  CRYO_BLAST_RADIUS,
  CRYO_FREEZE_DURATION,
  DEFORMED_BUG_COUNT_PER_WAVE,
  DEFORMED_BUG_START_WAVE,
  GAS_CAN_PACK_COUNT,
  GRENADE_PACK_COUNT,
  MAP_CONFIG,
  MODES,
  MSG,
  SERVER_TICK_RATE,
  SHIELD_VEST_COST,
  SHIELD_VEST_MAX_TIER,
  SHIELD_VEST_PER_TIER,
  SHOCK_BLAST_RADIUS,
  SHOCK_CHAIN_RADIUS,
  SHOCK_DURATION,
  SHOCK_INITIAL_DAMAGE,
  SHOCK_MAX_CHAIN_TARGETS,
  SHOCK_TICK_DAMAGE,
  SHOCK_TICK_INTERVAL,
  TEAMS,
  UPGRADES,
  WEAPONS,
  findSpawnOutsidePlayerView,
  getBossForWave,
  getEnemySpeedMultiplier,
  getFloorHeightAt,
  getUpgradeCost,
  getWaveEnemyCount,
  getWaveIntermissionDuration,
  getWaveOverlapKillThreshold,
  resolveHorizontalCollision,
} from '../shared/protocol.js';

let nextAlienId = 1;

export class GameRoom {
  constructor(code, hostId, options = {}) {
    this.code = code;
    this.name = options.name || `ROOM ${code}`;
    this.mode = options.mode === MODES.VERSUS ? MODES.VERSUS : MODES.COOP;
    this.maxPlayers = Math.min(12, Math.max(2, options.maxPlayers || 8));
    this.hostId = hostId;
    this.createdAt = Date.now();

    this.players = new Map(); // playerId -> PlayerSession
    this.aliens = new Map();  // alienId -> AlienEntity
    this.wave = 1;
    this.waveTotal = 0;
    this.waveKills = 0;
    this.isSoloBossRound = false;
    this.waveRemainingToSpawn = 0;
    this.overlapRemainingToSpawn = 0;
    this.overlapWave = 0;
    this.waveSpawnTimer = 0;
    this.betweenWaveTimer = 0;
    this.tickTimer = null;
    this.lastTickAt = Date.now();
  }

  start() {
    this._startWave(1);
    const intervalMs = Math.round(1000 / SERVER_TICK_RATE);
    this.lastTickAt = Date.now();
    this.tickTimer = setInterval(() => this.tick(), intervalMs);
  }

  destroy() {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  getSummary() {
    return {
      code: this.code,
      name: this.name,
      mode: this.mode,
      players: this.players.size,
      maxPlayers: this.maxPlayers,
      wave: this.wave,
    };
  }

  addPlayer(ws, id, name, team = TEAMS.HUMAN) {
    if (this.players.size >= this.maxPlayers) {
      return { ok: false, error: 'Room is full' };
    }
    const assignedTeam = this.mode === MODES.VERSUS && team === TEAMS.ALIEN ? TEAMS.ALIEN : TEAMS.HUMAN;
    const spawn = this._getSpawnForTeam(assignedTeam, this.players.size);
    const session = {
      id,
      ws,
      name: (name || `MARINE-${id.slice(-3)}`).slice(0, 18),
      team: assignedTeam,
      x: spawn.x,
      y: spawn.y,
      z: spawn.z,
      yaw: spawn.yaw,
      pitch: 0,
      hp: 100,
      maxHp: 100,
      shield: 0,
      maxShield: 0,
      shieldTier: 0,
      alive: true,
      score: 500,
      totalScore: 500,
      pointsSpent: 0,
      kills: 0,
      streak: 0,
      weaponId: 'pulse_rifle',
      unlockedWeapons: { pulse_rifle: true },
      overclock: { pulse_rifle: 0, shotgun: 0, smg: 0, rpg: 0, deagle_akimbo: 0 },
      upgrades: {},
      uavUntil: 0,
      overdriveUntil: 0,
      respawnTimer: 0,
      lastInputAt: Date.now(),
    };
    this.players.set(id, session);
    if (!this.hostId) this.hostId = id;
    return { ok: true, player: session };
  }

  removePlayer(id) {
    this.players.delete(id);
    if (this.hostId === id) {
      const next = this.players.keys().next().value;
      this.hostId = next || null;
    }
  }

  _getSpawnForTeam(team, idx = 0) {
    if (team === TEAMS.ALIEN) {
      const p = MAP_CONFIG.spawnPortals[idx % MAP_CONFIG.spawnPortals.length];
      return { x: p.x, y: p.y, z: p.z, yaw: Math.PI };
    }
    const offset = (idx % 4 - 1.5) * 2.1;
    return { x: MAP_CONFIG.playerSpawn.x + offset, y: 0, z: MAP_CONFIG.playerSpawn.z, yaw: 0 };
  }

  sendTo(player, type, payload) {
    if (player.ws && player.ws.readyState === 1) {
      player.ws.send(JSON.stringify({ type, ...payload }));
    }
  }

  broadcast(type, payload, excludeId = null) {
    const raw = JSON.stringify({ type, ...payload });
    for (const [id, p] of this.players) {
      if (id !== excludeId && p.ws && p.ws.readyState === 1) {
        p.ws.send(raw);
      }
    }
  }

  handleMessage(playerId, msg) {
    const player = this.players.get(playerId);
    if (!player) return;

    switch (msg.type) {
      case MSG.TEAM_SELECT: {
        if (this.mode === MODES.VERSUS && (msg.team === TEAMS.HUMAN || msg.team === TEAMS.ALIEN)) {
          player.team = msg.team;
          const sp = this._getSpawnForTeam(player.team);
          player.x = sp.x; player.y = sp.y; player.z = sp.z;
          this.broadcast(MSG.CHAT_EVENT, {
            text: `${player.name} joined ${player.team.toUpperCase()} team`,
            color: player.team === TEAMS.ALIEN ? '#ff2a9d' : '#00f0ff',
          });
        }
        break;
      }

      case MSG.PLAYER_STATE: {
        if (!player.alive) return;
        const pos = resolveHorizontalCollision(
          Number(msg.x) || player.x,
          Number(msg.y) || 0,
          Number(msg.z) || player.z,
          0.45
        );
        player.x = pos.x;
        player.z = pos.z;
        player.y = Math.max(-5, Math.min(8, Number(msg.y) || 0));
        player.yaw = Number(msg.yaw) || 0;
        player.pitch = Number(msg.pitch) || 0;
        if (msg.weaponId && WEAPONS[msg.weaponId]) {
          player.weaponId = msg.weaponId;
        }
        player.lastInputAt = Date.now();
        break;
      }

      case MSG.PLAYER_SHOOT: {
        if (!player.alive) return;
        this._handlePlayerShot(player, msg);
        break;
      }

      case MSG.PLAYER_GRENADE: {
        if (!player.alive) return;
        const gx = Number.isFinite(Number(msg.x)) ? Number(msg.x) : player.x;
        const gz = Number.isFinite(Number(msg.z)) ? Number(msg.z) : player.z;
        if (msg.kind === 'ice_grenade' && player.upgrades.cryo_grenade) {
          for (const a of [...this.aliens.values()]) {
            if (a.hp <= 0) continue;
            const d = Math.hypot(a.x - gx, a.z - gz);
            if (d <= CRYO_BLAST_RADIUS) {
              a.frozenTimer = CRYO_FREEZE_DURATION;
              this._damageAlien(a, player, 45, false, a.x, a.y + 1, a.z);
            }
          }
        } else if (msg.kind === 'shock_grenade') {
          const alive = [...this.aliens.values()].filter((a) => a.hp > 0);
          const inBlast = alive
            .map((a) => ({ a, d: Math.hypot(a.x - gx, a.z - gz) }))
            .filter((item) => item.d <= SHOCK_BLAST_RADIUS)
            .sort((u, v) => u.d - v.d);
          const strung = [];
          const strungSet = new Set();
          for (const item of inBlast) {
            if (strung.length >= SHOCK_MAX_CHAIN_TARGETS) break;
            strung.push(item.a);
            strungSet.add(item.a.id);
          }
          let cursor = 0;
          while (cursor < strung.length && strung.length < SHOCK_MAX_CHAIN_TARGETS) {
            const src = strung[cursor++];
            const cands = alive
              .filter((c) => !strungSet.has(c.id))
              .map((c) => ({ a: c, d: Math.hypot(c.x - src.x, c.z - src.z) }))
              .filter((item) => item.d <= SHOCK_CHAIN_RADIUS)
              .sort((u, v) => u.d - v.d);
            for (const item of cands) {
              if (strung.length >= SHOCK_MAX_CHAIN_TARGETS) break;
              strung.push(item.a);
              strungSet.add(item.a.id);
            }
          }
          for (const a of strung) {
            a.shockTimer = SHOCK_DURATION;
            a.shockTickTimer = SHOCK_TICK_INTERVAL;
            a.shockByPlayerId = player.id;
            this._damageAlien(a, player, SHOCK_INITIAL_DAMAGE, false, a.x, a.y + 1, a.z);
          }
        }
        break;
      }

      case MSG.BUY_UPGRADE: {
        this._handleBuyUpgrade(player, msg);
        break;
      }

      case MSG.ACTIVATE_STREAK: {
        this._handleKillstreak(player, msg.streakId);
        break;
      }

      case MSG.CHAT_EVENT: {
        const clean = String(msg.text || '').trim().slice(0, 120);
        if (clean) {
          this.broadcast(MSG.CHAT_EVENT, { sender: player.name, text: clean, color: '#00f0ff' });
        }
        break;
      }
    }
  }

  _handlePlayerShot(player, msg) {
    const wep = WEAPONS[msg.weaponId] || WEAPONS[player.weaponId] || WEAPONS.pulse_rifle;
    const oc = player.overclock[wep.id] || 0;
    const doubleTap = player.upgrades.double_tap ? 1.2 : 1.0;
    const deadshot = player.upgrades.deadshot ? 1.5 : 1.0;
    const baseDmg = wep.damage * (1 + oc * 0.45) * doubleTap;

    // Validate hits reported by shooter (server verifies existence, range, and applies authoritative damage)
    const hits = Array.isArray(msg.hits) ? msg.hits.slice(0, 12) : [];
    for (const h of hits) {
      const isHead = Boolean(h.headshot);
      const dmg = Math.round(baseDmg * (isHead ? wep.headshotMult * deadshot : 1.0));

      if (h.targetKind === 'alien') {
        const alien = this.aliens.get(h.targetId);
        if (!alien || alien.hp <= 0) continue;
        this._damageAlien(alien, player, dmg, isHead, h.hx || alien.x, h.hy || alien.y + 1, h.hz || alien.z);
      } else if (h.targetKind === 'player' && this.mode === MODES.VERSUS) {
        const victim = this.players.get(h.targetId);
        if (!victim || !victim.alive || victim.team === player.team) continue;
        victim.hp -= dmg;
        this.broadcast(MSG.BLOOD_EVENT, {
          x: victim.x, y: victim.y + 1.1, z: victim.z,
          count: isHead ? 28 : 16, headshot: isHead,
        });
        const killed = victim.hp <= 0;
        this.sendTo(player, MSG.HIT_CONFIRM, { headshot: isHead, kill: killed, damage: dmg });
        if (killed) {
          victim.alive = false;
          victim.hp = 0;
          victim.respawnTimer = 4.0;
          this._awardKill(player, victim.name, isHead, 150, victim.x, victim.y, victim.z);
        }
      }
    }
  }

  _damageAlien(alien, killer, dmg, isHead, hx, hy, hz) {
    alien.hp -= dmg;
    const killed = alien.hp <= 0;
    this.sendTo(killer, MSG.HIT_CONFIRM, { headshot: isHead, kill: killed, damage: dmg });
    this.broadcast(MSG.BLOOD_EVENT, {
      x: hx, y: hy, z: hz,
      count: killed ? (isHead ? 36 : 24) : 10,
      headshot: isHead,
      ichor: alien.ichorColor,
      decal: killed,
    });

    if (killed) {
      this.aliens.delete(alien.id);
      if (alien.wave === undefined || alien.wave === this.wave) {
        this.waveKills = (this.waveKills || 0) + 1;
      }
      const pts = alien.score + (isHead ? 50 : 0);
      this._awardKill(killer, alien.name, isHead, pts, alien.x, alien.y, alien.z, alien.boss, alien.type);
    }
  }

  _awardKill(player, victimName, headshot, points, x, y, z, isBoss = false, alienType = null) {
    player.kills += 1;
    player.streak += 1;
    player.score += points;
    player.totalScore += points;
    this.broadcast(MSG.KILL_EVENT, {
      killerId: player.id,
      killerName: player.name,
      victimName,
      headshot,
      isBoss,
      alienType,
      points,
      streak: player.streak,
      killerScore: player.score,
      x, y, z,
    });
  }

  _handleBuyUpgrade(player, msg) {
    if (msg.kind === 'weapon') {
      const wep = WEAPONS[msg.id];
      if (!wep) return;
      if (player.unlockedWeapons[wep.id]) {
        player.weaponId = wep.id;
        this.sendTo(player, MSG.UPGRADE_CONFIRMED, { kind: 'weapon', id: wep.id, score: player.score, equippedOnly: true });
        return;
      }
      if (wep.unlockSpendRequired) {
        if ((player.pointsSpent || 0) < wep.unlockSpendRequired) {
          this.sendTo(player, MSG.UPGRADE_CONFIRMED, { ok: false, reason: `Spend ${wep.unlockSpendRequired} points to unlock`, score: player.score });
          return;
        }
        player.unlockedWeapons[wep.id] = true;
        player.weaponId = wep.id;
        this.sendTo(player, MSG.UPGRADE_CONFIRMED, {
          ok: true, kind: 'weapon', id: wep.id, score: player.score, sfx: 'weapon_unlock',
        });
        return;
      }
      if (player.score < wep.cost) {
        this.sendTo(player, MSG.UPGRADE_CONFIRMED, { ok: false, reason: 'Insufficient points', score: player.score });
        return;
      }
      player.score -= wep.cost;
      player.pointsSpent = (player.pointsSpent || 0) + wep.cost;
      player.unlockedWeapons[wep.id] = true;
      player.weaponId = wep.id;
      this.sendTo(player, MSG.UPGRADE_CONFIRMED, {
        ok: true, kind: 'weapon', id: wep.id, score: player.score, sfx: 'weapon_unlock',
      });
      return;
    }

    if (msg.kind === 'wall_ammo') {
      const wallWep = (MAP_CONFIG.wallWeapons || []).find((w) => w.id === msg.id);
      const cost = wallWep ? wallWep.ammoCost : 300;
      if (!player.unlockedWeapons[msg.id]) return;
      if (player.score < cost) {
        this.sendTo(player, MSG.UPGRADE_CONFIRMED, { ok: false, reason: 'Insufficient points', score: player.score });
        return;
      }
      player.score -= cost;
      player.pointsSpent = (player.pointsSpent || 0) + cost;
      this.sendTo(player, MSG.UPGRADE_CONFIRMED, {
        ok: true, kind: 'wall_ammo', id: msg.id, score: player.score, sfx: 'upgrade_ammo',
      });
      return;
    }

    const upg = UPGRADES[msg.id];
    if (!upg) return;

    let currentLevel = 0;
    if (msg.id === 'overclock') {
      const wId = msg.weaponId || player.weaponId;
      currentLevel = player.overclock[wId] || 0;
      if (currentLevel >= upg.maxLevel) return;
      const cost = getUpgradeCost('overclock', currentLevel);
      if (player.score < cost) {
        this.sendTo(player, MSG.UPGRADE_CONFIRMED, { ok: false, reason: 'Insufficient points', score: player.score });
        return;
      }
      player.score -= cost;
      player.pointsSpent = (player.pointsSpent || 0) + cost;
      player.overclock[wId] = currentLevel + 1;
      this.sendTo(player, MSG.UPGRADE_CONFIRMED, {
        ok: true, kind: 'upgrade', id: 'overclock', weaponId: wId, level: currentLevel + 1,
        score: player.score, sfx: upg.sfx,
      });
      return;
    }

    if (upg.requiresUpgrade && !player.upgrades[upg.requiresUpgrade]) {
      this.sendTo(player, MSG.UPGRADE_CONFIRMED, { ok: false, reason: 'Unlock prerequisite first', score: player.score });
      return;
    }

    if (msg.id === 'shield_vest') {
      const curTier = player.shieldTier || 0;
      const canUpgrade = curTier < SHIELD_VEST_MAX_TIER;
      const canRefill = curTier >= SHIELD_VEST_MAX_TIER && (player.shield || 0) < (player.maxShield || 0);
      if (!canUpgrade && !canRefill) return;
      if (player.score < SHIELD_VEST_COST) {
        this.sendTo(player, MSG.UPGRADE_CONFIRMED, { ok: false, reason: 'Insufficient points', score: player.score });
        return;
      }
      player.score -= SHIELD_VEST_COST;
      player.pointsSpent = (player.pointsSpent || 0) + SHIELD_VEST_COST;
      if (canUpgrade) {
        player.shieldTier = curTier + 1;
        player.upgrades.shield_vest = player.shieldTier;
      }
      player.maxShield = player.shieldTier * SHIELD_VEST_PER_TIER;
      player.shield = player.maxShield;
      this.sendTo(player, MSG.UPGRADE_CONFIRMED, {
        ok: true,
        kind: 'upgrade',
        id: 'shield_vest',
        level: player.shieldTier,
        shield: player.shield,
        maxShield: player.maxShield,
        shieldTier: player.shieldTier,
        score: player.score,
        sfx: upg.sfx,
      });
      return;
    }

    currentLevel = player.upgrades[msg.id] || 0;
    if (!upg.repeatable && currentLevel >= upg.maxLevel) return;
    const cost = getUpgradeCost(msg.id, currentLevel);
    if (player.score < cost) {
      this.sendTo(player, MSG.UPGRADE_CONFIRMED, { ok: false, reason: 'Insufficient points', score: player.score });
      return;
    }
    player.score -= cost;
    player.pointsSpent = (player.pointsSpent || 0) + cost;
    if (!upg.repeatable) {
      player.upgrades[msg.id] = currentLevel + 1;
    }
    if (msg.id === 'jugger_core') {
      player.maxHp = 100 + (player.upgrades.jugger_core || 0) * 40;
      player.hp = player.maxHp;
    }
    this.sendTo(player, MSG.UPGRADE_CONFIRMED, {
      ok: true, kind: 'upgrade', id: msg.id, level: player.upgrades[msg.id] || 1,
      score: player.score, maxHp: player.maxHp, sfx: upg.sfx,
    });
  }

  _handleKillstreak() {
    // UAV and killstreaks removed in favor of 7-Boss Gauntlet every 10 rounds.
  }

  _startWave(waveNum, opts = {}) {
    this.wave = waveNum;
    const bossType = getBossForWave(waveNum);
    const isBoss = Boolean(bossType);
    const bossSpec = bossType ? ALIEN_TYPES[bossType] : null;
    // Every boss round has ONLY the boss (remove all other enemies from boss rounds!)
    const isSoloBossRound = isBoss;
    const spawnDeformedBugs = (!isSoloBossRound && waveNum >= DEFORMED_BUG_START_WAVE) ? DEFORMED_BUG_COUNT_PER_WAVE : 0;
    const totalEnemies = isSoloBossRound ? 1 : getWaveEnemyCount(waveNum);
    const preSpawnedCount = (isBoss ? 1 : 0) + spawnDeformedBugs;
    this.waveTotal = totalEnemies;
    this.waveKills = 0;
    this.isSoloBossRound = isSoloBossRound;
    this.waveRemainingToSpawn = isSoloBossRound ? 0 : Math.max(0, totalEnemies - preSpawnedCount);
    this.waveSpawnTimer = opts.overlapped ? 0.45 : 1.0;
    if (isSoloBossRound) {
      this.aliens.clear();
      this.overlapRemainingToSpawn = 0;
      this.overlapWave = 0;
    }
    if (isBoss) {
      this._spawnAlien(bossType);
    }
    if (spawnDeformedBugs > 0) {
      for (let i = 0; i < spawnDeformedBugs; i++) {
        this._spawnAlien('deformed_bug');
      }
    }
    this.broadcast(MSG.WAVE_EVENT, {
      wave: waveNum,
      isBoss,
      bossType,
      bossName: bossSpec ? bossSpec.name : null,
      bossTitle: bossSpec ? bossSpec.bossTitle : null,
      soloRound: isSoloBossRound,
      overlapped: Boolean(opts.overlapped),
      deformedBugsSpawned: spawnDeformedBugs,
    });
  }

  _spawnAlien(forcedType = null, origin = null, waveOverride = null) {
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
    const waveScale = 1 + (spawnWave - 1) * 0.14;
    const speedBoost = getEnemySpeedMultiplier(spawnWave);
    const healthMult = spec.healthMult || 1.0;
    const id = 'a_' + nextAlienId++;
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
      const aliveHumans = [...this.players.values()].filter((p) => p.alive && p.team === TEAMS.HUMAN);
      const spot = findSpawnOutsidePlayerView(aliveHumans, colRadius, { isBoss: Boolean(spec.boss) });
      spawnX = spot.x;
      spawnZ = spot.z;
      spawnBaseY = spot.y || 0;
    }
    const resolved = resolveHorizontalCollision(spawnX, spawnBaseY, spawnZ, colRadius, 0.75, { blockUnderground: true });
    const groundY = Math.max(0, getFloorHeightAt(resolved.x, spawnBaseY, resolved.z, colRadius));
    const startY = spec.flying ? groundY + (spec.hoverHeight || 2.35) : groundY;
    const revealDuration = spec.slowRevealDuration || 0;
    const emergeDuration = revealDuration > 0 ? 0 : (spec.boss ? 1.50 : 1.15);
    const alien = {
      id,
      wave: spawnWave,
      type,
      name: spec.name,
      x: resolved.x,
      y: startY,
      z: resolved.z,
      yaw: 0,
      hp: Math.round(spec.hp * waveScale * healthMult),
      maxHp: Math.round(spec.hp * waveScale * healthMult),
      speed: spec.speed * (1 + Math.min(0.35, (spawnWave - 1) * 0.03)) * speedBoost,
      damage: spec.damage,
      poisonDamage: spec.poisonDamage || spec.damage,
      attackRange: spec.attackRange,
      meleeRange: spec.meleeRange || 0,
      attackCooldown: spec.attackCooldown,
      attackTimer: 0.4,
      attackAnim: 0,
      lungeInterval: spec.lungeInterval || 0,
      lungeDuration: spec.lungeDuration || 0.7,
      lungeTimer: 0,
      lungeCooldown: spec.lungeInterval || 3.5,
      revealTimer: revealDuration,
      revealDuration,
      emergeTimer: emergeDuration,
      emergeDuration,
      radius: spec.radius,
      collisionRadius: colRadius,
      height: spec.height,
      widthRatio: spec.widthRatio || 0.86,
      score: spec.score,
      ichorColor: spec.ichorColor,
      boss: Boolean(spec.boss),
      ranged: Boolean(spec.ranged),
      flying: Boolean(spec.flying),
      crawler: Boolean(spec.crawler),
      hoverHeight: spec.hoverHeight || 0,
      hopVel: 0,
      hopCooldown: 1.0 + Math.random() * 1.5,
      animOffset: Math.random() * 10,
    };

    if (type === 'maul_unending' && spec.serpentine) {
      const segCount = spec.segmentCount || 22;
      const segSpacing = spec.segmentSpacing || 1.28;
      alien.segmentSpacing = segSpacing;
      alien.wrapDir = Math.random() < 0.5 ? 1 : -1;
      alien.segments = [];
      let prevX = resolved.x;
      let prevZ = resolved.z;
      const baseAng = Math.atan2(prevZ, prevX);
      const orbitR = Math.max(11.0, Math.min(19.5, Math.hypot(prevX, prevZ)));
      const dirSign = alien.wrapDir;
      for (let si = 0; si < segCount; si++) {
        if (si === 0) {
          alien.segments.push({ x: prevX, y: groundY, z: prevZ, yaw: 0 });
        } else {
          const arcAng = baseAng + dirSign * ((si * segSpacing) / orbitR);
          const waveR = Math.max(8.5, Math.min(21.5, orbitR + Math.sin(si * 0.48) * 1.6));
          const tx = Math.cos(arcAng) * waveR;
          const tz = Math.sin(arcAng) * waveR;
          const segColR = Math.max(0.55, colRadius * (0.94 - (si / segCount) * 0.35));
          const resS = resolveHorizontalCollision(tx, 0, tz, segColR, 0.75, { blockUnderground: true });
          const segY = Math.max(0, getFloorHeightAt(resS.x, 0, resS.z, segColR));
          alien.segments.push({ x: resS.x, y: segY, z: resS.z, yaw: Math.atan2(prevX - resS.x, prevZ - resS.z) });
          prevX = resS.x;
          prevZ = resS.z;
        }
      }
      if (alien.segments.length > 1) {
        alien.yaw = Math.atan2(alien.segments[0].x - alien.segments[1].x, alien.segments[0].z - alien.segments[1].z);
        alien.segments[0].yaw = alien.yaw;
      }
    }

    this.aliens.set(id, alien);
    return alien;
  }

  tick() {
    const now = Date.now();
    const dt = Math.min(0.1, (now - this.lastTickAt) / 1000);
    this.lastTickAt = now;

    if (this.players.size === 0) return;

    // Handle player respawns in multiplayer
    for (const p of this.players.values()) {
      if (!p.alive) {
        p.respawnTimer -= dt;
        if (p.respawnTimer <= 0) {
          const sp = this._getSpawnForTeam(p.team);
          p.x = sp.x; p.y = sp.y; p.z = sp.z;
          p.hp = p.maxHp;
          p.alive = true;
          p.streak = 0;
        }
      }
    }

    // Co-Op AI Alien Swarm Simulation
    if (this.mode === MODES.COOP) {
      if (this.betweenWaveTimer > 0) {
        this.betweenWaveTimer -= dt;
        if (this.betweenWaveTimer <= 0) {
          this._startWave(this.wave + 1);
        }
      } else {
        const activeCap = Math.min(36, 18 + Math.floor(this.wave / 4));
        const overlapThreshold = getWaveOverlapKillThreshold(this.waveTotal || 1);
        const reachedOverlap = !this.isSoloBossRound && this.waveTotal > 0 && this.waveKills >= overlapThreshold;
        const clearedAll = this.waveRemainingToSpawn === 0 && (this.overlapRemainingToSpawn || 0) === 0 && this.aliens.size === 0;

        if (reachedOverlap) {
          const nextWave = this.wave + 1;
          const nextBoss = getBossForWave(nextWave);
          const nextIsSoloBoss = Boolean(nextBoss);
          if (!nextIsSoloBoss && this.waveRemainingToSpawn > 0) {
            this.overlapRemainingToSpawn = (this.overlapRemainingToSpawn || 0) + this.waveRemainingToSpawn;
            this.overlapWave = this.wave;
          }
          const hadStragglers = this.aliens.size > 0;
          this.broadcast(MSG.CHAT_EVENT, {
            text: `WAVE ${this.wave} 90% CLEARED! Overlapping into WAVE ${nextWave}!`,
            color: '#38bdf8',
          });
          this._startWave(nextWave, { overlapped: hadStragglers && !nextIsSoloBoss });
        } else if (clearedAll) {
          const intermissionSec = getWaveIntermissionDuration(this.wave);
          this.betweenWaveTimer = intermissionSec;
          this.broadcast(MSG.CHAT_EVENT, {
            text: `WAVE ${this.wave} CLEARED! Next breach in ${intermissionSec}s — visit Armory [B]!`,
            color: '#ffe600',
          });
        } else if (((this.overlapRemainingToSpawn || 0) > 0 || this.waveRemainingToSpawn > 0) && this.aliens.size < activeCap) {
          this.waveSpawnTimer -= dt;
          if (this.waveSpawnTimer <= 0) {
            if ((this.overlapRemainingToSpawn || 0) > 0) {
              this._spawnAlien(null, null, this.overlapWave || Math.max(1, this.wave - 1));
              this.overlapRemainingToSpawn -= 1;
            } else {
              this._spawnAlien();
              this.waveRemainingToSpawn -= 1;
            }
            this.waveSpawnTimer = Math.max(0.22, 1.15 - this.wave * 0.04);
          }
        }
      }

      // Move AI aliens toward nearest alive human player
      const humans = [...this.players.values()].filter((p) => p.alive && p.team === TEAMS.HUMAN);
      const pillars = MAP_CONFIG.boxes.filter((b) => b.isPillar);
      const tSec = now * 0.001;
      for (const a of this.aliens.values()) {
        if (a.frozenTimer > 0) {
          a.frozenTimer = Math.max(0, a.frozenTimer - dt);
          continue;
        }
        if (a.revealTimer > 0) {
          a.revealTimer = Math.max(0, a.revealTimer - dt);
          continue;
        }
        if ((a.emergeTimer || 0) > 0) {
          a.emergeTimer = Math.max(0, a.emergeTimer - dt);
          continue;
        }
        let isShocked = false;
        if (a.shockTimer > 0) {
          isShocked = true;
          a.shockTimer = Math.max(0, a.shockTimer - dt);
          a.shockTickTimer = (a.shockTickTimer !== undefined ? a.shockTickTimer : SHOCK_TICK_INTERVAL) - dt;
          if (a.shockTickTimer <= 0) {
            a.shockTickTimer = SHOCK_TICK_INTERVAL;
            const shockOwner = a.shockByPlayerId ? this.players.get(a.shockByPlayerId) : null;
            if (shockOwner) {
              this._damageAlien(a, shockOwner, SHOCK_TICK_DAMAGE, false, a.x, a.y + 1, a.z);
              if (a.hp <= 0) continue;
            }
          }
          if (!a.boss) {
            a.attackAnim = 0;
            continue;
          }
        }
        if (a.attackAnim > 0) a.attackAnim = Math.max(0, a.attackAnim - dt * 2.5);
        if (a.attackTimer > 0) a.attackTimer -= dt;
        if (a.lungeTimer > 0) a.lungeTimer = Math.max(0, a.lungeTimer - dt);
        if (a.lungeCooldown > 0) a.lungeCooldown = Math.max(0, a.lungeCooldown - dt);
        if (humans.length === 0) continue;

        let target = humans[0];
        let bestD = Infinity;
        for (const h of humans) {
          const d = Math.hypot(h.x - a.x, h.z - a.z);
          if (d < bestD) { bestD = d; target = h; }
        }

        const dx = target.x - a.x;
        const dz = target.z - a.z;
        const dist = Math.max(0.01, Math.hypot(dx, dz));
        if (a.type === 'mother_of_nothing' && a.lungeCooldown <= 0 && !isShocked) {
          a.lungeTimer = a.lungeDuration || 0.88;
          a.lungeCooldown = a.lungeInterval || 3.5;
        }
        const stopDist = (a.type === 'mother_of_nothing' && a.lungeTimer > 0)
          ? (a.meleeRange || 2.4) * 0.75
          : a.ranged ? 11.0 : a.attackRange * 0.85;
        const baseSpeedMult = (a.type === 'mother_of_nothing' && a.lungeTimer > 0) ? 2.15 : 1.0;
        const speedMult = isShocked ? baseSpeedMult * 0.45 : baseSpeedMult;
        const moveRadius = a.collisionRadius || a.radius;

        if (a.type === 'maul_unending' && a.segments && a.segments.length > 0) {
          let wrapPillar = null;
          let bestScore = Infinity;
          for (const pil of pillars) {
            const dHead = Math.hypot(pil.x - a.x, pil.z - a.z);
            const dPlayer = Math.hypot(pil.x - target.x, pil.z - target.z);
            const score = dHead * 0.72 + dPlayer * 0.45;
            if (dHead < 13.5 && score < bestScore) {
              bestScore = score;
              wrapPillar = pil;
            }
          }
          let desiredYaw = Math.atan2(dx, dz);
          if (wrapPillar && dist > a.attackRange * 1.15) {
            const px = a.x - wrapPillar.x;
            const pz = a.z - wrapPillar.z;
            const pDist = Math.max(0.1, Math.hypot(px, pz));
            const orbitR = Math.max(wrapPillar.w, wrapPillar.d) * 0.5 + 2.35;
            const wrapDir = a.wrapDir || 1;
            const tangX = (-pz / pDist) * wrapDir;
            const tangZ = (px / pDist) * wrapDir;
            const radialPull = Math.max(-0.85, Math.min(0.85, (pDist - orbitR) * 0.35));
            const wrapBias = pDist < orbitR + 4.8 ? 0.68 : 0.36;
            const steerX = (dx / dist) * (1 - wrapBias) + (tangX - (px / pDist) * radialPull) * wrapBias;
            const steerZ = (dz / dist) * (1 - wrapBias) + (tangZ - (pz / pDist) * radialPull) * wrapBias;
            desiredYaw = Math.atan2(steerX, steerZ);
          }
          desiredYaw += Math.sin(tSec * 2.9 + (a.animOffset || 0)) * (dist > 5.0 ? 0.42 : 0.16);
          let yawDiff = desiredYaw - (a.yaw || 0);
          while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
          while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
          a.yaw = (a.yaw || 0) + Math.max(-2.65 * dt, Math.min(2.65 * dt, yawDiff));
          const moveSpd = a.speed * speedMult * (dist > stopDist * 0.7 ? 1.0 : 0.45);
          const colHead = resolveHorizontalCollision(
            a.x + Math.sin(a.yaw) * moveSpd * dt,
            a.y,
            a.z + Math.cos(a.yaw) * moveSpd * dt,
            moveRadius,
            0.75,
            { blockUnderground: true }
          );
          a.x = colHead.x;
          a.z = colHead.z;
          a.y = Math.max(0, getFloorHeightAt(a.x, a.y, a.z, moveRadius));
          const spacing = a.segmentSpacing || 1.28;
          a.segments[0] = { x: a.x, y: a.y, z: a.z, yaw: a.yaw };
          for (let si = 1; si < a.segments.length; si++) {
            const prev = a.segments[si - 1];
            const cur = a.segments[si];
            const sdx = prev.x - cur.x;
            const sdz = prev.z - cur.z;
            const sDist = Math.hypot(sdx, sdz);
            if (sDist > 0.001) {
              const segColR = Math.max(0.55, moveRadius * (0.94 - (si / a.segments.length) * 0.35));
              const resSeg = resolveHorizontalCollision(
                prev.x - (sdx / sDist) * spacing,
                cur.y || 0,
                prev.z - (sdz / sDist) * spacing,
                segColR,
                0.75,
                { blockUnderground: true }
              );
              cur.x = resSeg.x;
              cur.z = resSeg.z;
              cur.y = Math.max(0, getFloorHeightAt(cur.x, cur.y || 0, cur.z, segColR));
              cur.yaw = Math.atan2(prev.x - cur.x, prev.z - cur.z);
            }
          }
        } else if (a.flying) {
          const weave = Math.sin(tSec * 5.2 + a.animOffset) * 0.65;
          const dirX = (dx / dist) - (dz / dist) * weave;
          const dirZ = (dz / dist) + (dx / dist) * weave;
          const dirLen = Math.max(0.01, Math.hypot(dirX, dirZ));
          if (dist > stopDist) {
            const nx = a.x + (dirX / dirLen) * a.speed * speedMult * dt;
            const nz = a.z + (dirZ / dirLen) * a.speed * speedMult * dt;
            const col = resolveHorizontalCollision(nx, a.y, nz, moveRadius, 0.75, { blockUnderground: true });
            a.x = col.x;
            a.z = col.z;
          }
          const floorY = Math.max(0, getFloorHeightAt(a.x, a.y, a.z, moveRadius));
          const swoopY = dist < 7.5
            ? Math.max(0.5, target.y) + 1.2 + Math.sin(tSec * 7.5 + a.animOffset) * 0.38
            : Math.max(floorY + 1.7, a.hoverHeight + Math.sin(tSec * 4.2 + a.animOffset) * 0.75);
          a.y += (Math.min(5.2, swoopY) - a.y) * Math.min(1, dt * 4.5);
        } else {
          if (dist > stopDist) {
            const weave = a.crawler ? Math.sin(tSec * 9.5 + a.animOffset) * 0.55 : 0;
            const dirX = (dx / dist) - (dz / dist) * weave;
            const dirZ = (dz / dist) + (dx / dist) * weave;
            const dirLen = Math.max(0.01, Math.hypot(dirX, dirZ));
            const nx = a.x + (dirX / dirLen) * a.speed * speedMult * dt;
            const nz = a.z + (dirZ / dirLen) * a.speed * speedMult * dt;
            const col = resolveHorizontalCollision(nx, a.y, nz, moveRadius, 0.75, { blockUnderground: true });
            a.x = col.x;
            a.z = col.z;
          }
          const floorY = Math.max(0, getFloorHeightAt(a.x, a.y, a.z, moveRadius));
          if (a.crawler) {
            a.hopCooldown -= dt;
            if (a.y <= floorY + 0.02 && dist < 8.5 && a.hopCooldown <= 0) {
              a.hopVel = 4.6;
              a.hopCooldown = 1.4 + Math.random() * 1.4;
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
          ? Math.hypot(dx, (target.y + 1.1) - (a.y + a.height * 0.5), dz)
          : Math.hypot(dx, target.y - a.y, dz);
        if (attackDist <= a.attackRange && a.attackTimer <= 0) {
          a.attackTimer = a.attackCooldown;
          a.attackAnim = 1.0;
          const isMeleeHit = !a.ranged || (a.meleeRange && attackDist <= a.meleeRange);
          let remDmg = isMeleeHit ? a.damage : (a.poisonDamage || a.damage);
          if ((target.shield || 0) > 0) {
            const absorbed = Math.min(target.shield, remDmg);
            target.shield -= absorbed;
            remDmg -= absorbed;
          }
          if (remDmg > 0) {
            target.hp -= remDmg;
          }
          if (target.hp <= 0) {
            target.hp = 0;
            target.alive = false;
            target.streak = 0;
            target.respawnTimer = 4.0;
            this.broadcast(MSG.CHAT_EVENT, {
              text: `${target.name} was torn apart by ${a.name}! Respawning in 4s...`,
              color: '#ff1744',
            });
          }
        }
      }
    }

    // Broadcast authoritative World Snapshot (20Hz)
    const playersPayload = [];
    for (const p of this.players.values()) {
      playersPayload.push({
        id: p.id,
        name: p.name,
        team: p.team,
        x: Number(p.x.toFixed(2)),
        y: Number(p.y.toFixed(2)),
        z: Number(p.z.toFixed(2)),
        yaw: Number(p.yaw.toFixed(3)),
        hp: Math.round(p.hp),
        maxHp: p.maxHp,
        shield: Math.round(p.shield || 0),
        maxShield: p.maxShield || 0,
        shieldTier: p.shieldTier || 0,
        alive: p.alive,
        score: p.score,
        kills: p.kills,
        streak: p.streak,
        weaponId: p.weaponId,
      });
    }

    const aliensPayload = [];
    for (const a of this.aliens.values()) {
      const entry = {
        id: a.id,
        type: a.type,
        name: a.name,
        x: Number(a.x.toFixed(2)),
        y: Number(a.y.toFixed(2)),
        z: Number(a.z.toFixed(2)),
        hp: Math.round(a.hp),
        maxHp: a.maxHp,
        radius: a.radius,
        height: a.height,
        widthRatio: a.widthRatio || 0.86,
        boss: a.boss,
        flying: a.flying,
        crawler: a.crawler,
        frozen: (a.frozenTimer || 0) > 0,
        shocked: (a.shockTimer || 0) > 0,
        lungeTimer: Number((a.lungeTimer || 0).toFixed(2)),
        revealTimer: Number((a.revealTimer || 0).toFixed(2)),
        revealDuration: a.revealDuration || 0,
        emergeTimer: Number((a.emergeTimer || 0).toFixed(2)),
        emergeDuration: a.emergeDuration || 0,
        attackAnim: Number(a.attackAnim.toFixed(2)),
        animOffset: a.animOffset,
      };
      if (a.segments && a.segments.length > 0) {
        entry.segments = a.segments.map((s) => ({
          x: Number(s.x.toFixed(2)),
          y: Number((s.y || 0).toFixed(2)),
          z: Number(s.z.toFixed(2)),
          yaw: Number((s.yaw || 0).toFixed(3)),
        }));
      }
      aliensPayload.push(entry);
    }

    this.broadcast(MSG.WORLD_SNAPSHOT, {
      t: now,
      wave: this.wave,
      waveRemaining: this.waveRemainingToSpawn + (this.overlapRemainingToSpawn || 0),
      mode: this.mode,
      players: playersPayload,
      aliens: aliensPayload,
    });
  }
}
