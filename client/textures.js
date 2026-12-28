// 512x512 HD Gritty Bio-Horror Procedural Textures, Glossy Arterial Blood Decals,
// & Terrifying Grotesque Alien Sprite Painter for XENOBREAK: Sector 09
// Zero external image URLs — crisp procedural PBR-inspired detail uploaded to WebGL with mipmaps.

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { canvas: c, ctx: c.getContext('2d') };
}

// Fast deterministic surface grain/grime pass for gritty HD realism
function applySurfaceGrime(ctx, w, h, seed = 1, alpha = 0.08) {
  let s = seed * 9301 + 49297;
  const rand = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  for (let i = 0; i < 650; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = 1 + rand() * 5;
    ctx.fillStyle = rand() > 0.5 ? `rgba(0,0,0,${alpha * (0.6 + rand())})` : `rgba(180,195,210,${alpha * 0.45})`;
    ctx.fillRect(x, y, r, r);
  }
  // Vertical grime/rust streaks
  for (let i = 0; i < 28; i++) {
    const x = rand() * w;
    const y = rand() * h * 0.6;
    const len = 40 + rand() * 180;
    const g = ctx.createLinearGradient(x, y, x, y + len);
    g.addColorStop(0, `rgba(28, 14, 8, ${alpha * 2.4})`);
    g.addColorStop(1, 'rgba(28, 14, 8, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, 2 + rand() * 6, len);
  }
}

export function createArenaTextures() {
  return {
    wall: createFacilityWallHD(),
    floor: createWetConcreteFloorHD(),
    crate: createMilitaryBarricadeHD(),
    pillar: createContainmentPillarHD(),
    platform: createSteelGratePlatformHD(),
    ramp: createIndustrialRampHD(),
    armory: createBlacksiteArmoryHD(),
    portal: createFleshBreachRiftHD(),
    bloodDecal: createArterialBloodDecalHD(0),
    bloodDecal2: createArterialBloodDecalHD(1),
    ichorDecal: createIchorSplatterDecalHD(),
    particle: createSoftParticleTexture(),
    acidOrb: createAcidOrbTexture(),
    grenade: createGrenadeTexture(),
    maxAmmo: createMaxAmmoCrateHD(),
    // 512x512 HD multi-frame terrifying grotesque horror aliens!
    alien_skitter: [0, 1, 2].map((f) => createSkitterHorrorHD(f)),
    alien_mauler: [0, 1, 2].map((f) => createMaulerHorrorHD(f)),
    alien_spitter: [0, 1, 2].map((f) => createSpitterHorrorHD(f)),
    alien_tyrant: [0, 1, 2].map((f) => createTyrantHorrorHD(f)),
    human_marine: [0, 1].map((f) => createTacticalMarineHD(f)),
  };
}

function createFacilityWallHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  // Cold brushed gunmetal concrete bunker wall
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#1e242c');
  g.addColorStop(0.45, '#171c23');
  g.addColorStop(1, '#0e1116');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);

  // Heavy recessed armored bulkhead plates
  ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, 492, 224);
  ctx.strokeRect(10, 256, 238, 244);
  ctx.strokeRect(264, 256, 238, 244);

  // Metallic specular edge bevels
  ctx.strokeStyle = 'rgba(175, 200, 225, 0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(14, 14, 484, 216);
  ctx.strokeRect(14, 260, 230, 236);
  ctx.strokeRect(268, 260, 230, 236);

  // Recessed armored louver vents
  ctx.fillStyle = '#07090d';
  for (let y = 290; y < 405; y += 18) {
    ctx.fillRect(42, y, 174, 9);
    ctx.fillRect(296, y, 174, 9);
    ctx.fillStyle = 'rgba(180,200,220,0.08)';
    ctx.fillRect(42, y + 9, 174, 2);
    ctx.fillRect(296, y + 9, 174, 2);
    ctx.fillStyle = '#07090d';
  }

  // Subtle weathered industrial quarantine stripe (dim emergency red/amber)
  ctx.save();
  ctx.beginPath();
  ctx.rect(14, 434, 484, 34);
  ctx.clip();
  ctx.fillStyle = '#12151a';
  ctx.fillRect(14, 434, 484, 34);
  ctx.fillStyle = 'rgba(175, 38, 32, 0.65)';
  for (let x = -48; x < 560; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 468); ctx.lineTo(x + 22, 434); ctx.lineTo(x + 40, 434); ctx.lineTo(x + 18, 468);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Crisp thin neon facility conduit strips (self-illuminated in shader for clear dark-corridor navigation)
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(10, 238, 492, 9);
  ctx.fillRect(10, 12, 492, 4);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.fillRect(10, 230, 492, 24);

  // Stenciled sector text
  ctx.fillStyle = 'rgba(195, 218, 235, 0.34)';
  ctx.font = 'bold 26px monospace';
  ctx.fillText('SECTOR 09 // QUARANTINE', 36, 74);
  ctx.fillStyle = 'rgba(215, 42, 46, 0.56)';
  ctx.font = 'bold 18px monospace';
  ctx.fillText('BIO-CONTAINMENT BREACH', 36, 106);

  // Heavy industrial bolts
  for (let x = 32; x < 490; x += 64) {
    for (const y of [28, 214, 274, 486]) {
      ctx.fillStyle = '#080a0e';
      ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(180,200,220,0.32)';
      ctx.beginPath(); ctx.arc(x - 1, y - 1, 2.5, 0, Math.PI * 2); ctx.fill();
    }
  }

  // Dried old blood smear on dark bunker wall for instant horror dread
  const smear = ctx.createRadialGradient(380, 165, 6, 380, 185, 65);
  smear.addColorStop(0, 'rgba(110, 4, 10, 0.58)');
  smear.addColorStop(1, 'rgba(60, 0, 4, 0)');
  ctx.fillStyle = smear;
  ctx.fillRect(310, 115, 145, 130);

  applySurfaceGrime(ctx, 512, 512, 7, 0.1);
  return canvas;
}

function createWetConcreteFloorHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  // Dark gritty rain-damp concrete & brushed iron deck plates with subtle cold-cyan seam glow
  ctx.fillStyle = '#181e27';
  ctx.fillRect(0, 0, 512, 512);

  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const shade = ((x * 7 + y * 13) % 3) * 5;
      ctx.fillStyle = `rgb(${26 + shade}, ${32 + shade}, ${40 + shade})`;
      ctx.fillRect(x * 128 + 3, y * 128 + 3, 122, 122);
      ctx.strokeStyle = 'rgba(120, 200, 230, 0.12)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x * 128 + 4, y * 128 + 4, 120, 120);
    }
  }

  // Cracks & industrial floor drainage grates
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(45, 20); ctx.lineTo(78, 86); ctx.lineTo(118, 122);
  ctx.moveTo(310, 270); ctx.lineTo(355, 340); ctx.lineTo(335, 420);
  ctx.stroke();

  // Subtle wet oil/water reflection sheen patches
  const puddle = ctx.createRadialGradient(256, 256, 15, 256, 256, 130);
  puddle.addColorStop(0, 'rgba(95, 135, 175, 0.18)');
  puddle.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = puddle;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle cold-neon tactical floor expansion seams so layout reads crisply without looking cartoonish
  ctx.strokeStyle = 'rgba(0, 210, 245, 0.24)';
  ctx.lineWidth = 3;
  ctx.strokeRect(2, 2, 508, 508);
  ctx.strokeStyle = 'rgba(0, 185, 220, 0.13)';
  ctx.beginPath();
  ctx.moveTo(256, 0); ctx.lineTo(256, 512);
  ctx.moveTo(0, 256); ctx.lineTo(512, 256);
  ctx.stroke();

  applySurfaceGrime(ctx, 512, 512, 19, 0.09);
  return canvas;
}

function createMilitaryBarricadeHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  // Heavy scuffed military steel & composite barricade crate with crisp glowing corner trim
  ctx.fillStyle = '#232a34';
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = '#475364';
  ctx.lineWidth = 20;
  ctx.strokeRect(14, 14, 484, 484);

  // Thin crisp neon tactical edge strips along top & bottom
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(14, 14, 484, 7);
  ctx.fillRect(14, 491, 484, 7);

  // Recessed cross ribs
  ctx.strokeStyle = '#12171e';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(36, 36); ctx.lineTo(476, 476);
  ctx.moveTo(476, 36); ctx.lineTo(36, 476);
  ctx.stroke();

  ctx.fillStyle = '#181e26';
  ctx.fillRect(116, 116, 280, 280);
  ctx.strokeStyle = 'rgba(255, 185, 45, 0.72)';
  ctx.lineWidth = 8;
  ctx.strokeRect(122, 122, 268, 268);

  // Military hazard warning stencil
  ctx.fillStyle = 'rgba(255, 190, 55, 0.78)';
  ctx.font = 'bold 34px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('CAUTION', 256, 240);
  ctx.fillStyle = 'rgba(225, 42, 42, 0.85)';
  ctx.font = 'bold 24px monospace';
  ctx.fillText('BIO-LOCK 09', 256, 286);

  applySurfaceGrime(ctx, 512, 512, 31, 0.11);
  return canvas;
}

function createContainmentPillarHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.fillStyle = '#171d26';
  ctx.fillRect(0, 0, 512, 512);

  // Brushed vertical armored steel column with crisp neon vertical light strips
  const g = ctx.createLinearGradient(0, 0, 512, 0);
  g.addColorStop(0, '#0f131a');
  g.addColorStop(0.25, '#2b3440');
  g.addColorStop(0.5, '#1d232c');
  g.addColorStop(0.75, '#2b3440');
  g.addColorStop(1, '#0f131a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);

  // Crisp glowing neon containment light slits (tinted vibrantly by pillar color in shader)
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(88, 0, 18, 512);
  ctx.fillRect(406, 0, 18, 512);

  // Heavy horizontal clamping bands
  for (let y = 0; y < 512; y += 128) {
    ctx.fillStyle = '#0c0f15';
    ctx.fillRect(0, y, 512, 24);
    ctx.fillStyle = 'rgba(185,210,235,0.22)';
    ctx.fillRect(0, y + 24, 512, 3);
  }
  applySurfaceGrime(ctx, 512, 512, 43, 0.1);
  return canvas;
}

function createSteelGratePlatformHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.fillStyle = '#1a2028';
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = '#36404d';
  ctx.lineWidth = 12;
  ctx.strokeRect(8, 8, 496, 496);

  // Heavy perforated industrial deck holes
  ctx.fillStyle = '#080a0e';
  for (let y = 36; y < 476; y += 36) {
    for (let x = 36; x < 476; x += 36) {
      ctx.fillRect(x, y, 20, 20);
      ctx.strokeStyle = 'rgba(180,200,220,0.12)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, 20, 20);
    }
  }
  applySurfaceGrime(ctx, 512, 512, 51, 0.1);
  return canvas;
}

function createIndustrialRampHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.fillStyle = '#181e26';
  ctx.fillRect(0, 0, 512, 512);

  // Heavy metal grip treads
  for (let x = 36; x < 512; x += 96) {
    ctx.strokeStyle = 'rgba(210, 145, 45, 0.55)';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(x, 38); ctx.lineTo(x + 42, 256); ctx.lineTo(x, 474);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(195, 45, 35, 0.65)';
  ctx.fillRect(0, 0, 512, 16);
  ctx.fillRect(0, 496, 512, 16);
  applySurfaceGrime(ctx, 512, 512, 67, 0.11);
  return canvas;
}

function createBlacksiteArmoryHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.fillStyle = '#12151b';
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = '#8c1d18';
  ctx.lineWidth = 18;
  ctx.strokeRect(12, 12, 488, 488);

  // Dark military CRT terminal display
  const g = ctx.createLinearGradient(0, 48, 0, 340);
  g.addColorStop(0, '#1a0a0c');
  g.addColorStop(1, '#090b10');
  ctx.fillStyle = g;
  ctx.fillRect(42, 48, 428, 290);

  // Subtle CRT scanlines
  ctx.fillStyle = 'rgba(255, 60, 40, 0.06)';
  for (let y = 52; y < 334; y += 6) ctx.fillRect(42, y, 428, 2);

  ctx.fillStyle = '#e53935';
  ctx.font = 'bold 46px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('BLACKSITE', 256, 128);

  ctx.fillStyle = '#ffb300';
  ctx.font = 'bold 38px monospace';
  ctx.fillText('ARMORY', 256, 192);

  ctx.fillStyle = '#cfd8dc';
  ctx.font = 'bold 26px monospace';
  ctx.fillText('[E] / [B] WEAPONS & PERKS', 256, 268);

  // Rugged tactical hardware switches
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i === 0 ? '#d32f2f' : '#37474f';
    ctx.fillRect(68 + i * 96, 384, 68, 48);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 3;
    ctx.strokeRect(68 + i * 96, 384, 68, 48);
  }
  applySurfaceGrime(ctx, 512, 512, 77, 0.09);
  return canvas;
}

function createFleshBreachRiftHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const cx = 256, cy = 256;

  // Pulsating organic fleshy crimson-black alien hive tear!
  const g = ctx.createRadialGradient(cx, cy, 18, cx, cy, 240);
  g.addColorStop(0, 'rgba(255, 190, 90, 0.96)');
  g.addColorStop(0.24, 'rgba(185, 12, 22, 0.94)');
  g.addColorStop(0.58, 'rgba(72, 6, 18, 0.85)');
  g.addColorStop(0.84, 'rgba(25, 4, 12, 0.55)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, 240, 0, Math.PI * 2);
  ctx.fill();

  // Glistening bloody veins & writhing fleshy tendrils
  ctx.lineCap = 'round';
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(145, 0, 18, 0.9)' : 'rgba(42, 4, 12, 0.92)';
    ctx.lineWidth = 10 + (i % 3) * 4;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 56, cy + Math.sin(a) * 56);
    ctx.quadraticCurveTo(
      cx + Math.cos(a + 0.35) * 145,
      cy + Math.sin(a + 0.35) * 145,
      cx + Math.cos(a - 0.1) * 224,
      cy + Math.sin(a - 0.1) * 224
    );
    ctx.stroke();
  }
  return canvas;
}

// 512x512 HYPER-DETAILED GLOSSY ARTERIAL BLOOD SPLATTER DECALS!
function createArterialBloodDecalHD(variant = 0) {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const cx = 256, cy = 256;
  let seed = variant === 0 ? 1337 : 7919;
  const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

  // Deep clotted dark-crimson core pool
  const g = ctx.createRadialGradient(cx, cy, 12, cx, cy, 185);
  g.addColorStop(0, 'rgba(72, 0, 5, 0.98)');
  g.addColorStop(0.4, 'rgba(138, 2, 12, 0.95)');
  g.addColorStop(0.75, 'rgba(175, 6, 18, 0.82)');
  g.addColorStop(1, 'rgba(115, 0, 10, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const r = 95 + Math.sin(i * 3.1 + variant) * 42 + Math.cos(i * 5.7) * 32 + rand() * 24;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();

  // High-velocity arterial cast-off streaks radiating outward!
  for (let i = 0; i < 24; i++) {
    const a = rand() * Math.PI * 2;
    const len = 115 + rand() * 125;
    const w = 4 + rand() * 11;
    ctx.strokeStyle = rand() > 0.4 ? 'rgba(155, 2, 14, 0.92)' : 'rgba(95, 0, 8, 0.9)';
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 55, cy + Math.sin(a) * 55);
    ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    ctx.stroke();
  }

  // Dense realistic mist droplets around edges
  for (let i = 0; i < 85; i++) {
    const a = rand() * Math.PI * 2;
    const d = 95 + rand() * 150;
    const r = 2 + rand() * 14;
    ctx.fillStyle = rand() > 0.45 ? 'rgba(170, 5, 18, 0.92)' : 'rgba(85, 0, 8, 0.88)';
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r * 1.5, r * 0.72, a, 0, Math.PI * 2);
    ctx.fill();
  }

  // Wet glossy specular reflections on the blood pool
  ctx.fillStyle = 'rgba(255, 165, 165, 0.24)';
  ctx.beginPath();
  ctx.ellipse(cx - 28, cy - 32, 42, 16, -0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(cx + 34, cy + 20, 22, 9, 0.35, 0, Math.PI * 2);
  ctx.fill();

  return canvas;
}

function createIchorSplatterDecalHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const cx = 256, cy = 256;
  // Dark visceral arterial blood mixed with sickly bile-green alien tissue fluid
  const g = ctx.createRadialGradient(cx, cy, 14, cx, cy, 180);
  g.addColorStop(0, 'rgba(120, 0, 12, 0.96)');
  g.addColorStop(0.55, 'rgba(85, 115, 14, 0.82)');
  g.addColorStop(1, 'rgba(40, 65, 8, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const r = 100 + Math.sin(i * 4.3) * 48;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  return canvas;
}

function createSoftParticleTexture() {
  const { canvas, ctx } = makeCanvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.88)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return canvas;
}

function createAcidOrbTexture() {
  const { canvas, ctx } = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 58);
  g.addColorStop(0, '#e6ee9c');
  g.addColorStop(0.35, '#8bc34a');
  g.addColorStop(0.7, '#2e7d32');
  g.addColorStop(1, 'rgba(20, 60, 15, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.fill();
  return canvas;
}

function createGrenadeTexture() {
  const { canvas, ctx } = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 48);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.35, '#ff6d00');
  g.addColorStop(0.7, '#b71c1c');
  g.addColorStop(1, 'rgba(180,20,20,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(64, 64, 48, 0, Math.PI * 2);
  ctx.fill();
  return canvas;
}

// ================================================================================
// 512x512 HD TERRIFYING, MATURE, GROTESQUE BIO-HORROR ALIEN SPRITES (3 FRAMES)
// ================================================================================

function drawBloodyFangsHD(ctx, x0, y0, x1, y1, count, size, dir = 1) {
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const tx = x0 + (x1 - x0) * t;
    const ty = y0 + (y1 - y0) * t;
    const w = ((x1 - x0) / count) * 0.44;
    const len = size * (0.7 + (i % 3) * 0.25);

    const tg = ctx.createLinearGradient(tx, ty, tx, ty + dir * len);
    tg.addColorStop(0, '#78040e');   // bloody gum base
    tg.addColorStop(0.35, '#cfc2a3'); // stained bone ivory
    tg.addColorStop(1, '#f4ebd4');   // sharp fang tip
    ctx.fillStyle = tg;
    ctx.strokeStyle = '#1a0204';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(tx - w, ty);
    ctx.lineTo(tx + (i % 2 === 0 ? 3 : -3), ty + dir * len);
    ctx.lineTo(tx + w, ty);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

function drawHorrorEyeHD(ctx, x, y, r, glowCol, coreCol) {
  // Deep sunken necrotic eye socket
  ctx.fillStyle = '#0a0305';
  ctx.beginPath();
  ctx.ellipse(x, y, r * 1.65, r * 1.3, 0.15, 0, Math.PI * 2);
  ctx.fill();

  // Bloodshot vein ring
  ctx.strokeStyle = 'rgba(155, 8, 18, 0.85)';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Eerie bio-luminescent predatory tapetum eye reflection in the dark!
  const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r * 1.15);
  g.addColorStop(0, coreCol);
  g.addColorStop(0.5, glowCol);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r * 1.15, 0, Math.PI * 2);
  ctx.fill();

  // Razor vertical slit pupil
  ctx.fillStyle = '#040002';
  ctx.beginPath();
  ctx.ellipse(x, y, r * 0.16, r * 0.72, 0, 0, Math.PI * 2);
  ctx.fill();

  // Wet corneal specular pinpoint
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.arc(x - r * 0.28, y - r * 0.28, r * 0.2, 0, Math.PI * 2);
  ctx.fill();
}

function drawFleshHighlights(ctx, x, y, rx, ry, rot = 0) {
  // Wet glistening mucus/blood specular highlight on organic flesh
  ctx.fillStyle = 'rgba(235, 210, 200, 0.18)';
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  ctx.fill();
}

