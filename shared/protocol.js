// Shared constants, map geometry, weapons, upgrades, alien definitions, and multiplayer protocol
// Used identically by both the browser client and the authoritative Node.js WebSocket server.

export const PROTOCOL_VERSION = 1;
export const SERVER_TICK_RATE = 20;

export const MSG = {
  HELLO: 'hello',
  WELCOME: 'welcome',
  ROOM_LIST: 'room_list',
  CREATE_ROOM: 'create_room',
  JOIN_ROOM: 'join_room',
  LEAVE_ROOM: 'leave_room',
  ROOM_JOINED: 'room_joined',
  ROOM_ERROR: 'room_error',
  TEAM_SELECT: 'team_select',
  START_MATCH: 'start_match',
  PLAYER_STATE: 'player_state',
  PLAYER_SHOOT: 'player_shoot',
  PLAYER_MELEE: 'player_melee',
  PLAYER_GRENADE: 'player_grenade',
  BUY_UPGRADE: 'buy_upgrade',
  ACTIVATE_STREAK: 'activate_streak',
  WORLD_SNAPSHOT: 'world_snapshot',
  HIT_CONFIRM: 'hit_confirm',
  KILL_EVENT: 'kill_event',
  BLOOD_EVENT: 'blood_event',
  UPGRADE_CONFIRMED: 'upgrade_confirmed',
  STREAK_EVENT: 'streak_event',
  WAVE_EVENT: 'wave_event',
  CHAT_EVENT: 'chat_event',
  PING: 'ping',
  PONG: 'pong',
};

export const TEAMS = {
  HUMAN: 'human',
  ALIEN: 'alien',
};

export const MODES = {
  COOP: 'coop',       // Humans vs AI Alien Horde (fully playable)
  VERSUS: 'versus',   // Humans vs Aliens PvP (launchable multiplayer framework)
};

export const WEAPONS = {
  pulse_rifle: {
    id: 'pulse_rifle',
    slot: 1,
    name: 'VX-47 PULSE',
    category: 'ASSAULT RIFLE',
    cost: 0,
    unlockedByDefault: true,
    damage: 30,
    headshotMult: 2.0,
    fireRate: 0.095,     // seconds between shots
    magSize: 30,
    maxReserve: 180,
    reloadTime: 1.55,
    pellets: 1,
    spreadHip: 0.022,
    spreadAds: 0.004,
    recoilPitch: 0.022,
    recoilKick: 0.16,
    range: 75,
    auto: true,
    color: '#2b9eb3',
    muzzleColor: [0.32, 0.86, 0.96],
    adsZoom: 54,
    sfx: 'pulse_rifle',
  },
  shotgun: {
    id: 'shotgun',
    slot: 2,
    name: 'M880 BREACHER',
    category: 'SPREAD BLUNDERBUSS',
    cost: 700,
    unlockedByDefault: false,
    damage: 21,
    headshotMult: 1.65,
    fireRate: 0.68,
    magSize: 8,
    maxReserve: 56,
    reloadTime: 1.95,
    pellets: 8,
    spreadHip: 0.088,
    spreadAds: 0.048,
    recoilPitch: 0.072,
    recoilKick: 0.42,
    range: 28,
    auto: false,
    color: '#d62828',
    muzzleColor: [1.0, 0.45, 0.18],
    adsZoom: 60,
    sfx: 'shotgun',
  },
  smg: {
    id: 'smg',
    slot: 3,
    name: 'KR-9 VECTOR',
    category: 'TOMMY RATTLER',
    cost: 900,
    unlockedByDefault: false,
    damage: 21,
    headshotMult: 1.85,
    fireRate: 0.062,
    magSize: 38,
    maxReserve: 228,
    reloadTime: 1.28,
    pellets: 1,
    spreadHip: 0.032,
    spreadAds: 0.009,
    recoilPitch: 0.017,
    recoilKick: 0.12,
    range: 55,
    auto: true,
    color: '#3a9d5d',
    muzzleColor: [0.55, 0.95, 0.45],
    adsZoom: 58,
    sfx: 'smg',
  },
  railgun: {
    id: 'railgun',
    slot: 4,
    name: 'X-99 RAIL',
    category: 'CHARGE CANNON',
    cost: 1350,
    unlockedByDefault: false,
    damage: 125,
    headshotMult: 2.6,
    fireRate: 0.78,
    magSize: 6,
    maxReserve: 36,
    reloadTime: 2.1,
    pellets: 1,
    spreadHip: 0.035,
    spreadAds: 0.001,
    recoilPitch: 0.085,
    recoilKick: 0.48,
    range: 110,
    auto: false,
    piercing: true,
    color: '#e09f1f',
    muzzleColor: [1.0, 0.85, 0.24],
    adsZoom: 38,
    sfx: 'railgun',
  },
};

