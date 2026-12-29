// End-to-end automated integration test for the XENOBREAK Multiplayer Server
// Verifies HTTP health/rooms API, WebSocket room creation, player join,
// movement sync, authoritative alien kill/blood/score broadcast, and upgrade SFX confirmation.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { createMultiplayerServer } from '../server/index.js';
import { GameRoom } from '../server/room.js';
import {
  ALIEN_TYPES,
  CHALLENGES,
  CRYO_FREEZE_DURATION,
  DEFORMED_BUG_COUNT_PER_WAVE,
  DEFORMED_BUG_HEALTH_MULT,
  DEFORMED_BUG_START_WAVE,
  DOUBLE_DASH_CHARGES,
  DOUBLE_JUMP_AURA_DURATION,
  DOUBLE_JUMP_HEIGHT_MULT,
  DOUBLE_JUMP_VELOCITY,
  GAME_UPDATES,
  GAS_CAN_PACK_COUNT,
  GOLD_KILL_MILESTONE,
  GRENADE_PACK_COUNT,
  JUMP_GRAVITY,
  MAP_CONFIG,
  MEGA_POWERUP_POINTS,
  MSG,
  MODES,
  NORMAL_JUMP_VELOCITY,
  POWERUP_DROP_CONFIG,
  RPG_SPEND_UNLOCK,
  SHIELD_VEST_COST,
  SHIELD_VEST_MAX_TIER,
  SHIELD_VEST_PER_TIER,
  TEAMS,
  UPGRADES,
  WEAPONS,
  WEAPON_ORDER,
  getBossForWave,
  getUpgradeCost,
  getWaveEnemyCount,
  getWaveIntermissionDuration,
} from '../shared/protocol.js';
import { FLOOR_BLOOD_FADE_DURATION, GameRenderer, computeFloorBloodFade } from '../client/engine.js';

function testFloorBloodStainFade() {
  assert.equal(FLOOR_BLOOD_FADE_DURATION, 3.5);
  assert.equal(computeFloorBloodFade(0), 1);
  assert.equal(computeFloorBloodFade(1.75), 0.5);
  assert.equal(computeFloorBloodFade(3.5), 0);
  assert.ok(computeFloorBloodFade(0.5) < 1 && computeFloorBloodFade(0.5) > 0.5);
  assert.ok(computeFloorBloodFade(3.0) > 0 && computeFloorBloodFade(3.0) < 0.5);

  const renderer = Object.create(GameRenderer.prototype);
  renderer.time = 0;
  renderer.dynamicLight = { intensity: 0 };
  renderer.shotgunPumpTimer = 0;
  renderer.bloodDecals = [];
  renderer.bloodMounds3D = [];
  renderer.bloodGibs = [];
  renderer.particles = [];
  renderer.explosionEffects = [];
  renderer.tracers = [];
  renderer.visorBlood = [];
  renderer.shellCasings = [];

  // Floor blood stain (decal + 3D mound) vs wall blood stain (decal + wall drip)
  renderer.addBloodDecal(1, 0, 1, [0, 1, 0], 2.0, false);
  renderer.addBloodDecal(2, 1, 2, [1, 0, 0], 2.0, false);
  assert.equal(renderer.bloodDecals.length, 2);
  assert.equal(renderer.bloodMounds3D.length, 2);

  // Mid-fade at 1.75s: still present and fading
  renderer.updateEffects(1.75);
  assert.equal(renderer.bloodDecals.length, 2);
  assert.equal(renderer.bloodMounds3D.length, 2);
  assert.equal(computeFloorBloodFade(renderer.bloodDecals[0].age, renderer.bloodDecals[0].maxAge), 0.5);
  assert.equal(computeFloorBloodFade(renderer.bloodMounds3D[0].age, renderer.bloodMounds3D[0].maxAge), 0.5);

  // At 3.5s: floor decal & floor 3D mound removed, wall decal & wall drip remain
  renderer.updateEffects(1.75);
  assert.equal(renderer.bloodDecals.length, 1);
  assert.equal(renderer.bloodDecals[0].isFloor, false);
  assert.equal(renderer.bloodMounds3D.length, 1);
  assert.equal(renderer.bloodMounds3D[0].isFloor, false);
  console.log('✓ Floor blood stains & 3D blood mounds fade smoothly over 3.5s while wall stains persist');
}