// 1. SKITTERFIEND HD: Emaciated corpse-pale & raw-flesh nightmare stalker with split blood-drenched jaws
function createSkitterHorrorHD(frame) {
  const { canvas, ctx } = makeCanvas(512, 512);
  const stride = frame === 0 ? -24 : frame === 1 ? 24 : 0;
  const lunge = frame === 2 ? -34 : 0;

  ctx.fillStyle = 'rgba(0,0,0,0.58)';
  ctx.beginPath();
  ctx.ellipse(256, 482, 128, 22, 0, 0, Math.PI * 2);
  ctx.fill();

  // Spindly exposed-bone & raw-sinew insectoid legs
  ctx.lineCap = 'round';
  const legs = [
    [194, 296, 86, 356 + stride, 52, 474],
    [318, 296, 426, 356 - stride, 460, 474],
    [206, 336, 126, 400 - stride * 0.7, 108, 484],
    [306, 336, 386, 400 + stride * 0.7, 404, 484],
  ];
  for (const [x0, y0, x1, y1, x2, y2] of legs) {
    ctx.strokeStyle = '#14080a';
    ctx.lineWidth = 26;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = '#6e4c46';
    ctx.lineWidth = 13;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    // Bloody bone blade talon
    ctx.strokeStyle = '#a80514';
    ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(x2, y2 - 28); ctx.lineTo(x2, y2 + 6); ctx.stroke();
  }

  // Long serrated bone-scythe forelimbs dripping blood
  const clawLift = frame === 2 ? -68 : Math.sin(frame * 2.2) * 26;
  ctx.strokeStyle = '#1a080b';
  ctx.lineWidth = 28;
  ctx.beginPath();
  ctx.moveTo(182, 248 + lunge); ctx.lineTo(84, 182 + clawLift); ctx.lineTo(126, 98 + clawLift);
  ctx.moveTo(330, 248 + lunge); ctx.lineTo(428, 182 - clawLift * 0.5); ctx.lineTo(386, 98 - clawLift * 0.5);
  ctx.stroke();

  ctx.strokeStyle = '#cfc2a6';
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.moveTo(84, 182 + clawLift); ctx.lineTo(126, 98 + clawLift);
  ctx.moveTo(428, 182 - clawLift * 0.5); ctx.lineTo(386, 98 - clawLift * 0.5);
  ctx.stroke();
  ctx.strokeStyle = '#b80416';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(106, 138 + clawLift); ctx.lineTo(126, 98 + clawLift);
  ctx.moveTo(406, 138 - clawLift * 0.5); ctx.lineTo(386, 98 - clawLift * 0.5);
  ctx.stroke();

  // Emaciated bruised corpse-flesh torso with ripped open blood-red ribcage
  const bg = ctx.createRadialGradient(256, 250 + lunge, 20, 256, 276 + lunge, 132);
  bg.addColorStop(0, '#8c6d63');
  bg.addColorStop(0.5, '#422528');
  bg.addColorStop(1, '#14080b');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(256, 276 + lunge, 96, 106, 0.08, 0, Math.PI * 2);
  ctx.fill();

  // Wet exposed thoracic viscera & broken protruding ribs
  ctx.fillStyle = '#5e000b';
  ctx.beginPath();
  ctx.ellipse(256, 294 + lunge, 52, 64, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#d4c6a8';
  ctx.lineWidth = 9;
  for (let i = 0; i < 5; i++) {
    const ry = 250 + i * 22 + lunge;
    ctx.beginPath();
    ctx.moveTo(192, ry); ctx.quadraticCurveTo(256, ry + 14, 320, ry);
    ctx.stroke();
  }

  // Pale grotesque asymmetrical skull-cranium with dark veins
  const hy = 154 + lunge;
  const hg = ctx.createRadialGradient(242, hy - 22, 16, 256, hy, 104);
  hg.addColorStop(0, '#bfb39f');
  hg.addColorStop(0.48, '#694e4a');
  hg.addColorStop(1, '#170a0d');
  ctx.fillStyle = hg;
  ctx.beginPath();
  ctx.moveTo(164, hy + 24);
  ctx.bezierCurveTo(142, hy - 78, 224, hy - 114, 268, hy - 94);
  ctx.bezierCurveTo(332, hy - 104, 368, hy - 44, 348, hy + 36);
  ctx.bezierCurveTo(312, hy + 94, 196, hy + 94, 164, hy + 24);
  ctx.fill();
  drawFleshHighlights(ctx, 224, hy - 54, 38, 16, -0.35);

  // Dark pulsating subcutaneous veins
  ctx.strokeStyle = 'rgba(40, 4, 10, 0.72)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(205, hy - 75); ctx.lineTo(228, hy - 32); ctx.lineTo(212, hy - 14);
  ctx.moveTo(306, hy - 68); ctx.lineTo(286, hy - 26); ctx.lineTo(318, hy - 8);
  ctx.stroke();

  // 5 asymmetrical eerie bloodshot eyes glowing in the flashlight beam!
  drawHorrorEyeHD(ctx, 204, hy - 16, 17, '#e53935', '#fff8e1');
  drawHorrorEyeHD(ctx, 304, hy - 12, 19, '#e53935', '#fff8e1');
  drawHorrorEyeHD(ctx, 252, hy - 36, 13, '#ffb300', '#ffffff');
  drawHorrorEyeHD(ctx, 226, hy + 6, 9, '#d50000', '#ffea00');
  drawHorrorEyeHD(ctx, 284, hy + 8, 9, '#d50000', '#ffea00');

  // Split bloody screaming mandible jaw
  const jawOpen = frame === 2 ? 46 : 24;
  ctx.fillStyle = '#1f0004';
  ctx.beginPath();
  ctx.ellipse(256, hy + 48, 70, 28 + jawOpen * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#75000d';
  ctx.lineWidth = 7;
  ctx.stroke();

  drawBloodyFangsHD(ctx, 190, hy + 28, 322, hy + 28, 8, 28, 1);
  drawBloodyFangsHD(ctx, 194, hy + 64 + jawOpen * 0.4, 318, hy + 64 + jawOpen * 0.4, 7, 25, -1);

  // Thick glistening blood/saliva strands dripping from fangs
  ctx.strokeStyle = 'rgba(175, 4, 18, 0.9)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(224, hy + 52); ctx.lineTo(220, hy + 118);
  ctx.moveTo(286, hy + 56); ctx.lineTo(292, hy + 128);
  ctx.stroke();

  return canvas;
}

// 2. GORE-MAULER HD: Hulking butchered-flesh abomination with circular lamprey maw & protruding bone spikes
function createMaulerHorrorHD(frame) {
  const { canvas, ctx } = makeCanvas(512, 512);
  const stomp = frame === 0 ? -14 : frame === 1 ? 14 : -24;

  ctx.fillStyle = 'rgba(0,0,0,0.62)';
  ctx.beginPath();
  ctx.ellipse(256, 484, 164, 26, 0, 0, Math.PI * 2);
  ctx.fill();

  // Heavy muscular legs
  ctx.fillStyle = '#291216';
  ctx.fillRect(142, 356 + stomp * 0.4, 76, 128);
  ctx.fillRect(294, 356 - stomp * 0.4, 76, 128);
  ctx.fillStyle = '#5c1820';
  ctx.fillRect(154, 368 + stomp * 0.4, 48, 108);
  ctx.fillRect(306, 368 - stomp * 0.4, 48, 108);

  // Massive skinned-flesh & mottled-gray hulk torso
  const bg = ctx.createRadialGradient(256, 232, 36, 256, 264, 192);
  bg.addColorStop(0, '#963438');
  bg.addColorStop(0.52, '#4f161c');
  bg.addColorStop(1, '#140608');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(256, 264 + stomp * 0.3, 152, 156, 0, 0, Math.PI * 2);
  ctx.fill();
  drawFleshHighlights(ctx, 210, 196, 62, 28, -0.3);

  // Mutated giant bone-cleaver left arm
  const swing = frame === 2 ? -84 : stomp * 1.1;
  ctx.fillStyle = '#3d1218';
  ctx.beginPath();
  ctx.ellipse(90, 268 + swing, 54, 114, 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#dbd0b4';
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(52, 214 + i * 36 + swing);
    ctx.lineTo(14, 198 + i * 36 + swing);
    ctx.lineTo(56, 240 + i * 36 + swing);
    ctx.fill();
  }

  // Right mangled claw arm
  ctx.fillStyle = '#47151c';
  ctx.beginPath();
  ctx.ellipse(422, 280 - swing * 0.4, 48, 100, -0.25, 0, Math.PI * 2);
  ctx.fill();

  // Infected pale-yellow abscess boils across hunched shoulders
  for (const [px, py, pr] of [[156, 172, 20], [352, 184, 24], [332, 308, 16], [172, 324, 18]]) {
    ctx.fillStyle = '#1c0508';
    ctx.beginPath(); ctx.arc(px, py, pr + 6, 0, Math.PI * 2); ctx.fill();
    const pg = ctx.createRadialGradient(px - 4, py - 4, 2, px, py, pr);
    pg.addColorStop(0, '#e8e09e');
    pg.addColorStop(0.6, '#8c8a2a');
    pg.addColorStop(1, '#3d1216');
    ctx.fillStyle = pg;
    ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.fill();
  }

  // Ripped open chest cavity & jagged bone ribs
  ctx.fillStyle = '#2b0006';
  ctx.beginPath();
  ctx.ellipse(256, 308, 84, 68, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#dfd3b6';
  ctx.lineWidth = 12;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(172, 272 + i * 24); ctx.lineTo(232, 280 + i * 24);
    ctx.moveTo(340, 272 + i * 24); ctx.lineTo(280, 280 + i * 24);
    ctx.stroke();
  }

  // Sunken bruised head with massive circular razor-tooth lamprey maw!
  const hy = 148 + stomp * 0.3;
  ctx.fillStyle = '#3b151a';
  ctx.beginPath();
  ctx.ellipse(256, hy, 96, 84, 0, 0, Math.PI * 2);
  ctx.fill();

  const mr = frame === 2 ? 64 : 50;
  ctx.fillStyle = '#120003';
  ctx.beginPath();
  ctx.arc(256, hy + 28, mr, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#9e0414';
  ctx.lineWidth = 8;
  ctx.stroke();

  // Concentric ring of bloody inward-pointing fangs
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const ox = 256 + Math.cos(a) * mr;
    const oy = hy + 28 + Math.sin(a) * mr;
    const ix = 256 + Math.cos(a) * (mr - 28);
    const iy = hy + 28 + Math.sin(a) * (mr - 28);
    const px = -Math.sin(a) * 8;
    const py = Math.cos(a) * 8;
    ctx.fillStyle = i % 2 === 0 ? '#e5d9bc' : '#c9b496';
    ctx.beginPath();
    ctx.moveTo(ox + px, oy + py); ctx.lineTo(ix, iy); ctx.lineTo(ox - px, oy - py);
    ctx.closePath();
    ctx.fill();
  }

  drawHorrorEyeHD(ctx, 204, hy - 28, 15, '#ff6d00', '#fffde7');
  drawHorrorEyeHD(ctx, 304, hy - 32, 18, '#d50000', '#fff59d');
  drawHorrorEyeHD(ctx, 264, hy - 44, 11, '#ff3d00', '#ffffff');

  return canvas;
}

// 3. BILE-SPITTER HD: Floating decayed tentacle-horror with translucent sickly bile sac & lipless skull
function createSpitterHorrorHD(frame) {
  const { canvas, ctx } = makeCanvas(512, 512);
  const hover = Math.sin(frame * 2.1) * 18;

  // Writhing dark wet necrotic tentacles
  for (let i = 0; i < 7; i++) {
    const tx = 136 + i * 40;
    const sway = Math.sin(frame * 2.4 + i) * 32;
    ctx.strokeStyle = i % 2 === 0 ? '#21141c' : '#1b2b14';
    ctx.lineWidth = 22;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(tx, 304 + hover);
    ctx.quadraticCurveTo(tx + sway, 396, tx - sway * 0.6, 482);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(135, 195, 45, 0.55)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(tx, 318 + hover);
    ctx.quadraticCurveTo(tx + sway, 396, tx - sway * 0.6, 474);
    ctx.stroke();
  }

  // Swollen sickly translucent bio-acid lung sac
  const sac = ctx.createRadialGradient(256, 276 + hover, 16, 256, 276 + hover, 112);
  sac.addColorStop(0, '#dce775');
  sac.addColorStop(0.42, '#689f38');
  sac.addColorStop(0.82, '#1b3812');
  sac.addColorStop(1, '#0e0c12');
  ctx.fillStyle = sac;
  ctx.beginPath();
  ctx.ellipse(256, 276 + hover, 108, 96, 0, 0, Math.PI * 2);
  ctx.fill();
  drawFleshHighlights(ctx, 224, 240 + hover, 48, 22, -0.4);

  // Dark veins stretched across glowing acid sac
  ctx.strokeStyle = '#1a0a10';
  ctx.lineWidth = 10;
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo(256 + i * 36, 188 + hover);
    ctx.quadraticCurveTo(256 + i * 56, 276 + hover, 256 + i * 30, 364 + hover);
    ctx.stroke();
  }

  // Melted pale corpse skull
  const hy = 132 + hover;
  const sg = ctx.createRadialGradient(256, hy - 16, 16, 256, hy, 96);
  sg.addColorStop(0, '#c8cbb8');
  sg.addColorStop(0.58, '#545848');
  sg.addColorStop(1, '#121016');
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.ellipse(256, hy, 84, 92, 0, 0, Math.PI * 2);
  ctx.fill();

  drawHorrorEyeHD(ctx, 216, hy - 12, 22, '#9ccc65', '#ffffff');
  drawHorrorEyeHD(ctx, 296, hy - 12, 22, '#9ccc65', '#ffffff');

  // Lipless gaping acid maw
  ctx.fillStyle = frame === 2 ? '#9ccc65' : '#121c08';
  ctx.beginPath();
  ctx.ellipse(256, hy + 44, 64, frame === 2 ? 40 : 26, 0, 0, Math.PI * 2);
  ctx.fill();
  drawBloodyFangsHD(ctx, 194, hy + 24, 318, hy + 24, 8, 24, 1);
  drawBloodyFangsHD(ctx, 198, hy + 64, 314, hy + 64, 7, 22, -1);

  return canvas;
}

// 4. APEX XENO-TYRANT HD (BOSS): Towering 4-armed biomechanical demon nightmare with furnace chest-maw
function createTyrantHorrorHD(frame) {
  const { canvas, ctx } = makeCanvas(512, 512);
  const pulse = frame === 2 ? -20 : frame === 1 ? 12 : 0;

  ctx.fillStyle = 'rgba(0,0,0,0.68)';
  ctx.beginPath();
  ctx.ellipse(256, 488, 192, 28, 0, 0, Math.PI * 2);
  ctx.fill();

  // 4 huge serrated blood-soaked scythe limbs
  const armW = frame === 2 ? -48 : 16;
  ctx.lineCap = 'round';
  const arms = [
    [164, 228, 48, 124 + armW, 24, 34],
    [348, 228, 464, 124 + armW, 488, 34],
    [164, 284, 42, 296 - armW * 0.5, 28, 398],
    [348, 284, 470, 296 - armW * 0.5, 484, 398],
  ];
  for (const [x0, y0, x1, y1, x2, y2] of arms) {
    ctx.strokeStyle = '#140508';
    ctx.lineWidth = 34;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = '#c40018';
    ctx.lineWidth = 11;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }

  // Thick armored bone legs
  ctx.fillStyle = '#1e080d';
  ctx.fillRect(164, 364, 68, 124);
  ctx.fillRect(280, 364, 68, 124);

  // Colossal muscular tyrant torso
  const bg = ctx.createRadialGradient(256, 260 + pulse, 32, 256, 272 + pulse, 168);
  bg.addColorStop(0, '#a31515');
  bg.addColorStop(0.4, '#4d0a12');
  bg.addColorStop(0.8, '#1f060a');
  bg.addColorStop(1, '#090204');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(256, 272 + pulse, 132, 144, 0, 0, Math.PI * 2);
  ctx.fill();

  // Blazing hellish chest maw full of bloody fangs!
  ctx.fillStyle = '#e65100';
  ctx.beginPath();
  ctx.ellipse(256, 292 + pulse, 76, 56, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffe082';
  ctx.beginPath();
  ctx.ellipse(256, 292 + pulse, 42, 26, 0, 0, Math.PI * 2);
  ctx.fill();
  drawBloodyFangsHD(ctx, 186, 264 + pulse, 326, 264 + pulse, 8, 28, 1);
  drawBloodyFangsHD(ctx, 186, 320 + pulse, 326, 320 + pulse, 8, 28, -1);

  // Twin massive curved bone demon horns
  ctx.strokeStyle = '#d8ccb0';
  ctx.lineWidth = 26;
  ctx.beginPath();
  ctx.moveTo(192, 112 + pulse); ctx.quadraticCurveTo(112, 72 + pulse, 128, 12);
  ctx.moveTo(320, 112 + pulse); ctx.quadraticCurveTo(400, 72 + pulse, 384, 12);
  ctx.stroke();

  // Armored tyrant skull with 6 burning predatory eyes
  ctx.fillStyle = '#1f070b';
  ctx.beginPath();
  ctx.ellipse(256, 132 + pulse, 88, 76, 0, 0, Math.PI * 2);
  ctx.fill();
  drawFleshHighlights(ctx, 224, 96 + pulse, 34, 14, -0.3);

  drawHorrorEyeHD(ctx, 200, 112 + pulse, 17, '#ff6d00', '#ffffff');
  drawHorrorEyeHD(ctx, 312, 112 + pulse, 17, '#ff6d00', '#ffffff');
  drawHorrorEyeHD(ctx, 228, 96 + pulse, 13, '#d50000', '#ffea00');
  drawHorrorEyeHD(ctx, 284, 96 + pulse, 13, '#d50000', '#ffea00');
  drawHorrorEyeHD(ctx, 256, 84 + pulse, 11, '#ffab00', '#ffffff');
  drawHorrorEyeHD(ctx, 256, 124 + pulse, 10, '#ff1744', '#ffffff');

  ctx.fillStyle = '#170004';
  ctx.beginPath();
  ctx.ellipse(256, 168 + pulse, 60, frame === 2 ? 36 : 22, 0, 0, Math.PI * 2);
  ctx.fill();
  drawBloodyFangsHD(ctx, 202, 152 + pulse, 310, 152 + pulse, 7, 22, 1);

  return canvas;
}

// TACTICAL BLACKSITE MARINE (for multiplayer teammates!)
function createTacticalMarineHD(frame) {
  const { canvas, ctx } = makeCanvas(512, 512);
  const step = frame === 0 ? -12 : 12;

  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.beginPath();
  ctx.ellipse(256, 480, 88, 20, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#1f262e';
  ctx.fillRect(192, 324 + step * 0.5, 48, 156);
  ctx.fillRect(272, 324 - step * 0.5, 48, 156);

  ctx.fillStyle = '#29323d';
  ctx.beginPath();
  ctx.roundRect(168, 172, 176, 168, 24);
  ctx.fill();
  ctx.strokeStyle = '#546e7a';
  ctx.lineWidth = 6;
  ctx.stroke();

  // Tactical rifle across chest
  ctx.fillStyle = '#12161c';
  ctx.fillRect(184, 252, 196, 32);
  ctx.fillStyle = '#ff6d00';
  ctx.fillRect(228, 258, 42, 8);

  // Dark ballistic helmet + cold tactical NVG visor
  ctx.fillStyle = '#37474f';
  ctx.beginPath();
  ctx.arc(256, 112, 56, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#26c6da';
  ctx.beginPath();
  ctx.roundRect(210, 94, 92, 34, 10);
  ctx.fill();

  return canvas;
}

// 512x512 GLOWING GOLDEN MAX AMMO POWER-UP CRATE (CoD Zombies style!)
function createMaxAmmoCrateHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const cx = 256, cy = 256;

  // Radiant golden-amber halo visible through dark horror fog!
  const glow = ctx.createRadialGradient(cx, cy, 24, cx, cy, 236);
  glow.addColorStop(0, 'rgba(255, 245, 170, 0.95)');
  glow.addColorStop(0.35, 'rgba(255, 193, 7, 0.65)');
  glow.addColorStop(0.7, 'rgba(255, 111, 0, 0.25)');
  glow.addColorStop(1, 'rgba(255, 111, 0, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, 236, 0, Math.PI * 2);
  ctx.fill();

  // Heavy military steel ammo box body
  const boxGrad = ctx.createLinearGradient(110, 140, 400, 380);
  boxGrad.addColorStop(0, '#5a4d24');
  boxGrad.addColorStop(0.5, '#3b3317');
  boxGrad.addColorStop(1, '#1f1b0d');
  ctx.fillStyle = boxGrad;
  ctx.strokeStyle = '#ffd54f';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.roundRect(112, 152, 288, 208, 18);
  ctx.fill();
  ctx.stroke();

  // Top carry handle & steel latch clasps
  ctx.strokeStyle = '#ffe082';
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.roundRect(202, 108, 108, 44, 12);
  ctx.stroke();
  ctx.fillStyle = '#ffca28';
  ctx.fillRect(156, 152, 26, 208);
  ctx.fillRect(330, 152, 26, 208);

  // Three gleaming brass bullets emblem in center
  for (let i = -1; i <= 1; i++) {
    const bx = cx + i * 38;
    ctx.fillStyle = '#ffd54f';
    ctx.fillRect(bx - 11, 224, 22, 76);
    ctx.fillStyle = '#ff8f00';
    ctx.beginPath();
    ctx.moveTo(bx - 11, 224);
    ctx.quadraticCurveTo(bx, 182, bx + 11, 224);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff9c4';
    ctx.fillRect(bx - 5, 228, 5, 66);
  }

  // Crisp glowing label
  ctx.fillStyle = '#fff8e1';
  ctx.font = '900 36px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('MAX AMMO', cx, 342);

  return canvas;
}