export const WEAPON_ORDER = ['pulse_rifle', 'shotgun', 'smg', 'railgun'];

export const UPGRADES = {
  overclock: {
    id: 'overclock',
    name: 'OVERCLOCK TIER',
    short: 'OVERCLOCK',
    desc: '+45% damage, +15% fire rate, +35% mag size & neon plasma trail on active weapon',
    baseCost: 1100,
    costScale: 1.85,
    maxLevel: 3,
    color: '#ffae00',
    icon: '⚡',
    sfx: 'upgrade_overclock',
  },
  jugger_core: {
    id: 'jugger_core',
    name: 'JUGGER-CORE',
    short: 'JUGGER',
    desc: '+40 Max Health per tier & accelerated CoD health regeneration',
    baseCost: 750,
    costScale: 1.65,
    maxLevel: 3,
    color: '#ff2e4c',
    icon: '♥',
    sfx: 'upgrade_jugger',
  },
  sleight_hand: {
    id: 'sleight_hand',
    name: 'SLEIGHT OF HAND',
    short: 'SLEIGHT',
    desc: '2x reload speed & ultra-snappy ADS and weapon handling',
    baseCost: 650,
    costScale: 1.0,
    maxLevel: 1,
    color: '#00e5ff',
    icon: '↻',
    sfx: 'upgrade_sleight',
  },
  double_tap: {
    id: 'double_tap',
    name: 'DOUBLE TAP',
    short: '2X TAP',
    desc: '+30% weapon fire rate & +20% critical gore damage',
    baseCost: 950,
    costScale: 1.0,
    maxLevel: 1,
    color: '#ff8c00',
    icon: '»',
    sfx: 'upgrade_doubletap',
  },
  deadshot: {
    id: 'deadshot',
    name: 'DEADSHOT OPTICS',
    short: 'DEADSHOT',
    desc: '+50% headshot multiplier & laser-tight hipfire accuracy',
    baseCost: 750,
    costScale: 1.0,
    maxLevel: 1,
    color: '#b7ff00',
    icon: '◎',
    sfx: 'upgrade_deadshot',
  },
  stamin_up: {
    id: 'stamin_up',
    name: 'STAMIN-UP',
    short: 'STAMIN',
    desc: '+25% sprint speed & extended high-velocity tactical power slide',
    baseCost: 600,
    costScale: 1.0,
    maxLevel: 1,
    color: '#d84dff',
    icon: '▲',
    sfx: 'upgrade_stamin',
  },
  ammo_pack: {
    id: 'ammo_pack',
    name: 'MAX AMMO + FRAGS',
    short: 'AMMO',
    desc: 'Refills all weapon reserves & stocks 3 Plasma Frag Grenades',
    baseCost: 350,
    costScale: 1.0,
    maxLevel: 99,
    repeatable: true,
    color: '#39ff88',
    icon: '✦',
    sfx: 'upgrade_ammo',
  },
};

export const KILLSTREAKS = [
  { id: 'uav', kills: 3, name: 'UAV RADAR SWEEP', duration: 18, color: '#00f0ff', desc: 'Reveals all aliens on radar & through walls' },
  { id: 'overdrive', kills: 5, name: 'NEON OVERDRIVE', duration: 12, color: '#ff2a9d', desc: '1.5x fire rate, rapid heal & hyper speed' },
  { id: 'orbital', kills: 8, name: 'ORBITAL PLASMA', duration: 2.5, color: '#ffe600', desc: 'Vaporizes aliens in massive plasma strike' },
];

