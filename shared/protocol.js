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
  rpg: {
    id: 'rpg',
    slot: 4,
    name: 'RPG-7 GRENADE LAUNCHER',
    category: 'HEAVY EXPLOSIVE LAUNCHER',
    cost: 500,
    unlockedByDefault: false,
    damage: 340,
    headshotMult: 1.25,
    blastRadius: 8.5,
    explosive: true,
    projectileSpeed: 36,
    fireRate: 1.25,
    magSize: 1,
    maxReserve: 12,
    reloadTime: 2.3,
    pellets: 1,
    spreadHip: 0.014,
    spreadAds: 0.002,
    recoilPitch: 0.14,
    recoilKick: 0.65,
    range: 95,
    auto: false,
    color: '#ff3d00',
    muzzleColor: [1.0, 0.48, 0.12],
    adsZoom: 56,
    sfx: 'rpg',
  },
  deagle_akimbo: {
    id: 'deagle_akimbo',
    slot: 5,
    name: 'DUAL DESERT EAGLES',
    category: 'AKIMBO .50 AE SKULL PISTOLS',
    cost: 950,
    unlockedByDefault: false,
    damage: 117,
    headshotMult: 2.35,
    fireRate: 0.21,
    magSize: 14,
    maxReserve: 98,
    reloadTime: 1.75,
    pellets: 1,
    spreadHip: 0.016,
    spreadAds: 0.005,
    recoilPitch: 0.048,
    recoilKick: 0.34,
    range: 120,
    knockback: 1.35,
    akimbo: true,
    loudScream: true,
    auto: false,
    color: '#cbd5e1',
    muzzleColor: [1.0, 0.78, 0.26],
    adsZoom: 58,
    sfx: 'deagle_akimbo',
  },
};

export const WEAPON_ORDER = ['pulse_rifle', 'shotgun', 'smg', 'rpg', 'deagle_akimbo'];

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
    name: 'MAX AMMO + GRENADES',
    short: 'AMMO',
    desc: 'Refills all weapon reserves, 3 Frags, 3 Electric Shock Grenades & Ice Grenades (if unlocked)',
    baseCost: 350,
    costScale: 1.0,
    maxLevel: 99,
    repeatable: true,
    color: '#39ff88',
    icon: '✦',
    sfx: 'upgrade_ammo',
  },
  frag_pack: {
    id: 'frag_pack',
    name: 'FRAG GRENADES (+3)',
    short: 'FRAGS',
    desc: 'Buy 3 modern fire-blast Frag Grenades ([G] to throw)',
    baseCost: 250,
    costScale: 1.0,
    maxLevel: 99,
    repeatable: true,
    color: '#fbbf24',
    icon: '●',
    sfx: 'upgrade_ammo',
  },
  shock_pack: {
    id: 'shock_pack',
    name: 'SHOCK GRENADES (+3)',
    short: 'SHOCK +3',
    desc: 'Buy 3 Electric Shock Grenades ([Z] to throw · shocks & strings nearby enemies together with chain lightning)',
    baseCost: 300,
    costScale: 1.0,
    maxLevel: 99,
    repeatable: true,
    color: '#38f2ff',
    icon: '⚡',
    sfx: 'upgrade_shock',
  },
  cryo_pack: {
    id: 'cryo_pack',
    name: 'CRYO ICE GRENADES (+3)',
    short: 'ICE +3',
    desc: 'Buy 3 Ice-Blue Freeze Grenades ([Q] to throw · freezes enemies 3s)',
    baseCost: 250,
    costScale: 1.0,
    maxLevel: 99,
    repeatable: true,
    requiresUpgrade: 'cryo_grenade',
    color: '#38bdf8',
    icon: '❄',
    sfx: 'upgrade_cryo',
  },
  gas_can_pack: {
    id: 'gas_can_pack',
    name: 'GAS CAN PACK (+4)',
    short: 'GAS +4',
    desc: 'Gain 4 Throwable Gas Cans for circular fire blasts ([F] to throw)',
    baseCost: 400,
    costScale: 1.0,
    maxLevel: 99,
    repeatable: true,
    color: '#ff6d00',
    icon: '🔥',
    sfx: 'upgrade_ammo',
  },
  shield_vest: {
    id: 'shield_vest',
    name: 'SHIELD VEST TIER',
    short: 'SHIELD',
    desc: '5-Tier Ballistic Shield Vest (+40 Max Shield & full armor refill per tier up to Tier 5 · 250 PTS/tier)',
    baseCost: 250,
    costScale: 1.0,
    maxLevel: 5,
    color: '#38bdf8',
    icon: '🛡',
    sfx: 'upgrade_shield',
  },
  cryo_grenade: {
    id: 'cryo_grenade',
    name: 'CRYO ICE GRENADE',
    short: 'ICE GREN',
    desc: 'Unlock special ice-blue grenade that freezes enemies solid for 3 seconds ([Q] to throw · starts with 3, refill for 250 PTS)',
    baseCost: 7500,
    costScale: 1.0,
    maxLevel: 1,
    color: '#38bdf8',
    icon: '❄',
    sfx: 'upgrade_cryo',
  },
  double_dash: {
    id: 'double_dash',
    name: 'PINK DOUBLE DASH',
    short: '2X DASH',
    desc: 'Double-tap Down Arrow (↓) for a high-speed pink Double Dash burst (2 charges) with dash trail & whoosh SFX',
    baseCost: 850,
    costScale: 1.0,
    maxLevel: 1,
    color: '#ff4fd8',
    icon: '»',
    sfx: 'upgrade_dash',
    pinkTheme: true,
  },
  double_jump: {
    id: 'double_jump',
    name: 'DOUBLE JUMP',
    short: '2X JUMP',
    desc: 'Jump again in mid-air to leap twice the normal height with a reddish-purple aura burst',
    baseCost: 500,
    costScale: 1.0,
    maxLevel: 1,
    color: '#a81d62',
    icon: '⇈',
    sfx: 'upgrade_double_jump',
    doubleJumpTheme: true,
  },
  immunity_shield: {
    id: 'immunity_shield',
    name: 'AEGIS IMMUNITY',
    short: 'IMMUNITY',
    desc: 'Unlocks a dark green tactical immunity icon on bottom-right controls ([T]) granting 5 seconds of full damage immunity',
    baseCost: 650,
    costScale: 1.0,
    maxLevel: 1,
    color: '#15803d',
    icon: '🛡',
    sfx: 'upgrade_immunity',
    immunityTheme: true,
  },
  revival_bandage: {
    id: 'revival_bandage',
    name: 'REVIVAL BANDAGE',
    short: 'REVIVE',
    desc: 'Square white trauma bandage with red cross (+). Auto-revives Soldier Vance from lethal damage with full HP, 3s immunity & shockwave knockback (500 PTS)',
    baseCost: 500,
    costScale: 1.0,
    maxLevel: 1,
    color: '#ef4444',
    icon: '+',
    sfx: 'upgrade_revive',
    revivalTheme: true,
  },
};

