// 512x512 Realistic Industrial Military-Horror Procedural Textures, Glossy Arterial Blood Decals,
// & 3 Power-Up Drops (MAX AMMO, MAX HEALTH, NUKE BOMB).
// Zero external image URLs — weathered steel, damp concrete, grime, and specular detail uploaded to WebGL with mipmaps.

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { canvas: c, ctx: c.getContext('2d') };
}

// Realistic surface grain, rust/grime streaks, and micro-scratches
function applyWeathering(ctx, w, h, seed = 1, grimeCount = 220, dripCount = 18) {
  let s = seed * 9301 + 49297;
  const rand = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };

  ctx.save();
  // Fine surface grain & dirt speckles
  for (let i = 0; i < grimeCount; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = 1 + rand() * 5.5;
    const dark = rand() > 0.35;
    ctx.fillStyle = dark
      ? `rgba(8, 10, 14, ${0.06 + rand() * 0.14})`
      : `rgba(175, 185, 198, ${0.03 + rand() * 0.08})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Vertical condensation / rust / oil streaks
  for (let i = 0; i < dripCount; i++) {
    const x = rand() * w;
    const y = rand() * h * 0.7;
    const len = 32 + rand() * 140;
    const rw = 2 + rand() * 7;
    const isRust = rand() > 0.55;
    const g = ctx.createLinearGradient(x, y, x, y + len);
    g.addColorStop(0, isRust ? 'rgba(92, 42, 18, 0.22)' : 'rgba(10, 13, 18, 0.26)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, rw, len);
  }
  // Micro metallic scratches
  ctx.strokeStyle = 'rgba(210, 222, 236, 0.09)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 34; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const a = (rand() - 0.5) * 1.4;
    const l = 10 + rand() * 34;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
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
    maxHealth: createMaxHealthDropHD(),
    nukeBomb: createNukeBombDropHD(),
  };
}

// Weathered Dark-Horror Blacksite Bulkhead Wall with Rivets, Blood Smears & Dim Red Hazard Strip
function createFacilityWallHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#22262d');
  g.addColorStop(0.45, '#191d23');
  g.addColorStop(0.85, '#12151a');
  g.addColorStop(1, '#0b0d11');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);

  // Brushed horizontal steel grain
  for (let y = 0; y < 512; y += 3) {
    ctx.fillStyle = (y % 6 === 0) ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(0, y, 512, 1.5);
  }

  // Heavy recessed armored bulkhead panels
  for (let col = 0; col < 4; col++) {
    const x = col * 128;
    ctx.fillStyle = col % 2 === 0 ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(x + 4, 28, 120, 326);

    ctx.strokeStyle = '#090b0f';
    ctx.lineWidth = 4;
    ctx.strokeRect(x + 2, 26, 124, 330);

    // Faint damp top bevel catch-light
    ctx.fillStyle = 'rgba(155, 175, 195, 0.08)';
    ctx.fillRect(x + 5, 29, 118, 3);

    // Corroded steel rivets along panel edges
    for (let ry = 42; ry <= 340; ry += 42) {
      for (const rx of [x + 12, x + 116]) {
        ctx.fillStyle = '#090b0e';
        ctx.beginPath(); ctx.arc(rx + 1, ry + 1, 3.2, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#404852';
        ctx.beginPath(); ctx.arc(rx, ry, 2.5, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  // Dried horror blood smear & diagonal beast claw gouges on bulkhead
  const smear = ctx.createRadialGradient(318, 224, 8, 318, 232, 76);
  smear.addColorStop(0, 'rgba(84, 4, 10, 0.52)');
  smear.addColorStop(0.55, 'rgba(58, 2, 8, 0.30)');
  smear.addColorStop(1, 'rgba(30, 0, 4, 0)');
  ctx.fillStyle = smear;
  ctx.beginPath(); ctx.ellipse(318, 232, 74, 58, 0.3, 0, Math.PI * 2); ctx.fill();
  for (let d = 0; d < 5; d++) {
    ctx.fillStyle = 'rgba(72, 3, 9, 0.42)';
    ctx.fillRect(284 + d * 17, 238, 4 + (d % 2) * 2, 42 + (d * 19) % 68);
  }
  ctx.strokeStyle = 'rgba(18, 4, 6, 0.72)';
  ctx.lineWidth = 3.5;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(82 + i * 15, 132 + i * 8);
    ctx.lineTo(156 + i * 14, 212 + i * 6);
    ctx.stroke();
  }

  // Upper conduit pipe rail
  ctx.fillStyle = '#11141a';
  ctx.fillRect(0, 0, 512, 24);
  ctx.fillStyle = '#333b44';
  ctx.fillRect(0, 18, 512, 4);

  // Recessed dark utility band + sinister crimson emergency containment indicator strip
  ctx.fillStyle = '#0d1015';
  ctx.fillRect(0, 356, 512, 34);
  ctx.fillStyle = '#3a1114';
  ctx.fillRect(0, 368, 512, 6);
  ctx.fillStyle = '#991b1b';
  for (let x = 24; x < 512; x += 128) {
    ctx.fillRect(x, 368, 46, 6);
  }

  // Lower reinforced concrete dado + weathered grimy caution stripe
  ctx.fillStyle = '#171b20';
  ctx.fillRect(0, 390, 512, 122);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 394, 512, 26);
  ctx.clip();
  ctx.fillStyle = '#634d18';
  ctx.fillRect(0, 394, 512, 26);
  ctx.fillStyle = '#0e1014';
  for (let x = -40; x < 560; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 420); ctx.lineTo(x + 20, 420); ctx.lineTo(x + 36, 394); ctx.lineTo(x + 16, 394);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  applyWeathering(ctx, 512, 512, 11, 360, 36);
  return canvas;
}

// Damp Dark-Horror Cracked Concrete Floor with Grime Puddles & Dried Blood Stains
function createWetConcreteFloorHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.fillStyle = '#181c22';
  ctx.fillRect(0, 0, 512, 512);

  // Concrete aggregate variation across 4x4 poured slabs
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const shade = ((x * 3 + y * 5) % 3);
      ctx.fillStyle = shade === 0 ? '#1d2229' : shade === 1 ? '#181c22' : '#21262e';
      ctx.fillRect(x * 128 + 2, y * 128 + 2, 124, 124);
      // Deep dark expansion seam
      ctx.strokeStyle = '#0c0f13';
      ctx.lineWidth = 3.5;
      ctx.strokeRect(x * 128 + 1, y * 128 + 1, 126, 126);
      // Faint wet edge glint
      ctx.strokeStyle = 'rgba(150, 168, 188, 0.045)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x * 128 + 4, y * 128 + 4, 120, 120);
    }
  }

  // Dark damp oil/water puddle sheen + subtle dried rust-blood stain
  const puddle = ctx.createRadialGradient(256, 256, 16, 256, 256, 185);
  puddle.addColorStop(0, 'rgba(6, 8, 12, 0.56)');
  puddle.addColorStop(0.55, 'rgba(12, 15, 20, 0.34)');
  puddle.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = puddle;
  ctx.beginPath(); ctx.ellipse(256, 256, 185, 138, 0.25, 0, Math.PI * 2); ctx.fill();

  const stain = ctx.createRadialGradient(132, 376, 6, 132, 376, 64);
  stain.addColorStop(0, 'rgba(70, 5, 10, 0.38)');
  stain.addColorStop(1, 'rgba(40, 0, 6, 0)');
  ctx.fillStyle = stain;
  ctx.beginPath(); ctx.arc(132, 376, 64, 0, Math.PI * 2); ctx.fill();

  // Jagged concrete floor cracks
  ctx.strokeStyle = 'rgba(8, 10, 14, 0.65)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(64, 92); ctx.lineTo(118, 144); ctx.lineTo(156, 136); ctx.lineTo(208, 188);
  ctx.moveTo(396, 312); ctx.lineTo(352, 364); ctx.lineTo(372, 412);
  ctx.stroke();

  // Faint worn perimeter floor line
  ctx.strokeStyle = 'rgba(130, 96, 38, 0.20)';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, 492, 492);

  applyWeathering(ctx, 512, 512, 23, 420, 14);
  return canvas;
}

// Weathered Dark Military Supply Crate / Barricade
function createMilitaryBarricadeHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  const bg = ctx.createLinearGradient(0, 0, 512, 512);
  bg.addColorStop(0, '#32382c');
  bg.addColorStop(0.5, '#262b22');
  bg.addColorStop(1, '#191d17');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 512);

  // Heavy dark steel perimeter frame
  ctx.strokeStyle = '#181c21';
  ctx.lineWidth = 30;
  ctx.strokeRect(15, 15, 482, 482);
  ctx.strokeStyle = '#0b0d11';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 506, 506);
  ctx.strokeRect(30, 30, 452, 452);

  // Horizontal corrugated armor ribs
  for (let y = 66; y < 446; y += 54) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
    ctx.fillRect(36, y, 440, 16);
    ctx.fillStyle = 'rgba(175, 185, 165, 0.08)';
    ctx.fillRect(36, y + 16, 440, 4);
  }

  // Diagonal structural brace
  ctx.strokeStyle = '#1e231d';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(40, 40); ctx.lineTo(472, 472);
  ctx.moveTo(472, 40); ctx.lineTo(40, 472);
  ctx.stroke();

  // Center stenciled tactical plate
  ctx.fillStyle = '#161a1e';
  ctx.fillRect(154, 196, 204, 120);
  ctx.strokeStyle = '#384048';
  ctx.lineWidth = 4;
  ctx.strokeRect(154, 196, 204, 120);

  ctx.fillStyle = 'rgba(180, 165, 122, 0.65)';
  ctx.font = 'bold 28px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('BIO-09', 256, 246);
  ctx.font = 'bold 18px monospace';
  ctx.fillStyle = 'rgba(175, 48, 42, 0.78)';
  ctx.fillText('QUARANTINE', 256, 286);

  // Corner steel bolts
  for (const cx of [18, 494]) {
    for (const cy of [18, 494]) {
      ctx.fillStyle = '#47505a';
      ctx.beginPath(); ctx.arc(cx, cy, 7, 0, Math.PI * 2); ctx.fill();
    }
  }

  applyWeathering(ctx, 512, 512, 31, 300, 18);
  return canvas;
}

// Reinforced Dark Concrete & Corroded Steel Structural Containment Pillar
function createContainmentPillarHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  const g = ctx.createLinearGradient(0, 0, 512, 0);
  g.addColorStop(0, '#14171c');
  g.addColorStop(0.22, '#252b33');
  g.addColorStop(0.5, '#2d343d');
  g.addColorStop(0.78, '#232830');
  g.addColorStop(1, '#12151a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);

  // Vertical steel I-beam flanges
  ctx.fillStyle = '#101318';
  ctx.fillRect(54, 0, 34, 512);
  ctx.fillRect(424, 0, 34, 512);
  ctx.fillStyle = 'rgba(175, 192, 210, 0.09)';
  ctx.fillRect(88, 0, 6, 512);
  ctx.fillRect(418, 0, 6, 512);

  // Bolted steel collar bands
  for (let y = 0; y < 512; y += 128) {
    ctx.fillStyle = '#191d23';
    ctx.fillRect(0, y, 512, 26);
    ctx.fillStyle = 'rgba(180, 195, 210, 0.11)';
    ctx.fillRect(0, y + 2, 512, 3);
    ctx.strokeStyle = '#090b0f';
    ctx.lineWidth = 3;
    ctx.strokeRect(0, y, 512, 26);
  }

  // Worn crimson/black bio-hazard collar near base
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 412, 512, 30);
  ctx.clip();
  ctx.fillStyle = '#6d1b1b';
  ctx.fillRect(0, 412, 512, 30);
  ctx.fillStyle = '#0f1216';
  for (let x = -40; x < 560; x += 36) {
    ctx.beginPath();
    ctx.moveTo(x, 442); ctx.lineTo(x + 18, 442); ctx.lineTo(x + 34, 412); ctx.lineTo(x + 16, 412);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  applyWeathering(ctx, 512, 512, 43, 300, 28);
  return canvas;
}

// Industrial Dark Perforated Steel Catwalk Platform
function createSteelGratePlatformHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.fillStyle = '#1c2127';
  ctx.fillRect(0, 0, 512, 512);

  // Heavy bolted steel deck perimeter + worn dark crimson/ochre caution border
  ctx.strokeStyle = '#634c1c';
  ctx.lineWidth = 14;
  ctx.strokeRect(9, 9, 494, 494);
  ctx.strokeStyle = '#0c0f13';
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 18, 476, 476);

  // Industrial steel grating grid
  for (let y = 32; y < 480; y += 32) {
    for (let x = 32; x < 480; x += 32) {
      ctx.fillStyle = '#0d1015';
      ctx.fillRect(x + 4, y + 4, 22, 22);
      ctx.fillStyle = 'rgba(155, 172, 190, 0.11)';
      ctx.fillRect(x + 2, y + 2, 26, 2);
      ctx.fillRect(x + 2, y + 2, 2, 26);
    }
  }
  applyWeathering(ctx, 512, 512, 51, 240, 10);
  return canvas;
}

// Anti-Slip Ribbed Dark Steel Loading Ramp
function createIndustrialRampHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.fillStyle = '#1b2026';
  ctx.fillRect(0, 0, 512, 512);

  // Anti-slip metallic traction treads
  for (let x = 20; x < 512; x += 36) {
    ctx.fillStyle = '#0f1217';
    ctx.fillRect(x, 24, 14, 464);
    ctx.fillStyle = 'rgba(165, 180, 196, 0.11)';
    ctx.fillRect(x + 14, 24, 4, 464);
  }
  // Worn steel edge rails
  ctx.fillStyle = '#614a1a';
  ctx.fillRect(0, 0, 512, 20);
  ctx.fillRect(0, 492, 512, 20);
  ctx.fillStyle = '#0d1014';
  for (let x = 0; x < 512; x += 48) {
    ctx.fillRect(x, 0, 22, 20);
    ctx.fillRect(x + 24, 492, 22, 20);
  }
  applyWeathering(ctx, 512, 512, 67, 220, 14);
  return canvas;
}

// Realistic Blacksite Military Armory Terminal
function createBlacksiteArmoryHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.fillStyle = '#232830';
  ctx.fillRect(0, 0, 512, 512);

  // Brushed gunmetal steel bezel
  ctx.strokeStyle = '#47515c';
  ctx.lineWidth = 18;
  ctx.strokeRect(10, 10, 492, 492);
  ctx.strokeStyle = '#12151a';
  ctx.lineWidth = 5;
  ctx.strokeRect(20, 20, 472, 472);

  // Recessed tactical CRT screen
  const g = ctx.createLinearGradient(0, 48, 0, 340);
  g.addColorStop(0, '#0d1b18');
  g.addColorStop(0.5, '#0a1514');
  g.addColorStop(1, '#070f0f');
  ctx.fillStyle = g;
  ctx.fillRect(44, 48, 424, 290);
  ctx.strokeStyle = '#38464d';
  ctx.lineWidth = 5;
  ctx.strokeRect(44, 48, 424, 290);

  // Subtle scanlines on terminal screen
  ctx.fillStyle = 'rgba(0, 255, 180, 0.04)';
  for (let y = 52; y < 334; y += 6) ctx.fillRect(48, y, 416, 2);

  ctx.fillStyle = '#d4a238';
  ctx.font = 'bold 40px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('ARMORY // S-09', 256, 132);
  ctx.fillStyle = '#7dd3fc';
  ctx.font = 'bold 28px monospace';
  ctx.fillText('TACTICAL ORDNANCE', 256, 192);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = 'bold 22px monospace';
  ctx.fillText('[E] / [B] WEAPONS & GEAR', 256, 272);

  // Hardware status LEDs & ammo locker latches
  const cols = ['#22c55e', '#eab308', '#38bdf8', '#ef4444'];
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = '#161a20';
    ctx.fillRect(72 + i * 96, 378, 74, 68);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 3;
    ctx.strokeRect(72 + i * 96, 378, 74, 68);
    ctx.fillStyle = cols[i];
    ctx.beginPath(); ctx.arc(109 + i * 96, 412, 10, 0, Math.PI * 2); ctx.fill();
  }
  applyWeathering(ctx, 512, 512, 79, 140, 8);
  return canvas;
}

// Dark Visceral Containment Breach Portal (Crimson/Obsidian Bio-Rift)
function createFleshBreachRiftHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const cx = 256, cy = 256;

  const g = ctx.createRadialGradient(cx, cy, 12, cx, cy, 240);
  g.addColorStop(0, 'rgba(255, 220, 180, 0.96)');
  g.addColorStop(0.22, 'rgba(210, 28, 34, 0.94)');
  g.addColorStop(0.55, 'rgba(92, 12, 18, 0.88)');
  g.addColorStop(0.82, 'rgba(28, 8, 12, 0.54)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(cx, cy, 240, 0, Math.PI * 2); ctx.fill();

  ctx.lineCap = 'round';
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(220, 38, 38, 0.72)' : 'rgba(120, 18, 22, 0.78)';
    ctx.lineWidth = 7 + (i % 3) * 3;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 44, cy + Math.sin(a) * 44);
    ctx.quadraticCurveTo(cx + Math.cos(a + 0.4) * 140, cy + Math.sin(a + 0.4) * 140, cx + Math.cos(a - 0.14) * 224, cy + Math.sin(a - 0.14) * 224);
    ctx.stroke();
  }
  return canvas;
}

// 512x512 GRUESOME GLOSSY ARTERIAL BLOOD & COAGULATED GORE SPLATTER DECALS
function createArterialBloodDecalHD(variant = 0) {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const cx = 256, cy = 256;
  let seed = variant === 0 ? 1337 : 7919;
  const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

  // Wide outer soaked dark-crimson splatter halo
  const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, 224);
  g.addColorStop(0, 'rgba(58, 0, 6, 0.99)');
  g.addColorStop(0.28, 'rgba(138, 2, 14, 0.98)');
  g.addColorStop(0.62, 'rgba(192, 6, 20, 0.94)');
  g.addColorStop(0.86, 'rgba(128, 0, 12, 0.72)');
  g.addColorStop(1, 'rgba(65, 0, 8, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const r = 112 + Math.sin(i * 3.7 + variant * 1.8) * 48 + Math.cos(i * 6.3) * 34 + rand() * 28;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();

  // Jagged arterial spray streaks & viscous runnels radiating violently outward
  for (let i = 0; i < 38; i++) {
    const a = rand() * Math.PI * 2;
    const len = 118 + rand() * 136;
    ctx.strokeStyle = rand() > 0.35 ? 'rgba(175, 4, 18, 0.96)' : 'rgba(72, 0, 8, 0.95)';
    ctx.lineWidth = 3.5 + rand() * 13;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 46, cy + Math.sin(a) * 46);
    const midA = a + (rand() - 0.5) * 0.24;
    ctx.quadraticCurveTo(
      cx + Math.cos(midA) * (len * 0.55),
      cy + Math.sin(midA) * (len * 0.55),
      cx + Math.cos(a) * len,
      cy + Math.sin(a) * len
    );
    ctx.stroke();
  }

  // Thick dark venous clots & chunks embedded inside the gore pool
  for (let i = 0; i < 24; i++) {
    const a = rand() * Math.PI * 2;
    const d = rand() * 105;
    const r = 6 + rand() * 18;
    ctx.fillStyle = rand() > 0.4 ? 'rgba(42, 0, 5, 0.92)' : 'rgba(95, 2, 12, 0.88)';
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r * 1.3, r * 0.78, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // High-velocity perimeter mist & elongated blood droplets
  for (let i = 0; i < 110; i++) {
    const a = rand() * Math.PI * 2;
    const d = 92 + rand() * 160;
    const r = 2 + rand() * 15;
    ctx.fillStyle = rand() > 0.45 ? 'rgba(205, 8, 24, 0.95)' : 'rgba(85, 0, 10, 0.92)';
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r * 1.7, r * 0.65, a, 0, Math.PI * 2);
    ctx.fill();
  }

  // Wet glistening specular glints on fresh blood
  ctx.fillStyle = 'rgba(255, 195, 195, 0.45)';
  ctx.beginPath(); ctx.ellipse(cx - 32, cy - 34, 44, 14, -0.45, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255, 160, 165, 0.34)';
  ctx.beginPath(); ctx.ellipse(cx + 42, cy + 28, 26, 9, 0.55, 0, Math.PI * 2); ctx.fill();
  return canvas;
}

function createIchorSplatterDecalHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const cx = 256, cy = 256;
  const g = ctx.createRadialGradient(cx, cy, 14, cx, cy, 190);
  g.addColorStop(0, 'rgba(220, 255, 80, 0.98)');
  g.addColorStop(0.45, 'rgba(85, 255, 45, 0.92)');
  g.addColorStop(0.8, 'rgba(0, 220, 150, 0.72)');
  g.addColorStop(1, 'rgba(0, 140, 80, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * Math.PI * 2;
    const r = 104 + Math.sin(i * 4.3) * 52;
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
  g.addColorStop(0.48, 'rgba(255,255,255,0.9)');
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
  ctx.beginPath(); ctx.arc(64, 64, 60, 0, Math.PI * 2); ctx.fill();
  return canvas;
}

function createGrenadeTexture() {
  const { canvas, ctx } = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 54);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.32, '#ffd700');
  g.addColorStop(0.68, '#ff2a9d');
  g.addColorStop(1, 'rgba(255, 20, 120, 0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(64, 64, 54, 0, Math.PI * 2); ctx.fill();
  return canvas;
}

// ================================================================================
// 3 ICONIC GLOWING 3D POWER-UP DROP TEXTURES (MAX AMMO, MAX HEALTH, NUKE BOMB)
// ================================================================================

function createMaxAmmoCrateHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const cx = 256, cy = 256;

  const glow = ctx.createRadialGradient(cx, cy, 24, cx, cy, 242);
  glow.addColorStop(0, 'rgba(255, 250, 180, 0.98)');
  glow.addColorStop(0.38, 'rgba(255, 195, 15, 0.72)');
  glow.addColorStop(0.75, 'rgba(255, 110, 0, 0.28)');
  glow.addColorStop(1, 'rgba(255, 110, 0, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(cx, cy, 242, 0, Math.PI * 2); ctx.fill();

  const boxGrad = ctx.createLinearGradient(110, 140, 400, 380);
  boxGrad.addColorStop(0, '#785c1e');
  boxGrad.addColorStop(0.5, '#4a3610');
  boxGrad.addColorStop(1, '#261a06');
  ctx.fillStyle = boxGrad;
  ctx.strokeStyle = '#ffe066';
  ctx.lineWidth = 12;
  const drawRounded = (x, y, w, h, r) => {
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, r);
    } else {
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }
  };
  drawRounded(108, 150, 296, 212, 20); ctx.fill(); ctx.stroke();

  ctx.strokeStyle = '#fff0a0';
  ctx.lineWidth = 12;
  drawRounded(200, 104, 112, 46, 12); ctx.stroke();

  for (let i = -1; i <= 1; i++) {
    const bx = cx + i * 42;
    ctx.fillStyle = '#ffd54f';
    ctx.fillRect(bx - 12, 220, 24, 76);
    ctx.fillStyle = '#ff6f00';
    ctx.beginPath(); ctx.moveTo(bx - 12, 220); ctx.quadraticCurveTo(bx, 178, bx + 12, 220); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(bx - 5, 226, 6, 64);
  }

  ctx.fillStyle = '#fff9d6';
  ctx.font = '900 38px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('MAX AMMO', cx, 342);
  return canvas;
}

// 512x512 GLOWING RUBY-EMERALD MAX HEALTH HEART-RELIC DROP!
function createMaxHealthDropHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const cx = 256, cy = 256;

  // Radiant emerald & ruby vitality halo
  const glow = ctx.createRadialGradient(cx, cy, 24, cx, cy, 244);
  glow.addColorStop(0, 'rgba(255, 245, 245, 0.98)');
  glow.addColorStop(0.35, 'rgba(57, 255, 136, 0.72)');
  glow.addColorStop(0.7, 'rgba(255, 35, 95, 0.35)');
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(cx, cy, 244, 0, Math.PI * 2); ctx.fill();

  // Golden arcane emblem ring
  ctx.strokeStyle = '#ffd700';
  ctx.lineWidth = 14;
  ctx.beginPath(); ctx.arc(cx, cy, 158, 0, Math.PI * 2); ctx.stroke();

  // Glossy painted ruby crystal heart
  const hg = ctx.createRadialGradient(cx - 28, cy - 42, 16, cx, cy, 132);
  hg.addColorStop(0, '#ff9eb5');
  hg.addColorStop(0.35, '#ff1744');
  hg.addColorStop(0.85, '#9c0020');
  hg.addColorStop(1, '#4a0010');
  ctx.fillStyle = hg;
  ctx.strokeStyle = '#fff0a0';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(cx, cy + 104);
  ctx.bezierCurveTo(cx - 148, cy + 16, cx - 144, cy - 118, cx - 54, cy - 118);
  ctx.bezierCurveTo(cx - 12, cy - 118, cx, cy - 72, cx, cy - 58);
  ctx.bezierCurveTo(cx, cy - 72, cx + 12, cy - 118, cx + 54, cy - 118);
  ctx.bezierCurveTo(cx + 144, cy - 118, cx + 148, cy + 16, cx, cy + 104);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Crisp glowing emerald-white medical cross in center of heart
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(cx - 18, cy - 62, 36, 98);
  ctx.fillRect(cx - 49, cy - 31, 98, 36);

  ctx.fillStyle = '#39ff88';
  ctx.strokeStyle = '#0c1c10';
  ctx.lineWidth = 8;
  ctx.font = '900 36px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.strokeText('MAX HEALTH', cx, 424);
  ctx.fillText('MAX HEALTH', cx, 424);
  return canvas;
}

// 512x512 BLAZING GOLDEN-ORANGE NUKE BOMB DROP!
function createNukeBombDropHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const cx = 256, cy = 256;

  // Blazing nuclear fire halo
  const glow = ctx.createRadialGradient(cx, cy, 24, cx, cy, 246);
  glow.addColorStop(0, 'rgba(255, 255, 220, 1.0)');
  glow.addColorStop(0.36, 'rgba(255, 215, 0, 0.82)');
  glow.addColorStop(0.7, 'rgba(255, 65, 0, 0.42)');
  glow.addColorStop(1, 'rgba(255, 20, 0, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(cx, cy, 246, 0, Math.PI * 2); ctx.fill();

  // Iconic angled golden-obsidian atomic bomb silhouette
  ctx.save();
  ctx.translate(cx, cy - 10);
  ctx.rotate(-0.42);

  // Tail fins
  ctx.fillStyle = '#ff3d00';
  ctx.strokeStyle = '#ffd700';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(-42, -110); ctx.lineTo(-92, -168); ctx.lineTo(92, -168); ctx.lineTo(42, -110);
  ctx.closePath();
  ctx.fill(); ctx.stroke();

  // Bomb fuselage
  const bg = ctx.createLinearGradient(-80, 0, 80, 0);
  bg.addColorStop(0, '#2a1a12');
  bg.addColorStop(0.4, '#6b4428');
  bg.addColorStop(0.7, '#3d2214');
  bg.addColorStop(1, '#140a06');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(0, 12, 86, 134, 0, 0, Math.PI * 2);
  ctx.fill(); ctx.stroke();

  // Radioactive yellow trefoil badge on bomb center
  ctx.fillStyle = '#ffe600';
  ctx.beginPath(); ctx.arc(0, 14, 48, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1a0c06';
  for (let i = 0; i < 3; i++) {
    const a = (i * 2 * Math.PI) / 3 - Math.PI * 0.5;
    ctx.beginPath();
    ctx.moveTo(0, 14);
    ctx.arc(0, 14, 40, a - 0.45, a + 0.45);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#ffe600';
  ctx.beginPath(); ctx.arc(0, 14, 14, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1a0c06';
  ctx.beginPath(); ctx.arc(0, 14, 8, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  ctx.fillStyle = '#fff59d';
  ctx.strokeStyle = '#240800';
  ctx.lineWidth = 9;
  ctx.font = '900 44px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.strokeText('NUKE!', cx, 434);
  ctx.fillText('NUKE!', cx, 434);
  return canvas;
}

// ================================================================================
// 512x512 VIBRANT PAINT-FANTASY ALIEN MONSTERS (3 ANIMATED FRAMES EACH!)
// ================================================================================

function drawBloodyFangsHD(ctx, x0, y0, x1, y1, count, size, dir = 1) {
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const tx = x0 + (x1 - x0) * t;
    const ty = y0 + (y1 - y0) * t;
    const w = ((x1 - x0) / count) * 0.46;
    const len = size * (0.72 + (i % 3) * 0.25);

    const tg = ctx.createLinearGradient(tx, ty, tx, ty + dir * len);
    tg.addColorStop(0, '#9e0014');
    tg.addColorStop(0.35, '#e8dcc0');
    tg.addColorStop(1, '#ffffff');
    ctx.fillStyle = tg;
    ctx.strokeStyle = '#1a0208';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(tx - w, ty);
    ctx.lineTo(tx + (i % 2 === 0 ? 3 : -3), ty + dir * len);
    ctx.lineTo(tx + w, ty);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

function drawGlowingEyeHD(ctx, x, y, r, glowCol, coreCol) {
  ctx.fillStyle = '#0d0312';
  ctx.beginPath(); ctx.ellipse(x, y, r * 1.55, r * 1.25, 0.12, 0, Math.PI * 2); ctx.fill();

  const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r * 1.35);
  g.addColorStop(0, coreCol);
  g.addColorStop(0.5, glowCol);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r * 1.35, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = '#070008';
  ctx.beginPath(); ctx.ellipse(x, y, r * 0.18, r * 0.72, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(x - r * 0.26, y - r * 0.26, r * 0.22, 0, Math.PI * 2); ctx.fill();
}

// 1. SKITTERFIEND: Vibrant painted crimson-amethyst shadow fiend with glowing eyes & bloody scythes
function createSkitterHorrorHD(frame) {
  const { canvas, ctx } = makeCanvas(512, 512);
  const stride = frame === 0 ? -24 : frame === 1 ? 24 : 0;
  const lunge = frame === 2 ? -34 : 0;

  ctx.fillStyle = 'rgba(10, 4, 24, 0.55)';
  ctx.beginPath(); ctx.ellipse(256, 482, 128, 22, 0, 0, Math.PI * 2); ctx.fill();

  ctx.lineCap = 'round';
  const legs = [
    [194, 296, 86, 356 + stride, 52, 474],
    [318, 296, 426, 356 - stride, 460, 474],
    [206, 336, 126, 400 - stride * 0.7, 108, 484],
    [306, 336, 386, 400 + stride * 0.7, 404, 484],
  ];
  for (const [x0, y0, x1, y1, x2, y2] of legs) {
    ctx.strokeStyle = '#180828'; ctx.lineWidth = 28;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = '#9c36b5'; ctx.lineWidth = 14;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = '#ff1744'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(x2, y2 - 28); ctx.lineTo(x2, y2 + 6); ctx.stroke();
  }

  const clawLift = frame === 2 ? -68 : Math.sin(frame * 2.2) * 26;
  ctx.strokeStyle = '#1e082e'; ctx.lineWidth = 30;
  ctx.beginPath();
  ctx.moveTo(182, 248 + lunge); ctx.lineTo(84, 182 + clawLift); ctx.lineTo(126, 98 + clawLift);
  ctx.moveTo(330, 248 + lunge); ctx.lineTo(428, 182 - clawLift * 0.5); ctx.lineTo(386, 98 - clawLift * 0.5);
  ctx.stroke();
  ctx.strokeStyle = '#ffe0b2'; ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.moveTo(84, 182 + clawLift); ctx.lineTo(126, 98 + clawLift);
  ctx.moveTo(428, 182 - clawLift * 0.5); ctx.lineTo(386, 98 - clawLift * 0.5);
  ctx.stroke();

  const bg = ctx.createRadialGradient(256, 250 + lunge, 20, 256, 276 + lunge, 134);
  bg.addColorStop(0, '#d63384');
  bg.addColorStop(0.5, '#6a1b9a');
  bg.addColorStop(1, '#1a082b');
  ctx.fillStyle = bg;
  ctx.beginPath(); ctx.ellipse(256, 276 + lunge, 96, 108, 0.08, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = '#8e0014';
  ctx.beginPath(); ctx.ellipse(256, 294 + lunge, 52, 64, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#f5e6c8'; ctx.lineWidth = 9;
  for (let i = 0; i < 5; i++) {
    const ry = 250 + i * 22 + lunge;
    ctx.beginPath(); ctx.moveTo(192, ry); ctx.quadraticCurveTo(256, ry + 14, 320, ry); ctx.stroke();
  }

  const hy = 154 + lunge;
  const hg = ctx.createRadialGradient(242, hy - 22, 16, 256, hy, 106);
  hg.addColorStop(0, '#f3d1ff');
  hg.addColorStop(0.45, '#8e24aa');
  hg.addColorStop(1, '#1c072e');
  ctx.fillStyle = hg;
  ctx.beginPath(); ctx.ellipse(256, hy, 96, 86, 0, 0, Math.PI * 2); ctx.fill();

  drawGlowingEyeHD(ctx, 204, hy - 16, 18, '#ff1744', '#fffde7');
  drawGlowingEyeHD(ctx, 304, hy - 12, 20, '#ff1744', '#fffde7');
  drawGlowingEyeHD(ctx, 252, hy - 36, 14, '#ffd700', '#ffffff');

  const jawOpen = frame === 2 ? 46 : 24;
  ctx.fillStyle = '#240008';
  ctx.beginPath(); ctx.ellipse(256, hy + 48, 70, 28 + jawOpen * 0.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#ff1744'; ctx.lineWidth = 6; ctx.stroke();
  drawBloodyFangsHD(ctx, 190, hy + 28, 322, hy + 28, 8, 28, 1);
  drawBloodyFangsHD(ctx, 194, hy + 64 + jawOpen * 0.4, 318, hy + 64 + jawOpen * 0.4, 7, 25, -1);
  return canvas;
}

// 2. GORE-MAULER: Painted molten-crimson & obsidian fantasy behemoth with circular maw
function createMaulerHorrorHD(frame) {
  const { canvas, ctx } = makeCanvas(512, 512);
  const stomp = frame === 0 ? -14 : frame === 1 ? 14 : -24;

  ctx.fillStyle = 'rgba(12, 4, 24, 0.58)';
  ctx.beginPath(); ctx.ellipse(256, 484, 164, 26, 0, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = '#361224';
  ctx.fillRect(142, 356 + stomp * 0.4, 76, 128);
  ctx.fillRect(294, 356 - stomp * 0.4, 76, 128);

  const bg = ctx.createRadialGradient(256, 232, 36, 256, 264, 192);
  bg.addColorStop(0, '#ff3d5a');
  bg.addColorStop(0.5, '#8e1538');
  bg.addColorStop(1, '#1e0614');
  ctx.fillStyle = bg;
  ctx.beginPath(); ctx.ellipse(256, 264 + stomp * 0.3, 152, 156, 0, 0, Math.PI * 2); ctx.fill();

  const swing = frame === 2 ? -84 : stomp * 1.1;
  ctx.fillStyle = '#681228';
  ctx.beginPath(); ctx.ellipse(90, 268 + swing, 54, 114, 0.25, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(422, 280 - swing * 0.4, 48, 100, -0.25, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff0cc';
  for (let i = 0; i < 4; i++) {
    ctx.beginPath(); ctx.moveTo(52, 214 + i * 36 + swing); ctx.lineTo(12, 198 + i * 36 + swing); ctx.lineTo(56, 240 + i * 36 + swing); ctx.fill();
  }

  // Glowing golden arcane rune scars across shoulders
  ctx.strokeStyle = '#ffd700'; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(154, 174); ctx.lineTo(186, 224); ctx.moveTo(358, 174); ctx.lineTo(326, 224); ctx.stroke();

  const hy = 148 + stomp * 0.3;
  ctx.fillStyle = '#5c1228';
  ctx.beginPath(); ctx.ellipse(256, hy, 96, 84, 0, 0, Math.PI * 2); ctx.fill();

  const mr = frame === 2 ? 64 : 50;
  ctx.fillStyle = '#180008';
  ctx.beginPath(); ctx.arc(256, hy + 28, mr, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#ff1744'; ctx.lineWidth = 8; ctx.stroke();

  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const ox = 256 + Math.cos(a) * mr, oy = hy + 28 + Math.sin(a) * mr;
    const ix = 256 + Math.cos(a) * (mr - 28), iy = hy + 28 + Math.sin(a) * (mr - 28);
    const px = -Math.sin(a) * 8, py = Math.cos(a) * 8;
    ctx.fillStyle = '#fff3d6';
    ctx.beginPath(); ctx.moveTo(ox + px, oy + py); ctx.lineTo(ix, iy); ctx.lineTo(ox - px, oy - py); ctx.closePath(); ctx.fill();
  }

  drawGlowingEyeHD(ctx, 204, hy - 28, 16, '#ffd700', '#ffffff');
  drawGlowingEyeHD(ctx, 304, hy - 32, 18, '#ff3d00', '#ffffff');
  return canvas;
}

// 3. BILE-SPITTER: Floating bioluminescent emerald-amethyst painted void wraith
function createSpitterHorrorHD(frame) {
  const { canvas, ctx } = makeCanvas(512, 512);
  const hover = Math.sin(frame * 2.1) * 18;

  for (let i = 0; i < 7; i++) {
    const tx = 136 + i * 40;
    const sway = Math.sin(frame * 2.4 + i) * 32;
    ctx.strokeStyle = i % 2 === 0 ? '#4a148c' : '#1b5e20';
    ctx.lineWidth = 22; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(tx, 304 + hover); ctx.quadraticCurveTo(tx + sway, 396, tx - sway * 0.6, 482); ctx.stroke();
    ctx.strokeStyle = '#76ff03'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(tx, 318 + hover); ctx.quadraticCurveTo(tx + sway, 396, tx - sway * 0.6, 474); ctx.stroke();
  }

  const sac = ctx.createRadialGradient(256, 276 + hover, 16, 256, 276 + hover, 114);
  sac.addColorStop(0, '#f4ff81');
  sac.addColorStop(0.45, '#76ff03');
  sac.addColorStop(0.85, '#00897b');
  sac.addColorStop(1, '#1a0d30');
  ctx.fillStyle = sac;
  ctx.beginPath(); ctx.ellipse(256, 276 + hover, 108, 96, 0, 0, Math.PI * 2); ctx.fill();

  const hy = 132 + hover;
  const sg = ctx.createRadialGradient(256, hy - 16, 16, 256, hy, 96);
  sg.addColorStop(0, '#e0f7fa');
  sg.addColorStop(0.55, '#5e35b1');
  sg.addColorStop(1, '#180a30');
  ctx.fillStyle = sg;
  ctx.beginPath(); ctx.ellipse(256, hy, 84, 92, 0, 0, Math.PI * 2); ctx.fill();

  drawGlowingEyeHD(ctx, 216, hy - 12, 22, '#76ff03', '#ffffff');
  drawGlowingEyeHD(ctx, 296, hy - 12, 22, '#76ff03', '#ffffff');

  ctx.fillStyle = frame === 2 ? '#b2ff59' : '#12240a';
  ctx.beginPath(); ctx.ellipse(256, hy + 44, 64, frame === 2 ? 40 : 26, 0, 0, Math.PI * 2); ctx.fill();
  drawBloodyFangsHD(ctx, 194, hy + 24, 318, hy + 24, 8, 24, 1);
  return canvas;
}

// 4. APEX XENO-TYRANT (BOSS): Towering painted crimson-gold Demon-Tyrant with molten furnace chest!
function createTyrantHorrorHD(frame) {
  const { canvas, ctx } = makeCanvas(512, 512);
  const pulse = frame === 2 ? -20 : frame === 1 ? 12 : 0;

  ctx.fillStyle = 'rgba(10, 2, 20, 0.65)';
  ctx.beginPath(); ctx.ellipse(256, 488, 192, 28, 0, 0, Math.PI * 2); ctx.fill();

  const armW = frame === 2 ? -48 : 16;
  ctx.lineCap = 'round';
  const arms = [
    [164, 228, 48, 124 + armW, 24, 34],
    [348, 228, 464, 124 + armW, 488, 34],
    [164, 284, 42, 296 - armW * 0.5, 28, 398],
    [348, 284, 470, 296 - armW * 0.5, 484, 398],
  ];
  for (const [x0, y0, x1, y1, x2, y2] of arms) {
    ctx.strokeStyle = '#240614'; ctx.lineWidth = 34;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = '#ff3d00'; ctx.lineWidth = 12;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }

  ctx.fillStyle = '#2b0816';
  ctx.fillRect(164, 364, 68, 124);
  ctx.fillRect(280, 364, 68, 124);

  const bg = ctx.createRadialGradient(256, 260 + pulse, 32, 256, 272 + pulse, 168);
  bg.addColorStop(0, '#ff1744');
  bg.addColorStop(0.45, '#880e4f');
  bg.addColorStop(0.85, '#311b92');
  bg.addColorStop(1, '#120520');
  ctx.fillStyle = bg;
  ctx.beginPath(); ctx.ellipse(256, 272 + pulse, 132, 144, 0, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = '#ff6d00';
  ctx.beginPath(); ctx.ellipse(256, 292 + pulse, 78, 58, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff59d';
  ctx.beginPath(); ctx.ellipse(256, 292 + pulse, 44, 28, 0, 0, Math.PI * 2); ctx.fill();
  drawBloodyFangsHD(ctx, 186, 264 + pulse, 326, 264 + pulse, 8, 28, 1);
  drawBloodyFangsHD(ctx, 186, 320 + pulse, 326, 320 + pulse, 8, 28, -1);

  ctx.strokeStyle = '#ffd700'; ctx.lineWidth = 26;
  ctx.beginPath();
  ctx.moveTo(192, 112 + pulse); ctx.quadraticCurveTo(112, 72 + pulse, 128, 12);
  ctx.moveTo(320, 112 + pulse); ctx.quadraticCurveTo(400, 72 + pulse, 384, 12);
  ctx.stroke();

  ctx.fillStyle = '#2d081c';
  ctx.beginPath(); ctx.ellipse(256, 132 + pulse, 88, 76, 0, 0, Math.PI * 2); ctx.fill();
  drawGlowingEyeHD(ctx, 200, 112 + pulse, 18, '#ffd700', '#ffffff');
  drawGlowingEyeHD(ctx, 312, 112 + pulse, 18, '#ffd700', '#ffffff');
  drawGlowingEyeHD(ctx, 256, 86 + pulse, 13, '#ff1744', '#ffffff');

  ctx.fillStyle = '#1a0006';
  ctx.beginPath(); ctx.ellipse(256, 168 + pulse, 60, frame === 2 ? 36 : 22, 0, 0, Math.PI * 2); ctx.fill();
  drawBloodyFangsHD(ctx, 202, 152 + pulse, 310, 152 + pulse, 7, 22, 1);
  return canvas;
}

// 5. XENO-MITE (crawling): Flashy emerald-violet painted crystal arachnid
function createCrawlerBugHD(frame) {
  const { canvas, ctx } = makeCanvas(512, 512);
  const scuttle = frame === 0 ? -24 : frame === 1 ? 24 : -10;
  const leap = frame === 2 ? -54 : 0;

  ctx.fillStyle = 'rgba(10, 4, 24, 0.55)';
  ctx.beginPath(); ctx.ellipse(256, 476, 178, 28, 0, 0, Math.PI * 2); ctx.fill();

  ctx.lineCap = 'round';
  const legs = [
    [192, 336 + leap, 102, 274 + scuttle * 0.7 + leap, 36, 444 + scuttle * 0.4],
    [320, 336 + leap, 410, 274 - scuttle * 0.7 + leap, 476, 444 - scuttle * 0.4],
    [176, 356 + leap, 78, 326 - scuttle + leap, 28, 466 - scuttle * 0.3],
    [336, 356 + leap, 434, 326 + scuttle + leap, 484, 466 + scuttle * 0.3],
    [186, 378 + leap, 108, 368 + scuttle + leap, 74, 482 + scuttle * 0.25],
    [326, 378 + leap, 404, 368 - scuttle + leap, 438, 482 - scuttle * 0.25],
  ];
  for (const [x0, y0, x1, y1, x2, y2] of legs) {
    ctx.strokeStyle = '#18082a'; ctx.lineWidth = 24;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = '#8e24aa'; ctx.lineWidth = 12;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = '#76ff03'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo((x1 + x2) * 0.5, (y1 + y2) * 0.5); ctx.lineTo(x2, y2); ctx.stroke();
  }

  const sacY = 250 + leap + (frame === 1 ? -8 : 4);
  const sacGrad = ctx.createRadialGradient(256, sacY - 18, 16, 256, sacY, 126);
  sacGrad.addColorStop(0, '#f4ff81');
  sacGrad.addColorStop(0.42, '#76ff03');
  sacGrad.addColorStop(0.8, '#00c853');
  sacGrad.addColorStop(1, '#122618');
  ctx.fillStyle = sacGrad;
  ctx.beginPath(); ctx.ellipse(256, sacY, 114, 92, 0, 0, Math.PI * 2); ctx.fill();

  const shellGrad = ctx.createLinearGradient(130, 270 + leap, 382, 415 + leap);
  shellGrad.addColorStop(0, '#6a1b9a');
  shellGrad.addColorStop(0.5, '#ab47bc');
  shellGrad.addColorStop(1, '#24083e');
  ctx.fillStyle = shellGrad;
  ctx.beginPath(); ctx.ellipse(256, 344 + leap, 132, 84, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#00f5ff'; ctx.lineWidth = 5; ctx.stroke();

  const hy = 374 + leap;
  ctx.fillStyle = '#240a42';
  ctx.beginPath(); ctx.ellipse(256, hy, 88, 56, 0, 0, Math.PI * 2); ctx.fill();
  drawGlowingEyeHD(ctx, 212, hy - 14, 16, '#ff1744', '#fff59d');
  drawGlowingEyeHD(ctx, 300, hy - 14, 16, '#ff1744', '#fff59d');
  drawGlowingEyeHD(ctx, 256, hy - 22, 12, '#ffd700', '#ffffff');
  return canvas;
}

// 6. PLASMA WASP (flying): Iridescent sapphire-magenta painted astral hornet
function createWaspBugHD(frame) {
  const { canvas, ctx } = makeCanvas(512, 512);
  const wingLift = frame === 0 ? -78 : frame === 1 ? 56 : -26;
  const bodyBob = frame === 0 ? 10 : frame === 1 ? -12 : -18;

  const drawWing = (side, yOff, lenX, lenY, tilt, colInner, colEdge) => {
    ctx.save();
    ctx.translate(256 + side * 34, 212 + bodyBob + yOff);
    ctx.rotate(side * tilt);
    const wg = ctx.createLinearGradient(0, 0, side * lenX, -lenY);
    wg.addColorStop(0, colInner);
    wg.addColorStop(0.65, colEdge);
    wg.addColorStop(1, 'rgba(255, 255, 255, 0.12)');
    ctx.fillStyle = wg;
    ctx.strokeStyle = 'rgba(230, 255, 255, 0.95)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(side * lenX * 0.45, -lenY * 1.15, side * lenX * 1.05, -lenY * 0.72, side * lenX, lenY * 0.14);
    ctx.bezierCurveTo(side * lenX * 0.65, lenY * 0.55, side * lenX * 0.25, lenY * 0.35, 0, 12);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  };

  const mainTilt = wingLift * 0.0085;
  drawWing(-1, 24, 155, 76, mainTilt * 0.75 + 0.32, 'rgba(255, 42, 165, 0.78)', 'rgba(180, 20, 255, 0.40)');
  drawWing(1, 24, 155, 76, mainTilt * 0.75 + 0.32, 'rgba(255, 42, 165, 0.78)', 'rgba(180, 20, 255, 0.40)');
  drawWing(-1, -4, 215, 118, mainTilt - 0.18, 'rgba(0, 245, 255, 0.84)', 'rgba(0, 140, 255, 0.40)');
  drawWing(1, -4, 215, 118, mainTilt - 0.18, 'rgba(0, 245, 255, 0.84)', 'rgba(0, 140, 255, 0.40)');

  const abGrad = ctx.createRadialGradient(256, 336 + bodyBob, 12, 256, 336 + bodyBob, 108);
  abGrad.addColorStop(0, '#ff2a9d');
  abGrad.addColorStop(0.5, '#6a1b9a');
  abGrad.addColorStop(1, '#1a062c');
  ctx.fillStyle = abGrad;
  ctx.beginPath(); ctx.ellipse(256, 334 + bodyBob, 66, 94, 0, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = '#ffd700';
  for (let i = 0; i < 3; i++) {
    ctx.beginPath(); ctx.ellipse(256, 294 + i * 32 + bodyBob, 54 - i * 10, 9, 0, 0, Math.PI * 2); ctx.fill();
  }

  ctx.fillStyle = '#00f5ff';
  ctx.beginPath(); ctx.moveTo(240, 418 + bodyBob); ctx.lineTo(256, 482 + bodyBob); ctx.lineTo(272, 418 + bodyBob); ctx.closePath(); ctx.fill();

  const hy = 160 + bodyBob;
  ctx.fillStyle = '#240b42';
  ctx.beginPath(); ctx.arc(256, hy, 64, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#ff2a9d'; ctx.lineWidth = 4; ctx.stroke();
  drawGlowingEyeHD(ctx, 220, hy - 4, 24, '#ffd700', '#ffffff');
  drawGlowingEyeHD(ctx, 292, hy - 4, 24, '#ffd700', '#ffffff');
  drawBloodyFangsHD(ctx, 224, hy + 34, 288, hy + 34, 4, frame === 2 ? 32 : 22, 1);
  return canvas;
}

// Painted Arcane Vanguard Marine (multiplayer teammate)
function createTacticalMarineHD(frame) {
  const { canvas, ctx } = makeCanvas(512, 512);
  const step = frame === 0 ? -12 : 12;

  ctx.fillStyle = 'rgba(0,0,0,0.48)';
  ctx.beginPath(); ctx.ellipse(256, 480, 88, 20, 0, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = '#283593';
  ctx.fillRect(192, 324 + step * 0.5, 48, 156);
  ctx.fillRect(272, 324 - step * 0.5, 48, 156);

  ctx.fillStyle = '#3949ab';
  ctx.beginPath(); ctx.roundRect(168, 172, 176, 168, 24); ctx.fill();
  ctx.strokeStyle = '#ffd700'; ctx.lineWidth = 7; ctx.stroke();

  ctx.fillStyle = '#1a1030';
  ctx.fillRect(184, 252, 196, 34);
  ctx.fillStyle = '#00f5ff';
  ctx.fillRect(228, 258, 64, 10);

  ctx.fillStyle = '#3f51b5';
  ctx.beginPath(); ctx.arc(256, 112, 56, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#ffd700'; ctx.lineWidth = 5; ctx.stroke();
  ctx.fillStyle = '#00f5ff';
  ctx.beginPath(); ctx.roundRect(210, 94, 92, 34, 10); ctx.fill();
  return canvas;
}