export const ALIEN_TYPES = {
  skitter: {
    id: 'skitter',
    name: 'SKITTERFIEND',
    hp: 62,
    speed: 5.04,
    damage: 14,
    attackRange: 2.0,
    attackCooldown: 0.78,
    radius: 0.55,
    height: 1.65,
    score: 100,
    bloodColor: '#d40028',
    ichorColor: '#9eff00',
    headRatio: 0.68,
    scale: 1.0,
  },
  mauler: {
    id: 'mauler',
    name: 'GORE-MAULER',
    hp: 170,
    speed: 3.28,
    damage: 26,
    attackRange: 2.4,
    attackCooldown: 1.15,
    radius: 0.78,
    height: 2.35,
    score: 175,
    bloodColor: '#cc001e',
    ichorColor: '#ff006a',
    headRatio: 0.72,
    scale: 1.35,
  },
  spitter: {
    id: 'spitter',
    name: 'BILE-SPITTER',
    hp: 95,
    speed: 3.68,
    damage: 17,
    attackRange: 17.5,
    attackCooldown: 2.1,
    radius: 0.62,
    height: 2.05,
    score: 150,
    bloodColor: '#b80028',
    ichorColor: '#76ff03',
    headRatio: 0.72,
    ranged: true,
    scale: 1.12,
  },
  tyrant: {
    id: 'tyrant',
    name: 'APEX XENO-TYRANT',
    hp: 680,
    speed: 3.52,
    damage: 38,
    attackRange: 3.1,
    attackCooldown: 1.25,
    radius: 1.05,
    height: 3.4,
    score: 500,
    bloodColor: '#e60026',
    ichorColor: '#ff5e00',
    headRatio: 0.74,
    boss: true,
    scale: 1.85,
  },
  crawler: {
    id: 'crawler',
    name: 'XENO-MITE',
    hp: 34,
    speed: 5.45,
    damage: 9,
    attackRange: 1.85,
    attackCooldown: 0.72,
    radius: 0.44,
    height: 0.72,
    widthRatio: 1.45,
    score: 100,
    bloodColor: '#d40028',
    ichorColor: '#66ff00',
    headRatio: 0.54,
    crawler: true,
    scale: 0.65,
  },
  wasp: {
    id: 'wasp',
    name: 'PLASMA WASP',
    hp: 38,
    speed: 5.75,
    damage: 11,
    attackRange: 2.35,
    attackCooldown: 0.88,
    radius: 0.48,
    height: 0.84,
    widthRatio: 1.42,
    score: 100,
    bloodColor: '#ff0077',
    ichorColor: '#00f5ff',
    headRatio: 0.56,
    flying: true,
    hoverHeight: 2.35,
    scale: 0.72,
  },
};

