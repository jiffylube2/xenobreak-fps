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
    name: 'M4A1 SOPMOD',
    category: 'TACTICAL ASSAULT RIFLE',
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
    color: '#d4a64a',
    muzzleColor: [1.0, 0.72, 0.28],
    adsZoom: 54,
    sfx: 'pulse_rifle',
  },
  shotgun: {
    id: 'shotgun',
    slot: 2,
    name: 'M870 BREACHER',
    category: '12-GAUGE COMBAT SHOTGUN',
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
    color: '#ff6e27',
    muzzleColor: [1.0, 0.56, 0.18],
    adsZoom: 60,
    sfx: 'shotgun',
  },
  smg: {
    id: 'smg',
    slot: 3,
    name: 'KRISS VECTOR .45',
    category: 'TACTICAL SUBMACHINE GUN',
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
    color: '#b0bec5',
    muzzleColor: [1.0, 0.76, 0.34],
    adsZoom: 58,
    sfx: 'smg',
  },
  railgun: {
    id: 'railgun',
    slot: 4,
    name: 'M82A1 .50 CAL',
    category: 'ANTI-MATERIEL SNIPER RIFLE',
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
    color: '#ffca28',
    muzzleColor: [1.0, 0.80, 0.24],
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

// Killstreaks & UAV removed — replaced by 7-Boss Nightmare Gauntlet every 10 rounds
export const BOSS_ROSTER = [
  'tyrant',
  'broodmother',
  'butcher',
  'leviathan',
  'reaper',
  'juggernaut',
  'overlord',
];

export function getBossForWave(waveNum) {
  if (waveNum < 10 || waveNum % 10 !== 0) return null;
  return BOSS_ROSTER[(Math.floor(waveNum / 10) - 1) % BOSS_ROSTER.length];
}

export const ALIEN_TYPES = {
  skitter: {
    id: 'skitter',
    name: 'SKITTERFIEND',
    hp: 62,
    speed: 4.28,
    damage: 14,
    attackRange: 2.0,
    attackCooldown: 0.78,
    radius: 0.55,
    height: 1.65,
    score: 100,
    bloodColor: '#e00028',
    ichorColor: '#9eff00',
    headRatio: 0.68,
    scale: 1.0,
  },
  mauler: {
    id: 'mauler',
    name: 'GORE-MAULER',
    hp: 170,
    speed: 2.79,
    damage: 26,
    attackRange: 2.4,
    attackCooldown: 1.15,
    radius: 0.78,
    height: 2.35,
    score: 175,
    bloodColor: '#d90020',
    ichorColor: '#ff007f',
    headRatio: 0.72,
    scale: 1.35,
  },
  spitter: {
    id: 'spitter',
    name: 'BILE-SPITTER',
    hp: 95,
    speed: 2.66, // 15% slower green enemy
    damage: 17,
    attackRange: 17.5,
    attackCooldown: 2.1,
    radius: 0.62,
    height: 2.05,
    score: 150,
    bloodColor: '#c80028',
    ichorColor: '#76ff03',
    headRatio: 0.72,
    ranged: true,
    scale: 1.12,
  },
  crawler: {
    id: 'crawler',
    name: 'XENO-MITE',
    hp: 34,
    speed: 3.94, // 15% slower crawling bug
    damage: 9,
    attackRange: 1.95,
    attackCooldown: 0.78,
    radius: 0.56, // Larger crawly bug hitbox
    height: 0.94, // ~30% bigger crawly bug model
    widthRatio: 1.48,
    score: 100,
    bloodColor: '#e00028',
    ichorColor: '#66ff00',
    headRatio: 0.54,
    crawler: true,
    scale: 0.85,
  },
  wasp: {
    id: 'wasp',
    name: 'PLASMA WASP',
    hp: 38,
    speed: 4.89,
    damage: 11,
    attackRange: 2.35,
    attackCooldown: 0.88,
    radius: 0.48,
    height: 0.84,
    widthRatio: 1.42,
    score: 100,
    bloodColor: '#ff0066',
    ichorColor: '#00f5ff',
    headRatio: 0.56,
    flying: true,
    hoverHeight: 2.35,
    scale: 0.72,
  },

  // ===== 7 UNIQUE HORROR BOSSES (EVERY 10 ROUNDS) =====
  // Boss 1 (Wave 10): Towering 4-armed horned demon-alien with furnace chest maw
  tyrant: {
    id: 'tyrant',
    name: 'APEX XENO-TYRANT',
    bossTitle: 'BOSS I // FOUR-ARMED FURNACE ABOMINATION',
    hp: 820,
    speed: 3.05,
    damage: 38,
    attackRange: 3.2,
    attackCooldown: 1.2,
    radius: 1.1,
    height: 3.55,
    score: 800,
    bloodColor: '#ff0033',
    ichorColor: '#ff6a00',
    headRatio: 0.74,
    boss: true,
    scale: 1.9,
  },
  // Boss 2 (Wave 20): Colossal arachnid queen that spits triple venom & spawns mites
  broodmother: {
    id: 'broodmother',
    name: 'ABYSSAL BROODMOTHER',
    bossTitle: 'BOSS II // VENOMOUS ARACHNID MATRIARCH',
    hp: 960,
    speed: 2.75,
    damage: 24,
    attackRange: 21.0,
    attackCooldown: 1.95,
    radius: 1.25,
    height: 2.45,
    widthRatio: 1.55,
    score: 950,
    bloodColor: '#d90020',
    ichorColor: '#66ff00',
    headRatio: 0.56,
    boss: true,
    ranged: true,
    burstCount: 3,
    summonsMites: true,
    scale: 1.85,
  },
  // Boss 3 (Wave 30): Stitched corpse-hulk with colossal cleaver arm & bone hooks
  butcher: {
    id: 'butcher',
    name: 'THE FLESH BUTCHER',
    bossTitle: 'BOSS III // CLEAVER-ARMED SLAUGHTERHOUSE TITAN',
    hp: 1120,
    speed: 3.25,
    damage: 46,
    attackRange: 3.5,
    attackCooldown: 1.3,
    radius: 1.18,
    height: 3.7,
    score: 1100,
    bloodColor: '#b80018',
    ichorColor: '#ff3d00',
    headRatio: 0.74,
    boss: true,
    scale: 2.0,
  },
  // Boss 4 (Wave 40): Floating necrotic plague wraith with blinding acid core & 10 tentacles
  leviathan: {
    id: 'leviathan',
    name: 'PLAGUE LEVIATHAN',
    bossTitle: 'BOSS IV // FLOATING NECROTIC ACID HORROR',
    hp: 1180,
    speed: 2.55,
    damage: 22,
    attackRange: 24.0,
    attackCooldown: 1.65,
    radius: 1.1,
    height: 3.5,
    score: 1200,
    bloodColor: '#9c0020',
    ichorColor: '#76ff03',
    headRatio: 0.76,
    boss: true,
    ranged: true,
    burstCount: 4,
    scale: 1.95,
  },
  // Boss 5 (Wave 50): Gaunt razor-bladed xenomorph assassin with relentless rush lunges
  reaper: {
    id: 'reaper',
    name: 'NIGHTMARE REAPER',
    bossTitle: 'BOSS V // TWIN-SCYTHE APEX SHADOW STALKER',
    hp: 1100,
    speed: 4.15,
    damage: 42,
    attackRange: 3.4,
    attackCooldown: 0.92,
    radius: 0.95,
    height: 3.65,
    score: 1300,
    bloodColor: '#e50026',
    ichorColor: '#ff1744',
    headRatio: 0.75,
    boss: true,
    scale: 1.95,
  },
  // Boss 6 (Wave 60): Armored spiked iron-chitin siege juggernaut with molten vents
  juggernaut: {
    id: 'juggernaut',
    name: 'OBSIDIAN JUGGERNAUT',
    bossTitle: 'BOSS VI // ARMORED SIEGE MONSTROSITY',
    hp: 1550,
    speed: 2.85,
    damage: 52,
    attackRange: 3.6,
    attackCooldown: 1.38,
    radius: 1.3,
    height: 3.95,
    score: 1450,
    bloodColor: '#cc0022',
    ichorColor: '#ff6d00',
    headRatio: 0.76,
    boss: true,
    scale: 2.15,
  },
  // Boss 7 (Wave 70): Winged triple-skulled nightmare apex deity firing plasma volleys from the air
  overlord: {
    id: 'overlord',
    name: 'VOID OVERLORD',
    bossTitle: 'BOSS VII // WINGED ABYSSAL APEX DEITY',
    hp: 1750,
    speed: 3.45,
    damage: 28,
    attackRange: 25.0,
    attackCooldown: 1.5,
    radius: 1.2,
    height: 3.4,
    widthRatio: 1.55,
    score: 1800,
    bloodColor: '#ff0040',
    ichorColor: '#d500f9',
    headRatio: 0.72,
    boss: true,
    flying: true,
    ranged: true,
    burstCount: 5,
    hoverHeight: 3.3,
    scale: 2.1,
  },
};

// Walkable 3D Dark Horror Complex: BLACKSITE SECTOR 09 (Expanded 76x76 Containment Facility)
// Coordinates: x in [-38, 38], z in [-38, 38], y >= 0
export const MAP_CONFIG = {
  name: 'SECTOR 09 // ABYSS',
  halfSize: 38,
  wallHeight: 8.4,
  playerSpawn: { x: 0, y: 0, z: 29.0, yaw: 0 },
  armoryKiosk: { x: 0, y: 0, z: 34.8, radius: 3.4 },
  wallWeapons: [
    {
      id: 'pulse_rifle',
      x: -12.5,
      y: 1.68,
      z: 28.34,
      normal: [0, 0, 1],
      floorY: 0,
      ammoCost: 250,
      label: 'SOUTH QUARANTINE WALL',
    },
    {
      id: 'shotgun',
      x: -19.54,
      y: 1.68,
      z: 12.5,
      normal: [1, 0, 0],
      floorY: 0,
      ammoCost: 300,
      label: 'WEST SLAUGHTERHOUSE WALL',
    },
    {
      id: 'smg',
      x: 19.54,
      y: 1.68,
      z: 12.5,
      normal: [-1, 0, 0],
      floorY: 0,
      ammoCost: 300,
      label: 'EAST MORGUE WING WALL',
    },
    {
      id: 'railgun',
      x: 0,
      y: 4.10,
      z: -37.82,
      normal: [0, 0, 1],
      floorY: 2.4,
      ammoCost: 400,
      label: 'NORTH OVERWATCH WALL',
    },
  ],
  spawnPortals: [
    { x: -33.0, y: 0, z: -33.0, label: 'BREACH NORTH-WEST' },
    { x: 33.0, y: 0, z: -33.0, label: 'BREACH NORTH-EAST' },
    { x: -33.5, y: 0, z: -12.0, label: 'BREACH WEST CORRIDOR' },
    { x: 33.5, y: 0, z: -12.0, label: 'BREACH EAST CORRIDOR' },
    { x: -33.5, y: 0, z: 20.0, label: 'BREACH SOUTH-WEST' },
    { x: 33.5, y: 0, z: 20.0, label: 'BREACH SOUTH-EAST' },
    { x: -10.5, y: 2.4, z: -34.5, label: 'BREACH OVERWATCH WEST' },
    { x: 10.5, y: 2.4, z: -34.5, label: 'BREACH OVERWATCH EAST' },
  ],
  boxes: [
    // Perimeter Dark Concrete & Weathered Steel Bunker Walls (76x76 arena)
    { x: 0, z: -38.5, w: 78, d: 1, y0: 0, y1: 8.4, tex: 'wall', tint: [0.68, 0.70, 0.74] },
    { x: 0, z: 38.5, w: 78, d: 1, y0: 0, y1: 8.4, tex: 'wall', tint: [0.66, 0.68, 0.72] },
    { x: -38.5, z: 0, w: 1, d: 78, y0: 0, y1: 8.4, tex: 'wall', tint: [0.68, 0.67, 0.68] },
    { x: 38.5, z: 0, w: 1, d: 78, y0: 0, y1: 8.4, tex: 'wall', tint: [0.66, 0.69, 0.70] },

    // Elevated North Steel Overwatch Deck (flush to North wall for sniper wall-buy)
    { x: 0, z: -31.25, w: 28, d: 13.5, y0: 0, y1: 2.4, tex: 'platform', tint: [0.70, 0.72, 0.76] },
    { x: -7.6, z: -24.8, w: 5.8, d: 0.7, y0: 2.4, y1: 3.5, tex: 'crate', tint: [0.74, 0.72, 0.66] },
    { x: 7.6, z: -24.8, w: 5.8, d: 0.7, y0: 2.4, y1: 3.5, tex: 'crate', tint: [0.74, 0.72, 0.66] },

    // Central Blood-Stained Containment Chamber Pillars
    { x: -7.8, z: -6.0, w: 2.4, d: 2.4, y0: 0, y1: 7.6, tex: 'pillar', tint: [0.70, 0.72, 0.76] },
    { x: 7.8, z: -6.0, w: 2.4, d: 2.4, y0: 0, y1: 7.6, tex: 'pillar', tint: [0.70, 0.72, 0.76] },
    { x: -7.8, z: 11.5, w: 2.4, d: 2.4, y0: 0, y1: 7.6, tex: 'pillar', tint: [0.70, 0.72, 0.76] },
    { x: 7.8, z: 11.5, w: 2.4, d: 2.4, y0: 0, y1: 7.6, tex: 'pillar', tint: [0.70, 0.72, 0.76] },

    // Central Containment Reactor Core Pedestal
    { x: 0, z: 2.5, w: 3.8, d: 3.8, y0: 0, y1: 1.1, tex: 'platform', tint: [0.68, 0.70, 0.74] },

    // Tactical Military Supply Crates & Low Cover around Central Chamber
    { x: 0, z: -10.8, w: 6.0, d: 1.0, y0: 0, y1: 1.2, tex: 'crate', tint: [0.74, 0.72, 0.68] },
    { x: 0, z: 16.0, w: 6.0, d: 1.0, y0: 0, y1: 1.2, tex: 'crate', tint: [0.72, 0.74, 0.70] },
    { x: -13.5, z: 2.5, w: 1.1, d: 5.4, y0: 0, y1: 1.25, tex: 'crate', tint: [0.74, 0.72, 0.68] },
    { x: 13.5, z: 2.5, w: 1.1, d: 5.4, y0: 0, y1: 1.25, tex: 'crate', tint: [0.72, 0.74, 0.68] },

    // South Quarantine Staging Walls (Mount for M4A1 & flanking cover near spawn)
    { x: -12.5, z: 27.5, w: 8.4, d: 1.4, y0: 0, y1: 4.8, tex: 'wall', tint: [0.68, 0.70, 0.72] },
    { x: 12.5, z: 27.5, w: 8.4, d: 1.4, y0: 0, y1: 4.8, tex: 'wall', tint: [0.68, 0.70, 0.72] },

    // West Slaughterhouse Corridor Walls, Elevated Security Deck & Crates
    { x: -20.5, z: -12.0, w: 1.6, d: 11.2, y0: 0, y1: 5.4, tex: 'wall', tint: [0.68, 0.70, 0.72] },
    { x: -20.5, z: 12.5, w: 1.6, d: 11.2, y0: 0, y1: 5.4, tex: 'wall', tint: [0.68, 0.70, 0.72] },
    { x: -34.0, z: 1.0, w: 5.2, d: 14.0, y0: 0, y1: 1.6, tex: 'platform', tint: [0.68, 0.70, 0.74] },
    { x: -27.5, z: -19.5, w: 2.6, d: 2.6, y0: 0, y1: 7.4, tex: 'pillar', tint: [0.68, 0.70, 0.72] },
    { x: -27.5, z: 22.0, w: 2.6, d: 2.6, y0: 0, y1: 7.4, tex: 'pillar', tint: [0.68, 0.70, 0.72] },
    { x: -26.0, z: 1.0, w: 2.6, d: 2.6, y0: 0, y1: 1.15, tex: 'crate', tint: [0.74, 0.70, 0.64] },
    { x: -30.5, z: 27.5, w: 3.0, d: 2.2, y0: 0, y1: 1.25, tex: 'crate', tint: [0.74, 0.70, 0.64] },

    // East Morgue / Bio-Lab Corridor Walls, Elevated Catwalk & Crates
    { x: 20.5, z: -12.0, w: 1.6, d: 11.2, y0: 0, y1: 5.4, tex: 'wall', tint: [0.68, 0.70, 0.72] },
    { x: 20.5, z: 12.5, w: 1.6, d: 11.2, y0: 0, y1: 5.4, tex: 'wall', tint: [0.68, 0.70, 0.72] },
    { x: 34.0, z: 1.0, w: 5.2, d: 14.0, y0: 0, y1: 1.6, tex: 'platform', tint: [0.68, 0.70, 0.74] },
    { x: 27.5, z: -19.5, w: 2.6, d: 2.6, y0: 0, y1: 7.4, tex: 'pillar', tint: [0.68, 0.70, 0.72] },
    { x: 27.5, z: 22.0, w: 2.6, d: 2.6, y0: 0, y1: 7.4, tex: 'pillar', tint: [0.68, 0.70, 0.72] },
    { x: 26.0, z: 1.0, w: 2.6, d: 2.6, y0: 0, y1: 1.15, tex: 'crate', tint: [0.74, 0.70, 0.64] },
    { x: 30.5, z: 27.5, w: 3.0, d: 2.2, y0: 0, y1: 1.25, tex: 'crate', tint: [0.74, 0.70, 0.64] },

    // South Armory Terminal
    { x: 0, z: 36.4, w: 3.8, d: 1.6, y0: 0, y1: 3.0, tex: 'armory', tint: [0.88, 0.88, 0.88] },

    // Overhead Subterranean Steel Catwalk Girders & Horror Ceiling Rafters
    { x: 0, z: -18.0, w: 42.0, d: 1.6, y0: 7.2, y1: 8.4, tex: 'pillar', tint: [0.58, 0.60, 0.64] },
    { x: 0, z: -6.0, w: 42.0, d: 1.6, y0: 7.2, y1: 8.4, tex: 'pillar', tint: [0.58, 0.60, 0.64] },
    { x: 0, z: 11.5, w: 42.0, d: 1.6, y0: 7.2, y1: 8.4, tex: 'pillar', tint: [0.58, 0.60, 0.64] },
    { x: 0, z: 24.5, w: 42.0, d: 1.6, y0: 7.2, y1: 8.4, tex: 'pillar', tint: [0.58, 0.60, 0.64] },
    { x: -20.5, z: 0, w: 1.5, d: 74.0, y0: 7.3, y1: 8.4, tex: 'pillar', tint: [0.55, 0.57, 0.61] },
    { x: 20.5, z: 0, w: 1.5, d: 74.0, y0: 7.3, y1: 8.4, tex: 'pillar', tint: [0.55, 0.57, 0.61] },
  ],
  ramps: [
    // North Overwatch Deck Ramps
    { x0: -21.5, x1: -14.0, z0: -32.2, z1: -26.8, axis: 'x', dir: 1, yLow: 0, yHigh: 2.4, tint: [0.68, 0.70, 0.74] },
    { x0: 14.0, x1: 21.5, z0: -32.2, z1: -26.8, axis: 'x', dir: -1, yLow: 0, yHigh: 2.4, tint: [0.68, 0.70, 0.74] },
    // West & East Elevated Wing Ramps
    { x0: -36.4, x1: -31.6, z0: 8.0, z1: 13.5, axis: 'z', dir: -1, yLow: 0, yHigh: 1.6, tint: [0.68, 0.70, 0.74] },
    { x0: 31.6, x1: 36.4, z0: 8.0, z1: 13.5, axis: 'z', dir: -1, yLow: 0, yHigh: 1.6, tint: [0.68, 0.70, 0.74] },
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
