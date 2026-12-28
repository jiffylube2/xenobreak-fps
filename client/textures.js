// Procedural Vibrant Arcade Arena Textures & Grotesque Horror Alien Sprite Generator
// Generates crisp Canvas2D textures uploaded directly into WebGL — zero external image URLs.

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { canvas: c, ctx: c.getContext('2d') };
}

export function createArenaTextures() {
  return {
    wall: createNeonWallTexture(),
    floor: createArcadeFloorTexture(),
    crate: createHazardCrateTexture(),
    pillar: createNeonPillarTexture(),
    platform: createPlatformTexture(),
    ramp: createRampTexture(),
    armory: createArmoryKioskTexture(),
    portal: createAlienPortalTexture(),
    bloodDecal: createBloodDecalTexture(),
    ichorDecal: createIchorDecalTexture(),
    particle: createSoftParticleTexture(),
    acidOrb: createAcidOrbTexture(),
    grenade: createGrenadeTexture(),
    // Multi-frame grotesque, vicious, ugly alien sprites!
    alien_skitter: [0, 1, 2].map((f) => createSkitterSprite(f)),
    alien_mauler: [0, 1, 2].map((f) => createMaulerSprite(f)),
    alien_spitter: [0, 1, 2].map((f) => createSpitterSprite(f)),
    alien_tyrant: [0, 1, 2].map((f) => createTyrantSprite(f)),
    human_marine: [0, 1].map((f) => createHumanMarineSprite(f)),
  };
}

function createNeonWallTexture() {
  const { canvas, ctx } = makeCanvas(256, 256);
  // Deep vivid slate-indigo metallic base (tints vibrantly per wall!)
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#2a3554');
  grad.addColorStop(0.5, '#1d263f');
  grad.addColorStop(1, '#141a2e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Armor plating panels
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 3;
  ctx.strokeRect(8, 8, 240, 112);
  ctx.strokeRect(8, 134, 114, 112);
  ctx.strokeRect(134, 134, 114, 112);

  // High-contrast vibrant glowing neon trim stripes (takes vertex tint cleanly!)
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 118, 256, 12);
  ctx.fillStyle = 'rgba(255,255,255,0.38)';
  ctx.fillRect(0, 112, 256, 24);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 12, 256, 5);
  ctx.fillRect(0, 242, 256, 8);

  // Diagonal hazard stencil band near bottom
  ctx.save();
  ctx.beginPath();
  ctx.rect(8, 212, 240, 24);
  ctx.clip();
  ctx.fillStyle = '#1b2033';
  ctx.fillRect(8, 212, 240, 24);
  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  for (let x = -32; x < 280; x += 28) {
    ctx.beginPath();
    ctx.moveTo(x, 236);
    ctx.lineTo(x + 14, 212);
    ctx.lineTo(x + 26, 212);
    ctx.lineTo(x + 12, 236);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Rivets & tech vents
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  for (let x = 22; x < 245; x += 36) {
    ctx.beginPath();
    ctx.arc(x, 28, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#0c1020';
  for (let y = 152; y < 198; y += 10) {
    ctx.fillRect(24, y, 80, 5);
    ctx.fillRect(150, y, 80, 5);
  }
  return canvas;
}

function createArcadeFloorTexture() {
  const { canvas, ctx } = makeCanvas(256, 256);
  // Crisp tactical steel-blue floor tiles with glowing cyan/magenta micro-grid
  ctx.fillStyle = '#182235';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle metallic tile squares
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#1d2940' : '#162033';
      ctx.fillRect(x * 64 + 2, y * 64 + 2, 60, 60);
    }
  }

  // Tactile grip diamond specks
  ctx.fillStyle = 'rgba(120, 220, 255, 0.08)';
  for (let y = 16; y < 256; y += 32) {
    for (let x = 16; x < 256; x += 32) {
      ctx.fillRect(x - 3, y - 1, 6, 2);
      ctx.fillRect(x - 1, y - 3, 2, 6);
    }
  }

  // Vibrant arcade neon seam lines
  ctx.strokeStyle = 'rgba(0, 240, 255, 0.34)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, 254, 254);
  ctx.strokeStyle = 'rgba(255, 42, 157, 0.22)';
  ctx.beginPath();
  ctx.moveTo(128, 0); ctx.lineTo(128, 256);
  ctx.moveTo(0, 128); ctx.lineTo(256, 128);
  ctx.stroke();

  return canvas;
}