// Walkable 3D Arena: OUTPOST NEON-9
// Coordinates: x in [-24, 24], z in [-24, 24], y >= 0
export const MAP_CONFIG = {
  name: 'INKWELL OUTPOST',
  halfSize: 24,
  wallHeight: 6.8,
  playerSpawn: { x: 0, y: 0, z: 16.5, yaw: 0 },
  armoryKiosk: { x: 0, y: 0, z: 21.2, radius: 3.2 },
  spawnPortals: [
    { x: -19.5, y: 0, z: -19.5, label: 'INKWELL NORTH-WEST' },
    { x: 19.5, y: 0, z: -19.5, label: 'INKWELL NORTH-EAST' },
    { x: -20.5, y: 0, z: 4.5, label: 'INKWELL WEST' },
    { x: 20.5, y: 0, z: 4.5, label: 'INKWELL EAST' },
    { x: 0, y: 2.0, z: -20.0, label: 'INKWELL OVERWATCH' },
  ],
  // Solid AABB boxes: { x, z, w, d, y0, y1, tex, tint }
  // Centered at (x, z) with width w (X) and depth d (Z), vertical span [y0, y1]
  boxes: [
    // Perimeter Vintage Carnival / Studio Walls
    { x: 0, z: -24.5, w: 50, d: 1, y0: 0, y1: 6.8, tex: 'wall', tint: [0.96, 0.90, 0.76] },
    { x: 0, z: 24.5, w: 50, d: 1, y0: 0, y1: 6.8, tex: 'wall', tint: [0.95, 0.86, 0.72] },
    { x: -24.5, z: 0, w: 1, d: 50, y0: 0, y1: 6.8, tex: 'wall', tint: [0.94, 0.88, 0.74] },
    { x: 24.5, z: 0, w: 1, d: 50, y0: 0, y1: 6.8, tex: 'wall', tint: [0.92, 0.90, 0.78] },

    // Elevated North Stage Deck (walkable at y=2.0 via ramps!)
    { x: 0, z: -17.5, w: 18, d: 7, y0: 0, y1: 2.0, tex: 'platform', tint: [0.96, 0.88, 0.72] },
    // Low safety cover rail on Overwatch Deck (walk around or crouch behind)
    { x: -4.8, z: -14.3, w: 4.2, d: 0.6, y0: 2.0, y1: 3.05, tex: 'crate', tint: [0.98, 0.88, 0.68] },
    { x: 4.8, z: -14.3, w: 4.2, d: 0.6, y0: 2.0, y1: 3.05, tex: 'crate', tint: [0.98, 0.88, 0.68] },

    // Central Theater Striped Pillars (4 symmetric vintage carnival columns)
    { x: -5.5, z: -3.5, w: 2.2, d: 2.2, y0: 0, y1: 6.2, tex: 'pillar', tint: [0.98, 0.88, 0.76] },
    { x: 5.5, z: -3.5, w: 2.2, d: 2.2, y0: 0, y1: 6.2, tex: 'pillar', tint: [0.92, 0.94, 0.84] },
    { x: -5.5, z: 6.5, w: 2.2, d: 2.2, y0: 0, y1: 6.2, tex: 'pillar', tint: [0.98, 0.90, 0.72] },
    { x: 5.5, z: 6.5, w: 2.2, d: 2.2, y0: 0, y1: 6.2, tex: 'pillar', tint: [0.90, 0.92, 0.82] },

    // Central Stage Pedestal (jumpable!)
    { x: 0, z: 1.5, w: 3.2, d: 3.2, y0: 0, y1: 1.05, tex: 'platform', tint: [0.98, 0.84, 0.64] },

    // Tactical Low Cover Crates in Central Plaza
    { x: 0, z: -6.5, w: 4.8, d: 0.9, y0: 0, y1: 1.15, tex: 'crate', tint: [0.98, 0.88, 0.70] },
    { x: 0, z: 9.8, w: 4.8, d: 0.9, y0: 0, y1: 1.15, tex: 'crate', tint: [0.94, 0.90, 0.78] },
    { x: -9.5, z: 1.5, w: 1.0, d: 4.4, y0: 0, y1: 1.25, tex: 'crate', tint: [0.98, 0.84, 0.72] },
    { x: 9.5, z: 1.5, w: 1.0, d: 4.4, y0: 0, y1: 1.25, tex: 'crate', tint: [0.92, 0.92, 0.76] },

    // West Flank Studio Walls (openings at north & south for looping routes)
    { x: -15.5, z: -6.5, w: 1.4, d: 7.5, y0: 0, y1: 4.4, tex: 'wall', tint: [0.96, 0.86, 0.70] },
    { x: -15.5, z: 10.5, w: 1.4, d: 7.5, y0: 0, y1: 4.4, tex: 'wall', tint: [0.94, 0.84, 0.72] },
    // West Climbable Crate Stack
    { x: -19.2, z: -2.0, w: 2.4, d: 2.4, y0: 0, y1: 1.0, tex: 'crate', tint: [0.98, 0.90, 0.70] },
    { x: -19.2, z: 13.5, w: 2.4, d: 2.4, y0: 0, y1: 1.25, tex: 'crate', tint: [0.94, 0.88, 0.74] },

    // East Flank Studio Walls
    { x: 15.5, z: -6.5, w: 1.4, d: 7.5, y0: 0, y1: 4.4, tex: 'wall', tint: [0.90, 0.92, 0.80] },
    { x: 15.5, z: 10.5, w: 1.4, d: 7.5, y0: 0, y1: 4.4, tex: 'wall', tint: [0.92, 0.90, 0.76] },
    // East Climbable Crate Stack
    { x: 19.2, z: -2.0, w: 2.4, d: 2.4, y0: 0, y1: 1.0, tex: 'crate', tint: [0.98, 0.86, 0.74] },
    { x: 19.2, z: 13.5, w: 2.4, d: 2.4, y0: 0, y1: 1.25, tex: 'crate', tint: [0.98, 0.90, 0.72] },

    // South Porkrind's Armory Booth (Press E nearby or B anywhere)
    { x: 0, z: 22.4, w: 3.4, d: 1.6, y0: 0, y1: 2.9, tex: 'armory', tint: [1.0, 0.96, 0.88] },

    // Decorative Overhead Carnival Arches (high up so you walk underneath!)
    { x: 0, z: -3.5, w: 13.2, d: 1.2, y0: 5.3, y1: 6.2, tex: 'pillar', tint: [0.98, 0.90, 0.76] },
    { x: 0, z: 6.5, w: 13.2, d: 1.2, y0: 5.3, y1: 6.2, tex: 'pillar', tint: [0.98, 0.88, 0.74] },
  ],
  // Walkable Sloped Ramps leading up to the North Overwatch Deck (y: 0 -> 2.0)
  // { x0, x1, z0, z1, axis: 'x'|'z', dir: 1|-1, yLow, yHigh }
  // When dir === 1 along axis 'x', height goes from yLow at x0 to yHigh at x1.
  ramps: [
    // Left ramp: goes from x=-15 (y=0) up to x=-9 (y=2.0)
    { x0: -15.0, x1: -9.0, z0: -19.8, z1: -15.2, axis: 'x', dir: 1, yLow: 0, yHigh: 2.0, tint: [0.96, 0.90, 0.76] },
    // Right ramp: goes from x=15 (y=0) up to x=9 (y=2.0)
    { x0: 9.0, x1: 15.0, z0: -19.8, z1: -15.2, axis: 'x', dir: -1, yLow: 0, yHigh: 2.0, tint: [0.96, 0.90, 0.76] },
  ],
};

