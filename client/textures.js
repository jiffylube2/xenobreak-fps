// 512x512 1930s Rubber-Hose / Cuphead Fleischer-Studios Procedural Textures & Sprites
// Hand-inked thick outlines, warm watercolor paper washes, pie-cut cartoon eyes, white gloves,
// vintage carnival/theater architecture, and comic ink splatters — zero external image URLs.

const INK = '#1a120b';
const CREAM = '#f6ebd2';
const PARCHMENT = '#ead9b7';
const CRIMSON = '#d62828';
const GOLD = '#f4b942';
const TEAL = '#3b8ea5';
const SAGE = '#6ca156';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { canvas: c, ctx: c.getContext('2d') };
}

// Warm 1930s hand-painted watercolor paper grain & soft pigment mottling
function applyWatercolorGrain(ctx, w, h, seed = 1, alpha = 0.065) {
  let s = seed * 9301 + 49297;
  const rand = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };

  // Soft watercolor pigment blossoms
  for (let i = 0; i < 18; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = 35 + rand() * 95;
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    const warm = rand() > 0.45;
    g.addColorStop(0, warm ? `rgba(248, 232, 194, ${alpha * 1.35})` : `rgba(88, 56, 30, ${alpha * 1.25})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine cellulose paper fiber speckles
  for (let i = 0; i < 520; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = 1 + rand() * 3.5;
    ctx.fillStyle = rand() > 0.5 ? `rgba(52, 34, 18, ${alpha * 0.9})` : `rgba(255, 246, 224, ${alpha * 0.75})`;
    ctx.fillRect(x, y, r, r);
  }
}

// Classic 1930s pie-cut cartoon eye (white oval, thick ink outline, black pupil with pie wedge)
function drawPieCutEye(ctx, x, y, rx, ry, lookX = 0, lookY = 0, angryTilt = 0) {
  ctx.save();
  ctx.translate(x, y);
  // White sclera with thick ink border
  ctx.fillStyle = '#fffaf0';
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(4, rx * 0.24);
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Pie-cut black pupil
  const px = lookX * rx * 0.28;
  const py = lookY * ry * 0.25;
  const prx = rx * 0.46;
  const pry = ry * 0.52;
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.ellipse(px, py, prx, pry, 0, 0.22, Math.PI * 1.72);
  ctx.closePath();
  ctx.fill();

  // Optional mischievous/angry cartoon eyelid brow
  if (Math.abs(angryTilt) > 0.01) {
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(5, rx * 0.28);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-rx * 1.15, -ry * 0.85 - angryTilt * ry * 0.55);
    ctx.lineTo(rx * 1.15, -ry * 0.85 + angryTilt * ry * 0.55);
    ctx.stroke();
  }
  ctx.restore();
}

// Classic 1930s white rubber-hose cartoon glove with 3 signature black darts
function drawCartoonGlove(ctx, x, y, scale = 1, rot = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(scale, scale);

  ctx.fillStyle = '#fff9eb';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 6;
  ctx.lineJoin = 'round';

  // Palm + puffy fingers
  ctx.beginPath();
  ctx.arc(0, 0, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Thumb + 3 stubby fingers
  for (const [fx, fy, fr] of [[-22, -12, 12], [-10, -24, 12], [8, -25, 12], [22, -14, 11]]) {
    ctx.beginPath();
    ctx.arc(fx, fy, fr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Re-fill palm center so inner seams blend cleanly
  ctx.beginPath();
  ctx.arc(0, -2, 22, 0, Math.PI * 2);
  ctx.fill();

  // Cuff band
  ctx.fillStyle = '#fff9eb';
  ctx.beginPath();
  ctx.roundRect(-22, 14, 44, 14, 6);
  ctx.fill();
  ctx.stroke();

  // 3 classic Fleischer/Disney glove darts
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.5;
  ctx.lineCap = 'round';
  for (const dx of [-9, 0, 9]) {
    ctx.beginPath();
    ctx.moveTo(dx, -6);
    ctx.lineTo(dx * 0.85, 8);
    ctx.stroke();
  }
  ctx.restore();
}

// Classic 1930s grinning cartoon mouth with blocky inked piano-key teeth
function drawCartoonGrin(ctx, cx, cy, rx, ry, open = true) {
  ctx.save();
  ctx.fillStyle = open ? '#2d0c0e' : '#fffaf0';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (open) {
    // Pink cartoon tongue
    ctx.fillStyle = '#e86f68';
    ctx.beginPath();
    ctx.ellipse(cx, cy + ry * 0.52, rx * 0.58, ry * 0.44, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.stroke();

    // Top cartoon teeth band
    ctx.fillStyle = '#fffaf0';
    ctx.beginPath();
    ctx.rect(cx - rx * 0.82, cy - ry * 0.88, rx * 1.64, ry * 0.56);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.stroke();

    // Vertical tooth dividers
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(cx + i * (rx * 0.3), cy - ry * 0.88);
      ctx.lineTo(cx + i * (rx * 0.3), cy - ry * 0.32);
      ctx.stroke();
    }
  }
  ctx.restore();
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
    // 512x512 1930s Rubber-Hose Cartoon Monsters & Hero (3 animated frames each!)
    alien_skitter: [0, 1, 2].map((f) => createSkitterHorrorHD(f)),
    alien_mauler: [0, 1, 2].map((f) => createMaulerHorrorHD(f)),
    alien_spitter: [0, 1, 2].map((f) => createSpitterHorrorHD(f)),
    alien_tyrant: [0, 1, 2].map((f) => createTyrantHorrorHD(f)),
    alien_crawler: [0, 1, 2].map((f) => createCrawlerBugHD(f)),
    alien_wasp: [0, 1, 2].map((f) => createWaspBugHD(f)),
    human_marine: [0, 1].map((f) => createTacticalMarineHD(f)),
  };
}

// 1930s Inkwell Studio / Vintage Carnival Plaster, Brick & Scalloped Awning Wall
function createFacilityWallHD() {
  const { canvas, ctx } = makeCanvas(512, 512);

  // Warm sunlit cream plaster upper wall
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#f5e6c4');
  g.addColorStop(0.55, '#ead4a6');
  g.addColorStop(1, '#d8bc89');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);

  // Vintage 1930s scalloped red-and-cream carnival awning trim at top
  const stripeW = 64;
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 === 0 ? CRIMSON : CREAM;
    ctx.fillRect(i * stripeW, 0, stripeW, 74);
    ctx.beginPath();
    ctx.arc(i * stripeW + stripeW * 0.5, 74, stripeW * 0.5, 0, Math.PI);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(i * stripeW, 0);
    ctx.lineTo(i * stripeW, 74);
    ctx.arc(i * stripeW + stripeW * 0.5, 74, stripeW * 0.5, Math.PI, 0, true);
    ctx.stroke();
  }

  // Hand-inked terracotta brick wainscot lower half
  const brickTop = 304;
  ctx.fillStyle = '#c86045';
  ctx.fillRect(0, brickTop, 512, 512 - brickTop);

  const brickH = 42;
  const brickW = 86;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  for (let row = 0; row < 5; row++) {
    const y = brickTop + row * brickH;
    const offset = (row % 2) * (brickW * 0.5);
    for (let x = -brickW; x < 512 + brickW; x += brickW) {
      const bx = x + offset;
      const tone = ((row * 5 + Math.floor(x / brickW) * 3) % 3);
      ctx.fillStyle = tone === 0 ? '#cc6649' : tone === 1 ? '#b8533b' : '#d67858';
      ctx.fillRect(bx, y, brickW, brickH);
      ctx.strokeRect(bx, y, brickW, brickH);
    }
  }

  // Warm mahogany wood molding divider rail
  ctx.fillStyle = '#734424';
  ctx.fillRect(0, 276, 512, 32);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 6;
  ctx.strokeRect(-4, 276, 520, 32);

  // Vintage framed 1930s theater poster in center
  ctx.fillStyle = '#fff5dc';
  ctx.fillRect(58, 122, 396, 134);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 7;
  ctx.strokeRect(58, 122, 396, 134);
  ctx.strokeStyle = CRIMSON;
  ctx.lineWidth = 4;
  ctx.strokeRect(68, 132, 376, 114);

  ctx.fillStyle = INK;
  ctx.font = '900 34px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('INKWELL ARENA', 256, 182);
  ctx.fillStyle = CRIMSON;
  ctx.font = '900 22px Georgia, serif';
  ctx.fillText('★ REEL 9 — GOOD DAY FOR A SWELL BATTLE! ★', 256, 224);

  // Hand-inked wall border seams
  ctx.strokeStyle = INK;
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 504, 504);

  applyWatercolorGrain(ctx, 512, 512, 7, 0.07);
  return canvas;
}

// Sunlit 1930s Cartoon Checkerboard & Terrazzo Stage Floor
function createWetConcreteFloorHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.fillStyle = PARCHMENT;
  ctx.fillRect(0, 0, 512, 512);

  const tile = 128;
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const dark = (x + y) % 2 === 0;
      ctx.fillStyle = dark ? '#d9c398' : '#f2e3be';
      ctx.fillRect(x * tile, y * tile, tile, tile);

      // Subtle inner vintage diamond accent
      ctx.fillStyle = dark ? 'rgba(59, 142, 165, 0.16)' : 'rgba(214, 40, 40, 0.10)';
      ctx.beginPath();
      ctx.moveTo(x * tile + 64, y * tile + 20);
      ctx.lineTo(x * tile + 108, y * tile + 64);
      ctx.lineTo(x * tile + 64, y * tile + 108);
      ctx.lineTo(x * tile + 20, y * tile + 64);
      ctx.closePath();
      ctx.fill();

      // Thick hand-inked tile grout
      ctx.strokeStyle = 'rgba(26, 18, 11, 0.72)';
      ctx.lineWidth = 4;
      ctx.strokeRect(x * tile + 2, y * tile + 2, tile - 4, tile - 4);
    }
  }

  // Outer frame border ink line
  ctx.strokeStyle = INK;
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 506, 506);

  applyWatercolorGrain(ctx, 512, 512, 19, 0.07);
  return canvas;
}

// Vintage Cartoon Wooden ACME / Circus Supply Crate
function createMilitaryBarricadeHD() {
  const { canvas, ctx } = makeCanvas(512, 512);

  // Warm honey-oak wood planks
  ctx.fillStyle = '#c98a4b';
  ctx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 64) {
    ctx.fillStyle = (y / 64) % 2 === 0 ? '#cf9252' : '#bc7c3e';
    ctx.fillRect(0, y, 512, 64);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, y); ctx.lineTo(512, y);
    ctx.stroke();
  }

  // Diagonal wooden cross-braces
  ctx.strokeStyle = INK;
  ctx.lineWidth = 54;
  ctx.beginPath();
  ctx.moveTo(42, 42); ctx.lineTo(470, 470);
  ctx.moveTo(470, 42); ctx.lineTo(42, 470);
  ctx.stroke();

  ctx.strokeStyle = '#d9a15b';
  ctx.lineWidth = 40;
  ctx.beginPath();
  ctx.moveTo(42, 42); ctx.lineTo(470, 470);
  ctx.moveTo(470, 42); ctx.lineTo(42, 470);
  ctx.stroke();

  // Outer heavy wooden frame
  ctx.strokeStyle = '#9e622b';
  ctx.lineWidth = 44;
  ctx.strokeRect(22, 22, 468, 468);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 504, 504);
  ctx.strokeRect(44, 44, 424, 424);

  // Center cream stencil plaque
  ctx.fillStyle = CREAM;
  ctx.fillRect(114, 154, 284, 204);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 8;
  ctx.strokeRect(114, 154, 284, 204);

  ctx.fillStyle = CRIMSON;
  ctx.font = '900 54px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('A.C.M.E.', 256, 236);
  ctx.fillStyle = INK;
  ctx.font = '900 30px Georgia, serif';
  ctx.fillText('INKWELL CO.', 256, 294);
  ctx.font = 'bold 20px Georgia, serif';
  ctx.fillText('★ HANDLE WITH CARE ★', 256, 334);

  // Cartoon ink nail heads in corners
  for (const [nx, ny] of [[24, 24], [488, 24], [24, 488], [488, 488]]) {
    ctx.fillStyle = '#5c4b3c';
    ctx.beginPath(); ctx.arc(nx, ny, 10, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 4; ctx.stroke();
  }

  applyWatercolorGrain(ctx, 512, 512, 31, 0.065);
  return canvas;
}

// 1930s Striped Carnival / Art-Deco Theater Pillar
function createContainmentPillarHD() {
  const { canvas, ctx } = makeCanvas(512, 512);

  // Bold vertical candy-striped carnival column (cream, crimson, dusty teal)
  const stripes = [CREAM, CRIMSON, CREAM, TEAL, CREAM, CRIMSON, CREAM, GOLD];
  const sw = 512 / stripes.length;
  for (let i = 0; i < stripes.length; i++) {
    ctx.fillStyle = stripes[i];
    ctx.fillRect(i * sw, 0, sw, 512);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(i * sw, 0); ctx.lineTo(i * sw, 512);
    ctx.stroke();
  }

  // Golden Art-Deco brass rings
  for (const y of [0, 124, 360, 480]) {
    ctx.fillStyle = GOLD;
    ctx.fillRect(0, y, 512, 32);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 6;
    ctx.strokeRect(-4, y, 520, 32);
  }

  applyWatercolorGrain(ctx, 512, 512, 43, 0.065);
  return canvas;
}

// Warm Varnished Wood Stage Platform Deck
function createSteelGratePlatformHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.fillStyle = '#b57b42';
  ctx.fillRect(0, 0, 512, 512);

  // Hand-inked theater stage floorboards
  for (let y = 0; y < 512; y += 64) {
    ctx.fillStyle = (y / 64) % 2 === 0 ? '#be8449' : '#a96f38';
    ctx.fillRect(0, y, 512, 64);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(0, y); ctx.lineTo(512, y);
    ctx.stroke();

    // Plank seam joints
    const jx = ((y * 3) % 320) + 96;
    ctx.beginPath();
    ctx.moveTo(jx, y); ctx.lineTo(jx, y + 64);
    ctx.stroke();
  }

  // Decorative brass trim border
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 18;
  ctx.strokeRect(12, 12, 488, 488);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 7;
  ctx.strokeRect(4, 4, 504, 504);
  ctx.strokeRect(22, 22, 468, 468);

  applyWatercolorGrain(ctx, 512, 512, 51, 0.065);
  return canvas;
}

// Vintage Carnival Striped Wooden Ramp with Bold Ink Chevrons
function createIndustrialRampHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.fillStyle = '#e5cfa3';
  ctx.fillRect(0, 0, 512, 512);

  // Crimson & cream directional arrows
  for (let x = 28; x < 512; x += 110) {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 34;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, 54); ctx.lineTo(x + 52, 256); ctx.lineTo(x, 458);
    ctx.stroke();

    ctx.strokeStyle = CRIMSON;
    ctx.lineWidth = 20;
    ctx.beginPath();
    ctx.moveTo(x, 54); ctx.lineTo(x + 52, 256); ctx.lineTo(x, 458);
    ctx.stroke();
  }

  // Side wooden rails
  ctx.fillStyle = GOLD;
  ctx.fillRect(0, 0, 512, 28);
  ctx.fillRect(0, 484, 512, 28);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 6;
  ctx.strokeRect(-4, 0, 520, 28);
  ctx.strokeRect(-4, 484, 520, 28);

  applyWatercolorGrain(ctx, 512, 512, 67, 0.06);
  return canvas;
}

// Porkrind's Emporium / Inkwell Armory Booth
function createBlacksiteArmoryHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.fillStyle = '#8b5228';
  ctx.fillRect(0, 0, 512, 512);

  // Striped carnival shop awning on top
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 === 0 ? CRIMSON : CREAM;
    ctx.fillRect(i * 64, 0, 64, 86);
    ctx.beginPath();
    ctx.arc(i * 64 + 32, 86, 32, 0, Math.PI);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5;
    ctx.stroke();
  }

  // Cream signboard
  ctx.fillStyle = CREAM;
  ctx.fillRect(36, 126, 440, 224);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 9;
  ctx.strokeRect(36, 126, 440, 224);
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 6;
  ctx.strokeRect(48, 138, 416, 200);

  ctx.fillStyle = CRIMSON;
  ctx.font = '900 44px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText("INKWELL'S", 256, 202);
  ctx.fillStyle = INK;
  ctx.font = '900 44px Georgia, serif';
  ctx.fillText('ARMORY SHOP', 256, 258);
  ctx.fillStyle = TEAL;
  ctx.font = '900 24px Georgia, serif';
  ctx.fillText('[E] / [B] CHARMS & SHOTS', 256, 316);

  // Shop counter potion bottles / charms
  const bottleCols = [CRIMSON, TEAL, GOLD, SAGE];
  for (let i = 0; i < 4; i++) {
    const bx = 92 + i * 108;
    ctx.fillStyle = bottleCols[i];
    ctx.strokeStyle = INK;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(bx, 434, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fffaf0';
    ctx.fillRect(bx - 12, 384, 24, 18);
    ctx.strokeRect(bx - 12, 384, 24, 18);
  }

  ctx.strokeStyle = INK;
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 502, 502);

  applyWatercolorGrain(ctx, 512, 512, 77, 0.05);
  return canvas;
}

// Hypnotic 1930s Cartoon Swirl Portal Vortex
function createFleshBreachRiftHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const cx = 256, cy = 256;

  // Outer golden-cream cartoon aura
  const g = ctx.createRadialGradient(cx, cy, 24, cx, cy, 244);
  g.addColorStop(0, 'rgba(255, 246, 210, 1.0)');
  g.addColorStop(0.45, 'rgba(214, 40, 40, 0.94)');
  g.addColorStop(0.82, 'rgba(26, 18, 11, 0.92)');
  g.addColorStop(1, 'rgba(26, 18, 11, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, 238, 0, Math.PI * 2);
  ctx.fill();

  // Classic 1930s cartoon hypnotic spiral
  ctx.strokeStyle = CREAM;
  ctx.lineWidth = 16;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let t = 0; t < 34; t += 0.15) {
    const r = t * 6.2;
    const x = cx + Math.cos(t) * r;
    const y = cy + Math.sin(t) * r;
    if (t === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();

  ctx.strokeStyle = INK;
  ctx.lineWidth = 7;
  ctx.beginPath();
  for (let t = 0.4; t < 33; t += 0.15) {
    const r = t * 6.2;
    const x = cx + Math.cos(t + Math.PI) * r;
    const y = cy + Math.sin(t + Math.PI) * r;
    if (t === 0.4) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();

  return canvas;
}

// 1930s Cartoon Ink & Crimson Paint Splatter Decals (with thick ink outlines & comic gloss!)
function createArterialBloodDecalHD(variant = 0) {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const cx = 256, cy = 256;
  let seed = variant === 0 ? 1337 : 7919;
  const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

  // Bold cartoon ink-outlined crimson splat blob
  ctx.fillStyle = variant === 0 ? '#2b1a14' : '#c92a2a';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 10;
  ctx.beginPath();
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const r = 105 + Math.sin(i * 3.5 + variant) * 52 + rand() * 34;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Cartoon satellite ink droplets
  for (let i = 0; i < 16; i++) {
    const a = rand() * Math.PI * 2;
    const d = 148 + rand() * 82;
    const r = 10 + rand() * 18;
    ctx.fillStyle = i % 2 === 0 ? '#2b1a14' : '#c92a2a';
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r * 1.3, r * 0.85, a, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5;
    ctx.stroke();
  }

  // White comic specular highlight crescents
  ctx.fillStyle = 'rgba(255, 250, 236, 0.72)';
  ctx.beginPath();
  ctx.ellipse(cx - 34, cy - 36, 32, 13, -0.5, 0, Math.PI * 2);
  ctx.fill();

  return canvas;
}

function createIchorSplatterDecalHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const cx = 256, cy = 256;

  ctx.fillStyle = '#7bb63c';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 10;
  ctx.beginPath();
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const r = 108 + Math.sin(i * 4.0) * 48;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = 'rgba(255, 252, 230, 0.75)';
  ctx.beginPath();
  ctx.ellipse(cx - 32, cy - 34, 28, 12, -0.4, 0, Math.PI * 2);
  ctx.fill();
  return canvas;
}

function createSoftParticleTexture() {
  const { canvas, ctx } = makeCanvas(64, 64);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = 'rgba(26, 18, 11, 0.75)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(32, 32, 24, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  return canvas;
}

// Cartoon Lobber Acid Bubble
function createAcidOrbTexture() {
  const { canvas, ctx } = makeCanvas(128, 128);
  ctx.fillStyle = '#88c940';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(64, 64, 48, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#fffde6';
  ctx.beginPath();
  ctx.ellipse(46, 44, 15, 9, -0.6, 0, Math.PI * 2);
  ctx.fill();
  return canvas;
}

// Classic 1930s Round Black Cartoon Bomb with Sizzling Spark Fuse!
function createGrenadeTexture() {
  const { canvas, ctx } = makeCanvas(128, 128);
  // Fuse
  ctx.strokeStyle = '#d4a359';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(64, 34); ctx.quadraticCurveTo(82, 12, 102, 22);
  ctx.stroke();
  // Spark star
  ctx.fillStyle = GOLD;
  ctx.strokeStyle = CRIMSON;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(104, 22, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Bomb body
  ctx.fillStyle = '#241b16';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(62, 74, 40, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Comic shine highlight
  ctx.fillStyle = CREAM;
  ctx.beginPath();
  ctx.ellipse(48, 58, 12, 6, -0.65, 0, Math.PI * 2);
  ctx.fill();
  return canvas;
}

// ================================================================================
// 512x512 1930s RUBBER-HOSE CUPHEAD-STYLE CARTOON ENEMIES & HERO (3 FRAMES EACH!)
// ================================================================================

// 1. INK-IMP (skitter): Mischievous rubber-hose cartoon imp with pie-cut eyes, white gloves & bouncy stride!
function createSkitterHorrorHD(frame) {
  const { canvas, ctx } = makeCanvas(512, 512);
  const stride = frame === 0 ? -24 : frame === 1 ? 24 : 0;
  const bounce = frame === 2 ? -28 : frame === 1 ? -10 : 6;

  // Cartoon oval floor shadow
  ctx.fillStyle = 'rgba(26, 18, 11, 0.38)';
  ctx.beginPath();
  ctx.ellipse(256, 480, 112, 20, 0, 0, Math.PI * 2);
  ctx.fill();

  // Rubber-hose bendy ink legs + oversized vintage cartoon shoes
  ctx.strokeStyle = INK;
  ctx.lineWidth = 22;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(214, 344 + bounce); ctx.quadraticCurveTo(176, 412, 162, 462 + stride * 0.4);
  ctx.moveTo(298, 344 + bounce); ctx.quadraticCurveTo(336, 412, 350, 462 - stride * 0.4);
  ctx.stroke();

  // Chunky cartoon shoes (mustard gold)
  for (const [sx, sy] of [[150, 464 + stride * 0.4], [362, 464 - stride * 0.4]]) {
    ctx.fillStyle = GOLD;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.ellipse(sx, sy, 38, 22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Rubber-hose bendy arms + white cartoon gloves!
  const armWave = frame === 2 ? -64 : frame === 1 ? 20 : -20;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 20;
  ctx.beginPath();
  ctx.moveTo(182, 266 + bounce); ctx.quadraticCurveTo(96, 250 + armWave, 96, 186 + armWave);
  ctx.moveTo(330, 266 + bounce); ctx.quadraticCurveTo(416, 250 - armWave * 0.6, 416, 186 - armWave * 0.6);
  ctx.stroke();
  drawCartoonGlove(ctx, 94, 176 + armWave, 1.15, -0.35);
  drawCartoonGlove(ctx, 418, 176 - armWave * 0.6, 1.15, 0.35);

  // Classic pear-shaped black-ink cartoon torso + crimson shorts with big buttons
  ctx.fillStyle = '#241b16';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.ellipse(256, 294 + bounce, 82, 86, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Crimson cartoon shorts
  ctx.fillStyle = CRIMSON;
  ctx.beginPath();
  ctx.ellipse(256, 336 + bounce, 78, 44, 0, 0, Math.PI);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Two cream shorts buttons
  ctx.fillStyle = CREAM;
  for (const bx of [232, 280]) {
    ctx.beginPath(); ctx.ellipse(bx, 344 + bounce, 9, 13, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }

  // Impish cartoon head with devil-imp ear tufts
  const hy = 158 + bounce;
  ctx.fillStyle = '#241b16';
  ctx.beginPath();
  ctx.moveTo(184, hy - 54); ctx.lineTo(156, hy - 122); ctx.lineTo(222, hy - 84);
  ctx.moveTo(328, hy - 54); ctx.lineTo(356, hy - 122); ctx.lineTo(290, hy - 84);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(256, hy, 96, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Cream cartoon face mask (classic 1930s Fleischer face shape)
  ctx.fillStyle = '#fff5df';
  ctx.beginPath();
  ctx.ellipse(226, hy + 8, 52, 64, -0.1, 0, Math.PI * 2);
  ctx.ellipse(286, hy + 8, 52, 64, 0.1, 0, Math.PI * 2);
  ctx.ellipse(256, hy + 38, 72, 46, 0, 0, Math.PI * 2);
  ctx.fill();

  // Big mischievous pie-cut eyes!
  drawPieCutEye(ctx, 224, hy - 14, 24, 34, 0.25, 0.1, 0.35);
  drawPieCutEye(ctx, 288, hy - 14, 24, 34, -0.25, 0.1, -0.35);

  // Red cartoon button nose
  ctx.fillStyle = CRIMSON;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.ellipse(256, hy + 16, 15, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Wide mischievous piano-key cartoon grin!
  drawCartoonGrin(ctx, 256, hy + 52, 56, frame === 2 ? 32 : 22, true);

  return canvas;
}

// 2. CIRCUS BRUTE (mauler): Barrel-chested 1930s cartoon strongman bully with striped singlet & giant gloved fists!
function createMaulerHorrorHD(frame) {
  const { canvas, ctx } = makeCanvas(512, 512);
  const stomp = frame === 0 ? -12 : frame === 1 ? 12 : -20;

  ctx.fillStyle = 'rgba(26, 18, 11, 0.42)';
  ctx.beginPath();
  ctx.ellipse(256, 484, 154, 24, 0, 0, Math.PI * 2);
  ctx.fill();

  // Short sturdy cartoon legs & big black boots
  ctx.fillStyle = '#241b16';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 9;
  ctx.fillRect(156, 374 + stomp * 0.4, 58, 92);
  ctx.strokeRect(156, 374 + stomp * 0.4, 58, 92);
  ctx.fillRect(298, 374 - stomp * 0.4, 58, 92);
  ctx.strokeRect(298, 374 - stomp * 0.4, 58, 92);

  for (const [bx, by] of [[176, 468 + stomp * 0.4], [336, 468 - stomp * 0.4]]) {
    ctx.fillStyle = '#5c341d';
    ctx.beginPath();
    ctx.ellipse(bx, by, 48, 24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Huge rubber-hose strongman arms + giant white boxing-style cartoon gloves!
  const swing = frame === 2 ? -76 : stomp * 1.1;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 36;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(132, 232); ctx.quadraticCurveTo(66, 260 + swing, 82, 316 + swing);
  ctx.moveTo(380, 232); ctx.quadraticCurveTo(446, 260 - swing * 0.5, 430, 316 - swing * 0.5);
  ctx.stroke();

  ctx.strokeStyle = '#e89d76';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(132, 232); ctx.quadraticCurveTo(66, 260 + swing, 82, 316 + swing);
  ctx.moveTo(380, 232); ctx.quadraticCurveTo(446, 260 - swing * 0.5, 430, 316 - swing * 0.5);
  ctx.stroke();

  drawCartoonGlove(ctx, 82, 324 + swing, 1.55, -0.4);
  drawCartoonGlove(ctx, 430, 324 - swing * 0.5, 1.55, 0.4);

  // Massive barrel chest in red-and-cream striped 1930s strongman singlet!
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(256, 274 + stomp * 0.3, 138, 138, 0, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = CREAM;
  ctx.fillRect(110, 130, 292, 290);
  ctx.fillStyle = CRIMSON;
  for (let y = 136; y < 420; y += 44) {
    ctx.fillRect(110, y, 292, 22);
  }
  ctx.restore();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.ellipse(256, 274 + stomp * 0.3, 138, 138, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Golden strongman belt with big buckle
  ctx.fillStyle = '#241b16';
  ctx.fillRect(126, 328 + stomp * 0.3, 260, 34);
  ctx.strokeRect(126, 328 + stomp * 0.3, 260, 34);
  ctx.fillStyle = GOLD;
  ctx.fillRect(224, 322 + stomp * 0.3, 64, 46);
  ctx.strokeRect(224, 322 + stomp * 0.3, 64, 46);

  // Gruff cartoon bulldog-bully head + handlebar mustache!
  const hy = 132 + stomp * 0.3;
  ctx.fillStyle = '#e89d76';
  ctx.beginPath();
  ctx.ellipse(256, hy, 96, 82, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Tiny vintage bowler hat perched on top!
  ctx.fillStyle = '#241b16';
  ctx.beginPath();
  ctx.ellipse(256, hy - 74, 72, 16, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(256, hy - 78, 44, Math.PI, 0);
  ctx.fill();
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(214, hy - 78); ctx.lineTo(298, hy - 78);
  ctx.stroke();

  // Angry pie-cut eyes
  drawPieCutEye(ctx, 214, hy - 14, 24, 30, 0.2, 0.15, 0.55);
  drawPieCutEye(ctx, 298, hy - 14, 24, 30, -0.2, 0.15, -0.55);

  // Giant roaring cartoon mouth
  drawCartoonGrin(ctx, 256, hy + 42, 62, frame === 2 ? 34 : 22, true);

  // Curled black handlebar mustache
  ctx.strokeStyle = INK;
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(256, hy + 18); ctx.quadraticCurveTo(210, hy + 10, 178, hy + 28);
  ctx.moveTo(256, hy + 18); ctx.quadraticCurveTo(302, hy + 10, 334, hy + 28);
  ctx.stroke();

  return canvas;
}

// 3. PHANTOM GOO-GHOST (spitter): Classic 1930s Fleischer spooky floating cartoon ghost with wavy tentacles!
function createSpitterHorrorHD(frame) {
  const { canvas, ctx } = makeCanvas(512, 512);
  const hover = Math.sin(frame * 2.1) * 18;

  // Wavy cartoon ghost tail / rubber-hose ecto-tentacles
  ctx.fillStyle = '#b4e072';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 10;
  ctx.lineJoin = 'round';

  const sway = frame === 0 ? -24 : frame === 1 ? 24 : 0;
  ctx.beginPath();
  ctx.moveTo(148, 224 + hover);
  ctx.bezierCurveTo(118, 344 + hover, 108 + sway, 434, 152 + sway, 466);
  ctx.quadraticCurveTo(186, 408, 206, 462 - sway * 0.4);
  ctx.quadraticCurveTo(256, 398, 286, 468 + sway * 0.4);
  ctx.quadraticCurveTo(324, 410, 360 - sway, 464);
  ctx.bezierCurveTo(404 - sway, 424, 394, 334 + hover, 364, 224 + hover);
  ctx.bezierCurveTo(364, 92 + hover, 148, 92 + hover, 148, 224 + hover);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Cream belly glow highlight
  ctx.fillStyle = 'rgba(255, 252, 228, 0.55)';
  ctx.beginPath();
  ctx.ellipse(234, 210 + hover, 52, 74, -0.2, 0, Math.PI * 2);
  ctx.fill();

  // Spooky bendy cartoon arms + white gloves
  ctx.strokeStyle = INK;
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.moveTo(156, 240 + hover); ctx.quadraticCurveTo(86, 226 + hover, 74, 174 + hover);
  ctx.moveTo(356, 240 + hover); ctx.quadraticCurveTo(426, 226 + hover, 438, 174 + hover);
  ctx.stroke();
  drawCartoonGlove(ctx, 72, 168 + hover, 1.05, -0.5);
  drawCartoonGlove(ctx, 440, 168 + hover, 1.05, 0.5);

  // Giant goofy pie-cut eyes!
  drawPieCutEye(ctx, 214, 174 + hover, 28, 38, 0.2, 0.1, -0.15);
  drawPieCutEye(ctx, 298, 174 + hover, 28, 38, -0.2, 0.1, 0.15);

  // Ooooh spooky mouth / acid-spit puckered grin
  drawCartoonGrin(ctx, 256, 254 + hover, frame === 2 ? 42 : 52, frame === 2 ? 42 : 26, true);

  return canvas;
}

// 4. KING DEVIL-BOSS (tyrant): Towering 1930s Cuphead-style Cartoon Devil Boss with curved horns, tuxedo bowtie & 4 gloved arms!
function createTyrantHorrorHD(frame) {
  const { canvas, ctx } = makeCanvas(512, 512);
  const pulse = frame === 2 ? -18 : frame === 1 ? 10 : 0;

  ctx.fillStyle = 'rgba(26, 18, 11, 0.45)';
  ctx.beginPath();
  ctx.ellipse(256, 488, 178, 26, 0, 0, Math.PI * 2);
  ctx.fill();

  // 4 bendy rubber-hose cartoon arms with white gloves!
  const armW = frame === 2 ? -42 : 16;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 24;
  ctx.lineCap = 'round';
  const arms = [
    [164, 228, 68, 134 + armW, 48, 72 + armW],
    [348, 228, 444, 134 + armW, 464, 72 + armW],
    [164, 294, 58, 316 - armW * 0.5, 48, 378 - armW * 0.5],
    [348, 294, 454, 316 - armW * 0.5, 464, 378 - armW * 0.5],
  ];
  for (const [x0, y0, x1, y1, x2, y2] of arms) {
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(x1, y1, x2, y2); ctx.stroke();
    drawCartoonGlove(ctx, x2, y2, 1.15, x2 < 256 ? -0.4 : 0.4);
  }

  // Legs & spats shoes
  ctx.strokeStyle = INK;
  ctx.lineWidth = 28;
  ctx.beginPath();
  ctx.moveTo(206, 372); ctx.lineTo(186, 466);
  ctx.moveTo(306, 372); ctx.lineTo(326, 466);
  ctx.stroke();
  for (const sx of [174, 338]) {
    ctx.fillStyle = CRIMSON;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 8;
    ctx.beginPath(); ctx.ellipse(sx, 470, 44, 22, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }

  // Towering dapper cartoon devil torso with crimson waistcoat & gold buttons
  ctx.fillStyle = '#241b16';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.ellipse(256, 286 + pulse, 122, 134, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Crimson casino waistcoat
  ctx.fillStyle = CRIMSON;
  ctx.beginPath();
  ctx.ellipse(256, 298 + pulse, 88, 102, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Big golden casino bowtie!
  ctx.fillStyle = GOLD;
  ctx.beginPath();
  ctx.moveTo(256, 214 + pulse);
  ctx.lineTo(202, 190 + pulse); ctx.lineTo(202, 238 + pulse); ctx.closePath();
  ctx.moveTo(256, 214 + pulse);
  ctx.lineTo(310, 190 + pulse); ctx.lineTo(310, 238 + pulse); ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath(); ctx.arc(256, 214 + pulse, 14, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

  // Curved cream cartoon devil horns!
  ctx.fillStyle = CREAM;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 9;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(256 + side * 52, 92 + pulse);
    ctx.quadraticCurveTo(256 + side * 128, 66 + pulse, 256 + side * 116, 12 + pulse);
    ctx.quadraticCurveTo(256 + side * 82, 48 + pulse, 256 + side * 34, 72 + pulse);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Menacing cartoon devil head
  const hy = 132 + pulse;
  ctx.fillStyle = '#241b16';
  ctx.beginPath();
  ctx.ellipse(256, hy, 96, 78, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Yellow-cream fierce cartoon eyes with thick ink brows
  drawPieCutEye(ctx, 212, hy - 14, 28, 36, 0.25, 0.1, 0.55);
  drawPieCutEye(ctx, 300, hy - 14, 28, 36, -0.25, 0.1, -0.55);

  // Huge evil cartoon grin
  drawCartoonGrin(ctx, 256, hy + 40, 68, frame === 2 ? 36 : 24, true);

  return canvas;
}

// 5. WIND-UP BEETLE (crawler): Zany 1930s cartoon scuttling bug with giant googly pie-cut eyes & wind-up key!
function createCrawlerBugHD(frame) {
  const { canvas, ctx } = makeCanvas(512, 512);
  const scuttle = frame === 0 ? -22 : frame === 1 ? 22 : -8;
  const leap = frame === 2 ? -48 : 0;

  ctx.fillStyle = 'rgba(26, 18, 11, 0.36)';
  ctx.beginPath();
  ctx.ellipse(256, 476, 166, 26, 0, 0, Math.PI * 2);
  ctx.fill();

  // Golden wind-up key sticking out of back!
  ctx.strokeStyle = INK;
  ctx.fillStyle = GOLD;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.roundRect(244, 152 + leap, 24, 68, 6);
  ctx.fill();
  ctx.stroke();
  for (const kx of [226, 286]) {
    ctx.beginPath();
    ctx.arc(kx, 150 + leap, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // 6 bouncy rubber-hose cartoon legs with little round feet
  ctx.strokeStyle = INK;
  ctx.lineWidth = 18;
  ctx.lineCap = 'round';
  const legs = [
    [192, 344 + leap, 102, 290 + scuttle * 0.6 + leap, 46, 444 + scuttle * 0.4],
    [320, 344 + leap, 410, 290 - scuttle * 0.6 + leap, 466, 444 - scuttle * 0.4],
    [176, 364 + leap, 84, 336 - scuttle + leap, 36, 464 - scuttle * 0.3],
    [336, 364 + leap, 428, 336 + scuttle + leap, 476, 464 + scuttle * 0.3],
    [186, 384 + leap, 114, 384 + scuttle + leap, 86, 478 + scuttle * 0.25],
    [326, 384 + leap, 398, 384 - scuttle + leap, 426, 478 - scuttle * 0.25],
  ];
  for (const [x0, y0, x1, y1, x2, y2] of legs) {
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(x1, y1, x2, y2); ctx.stroke();
    ctx.fillStyle = CRIMSON;
    ctx.beginPath(); ctx.arc(x2, y2, 14, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 6; ctx.stroke(); ctx.lineWidth = 18;
  }

  // Glossy teal & chartreuse polka-dot cartoon beetle shell!
  ctx.fillStyle = TEAL;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.ellipse(256, 326 + leap, 134, 96, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Playful yellow polka dots on shell
  ctx.fillStyle = GOLD;
  for (const [dx, dy, dr] of [[186, 296, 20], [326, 296, 20], [256, 266, 24]]) {
    ctx.beginPath(); ctx.arc(dx, dy + leap, dr, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 5; ctx.stroke();
  }

  // Big expressive googly pie-cut eyes right on front!
  drawPieCutEye(ctx, 212, 356 + leap, 30, 38, 0.25, 0.1, 0.3);
  drawPieCutEye(ctx, 300, 356 + leap, 30, 38, -0.25, 0.1, -0.3);

  // Snapping cartoon grin
  drawCartoonGrin(ctx, 256, 412 + leap, 48, frame === 2 ? 26 : 18, true);

  return canvas;
}

// 6. BUZZ-BOMBER (wasp): Classic 1930s Cuphead Rumor-Honeybottoms style cartoon angry hornet!
function createWaspBugHD(frame) {
  const { canvas, ctx } = makeCanvas(512, 512);
  const wingLift = frame === 0 ? -72 : frame === 1 ? 52 : -22;
  const bodyBob = frame === 0 ? 10 : frame === 1 ? -12 : -18;

  // Translucent cream cartoon wings with thick black ink outlines!
  const drawWing = (side, yOff, lenX, lenY, tilt) => {
    ctx.save();
    ctx.translate(256 + side * 34, 212 + bodyBob + yOff);
    ctx.rotate(side * tilt);
    ctx.fillStyle = 'rgba(255, 250, 232, 0.86)';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.ellipse(side * lenX * 0.52, -lenY * 0.18, lenX * 0.55, lenY * 0.42, side * -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };

  const mainTilt = wingLift * 0.0085;
  drawWing(-1, -4, 198, 108, mainTilt - 0.18);
  drawWing(1, -4, 198, 108, mainTilt - 0.18);

  // Plump yellow-and-black striped cartoon hornet abdomen
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(256, 326 + bodyBob, 76, 94, 0, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = GOLD;
  ctx.fillRect(170, 220 + bodyBob, 172, 210);
  ctx.fillStyle = INK;
  for (let i = 0; i < 3; i++) {
    ctx.fillRect(170, 266 + i * 44 + bodyBob, 172, 20);
  }
  ctx.restore();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.ellipse(256, 326 + bodyBob, 76, 94, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Sharp cartoon stinger
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.moveTo(238, 412 + bodyBob);
  ctx.lineTo(256, 466 + bodyBob);
  ctx.lineTo(274, 412 + bodyBob);
  ctx.closePath();
  ctx.fill();

  // Cartoon gloved fists ready to box!
  ctx.strokeStyle = INK;
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(202, 250 + bodyBob); ctx.lineTo(156, 290 + bodyBob);
  ctx.moveTo(310, 250 + bodyBob); ctx.lineTo(356, 290 + bodyBob);
  ctx.stroke();
  drawCartoonGlove(ctx, 152, 294 + bodyBob, 0.92, -0.4);
  drawCartoonGlove(ctx, 360, 294 + bodyBob, 0.92, 0.4);

  // Hornet head + curly antennae
  const hy = 166 + bodyBob;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(234, hy - 54); ctx.quadraticCurveTo(194, hy - 114, 168, hy - 90);
  ctx.moveTo(278, hy - 54); ctx.quadraticCurveTo(318, hy - 114, 344, hy - 90);
  ctx.stroke();
  ctx.fillStyle = GOLD;
  ctx.beginPath(); ctx.arc(168, hy - 90, 12, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.arc(344, hy - 90, 12, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

  ctx.fillStyle = GOLD;
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.arc(256, hy, 68, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Fierce pie-cut eyes + angry grin
  drawPieCutEye(ctx, 224, hy - 8, 22, 28, 0.25, 0.1, 0.55);
  drawPieCutEye(ctx, 288, hy - 8, 22, 28, -0.25, 0.1, -0.55);
  drawCartoonGrin(ctx, 256, hy + 34, 38, frame === 2 ? 22 : 14, true);

  return canvas;
}

// CLASSIC CUP-HEADED CARTOON HERO (for multiplayer teammates!)
function createTacticalMarineHD(frame) {
  const { canvas, ctx } = makeCanvas(512, 512);
  const step = frame === 0 ? -14 : 14;

  ctx.fillStyle = 'rgba(26, 18, 11, 0.35)';
  ctx.beginPath();
  ctx.ellipse(256, 480, 88, 18, 0, 0, Math.PI * 2);
  ctx.fill();

  // Rubber-hose legs & brown vintage shoes
  ctx.strokeStyle = INK;
  ctx.lineWidth = 22;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(222, 344); ctx.lineTo(206, 456 + step * 0.5);
  ctx.moveTo(290, 344); ctx.lineTo(306, 456 - step * 0.5);
  ctx.stroke();
  for (const [sx, sy] of [[196, 464 + step * 0.5], [316, 464 - step * 0.5]]) {
    ctx.fillStyle = '#734424';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 8;
    ctx.beginPath(); ctx.ellipse(sx, sy, 36, 20, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }

  // Torso + iconic red cartoon shorts
  ctx.fillStyle = '#241b16';
  ctx.beginPath();
  ctx.roundRect(198, 212, 116, 138, 36);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = CRIMSON;
  ctx.beginPath();
  ctx.roundRect(194, 294, 124, 62, 18);
  ctx.fill();
  ctx.stroke();

  // Bendy red-and-white striped straw!
  ctx.strokeStyle = INK;
  ctx.lineWidth = 24;
  ctx.beginPath();
  ctx.moveTo(286, 112); ctx.lineTo(304, 48); ctx.lineTo(354, 34);
  ctx.stroke();
  ctx.strokeStyle = CRIMSON;
  ctx.lineWidth = 14;
  ctx.stroke();

  // Cup head + handle!
  ctx.strokeStyle = INK;
  ctx.lineWidth = 10;
  ctx.fillStyle = '#fffaf0';
  ctx.beginPath();
  ctx.arc(178, 152, 28, Math.PI * 0.5, Math.PI * 1.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(184, 96, 144, 118, [16, 16, 56, 56]);
  ctx.fill();
  ctx.stroke();

  // Giant pie-cut eyes + red cartoon nose
  drawPieCutEye(ctx, 232, 146, 24, 34, 0.2, 0, 0);
  drawPieCutEye(ctx, 286, 146, 24, 34, 0.2, 0, 0);
  ctx.fillStyle = CRIMSON;
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.ellipse(262, 164, 13, 10, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

  // Gloved finger-gun hand
  drawCartoonGlove(ctx, 344, 276, 1.05, 0.3);

  return canvas;
}

// 512x512 VINTAGE CARTOON GOLDEN MAX AMMO TRUNK!
function createMaxAmmoCrateHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const cx = 256, cy = 256;

  // Comic starburst halo behind trunk
  ctx.fillStyle = 'rgba(244, 185, 66, 0.85)';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 7;
  ctx.beginPath();
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const r = i % 2 === 0 ? 236 : 168;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Vintage brass & crimson cartoon ammo chest
  ctx.fillStyle = CRIMSON;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.roundRect(114, 162, 284, 194, 22);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = GOLD;
  ctx.fillRect(156, 162, 30, 194);
  ctx.strokeRect(156, 162, 30, 194);
  ctx.fillRect(326, 162, 30, 194);
  ctx.strokeRect(326, 162, 30, 194);

  // Cream banner
  ctx.fillStyle = CREAM;
  ctx.beginPath();
  ctx.roundRect(136, 224, 240, 74, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = INK;
  ctx.font = '900 36px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('MAX AMMO!', cx, 274);

  return canvas;
}