function createHazardCrateTexture() {
  const { canvas, ctx } = makeCanvas(256, 256);
  ctx.fillStyle = '#252d44';
  ctx.fillRect(0, 0, 256, 256);

  // Outer glowing colored frame (white so vertex tint colors it vibrantly!)
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 14;
  ctx.strokeRect(10, 10, 236, 236);

  // Diagonal tech bracing
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.moveTo(24, 24); ctx.lineTo(232, 232);
  ctx.moveTo(232, 24); ctx.lineTo(24, 232);
  ctx.stroke();

  // Center core plate
  ctx.fillStyle = '#14192b';
  ctx.fillRect(68, 68, 120, 120);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 5;
  ctx.strokeRect(72, 72, 112, 112);

  // Center glowing chevron emblem
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(128, 92);
  ctx.lineTo(164, 148);
  ctx.lineTo(144, 148);
  ctx.lineTo(128, 122);
  ctx.lineTo(112, 148);
  ctx.lineTo(92, 148);
  ctx.closePath();
  ctx.fill();

  return canvas;
}

function createNeonPillarTexture() {
  const { canvas, ctx } = makeCanvas(256, 256);
  ctx.fillStyle = '#171d33';
  ctx.fillRect(0, 0, 256, 256);

  // Vertical glowing energy conduits
  const g = ctx.createLinearGradient(0, 0, 256, 0);
  g.addColorStop(0, 'rgba(255,255,255,0.12)');
  g.addColorStop(0.2, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.32, 'rgba(255,255,255,0.12)');
  g.addColorStop(0.68, 'rgba(255,255,255,0.12)');
  g.addColorStop(0.8, 'rgba(255,255,255,0.95)');
  g.addColorStop(1, 'rgba(255,255,255,0.12)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);

  // Horizontal armored ribs
  ctx.fillStyle = '#101526';
  for (let y = 0; y < 256; y += 64) {
    ctx.fillRect(0, y, 256, 14);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(0, y + 14, 256, 4);
    ctx.fillStyle = '#101526';
  }
  return canvas;
}

function createPlatformTexture() {
  const { canvas, ctx } = makeCanvas(256, 256);
  ctx.fillStyle = '#1e2b45';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 244, 244);

  // Perforated catwalk grate
  ctx.fillStyle = '#0f1729';
  for (let y = 26; y < 230; y += 22) {
    for (let x = 26; x < 230; x += 22) {
      ctx.fillRect(x, y, 12, 12);
    }
  }
  return canvas;
}

function createRampTexture() {
  const { canvas, ctx } = makeCanvas(256, 256);
  ctx.fillStyle = '#1b263d';
  ctx.fillRect(0, 0, 256, 256);

  // Glowing neon chevron treads showing walk direction
  for (let x = 24; x < 256; x += 64) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(x, 24);
    ctx.lineTo(x + 28, 128);
    ctx.lineTo(x, 232);
    ctx.stroke();
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 256, 12);
  ctx.fillRect(0, 244, 256, 12);
  return canvas;
}

function createArmoryKioskTexture() {
  const { canvas, ctx } = makeCanvas(256, 256);
  ctx.fillStyle = '#14172a';
  ctx.fillRect(0, 0, 256, 256);

  // Glowing gold/cyan terminal bezel
  ctx.strokeStyle = '#ffe600';
  ctx.lineWidth = 12;
  ctx.strokeRect(8, 8, 240, 240);

  // Screen inner glow
  const g = ctx.createLinearGradient(0, 28, 0, 175);
  g.addColorStop(0, '#003854');
  g.addColorStop(1, '#091830');
  ctx.fillStyle = g;
  ctx.fillRect(24, 28, 208, 146);

  ctx.fillStyle = '#00f5ff';
  ctx.font = 'bold 28px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('ARMORY', 128, 72);

  ctx.fillStyle = '#ffe600';
  ctx.font = 'bold 20px monospace';
  ctx.fillText('UPGRADES', 128, 108);

  ctx.fillStyle = '#ff2a9d';
  ctx.font = 'bold 17px monospace';
  ctx.fillText('[E] / [B] SHOP', 128, 148);

  // Illuminated keypad buttons
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#00f5ff' : '#ffae00';
    ctx.fillRect(36 + i * 48, 194, 34, 24);
  }
  return canvas;
}