// Shared collision and floor-height queries for both client and server
export function getRampHeightAt(x, z) {
  let maxY = 0;
  for (const r of MAP_CONFIG.ramps) {
    if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) {
      let t = 0;
      if (r.axis === 'x') {
        t = (x - r.x0) / (r.x1 - r.x0);
      } else {
        t = (z - r.z0) / (r.z1 - r.z0);
      }
      if (r.dir < 0) t = 1 - t;
      const h = r.yLow + Math.max(0, Math.min(1, t)) * (r.yHigh - r.yLow);
      if (h > maxY) maxY = h;
    }
  }
  return maxY;
}

export function resolveHorizontalCollision(x, y, z, radius, stepHeight = 0.55) {
  let rx = x;
  let rz = z;
  const limit = MAP_CONFIG.halfSize - radius - 0.1;
  rx = Math.max(-limit, Math.min(limit, rx));
  rz = Math.max(-limit, Math.min(limit, rz));

  for (let pass = 0; pass < 2; pass++) {
    for (const b of MAP_CONFIG.boxes) {
      // Skip overhead arches or ledges we are standing above or can step onto
      if (b.y0 > y + 1.65) continue;
      if (b.y1 <= y + stepHeight) continue;

      const minX = b.x - b.w * 0.5;
      const maxX = b.x + b.w * 0.5;
      const minZ = b.z - b.d * 0.5;
      const maxZ = b.z + b.d * 0.5;

      const closestX = Math.max(minX, Math.min(rx, maxX));
      const closestZ = Math.max(minZ, Math.min(rz, maxZ));
      const dx = rx - closestX;
      const dz = rz - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          rx += (dx / dist) * push;
          rz += (dz / dist) * push;
        } else {
          // Inside box: push out along smallest overlap
          const penLeft = Math.abs(rx - minX);
          const penRight = Math.abs(maxX - rx);
          const penTop = Math.abs(rz - minZ);
          const penBottom = Math.abs(maxZ - rz);
          const minPen = Math.min(penLeft, penRight, penTop, penBottom);
          if (minPen === penLeft) rx = minX - radius;
          else if (minPen === penRight) rx = maxX + radius;
          else if (minPen === penTop) rz = minZ - radius;
          else rz = maxZ + radius;
        }
      }
    }
  }
  return { x: rx, z: rz };
}

