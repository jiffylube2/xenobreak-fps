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
  BOSS_STRENGTH_MULTIPLIER,
  BOSS_TROPHIES,
  CHALLENGES,
  CRYO_FREEZE_DURATION,
  DEFORMED_BUG_COUNT_PER_WAVE,
  DEFORMED_BUG_HEALTH_MULT,
  DEFORMED_BUG_START_WAVE,
  DISMEMBER_SPAWN_MAX_ROUNDS,
  DISMEMBER_SPAWN_MIN_ROUNDS,
  DOUBLE_DASH_CHARGES,
  DOUBLE_JUMP_AURA_DURATION,
  DOUBLE_JUMP_HEIGHT_MULT,
  DOUBLE_JUMP_VELOCITY,
  ENEMY_SPEED_BASE_MULT,
  ENEMY_SPEED_POST_R10_MULT,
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
  PROTECTIVE_WALL_MARGIN,
  RPG_SPEND_UNLOCK,
  SCREEN_BLOOD_DISSOLVE_DURATION,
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
  SPARK_CONFIG,
  SPAWN_DIRECT_VIEW_COS,
  TEAMS,
  UPGRADES,
  WAVE_OVERLAP_KILL_RATIO,
  WEAPONS,
  WEAPON_ORDER,
  findSpawnOutsidePlayerView,
  getBossForWave,
  getEnemySpeedMultiplier,
  getFloorHeightAt,
  getNextDismemberRound,
  getUpgradeCost,
  getWaveEnemyCount,
  getWaveIntermissionDuration,
  getWaveOverlapKillThreshold,
  isInTrophyChamber,
  isInTrophyStairs,
  raycastMap,
  resolveHorizontalCollision,
} from '../shared/protocol.js';
import { FLOOR_BLOOD_FADE_DURATION, GameRenderer, computeFloorBloodFade } from '../client/engine.js';
import { XenobreakGame } from '../client/main.js';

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
  renderer.floorBreaches = [];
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

  // Screen visor blood dissolves cleanly in 2.5 seconds
  assert.equal(SCREEN_BLOOD_DISSOLVE_DURATION, 2.5);
  renderer.addVisorBloodSplatter(1.0);
  assert.ok(renderer.visorBlood.length > 0);
  assert.equal(renderer.visorBlood[0].maxLife, 2.5);
  renderer.updateEffects(1.25);
  assert.ok(renderer.visorBlood.length > 0, 'Visor blood must still be dissolving at 1.25s');
  renderer.updateEffects(1.26);
  assert.equal(renderer.visorBlood.length, 0, 'Visor blood must completely dissolve in 2.5s');

  console.log('✓ Floor blood stains fade over 3.5s & screen visor blood dissolves cleanly in 2.5s');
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
  // Rounds 14-21: back to 30 total enemies per round
  for (let r = 14; r <= 21; r++) {
    assert.equal(getWaveEnemyCount(r), 30, `Round ${r} should have 30 enemies`);
  }
  // Rounds 22-31 & 32-50: consistent 35 total enemies per round until Round 50
  for (let r = 22; r <= 50; r++) {
    assert.equal(getWaveEnemyCount(r), 35, `Round ${r} should have 35 enemies`);
  }
  // After Round 50: scales up by +10 per round, capping at 500
  assert.equal(getWaveEnemyCount(51), 45);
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

  // Sniper removed, RPG-7 in its North Overwatch Wall spot for 500 pts, Dual Akimbo Desert Eagles & Immunity Shield
  assert.equal(WEAPONS.railgun, undefined, 'Sniper (railgun) must be removed from WEAPONS');
  assert.ok(!WEAPON_ORDER.includes('railgun'), 'Sniper must be removed from WEAPON_ORDER');
  assert.equal(MEGA_POWERUP_POINTS, 3000);
  assert.ok(WEAPON_ORDER.includes('rpg'));
  assert.equal(WEAPONS.rpg.cost, 500);
  assert.equal(WEAPONS.rpg.explosive, true);
  const rpgWallBuy = MAP_CONFIG.wallWeapons.find((w) => w.id === 'rpg');
  assert.ok(rpgWallBuy, 'RPG-7 must be placed on the North Overwatch Wall');
  assert.equal(rpgWallBuy.z, -27.12);
  assert.ok(WEAPON_ORDER.includes('deagle_akimbo'), 'Dual Desert Eagles must be in WEAPON_ORDER');
  assert.equal(WEAPONS.deagle_akimbo.akimbo, true);
  assert.equal(WEAPONS.deagle_akimbo.loudScream, true);
  assert.equal(UPGRADES.immunity_shield.baseCost, 650);
  assert.equal(getUpgradeCost('immunity_shield', 0), 650);

  // Challenge System, 75-kill Gold Milestone & 7500-point Cryo Ice Grenade (3s freeze)
  assert.equal(GOLD_KILL_MILESTONE, 75);
  assert.ok(CHALLENGES.length >= 8);
  assert.equal(UPGRADES.cryo_grenade.baseCost, 7500);
  assert.equal(getUpgradeCost('cryo_grenade', 0), 7500);
  assert.equal(CRYO_FREEZE_DURATION, 3.0);

  // Verify GameRoom Cryo Ice Grenade purchase (7500 pts), RPG-7 (500 pts), Dual Deagles & Immunity (650 pts)
  const cryoRoom = new GameRoom('CRYO', 'host_c', { mode: MODES.COOP });
  const fakeWs = { readyState: 1, send() {} };
  const added = cryoRoom.addPlayer(fakeWs, 'p_cryo', 'VANCE', TEAMS.HUMAN);
  added.player.score = 8650;
  cryoRoom.handleMessage('p_cryo', { type: MSG.BUY_UPGRADE, kind: 'upgrade', id: 'cryo_grenade' });
  assert.equal(added.player.upgrades.cryo_grenade, 1);
  assert.equal(added.player.score, 1150);
  cryoRoom.handleMessage('p_cryo', { type: MSG.BUY_UPGRADE, kind: 'weapon', id: 'rpg' });
  assert.equal(added.player.unlockedWeapons.rpg, true);
  assert.equal(added.player.weaponId, 'rpg');
  assert.equal(added.player.score, 650);
  cryoRoom.handleMessage('p_cryo', { type: MSG.BUY_UPGRADE, kind: 'upgrade', id: 'immunity_shield' });
  assert.equal(added.player.upgrades.immunity_shield, 1);
  assert.equal(added.player.score, 0);
  const frozenAlien = cryoRoom._spawnAlien('mauler');
  frozenAlien.emergeTimer = 0;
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
  assert.ok(MAP_CONFIG.shieldStation, 'Shield Vest station must exist beside South Armory Table');
  assert.equal(POWERUP_DROP_CONFIG.maxPerRound, 2);
  assert.equal(POWERUP_DROP_CONFIG.baseDropChance, 0.51);
  assert.equal(POWERUP_DROP_CONFIG.nukeFrequencyMultiplier, 0.9, 'Nuke popup/drop frequency must be decreased by 10%');
  const healthAmmoCount = POWERUP_DROP_CONFIG.pool.filter((k) => k === 'max_ammo' || k === 'max_health').length;
  assert.equal(healthAmmoCount, 6);

  // Verify Armory Box removed and replaced by Longish Armory Weapons Table (clear of Shield Station)
  assert.equal(MAP_CONFIG.boxes.some((b) => b.tex === 'armory'), false, 'Legacy tall Armory Box must be removed');
  const armoryTableBox = MAP_CONFIG.boxes.find((b) => b.collisionOnly && b.w >= 6.0 && b.y1 <= 1.2);
  assert.ok(armoryTableBox, 'Longish Armory Weapons Table collision footprint must exist');
  assert.ok(MAP_CONFIG.armoryKiosk.tableW >= 6.0, 'Armory table must be longish (>= 6.0m)');
  assert.ok(
    armoryTableBox.x + armoryTableBox.w * 0.5 < MAP_CONFIG.shieldStation.displayX - 1.25,
    'Armory Weapons Table must leave clear space beside Shield Vest Station'
  );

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
  assert.equal(shAdded.player.score, 750);
  shAdded.player.x = 0;
  shAdded.player.z = 0;
  const attacker = shieldRoom._spawnAlien('skitter');
  attacker.emergeTimer = 0;
  attacker.x = 0.5;
  attacker.z = 0.5;
  attacker.attackTimer = 0;
  shieldRoom.lastTickAt = Date.now() - 50;
  shieldRoom.tick();
  assert.equal(shAdded.player.hp, 100, 'Shield must absorb damage before HP');
  assert.ok(shAdded.player.shield < 200 && shAdded.player.shield > 0, 'Shield should absorb the hit');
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

  // Double Jump upgrade in Armory (500 PTS, 2x normal jump height)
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

  // Main menu cleaned up & Challenges moved off gameplay HUD into separate Pause Challenges menu
  assert.ok(Array.isArray(GAME_UPDATES) && GAME_UPDATES.length >= 4, 'GAME_UPDATES must list game updates');
  const indexHtml = fs.readFileSync(path.resolve('client/index.html'), 'utf8');
  assert.ok(!indexHtml.includes('id="challenge-hud"'), 'Challenges HUD must be removed from gameplay screen');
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

  // Verify ALL bosses are +65% stronger AND fight completely SOLO (zero other enemies on ANY boss round!)
  assert.equal(BOSS_STRENGTH_MULTIPLIER, 1.65);
  assert.equal(ALIEN_TYPES.mother_of_nothing.hp, 2412);
  assert.equal(ALIEN_TYPES.tyrant.hp, 2300);
  assert.equal(ALIEN_TYPES.broodmother.hp, 2693);
  assert.equal(ALIEN_TYPES.hollow_celestial.hp, 2962);
  assert.equal(ALIEN_TYPES.butcher.hp, 3142);
  assert.equal(ALIEN_TYPES.leviathan.hp, 3310);
  assert.equal(ALIEN_TYPES.reaper.hp, 3086);
  assert.equal(ALIEN_TYPES.juggernaut.hp, 4348);
  assert.equal(ALIEN_TYPES.overlord.hp, 4909);
  assert.equal(ALIEN_TYPES.maul_unending.hp, 11781);

  for (const bossRound of [10, 20, 30, 40, 50, 55, 60, 70]) {
    const expectedBoss = getBossForWave(bossRound);
    assert.ok(expectedBoss, `Expected boss on Round ${bossRound}`);
    assert.equal(ALIEN_TYPES[expectedBoss].soloRound, true, `Boss ${expectedBoss} must have soloRound=true`);
    const bRoom = new GameRoom(`B${bossRound}`, `host_${bossRound}`, { mode: MODES.COOP });
    bRoom._startWave(bossRound - 1);
    bRoom._startWave(bossRound);
    const bAliens = [...bRoom.aliens.values()];
    assert.equal(bAliens.length, 1, `Round ${bossRound} must spawn ONLY the boss (${expectedBoss}), got ${bAliens.length}`);
    assert.equal(bAliens[0].type, expectedBoss);
    assert.equal(bRoom.waveRemainingToSpawn, 0, `Round ${bossRound} must have 0 remaining regular enemies`);
  }

  // Boss 1, 2, 3 detailed checks
  const boss1 = ALIEN_TYPES.mother_of_nothing;
  assert.equal(boss1.name, 'MOTHER OF NOTHING');
  assert.equal(boss1.boss, true);
  assert.equal(boss1.soloRound, true);
  assert.equal(boss1.ranged, true);
  assert.equal(boss1.lungeInterval, 3.5);
  assert.equal(boss1.height, 8.25);
  assert.equal(boss1.radius, 2.16);
  assert.equal(boss1.collisionRadius, 1.95);
  assert.equal(boss1.scale, 4.65);
  assert.equal(boss1.specialMusic, 'mother_of_nothing');
  assert.ok(boss1.slowRevealDuration > 0);

  const boss2 = ALIEN_TYPES.broodmother;
  assert.equal(boss2.name, 'THE ENDLESS HUNGER');
  assert.equal(boss2.height, 9.59);
  assert.equal(boss2.radius, 4.9);
  assert.equal(boss2.collisionRadius, 1.96);
  assert.equal(boss2.scale, 7.25);
  assert.equal(boss2.speed, 3.3);
  assert.equal(boss2.soloRound, true);
  assert.equal(boss2.spawnWithMinions, undefined);
  assert.ok(!boss2.summonsMites);

  // Shield Station +25% bigger & Wallbuy front-only visibility
  assert.equal(MAP_CONFIG.shieldStation.scale, 1.25);
  assert.equal(SPARK_CONFIG.activeDuration, 30.0);
  assert.equal(SPARK_CONFIG.height, ALIEN_TYPES.crawler.height);
  assert.equal(SPARK_CONFIG.radius, ALIEN_TYPES.crawler.radius);
  const ww0 = MAP_CONFIG.wallWeapons[0];
  const [nx, , nz] = ww0.normal;
  assert.equal(
    GameRenderer.prototype._isPlayerInFrontOfWallBuy({ isMenu: false, player: { x: ww0.x + nx * 2.5, y: ww0.floorY, z: ww0.z + nz * 2.5 } }, ww0),
    true
  );
  assert.equal(
    GameRenderer.prototype._isPlayerInFrontOfWallBuy({ isMenu: false, player: { x: ww0.x + nx * 12.0, y: ww0.floorY, z: ww0.z + nz * 12.0 } }, ww0),
    false
  );
  assert.equal(
    GameRenderer.prototype._isPlayerInFrontOfWallBuy({ isMenu: false, player: { x: ww0.x - nx * 2.0, y: ww0.floorY, z: ww0.z - nz * 2.0 } }, ww0),
    false
  );

  // Boss 3 (Wave 30: Hollow Celestial): 10% stronger than Round 20 boss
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

  // Verify Electric Shock Grenade config, touch UI, burning HUD edge, and server chain-lightning stringing
  assert.ok(UPGRADES.shock_pack, 'shock_pack must exist in Armory UPGRADES');
  assert.equal(SHOCK_GRENADE_PACK_COUNT, 3);
  assert.equal(SHOCK_GRENADE_START_COUNT, 2);
  assert.ok(SHOCK_BLAST_RADIUS >= 9 && SHOCK_CHAIN_RADIUS >= 8 && SHOCK_MAX_CHAIN_TARGETS >= 6);
  assert.ok(indexHtml.includes('id="tb-shock"'), 'iPhone touch HUD must include #tb-shock Electric Shock Grenade button');
  const stylesCss = fs.readFileSync(path.resolve('client/styles.css'), 'utf8');
  assert.ok(stylesCss.includes('powerupBurningEdge'), 'Powerup announcements must have burning edge styling');
  const engineJs = fs.readFileSync(path.resolve('client/engine.js'), 'utf8');
  assert.ok(engineJs.includes('state.powerupBurnTimer'), 'HUD canvas must render burning edge during powerup announcements');
  assert.ok(engineJs.includes('state.shockChains'), '3D renderer must draw live electric shock chains between enemies');

  const shockRoom = new GameRoom('SHCK', 'host_sh', { mode: MODES.COOP });
  shockRoom.addPlayer(fakeWs, 'p_shock', 'VANCE', TEAMS.HUMAN);
  const a1 = shockRoom._spawnAlien('mauler');
  const a2 = shockRoom._spawnAlien('mauler');
  const a3 = shockRoom._spawnAlien('mauler');
  const aFar = shockRoom._spawnAlien('mauler');
  for (const a of [a1, a2, a3, aFar]) a.emergeTimer = 0;
  a1.hp = a1.maxHp = 500; a1.x = 0; a1.z = 0;
  a2.hp = a2.maxHp = 500; a2.x = 7.5; a2.z = 0;
  a3.hp = a3.maxHp = 500; a3.x = 15.5; a3.z = 0;
  aFar.hp = aFar.maxHp = 500; aFar.x = 40; aFar.z = 40;
  shockRoom.handleMessage('p_shock', { type: MSG.PLAYER_GRENADE, kind: 'shock_grenade', x: 0, y: 0, z: 0 });
  assert.equal(a1.shockTimer, SHOCK_DURATION);
  assert.equal(a2.shockTimer, SHOCK_DURATION);
  assert.equal(a3.shockTimer, SHOCK_DURATION);
  assert.equal(aFar.shockTimer || 0, 0);
  assert.equal(a1.hp, 500 - SHOCK_INITIAL_DAMAGE);
  assert.equal(a3.hp, 500 - SHOCK_INITIAL_DAMAGE);
  const a3StartX = a3.x;
  shockRoom.lastTickAt = Date.now() - 50;
  shockRoom.tick();
  assert.equal(a3.x, a3StartX);
  assert.ok(a3.shockTimer < SHOCK_DURATION && a3.shockTimer > SHOCK_DURATION - 0.5);

  console.log('✓ Burning HUD edge, +65% stronger solo bosses (all boss rounds), Electric Shock Chain Grenade, Cryo Grenade & 5-tier Shield Vest verified');
}