function testWaveAndBossRules() {
  // Rounds 1-5: 25 enemies
  for (let r = 1; r <= 5; r++) {
    assert.equal(getWaveEnemyCount(r), 25, `Round ${r} should have 25 enemies`);
  }
  // Rounds 6-13: flat 35 enemies (25 normal + 10 extra)
  for (let r = 6; r <= 13; r++) {
    assert.equal(getWaveEnemyCount(r), 35, `Round ${r} should have 35 enemies`);
  }
  // Increases by +10 per round starting at Round 14
  assert.equal(getWaveEnemyCount(14), 45);
  assert.equal(getWaveEnemyCount(15), 55);
  assert.equal(getWaveEnemyCount(16), 65);
  assert.equal(getWaveEnemyCount(20), 105);
  // Caps at 500 enemies (Round 60+)
  assert.equal(getWaveEnemyCount(59), 495);
  assert.equal(getWaveEnemyCount(60), 500);
  assert.equal(getWaveEnemyCount(100), 500);

  // Intermission duration: 7s through Round 15, shortening to 4s after Round 15
  assert.equal(getWaveIntermissionDuration(1), 7.0);
  assert.equal(getWaveIntermissionDuration(14), 7.0);
  assert.equal(getWaveIntermissionDuration(15), 4.0);
  assert.equal(getWaveIntermissionDuration(16), 4.0);
  assert.equal(getWaveIntermissionDuration(50), 4.0);

  // Plasma Wasps 2x bigger & scaled to 75 pts
  assert.equal(ALIEN_TYPES.wasp.height, 1.68);
  assert.equal(ALIEN_TYPES.wasp.radius, 0.96);
  assert.equal(ALIEN_TYPES.wasp.scale, 1.44);
  assert.equal(ALIEN_TYPES.wasp.score, 75);

  // Flesheaters (renamed from Xeno-Mites): 2x bigger & scaled to 150 pts
  assert.equal(ALIEN_TYPES.crawler.name, 'FLESHEATER');
  assert.equal(ALIEN_TYPES.crawler.radius, 1.12);
  assert.equal(ALIEN_TYPES.crawler.height, 1.88);
  assert.equal(ALIEN_TYPES.crawler.scale, 1.70);
  assert.equal(ALIEN_TYPES.crawler.score, 150);

  // Maul the Unending moved to Level 55
  assert.equal(getBossForWave(55), 'maul_unending');
  assert.notEqual(getBossForWave(100), 'maul_unending');

  // RPG-7 Grenade Launcher (5000 pts spent unlock) & 3000-pt Mega Powerup
  assert.equal(RPG_SPEND_UNLOCK, 5000);
  assert.equal(MEGA_POWERUP_POINTS, 3000);
  assert.ok(WEAPON_ORDER.includes('rpg'));
  assert.equal(WEAPONS.rpg.unlockSpendRequired, 5000);
  assert.equal(WEAPONS.rpg.explosive, true);

  // Challenge System, 75-kill Gold Milestone & 7500-point Cryo Ice Grenade (3s freeze)
  assert.equal(GOLD_KILL_MILESTONE, 75);
  assert.ok(CHALLENGES.length >= 8);
  assert.equal(UPGRADES.cryo_grenade.baseCost, 7500);
  assert.equal(getUpgradeCost('cryo_grenade', 0), 7500);
  assert.equal(CRYO_FREEZE_DURATION, 3.0);

  // Verify GameRoom Cryo Ice Grenade purchase (7500 pts) & RPG unlock after spending 5000+ pts
  const cryoRoom = new GameRoom('CRYO', 'host_c', { mode: MODES.COOP });
  const fakeWs = { readyState: 1, send() {} };
  const added = cryoRoom.addPlayer(fakeWs, 'p_cryo', 'VANCE', TEAMS.HUMAN);
  added.player.score = 7500;
  // RPG should be locked before spending 5000 points
  cryoRoom.handleMessage('p_cryo', { type: MSG.BUY_UPGRADE, kind: 'weapon', id: 'rpg' });
  assert.ok(!added.player.unlockedWeapons.rpg);
  // Buying Cryo Grenade spends 7500 points (>= 5000), unlocking RPG in Armory
  cryoRoom.handleMessage('p_cryo', { type: MSG.BUY_UPGRADE, kind: 'upgrade', id: 'cryo_grenade' });
  assert.equal(added.player.upgrades.cryo_grenade, 1);
  assert.equal(added.player.score, 0);
  assert.equal(added.player.pointsSpent, 7500);
  cryoRoom.handleMessage('p_cryo', { type: MSG.BUY_UPGRADE, kind: 'weapon', id: 'rpg' });
  assert.equal(added.player.unlockedWeapons.rpg, true);
  assert.equal(added.player.weaponId, 'rpg');
  const frozenAlien = cryoRoom._spawnAlien('mauler');
  const startX = frozenAlien.x;
  const startZ = frozenAlien.z;
  cryoRoom.handleMessage('p_cryo', { type: MSG.PLAYER_GRENADE, kind: 'ice_grenade', x: startX, y: 0, z: startZ });
  assert.equal(frozenAlien.frozenTimer, 3.0);
  cryoRoom.lastTickAt = Date.now() - 50;
  cryoRoom.tick();
  assert.equal(frozenAlien.x, startX, 'Frozen alien must not move');
  assert.equal(frozenAlien.z, startZ, 'Frozen alien must not move');
  assert.ok(frozenAlien.frozenTimer > 2.5 && frozenAlien.frozenTimer < 3.0);

  // Batch 2: 250-pt grenade packs, 400-pt 4-can gas pack, +50% health/ammo drops & 5-tier Shield Vest beside Armory Box
  assert.equal(UPGRADES.frag_pack.baseCost, 250);
  assert.equal(UPGRADES.cryo_pack.baseCost, 250);
  assert.equal(GRENADE_PACK_COUNT, 3);
  assert.equal(UPGRADES.gas_can_pack.baseCost, 400);
  assert.equal(GAS_CAN_PACK_COUNT, 4);
  assert.equal(UPGRADES.shield_vest.baseCost, 250);
  assert.equal(UPGRADES.shield_vest.maxLevel, 5);
  assert.equal(SHIELD_VEST_COST, 250);
  assert.equal(SHIELD_VEST_MAX_TIER, 5);
  assert.equal(SHIELD_VEST_PER_TIER, 40);
  assert.ok(MAP_CONFIG.shieldStation, 'Shield Vest station must exist beside South Armory Box');
  assert.equal(POWERUP_DROP_CONFIG.maxPerRound, 2);
  assert.equal(POWERUP_DROP_CONFIG.baseDropChance, 0.51);
  const healthAmmoCount = POWERUP_DROP_CONFIG.pool.filter((k) => k === 'max_ammo' || k === 'max_health').length;
  assert.equal(healthAmmoCount, 6);

  // Verify GameRoom 5-tier Shield Vest upgrades (250 PTS each), damage absorption before HP, and Tier 5 refill
  const shieldRoom = new GameRoom('SHLD', 'host_s', { mode: MODES.COOP });
  const shAdded = shieldRoom.addPlayer(fakeWs, 'p_sh', 'VANCE', TEAMS.HUMAN);
  shAdded.player.score = 2000;
  for (let t = 1; t <= 5; t++) {
    shieldRoom.handleMessage('p_sh', { type: MSG.BUY_UPGRADE, kind: 'upgrade', id: 'shield_vest' });
    assert.equal(shAdded.player.shieldTier, t);
    assert.equal(shAdded.player.maxShield, t * 40);
    assert.equal(shAdded.player.shield, t * 40);
  }
  assert.equal(shAdded.player.score, 750); // 2000 - 5*250
  // Simulate melee alien hit absorbed by shield before HP
  shAdded.player.x = 0;
  shAdded.player.z = 0;
  const attacker = shieldRoom._spawnAlien('skitter');
  attacker.x = 0.5;
  attacker.z = 0.5;
  attacker.attackTimer = 0;
  shieldRoom.lastTickAt = Date.now() - 50;
  shieldRoom.tick();
  assert.equal(shAdded.player.hp, 100, 'Shield must absorb damage before HP');
  assert.ok(shAdded.player.shield < 200 && shAdded.player.shield > 0, 'Shield should absorb the hit');
  // Refill damaged Tier 5 shield for 250 PTS
  shieldRoom.handleMessage('p_sh', { type: MSG.BUY_UPGRADE, kind: 'upgrade', id: 'shield_vest' });
  assert.equal(shAdded.player.shield, 200);
  assert.equal(shAdded.player.score, 500);

  // Verify Cryo Pack requires Cryo Grenade unlock, then succeeds for 250 PTS
  shAdded.player.score = 8000;
  const sentMsgs = [];
  const capWs = { readyState: 1, send(d) { sentMsgs.push(JSON.parse(d)); } };
  const shAdded2 = shieldRoom.addPlayer(capWs, 'p_sh2', 'BRAVO', TEAMS.HUMAN);
  shAdded2.player.score = 8000;
  shieldRoom.handleMessage('p_sh2', { type: MSG.BUY_UPGRADE, kind: 'upgrade', id: 'cryo_pack' });
  assert.equal(sentMsgs.at(-1).ok, false, 'cryo_pack must be locked before unlocking cryo_grenade');
  shieldRoom.handleMessage('p_sh2', { type: MSG.BUY_UPGRADE, kind: 'upgrade', id: 'cryo_grenade' });
  assert.equal(shAdded2.player.upgrades.cryo_grenade, 1);
  shieldRoom.handleMessage('p_sh2', { type: MSG.BUY_UPGRADE, kind: 'upgrade', id: 'cryo_pack' });
  assert.equal(sentMsgs.at(-1).ok, true);
  assert.equal(shAdded2.player.score, 250);

  // Pink Double Dash upgrade in Armory
  assert.ok(UPGRADES.double_dash, 'double_dash upgrade must exist in UPGRADES');
  assert.equal(UPGRADES.double_dash.color, '#ff4fd8');
  assert.equal(UPGRADES.double_dash.pinkTheme, true);
  assert.equal(UPGRADES.double_dash.sfx, 'upgrade_dash');
  assert.equal(DOUBLE_DASH_CHARGES, 2);
  shAdded2.player.score = 1000;
  shieldRoom.handleMessage('p_sh2', { type: MSG.BUY_UPGRADE, kind: 'upgrade', id: 'double_dash' });
  assert.equal(shAdded2.player.upgrades.double_dash, 1, 'Player should unlock Pink Double Dash in Armory');
  assert.equal(sentMsgs.at(-1).ok, true);
  assert.equal(sentMsgs.at(-1).sfx, 'upgrade_dash');

  // Double Jump upgrade in Armory (500 PTS, 2x normal jump height, deep purple & reddish theme)
  assert.ok(UPGRADES.double_jump, 'double_jump upgrade must exist in UPGRADES');
  assert.equal(UPGRADES.double_jump.baseCost, 500);
  assert.equal(getUpgradeCost('double_jump', 0), 500);
  assert.equal(UPGRADES.double_jump.doubleJumpTheme, true);
  assert.equal(UPGRADES.double_jump.sfx, 'upgrade_double_jump');
  assert.equal(DOUBLE_JUMP_HEIGHT_MULT, 2.0);
  assert.ok(DOUBLE_JUMP_AURA_DURATION > 0.5);
  const normalJumpHeight = (NORMAL_JUMP_VELOCITY * NORMAL_JUMP_VELOCITY) / (2 * JUMP_GRAVITY);
  const doubleJumpHeight = (DOUBLE_JUMP_VELOCITY * DOUBLE_JUMP_VELOCITY) / (2 * JUMP_GRAVITY);
  assert.ok(
    Math.abs(doubleJumpHeight / normalJumpHeight - 2.0) < 0.01,
    `Double jump must reach 2x normal jump height (got ${(doubleJumpHeight / normalJumpHeight).toFixed(3)}x)`
  );
  shAdded2.player.score = 500;
  shieldRoom.handleMessage('p_sh2', { type: MSG.BUY_UPGRADE, kind: 'upgrade', id: 'double_jump' });
  assert.equal(shAdded2.player.upgrades.double_jump, 1, 'Player should unlock Double Jump for 500 PTS in Armory');
  assert.equal(shAdded2.player.score, 0);
  assert.equal(sentMsgs.at(-1).ok, true);
  assert.equal(sentMsgs.at(-1).sfx, 'upgrade_double_jump');

  // Main menu right-side updates feed & Challenges moved off gameplay HUD into separate Pause Challenges menu
  assert.ok(Array.isArray(GAME_UPDATES) && GAME_UPDATES.length >= 4, 'GAME_UPDATES must list game updates');
  const indexHtml = fs.readFileSync(path.resolve('client/index.html'), 'utf8');
  assert.ok(!indexHtml.includes('id="challenge-hud"'), 'Challenges HUD must be removed from gameplay screen');
  assert.ok(indexHtml.includes('id="home-updates-box"'), 'Main menu must contain right-side Game Updates box');
  assert.ok(indexHtml.includes('id="btn-pause-challenges"'), 'Pause menu must have button to open Challenges menu');
  assert.ok(indexHtml.includes('id="challenges-overlay"'), 'Separate Challenges overlay menu must exist when paused');

  // Deformed Bug enemies: 2 spawn after Round 7 (Round 8 and beyond) with +15% more health
  assert.equal(DEFORMED_BUG_START_WAVE, 8);
  assert.equal(DEFORMED_BUG_COUNT_PER_WAVE, 2);
  assert.equal(DEFORMED_BUG_HEALTH_MULT, 1.15);
  assert.equal(ALIEN_TYPES.deformed_bug.healthMult, 1.15);

  const bugRoom = new GameRoom('BUGS', 'host_b', { mode: MODES.COOP });
  bugRoom._startWave(7);
  assert.equal([...bugRoom.aliens.values()].filter((a) => a.type === 'deformed_bug').length, 0, 'No deformed bugs on Round 7');
  bugRoom.aliens.clear();
  bugRoom._startWave(8);
  const r8Bugs = [...bugRoom.aliens.values()].filter((a) => a.type === 'deformed_bug');
  assert.equal(r8Bugs.length, 2, 'Expected 2 deformed bugs on Round 8');
  const expectedR8Hp = Math.round(ALIEN_TYPES.deformed_bug.hp * (1 + 7 * 0.14) * 1.15);
  assert.equal(r8Bugs[0].hp, expectedR8Hp, 'Deformed bug HP must include +15% health bonus');
  assert.equal(r8Bugs[1].hp, expectedR8Hp);

  // Boss 1 (Wave 10: Mother of Nothing): 9 ft tall slender pale legless upright worm, 3.5s smiling lunges, mouth poison spit, slow reveal, spawns ALONE
  assert.equal(getBossForWave(10), 'mother_of_nothing');
  const boss1 = ALIEN_TYPES.mother_of_nothing;
  assert.equal(boss1.name, 'MOTHER OF NOTHING');
  assert.equal(boss1.boss, true);
  assert.equal(boss1.soloRound, true);
  assert.equal(boss1.ranged, true);
  assert.equal(boss1.lungeInterval, 3.5);
  assert.equal(boss1.height, 2.75);
  assert.equal(boss1.specialMusic, 'mother_of_nothing');
  assert.ok(boss1.slowRevealDuration > 0, 'Expected slow horror reveal duration for Mother of Nothing');

  const r10Room = new GameRoom('VOID', 'host_10', { mode: MODES.COOP });
  r10Room._startWave(9); // populate enemies first to verify solo boss wave clears them
  assert.ok(r10Room.aliens.size > 0 || r10Room.waveRemainingToSpawn > 0);
  r10Room._startWave(10);
  const r10Aliens = [...r10Room.aliens.values()];
  assert.equal(r10Aliens.length, 1, 'Expected ONLY Mother of Nothing on Round 10');
  assert.equal(r10Aliens[0].type, 'mother_of_nothing');
  assert.equal(r10Aliens[0].name, 'MOTHER OF NOTHING');
  assert.equal(r10Room.waveRemainingToSpawn, 0, 'Expected 0 remaining wave enemies on Round 10 solo boss round');

  // Boss 2 (Wave 20: The Endless Hunger): scaled down ~13%, 20% faster, spawns 50 flesheater spiders with her (+ 2 Pinchers on R8+)
  assert.equal(getBossForWave(20), 'broodmother');
  const boss2 = ALIEN_TYPES.broodmother;
  assert.equal(boss2.name, 'THE ENDLESS HUNGER');
  assert.equal(boss2.height, 10.66);
  assert.equal(boss2.radius, 5.44);
  assert.equal(boss2.scale, 8.05);
  assert.equal(boss2.speed, 3.3);
  assert.deepEqual(boss2.spawnWithMinions, { type: 'flesheater_spider', count: 50 });

  // Verify GameRoom spawns The Endless Hunger + 50 flesheater spiders + 2 deformed bugs on Round 20
  const room = new GameRoom('TEST', 'host_1', { mode: MODES.COOP });
  room._startWave(20);
  const aliens = [...room.aliens.values()];
  const broodmothers = aliens.filter((a) => a.type === 'broodmother');
  const spiders = aliens.filter((a) => a.type === 'flesheater_spider');
  const r20Bugs = aliens.filter((a) => a.type === 'deformed_bug');
  assert.equal(broodmothers.length, 1, 'Expected 1 Broodmother on Round 20');
  assert.equal(spiders.length, 50, 'Expected 50 flesheater spiders spawned with Broodmother');
  assert.equal(r20Bugs.length, 2, 'Expected 2 deformed bugs spawned on Round 20');
  assert.equal(room.waveRemainingToSpawn, 102, 'Expected 102 remaining enemies after Boss 2 + 2 Deformed Bugs spawn on Round 20');

  // Boss 3 (Wave 30: Hollow Celestial): Scorpion boss, 10% stronger than Round 20 boss, special music, sandy sharp HUD, spawns ALONE
  assert.equal(getBossForWave(30), 'hollow_celestial');
  const boss3 = ALIEN_TYPES.hollow_celestial;
  assert.equal(boss3.name, 'HOLLOW CELESTIAL');
  assert.equal(boss3.boss, true);
  assert.equal(boss3.soloRound, true);
  assert.equal(boss3.specialMusic, 'hollow_celestial');
  assert.equal(boss3.sandySharpHud, true);
  assert.equal(boss3.hp, Math.round(boss2.hp * 1.1));
  assert.equal(boss3.speed, Number((boss2.speed * 1.1).toFixed(2)));
  assert.equal(boss3.damage, Number((boss2.damage * 1.1).toFixed(1)));
  assert.equal(boss3.attackRange, Number((boss2.attackRange * 1.1).toFixed(1)));
  assert.equal(boss3.attackCooldown, Number((boss2.attackCooldown / 1.1).toFixed(2)));
  assert.equal(boss3.score, Math.round(boss2.score * 1.1));

  // Verify GameRoom spawns Hollow Celestial completely ALONE on Round 30 (0 deformed bugs, 0 minions, 0 remaining wave enemies)
  const r30Room = new GameRoom('SAND', 'host_30', { mode: MODES.COOP });
  r30Room._startWave(30);
  const r30Aliens = [...r30Room.aliens.values()];
  assert.equal(r30Aliens.length, 1, 'Expected ONLY Hollow Celestial on Round 30');
  assert.equal(r30Aliens[0].type, 'hollow_celestial');
  assert.equal(r30Aliens[0].name, 'HOLLOW CELESTIAL');
  assert.equal(r30Room.waveRemainingToSpawn, 0, 'Expected 0 remaining wave enemies on Round 30 solo boss round');

  console.log('✓ Wave scaling, Pink Double Dash, Round 8+ Deformed Bugs (+15% HP), Round 30 Hollow Celestial (solo, +10% over R20), Cryo Grenade & 5-tier Shield Vest verified');
}