export function getFloorHeightAt(x, y, z, radius = 0.42) {
  let floorY = getRampHeightAt(x, z);
  for (const b of MAP_CONFIG.boxes) {
    // Only stand on boxes whose top is below or near our feet
    if (b.y1 > y + 0.65) continue;
    const minX = b.x - b.w * 0.5 - radius * 0.65;
    const maxX = b.x + b.w * 0.5 + radius * 0.65;
    const minZ = b.z - b.d * 0.5 - radius * 0.65;
    const maxZ = b.z + b.d * 0.5 + radius * 0.65;
    if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) {
      if (b.y1 > floorY) floorY = b.y1;
    }
  }
  return floorY;
}

// Fast Ray vs Map AABB intersection for hitscan weapons, blood wall decals, and line-of-sight
export function raycastMap(ox, oy, oz, dx, dy, dz, maxDist = 100) {
  let bestT = maxDist;
  let hitNormal = null;
  let hitBox = null;

  // Floor plane y = 0
  if (dy < -1e-5) {
    const t = -oy / dy;
    if (t > 0.01 && t < bestT) {
      const hx = ox + dx * t;
      const hz = oz + dz * t;
      if (Math.abs(hx) <= MAP_CONFIG.halfSize + 1 && Math.abs(hz) <= MAP_CONFIG.halfSize + 1) {
        bestT = t;
        hitNormal = [0, 1, 0];
        hitBox = 'floor';
      }
    }
  }

  for (const b of MAP_CONFIG.boxes) {
    const minX = b.x - b.w * 0.5;
    const maxX = b.x + b.w * 0.5;
    const minY = b.y0;
    const maxY = b.y1;
    const minZ = b.z - b.d * 0.5;
    const maxZ = b.z + b.d * 0.5;

    let tmin = -Infinity;
    let tmax = Infinity;
    let nAxis = 0;
    let nSign = 1;

    // X slab
    if (Math.abs(dx) < 1e-7) {
      if (ox < minX || ox > maxX) continue;
    } else {
      let t1 = (minX - ox) / dx;
      let t2 = (maxX - ox) / dx;
      let s = -1;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
      if (t1 > tmin) { tmin = t1; nAxis = 0; nSign = s; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) continue;
    }

    // Y slab
    if (Math.abs(dy) < 1e-7) {
      if (oy < minY || oy > maxY) continue;
    } else {
      let t1 = (minY - oy) / dy;
      let t2 = (maxY - oy) / dy;
      let s = -1;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
      if (t1 > tmin) { tmin = t1; nAxis = 1; nSign = s; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) continue;
    }

    // Z slab
    if (Math.abs(dz) < 1e-7) {
      if (oz < minZ || oz > maxZ) continue;
    } else {
      let t1 = (minZ - oz) / dz;
      let t2 = (maxZ - oz) / dz;
      let s = -1;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
      if (t1 > tmin) { tmin = t1; nAxis = 2; nSign = s; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) continue;
    }

    if (tmin > 0.01 && tmin < bestT) {
      bestT = tmin;
      hitNormal = [nAxis === 0 ? nSign : 0, nAxis === 1 ? nSign : 0, nAxis === 2 ? nSign : 0];
      hitBox = b;
    }
  }

  return {
    hit: hitNormal !== null,
    dist: bestT,
    x: ox + dx * bestT,
    y: oy + dy * bestT,
    z: oz + dz * bestT,
    normal: hitNormal || [0, 1, 0],
    box: hitBox,
  };
}

export function getUpgradeCost(upgradeId, currentLevel = 0) {
  const u = UPGRADES[upgradeId];
  if (!u) return Infinity;
  if (u.repeatable) return u.baseCost;
  return Math.round((u.baseCost * Math.pow(u.costScale, currentLevel)) / 50) * 50;
}