export const REVIVAL_BANDAGE_COST = 500;
export const REVIVAL_IMMUNITY_DURATION = 3.0;
export const IMMUNITY_DURATION = 5.0;
export const IMMUNITY_COOLDOWN = 18.0;
export const IMMUNITY_COST = 650;
export const CRYO_FREEZE_DURATION = 3.0;
export const CRYO_BLAST_RADIUS = 9.0;
export const SHOCK_GRENADE_PACK_COUNT = 3;
export const SHOCK_GRENADE_START_COUNT = 2;
export const SHOCK_BLAST_RADIUS = 10.5;
export const SHOCK_CHAIN_RADIUS = 9.5;
export const SHOCK_MAX_CHAIN_TARGETS = 8;
export const SHOCK_DURATION = 3.5;
export const SHOCK_INITIAL_DAMAGE = 95;
export const SHOCK_TICK_DAMAGE = 26;
export const SHOCK_TICK_INTERVAL = 0.35;
export const GOLD_KILL_MILESTONE = 75;
export const SHIELD_VEST_MAX_TIER = 5;
export const SHIELD_VEST_COST = 250;
export const SHIELD_VEST_PER_TIER = 40;
export const GAS_CAN_PACK_COUNT = 4;
export const GRENADE_PACK_COUNT = 3;
export const RPG_SPEND_UNLOCK = 5000;
export const MEGA_POWERUP_POINTS = 3000;
export const DISMEMBER_SPAWN_MIN_ROUNDS = 3;
export const DISMEMBER_SPAWN_MAX_ROUNDS = 4;
export function getNextDismemberRound(currentRound = 0) {
  const base = Math.max(0, Math.floor(currentRound || 0));
  const step = DISMEMBER_SPAWN_MIN_ROUNDS + Math.floor(Math.random() * (DISMEMBER_SPAWN_MAX_ROUNDS - DISMEMBER_SPAWN_MIN_ROUNDS + 1));
  return base + step;
}
export const BOSS_STRENGTH_MULTIPLIER = 1.65;
export const SCREEN_BLOOD_DISSOLVE_DURATION = 2.5;
export const NORMAL_JUMP_VELOCITY = 7.4;
export const JUMP_GRAVITY = 19.5;
export const DOUBLE_JUMP_HEIGHT_MULT = 2.0;
export const DOUBLE_JUMP_VELOCITY = Number((NORMAL_JUMP_VELOCITY * Math.sqrt(DOUBLE_JUMP_HEIGHT_MULT)).toFixed(2)); // 10.47 -> exact 2x normal jump height
export const DOUBLE_JUMP_AURA_DURATION = 0.82;
export const DOUBLE_DASH_CHARGES = 2;
export const DOUBLE_DASH_COOLDOWN = 2.4;
export const DOUBLE_DASH_DURATION = 0.24;
export const DOUBLE_DASH_SPEED = 22.5;
export const DOUBLE_TAP_WINDOW_MS = 320;
export const DEFORMED_BUG_START_WAVE = 8; // Spawns after Round 7 (Round 8 and beyond)
export const DEFORMED_BUG_COUNT_PER_WAVE = 2;
export const DEFORMED_BUG_HEALTH_MULT = 1.15; // +15% more health

export const SPARK_CONFIG = {
  name: 'SPARK',
  activeDuration: 30.0,
  cooldown: 22.0,
  autoTriggerDelay: 4.5,
  speed: 11.8,
  callSpeed: 14.5,
  biteDamage: 95,
  biteInterval: 0.36,
  biteRange: 2.45,
  height: 1.88,   // Same towering size as Flesheaters
  radius: 1.12,   // Same massive footprint as Flesheaters
  scale: 1.70,
};

export const GAME_UPDATES = [
  {
    tag: 'NEW',
    title: 'UNDERGROUND TROPHY VAULT & PHYSICAL TROPHY ABILITIES',
    detail: 'Descend into Vance\'s underground Trophy Vault to inspect every boss trophy — each trophy now grants a permanent physical combat ability.',
  },
  {
    tag: 'BOSS',
    title: '+65% STRONGER SOLO BOSSES & LONG PILLAR-WRAPPING MAUL',
    detail: 'All boss rounds are pure 1v1 duels with +65% stronger bosses, one dedicated boss health bar, and a colossal long articulated Maul the Unending that wraps around pillars.',
  },
  {
    tag: 'MAP',
    title: '+15% BIGGER ARENA & FLOOR-CRAWLING ENEMIES',
    detail: 'Expanded circular rotunda (+15%), red portals replaced by enemies clawing up through floor fissures, glossy blood (2.5s screen dissolve), and dark purple hovering Dismember bombs every 3-4 rounds.',
  },
  {
    tag: 'NEW',
    title: 'ELECTRIC SHOCK CHAIN GRENADE [Z]',
    detail: 'Throwable high-voltage shock grenade that electrocutes & strings up to 8 nearby enemies together with live 3D crackling lightning chains.',
  },
];

// +50% more Max Health & Max Ammo supply drop frequency and weighting (-10% nuke popup frequency)
export const POWERUP_DROP_CONFIG = {
  maxPerRound: 2,
  baseDropChance: 0.51, // +50% over original 0.34
  secondDropChance: 0.50,
  maxActivePickups: 5,
  lowStatBias: 0.75,
  nukeFrequencyMultiplier: 0.9, // 10% fewer nuke drops/popups
  pool: ['max_ammo', 'max_ammo', 'max_ammo', 'max_health', 'max_health', 'max_health', 'nuke', 'nuke'],
};

export const CHALLENGES = [
  { id: 'kills_25', title: 'XENO HUNTER', desc: 'Eliminate 25 enemies', type: 'kills', target: 25, reward: 450 },
  { id: 'headshots_10', title: 'HEADHUNTER', desc: 'Land 10 headshot kills', type: 'headshots', target: 10, reward: 500 },
  { id: 'melee_5', title: 'BLADE RUNNER', desc: 'Get 5 blade melee kills', type: 'melee_kills', target: 5, reward: 550 },
  { id: 'wasps_6', title: 'WASP SWATTER', desc: 'Shoot down 6 Plasma Wasps', type: 'wasp_kills', target: 6, reward: 500 },
  { id: 'explosive_6', title: 'DEMOLITIONIST', desc: 'Eliminate 6 enemies with Frags, RPG or Fire', type: 'explosive_kills', target: 6, reward: 600 },
  { id: 'multikill_4', title: 'RAPID CARNAGE', desc: 'Score 4 Double Kills or higher', type: 'multi_kills', target: 4, reward: 600 },
  { id: 'rounds_2', title: 'HOLD THE LINE', desc: 'Clear 2 rounds', type: 'rounds_cleared', target: 2, reward: 650 },
  { id: 'kills_40', title: 'SWARM BREAKER', desc: 'Eliminate 40 enemies', type: 'kills', target: 40, reward: 750 },
  { id: 'headshots_18', title: 'DEADEYE EXECUTIONER', desc: 'Land 18 headshot kills', type: 'headshots', target: 18, reward: 800 },
  { id: 'cryo_freeze_6', title: 'ABSOLUTE ZERO', desc: 'Freeze 6 enemies with Ice Grenades', type: 'cryo_freezes', target: 6, reward: 900, requiresCryo: true },
];

// Killstreaks & UAV removed — replaced by Nightmare Boss Gauntlet every 10 rounds + Level 55 Final Boss: Maul the Unending
export const BOSS_ROSTER = [
  'mother_of_nothing',
  'broodmother',
  'hollow_celestial',
  'leviathan',
  'reaper',
  'juggernaut',
  'overlord',
];

export function getBossForWave(waveNum) {
  if (waveNum === 55) return 'maul_unending';
  if (waveNum < 10 || waveNum % 10 !== 0) return null;
  return BOSS_ROSTER[(Math.floor(waveNum / 10) - 1) % BOSS_ROSTER.length];
}

// Unique 3D Collectible Trophy dropped by every Boss upon defeat + Physical Abilities + Boss Coin Shower config
export const BOSS_COIN_CONFIG = {
  defaultCount: 20,
  coinValue: 25,
  life: 60.0,
  magnetRadius: 4.6,
  collectRadius: 1.95,
};