function testCircularArenaSpeedOverlapAndAutoCollect() {
  // 1. Circular map expanded by +15% (23.75 -> 27.3125 radius)
  assert.equal(MAP_CONFIG.circular, true, 'Map must be circular');
  assert.equal(MAP_CONFIG.halfSize, 27.3125, 'Map halfSize must be +15% bigger (27.3125)');
  assert.equal(MAP_CONFIG.radius, 27.3125, 'Circular map radius must be 27.3125');
  for (const b of MAP_CONFIG.boxes) {
    const cornerR = Math.hypot(Math.abs(b.x) + b.w * 0.5, Math.abs(b.z) + b.d * 0.5);
    assert.ok(
      cornerR <= MAP_CONFIG.radius + 0.15,
      `Box at (${b.x}, ${b.z}) w=${b.w} d=${b.d} extends outside circular arena (r=${cornerR.toFixed(2)} > ${MAP_CONFIG.radius})`
    );
  }
  const diagCol = resolveHorizontalCollision(25, 0, 25, 0.5);
  const maxAllowedR = MAP_CONFIG.radius - 0.5 - PROTECTIVE_WALL_MARGIN;
  assert.ok(
    Math.hypot(diagCol.x, diagCol.z) <= maxAllowedR + 1e-4,
    `Circular collision must clamp diagonal to <= ${maxAllowedR.toFixed(2)} (got ${Math.hypot(diagCol.x, diagCol.z).toFixed(2)})`
  );
  const rayAng = (-35 * Math.PI) / 180;
  const hitWall = raycastMap(0, 1.5, 0, Math.cos(rayAng), 0, Math.sin(rayAng), 60);
  assert.equal(hitWall.hit, true);
  assert.equal(hitWall.box, 'perimeter_wall');
  assert.ok(Math.abs(Math.hypot(hitWall.x, hitWall.z) - MAP_CONFIG.radius) < 0.08, 'Raycast must hit circular wall at exact radius');
  assert.ok(hitWall.normal[0] < -0.75 && hitWall.normal[2] > 0.5, 'Circular wall raycast normal must point radially inward');

  // 2. Enemy speed increased by +10% (Rounds 1-10) and +20% after Round 10 (Round 11+)
  assert.equal(ENEMY_SPEED_BASE_MULT, 1.10);
  assert.equal(ENEMY_SPEED_POST_R10_MULT, 1.20);
  assert.equal(getEnemySpeedMultiplier(1), 1.10);
  assert.equal(getEnemySpeedMultiplier(10), 1.10);
  assert.equal(getEnemySpeedMultiplier(11), 1.20);
  assert.equal(getEnemySpeedMultiplier(30), 1.20);

  const speedRoom = new GameRoom('SPD1', 'host_spd', { mode: MODES.COOP });
  speedRoom.wave = 1;
  const r1Skitter = speedRoom._spawnAlien('skitter');
  assert.ok(Math.abs(r1Skitter.speed - ALIEN_TYPES.skitter.speed * 1.10) < 1e-6, 'Round 1 enemy speed must be +10%');
  speedRoom.wave = 10;
  const r10Skitter = speedRoom._spawnAlien('skitter');
  const expectedR10 = ALIEN_TYPES.skitter.speed * (1 + Math.min(0.35, 9 * 0.03)) * 1.10;
  assert.ok(Math.abs(r10Skitter.speed - expectedR10) < 1e-6, 'Round 10 enemy speed must still use +10% multiplier');
  speedRoom.wave = 11;
  const r11Skitter = speedRoom._spawnAlien('skitter');
  const expectedR11 = ALIEN_TYPES.skitter.speed * (1 + Math.min(0.35, 10 * 0.03)) * 1.20;
  assert.ok(Math.abs(r11Skitter.speed - expectedR11) < 1e-6, 'Round 11+ enemy speed must step up to +20% multiplier');

  // 3. Spawn enemies just outside direct player view
  const testPlayers = [
    { x: 0, y: 0, z: 18.2, yaw: 0 },
    { x: 0, y: 0, z: 0, yaw: Math.PI * 0.5 },
    { x: -10, y: 0, z: 5, yaw: -0.8 },
  ];
  for (const tp of testPlayers) {
    const fx = -Math.sin(tp.yaw);
    const fz = -Math.cos(tp.yaw);
    for (let i = 0; i < 12; i++) {
      const sp = findSpawnOutsidePlayerView([tp], 0.65);
      const r = Math.hypot(sp.x, sp.z);
      assert.ok(r <= MAP_CONFIG.radius - 0.65 - PROTECTIVE_WALL_MARGIN + 0.05, 'Spawn must be inside circular arena');
      const vx = sp.x - tp.x;
      const vz = sp.z - tp.z;
      const d = Math.hypot(vx, vz);
      assert.ok(d >= 5.5, `Spawn must not appear on top of player (dist=${d.toFixed(2)})`);
      const dot = (vx * fx + vz * fz) / d;
      if (dot > SPAWN_DIRECT_VIEW_COS) {
        const los = raycastMap(tp.x, 1.5, tp.z, vx / d, 0, vz / d, Math.max(0.5, d - 0.6));
        assert.equal(los.hit, true, 'Unoccluded enemy must never spawn inside direct player view cone');
      }
    }
  }

  // 4. Overlap waves triggering next wave after 90% of enemies are killed
  assert.equal(WAVE_OVERLAP_KILL_RATIO, 0.9);
  assert.equal(getWaveOverlapKillThreshold(25), 23);
  assert.equal(getWaveOverlapKillThreshold(30), 27);
  assert.equal(getWaveOverlapKillThreshold(35), 32);
  assert.equal(getWaveOverlapKillThreshold(1), 1);

  const overlapRoom = new GameRoom('OVLP', 'host_ov', { mode: MODES.COOP });
  const fakeWs = { readyState: 1, send() {} };
  const addedOv = overlapRoom.addPlayer(fakeWs, 'p_ov', 'VANCE', TEAMS.HUMAN);
  overlapRoom._startWave(1);
  assert.equal(overlapRoom.wave, 1);
  assert.equal(overlapRoom.waveTotal, 25);
  while (overlapRoom.waveRemainingToSpawn > 0) {
    overlapRoom._spawnAlien('skitter');
    overlapRoom.waveRemainingToSpawn -= 1;
  }
  assert.equal(overlapRoom.aliens.size, 25);
  const allR1 = [...overlapRoom.aliens.values()];
  for (let i = 0; i < 22; i++) {
    overlapRoom._damageAlien(allR1[i], addedOv.player, 9999, false, 0, 1, 0);
  }
  overlapRoom.lastTickAt = Date.now() - 50;
  overlapRoom.tick();
  assert.equal(overlapRoom.wave, 1, 'Wave must NOT overlap at 22/25 kills (88%)');
  assert.equal(overlapRoom.aliens.size, 3);
  overlapRoom._damageAlien(allR1[22], addedOv.player, 9999, false, 0, 1, 0);
  overlapRoom.lastTickAt = Date.now() - 50;
  overlapRoom.tick();
  assert.equal(overlapRoom.wave, 2, 'Wave 2 must trigger immediately once 90% (23/25) of Wave 1 enemies are killed');
  assert.equal(overlapRoom.waveKills, 0, 'New overlapping wave must start with 0 waveKills');
  assert.equal(overlapRoom.aliens.size, 2, 'The 2 surviving Wave 1 stragglers must remain alive and overlap into Wave 2');
  for (const straggler of [...overlapRoom.aliens.values()]) {
    assert.equal(straggler.wave, 1);
    overlapRoom._damageAlien(straggler, addedOv.player, 9999, false, 0, 1, 0);
  }
  assert.equal(overlapRoom.waveKills, 0, 'Killing previous-wave stragglers must not count toward new wave overlap kills');

  // 5. Auto-collect drops at round end preserves dark-purple Dismember Bombs
  const collectedKinds = [];
  const mockGame = Object.create(XenobreakGame.prototype);
  mockGame.pickups = [
    { kind: 'max_ammo', x: 5, y: 0, z: -4, life: 12 },
    { kind: 'max_health', x: -6, y: 0, z: 3, life: 18 },
    { kind: 'mega_wipe', x: 2, y: 0, z: 2, life: 40 },
  ];
  mockGame.renderer = { spawnSparks() {} };
  mockGame._pushKillFeed = () => {};
  mockGame.triggerPowerupPickup = (kind, opts) => {
    collectedKinds.push({ kind, autoCollected: Boolean(opts && opts.autoCollected) });
  };
  const count = mockGame._autoCollectRoundEndDrops();
  assert.equal(count, 2, 'Restorative drops must be auto-collected at round end');
  assert.equal(mockGame.pickups.length, 1, 'Dismember Bomb must remain on arena floor');
  assert.equal(mockGame.pickups[0].kind, 'mega_wipe');
  assert.deepEqual(
    collectedKinds,
    [
      { kind: 'max_health', autoCollected: true },
      { kind: 'max_ammo', autoCollected: true },
    ]
  );

  console.log('✓ +15% larger circular arena, speed ramp, out-of-view spawns, 90% overlap & round-end auto-collect verified');
}