function createAlienPortalTexture() {
  const { canvas, ctx } = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);
  const cx = 128, cy = 128;

  // Outer toxic pulsating aura
  const g = ctx.createRadialGradient(cx, cy, 12, cx, cy, 122);
  g.addColorStop(0, 'rgba(255, 250, 90, 0.98)');
  g.addColorStop(0.28, 'rgba(130, 255, 0, 0.88)');
  g.addColorStop(0.58, 'rgba(220, 0, 120, 0.78)');
  g.addColorStop(0.84, 'rgba(75, 0, 90, 0.45)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, 122, 0, Math.PI * 2);
  ctx.fill();

  // Organic bio-flesh tendrils around rift
  ctx.strokeStyle = '#ff1766';
  ctx.lineWidth = 6;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 32, cy + Math.sin(a) * 32);
    ctx.quadraticCurveTo(
      cx + Math.cos(a + 0.35) * 76,
      cy + Math.sin(a + 0.35) * 76,
      cx + Math.cos(a) * 112,
      cy + Math.sin(a) * 112
    );
    ctx.stroke();
  }
  return canvas;
}

function createBloodDecalTexture() {
  const { canvas, ctx } = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);
  const cx = 128, cy = 128;

  // Glossy arterial crimson splatter with organic droplets
  const g = ctx.createRadialGradient(cx, cy, 8, cx, cy, 86);
  g.addColorStop(0, 'rgba(135, 0, 14, 0.96)');
  g.addColorStop(0.5, 'rgba(205, 6, 28, 0.9)');
  g.addColorStop(0.85, 'rgba(165, 0, 18, 0.65)');
  g.addColorStop(1, 'rgba(110, 0, 10, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const r = 48 + Math.sin(i * 3.7) * 24 + Math.cos(i * 5.3) * 16;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();

  // Scattered radial blood drops
  for (let i = 0; i < 32; i++) {
    const a = (i * 2.39996) % (Math.PI * 2);
    const d = 55 + ((i * 37) % 62);
    const r = 4 + ((i * 13) % 12);
    ctx.fillStyle = i % 3 === 0 ? 'rgba(235, 16, 38, 0.9)' : 'rgba(148, 0, 18, 0.85)';
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r * 1.35, r * 0.8, a, 0, Math.PI * 2);
    ctx.fill();
  }

  // Wet specular blood highlight
  ctx.fillStyle = 'rgba(255, 140, 150, 0.28)';
  ctx.beginPath();
  ctx.ellipse(cx - 16, cy - 18, 22, 11, -0.4, 0, Math.PI * 2);
  ctx.fill();
  return canvas;
}

function createIchorDecalTexture() {
  const { canvas, ctx } = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);
  const cx = 128, cy = 128;

  // Mixed vivid red blood + alien neon-lime toxic ichor splatter
  const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, 92);
  g.addColorStop(0, 'rgba(205, 0, 32, 0.95)');
  g.addColorStop(0.55, 'rgba(165, 255, 0, 0.78)');
  g.addColorStop(1, 'rgba(80, 190, 0, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    const r = 52 + Math.sin(i * 4.1) * 26;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  return canvas;
}

function createSoftParticleTexture() {
  const { canvas, ctx } = makeCanvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 3, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.85)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return canvas;
}

function createAcidOrbTexture() {
  const { canvas, ctx } = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 58);
  g.addColorStop(0, '#f4ff81');
  g.addColorStop(0.35, '#76ff03');
  g.addColorStop(0.7, '#00c853');
  g.addColorStop(1, 'rgba(0, 200, 83, 0)');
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
  g.addColorStop(0.35, '#00f0ff');
  g.addColorStop(0.7, '#ff2a9d');
  g.addColorStop(1, 'rgba(255,42,157,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(64, 64, 48, 0, Math.PI * 2);
  ctx.fill();
  return canvas;
}

// =========================================================================
// GROTESQUE, VICIOUS, UGLY, SCARY ALIEN SPRITE PAINTERS (256x256, 3 frames)
// =========================================================================