export const BOSS_TROPHIES = {
  mother_of_nothing: {
    id: 'trophy_fangtooth',
    bossId: 'mother_of_nothing',
    roundLabel: 'ROUND 10',
    name: 'VOID FANGTOOTH',
    shortName: 'FANGTOOTH',
    desc: 'Razor-sharp 1-foot curved fangtooth torn from the Mother of Nothing',
    abilityName: 'VAMPIRIC BITE',
    abilityDesc: '+12 HP siphoned on every kill (+25 HP on melee kills)',
    abilityKey: 'lifesteal',
    meshKey: 'fangtooth',
    lengthMeters: 0.31, // ~1 foot long (12 inches = 0.3048m)
    color: '#e6f5dc',
    glowColor: [0.65, 1.0, 0.55],
    bonusPoints: 350,
    coinCount: 20,
    coinValue: 25,
  },
  broodmother: {
    id: 'trophy_red_eyeball',
    bossId: 'broodmother',
    roundLabel: 'ROUND 20',
    name: 'RED EYEBALL',
    shortName: 'RED EYE',
    desc: 'Glistening crimson arachnid eyeball ripped from The Endless Hunger',
    abilityName: 'PREDATOR LOCK',
    abilityDesc: '+30% headshot damage & -25% weapon spread and recoil',
    abilityKey: 'predator_lock',
    meshKey: 'red_eyeball',
    color: '#ff2244',
    glowColor: [1.0, 0.14, 0.22],
    bonusPoints: 450,
    coinCount: 22,
    coinValue: 25,
  },
  hollow_celestial: {
    id: 'trophy_stinger',
    bossId: 'hollow_celestial',
    roundLabel: 'ROUND 30',
    name: 'CELESTIAL STINGER',
    shortName: 'STINGER',
    desc: 'Venomous golden-sandstone scorpion stinger barb of Hollow Celestial',
    abilityName: 'VENOM STRIKE',
    abilityDesc: 'Hits inject scorpion venom (+22% burn DoT & 20% slow)',
    abilityKey: 'venom_strike',
    meshKey: 'stinger',
    color: '#f5c249',
    glowColor: [1.0, 0.76, 0.24],
    bonusPoints: 550,
    coinCount: 24,
    coinValue: 25,
  },
  leviathan: {
    id: 'trophy_acid_core',
    bossId: 'leviathan',
    roundLabel: 'ROUND 40',
    name: 'PLAGUE ACID CORE',
    shortName: 'ACID CORE',
    desc: 'Pulsing radioactive necrotic core crystal from Plague Leviathan',
    abilityName: 'CORROSIVE RUPTURE',
    abilityDesc: 'Kills trigger a 4.5m acid burst dealing 65 splash damage',
    abilityKey: 'acid_burst',
    meshKey: 'acid_core',
    color: '#84ff1a',
    glowColor: [0.52, 1.0, 0.12],
    bonusPoints: 650,
    coinCount: 26,
    coinValue: 25,
  },
  reaper: {
    id: 'trophy_scythe_claw',
    bossId: 'reaper',
    roundLabel: 'ROUND 50',
    name: 'REAPER SCYTHE CLAW',
    shortName: 'SCYTHE',
    desc: 'Razor-curved crimson-edged bone scythe torn from Nightmare Reaper',
    abilityName: 'RAZOR LUNGE',
    abilityDesc: '+100% melee damage, +40% blade reach & +18% move speed',
    abilityKey: 'razor_lunge',
    meshKey: 'scythe_claw',
    color: '#ff385c',
    glowColor: [1.0, 0.18, 0.34],
    bonusPoints: 750,
    coinCount: 28,
    coinValue: 25,
  },
  juggernaut: {
    id: 'trophy_molten_horn',
    bossId: 'juggernaut',
    roundLabel: 'ROUND 60',
    name: 'OBSIDIAN MOLTEN HORN',
    shortName: 'MOLTEN HORN',
    desc: 'Seared iron-chitin furnace horn shattered off Obsidian Juggernaut',
    abilityName: 'IRON SKIN',
    abilityDesc: '-25% incoming damage, +50 Max HP & molten melee thorns',
    abilityKey: 'iron_skin',
    meshKey: 'molten_horn',
    color: '#ff7b24',
    glowColor: [1.0, 0.48, 0.12],
    bonusPoints: 850,
    coinCount: 30,
    coinValue: 25,
  },
  overlord: {
    id: 'trophy_void_skull',
    bossId: 'overlord',
    roundLabel: 'ROUND 70',
    name: 'ABYSSAL SKULL RELIC',
    shortName: 'VOID SKULL',
    desc: 'Crowned triple-eyed violet skull claimed from Void Overlord',
    abilityName: 'VOID GRAVITY',
    abilityDesc: '+25% jump boost, +30% reload speed & 18% free rounds',
    abilityKey: 'void_gravity',
    meshKey: 'void_skull',
    color: '#c084fc',
    glowColor: [0.76, 0.36, 1.0],
    bonusPoints: 1000,
    coinCount: 32,
    coinValue: 25,
  },
  maul_unending: {
    id: 'trophy_maul_mandible',
    bossId: 'maul_unending',
    roundLabel: 'LEVEL 55',
    name: 'MAUL CROWN MANDIBLE',
    shortName: 'MAUL FANG',
    desc: 'Twin-barbed apex venom mandible of Maul the Unending',
    abilityName: 'UNENDING FURY',
    abilityDesc: '+35% weapon damage, +20% fire rate & heavy stagger',
    abilityKey: 'unending_fury',
    meshKey: 'maul_mandible',
    color: '#d9f99d',
    glowColor: [0.74, 1.0, 0.20],
    bonusPoints: 1500,
    coinCount: 40,
    coinValue: 35,
  },
  // Legacy boss fallbacks
  tyrant: {
    id: 'trophy_tyrant_horn',
    bossId: 'tyrant',
    roundLabel: 'BOSS',
    name: 'TYRANT FURNACE HORN',
    shortName: 'TYRANT HORN',
    desc: 'Scorched furnace horn of the Apex Xeno-Tyrant',
    abilityName: 'IRON SKIN',
    abilityDesc: '-25% incoming damage & molten melee thorns',
    abilityKey: 'iron_skin',
    meshKey: 'molten_horn',
    color: '#ff6a00',
    glowColor: [1.0, 0.42, 0.08],
    bonusPoints: 400,
    coinCount: 20,
    coinValue: 25,
  },
  butcher: {
    id: 'trophy_butcher_blade',
    bossId: 'butcher',
    roundLabel: 'BOSS',
    name: 'BUTCHER CLEAVER SHARD',
    shortName: 'CLEAVER',
    desc: 'Blood-soaked bone cleaver shard of The Flesh Butcher',
    abilityName: 'RAZOR LUNGE',
    abilityDesc: '+100% melee damage & +18% move speed',
    abilityKey: 'razor_lunge',
    meshKey: 'scythe_claw',
    color: '#ef4444',
    glowColor: [0.95, 0.16, 0.20],
    bonusPoints: 500,
    coinCount: 22,
    coinValue: 25,
  },
};

export function getBossTrophy(bossType) {
  if (!bossType) return null;
  return BOSS_TROPHIES[bossType] || null;
}


// Rounds 1-5: 25 enemies, Rounds 6-13: 35 enemies, Rounds 14-21: 30 enemies, Rounds 22-50: consistent 35 enemies, Round 51+: +10/round up to 500.
export function getWaveEnemyCount(waveNum) {
  const round = Math.max(1, Math.floor(waveNum || 1));
  if (round <= 5) return 25;
  if (round <= 13) return 35;
  if (round <= 21) return 30;
  if (round <= 50) return 35;
  return Math.min(500, 35 + (round - 50) * 10);
}

// 7-second intermission between rounds through Round 15, shortening to 4 seconds after Round 15 (Round 16+).
export function getWaveIntermissionDuration(completedRound) {
  const round = Math.max(1, Math.floor(completedRound || 1));
  return round < 15 ? 7.0 : 4.0;
}