function testNewFeaturesAndBugFixes() {
  // 1. Storyline, AI photos & Enemy Log completely removed
  assert.equal(fs.existsSync(path.resolve('client/lore.js')), false, 'client/lore.js must be deleted');
  assert.equal(fs.existsSync(path.resolve('client/art')), false, 'client/art AI photos folder must be deleted');
  const indexHtml = fs.readFileSync(path.resolve('client/index.html'), 'utf8');
  assert.ok(!indexHtml.includes('storyline-overlay'), 'Storyline overlay must be removed from HTML');
  assert.ok(!indexHtml.includes('enemy-log-overlay'), 'Enemy Log overlay must be removed from HTML');
  assert.ok(!indexHtml.includes('btn-storyline'), 'Storyline button must be removed from HTML');
  assert.ok(!indexHtml.includes('btn-enemy-log'), 'Enemy Log button must be removed from HTML');

  // 2. Underground Accessible Trophy Vault for Vance's Boss Trophies
  const tr = MAP_CONFIG.trophyRoom;
  assert.ok(tr && tr.stairs && tr.chamber && Array.isArray(tr.pedestals), 'Trophy room config must exist');
  assert.equal(tr.pedestals.length, 8, 'Trophy room must have 8 boss trophy pedestals');
  const midStairX = (tr.stairs.x0 + tr.stairs.x1) * 0.5;
  const midStairZ = (tr.stairs.z0 + tr.stairs.z1) * 0.5;
  assert.equal(isInTrophyStairs(midStairX, midStairZ), true);
  const midStairY = getFloorHeightAt(midStairX, -1.5, midStairZ, 0.44);
  assert.ok(midStairY < -1.0 && midStairY > -3.0, `Stairs must descend smoothly (got y=${midStairY})`);
  const chMidX = (tr.chamber.x0 + tr.chamber.x1) * 0.5;
  const chMidZ = (tr.chamber.z0 + tr.chamber.z1) * 0.5;
  assert.equal(isInTrophyChamber(chMidX, chMidZ), true);
  assert.equal(getFloorHeightAt(chMidX, -3.5, chMidZ, 0.44), tr.chamber.floorY, 'Underground chamber floor must be -4.0');
  const blockedEnemy = resolveHorizontalCollision(midStairX, 0, midStairZ, 0.65, 0.75, { blockUnderground: true });
  assert.equal(isInTrophyStairs(blockedEnemy.x, blockedEnemy.z), false, 'Enemies must be blocked from falling into Trophy Vault stairwell');

  // 3. Every Boss Trophy has a unique Physical Ability
  const mainTrophies = [
    'mother_of_nothing', 'broodmother', 'hollow_celestial', 'leviathan',
    'reaper', 'juggernaut', 'overlord', 'maul_unending',
  ];
  const seenKeys = new Set();
  for (const bossId of mainTrophies) {
    const t = BOSS_TROPHIES[bossId];
    assert.ok(t, `Missing trophy for ${bossId}`);
    assert.ok(t.abilityKey && t.abilityName && t.abilityDesc, `Trophy ${bossId} must define a Physical Ability`);
    seenKeys.add(t.abilityKey);
  }
  assert.equal(seenKeys.size, 8, 'All 8 boss trophies must have distinct Physical Abilities');

  // 4. Maul the Unending: long 22-segment serpentine design that wraps around pillars
  const maulSpec = ALIEN_TYPES.maul_unending;
  assert.equal(maulSpec.serpentine, true);
  assert.ok(maulSpec.segmentCount >= 20, 'Maul must have >= 20 articulated body segments');
  const maulRoom = new GameRoom('MAUL', 'host_m', { mode: MODES.COOP });
  maulRoom._startWave(55);
  const maul = [...maulRoom.aliens.values()][0];
  assert.equal(maul.type, 'maul_unending');
  assert.ok(Array.isArray(maul.segments) && maul.segments.length === maulSpec.segmentCount);
  const totalChainDist = maul.segments.reduce((acc, s, idx) => {
    if (idx === 0) return 0;
    return acc + Math.hypot(s.x - maul.segments[idx - 1].x, s.z - maul.segments[idx - 1].z);
  }, 0);
  assert.ok(totalChainDist > 18.0, `Maul body chain must be very long (got ${totalChainDist.toFixed(1)}m)`);

  // 5. Enemies crawl up through the floor (no red portals)
  const floorRoom = new GameRoom('FLR', 'host_f', { mode: MODES.COOP });
  const crawled = floorRoom._spawnAlien('skitter');
  assert.ok(crawled.emergeDuration > 0 && crawled.emergeTimer > 0, 'Enemies must emerge crawling up through the floor');
  const engineJs = fs.readFileSync(path.resolve('client/engine.js'), 'utf8');
  assert.ok(!engineJs.includes('this.textures.portal'), 'Red portals must be removed from rendering');
  assert.ok(engineJs.includes('this.textures.floorBreach'), 'Floor breach fissures must render under emerging enemies');

  // 6. Dark purple slow-hover Dismember bomb every 3-4 randomized rounds
  assert.equal(DISMEMBER_SPAWN_MIN_ROUNDS, 3);
  assert.equal(DISMEMBER_SPAWN_MAX_ROUNDS, 4);
  for (let i = 0; i < 40; i++) {
    const nxt = getNextDismemberRound(10);
    assert.ok(nxt === 13 || nxt === 14, `Expected next Dismember round 13 or 14, got ${nxt}`);
  }
  assert.ok(engineJs.includes('slowHover'), 'Dismember bomb must use slow hover animation');
  assert.ok(engineJs.includes('#c084fc'), 'Dismember bomb label must be purple');

  // 7. Single dedicated boss health bar & 13% smaller HUD
  assert.ok(engineJs.includes('if (!a.boss && (a.hp < a.maxHp || isFrozen || isShocked))'), 'Bosses must not push duplicate floating health bars');
  assert.ok(engineJs.includes('ctx.scale(0.87, 0.87)'), 'Canvas2D HUD must be scaled 13% smaller (0.87x)');
  const stylesCss = fs.readFileSync(path.resolve('client/styles.css'), 'utf8');
  assert.ok(stylesCss.includes('scale(0.87)'), 'DOM gameplay HUD must be scaled 13% smaller (0.87x)');

  console.log('✓ Trophy Vault, 8 Trophy Abilities, Long Maul, Floor Emergence, Dark Purple Dismember, Single Boss Bar & 13% Smaller HUD verified');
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
  testCircularArenaSpeedOverlapAndAutoCollect();
  testNewFeaturesAndBugFixes();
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
    assert.ok(killEv.points >= 125);
    console.log(`✓ Authoritative kill + blood synced (+${killEv.points} PTS, headshot=${killEv.headshot})`);

    // 7. Player 1 purchases STAMIN-UP upgrade (600 pts; player started with 500 + kill pts >= 625)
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