function waitForMsg(ws, predicate, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(new Error('Timed out waiting for WebSocket message'));
    }, timeoutMs);
    function onMsg(raw) {
      const msg = JSON.parse(raw.toString());
      if (predicate(msg)) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(msg);
      }
    }
    ws.on('message', onMsg);
  });
}

async function runTests() {
  testFloorBloodStainFade();
  testWaveAndBossRules();
  const server = createMultiplayerServer(0); // random ephemeral port
  const addr = await server.listen();
  const port = addr.port;
  const wsUrl = `ws://127.0.0.1:${port}`;
  const httpUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Verify HTTP Health API
    const healthRes = await fetch(`${httpUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    console.log('✓ HTTP /api/health responded OK');

    // 2. Connect Player 1 & Player 2 over WebSocket
    const p1 = new WebSocket(wsUrl);
    const welcome1P = waitForMsg(p1, (m) => m.type === MSG.WELCOME);
    const welcome1 = await welcome1P;
    assert.ok(welcome1.playerId);

    const p2 = new WebSocket(wsUrl);
    const welcome2 = await waitForMsg(p2, (m) => m.type === MSG.WELCOME);
    assert.ok(welcome2.playerId);
    console.log(`✓ Connected 2 WebSocket players (${welcome1.playerId}, ${welcome2.playerId})`);

    // 3. Player 1 creates a Co-Op room
    const joined1P = waitForMsg(p1, (m) => m.type === MSG.ROOM_JOINED);
    p1.send(JSON.stringify({
      type: MSG.CREATE_ROOM,
      name: 'ALPHA',
      mode: MODES.COOP,
      team: TEAMS.HUMAN,
      code: 'NEON',
    }));
    const joined1 = await joined1P;
    assert.equal(joined1.room.code, 'NEON');
    console.log('✓ Player 1 created room NEON');

    // 4. Player 2 joins room NEON
    const joined2P = waitForMsg(p2, (m) => m.type === MSG.ROOM_JOINED);
    p2.send(JSON.stringify({
      type: MSG.JOIN_ROOM,
      code: 'NEON',
      name: 'BRAVO',
      team: TEAMS.HUMAN,
    }));
    const joined2 = await joined2P;
    assert.equal(joined2.room.code, 'NEON');
    assert.equal(joined2.room.players, 2);
    console.log('✓ Player 2 joined room NEON (2/8 players)');

    // 5. Player 1 moves & Player 2 receives updated position in WORLD_SNAPSHOT
    p1.send(JSON.stringify({
      type: MSG.PLAYER_STATE,
      x: 4.25,
      y: 0,
      z: 9.5,
      yaw: 1.1,
      pitch: 0.1,
      weaponId: 'pulse_rifle',
    }));

    const snap = await waitForMsg(p2, (m) => {
      if (m.type !== MSG.WORLD_SNAPSHOT) return false;
      const alpha = (m.players || []).find((p) => p.name === 'ALPHA');
      return alpha && Math.abs(alpha.x - 4.25) < 0.2 && (m.aliens || []).length > 0;
    });
    assert.ok(snap.aliens.length > 0, 'Expected at least 1 alien spawned in wave 1');
    console.log(`✓ World snapshot synced movement & ${snap.aliens.length} live alien(s)`);

    // 6. Player 1 shoots and kills an alien with headshots -> both clients receive BLOOD_EVENT & KILL_EVENT
    const targetAlien = snap.aliens[0];
    const killPromise = waitForMsg(p2, (m) => m.type === MSG.KILL_EVENT && m.killerName === 'ALPHA');
    const bloodPromise = waitForMsg(p2, (m) => m.type === MSG.BLOOD_EVENT);

    // Fire 4 headshot bursts to guarantee kill
    for (let i = 0; i < 4; i++) {
      p1.send(JSON.stringify({
        type: MSG.PLAYER_SHOOT,
        weaponId: 'pulse_rifle',
        hits: [{ targetKind: 'alien', targetId: targetAlien.id, headshot: true, hx: targetAlien.x, hy: 1.3, hz: targetAlien.z }],
      }));
    }

    const bloodEv = await bloodPromise;
    assert.ok(bloodEv.count >= 10);
    const killEv = await killPromise;
    assert.equal(killEv.headshot, true);
    assert.ok(killEv.points >= 150);
    console.log(`✓ Authoritative kill + blood synced (+${killEv.points} PTS, headshot=${killEv.headshot})`);

    // 7. Player 1 purchases STAMIN-UP upgrade (600 pts; player started with 500 + kill pts >= 650)
    const upgPromise = waitForMsg(p1, (m) => m.type === MSG.UPGRADE_CONFIRMED && m.id === 'stamin_up');
    p1.send(JSON.stringify({
      type: MSG.BUY_UPGRADE,
      kind: 'upgrade',
      id: 'stamin_up',
    }));
    const upg = await upgPromise;
    assert.equal(upg.ok, true);
    assert.equal(upg.sfx, 'upgrade_stamin');
    console.log(`✓ Upgrade purchase validated with distinct SFX "${upg.sfx}" (remaining score: ${upg.score})`);

    p1.close();
    p2.close();
    console.log('\nALL MULTIPLAYER TESTS PASSED!');
  } finally {
    await server.close();
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