// Enemy speed boost: +10% on Rounds 1-10, increasing to +20% after Round 10 (Round 11+)
export const ENEMY_SPEED_BASE_MULT = 1.10;
export const ENEMY_SPEED_POST_R10_MULT = 1.20;

export function getEnemySpeedMultiplier(waveNum) {
  const round = Math.max(1, Math.floor(waveNum || 1));
  return round > 10 ? ENEMY_SPEED_POST_R10_MULT : ENEMY_SPEED_BASE_MULT;
}

// Wave overlap trigger: start next wave once 90% of the current wave's enemies are killed
export const WAVE_OVERLAP_KILL_RATIO = 0.9;

export function getWaveOverlapKillThreshold(totalEnemies) {
  const total = Math.max(1, Math.floor(totalEnemies || 1));
  return Math.ceil(total * WAVE_OVERLAP_KILL_RATIO);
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
    name: 'FLESHEATER',
    hp: 34,
    speed: 3.94, // 15% slower crawling bug
    damage: 9,
    attackRange: 2.35,
    attackCooldown: 0.78,
    radius: 1.12, // 2x bigger than 0.56
    height: 1.88, // 2x bigger than 0.94
    widthRatio: 1.48,
    score: 150,
    bloodColor: '#e00028',
    ichorColor: '#66ff00',
    headRatio: 0.54,
    crawler: true,
    scale: 1.70, // 2x bigger than 0.85
  },
  flesheater_spider: {
    id: 'flesheater_spider',
    name: 'FLESHEATER SPIDER',
    hp: 28,
    speed: 4.35,
    damage: 8,
    attackRange: 1.9,
    attackCooldown: 0.72,
    radius: 0.50,
    height: 0.86,
    widthRatio: 1.52,
    score: 75,
    bloodColor: '#d90018',
    ichorColor: '#ff1744',
    headRatio: 0.54,
    crawler: true,
    scale: 0.8,
  },
  deformed_bug: {
    id: 'deformed_bug',
    name: 'PINCHERS',
    hp: 100,
    healthMult: DEFORMED_BUG_HEALTH_MULT, // +15% more health (1.15x)
    speed: 3.85,
    damage: 18,
    attackRange: 2.4,
    attackCooldown: 0.85,
    radius: 1.05,
    height: 1.95,
    widthRatio: 1.54,
    score: 225,
    bloodColor: '#b80028',
    ichorColor: '#d9ff00',
    headRatio: 0.56,
    crawler: true,
    deformedBug: true,
    scale: 1.65,
  },
  wasp: {
    id: 'wasp',
    name: 'PLASMA WASP',
    hp: 38,
    speed: 4.89,
    damage: 11,
    attackRange: 2.85,
    attackCooldown: 0.88,
    radius: 0.96,        // 2x bigger than 0.48
    height: 1.68,        // 2x bigger than 0.84
    widthRatio: 1.42,
    score: 75,
    bloodColor: '#ff0066',
    ichorColor: '#00f5ff',
    headRatio: 0.56,
    flying: true,
    hoverHeight: 2.35,
    scale: 1.44,         // 2x bigger than 0.72
  },

  // ===== 7 UNIQUE HORROR BOSSES (EVERY 10 ROUNDS) + LEVEL 55 MAUL THE UNENDING =====
  // ALL bosses fight completely SOLO (soloRound: true) and are +65% stronger (HP & damage * 1.65)!
  // Boss 1 (Wave 10): MOTHER OF NOTHING — Colossal 27 ft tall (3x size) slender pale legless upright worm
  mother_of_nothing: {
    id: 'mother_of_nothing',
    name: 'MOTHER OF NOTHING',
    bossTitle: 'BOSS I // THE PALE SERPENT OF THE VOID',
    hp: 2412, // +65% stronger (1462 * 1.65)
    speed: 3.1,
    damage: 56.1, // +65% stronger (34 * 1.65)
    poisonDamage: 29.7, // +65% stronger (18 * 1.65)
    attackRange: 20.0,
    meleeRange: 4.5,
    attackCooldown: 2.35,
    lungeInterval: 3.5,
    lungeDuration: 0.88,
    radius: 2.16,
    collisionRadius: 1.95,
    height: 8.25,
    score: 900,
    bloodColor: '#5c1428',
    ichorColor: '#76ff03',
    headRatio: 0.84,
    boss: true,
    ranged: true,
    burstCount: 1,
    soloRound: true,
    specialMusic: 'mother_of_nothing',
    slowRevealDuration: 6.5,
    scale: 4.65,
  },
  // Legacy Boss 1 definition kept for compatibility
  tyrant: {
    id: 'tyrant',
    name: 'APEX XENO-TYRANT',
    bossTitle: 'BOSS I // FOUR-ARMED FURNACE ABOMINATION',
    hp: 2300, // +65% stronger (1394 * 1.65)
    speed: 3.05,
    damage: 62.7, // +65% stronger (38 * 1.65)
    attackRange: 3.2,
    attackCooldown: 1.2,
    radius: 1.1,
    height: 3.55,
    score: 800,
    bloodColor: '#ff0033',
    ichorColor: '#ff6a00',
    headRatio: 0.74,
    boss: true,
    soloRound: true,
    scale: 1.9,
  },
  // Boss 2 (Wave 20): The Endless Hunger — Smooth & hairy colossal spider boss (solo)
  broodmother: {
    id: 'broodmother',
    name: 'THE ENDLESS HUNGER',
    bossTitle: 'BOSS II // THE ENDLESS HUNGER',
    hp: 2693, // +65% stronger (1632 * 1.65)
    speed: 3.3,
    damage: 39.6, // +65% stronger (24 * 1.65)
    attackRange: 21.0,
    attackCooldown: 1.95,
    radius: 4.9,
    collisionRadius: 1.96,
    height: 9.59,
    widthRatio: 1.55,
    score: 950,
    bloodColor: '#d90020',
    ichorColor: '#66ff00',
    headRatio: 0.56,
    boss: true,
    ranged: true,
    burstCount: 3,
    soloRound: true,
    scale: 7.25,
  },
  // Boss 3 (Wave 30): HOLLOW CELESTIAL — Colossal desert-sandstone scorpion, +10% over R20 boss & +65% stronger (solo)
  hollow_celestial: {
    id: 'hollow_celestial',
    name: 'HOLLOW CELESTIAL',
    bossTitle: 'BOSS III // DESERT SCORPION SOVEREIGN',
    hp: 2962, // +65% stronger (1795 * 1.65) & exact +10% over R20 (2693 * 1.1)
    speed: 3.63,
    damage: 43.6, // +65% stronger (26.4 * 1.65) & +10% over R20 (39.6 * 1.1)
    attackRange: 23.1,
    meleeRange: 4.2,
    attackCooldown: 1.77,
    radius: 3.2,
    collisionRadius: 2.15,
    height: 6.2,
    widthRatio: 1.72,
    score: 1045,
    bloodColor: '#c98a2e',
    ichorColor: '#f6c95b',
    headRatio: 0.56,
    boss: true,
    ranged: true,
    burstCount: 3,
    soloRound: true,
    specialMusic: 'hollow_celestial',
    sandySharpHud: true,
    scale: 5.2,
  },
  // Legacy Butcher boss definition kept for compatibility
  butcher: {
    id: 'butcher',
    name: 'THE FLESH BUTCHER',
    bossTitle: 'BOSS III // CLEAVER-ARMED SLAUGHTERHOUSE TITAN',
    hp: 3142, // +65% stronger (1904 * 1.65)
    speed: 3.25,
    damage: 75.9, // +65% stronger (46 * 1.65)
    attackRange: 3.5,
    attackCooldown: 1.3,
    radius: 1.18,
    height: 3.7,
    score: 1100,
    bloodColor: '#b80018',
    ichorColor: '#ff3d00',
    headRatio: 0.74,
    boss: true,
    soloRound: true,
    scale: 2.0,
  },
  // Boss 4 (Wave 40): Floating necrotic plague wraith (solo)
  leviathan: {
    id: 'leviathan',
    name: 'PLAGUE LEVIATHAN',
    bossTitle: 'BOSS IV // FLOATING NECROTIC ACID HORROR',
    hp: 3310, // +65% stronger (2006 * 1.65)
    speed: 2.55,
    damage: 36.3, // +65% stronger (22 * 1.65)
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
    soloRound: true,
    scale: 1.95,
  },
  // Boss 5 (Wave 50): Gaunt razor-bladed xenomorph assassin (solo)
  reaper: {
    id: 'reaper',
    name: 'NIGHTMARE REAPER',
    bossTitle: 'BOSS V // TWIN-SCYTHE APEX SHADOW STALKER',
    hp: 3086, // +65% stronger (1870 * 1.65)
    speed: 4.15,
    damage: 69.3, // +65% stronger (42 * 1.65)
    attackRange: 3.4,
    attackCooldown: 0.92,
    radius: 0.95,
    height: 3.65,
    score: 1300,
    bloodColor: '#e50026',
    ichorColor: '#ff1744',
    headRatio: 0.75,
    boss: true,
    soloRound: true,
    scale: 1.95,
  },
  // Boss 6 (Wave 60): Armored spiked iron-chitin siege juggernaut (solo)
  juggernaut: {
    id: 'juggernaut',
    name: 'OBSIDIAN JUGGERNAUT',
    bossTitle: 'BOSS VI // ARMORED SIEGE MONSTROSITY',
    hp: 4348, // +65% stronger (2635 * 1.65)
    speed: 2.85,
    damage: 85.8, // +65% stronger (52 * 1.65)
    attackRange: 3.6,
    attackCooldown: 1.38,
    radius: 1.3,
    height: 3.95,
    score: 1450,
    bloodColor: '#cc0022',
    ichorColor: '#ff6d00',
    headRatio: 0.76,
    boss: true,
    soloRound: true,
    scale: 2.15,
  },
  // Boss 7 (Wave 70): Winged triple-skulled nightmare apex deity (solo)
  overlord: {
    id: 'overlord',
    name: 'VOID OVERLORD',
    bossTitle: 'BOSS VII // WINGED ABYSSAL APEX DEITY',
    hp: 4909, // +65% stronger (2975 * 1.65)
    speed: 3.45,
    damage: 46.2, // +65% stronger (28 * 1.65)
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
    soloRound: true,
    scale: 2.1,
  },
  // FINAL BOSS (Level 55): Maul the Unending — Colossal 22-segment long serpentine centipede-leviathan that winds & wraps around arena pillars!
  maul_unending: {
    id: 'maul_unending',
    name: 'MAUL THE UNENDING',
    bossTitle: 'FINAL BOSS // LEVEL 55 — ENDLESS PILLAR-WRAPPING LEVIATHAN',
    hp: 11781, // +65% stronger (7140 * 1.65)
    speed: 4.35,
    damage: 95.7, // +65% stronger (58 * 1.65)
    attackRange: 4.8,
    attackCooldown: 1.25,
    radius: 1.55,
    collisionRadius: 1.35,
    height: 3.35,
    widthRatio: 1.25,
    segmentCount: 22,
    segmentSpacing: 1.28,
    score: 5000,
    bloodColor: '#88001b',
    ichorColor: '#b7ff00',
    headRatio: 0.62,
    boss: true,
    soloRound: true,
    silent: true,
    serpentine: true,
    finalBoss: true,
    scale: 2.25,
  },
};

