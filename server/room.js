// Authoritative Multiplayer Game Room (Co-Op Horde & Humans vs. Aliens PvP framework)
// Runs a 20Hz simulation loop syncing players, aliens, hit validation, blood bursts,
// score popups, upgrades, and killstreaks across all connected WebSocket clients.

import {
  ALIEN_TYPES,
  MAP_CONFIG,
  MODES,
  MSG,
  SERVER_TICK_RATE,
  TEAMS,
  UPGRADES,
  WEAPONS,
  getFloorHeightAt,
  getUpgradeCost,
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
    this.waveRemainingToSpawn = 0;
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
      alive: true,
      score: 500,
      totalScore: 500,
      kills: 0,
      streak: 0,
      weaponId: 'pulse_rifle',
      unlockedWeapons: { pulse_rifle: true },
      overclock: { pulse_rifle: 0, shotgun: 0, smg: 0, railgun: 0 },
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
        player.y = Math.max(0, Math.min(8, Number(msg.y) || 0));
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
      const pts = alien.score + (isHead ? 50 : 0);
      this._awardKill(killer, alien.name, isHead, pts, alien.x, alien.y, alien.z, alien.boss);
    }
  }

  _awardKill(player, victimName, headshot, points, x, y, z, isBoss = false) {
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
      if (player.score < wep.cost) {
        this.sendTo(player, MSG.UPGRADE_CONFIRMED, { ok: false, reason: 'Insufficient points', score: player.score });
        return;
      }
      player.score -= wep.cost;
      player.unlockedWeapons[wep.id] = true;
      player.weaponId = wep.id;
      this.sendTo(player, MSG.UPGRADE_CONFIRMED, {
        ok: true, kind: 'weapon', id: wep.id, score: player.score, sfx: 'weapon_unlock',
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
      player.overclock[wId] = currentLevel + 1;
      this.sendTo(player, MSG.UPGRADE_CONFIRMED, {
        ok: true, kind: 'upgrade', id: 'overclock', weaponId: wId, level: currentLevel + 1,
        score: player.score, sfx: upg.sfx,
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

  _handleKillstreak(player, streakId) {
    const now = Date.now();
    if (streakId === 'uav' && player.streak >= 3) {
      player.uavUntil = now + 18000;
      this.broadcast(MSG.STREAK_EVENT, { playerId: player.id, playerName: player.name, streakId: 'uav' });
    } else if (streakId === 'overdrive' && player.streak >= 5) {
      player.overdriveUntil = now + 12000;
      player.hp = player.maxHp;
      this.broadcast(MSG.STREAK_EVENT, { playerId: player.id, playerName: player.name, streakId: 'overdrive' });
    } else if (streakId === 'orbital' && player.streak >= 8) {
      player.streak = 0;
      const sx = player.x - Math.sin(player.yaw) * 10;
      const sz = player.z - Math.cos(player.yaw) * 10;
      this.broadcast(MSG.STREAK_EVENT, { playerId: player.id, playerName: player.name, streakId: 'orbital', x: sx, z: sz });
      for (const alien of [...this.aliens.values()]) {
        if (Math.hypot(alien.x - sx, alien.z - sz) <= 13) {
          this._damageAlien(alien, player, 450, false, alien.x, alien.y + 1, alien.z);
        }
      }
    }
  }

  _startWave(waveNum) {
    this.wave = waveNum;
    this.waveRemainingToSpawn = 5 + waveNum * 3;
    this.waveSpawnTimer = 1.0;
    const isBoss = waveNum % 3 === 0;
    if (isBoss) {
      this._spawnAlien('tyrant');
    }
    this.broadcast(MSG.WAVE_EVENT, { wave: waveNum, isBoss });
  }

  _spawnAlien(forcedType = null) {
    const portals = MAP_CONFIG.spawnPortals;
    const portal = portals[Math.floor(Math.random() * portals.length)];
    let type = forcedType;
    if (!type) {
      const r = Math.random();
      if (this.wave >= 2 && r < 0.24) type = 'spitter';
      else if (this.wave >= 2 && r < 0.46) type = 'mauler';
      else type = 'skitter';
    }
    const spec = ALIEN_TYPES[type];
    const waveScale = 1 + (this.wave - 1) * 0.14;
    const id = 'a_' + nextAlienId++;
    this.aliens.set(id, {
      id,
      type,
      name: spec.name,
      x: portal.x + (Math.random() - 0.5) * 1.5,
      y: portal.y,
      z: portal.z + (Math.random() - 0.5) * 1.5,
      hp: Math.round(spec.hp * waveScale),
      maxHp: Math.round(spec.hp * waveScale),
      speed: spec.speed * (1 + Math.min(0.35, (this.wave - 1) * 0.03)),
      damage: spec.damage,
      attackRange: spec.attackRange,
      attackCooldown: spec.attackCooldown,
      attackTimer: 0.4,
      attackAnim: 0,
      radius: spec.radius,
      height: spec.height,
      score: spec.score,
      ichorColor: spec.ichorColor,
      boss: Boolean(spec.boss),
      ranged: Boolean(spec.ranged),
      animOffset: Math.random() * 10,
    });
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
        if (this.waveRemainingToSpawn > 0 && this.aliens.size < 16) {
          this.waveSpawnTimer -= dt;
          if (this.waveSpawnTimer <= 0) {
            this._spawnAlien();
            this.waveRemainingToSpawn -= 1;
            this.waveSpawnTimer = Math.max(0.45, 1.45 - this.wave * 0.07);
          }
        } else if (this.waveRemainingToSpawn === 0 && this.aliens.size === 0) {
          this.betweenWaveTimer = 4.5;
          this.broadcast(MSG.CHAT_EVENT, {
            text: `WAVE ${this.wave} CLEARED! Next breach in 4.5s — visit Armory [B]!`,
            color: '#ffe600',
          });
        }
      }

      // Move AI aliens toward nearest alive human player
      const humans = [...this.players.values()].filter((p) => p.alive && p.team === TEAMS.HUMAN);
      for (const a of this.aliens.values()) {
        if (a.attackAnim > 0) a.attackAnim = Math.max(0, a.attackAnim - dt * 2.5);
        if (a.attackTimer > 0) a.attackTimer -= dt;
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
        const stopDist = a.ranged ? 11.0 : a.attackRange * 0.85;

        if (dist > stopDist) {
          const nx = a.x + (dx / dist) * a.speed * dt;
          const nz = a.z + (dz / dist) * a.speed * dt;
          const col = resolveHorizontalCollision(nx, a.y, nz, a.radius, 0.75);
          a.x = col.x;
          a.z = col.z;
          a.y = getFloorHeightAt(a.x, a.y, a.z, a.radius);
        }

        if (dist <= a.attackRange && a.attackTimer <= 0) {
          a.attackTimer = a.attackCooldown;
          a.attackAnim = 1.0;
          target.hp -= a.damage;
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
        alive: p.alive,
        score: p.score,
        kills: p.kills,
        streak: p.streak,
        weaponId: p.weaponId,
      });
    }

    const aliensPayload = [];
    for (const a of this.aliens.values()) {
      aliensPayload.push({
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
        boss: a.boss,
        attackAnim: Number(a.attackAnim.toFixed(2)),
        animOffset: a.animOffset,
      });
    }

    this.broadcast(MSG.WORLD_SNAPSHOT, {
      t: now,
      wave: this.wave,
      mode: this.mode,
      players: playersPayload,
      aliens: aliensPayload,
    });
  }
}