function drawJaggedTeeth(ctx, x0, y0, x1, y1, count, size, dir = 1) {
  ctx.fillStyle = '#f5ecd2';
  ctx.strokeStyle = '#3b0910';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const tx = x0 + (x1 - x0) * t;
    const ty = y0 + (y1 - y0) * t;
    const w = ((x1 - x0) / count) * 0.48;
    ctx.beginPath();
    ctx.moveTo(tx - w, ty);
    ctx.lineTo(tx + (i % 2 === 0 ? 1.5 : -1.5), ty + dir * size * (0.75 + (i % 3) * 0.22));
    ctx.lineTo(tx + w, ty);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

function drawGlowingEye(ctx, x, y, r, outerColor, coreColor) {
  // Sunken dark bruised socket
  ctx.fillStyle = '#18040e';
  ctx.beginPath();
  ctx.ellipse(x, y, r * 1.45, r * 1.2, 0.2, 0, Math.PI * 2);
  ctx.fill();

  const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r * 1.1);
  g.addColorStop(0, coreColor);
  g.addColorStop(0.55, outerColor);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r * 1.1, 0, Math.PI * 2);
  ctx.fill();

  // Slit pupil
  ctx.fillStyle = '#0a0005';
  ctx.beginPath();
  ctx.ellipse(x, y, r * 0.18, r * 0.65, 0, 0, Math.PI * 2);
  ctx.fill();
}