// Walkable 3D Dark Horror Complex: BLACKSITE SECTOR 09 (+15% Larger Circular Containment Rotunda, Radius 27.3125m / Diameter 54.625m)
// Plus Underground Accessible Trophy Vault directly beneath the South-East quadrant (y = -4.0m)
export const MAP_CONFIG = {
  name: 'SECTOR 09 // ABYSS',
  circular: true,
  halfSize: 27.3125,
  radius: 27.3125,
  perimeterSegments: 52,
  wallHeight: 8.4,
  playerSpawn: { x: 0, y: 0, z: 18.2, yaw: 0 },
  armoryKiosk: {
    x: -1.6,
    y: 0,
    z: 22.2,
    tableX: -1.6,
    tableZ: 24.25,
    tableW: 6.6,
    tableD: 1.5,
    tableH: 1.04,
    radius: 3.6,
  },
  shieldStation: { x: 4.4, y: 0, z: 22.0, displayX: 4.4, displayY: 1.44, displayZ: 24.2, radius: 3.5, scale: 1.25 },
  trophyRoom: {
    label: "VANCE'S TROPHY VAULT",
    stairs: {
      x0: 13.4,
      x1: 16.8,
      z0: 10.4,
      z1: 16.8,
      yTop: 0.0,
      yBottom: -4.0,
    },
    chamber: {
      x0: 4.4,
      x1: 16.8,
      z0: 16.6,
      z1: 21.2,
      floorY: -4.0,
      ceilY: -0.45,
    },
    pedestals: [
      { bossId: 'mother_of_nothing', x: 5.6, z: 20.35, y: -4.0, facing: Math.PI },
      { bossId: 'broodmother', x: 7.9, z: 20.35, y: -4.0, facing: Math.PI },
      { bossId: 'hollow_celestial', x: 10.2, z: 20.35, y: -4.0, facing: Math.PI },
      { bossId: 'leviathan', x: 12.5, z: 20.35, y: -4.0, facing: Math.PI },
      { bossId: 'maul_unending', x: 15.0, z: 20.35, y: -4.0, facing: Math.PI },
      { bossId: 'reaper', x: 6.2, z: 17.45, y: -4.0, facing: 0 },
      { bossId: 'juggernaut', x: 8.7, z: 17.45, y: -4.0, facing: 0 },
      { bossId: 'overlord', x: 11.2, z: 17.45, y: -4.0, facing: 0 },
    ],
  },
  wallWeapons: [
    {
      id: 'pulse_rifle',
      x: -9.4,
      y: 1.68,
      z: 17.25,
      normal: [0, 0, 1],
      floorY: 0,
      ammoCost: 250,
      label: 'SOUTH QUARANTINE WALL',
    },
    {
      id: 'shotgun',
      x: -14.85,
      y: 1.68,
      z: 5.3,
      normal: [1, 0, 0],
      floorY: 0,
      ammoCost: 300,
      label: 'WEST SLAUGHTERHOUSE WALL',
    },
    {
      id: 'smg',
      x: 14.85,
      y: 1.68,
      z: 5.3,
      normal: [-1, 0, 0],
      floorY: 0,
      ammoCost: 300,
      label: 'EAST MORGUE WING WALL',
    },
    {
      id: 'rpg',
      x: 0,
      y: 4.10,
      z: -27.12,
      normal: [0, 0, 1],
      floorY: 2.4,
      ammoCost: 350,
      label: 'NORTH OVERWATCH WALL',
    },
  ],
  // Floor breach spawn coordinates (enemies crawl up through the floor — no red portals!)
  spawnPortals: [
    { x: -16.3, y: 0, z: -16.3, label: 'FLOOR BREACH NORTH-WEST' },
    { x: 16.3, y: 0, z: -16.3, label: 'FLOOR BREACH NORTH-EAST' },
    { x: -22.5, y: 0, z: -5.2, label: 'FLOOR BREACH WEST CORRIDOR' },
    { x: 22.5, y: 0, z: -5.2, label: 'FLOOR BREACH EAST CORRIDOR' },
    { x: -21.2, y: 0, z: 9.0, label: 'FLOOR BREACH SOUTH-WEST' },
    { x: 21.2, y: 0, z: 9.0, label: 'FLOOR BREACH SOUTH-EAST' },
    { x: -15.2, y: 0, z: 17.4, label: 'FLOOR BREACH SOUTH-WEST FLANK' },
    { x: 8.5, y: 0, z: 12.2, label: 'FLOOR BREACH SOUTH-EAST FLANK' },
  ],
  boxes: [
    // Elevated North Steel Overwatch Deck (flush to circular North perimeter wall for RPG-7 wall-buy)
    { x: 0, z: -20.25, w: 14.95, d: 9.66, y0: 0, y1: 2.4, tex: 'platform', tint: [0.70, 0.72, 0.76] },
    { x: 0, z: -25.88, w: 7.1, d: 2.2, y0: 0, y1: 2.4, tex: 'platform', tint: [0.70, 0.72, 0.76] },
    { x: -4.85, z: -15.85, w: 3.9, d: 0.72, y0: 2.4, y1: 3.45, tex: 'crate', tint: [0.74, 0.72, 0.66] },
    { x: 4.85, z: -15.85, w: 3.9, d: 0.72, y0: 2.4, y1: 3.45, tex: 'crate', tint: [0.74, 0.72, 0.66] },

    // Central Circular Containment Chamber Pillars (inner & outer radial columns — Maul wraps around these!)
    { x: -7.8, z: -7.8, w: 2.2, d: 2.2, y0: 0, y1: 7.6, tex: 'pillar', isPillar: true, tint: [0.70, 0.72, 0.76] },
    { x: 7.8, z: -7.8, w: 2.2, d: 2.2, y0: 0, y1: 7.6, tex: 'pillar', isPillar: true, tint: [0.70, 0.72, 0.76] },
    { x: -7.8, z: 7.8, w: 2.2, d: 2.2, y0: 0, y1: 7.6, tex: 'pillar', isPillar: true, tint: [0.70, 0.72, 0.76] },
    { x: 7.8, z: 7.8, w: 2.2, d: 2.2, y0: 0, y1: 7.6, tex: 'pillar', isPillar: true, tint: [0.70, 0.72, 0.76] },
    { x: -17.9, z: -5.2, w: 2.3, d: 2.3, y0: 0, y1: 7.6, tex: 'pillar', isPillar: true, tint: [0.68, 0.70, 0.72] },
    { x: 17.9, z: -5.2, w: 2.3, d: 2.3, y0: 0, y1: 7.6, tex: 'pillar', isPillar: true, tint: [0.68, 0.70, 0.72] },

    // Central Containment Reactor Core Pedestal
    { x: 0, z: 0, w: 4.1, d: 4.1, y0: 0, y1: 1.05, tex: 'platform', tint: [0.68, 0.70, 0.74] },

    // Tactical Military Supply Crates & Low Cover around Central Chamber
    { x: 0, z: -8.75, w: 5.5, d: 1.1, y0: 0, y1: 1.18, tex: 'crate', tint: [0.74, 0.72, 0.68] },
    { x: 0, z: 9.9, w: 5.5, d: 1.1, y0: 0, y1: 1.18, tex: 'crate', tint: [0.72, 0.74, 0.70] },
    { x: -9.9, z: 0, w: 1.1, d: 5.3, y0: 0, y1: 1.22, tex: 'crate', tint: [0.74, 0.72, 0.68] },
    { x: 9.9, z: 0, w: 1.1, d: 5.3, y0: 0, y1: 1.22, tex: 'crate', tint: [0.72, 0.74, 0.68] },

    // South Quarantine Staging Walls (Mount for M4A1 & flanking cover near spawn)
    { x: -9.4, z: 16.55, w: 5.8, d: 1.1, y0: 0, y1: 4.6, tex: 'wall', tint: [0.68, 0.70, 0.72] },
    { x: 9.4, z: 16.55, w: 5.8, d: 1.1, y0: 0, y1: 4.6, tex: 'wall', tint: [0.68, 0.70, 0.72] },

    // West & East Interior Corridor Walls (Mounts for Shotgun & SMG)
    { x: -15.65, z: 5.3, w: 1.2, d: 8.2, y0: 0, y1: 5.2, tex: 'wall', tint: [0.68, 0.70, 0.72] },
    { x: 15.65, z: 5.3, w: 1.2, d: 8.2, y0: 0, y1: 5.2, tex: 'wall', tint: [0.68, 0.70, 0.72] },

    // Safety Guardrails around Underground Trophy Vault Stairwell Opening (North z=10.4 stays wide open to walk down!)
    { x: 13.25, z: 13.6, w: 0.30, d: 6.4, y0: 0, y1: 1.15, tex: 'platform', tint: [0.82, 0.68, 0.30] },
    { x: 16.95, z: 13.6, w: 0.30, d: 6.4, y0: 0, y1: 1.15, tex: 'platform', tint: [0.82, 0.68, 0.30] },
    { x: 15.1, z: 16.95, w: 4.0, d: 0.30, y0: 0, y1: 1.15, tex: 'platform', tint: [0.82, 0.68, 0.30] },

    // South Longish Armory Weapons Table (custom 3D table + displayed weapons) + Adjacent 25% Larger 5-Tier Shield Vest Display Station
    { x: -1.6, z: 24.25, w: 6.6, d: 1.5, y0: 0, y1: 1.04, tex: 'platform', collisionOnly: true, tint: [0.55, 0.58, 0.64] },
    { x: 4.4, z: 24.2, w: 2.5, d: 1.88, y0: 0, y1: 1.44, tex: 'platform', tint: [0.50, 0.72, 0.94] },

    // Overhead Subterranean Steel Catwalk Girders & Horror Ceiling Rafters (fitted inside circular dome)
    { x: 0, z: -8.6, w: 41.4, d: 1.4, y0: 7.2, y1: 8.4, tex: 'pillar', tint: [0.58, 0.60, 0.64] },
    { x: 0, z: 8.6, w: 41.4, d: 1.4, y0: 7.2, y1: 8.4, tex: 'pillar', tint: [0.58, 0.60, 0.64] },
    { x: -8.6, z: 0, w: 1.4, d: 41.4, y0: 7.3, y1: 8.4, tex: 'pillar', tint: [0.55, 0.57, 0.61] },
    { x: 8.6, z: 0, w: 1.4, d: 41.4, y0: 7.3, y1: 8.4, tex: 'pillar', tint: [0.55, 0.57, 0.61] },
  ],
  ramps: [
    // North Overwatch Deck Ramps
    { x0: -13.1, x1: -7.475, z0: -20.25, z1: -15.85, axis: 'x', dir: 1, yLow: 0, yHigh: 2.4, tint: [0.68, 0.70, 0.74] },
    { x0: 7.475, x1: 13.1, z0: -20.25, z1: -15.85, axis: 'x', dir: -1, yLow: 0, yHigh: 2.4, tint: [0.68, 0.70, 0.74] },
  ],
};

