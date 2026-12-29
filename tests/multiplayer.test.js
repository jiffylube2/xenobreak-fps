// End-to-end automated integration test for the XENOBREAK Multiplayer Server
// Verifies HTTP health/rooms API, WebSocket room creation, player join,
// movement sync, authoritative alien kill/blood/score broadcast, and upgrade SFX confirmation.

import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createMultiplayerServer } from '../server/index.js';
import { GameRoom } from '../server/room.js';
import { ALIEN_TYPES, MSG, MODES, TEAMS, getBossForWave, getWaveEnemyCount } from '../shared/protocol.js';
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
  // Rounds 1-7: 25 enemies
  for (let r = 1; r <= 7; r++) {
    assert.equal(getWaveEnemyCount(r), 25, `Round ${r} should have 25 enemies`);
  }
  // Goes up by 15 every other round starting at Round 8
  assert.equal(getWaveEnemyCount(8), 40);
  assert.equal(getWaveEnemyCount(9), 40);
  assert.equal(getWaveEnemyCount(10), 55);
  assert.equal(getWaveEnemyCount(11), 55);
  assert.equal(getWaveEnemyCount(20), 130);
  // Caps at 500 enemies (Round 70+)
  assert.equal(getWaveEnemyCount(68), 490);
  assert.equal(getWaveEnemyCount(69), 490);
  assert.equal(getWaveEnemyCount(70), 500);
  assert.equal(getWaveEnemyCount(100), 500);

  // Boss 2 (Wave 20: Broodmother): 5x bigger, 20% faster, spawns 50 flesheater spiders with her
  assert.equal(getBossForWave(20), 'broodmother');
  const boss2 = ALIEN_TYPES.broodmother;
  assert.equal(boss2.height, 12.25);
  assert.equal(boss2.radius, 6.25);
  assert.equal(boss2.scale, 9.25);
  assert.equal(boss2.speed, 3.3);
  assert.deepEqual(boss2.spawnWithMinions, { type: 'flesheater_spider', count: 50 });

  // Verify GameRoom spawns Broodmother + 50 flesheater spiders on Round 20
  const room = new GameRoom('TEST', 'host_1', { mode: MODES.COOP });
  room._startWave(20);
  const aliens = [...room.aliens.values()];
  const broodmothers = aliens.filter((a) => a.type === 'broodmother');
  const spiders = aliens.filter((a) => a.type === 'flesheater_spider');
  assert.equal(broodmothers.length, 1, 'Expected 1 Broodmother on Round 20');
  assert.equal(spiders.length, 50, 'Expected 50 flesheater spiders spawned with Broodmother');
  assert.equal(room.waveRemainingToSpawn, 129, 'Expected 129 remaining enemies after Boss 2 spawns on Round 20');
  console.log('✓ Wave scaling (R1-7=25, +15 every 2 rounds, cap 500) & Boss 2 (5x size, +20% speed, 50 flesheater spiders) verified');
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
