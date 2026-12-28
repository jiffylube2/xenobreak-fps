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
    // 512x512 HD multi-frame vibrant aliens + small flying & crawling alien bugs!
    alien_skitter: [0, 1, 2].map((f) => createSkitterHorrorHD(f)),
    alien_mauler: [0, 1, 2].map((f) => createMaulerHorrorHD(f)),
    alien_spitter: [0, 1, 2].map((f) => createSpitterHorrorHD(f)),
    alien_tyrant: [0, 1, 2].map((f) => createTyrantHorrorHD(f)),
    alien_crawler: [0, 1, 2].map((f) => createCrawlerBugHD(f)),
    alien_wasp: [0, 1, 2].map((f) => createWaspBugHD(f)),
    human_marine: [0, 1].map((f) => createTacticalMarineHD(f)),
  };
}

function createFacilityWallHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  // Rich deep cyber-indigo titanium bunker wall with luminous neon energy conduits
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#222f4d');
  g.addColorStop(0.45, '#19243d');
  g.addColorStop(1, '#101729');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);

  // Heavy recessed armored bulkhead plates
  ctx.strokeStyle = 'rgba(4, 8, 18, 0.8)';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, 492, 218);
  ctx.strokeRect(10, 256, 238, 244);
  ctx.strokeRect(264, 256, 238, 244);

  // Bright cyan-tinted metallic edge bevels
  ctx.strokeStyle = 'rgba(130, 225, 255, 0.34)';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(14, 14, 484, 210);
  ctx.strokeRect(14, 260, 230, 236);
  ctx.strokeRect(268, 260, 230, 236);

  // Recessed glowing reactor louver vents
  for (let y = 290; y < 405; y += 18) {
    ctx.fillStyle = '#081020';
    ctx.fillRect(42, y, 174, 10);
    ctx.fillRect(296, y, 174, 10);
    ctx.fillStyle = 'rgba(0, 235, 255, 0.32)';
    ctx.fillRect(46, y + 7, 166, 3);
    ctx.fillRect(300, y + 7, 166, 3);
  }

  // Vibrant electric amber-gold & magenta quarantine hazard stripe
  ctx.save();
  ctx.beginPath();
  ctx.rect(14, 434, 484, 34);
  ctx.clip();
  ctx.fillStyle = '#12182b';
  ctx.fillRect(14, 434, 484, 34);
  ctx.fillStyle = 'rgba(255, 195, 20, 0.85)';
  for (let x = -48; x < 560; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 468); ctx.lineTo(x + 22, 434); ctx.lineTo(x + 40, 434); ctx.lineTo(x + 18, 468);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Blazing self-illuminated neon facility conduit strips (vibrantly tinted per-wall in shader!)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.fillRect(10, 224, 492, 34);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(10, 234, 492, 14);
  ctx.fillRect(10, 12, 492, 8);
  ctx.fillRect(10, 492, 492, 8);

  // Luminous sector stencil signage
  ctx.fillStyle = 'rgba(130, 245, 255, 0.72)';
  ctx.font = 'bold 26px monospace';
  ctx.fillText('OUTPOST NEON-9 // DECK A', 34, 74);
  ctx.fillStyle = 'rgba(255, 70, 165, 0.88)';
  ctx.font = 'bold 19px monospace';
  ctx.fillText('XENO SWARM BREACH ACTIVE', 34, 108);

  // Glowing vertical energy accent bars
  ctx.fillStyle = '#e8ffff';
  ctx.fillRect(24, 134, 8, 72);
  ctx.fillRect(480, 134, 8, 72);

  // Industrial chrome bolts
  for (let x = 32; x < 490; x += 64) {
    for (const y of [28, 212, 274, 484]) {
      ctx.fillStyle = '#090e1a';
      ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(165, 230, 255, 0.55)';
      ctx.beginPath(); ctx.arc(x - 1, y - 1, 2.5, 0, Math.PI * 2); ctx.fill();
    }
  }

  applySurfaceGrime(ctx, 512, 512, 7, 0.055);
  return canvas;
}

function createWetConcreteFloorHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  // Sleek deep cobalt-navy cyber deck plates with glowing cyan & magenta circuit grid
  ctx.fillStyle = '#151f36';
  ctx.fillRect(0, 0, 512, 512);

  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const shade = ((x * 7 + y * 13) % 3) * 6;
      ctx.fillStyle = `rgb(${24 + shade}, ${35 + shade}, ${60 + shade})`;
      ctx.fillRect(x * 128 + 3, y * 128 + 3, 122, 122);
      ctx.strokeStyle = 'rgba(0, 230, 255, 0.24)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x * 128 + 4, y * 128 + 4, 120, 120);
    }
  }

  // Subtle holographic reflection sheen in center tile
  const puddle = ctx.createRadialGradient(256, 256, 12, 256, 256, 175);
  puddle.addColorStop(0, 'rgba(0, 220, 255, 0.24)');
  puddle.addColorStop(0.55, 'rgba(180, 45, 255, 0.12)');
  puddle.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = puddle;
  ctx.fillRect(0, 0, 512, 512);

  // Crisp glowing neon cyan/magenta floor power rails
  ctx.strokeStyle = 'rgba(0, 240, 255, 0.62)';
  ctx.lineWidth = 5;
  ctx.strokeRect(3, 3, 506, 506);
  ctx.strokeStyle = 'rgba(255, 60, 180, 0.34)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(256, 0); ctx.lineTo(256, 512);
  ctx.moveTo(0, 256); ctx.lineTo(512, 256);
  ctx.stroke();

  // Corner luminous deck nodes
  ctx.fillStyle = '#d8ffff';
  for (const [nx, ny] of [[10, 10], [502, 10], [10, 502], [502, 502], [256, 256]]) {
    ctx.beginPath(); ctx.arc(nx, ny, 7, 0, Math.PI * 2); ctx.fill();
  }

  applySurfaceGrime(ctx, 512, 512, 19, 0.045);
  return canvas;
}

function createMilitaryBarricadeHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  // Vibrant armored cyber-tactical barricade crate with blazing neon frame strips
  const bg = ctx.createLinearGradient(0, 0, 512, 512);
  bg.addColorStop(0, '#263454');
  bg.addColorStop(1, '#151e34');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = '#4c6694';
  ctx.lineWidth = 20;
  ctx.strokeRect(14, 14, 484, 484);

  // Bright self-illuminated neon trim along all edges (tinted vibrantly by crate color!)
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(14, 14, 484, 12);
  ctx.fillRect(14, 486, 484, 12);
  ctx.fillRect(14, 14, 10, 484);
  ctx.fillRect(488, 14, 10, 484);

  // Recessed armored cross ribs
  ctx.strokeStyle = '#0e1526';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(36, 36); ctx.lineTo(476, 476);
  ctx.moveTo(476, 36); ctx.lineTo(36, 476);
  ctx.stroke();

  ctx.fillStyle = '#141e36';
  ctx.fillRect(114, 114, 284, 284);
  ctx.strokeStyle = '#ffcf33';
  ctx.lineWidth = 10;
  ctx.strokeRect(120, 120, 272, 272);

  // Bold high-contrast tactical hazard stencil
  ctx.fillStyle = '#ffe14d';
  ctx.font = '900 38px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('CAUTION', 256, 238);
  ctx.fillStyle = '#ff3878';
  ctx.font = '900 26px monospace';
  ctx.fillText('NEON-9 LOCK', 256, 288);

  applySurfaceGrime(ctx, 512, 512, 31, 0.055);
  return canvas;
}

function createContainmentPillarHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.fillStyle = '#18243f';
  ctx.fillRect(0, 0, 512, 512);

  // Sleek anodized cobalt-steel column with blazing vertical neon plasma tubes
  const g = ctx.createLinearGradient(0, 0, 512, 0);
  g.addColorStop(0, '#10182d');
  g.addColorStop(0.25, '#2c416b');
  g.addColorStop(0.5, '#1d2d4f');
  g.addColorStop(0.75, '#2c416b');
  g.addColorStop(1, '#10182d');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);

  // Soft bloom halo + blazing white plasma tubes (tinted cyan/magenta/orange/lime in shader!)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.fillRect(66, 0, 64, 512);
  ctx.fillRect(382, 0, 64, 512);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(82, 0, 32, 512);
  ctx.fillRect(398, 0, 32, 512);

  // Center holographic energy core strip
  ctx.fillStyle = '#e8ffff';
  ctx.fillRect(246, 0, 20, 512);

  // Heavy horizontal clamping bands
  for (let y = 0; y < 512; y += 128) {
    ctx.fillStyle = '#0d1426';
    ctx.fillRect(0, y, 512, 24);
    ctx.fillStyle = 'rgba(140, 235, 255, 0.45)';
    ctx.fillRect(0, y + 24, 512, 4);
  }
  applySurfaceGrime(ctx, 512, 512, 43, 0.05);
  return canvas;
}

function createSteelGratePlatformHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.fillStyle = '#1a2744';
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 496, 496);

  // Perforated deck with glowing under-deck reactor plasma!
  for (let y = 36; y < 476; y += 36) {
    for (let x = 36; x < 476; x += 36) {
      ctx.fillStyle = '#091226';
      ctx.fillRect(x, y, 22, 22);
      ctx.fillStyle = 'rgba(0, 225, 255, 0.28)';
      ctx.fillRect(x + 4, y + 4, 14, 14);
      ctx.strokeStyle = 'rgba(130, 220, 255, 0.32)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, 22, 22);
    }
  }
  applySurfaceGrime(ctx, 512, 512, 51, 0.05);
  return canvas;
}

function createIndustrialRampHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.fillStyle = '#17233f';
  ctx.fillRect(0, 0, 512, 512);

  // Bright illuminated neon directional chevrons (vibrantly tinted by ramp color!)
  for (let x = 36; x < 512; x += 96) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.lineWidth = 26;
    ctx.beginPath();
    ctx.moveTo(x, 42); ctx.lineTo(x + 46, 256); ctx.lineTo(x, 470);
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(x, 42); ctx.lineTo(x + 46, 256); ctx.lineTo(x, 470);
    ctx.stroke();
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 512, 20);
  ctx.fillRect(0, 492, 512, 20);
  applySurfaceGrime(ctx, 512, 512, 67, 0.045);
  return canvas;
}

function createBlacksiteArmoryHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.fillStyle = '#141c33';
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = '#ffd500';
  ctx.lineWidth = 18;
  ctx.strokeRect(12, 12, 488, 488);

  // Bright holographic cyber-gold & cyan terminal display
  const g = ctx.createLinearGradient(0, 48, 0, 344);
  g.addColorStop(0, '#0c2842');
  g.addColorStop(0.5, '#131b3a');
  g.addColorStop(1, '#261038');
  ctx.fillStyle = g;
  ctx.fillRect(40, 46, 432, 296);

  ctx.strokeStyle = '#00f5ff';
  ctx.lineWidth = 5;
  ctx.strokeRect(40, 46, 432, 296);

  // Subtle holographic scanlines
  ctx.fillStyle = 'rgba(0, 245, 255, 0.08)';
  for (let y = 52; y < 336; y += 6) ctx.fillRect(42, y, 428, 2);

  ctx.fillStyle = '#00f5ff';
  ctx.font = '900 46px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('NEON-9', 256, 126);

  ctx.fillStyle = '#ffe600';
  ctx.font = '900 42px monospace';
  ctx.fillText('ARMORY', 256, 194);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 25px monospace';
  ctx.fillText('[E] / [B] WEAPONS & PERKS', 256, 274);

  // Glowing tactile arcade-cyber buttons
  const cols = ['#ff2a9d', '#00f5ff', '#ffe600', '#39ff88'];
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = cols[i];
    ctx.fillRect(68 + i * 96, 384, 68, 48);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.strokeRect(68 + i * 96, 384, 68, 48);
  }
  return canvas;
}

function createFleshBreachRiftHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const cx = 256, cy = 256;

  // Blazing electric magenta-violet-cyan alien dimension breach vortex!
  const g = ctx.createRadialGradient(cx, cy, 16, cx, cy, 244);
  g.addColorStop(0, 'rgba(255, 255, 230, 1.0)');
  g.addColorStop(0.22, 'rgba(255, 42, 165, 0.96)');
  g.addColorStop(0.52, 'rgba(138, 24, 255, 0.88)');
  g.addColorStop(0.78, 'rgba(0, 210, 255, 0.52)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, 244, 0, Math.PI * 2);
  ctx.fill();

  // Crackling plasma-energy tendrils radiating from rift
  ctx.lineCap = 'round';
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(0, 245, 255, 0.95)' : i % 3 === 1 ? 'rgba(255, 42, 157, 0.95)' : 'rgba(255, 230, 0, 0.88)';
    ctx.lineWidth = 8 + (i % 3) * 4;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 48, cy + Math.sin(a) * 48);
    ctx.quadraticCurveTo(
      cx + Math.cos(a + 0.42) * 145,
      cy + Math.sin(a + 0.42) * 145,
      cx + Math.cos(a - 0.12) * 230,
      cy + Math.sin(a - 0.12) * 230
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

  // Vivid crimson-scarlet arterial core pool
  const g = ctx.createRadialGradient(cx, cy, 12, cx, cy, 185);
  g.addColorStop(0, 'rgba(105, 0, 12, 0.98)');
  g.addColorStop(0.4, 'rgba(185, 5, 24, 0.96)');
  g.addColorStop(0.75, 'rgba(225, 12, 34, 0.86)');
  g.addColorStop(1, 'rgba(145, 0, 16, 0)');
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

  for (let i = 0; i < 24; i++) {
    const a = rand() * Math.PI * 2;
    const len = 115 + rand() * 125;
    const w = 4 + rand() * 11;
    ctx.strokeStyle = rand() > 0.4 ? 'rgba(210, 8, 28, 0.94)' : 'rgba(130, 0, 14, 0.9)';
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 55, cy + Math.sin(a) * 55);
    ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    ctx.stroke();
  }

  for (let i = 0; i < 85; i++) {
    const a = rand() * Math.PI * 2;
    const d = 95 + rand() * 150;
    const r = 2 + rand() * 14;
    ctx.fillStyle = rand() > 0.45 ? 'rgba(225, 10, 32, 0.94)' : 'rgba(125, 0, 15, 0.88)';
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r * 1.5, r * 0.72, a, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = 'rgba(255, 185, 185, 0.32)';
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
  // Vivid radioactive neon-lime & electric-cyan alien ichor splatter!
  const g = ctx.createRadialGradient(cx, cy, 14, cx, cy, 185);
  g.addColorStop(0, 'rgba(215, 255, 65, 0.98)');
  g.addColorStop(0.42, 'rgba(92, 255, 36, 0.9)');
  g.addColorStop(0.75, 'rgba(0, 210, 120, 0.72)');
  g.addColorStop(1, 'rgba(0, 140, 80, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * Math.PI * 2;
    const r = 100 + Math.sin(i * 4.3) * 52;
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
  g.addColorStop(0.45, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return canvas;
}

function createAcidOrbTexture() {
  const { canvas, ctx } = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.28, '#c6ff00');
  g.addColorStop(0.65, '#39ff14');
  g.addColorStop(1, 'rgba(0, 200, 60, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(64, 64, 60, 0, Math.PI * 2);
  ctx.fill();
  return canvas;
}

function createGrenadeTexture() {
  const { canvas, ctx } = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 52);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.32, '#ffe600');
  g.addColorStop(0.66, '#ff2a9d');
  g.addColorStop(1, 'rgba(255, 20, 120, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(64, 64, 52, 0, Math.PI * 2);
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

// 5. XENO-MITE HD (SMALL CRAWLING ALIEN BUG): Rapid 6-legged venomous arachnid-beetle with neon acid sac
function createCrawlerBugHD(frame) {
  const { canvas, ctx } = makeCanvas(512, 512);
  const scuttle = frame === 0 ? -24 : frame === 1 ? 24 : -10;
  const leap = frame === 2 ? -54 : 0;

  // Ground shadow right under crawling bug
  ctx.fillStyle = 'rgba(0, 0, 0, 0.56)';
  ctx.beginPath();
  ctx.ellipse(256, 476, 178, 28, 0, 0, Math.PI * 2);
  ctx.fill();

  // 6 rapidly scuttling jointed chitin legs (3 per side)
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const legs = [
    // Back pair
    [192, 336 + leap, 102, 274 + scuttle * 0.7 + leap, 36, 444 + scuttle * 0.4],
    [320, 336 + leap, 410, 274 - scuttle * 0.7 + leap, 476, 444 - scuttle * 0.4],
    // Middle pair
    [176, 356 + leap, 78, 326 - scuttle + leap, 28, 466 - scuttle * 0.3],
    [336, 356 + leap, 434, 326 + scuttle + leap, 484, 466 + scuttle * 0.3],
    // Front pair
    [186, 378 + leap, 108, 368 + scuttle + leap, 74, 482 + scuttle * 0.25],
    [326, 378 + leap, 404, 368 - scuttle + leap, 438, 482 - scuttle * 0.25],
  ];
  for (const [x0, y0, x1, y1, x2, y2] of legs) {
    ctx.strokeStyle = '#120820';
    ctx.lineWidth = 24;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = '#6228a8';
    ctx.lineWidth = 11;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    // Glowing venomous lime claw tips
    ctx.strokeStyle = '#76ff03';
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo((x1 + x2) * 0.5, (y1 + y2) * 0.5); ctx.lineTo(x2, y2); ctx.stroke();
  }

  // Pulsing neon-lime bioluminescent venom abdomen raised behind carapace!
  const sacY = 250 + leap + (frame === 1 ? -8 : 4);
  const sacGrad = ctx.createRadialGradient(256, sacY - 18, 16, 256, sacY, 126);
  sacGrad.addColorStop(0, '#f4ff81');
  sacGrad.addColorStop(0.4, '#76ff03');
  sacGrad.addColorStop(0.78, '#00b248');
  sacGrad.addColorStop(1, '#122618');
  ctx.fillStyle = sacGrad;
  ctx.beginPath();
  ctx.ellipse(256, sacY, 114, 92, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#1a0a2e';
  ctx.lineWidth = 10;
  ctx.stroke();

  // Segmented glossy iridescent chitin shell plates
  const shellGrad = ctx.createLinearGradient(130, 270 + leap, 382, 415 + leap);
  shellGrad.addColorStop(0, '#4a148c');
  shellGrad.addColorStop(0.5, '#7b1fa2');
  shellGrad.addColorStop(1, '#1a0933');
  ctx.fillStyle = shellGrad;
  ctx.beginPath();
  ctx.ellipse(256, 344 + leap, 132, 84, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#00e5ff';
  ctx.lineWidth = 5;
  ctx.stroke();
  drawFleshHighlights(ctx, 218, 304 + leap, 54, 18, -0.25);

  // Glowing neon-cyan dorsal stripes across carapace
  ctx.strokeStyle = 'rgba(0, 245, 255, 0.78)';
  ctx.lineWidth = 6;
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.moveTo(188, 326 + i * 22 + leap);
    ctx.quadraticCurveTo(256, 308 + i * 22 + leap, 324, 326 + i * 22 + leap);
    ctx.stroke();
  }

  // Aggressive armored bug head + 6 glowing arachnid eyes!
  const hy = 374 + leap;
  ctx.fillStyle = '#210b3a';
  ctx.beginPath();
  ctx.ellipse(256, hy, 88, 56, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ff2a9d';
  ctx.lineWidth = 4;
  ctx.stroke();

  drawHorrorEyeHD(ctx, 212, hy - 14, 15, '#ff1744', '#fff59d');
  drawHorrorEyeHD(ctx, 300, hy - 14, 15, '#ff1744', '#fff59d');
  drawHorrorEyeHD(ctx, 238, hy - 22, 11, '#ffea00', '#ffffff');
  drawHorrorEyeHD(ctx, 274, hy - 22, 11, '#ffea00', '#ffffff');
  drawHorrorEyeHD(ctx, 190, hy + 2, 9, '#ff6d00', '#ffffff');
  drawHorrorEyeHD(ctx, 322, hy + 2, 9, '#ff6d00', '#ffffff');

  // Snapping serrated venom pincer mandibles!
  const pinch = frame === 2 ? 28 : frame === 1 ? 8 : 0;
  ctx.strokeStyle = '#180614';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(192, hy + 24); ctx.quadraticCurveTo(148 - pinch, hy + 72, 206 - pinch * 0.5, hy + 96);
  ctx.moveTo(320, hy + 24); ctx.quadraticCurveTo(364 + pinch, hy + 72, 306 + pinch * 0.5, hy + 96);
  ctx.stroke();

  ctx.strokeStyle = '#ffe600';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(192, hy + 24); ctx.quadraticCurveTo(152 - pinch, hy + 70, 206 - pinch * 0.5, hy + 96);
  ctx.moveTo(320, hy + 24); ctx.quadraticCurveTo(360 + pinch, hy + 70, 306 + pinch * 0.5, hy + 96);
  ctx.stroke();

  return canvas;
}

// 6. PLASMA WASP HD (SMALL FLYING ALIEN BUG): Shimmering neon-winged airborne alien hornet with plasma stinger
function createWaspBugHD(frame) {
  const { canvas, ctx } = makeCanvas(512, 512);
  // Rapid energetic wing flap angle across 3 frames!
  const wingLift = frame === 0 ? -78 : frame === 1 ? 56 : -26;
  const bodyBob = frame === 0 ? 10 : frame === 1 ? -12 : -18;

  // Translucent blazing iridescent electric-cyan & hot-magenta wings (2 pairs!)
  const drawWing = (side, yOff, lenX, lenY, tilt, colInner, colEdge) => {
    ctx.save();
    ctx.translate(256 + side * 34, 212 + bodyBob + yOff);
    ctx.rotate(side * tilt);
    const wg = ctx.createLinearGradient(0, 0, side * lenX, -lenY);
    wg.addColorStop(0, colInner);
    wg.addColorStop(0.65, colEdge);
    wg.addColorStop(1, 'rgba(255, 255, 255, 0.08)');
    ctx.fillStyle = wg;
    ctx.strokeStyle = 'rgba(220, 255, 255, 0.92)';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(side * lenX * 0.45, -lenY * 1.15, side * lenX * 1.05, -lenY * 0.72, side * lenX, lenY * 0.14);
    ctx.bezierCurveTo(side * lenX * 0.65, lenY * 0.55, side * lenX * 0.25, lenY * 0.35, 0, 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Glowing wing veins
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, 4); ctx.lineTo(side * lenX * 0.78, -lenY * 0.26);
    ctx.moveTo(side * lenX * 0.32, -lenY * 0.1); ctx.lineTo(side * lenX * 0.62, -lenY * 0.52);
    ctx.moveTo(side * lenX * 0.38, 4); ctx.lineTo(side * lenX * 0.72, lenY * 0.16);
    ctx.stroke();
    ctx.restore();
  };

  const mainTilt = wingLift * 0.0085;
  // Back smaller neon-magenta wings
  drawWing(-1, 24, 155, 76, mainTilt * 0.75 + 0.32, 'rgba(255, 42, 157, 0.72)', 'rgba(180, 20, 255, 0.36)');
  drawWing(1, 24, 155, 76, mainTilt * 0.75 + 0.32, 'rgba(255, 42, 157, 0.72)', 'rgba(180, 20, 255, 0.36)');
  // Front sweeping electric-cyan wings
  drawWing(-1, -4, 215, 118, mainTilt - 0.18, 'rgba(0, 245, 255, 0.78)', 'rgba(0, 140, 255, 0.35)');
  drawWing(1, -4, 215, 118, mainTilt - 0.18, 'rgba(0, 245, 255, 0.78)', 'rgba(0, 140, 255, 0.35)');

  // Curled segmented plasma stinger abdomen (glowing neon stripes!)
  const abGrad = ctx.createRadialGradient(256, 336 + bodyBob, 12, 256, 336 + bodyBob, 108);
  abGrad.addColorStop(0, '#ff2a9d');
  abGrad.addColorStop(0.5, '#5e1496');
  abGrad.addColorStop(1, '#150624');
  ctx.fillStyle = abGrad;
  ctx.beginPath();
  ctx.ellipse(256, 334 + bodyBob, 66, 94, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#12041c';
  ctx.lineWidth = 7;
  ctx.stroke();

  // Vivid wasp plasma warning bands
  ctx.fillStyle = '#ffe600';
  for (let i = 0; i < 3; i++) {
    const sy = 294 + i * 32 + bodyBob;
    const sw = 54 - i * 10;
    ctx.beginPath();
    ctx.ellipse(256, sy, sw, 9, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Blazing plasma stinger needle at tip!
  const stingLen = frame === 2 ? 78 : 54;
  ctx.fillStyle = '#00f5ff';
  ctx.beginPath();
  ctx.moveTo(240, 418 + bodyBob);
  ctx.lineTo(256, 418 + stingLen + bodyBob);
  ctx.lineTo(272, 418 + bodyBob);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(249, 422 + bodyBob);
  ctx.lineTo(256, 418 + stingLen + bodyBob);
  ctx.lineTo(263, 422 + bodyBob);
  ctx.closePath();
  ctx.fill();

  // Sleek armored thorax
  const thGrad = ctx.createRadialGradient(246, 212 + bodyBob, 12, 256, 224 + bodyBob, 78);
  thGrad.addColorStop(0, '#9c27b0');
  thGrad.addColorStop(0.55, '#311b63');
  thGrad.addColorStop(1, '#100720');
  ctx.fillStyle = thGrad;
  ctx.beginPath();
  ctx.ellipse(256, 224 + bodyBob, 66, 62, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#00f5ff';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Sharp dangling insect fore-claws
  ctx.strokeStyle = '#ff2a9d';
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(212, 254 + bodyBob); ctx.lineTo(176, 304 + bodyBob); ctx.lineTo(196, 338 + bodyBob);
  ctx.moveTo(300, 254 + bodyBob); ctx.lineTo(336, 304 + bodyBob); ctx.lineTo(316, 338 + bodyBob);
  ctx.stroke();

  // Fierce angular alien wasp head + twitching neon antennae
  const hy = 154 + bodyBob;
  ctx.strokeStyle = '#00f5ff';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(234, hy - 42); ctx.quadraticCurveTo(194, hy - 104, 156, hy - 86 + (frame === 1 ? -14 : 8));
  ctx.moveTo(278, hy - 42); ctx.quadraticCurveTo(318, hy - 104, 356, hy - 86 + (frame === 0 ? -14 : 8));
  ctx.stroke();

  ctx.fillStyle = '#1b0b33';
  ctx.beginPath();
  ctx.moveTo(196, hy - 16);
  ctx.lineTo(256, hy - 56);
  ctx.lineTo(316, hy - 16);
  ctx.lineTo(290, hy + 46);
  ctx.lineTo(256, hy + 62);
  ctx.lineTo(222, hy + 46);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#ff2a9d';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Huge blazing faceted alien compound eyes!
  drawHorrorEyeHD(ctx, 218, hy - 4, 24, '#ffe600', '#ffffff');
  drawHorrorEyeHD(ctx, 294, hy - 4, 24, '#ffe600', '#ffffff');
  drawHorrorEyeHD(ctx, 256, hy - 28, 10, '#00f5ff', '#ffffff');

  // Glowing venomous fang mandibles
  drawBloodyFangsHD(ctx, 224, hy + 34, 288, hy + 34, 4, frame === 2 ? 32 : 22, 1);

  return canvas;
}

// TACTICAL CYBER-VANGUARD MARINE (for multiplayer teammates!)
function createTacticalMarineHD(frame) {
  const { canvas, ctx } = makeCanvas(512, 512);
  const step = frame === 0 ? -12 : 12;

  ctx.fillStyle = 'rgba(0,0,0,0.48)';
  ctx.beginPath();
  ctx.ellipse(256, 480, 88, 20, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#1c2a42';
  ctx.fillRect(192, 324 + step * 0.5, 48, 156);
  ctx.fillRect(272, 324 - step * 0.5, 48, 156);

  ctx.fillStyle = '#253858';
  ctx.beginPath();
  ctx.roundRect(168, 172, 176, 168, 24);
  ctx.fill();
  ctx.strokeStyle = '#00f5ff';
  ctx.lineWidth = 6;
  ctx.stroke();

  // Neon pulse rifle across chest
  ctx.fillStyle = '#101829';
  ctx.fillRect(184, 252, 196, 32);
  ctx.fillStyle = '#00f5ff';
  ctx.fillRect(228, 258, 56, 8);

  // Armored helmet + glowing cyan tactical visor
  ctx.fillStyle = '#2e466e';
  ctx.beginPath();
  ctx.arc(256, 112, 56, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#00f5ff';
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