// 1. SKITTERFIEND: Hunched, sinewy pale-violet & sickly yellow-green horror with 5 bloodshot eyes & split fangs
function createSkitterSprite(frame) {
  const { canvas, ctx } = makeCanvas(256, 256);
  const stride = frame === 0 ? -12 : frame === 1 ? 12 : 0;
  const lunge = frame === 2 ? -18 : 0;

  // Ground dark contact shadow
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  ctx.beginPath();
  ctx.ellipse(128, 240, 62, 12, 0, 0, Math.PI * 2);
  ctx.fill();

  // Six spindly insectoid-flesh legs with bloody talons
  ctx.lineCap = 'round';
  const legs = [
    [98, 148, 46, 178 + stride, 28, 236],
    [158, 148, 210, 178 - stride, 228, 236],
    [104, 168, 66, 200 - stride * 0.7, 56, 242],
    [152, 168, 190, 200 + stride * 0.7, 200, 242],
  ];
  for (const [x0, y0, x1, y1, x2, y2] of legs) {
    ctx.strokeStyle = '#331229';
    ctx.lineWidth = 14;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = '#75335c';
    ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    // Bloody claw tip
    ctx.strokeStyle = '#ff1744';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(x2, y2 - 12); ctx.lineTo(x2, y2 + 4); ctx.stroke();
  }

  // Slashing fore-scythes raised menacingly
  const clawLift = frame === 2 ? -36 : Math.sin(frame * 2.2) * 14;
  ctx.strokeStyle = '#2d0c22';
  ctx.lineWidth = 15;
  ctx.beginPath();
  ctx.moveTo(92, 126 + lunge); ctx.lineTo(44, 92 + clawLift); ctx.lineTo(64, 52 + clawLift);
  ctx.moveTo(164, 126 + lunge); ctx.lineTo(212, 92 - clawLift * 0.5); ctx.lineTo(192, 52 - clawLift * 0.5);
  ctx.stroke();

  ctx.strokeStyle = '#b4e835';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(44, 92 + clawLift); ctx.lineTo(64, 52 + clawLift);
  ctx.moveTo(212, 92 - clawLift * 0.5); ctx.lineTo(192, 52 - clawLift * 0.5);
  ctx.stroke();

  // Hunched twisted spine & rib torso
  const bodyGrad = ctx.createRadialGradient(128, 126 + lunge, 10, 128, 138 + lunge, 66);
  bodyGrad.addColorStop(0, '#9e476e');
  bodyGrad.addColorStop(0.55, '#591e42');
  bodyGrad.addColorStop(1, '#22091c');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.ellipse(128, 138 + lunge, 48, 52, 0.1, 0, Math.PI * 2);
  ctx.fill();

  // Exposed gruesome rib lines & crimson gore chest
  ctx.fillStyle = '#9e0022';
  ctx.beginPath();
  ctx.ellipse(128, 146 + lunge, 24, 30, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#e8dfc5';
  ctx.lineWidth = 4;
  for (let i = 0; i < 4; i++) {
    const ry = 128 + i * 11 + lunge;
    ctx.beginPath();
    ctx.moveTo(100, ry); ctx.quadraticCurveTo(128, ry + 7, 156, ry);
    ctx.stroke();
  }

  // Grotesque bulbous asymmetrical alien head
  const headY = 78 + lunge;
  const hGrad = ctx.createRadialGradient(122, headY - 12, 8, 128, headY, 52);
  hGrad.addColorStop(0, '#b5c758');
  hGrad.addColorStop(0.45, '#6a385b');
  hGrad.addColorStop(1, '#240b1d');
  ctx.fillStyle = hGrad;
  ctx.beginPath();
  ctx.moveTo(82, headY + 12);
  ctx.bezierCurveTo(72, headY - 38, 114, headY - 56, 134, headY - 46);
  ctx.bezierCurveTo(166, headY - 52, 184, headY - 22, 174, headY + 18);
  ctx.bezierCurveTo(156, headY + 46, 98, headY + 46, 82, headY + 12);
  ctx.fill();

  // Ugly festering tumors/veins on cranium
  ctx.fillStyle = '#c6ff00';
  ctx.beginPath(); ctx.arc(104, headY - 28, 8, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(154, headY - 20, 6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ff1744';
  ctx.beginPath(); ctx.arc(140, headY - 32, 5, 0, Math.PI * 2); ctx.fill();

  // 5 asymmetrical terrifying glowing eyes!
  drawGlowingEye(ctx, 102, headY - 8, 9, '#ff1744', '#fff59d');
  drawGlowingEye(ctx, 152, headY - 6, 10, '#ff1744', '#fff59d');
  drawGlowingEye(ctx, 126, headY - 18, 7, '#ffea00', '#ffffff');
  drawGlowingEye(ctx, 113, headY + 2, 5, '#ff1744', '#ffea00');
  drawGlowingEye(ctx, 142, headY + 3, 5, '#ff1744', '#ffea00');

  // Split screaming mandible jaw dripping toxic saliva
  const jawOpen = frame === 2 ? 22 : 12;
  ctx.fillStyle = '#33000d';
  ctx.beginPath();
  ctx.ellipse(128, headY + 24, 34, 14 + jawOpen * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Raw crimson gums + jagged teeth
  drawJaggedTeeth(ctx, 96, headY + 14, 160, headY + 14, 7, 13, 1);
  drawJaggedTeeth(ctx, 98, headY + 32 + jawOpen * 0.4, 158, headY + 32 + jawOpen * 0.4, 6, 12, -1);

  // Dripping toxic acid drool strands
  ctx.strokeStyle = '#aeea00';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(114, headY + 26); ctx.lineTo(112, headY + 56);
  ctx.moveTo(142, headY + 28); ctx.lineTo(146, headY + 62);
  ctx.stroke();

  return canvas;
}

// 2. GORE-MAULER: Massive bloated flesh-hulk with giant circular toothed lamprey maw & bone club
function createMaulerSprite(frame) {
  const { canvas, ctx } = makeCanvas(256, 256);
  const stomp = frame === 0 ? -7 : frame === 1 ? 7 : -12;

  ctx.fillStyle = 'rgba(0,0,0,0.48)';
  ctx.beginPath();
  ctx.ellipse(128, 242, 82, 14, 0, 0, Math.PI * 2);
  ctx.fill();

  // Thick stumpy legs
  ctx.fillStyle = '#471522';
  ctx.fillRect(72, 178 + stomp * 0.4, 38, 64);
  ctx.fillRect(146, 178 - stomp * 0.4, 38, 64);
  ctx.fillStyle = '#801e33';
  ctx.fillRect(78, 184 + stomp * 0.4, 24, 54);
  ctx.fillRect(152, 184 - stomp * 0.4, 24, 54);

  // Giant asymmetrical hulk torso
  const bg = ctx.createRadialGradient(128, 118, 18, 128, 132, 96);
  bg.addColorStop(0, '#c43b4b');
  bg.addColorStop(0.55, '#6b162a');
  bg.addColorStop(1, '#260712');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(128, 132 + stomp * 0.3, 76, 78, 0, 0, Math.PI * 2);
  ctx.fill();

  // Mutated giant left bone-club arm (swings up on attack frame 2!)
  const swing = frame === 2 ? -42 : stomp * 1.1;
  ctx.fillStyle = '#5c1426';
  ctx.beginPath();
  ctx.ellipse(46, 134 + swing, 26, 56, 0.25, 0, Math.PI * 2);
  ctx.fill();
  // Jagged bone spikes bursting from arm
  ctx.fillStyle = '#f2e8cf';
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(26, 108 + i * 18 + swing);
    ctx.lineTo(8, 100 + i * 18 + swing);
    ctx.lineTo(28, 120 + i * 18 + swing);
    ctx.fill();
  }

  // Right clawed meat arm
  ctx.fillStyle = '#6b182c';
  ctx.beginPath();
  ctx.ellipse(210, 140 - swing * 0.4, 24, 50, -0.25, 0, Math.PI * 2);
  ctx.fill();

  // Bursting neon-yellow pustules across bloated shoulders
  const pustules = [[78, 86, 11], [176, 92, 13], [166, 154, 9], [86, 162, 10]];
  for (const [px, py, pr] of pustules) {
    ctx.fillStyle = '#380915';
    ctx.beginPath(); ctx.arc(px, py, pr + 3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#d4ff00';
    ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(px - pr * 0.3, py - pr * 0.3, pr * 0.25, 0, Math.PI * 2); ctx.fill();
  }

  // Exposed broken ribcage & pulsating crimson heart cavity
  ctx.fillStyle = '#4a000f';
  ctx.beginPath();
  ctx.ellipse(128, 154, 42, 34, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#efe5cb';
  ctx.lineWidth = 6;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(86, 136 + i * 12);
    ctx.lineTo(116, 140 + i * 12);
    ctx.moveTo(170, 136 + i * 12);
    ctx.lineTo(140, 140 + i * 12);
    ctx.stroke();
  }

  // Ugly sunken hunched skull with massive circular lamprey jaw!
  const hy = 74 + stomp * 0.3;
  ctx.fillStyle = '#521524';
  ctx.beginPath();
  ctx.ellipse(128, hy, 48, 42, 0, 0, Math.PI * 2);
  ctx.fill();

  // Giant circular screaming lamprey maw filled with concentric teeth!
  const mr = frame === 2 ? 32 : 25;
  ctx.fillStyle = '#1f0007';
  ctx.beginPath();
  ctx.arc(128, hy + 14, mr, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ff1744';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Ring of inward-pointing razor fangs
  ctx.fillStyle = '#fff5dc';
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const ox = 128 + Math.cos(a) * mr;
    const oy = hy + 14 + Math.sin(a) * mr;
    const ix = 128 + Math.cos(a) * (mr - 13);
    const iy = hy + 14 + Math.sin(a) * (mr - 13);
    const px = -Math.sin(a) * 4;
    const py = Math.cos(a) * 4;
    ctx.beginPath();
    ctx.moveTo(ox + px, oy + py);
    ctx.lineTo(ix, iy);
    ctx.lineTo(ox - px, oy - py);
    ctx.closePath();
    ctx.fill();
  }

  // Asymmetrical angry tiny beady glowing eyes above the maw
  drawGlowingEye(ctx, 102, hy - 14, 8, '#ffea00', '#ffffff');
  drawGlowingEye(ctx, 152, hy - 16, 10, '#ff3d00', '#ffff00');
  drawGlowingEye(ctx, 132, hy - 22, 6, '#ff1744', '#ffffff');

  return canvas;
}

// 3. BILE-SPITTER: Floating/hunched tentacled nightmare with glowing toxic sac & lipless fang skull
function createSpitterSprite(frame) {
  const { canvas, ctx } = makeCanvas(256, 256);
  const hover = Math.sin(frame * 2.1) * 10;

  // Writhing purple-green tentacles underneath
  for (let i = 0; i < 6; i++) {
    const tx = 74 + i * 22;
    const sway = Math.sin(frame * 2.4 + i) * 16;
    ctx.strokeStyle = i % 2 === 0 ? '#3d1559' : '#1b5e20';
    ctx.lineWidth = 11;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(tx, 152 + hover);
    ctx.quadraticCurveTo(tx + sway, 198, tx - sway * 0.6, 240);
    ctx.stroke();

    ctx.strokeStyle = '#76ff03';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(tx, 160 + hover);
    ctx.quadraticCurveTo(tx + sway, 198, tx - sway * 0.6, 236);
    ctx.stroke();
  }

  // Bloated translucent glowing acid bile sac in chest!
  const sacGlow = ctx.createRadialGradient(128, 138 + hover, 8, 128, 138 + hover, 56);
  sacGlow.addColorStop(0, '#f4ff81');
  sacGlow.addColorStop(0.45, '#76ff03');
  sacGlow.addColorStop(0.85, '#1b5e20');
  sacGlow.addColorStop(1, '#220b36');
  ctx.fillStyle = sacGlow;
  ctx.beginPath();
  ctx.ellipse(128, 138 + hover, 54, 48, 0, 0, Math.PI * 2);
  ctx.fill();

  // Dark organic rib veins stretching across the glowing bile sac
  ctx.strokeStyle = '#2d0c3d';
  ctx.lineWidth = 5;
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo(128 + i * 18, 94 + hover);
    ctx.quadraticCurveTo(128 + i * 28, 138 + hover, 128 + i * 15, 182 + hover);
    ctx.stroke();
  }

  // Melted lipless elongated skull head
  const hy = 66 + hover;
  const sg = ctx.createRadialGradient(128, hy - 8, 8, 128, hy, 48);
  sg.addColorStop(0, '#d8e8c8');
  sg.addColorStop(0.6, '#5c6b4d');
  sg.addColorStop(1, '#21142b');
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.ellipse(128, hy, 42, 46, 0, 0, Math.PI * 2);
  ctx.fill();

  // Deep hollow eye craters with vivid neon-green pinpoints
  drawGlowingEye(ctx, 108, hy - 6, 12, '#76ff03', '#ffffff');
  drawGlowingEye(ctx, 148, hy - 6, 12, '#76ff03', '#ffffff');

  // Wide lipless grinning acid mouth (glows bright on spit frame 2!)
  ctx.fillStyle = frame === 2 ? '#c6ff00' : '#1b2e0a';
  ctx.beginPath();
  ctx.ellipse(128, hy + 22, 32, frame === 2 ? 20 : 13, 0, 0, Math.PI * 2);
  ctx.fill();
  drawJaggedTeeth(ctx, 98, hy + 12, 158, hy + 12, 7, 11, 1);
  drawJaggedTeeth(ctx, 100, hy + 32, 156, hy + 32, 6, 10, -1);

  return canvas;
}

// 4. APEX XENO-TYRANT (BOSS): Towering 4-armed horned nightmare with glowing furnace chest maw
function createTyrantSprite(frame) {
  const { canvas, ctx } = makeCanvas(256, 256);
  const pulse = frame === 2 ? -10 : frame === 1 ? 6 : 0;

  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.beginPath();
  ctx.ellipse(128, 244, 96, 14, 0, 0, Math.PI * 2);
  ctx.fill();

  // 4 huge scythe limbs fanning out dramatically
  const armW = frame === 2 ? -24 : 8;
  ctx.lineCap = 'round';
  const arms = [
    [82, 114, 24, 62 + armW, 14, 18],
    [174, 114, 232, 62 + armW, 242, 18],
    [82, 142, 22, 148 - armW * 0.5, 16, 198],
    [174, 142, 234, 148 - armW * 0.5, 240, 198],
  ];
  for (const [x0, y0, x1, y1, x2, y2] of arms) {
    ctx.strokeStyle = '#240514';
    ctx.lineWidth = 18;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = '#ff1744';
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }

  // Thick armored alien legs
  ctx.fillStyle = '#330a1e';
  ctx.fillRect(82, 182, 34, 62);
  ctx.fillRect(140, 182, 34, 62);

  // Colossal muscular tyrant body
  const bg = ctx.createRadialGradient(128, 130 + pulse, 16, 128, 136 + pulse, 84);
  bg.addColorStop(0, '#ff3d00');
  bg.addColorStop(0.35, '#8c0d30');
  bg.addColorStop(0.75, '#3b0924');
  bg.addColorStop(1, '#14030d');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(128, 136 + pulse, 66, 72, 0, 0, Math.PI * 2);
  ctx.fill();

  // Glowing furnace chest-maw full of crooked teeth!
  ctx.fillStyle = '#ff9100';
  ctx.beginPath();
  ctx.ellipse(128, 146 + pulse, 38, 28, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff59d';
  ctx.beginPath();
  ctx.ellipse(128, 146 + pulse, 22, 14, 0, 0, Math.PI * 2);
  ctx.fill();
  drawJaggedTeeth(ctx, 94, 132 + pulse, 162, 132 + pulse, 7, 13, 1);
  drawJaggedTeeth(ctx, 94, 160 + pulse, 162, 160 + pulse, 7, 13, -1);

  // Twin giant curved demon-bone horns
  ctx.strokeStyle = '#f2e3c6';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(96, 56 + pulse); ctx.quadraticCurveTo(56, 36 + pulse, 64, 6);
  ctx.moveTo(160, 56 + pulse); ctx.quadraticCurveTo(200, 36 + pulse, 192, 6);
  ctx.stroke();

  // Armored tyrant head with 6 blazing eyes & screaming jaws
  ctx.fillStyle = '#2d0618';
  ctx.beginPath();
  ctx.ellipse(128, 66 + pulse, 44, 38, 0, 0, Math.PI * 2);
  ctx.fill();

  // Crown of 6 blazing orange/gold eyes
  drawGlowingEye(ctx, 100, 56 + pulse, 9, '#ffea00', '#ffffff');
  drawGlowingEye(ctx, 156, 56 + pulse, 9, '#ffea00', '#ffffff');
  drawGlowingEye(ctx, 114, 48 + pulse, 7, '#ff3d00', '#ffff00');
  drawGlowingEye(ctx, 142, 48 + pulse, 7, '#ff3d00', '#ffff00');
  drawGlowingEye(ctx, 128, 42 + pulse, 6, '#ffffff', '#ffea00');
  drawGlowingEye(ctx, 128, 62 + pulse, 5, '#ff1744', '#ffffff');

  ctx.fillStyle = '#240008';
  ctx.beginPath();
  ctx.ellipse(128, 84 + pulse, 30, frame === 2 ? 18 : 11, 0, 0, Math.PI * 2);
  ctx.fill();
  drawJaggedTeeth(ctx, 102, 76 + pulse, 154, 76 + pulse, 6, 10, 1);

  return canvas;
}

// HUMAN SQUADMATE SPRITE (for multiplayer players visible in the 3D arena!)
function createHumanMarineSprite(frame) {
  const { canvas, ctx } = makeCanvas(256, 256);
  const step = frame === 0 ? -6 : 6;

  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath();
  ctx.ellipse(128, 240, 44, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  // Armored tactical legs
  ctx.fillStyle = '#1b2b4a';
  ctx.fillRect(96, 162 + step * 0.5, 24, 78);
  ctx.fillRect(136, 162 - step * 0.5, 24, 78);
  ctx.fillStyle = '#00f0ff';
  ctx.fillRect(102, 186 + step * 0.5, 12, 6);
  ctx.fillRect(142, 186 - step * 0.5, 12, 6);

  // Chest exo-armor
  ctx.fillStyle = '#253c66';
  ctx.beginPath();
  ctx.roundRect(84, 86, 88, 84, 14);
  ctx.fill();
  ctx.strokeStyle = '#00f0ff';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Glowing reactor core on chest
  ctx.fillStyle = '#00f0ff';
  ctx.beginPath();
  ctx.arc(128, 120, 11, 0, Math.PI * 2);
  ctx.fill();

  // Tactical pulse rifle held across chest
  ctx.fillStyle = '#141926';
  ctx.fillRect(92, 126, 98, 16);
  ctx.fillStyle = '#ffae00';
  ctx.fillRect(114, 129, 44, 5);

  // Helmet + vibrant glowing neon visor
  ctx.fillStyle = '#dce8ff';
  ctx.beginPath();
  ctx.arc(128, 56, 28, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#00f0ff';
  ctx.beginPath();
  ctx.roundRect(105, 46, 46, 18, 6);
  ctx.fill();

  return canvas;
}