export function isInTrophyStairs(x, z, pad = 0) {
  const s = MAP_CONFIG.trophyRoom && MAP_CONFIG.trophyRoom.stairs;
  if (!s) return false;
  return x >= s.x0 - pad && x <= s.x1 + pad && z >= s.z0 - pad && z <= s.z1 + pad;
}

export function isInTrophyChamber(x, z, pad = 0) {
  const c = MAP_CONFIG.trophyRoom && MAP_CONFIG.trophyRoom.chamber;
  if (!c) return false;
  return x >= c.x0 - pad && x <= c.x1 + pad && z >= c.z0 - pad && z <= c.z1 + pad;
}

export function getTrophyStairHeightAt(x, z) {
  const s = MAP_CONFIG.trophyRoom && MAP_CONFIG.trophyRoom.stairs;
  if (!s) return null;
  if (x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1) {
    const t = Math.max(0, Math.min(1, (z - s.z0) / Math.max(0.001, s.z1 - s.z0)));
    return s.yTop + t * (s.yBottom - s.yTop);
  }
  return null;
}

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

export const PROTECTIVE_WALL_MARGIN = 0.65;
export const ARENA_CEILING_Y = 6.35;

export function clampToArenaBounds(x, z, margin = PROTECTIVE_WALL_MARGIN) {
  let rx = Number.isFinite(x) ? x : 0;
  let rz = Number.isFinite(z) ? z : 0;
  const maxR = Math.max(1.0, (MAP_CONFIG.radius || MAP_CONFIG.halfSize) - margin);
  if (MAP_CONFIG.circular) {
    const dist = Math.hypot(rx, rz);
    if (dist > maxR && dist > 1e-6) {
      const scale = maxR / dist;
      rx *= scale;
      rz *= scale;
      return { x: rx, z: rz, clamped: true };
    }
    return { x: rx, z: rz, clamped: false };
  }
  const cx = Math.max(-maxR, Math.min(maxR, rx));
  const cz = Math.max(-maxR, Math.min(maxR, rz));
  return { x: cx, z: cz, clamped: cx !== rx || cz !== rz };
}

export function resolveHorizontalCollision(x, y, z, radius, stepHeight = 0.55, options = {}) {
  let rx = Number.isFinite(x) ? x : 0;
  let rz = Number.isFinite(z) ? z : 0;

  // Underground Trophy Vault & Stairwell collision (when entity has descended below main arena floor)
  const tr = MAP_CONFIG.trophyRoom;
  if (tr && !options.blockUnderground && y < -0.55) {
    const s = tr.stairs;
    const c = tr.chamber;
    // In stairwell shaft vs chamber: allow smooth passage across z = c.z0 between s.x0..s.x1
    if (rz < c.z0 + radius && rx >= s.x0 - 0.6 && rx <= s.x1 + 0.6) {
      rx = Math.max(s.x0 + radius, Math.min(s.x1 - radius, rx));
      rz = Math.max(s.z0 - 0.2, Math.min(c.z1 - radius, rz));
    } else {
      rx = Math.max(c.x0 + radius, Math.min(c.x1 - radius, rx));
      const minZ = (rx >= s.x0 + radius * 0.6 && rx <= s.x1 - radius * 0.6) ? s.z0 : (c.z0 + radius);
      rz = Math.max(minZ, Math.min(c.z1 - radius, rz));
    }
    // Collide gently with the 8 trophy pedestals in the underground vault
    for (const ped of tr.pedestals || []) {
      const pedR = 0.48;
      const dx = rx - ped.x;
      const dz = rz - ped.z;
      const minD = radius + pedR;
      const dSq = dx * dx + dz * dz;
      if (dSq < minD * minD) {
        if (dSq > 1e-6) {
          const d = Math.sqrt(dSq);
          rx = ped.x + (dx / d) * minD;
          rz = ped.z + (dz / d) * minD;
        } else {
          rz = ped.z - minD;
        }
      }
    }
    return { x: rx, z: rz };
  }

  const safeMargin = radius + PROTECTIVE_WALL_MARGIN;
  let clamped = clampToArenaBounds(rx, rz, safeMargin);
  rx = clamped.x;
  rz = clamped.z;

  for (let pass = 0; pass < 3; pass++) {
    // Keep AI enemies/bosses cleanly out of the underground stairwell pit on the main floor
    if (tr && options.blockUnderground) {
      const s = tr.stairs;
      const minX = s.x0 - 0.35;
      const maxX = s.x1 + 0.35;
      const minZ = s.z0 - 0.35;
      const maxZ = s.z1 + 0.35;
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
    clamped = clampToArenaBounds(rx, rz, safeMargin);
    rx = clamped.x;
    rz = clamped.z;
  }
  return { x: rx, z: rz };
}

// Sub-stepped protective wall & obstacle movement for silky-smooth sliding without tunneling or corner snagging
export function resolveSmoothMovement(x, y, z, vx, vz, dt, radius = 0.44, stepHeight = 0.58) {
  const disp = Math.hypot(vx * dt, vz * dt);
  const maxStep = Math.max(0.18, radius * 0.62);
  const steps = Math.max(1, Math.min(6, Math.ceil(disp / maxStep)));
  const subDt = dt / steps;
  let cx = Number.isFinite(x) ? x : 0;
  let cz = Number.isFinite(z) ? z : 0;
  let cvx = Number.isFinite(vx) ? vx : 0;
  let cvz = Number.isFinite(vz) ? vz : 0;

  for (let s = 0; s < steps; s++) {
    const targetX = cx + cvx * subDt;
    const targetZ = cz + cvz * subDt;
    const col = resolveHorizontalCollision(targetX, y, targetZ, radius, stepHeight);
    const pushX = col.x - targetX;
    const pushZ = col.z - targetZ;
    const pushLen = Math.hypot(pushX, pushZ);
    if (pushLen > 1e-4) {
      // Cancel only the velocity component pushing into the wall so player glides smoothly along it
      const nx = pushX / pushLen;
      const nz = pushZ / pushLen;
      const vn = cvx * nx + cvz * nz;
      if (vn < 0) {
        cvx -= vn * nx;
        cvz -= vn * nz;
      }
    }
    cx = col.x;
    cz = col.z;
  }
  return { x: cx, z: cz, vx: cvx, vz: cvz };
}

export function getFloorHeightAt(x, y, z, radius = 0.42, options = {}) {
  const tr = MAP_CONFIG.trophyRoom;
  if (tr && !options.ignoreUnderground) {
    const stairH = getTrophyStairHeightAt(x, z);
    if (stairH !== null && y < 0.85) {
      return stairH;
    }
    if (isInTrophyChamber(x, z) && y < -0.55) {
      return tr.chamber.floorY;
    }
  }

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

// Fast Ray vs Circular Arena Perimeter + Map AABB + Underground Vault intersection for hitscan weapons, blood wall decals, and line-of-sight
export function raycastMap(ox, oy, oz, dx, dy, dz, maxDist = 100) {
  let bestT = maxDist;
  let hitNormal = null;
  let hitBox = null;
  const arenaR = MAP_CONFIG.radius || MAP_CONFIG.halfSize;
  const ceilY = MAP_CONFIG.wallHeight || 8.4;
  const tr = MAP_CONFIG.trophyRoom;

  // Floor plane y = 0 (skip opening over Underground Trophy Vault stairwell)
  if (dy < -1e-5 && oy >= -0.05) {
    const t = -oy / dy;
    if (t > 0.01 && t < bestT) {
      const hx = ox + dx * t;
      const hz = oz + dz * t;
      const overStairs = tr && isInTrophyStairs(hx, hz);
      const inFloor = !overStairs && (MAP_CONFIG.circular
        ? (hx * hx + hz * hz <= (arenaR + 0.6) * (arenaR + 0.6))
        : (Math.abs(hx) <= arenaR + 1 && Math.abs(hz) <= arenaR + 1));
      if (inFloor) {
        bestT = t;
        hitNormal = [0, 1, 0];
        hitBox = 'floor';
      }
    }
  }

  // Underground Trophy Vault floor plane (y = -4.0)
  if (tr && dy < -1e-5) {
    const fy = tr.chamber.floorY;
    const t = (fy - oy) / dy;
    if (t > 0.01 && t < bestT) {
      const hx = ox + dx * t;
      const hz = oz + dz * t;
      if (isInTrophyChamber(hx, hz, 0.2) || isInTrophyStairs(hx, hz, 0.2)) {
        bestT = t;
        hitNormal = [0, 1, 0];
        hitBox = 'trophy_floor';
      }
    }
  }

  // Circular perimeter wall cylinder x^2 + z^2 = R^2, y in [0, wallHeight]
  if (MAP_CONFIG.circular) {
    const a = dx * dx + dz * dz;
    if (a > 1e-8) {
      const b = ox * dx + oz * dz;
      const c = ox * ox + oz * oz - arenaR * arenaR;
      const disc = b * b - a * c;
      if (disc >= 0) {
        const sqrtD = Math.sqrt(disc);
        let t = (-b + sqrtD) / a;
        if (c > 0) {
          const tNear = (-b - sqrtD) / a;
          if (tNear > 0.01) t = tNear;
        }
        if (t > 0.01 && t < bestT) {
          const hy = oy + dy * t;
          if (hy >= -0.05 && hy <= ceilY + 0.05) {
            const hx = ox + dx * t;
            const hz = oz + dz * t;
            const len = Math.max(0.001, Math.hypot(hx, hz));
            bestT = t;
            hitNormal = [-hx / len, 0, -hz / len];
            hitBox = 'perimeter_wall';
          }
        }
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

// Spawn enemies just outside the player's direct view cone (flanking/peripheral arcs around the player inside the circular arena)
export const SPAWN_DIRECT_VIEW_COS = Math.cos((62 * Math.PI) / 180); // ~0.4695 (exclude +-62 deg central view cone)

export function findSpawnOutsidePlayerView(playersInput, colRadius = 0.8, options = {}) {
  const players = Array.isArray(playersInput)
    ? playersInput.filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.z))
    : (playersInput && Number.isFinite(playersInput.x) && Number.isFinite(playersInput.z) ? [playersInput] : []);

  const portals = MAP_CONFIG.spawnPortals || [];
  if (players.length === 0) {
    const portal = portals.length > 0
      ? portals[Math.floor(Math.random() * portals.length)]
      : { x: 0, y: 0, z: -12 };
    const resolved = resolveHorizontalCollision(
      portal.x + (Math.random() - 0.5) * 1.5,
      portal.y || 0,
      portal.z + (Math.random() - 0.5) * 1.5,
      colRadius,
      0.75,
      { blockUnderground: true }
    );
    return { x: resolved.x, y: portal.y || 0, z: resolved.z, outsideView: true };
  }

  const isBoss = Boolean(options.isBoss);
  const minDist = options.minDist ?? (isBoss ? 11.5 : 8.2);
  const maxDist = options.maxDist ?? (isBoss ? 21.0 : 18.0);
  const halfViewCos = options.halfViewCos ?? SPAWN_DIRECT_VIEW_COS;
  const preferredDist = (minDist + maxDist) * 0.46;
  const ref = players[Math.floor(Math.random() * players.length)];
  const refYaw = Number.isFinite(ref.yaw) ? ref.yaw : 0;
  // Forward horizontal vector: yaw = 0 looks along -Z
  const fwdAng = Math.atan2(-Math.cos(refYaw), -Math.sin(refYaw));

  const evaluateCandidate = (rawX, rawZ, baseY = 0) => {
    const res = resolveHorizontalCollision(rawX, baseY, rawZ, colRadius, 0.75, { blockUnderground: true });
    if (isInTrophyStairs(res.x, res.z, colRadius + 0.5)) return null;
    const shift = Math.hypot(res.x - rawX, res.z - rawZ);
    if (shift > 3.2) return null;

    let minPlayerDist = Infinity;
    let maxDirectDot = -1;
    let inDirectView = false;

    for (const p of players) {
      const vx = res.x - p.x;
      const vz = res.z - p.z;
      const d = Math.hypot(vx, vz);
      if (d < minPlayerDist) minPlayerDist = d;
      if (d < 0.01) {
        inDirectView = true;
        maxDirectDot = 1;
        continue;
      }
      const pyaw = Number.isFinite(p.yaw) ? p.yaw : 0;
      const pfx = -Math.sin(pyaw);
      const pfz = -Math.cos(pyaw);
      const dot = (vx * pfx + vz * pfz) / d;
      if (dot > maxDirectDot) maxDirectDot = dot;
      if (dot > halfViewCos) {
        // Inside direct view cone — only acceptable if solid cover blocks line of sight
        const hit = raycastMap(p.x, (p.y || 0) + 1.5, p.z, vx / d, 0, vz / d, Math.max(0.5, d - 0.6));
        if (!hit.hit) {
          inDirectView = true;
        }
      }
    }

    if (minPlayerDist < minDist * 0.78) return null;

    // Prefer spots right outside the direct view cone edge (dot near 0.0..0.38, i.e. ~68-90 deg flanks) at snappy mid-range
    const edgeBonus = Math.max(0, 1.0 - Math.abs(maxDirectDot - 0.18) * 1.35);
    const distPenalty = Math.abs(minPlayerDist - preferredDist) * 0.14;
    const score = (inDirectView ? -100 : 10) + edgeBonus * 4.5 - distPenalty - shift * 0.25;
    return { x: res.x, y: baseY, z: res.z, outsideView: !inDirectView, score };
  };

  const validOutOfView = [];
  let bestFallback = null;

  // Sample 24 flank/peripheral spots just outside the +-62 deg direct view cone + 10 rear-flank spots
  for (let i = 0; i < 34; i++) {
    const side = Math.random() < 0.5 ? 1 : -1;
    const angleOffset = i < 24
      ? (1.14 + Math.random() * 1.02) // ~65 deg to ~124 deg (just outside direct view!)
      : (2.16 + Math.random() * 0.96); // ~124 deg to ~179 deg (rear flanks / behind)
    const ang = fwdAng + side * angleOffset;
    const dist = minDist + Math.random() * (maxDist - minDist);
    const cx = ref.x + Math.cos(ang) * dist;
    const cz = ref.z + Math.sin(ang) * dist;
    const cand = evaluateCandidate(cx, cz, 0);
    if (!cand) continue;
    if (cand.outsideView) {
      validOutOfView.push(cand);
    } else if (!bestFallback || cand.score > bestFallback.score) {
      bestFallback = cand;
    }
  }

  if (validOutOfView.length > 0) {
    validOutOfView.sort((a, b) => b.score - a.score);
    const pickPool = Math.min(4, validOutOfView.length);
    return validOutOfView[Math.floor(Math.random() * pickPool)];
  }

  // Evaluate breach spots & circular perimeter points as guaranteed safe fallback
  for (const portal of portals) {
    const cand = evaluateCandidate(portal.x, portal.z, portal.y || 0);
    if (cand && (!bestFallback || cand.score > bestFallback.score)) {
      bestFallback = cand;
    }
  }
  const ringR = Math.max(4, (MAP_CONFIG.radius || MAP_CONFIG.halfSize) - colRadius - 2.0);
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2;
    const cand = evaluateCandidate(Math.cos(ang) * ringR, Math.sin(ang) * ringR, 0);
    if (cand && (!bestFallback || cand.score > bestFallback.score)) {
      bestFallback = cand;
    }
  }

  if (bestFallback) return bestFallback;
  const fallbackPortal = portals[Math.floor(Math.random() * Math.max(1, portals.length))] || { x: 0, y: 0, z: -12 };
  const resolved = resolveHorizontalCollision(fallbackPortal.x, fallbackPortal.y || 0, fallbackPortal.z, colRadius, 0.75, { blockUnderground: true });
  return { x: resolved.x, y: fallbackPortal.y || 0, z: resolved.z, outsideView: false };
}

export function getUpgradeCost(upgradeId, currentLevel = 0) {
  const u = UPGRADES[upgradeId];
  if (!u) return Infinity;
  if (u.repeatable) return u.baseCost;
  return Math.round((u.baseCost * Math.pow(u.costScale, currentLevel)) / 50) * 50;
}
