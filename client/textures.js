// 1024x1024 Hyper-Realistic PBR Industrial Military-Horror Procedural Textures
// Paired with Tangent-Space Normal + Roughness Maps (RGB = Normal, A = Roughness)
// Zero external image URLs — weathered steel, wet reflective concrete, rust, grime, and wet arterial blood.

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { canvas: c, ctx: c.getContext('2d', { willReadFrequently: true }) };
}

// Fast deterministic PRNG
function makeRng(seed) {
  let s = (seed * 9301 + 49297) % 233280;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

// Generates multi-scale photographic concrete/metal surface grain directly into pixel buffer
function applyPhotographicMicroGrain(ctx, w, h, seed = 1, strength = 14, warmTint = 0) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  let x = (seed * 374761393) | 1;
  for (let i = 0; i < d.length; i += 4) {
    // Fast xorshift32 micro-grain
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    const n = ((x & 255) / 255 - 0.5) * strength;
    const r = d[i] + n + warmTint * (n * 0.25);
    const g = d[i + 1] + n;
    const b = d[i + 2] + n - warmTint * (n * 0.18);
    d[i] = r < 0 ? 0 : r > 255 ? 255 : r;
    d[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
    d[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
  }
  ctx.putImageData(img, 0, 0);
}

// Realistic surface weathering: pitting, rust oxidation blooms, condensation streaks, oil & micro-scratches
function applyWeathering(ctx, w, h, seed = 1, grimeCount = 520, dripCount = 42, scratchCount = 90) {
  const rand = makeRng(seed);
  ctx.save();

  // Multi-scale mineral pitting & grime blotches
  for (let i = 0; i < grimeCount; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = 1.2 + rand() * (w * 0.012);
    const mode = rand();
    if (mode < 0.58) {
      ctx.fillStyle = `rgba(6, 8, 12, ${0.05 + rand() * 0.16})`;
    } else if (mode < 0.78) {
      ctx.fillStyle = `rgba(82, 36, 16, ${0.04 + rand() * 0.11})`;
    } else {
      ctx.fillStyle = `rgba(182, 194, 208, ${0.025 + rand() * 0.065})`;
    }
    ctx.beginPath();
    ctx.ellipse(x, y, r * (0.7 + rand() * 0.7), r * (0.7 + rand() * 0.7), rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Vertical water seepage, rust trails & hydraulic oil leaks
  for (let i = 0; i < dripCount; i++) {
    const x = rand() * w;
    const y = rand() * h * 0.78;
    const len = w * (0.06 + rand() * 0.28);
    const rw = 2 + rand() * (w * 0.014);
    const isRust = rand() > 0.48;
    const g = ctx.createLinearGradient(x, y, x, y + len);
    g.addColorStop(0, isRust ? 'rgba(98, 42, 18, 0.28)' : 'rgba(6, 9, 14, 0.34)');
    g.addColorStop(0.6, isRust ? 'rgba(66, 26, 10, 0.14)' : 'rgba(10, 14, 18, 0.16)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, rw, len);
  }

  // Fine brushed metallic & concrete abrasion scratches
  for (let i = 0; i < scratchCount; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const a = (rand() - 0.5) * 1.6;
    const l = 12 + rand() * (w * 0.085);
    ctx.strokeStyle = rand() > 0.3 ? 'rgba(218, 228, 242, 0.11)' : 'rgba(8, 10, 14, 0.22)';
    ctx.lineWidth = 0.8 + rand() * 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }

  ctx.restore();
}

// Converts a 1024x1024 albedo canvas + optional roughness painter into a crisp 512x512 Tangent-Space
// Normal (RGB) + Roughness (Alpha) texture using seamless wrapping Sobel gradients!
function createNormalRoughnessMap(albedoCanvas, opts = {}) {
  const size = opts.size || 512;
  const bumpStrength = opts.bumpStrength !== undefined ? opts.bumpStrength : 3.2;
  const baseRoughness = opts.baseRoughness !== undefined ? opts.baseRoughness : 0.72;
  const roughContrast = opts.roughContrast !== undefined ? opts.roughContrast : 0.24;
  const invertRough = Boolean(opts.invertRough);

  const { canvas: srcC, ctx: srcCtx } = makeCanvas(size, size);
  srcCtx.drawImage(albedoCanvas, 0, 0, size, size);
  const srcData = srcCtx.getImageData(0, 0, size, size).data;

  // Optional custom roughness mask painter (white = rough matte, black = mirror wet/polished)
  let roughMaskData = null;
  if (typeof opts.paintRoughness === 'function') {
    const { canvas: rc, ctx: rctx } = makeCanvas(size, size);
    const baseByte = Math.round(Math.max(0, Math.min(1, baseRoughness)) * 255);
    rctx.fillStyle = `rgb(${baseByte},${baseByte},${baseByte})`;
    rctx.fillRect(0, 0, size, size);
    opts.paintRoughness(rctx, size);
    roughMaskData = rctx.getImageData(0, 0, size, size).data;
    rc.width = 0;
    rc.height = 0;
  }

  // Extract height field from luminance
  const height = new Float32Array(size * size);
  for (let i = 0, p = 0; i < height.length; i++, p += 4) {
    height[i] = (srcData[p] * 0.299 + srcData[p + 1] * 0.587 + srcData[p + 2] * 0.114) / 255.0;
  }

  const { canvas: outC, ctx: outCtx } = makeCanvas(size, size);
  const outImg = outCtx.createImageData(size, size);
  const out = outImg.data;
  const mask = size - 1; // Power-of-two seamless wrap

  for (let y = 0; y < size; y++) {
    const ym = (y - 1) & mask;
    const yp = (y + 1) & mask;
    const rowM = ym * size;
    const row0 = y * size;
    const rowP = yp * size;

    for (let x = 0; x < size; x++) {
      const xm = (x - 1) & mask;
      const xp = (x + 1) & mask;

      const tl = height[rowM + xm];
      const tc = height[rowM + x];
      const tr = height[rowM + xp];
      const ml = height[row0 + xm];
      const mc = height[row0 + x];
      const mr = height[row0 + xp];
      const bl = height[rowP + xm];
      const bc = height[rowP + x];
      const br = height[rowP + xp];

      // 3x3 Sobel filter for smooth, noise-resistant tangent normals
      const dx = (tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl);
      const dy = (bl + 2.0 * bc + br) - (tl + 2.0 * tc + tr);

      let nx = -dx * bumpStrength;
      let ny = -dy * bumpStrength;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (row0 + x) * 4;
      out[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);

      let rough;
      if (roughMaskData) {
        const maskR = roughMaskData[idx] / 255.0;
        rough = maskR + (0.5 - mc) * roughContrast * 0.45;
      } else {
        const lumDelta = invertRough ? (mc - 0.35) : (0.35 - mc);
        rough = baseRoughness + lumDelta * roughContrast;
      }
      out[idx + 3] = Math.round(Math.max(0.06, Math.min(0.98, rough)) * 255);
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  srcC.width = 0;
  srcC.height = 0;
  return outC;
}

export function createArenaTextures() {
  const wall = createFacilityWallHD();
  const floor = createWetConcreteFloorHD();
  const ceiling = createIndustrialCeilingHD();
  const crate = createMilitaryBarricadeHD();
  const pillar = createContainmentPillarHD();
  const platform = createSteelGratePlatformHD();
  const ramp = createIndustrialRampHD();
  const armory = createBlacksiteArmoryHD();

  // Paired PBR Tangent-Space Normal (RGB) + Roughness (Alpha) maps for every arena surface!
  const normalMaps = {
    wall: createNormalRoughnessMap(wall, {
      bumpStrength: 3.6,
      baseRoughness: 0.54,
      roughContrast: 0.30,
      paintRoughness: (ctx, s) => {
        // Upper steel bulkhead panels are semi-gloss painted/damp metal; lower concrete dado is matte
        ctx.fillStyle = 'rgb(112,112,112)';
        ctx.fillRect(0, 0, s, Math.round(s * 0.72));
        // Glossy dried/wet blood smear patch catches realistic specular glints
        const bg = ctx.createRadialGradient(s * 0.62, s * 0.45, 4, s * 0.62, s * 0.45, s * 0.16);
        bg.addColorStop(0, 'rgb(34,34,34)');
        bg.addColorStop(1, 'rgba(112,112,112,0)');
        ctx.fillStyle = bg;
        ctx.beginPath(); ctx.arc(s * 0.62, s * 0.45, s * 0.16, 0, Math.PI * 2); ctx.fill();
        // Lower concrete dado is rough matte
        ctx.fillStyle = 'rgb(212,212,212)';
        ctx.fillRect(0, Math.round(s * 0.76), s, Math.round(s * 0.24));
      },
    }),
    floor: createNormalRoughnessMap(floor, {
      bumpStrength: 3.1,
      baseRoughness: 0.78,
      roughContrast: 0.28,
      paintRoughness: (ctx, s) => {
        // Subtle slab-by-slab concrete roughness variation + glossy steel drainage grate
        ctx.fillStyle = 'rgb(202,202,202)';
        ctx.fillRect(0, 0, s, s);
        for (let y = 0; y < 4; y++) {
          for (let x = 0; x < 4; x++) {
            const v = 186 + ((x * 7 + y * 11) % 3) * 14;
            ctx.fillStyle = `rgb(${v},${v},${v})`;
            ctx.fillRect(x * (s / 4) + 3, y * (s / 4) + 3, s / 4 - 6, s / 4 - 6);
          }
        }
        // Polished steel drain grate
        ctx.fillStyle = 'rgb(64,64,64)';
        ctx.fillRect(Math.round(s * 0.533), Math.round(s * 0.035), Math.round(s * 0.184), Math.round(s * 0.184));
      },
    }),
    ceiling: createNormalRoughnessMap(ceiling, {
      bumpStrength: 3.4,
      baseRoughness: 0.76,
      roughContrast: 0.24,
    }),
    crate: createNormalRoughnessMap(crate, {
      bumpStrength: 4.2,
      baseRoughness: 0.56,
      roughContrast: 0.28,
    }),
    pillar: createNormalRoughnessMap(pillar, {
      bumpStrength: 3.8,
      baseRoughness: 0.50,
      roughContrast: 0.32,
    }),
    platform: createNormalRoughnessMap(platform, {
      bumpStrength: 4.5,
      baseRoughness: 0.38,
      roughContrast: 0.32,
    }),
    ramp: createNormalRoughnessMap(ramp, {
      bumpStrength: 4.4,
      baseRoughness: 0.42,
      roughContrast: 0.30,
    }),
    armory: createNormalRoughnessMap(armory, {
      bumpStrength: 2.8,
      baseRoughness: 0.36,
      roughContrast: 0.28,
      paintRoughness: (ctx, s) => {
        ctx.fillStyle = 'rgb(110,110,110)';
        ctx.fillRect(0, 0, s, s);
        // Glossy armored CRT monitor glass
        ctx.fillStyle = 'rgb(28,28,28)';
        ctx.fillRect(Math.round(s * 0.085), Math.round(s * 0.094), Math.round(s * 0.83), Math.round(s * 0.566));
      },
    }),
  };

  return {
    wall,
    floor,
    ceiling,
    crate,
    pillar,
    platform,
    ramp,
    armory,
    normalMaps,
    portal: createFleshBreachRiftHD(),
    floorBreach: createFloorBreachFissureHD(),
    bloodDecal: createArterialBloodDecalHD(0),
    bloodDecal2: createArterialBloodDecalHD(1),
    ichorDecal: createIchorSplatterDecalHD(),
    particle: createSoftParticleTexture(),
    acidOrb: createAcidOrbTexture(),
    grenade: createGrenadeTexture(),
    iceGrenade: createIceGrenadeTexture(),
    iceRing: createIceRingTexture(),
    shockGrenade: createShockGrenadeTexture(),
    shockRing: createShockRingTexture(),
    gasCan: createGasCanTexture(),
    gasPool: createGasPoolTexture(),
    fireFlame: createFireFlameTexture(),
    cigarette: createCigaretteTexture(),
    maxAmmo: createMaxAmmoCrateHD(),
    maxHealth: createMaxHealthDropHD(),
    nukeBomb: createNukeBombDropHD(),
    megaPowerup: createMegaPowerupDropHD(),
    rpgRocket: createRpgRocketTexture(),
    bloodGash: createWallBloodGashTexture(),
    bloodFlow: createBloodFlowStreamTexture(),
    bloodPoolBottomless: createBottomlessBloodPoolTexture(),
  };
}

// 1024x1024 Weathered Dark-Horror Blacksite Bulkhead Wall with Rivets, Chipped Paint, Blood Smears & Hazard Strip
function createFacilityWallHD() {
  const S = 1024;
  const { canvas, ctx } = makeCanvas(S, S);
  const g = ctx.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, '#2a3039');
  g.addColorStop(0.45, '#1f252d');
  g.addColorStop(0.82, '#151920');
  g.addColorStop(1, '#0d1015');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);

  // Fine directional brushed steel rolling grain
  for (let y = 0; y < S; y += 3) {
    ctx.fillStyle = (y % 6 === 0) ? 'rgba(255,255,255,0.022)' : 'rgba(0,0,0,0.075)';
    ctx.fillRect(0, y, S, 1.5);
  }

  // Heavy recessed armored bulkhead panels (4 columns with bevels, weld seams & recessed rivets)
  for (let col = 0; col < 4; col++) {
    const x = col * 256;
    ctx.fillStyle = col % 2 === 0 ? 'rgba(255,255,255,0.024)' : 'rgba(0,0,0,0.065)';
    ctx.fillRect(x + 8, 56, 240, 652);

    // Deep recessed seam shadow
    ctx.strokeStyle = '#07090d';
    ctx.lineWidth = 7;
    ctx.strokeRect(x + 4, 52, 248, 660);

    // Crisp metallic top & left bevel catch-lights (also feeds normal map!)
    ctx.fillStyle = 'rgba(185, 204, 224, 0.14)';
    ctx.fillRect(x + 10, 58, 236, 5);
    ctx.fillStyle = 'rgba(160, 178, 198, 0.08)';
    ctx.fillRect(x + 10, 58, 4, 648);

    // Horizontal welded reinforcement seam halfway down each panel
    ctx.fillStyle = '#0b0e13';
    ctx.fillRect(x + 10, 382, 236, 5);
    ctx.fillStyle = 'rgba(175, 192, 210, 0.12)';
    ctx.fillRect(x + 10, 387, 236, 3);

    // Recessed corroded steel hex bolts along panel edges
    for (let ry = 84; ry <= 680; ry += 84) {
      for (const rx of [x + 24, x + 232]) {
        // Rust halo around rivet
        const rg = ctx.createRadialGradient(rx, ry, 2, rx, ry, 14);
        rg.addColorStop(0, 'rgba(96, 40, 16, 0.34)');
        rg.addColorStop(1, 'rgba(96, 40, 16, 0)');
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.arc(rx, ry, 14, 0, Math.PI * 2); ctx.fill();

        // Drop shadow + raised machined steel rivet head + specular glint
        ctx.fillStyle = '#06080b';
        ctx.beginPath(); ctx.arc(rx + 2, ry + 2, 6.2, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#4e5866';
        ctx.beginPath(); ctx.arc(rx, ry, 5.0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(220, 232, 245, 0.42)';
        ctx.beginPath(); ctx.arc(rx - 1.5, ry - 1.5, 1.8, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  // Subtle industrial sector stencil
  ctx.fillStyle = 'rgba(170, 184, 198, 0.16)';
  ctx.font = 'bold 34px monospace';
  ctx.fillText('SEC-09 // BSL-4', 36, 152);
  ctx.font = 'bold 20px monospace';
  ctx.fillStyle = 'rgba(195, 58, 52, 0.28)';
  ctx.fillText('CONTAINMENT BULKHEAD', 36, 184);

  // Dried & glistening horror blood hand-drag smear + deep beast claw gouges
  const smear = ctx.createRadialGradient(636, 448, 16, 636, 464, 152);
  smear.addColorStop(0, 'rgba(92, 4, 10, 0.62)');
  smear.addColorStop(0.55, 'rgba(62, 2, 8, 0.36)');
  smear.addColorStop(1, 'rgba(30, 0, 4, 0)');
  ctx.fillStyle = smear;
  ctx.beginPath(); ctx.ellipse(636, 464, 148, 116, 0.3, 0, Math.PI * 2); ctx.fill();
  for (let d = 0; d < 7; d++) {
    ctx.fillStyle = d % 2 === 0 ? 'rgba(84, 3, 9, 0.52)' : 'rgba(54, 1, 6, 0.45)';
    ctx.fillRect(558 + d * 26, 470, 6 + (d % 3) * 3, 84 + (d * 39) % 146);
  }
  // Bare metal scratch highlight inside claw gouges
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = 'rgba(185, 200, 218, 0.25)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(164 + i * 30, 264 + i * 16);
    ctx.lineTo(316 + i * 28, 428 + i * 12);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(10, 3, 5, 0.85)';
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(164 + i * 30, 264 + i * 16);
    ctx.lineTo(316 + i * 28, 428 + i * 12);
    ctx.stroke();
  }

  // Upper armored conduit pipe rail & mounting brackets
  ctx.fillStyle = '#0f1319';
  ctx.fillRect(0, 0, S, 48);
  const pipeG = ctx.createLinearGradient(0, 28, 0, 44);
  pipeG.addColorStop(0, '#5a6675');
  pipeG.addColorStop(0.5, '#2b323b');
  pipeG.addColorStop(1, '#10141a');
  ctx.fillStyle = pipeG;
  ctx.fillRect(0, 28, S, 16);
  for (let bx = 64; bx < S; bx += 256) {
    ctx.fillStyle = '#1d232c';
    ctx.fillRect(bx, 18, 18, 30);
    ctx.fillStyle = 'rgba(200,215,230,0.22)';
    ctx.fillRect(bx + 2, 20, 4, 26);
  }

  // Recessed dark utility channel + sinister crimson containment LED strip
  ctx.fillStyle = '#0b0e13';
  ctx.fillRect(0, 712, S, 68);
  ctx.fillStyle = '#3d1014';
  ctx.fillRect(0, 736, S, 12);
  ctx.fillStyle = '#b91c1c';
  for (let x = 48; x < S; x += 256) {
    ctx.fillRect(x, 736, 92, 12);
  }

  // Lower reinforced poured-concrete dado + weathered yellow/black caution stripe
  ctx.fillStyle = '#1b2027';
  ctx.fillRect(0, 780, S, 244);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 788, S, 52);
  ctx.clip();
  ctx.fillStyle = '#73591b';
  ctx.fillRect(0, 788, S, 52);
  ctx.fillStyle = '#0d1014';
  for (let x = -80; x < S + 96; x += 80) {
    ctx.beginPath();
    ctx.moveTo(x, 840); ctx.lineTo(x + 40, 840); ctx.lineTo(x + 72, 788); ctx.lineTo(x + 32, 788);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  applyWeathering(ctx, S, S, 11, 640, 56, 110);
  applyPhotographicMicroGrain(ctx, S, S, 101, 13, 0.2);
  return canvas;
}

// 1024x1024 Damp Dark-Horror Cracked Concrete Floor with Reflective Water/Oil Puddles & Dried Blood Stains
function createWetConcreteFloorHD() {
  const S = 1024;
  const { canvas, ctx } = makeCanvas(S, S);
  ctx.fillStyle = '#1a1f26';
  ctx.fillRect(0, 0, S, S);

  // Concrete aggregate variation across 4x4 heavy poured slabs
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const shade = ((x * 3 + y * 5) % 4);
      ctx.fillStyle = shade === 0 ? '#20262e' : shade === 1 ? '#1a1f26' : shade === 2 ? '#242b34' : '#1d222a';
      ctx.fillRect(x * 256 + 4, y * 256 + 4, 248, 248);

      // Deep dark expansion joint seam
      ctx.strokeStyle = '#090c10';
      ctx.lineWidth = 7;
      ctx.strokeRect(x * 256 + 2, y * 256 + 2, 252, 252);

      // Chamfered wet slab edge catch-light
      ctx.strokeStyle = 'rgba(170, 188, 208, 0.075)';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(x * 256 + 8, y * 256 + 8, 240, 240);
    }
  }

  // Recessed floor drainage grate in one slab corner for photorealistic industrial detail
  ctx.fillStyle = '#0a0d12';
  ctx.fillRect(546, 36, 188, 188);
  ctx.strokeStyle = '#3b4450';
  ctx.lineWidth = 8;
  ctx.strokeRect(546, 36, 188, 188);
  for (let gx = 564; gx < 726; gx += 18) {
    ctx.fillStyle = '#2c3440';
    ctx.fillRect(gx, 44, 7, 172);
    ctx.fillStyle = 'rgba(200, 218, 236, 0.14)';
    ctx.fillRect(gx, 44, 2, 172);
  }

  // Subtle organic damp aggregate tone modulation (large puddles are driven in world-space by shader!)
  const damp = ctx.createLinearGradient(0, 0, S, S);
  damp.addColorStop(0, 'rgba(6, 9, 14, 0.14)');
  damp.addColorStop(0.5, 'rgba(18, 22, 28, 0.04)');
  damp.addColorStop(1, 'rgba(6, 9, 14, 0.14)');
  ctx.fillStyle = damp;
  ctx.fillRect(0, 0, S, S);

  // Jagged deep stress fractures across poured concrete slabs
  ctx.strokeStyle = 'rgba(6, 8, 12, 0.78)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(128, 184); ctx.lineTo(236, 288); ctx.lineTo(312, 272); ctx.lineTo(416, 376); ctx.lineTo(468, 456);
  ctx.moveTo(236, 288); ctx.lineTo(204, 374);
  ctx.moveTo(792, 624); ctx.lineTo(704, 728); ctx.lineTo(744, 824); ctx.lineTo(690, 916);
  ctx.stroke();

  // Worn faded yellow tactical perimeter floor marking
  ctx.strokeStyle = 'rgba(148, 110, 42, 0.24)';
  ctx.lineWidth = 8;
  ctx.strokeRect(18, 18, S - 36, S - 36);

  applyWeathering(ctx, S, S, 23, 760, 24, 120);
  applyPhotographicMicroGrain(ctx, S, S, 202, 16, -0.1);
  return canvas;
}

// 1024x1024 Subterranean Ribbed Concrete & Industrial Cable-Tray Ceiling
function createIndustrialCeilingHD() {
  const S = 1024;
  const { canvas, ctx } = makeCanvas(S, S);
  ctx.fillStyle = '#12151b';
  ctx.fillRect(0, 0, S, S);

  // Coffered dark reinforced concrete ribs
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const rx = x * 256, ry = y * 256;
      ctx.fillStyle = '#181c24';
      ctx.fillRect(rx + 18, ry + 18, 220, 220);
      ctx.strokeStyle = '#090b0f';
      ctx.lineWidth = 10;
      ctx.strokeRect(rx + 14, ry + 14, 228, 228);
      ctx.strokeStyle = 'rgba(140, 158, 178, 0.08)';
      ctx.lineWidth = 3;
      ctx.strokeRect(rx + 24, ry + 24, 208, 208);
    }
  }

  // Overhead insulated steel cable conduits & ventilation ducting
  for (let y = 112; y < S; y += 512) {
    ctx.fillStyle = '#0c0f14';
    ctx.fillRect(0, y - 10, S, 52);
    ctx.fillStyle = '#2b333e';
    ctx.fillRect(0, y, S, 14);
    ctx.fillRect(0, y + 20, S, 12);
    ctx.fillStyle = 'rgba(180, 198, 218, 0.14)';
    ctx.fillRect(0, y + 2, S, 3);
    ctx.fillRect(0, y + 22, S, 2);
  }

  applyWeathering(ctx, S, S, 89, 520, 18, 60);
  applyPhotographicMicroGrain(ctx, S, S, 303, 14, 0);
  return canvas;
}

// 1024x1024 Weathered Dark Military Supply Crate / Ballistic Barricade
function createMilitaryBarricadeHD() {
  const S = 1024;
  const { canvas, ctx } = makeCanvas(S, S);
  const bg = ctx.createLinearGradient(0, 0, S, S);
  bg.addColorStop(0, '#3a4233');
  bg.addColorStop(0.5, '#2b3226');
  bg.addColorStop(1, '#1c2119');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, S, S);

  // Heavy dark forged steel perimeter frame
  ctx.strokeStyle = '#1b2026';
  ctx.lineWidth = 60;
  ctx.strokeRect(30, 30, S - 60, S - 60);
  ctx.strokeStyle = '#090b0f';
  ctx.lineWidth = 12;
  ctx.strokeRect(6, 6, S - 12, S - 12);
  ctx.strokeRect(60, 60, S - 120, S - 120);
  // Chipped bare-steel edge highlight on frame
  ctx.strokeStyle = 'rgba(190, 204, 218, 0.16)';
  ctx.lineWidth = 4;
  ctx.strokeRect(66, 66, S - 132, S - 132);

  // Horizontal stamped corrugated armor ribs
  for (let y = 132; y < S - 132; y += 108) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.fillRect(72, y, S - 144, 32);
    ctx.fillStyle = 'rgba(195, 208, 185, 0.12)';
    ctx.fillRect(72, y + 32, S - 144, 8);
  }

  // Diagonal structural X-brace
  ctx.strokeStyle = '#20261e';
  ctx.lineWidth = 44;
  ctx.beginPath();
  ctx.moveTo(80, 80); ctx.lineTo(S - 80, S - 80);
  ctx.moveTo(S - 80, 80); ctx.lineTo(80, S - 80);
  ctx.stroke();

  // Center stenciled ballistic spec plate
  ctx.fillStyle = '#161a20';
  ctx.fillRect(308, 392, 408, 240);
  ctx.strokeStyle = '#47525e';
  ctx.lineWidth = 8;
  ctx.strokeRect(308, 392, 408, 240);

  ctx.fillStyle = 'rgba(198, 180, 132, 0.78)';
  ctx.font = 'bold 56px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('BIO-09', 512, 492);
  ctx.font = 'bold 34px monospace';
  ctx.fillStyle = 'rgba(198, 52, 46, 0.86)';
  ctx.fillText('QUARANTINE', 512, 568);

  // Machined corner hex bolts
  for (const cx of [36, S - 36]) {
    for (const cy of [36, S - 36]) {
      ctx.fillStyle = '#090b0f';
      ctx.beginPath(); ctx.arc(cx + 3, cy + 3, 15, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#5a6572';
      ctx.beginPath(); ctx.arc(cx, cy, 13, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(230,240,250,0.4)';
      ctx.beginPath(); ctx.arc(cx - 4, cy - 4, 4, 0, Math.PI * 2); ctx.fill();
    }
  }

  applyWeathering(ctx, S, S, 31, 560, 34, 110);
  applyPhotographicMicroGrain(ctx, S, S, 404, 15, 0.3);
  return canvas;
}

// 1024x1024 Reinforced Dark Concrete & Corroded Steel Structural Containment Pillar
function createContainmentPillarHD() {
  const S = 1024;
  const { canvas, ctx } = makeCanvas(S, S);
  const g = ctx.createLinearGradient(0, 0, S, 0);
  g.addColorStop(0, '#14181e');
  g.addColorStop(0.22, '#2a313b');
  g.addColorStop(0.5, '#343c47');
  g.addColorStop(0.78, '#262c35');
  g.addColorStop(1, '#12151b');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);

  // Vertical rolled steel I-beam flanges with bevel highlights
  ctx.fillStyle = '#0e1117';
  ctx.fillRect(108, 0, 68, S);
  ctx.fillRect(848, 0, 68, S);
  ctx.fillStyle = 'rgba(195, 212, 230, 0.14)';
  ctx.fillRect(176, 0, 12, S);
  ctx.fillRect(836, 0, 12, S);

  // Bolted steel collar bands
  for (let y = 0; y < S; y += 256) {
    ctx.fillStyle = '#1b2028';
    ctx.fillRect(0, y, S, 52);
    ctx.fillStyle = 'rgba(200, 215, 232, 0.16)';
    ctx.fillRect(0, y + 4, S, 6);
    ctx.strokeStyle = '#07090d';
    ctx.lineWidth = 6;
    ctx.strokeRect(0, y, S, 52);
    for (let bx = 48; bx < S; bx += 128) {
      ctx.fillStyle = '#525d6b';
      ctx.beginPath(); ctx.arc(bx, y + 26, 7, 0, Math.PI * 2); ctx.fill();
    }
  }

  // Worn crimson/black bio-hazard collar near base
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 824, S, 60);
  ctx.clip();
  ctx.fillStyle = '#781d1d';
  ctx.fillRect(0, 824, S, 60);
  ctx.fillStyle = '#0d1015';
  for (let x = -80; x < S + 96; x += 72) {
    ctx.beginPath();
    ctx.moveTo(x, 884); ctx.lineTo(x + 36, 884); ctx.lineTo(x + 68, 824); ctx.lineTo(x + 32, 824);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  applyWeathering(ctx, S, S, 43, 560, 48, 96);
  applyPhotographicMicroGrain(ctx, S, S, 505, 14, 0.1);
  return canvas;
}

// 1024x1024 Industrial Perforated Diamond-Plate Steel Catwalk Platform
function createSteelGratePlatformHD() {
  const S = 1024;
  const { canvas, ctx } = makeCanvas(S, S);
  ctx.fillStyle = '#20262e';
  ctx.fillRect(0, 0, S, S);

  // Heavy bolted steel deck perimeter + worn ochre caution border
  ctx.strokeStyle = '#6f551f';
  ctx.lineWidth = 28;
  ctx.strokeRect(18, 18, S - 36, S - 36);
  ctx.strokeStyle = '#0a0d11';
  ctx.lineWidth = 8;
  ctx.strokeRect(36, 36, S - 72, S - 72);

  // Crisp industrial steel grating cells with metallic catch-lights
  for (let y = 64; y < S - 64; y += 64) {
    for (let x = 64; x < S - 64; x += 64) {
      ctx.fillStyle = '#0b0e13';
      ctx.fillRect(x + 8, y + 8, 44, 44);
      ctx.fillStyle = 'rgba(180, 198, 218, 0.18)';
      ctx.fillRect(x + 4, y + 4, 52, 4);
      ctx.fillRect(x + 4, y + 4, 4, 52);
    }
  }
  applyWeathering(ctx, S, S, 51, 460, 22, 95);
  applyPhotographicMicroGrain(ctx, S, S, 606, 13, 0);
  return canvas;
}

// 1024x1024 Anti-Slip Ribbed Dark Steel Loading Ramp
function createIndustrialRampHD() {
  const S = 1024;
  const { canvas, ctx } = makeCanvas(S, S);
  ctx.fillStyle = '#1f252d';
  ctx.fillRect(0, 0, S, S);

  // Raised anti-slip metallic traction treads
  for (let x = 40; x < S; x += 72) {
    ctx.fillStyle = '#0d1016';
    ctx.fillRect(x, 48, 28, S - 96);
    ctx.fillStyle = 'rgba(195, 210, 228, 0.18)';
    ctx.fillRect(x + 28, 48, 8, S - 96);
  }
  // Worn steel hazard edge rails
  ctx.fillStyle = '#6e541e';
  ctx.fillRect(0, 0, S, 40);
  ctx.fillRect(0, S - 40, S, 40);
  ctx.fillStyle = '#0c0f14';
  for (let x = 0; x < S; x += 96) {
    ctx.fillRect(x, 0, 44, 40);
    ctx.fillRect(x + 48, S - 40, 44, 40);
  }
  applyWeathering(ctx, S, S, 67, 420, 26, 85);
  applyPhotographicMicroGrain(ctx, S, S, 707, 13, 0);
  return canvas;
}

// 1024x1024 Realistic Blacksite Military Armory Terminal
function createBlacksiteArmoryHD() {
  const S = 1024;
  const { canvas, ctx } = makeCanvas(S, S);
  ctx.fillStyle = '#262c36';
  ctx.fillRect(0, 0, S, S);

  // Brushed gunmetal armored bezel
  ctx.strokeStyle = '#525d6b';
  ctx.lineWidth = 36;
  ctx.strokeRect(20, 20, S - 40, S - 40);
  ctx.strokeStyle = '#0f1318';
  ctx.lineWidth = 10;
  ctx.strokeRect(40, 40, S - 80, S - 80);

  // Recessed tactical CRT screen with subtle phosphor vignette
  const g = ctx.createLinearGradient(0, 96, 0, 680);
  g.addColorStop(0, '#0e221e');
  g.addColorStop(0.5, '#091816');
  g.addColorStop(1, '#060f10');
  ctx.fillStyle = g;
  ctx.fillRect(88, 96, 848, 580);
  ctx.strokeStyle = '#3d4d56';
  ctx.lineWidth = 10;
  ctx.strokeRect(88, 96, 848, 580);

  // Crisp phosphor CRT scanlines
  ctx.fillStyle = 'rgba(0, 255, 180, 0.045)';
  for (let y = 104; y < 668; y += 8) ctx.fillRect(96, y, 832, 2.5);

  ctx.fillStyle = '#e6b445';
  ctx.font = 'bold 80px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('ARMORY // S-09', 512, 264);
  ctx.fillStyle = '#7dd3fc';
  ctx.font = 'bold 54px monospace';
  ctx.fillText('TACTICAL ORDNANCE', 512, 384);
  ctx.fillStyle = '#dbeafe';
  ctx.font = 'bold 42px monospace';
  ctx.fillText('[E] / [B] WEAPONS & GEAR', 512, 544);

  // Hardware status LEDs & ammo locker latches
  const cols = ['#22c55e', '#eab308', '#38bdf8', '#ef4444'];
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = '#161b22';
    ctx.fillRect(144 + i * 192, 756, 148, 136);
    ctx.strokeStyle = '#526173';
    ctx.lineWidth = 6;
    ctx.strokeRect(144 + i * 192, 756, 148, 136);
    const lg = ctx.createRadialGradient(218 + i * 192, 824, 4, 218 + i * 192, 824, 34);
    lg.addColorStop(0, '#ffffff');
    lg.addColorStop(0.35, cols[i]);
    lg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = lg;
    ctx.beginPath(); ctx.arc(218 + i * 192, 824, 34, 0, Math.PI * 2); ctx.fill();
  }
  applyWeathering(ctx, S, S, 79, 260, 14, 52);
  applyPhotographicMicroGrain(ctx, S, S, 808, 10, 0);
  return canvas;
}

// 512x512 Dark Visceral Containment Breach Portal (Crimson/Obsidian Bio-Rift)
function createFleshBreachRiftHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const cx = 256, cy = 256;

  const g = ctx.createRadialGradient(cx, cy, 12, cx, cy, 240);
  g.addColorStop(0, 'rgba(255, 232, 195, 0.98)');
  g.addColorStop(0.22, 'rgba(225, 28, 34, 0.96)');
  g.addColorStop(0.55, 'rgba(92, 10, 16, 0.88)');
  g.addColorStop(0.82, 'rgba(24, 6, 10, 0.56)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(cx, cy, 240, 0, Math.PI * 2); ctx.fill();

  ctx.lineCap = 'round';
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(235, 42, 38, 0.78)' : 'rgba(115, 14, 18, 0.82)';
    ctx.lineWidth = 6 + (i % 3) * 3;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 40, cy + Math.sin(a) * 40);
    ctx.quadraticCurveTo(
      cx + Math.cos(a + 0.42) * 142,
      cy + Math.sin(a + 0.42) * 142,
      cx + Math.cos(a - 0.14) * 226,
      cy + Math.sin(a - 0.14) * 226
    );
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

  // Smooth translucent wet sheen halo soaking into floor/wall
  const halo = ctx.createRadialGradient(cx, cy, 40, cx, cy, 240);
  halo.addColorStop(0, 'rgba(84, 2, 10, 0.62)');
  halo.addColorStop(0.55, 'rgba(128, 5, 16, 0.34)');
  halo.addColorStop(0.84, 'rgba(72, 2, 8, 0.14)');
  halo.addColorStop(1, 'rgba(35, 0, 4, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, 240, 0, Math.PI * 2);
  ctx.fill();

  // Silky-smooth organic pooled liquid blood body (quadratic Bezier contour — zero jagged polygon corners)
  const g = ctx.createRadialGradient(cx - 18, cy - 22, 10, cx, cy, 206);
  g.addColorStop(0, 'rgba(42, 0, 6, 0.99)');
  g.addColorStop(0.28, 'rgba(116, 3, 14, 0.99)');
  g.addColorStop(0.60, 'rgba(168, 6, 18, 0.97)');
  g.addColorStop(0.86, 'rgba(124, 3, 12, 0.88)');
  g.addColorStop(1, 'rgba(60, 0, 8, 0)');
  ctx.fillStyle = g;
  const lobeCount = 24;
  const pts = [];
  for (let i = 0; i < lobeCount; i++) {
    const a = (i / lobeCount) * Math.PI * 2;
    const r = 132 + Math.sin(a * 3 + variant * 1.6) * 28 + Math.cos(a * 5 + variant * 0.9) * 16 + Math.sin(a * 7) * 8;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  ctx.beginPath();
  for (let i = 0; i < lobeCount; i++) {
    const cur = pts[i];
    const next = pts[(i + 1) % lobeCount];
    const midX = (cur[0] + next[0]) * 0.5;
    const midY = (cur[1] + next[1]) * 0.5;
    if (i === 0) {
      const prev = pts[lobeCount - 1];
      ctx.moveTo((prev[0] + cur[0]) * 0.5, (prev[1] + cur[1]) * 0.5);
    }
    ctx.quadraticCurveTo(cur[0], cur[1], midX, midY);
  }
  ctx.closePath();
  ctx.fill();

  // Smooth liquid surface-tension rim sheen
  ctx.strokeStyle = 'rgba(210, 24, 38, 0.42)';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Smooth tapered glossy cast-off liquid ribbons
  for (let i = 0; i < 34; i++) {
    const a = rand() * Math.PI * 2;
    const startR = 54 + rand() * 34;
    const len = 120 + rand() * 118;
    const w = 2.8 + rand() * 8.0;
    const sx = cx + Math.cos(a) * startR;
    const sy = cy + Math.sin(a) * startR;
    const ex = cx + Math.cos(a) * len;
    const ey = cy + Math.sin(a) * len;
    const streakGrad = ctx.createLinearGradient(sx, sy, ex, ey);
    streakGrad.addColorStop(0, 'rgba(96, 2, 10, 0.95)');
    streakGrad.addColorStop(0.65, 'rgba(176, 8, 22, 0.92)');
    streakGrad.addColorStop(1, 'rgba(110, 3, 12, 0.22)');
    ctx.strokeStyle = streakGrad;
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    const midA = a + (rand() - 0.5) * 0.14;
    ctx.quadraticCurveTo(cx + Math.cos(midA) * (len * 0.56), cy + Math.sin(midA) * (len * 0.56), ex, ey);
    ctx.stroke();

    // Smooth glistening terminal bead with pinpoint highlight
    ctx.fillStyle = 'rgba(158, 5, 18, 0.95)';
    ctx.beginPath();
    ctx.ellipse(ex, ey, w * 0.92, w * 0.58, a, 0, Math.PI * 2);
    ctx.fill();
    if (w > 5.0) {
      ctx.fillStyle = 'rgba(255, 238, 240, 0.65)';
      ctx.beginPath();
      ctx.ellipse(ex - 1.5, ey - 1.5, w * 0.34, w * 0.18, a - 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Smooth glossy satellite droplets with mirror-wet reflections
  for (let i = 0; i < 110; i++) {
    const a = rand() * Math.PI * 2;
    const d = 104 + rand() * 142;
    const r = 2.0 + rand() * 10.5;
    const px = cx + Math.cos(a) * d;
    const py = cy + Math.sin(a) * d;
    const dg = ctx.createRadialGradient(px - r * 0.25, py - r * 0.25, r * 0.1, px, py, r * 1.15);
    dg.addColorStop(0, 'rgba(195, 14, 28, 0.96)');
    dg.addColorStop(0.65, 'rgba(135, 3, 14, 0.95)');
    dg.addColorStop(1, 'rgba(65, 0, 8, 0.85)');
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.ellipse(px, py, r * 1.22, r * 0.78, a, 0, Math.PI * 2);
    ctx.fill();
    if (r > 4.2) {
      ctx.fillStyle = 'rgba(255, 240, 244, 0.72)';
      ctx.beginPath();
      ctx.ellipse(px - r * 0.26, py - r * 0.22, r * 0.42, r * 0.20, a - 0.35, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Ultra-glossy wet meniscus mirror highlights across the smooth pooled blood surface
  const sheen = ctx.createLinearGradient(cx - 110, cy - 110, cx + 95, cy + 95);
  sheen.addColorStop(0.0, 'rgba(255, 232, 236, 0.0)');
  sheen.addColorStop(0.28, 'rgba(255, 224, 230, 0.26)');
  sheen.addColorStop(0.45, 'rgba(255, 248, 250, 0.62)');
  sheen.addColorStop(0.56, 'rgba(255, 212, 218, 0.18)');
  sheen.addColorStop(1.0, 'rgba(255, 210, 214, 0.0)');
  ctx.fillStyle = sheen;
  ctx.beginPath();
  ctx.ellipse(cx - 26, cy - 30, 84, 34, -0.52, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(255, 246, 248, 0.84)';
  ctx.beginPath(); ctx.ellipse(cx - 46, cy - 44, 30, 8.5, -0.48, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255, 236, 240, 0.72)';
  ctx.beginPath(); ctx.ellipse(cx + 42, cy + 28, 34, 9.5, 0.48, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255, 242, 245, 0.65)';
  ctx.beginPath(); ctx.ellipse(cx + 18, cy - 64, 24, 6.5, 0.22, 0, Math.PI * 2); ctx.fill();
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
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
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
  const { canvas, ctx } = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.38, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.72, 'rgba(255,255,255,0.32)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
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
  ctx.clearRect(0, 0, 128, 128);
  // Warm fire-orange & yellow tactical fuse glow around modern M67 frag
  const g = ctx.createRadialGradient(64, 66, 8, 64, 66, 56);
  g.addColorStop(0, 'rgba(255, 240, 140, 0.96)');
  g.addColorStop(0.32, 'rgba(255, 148, 24, 0.85)');
  g.addColorStop(0.68, 'rgba(235, 72, 10, 0.36)');
  g.addColorStop(1, 'rgba(220, 48, 0, 0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(64, 66, 56, 0, Math.PI * 2); ctx.fill();

  // Olive-gunmetal spherical M67 body + yellow fragmentation band + fuse lever
  const bodyGrad = ctx.createRadialGradient(54, 58, 6, 64, 68, 30);
  bodyGrad.addColorStop(0, '#5a6849');
  bodyGrad.addColorStop(0.6, '#2f3827');
  bodyGrad.addColorStop(1, '#161b12');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath(); ctx.arc(64, 68, 27, 0, Math.PI * 2); ctx.fill();

  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(64, 68, 22, 0.25, Math.PI - 0.25); ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(57, 32, 14, 12);
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 3.5;
  ctx.beginPath(); ctx.arc(52, 36, 7, 0, Math.PI * 2); ctx.stroke();
  return canvas;
}

function createIceGrenadeTexture() {
  const { canvas, ctx } = makeCanvas(128, 128);
  ctx.clearRect(0, 0, 128, 128);
  // Vivid glowing ice-blue cryo aura
  const glow = ctx.createRadialGradient(64, 66, 6, 64, 66, 58);
  glow.addColorStop(0, 'rgba(240, 252, 255, 1.0)');
  glow.addColorStop(0.32, 'rgba(125, 211, 252, 0.94)');
  glow.addColorStop(0.66, 'rgba(14, 165, 233, 0.56)');
  glow.addColorStop(1, 'rgba(2, 132, 199, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(64, 66, 58, 0, Math.PI * 2); ctx.fill();

  // Frosted metallic cryo canister core
  const coreGrad = ctx.createRadialGradient(54, 56, 5, 64, 68, 28);
  coreGrad.addColorStop(0, '#f0f9ff');
  coreGrad.addColorStop(0.45, '#38bdf8');
  coreGrad.addColorStop(0.85, '#0284c7');
  coreGrad.addColorStop(1, '#0c4a6e');
  ctx.fillStyle = coreGrad;
  ctx.strokeStyle = '#e0f2fe';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(64, 68, 26, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

  // Crisp snowflake emblem in center
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    ctx.beginPath();
    ctx.moveTo(64, 68);
    ctx.lineTo(64 + Math.cos(a) * 16, 68 + Math.sin(a) * 16);
    ctx.stroke();
  }
  // Top cryo cap & pull ring
  ctx.fillStyle = '#bae6fd';
  ctx.fillRect(57, 31, 14, 12);
  return canvas;
}

function createIceRingTexture() {
  const { canvas, ctx } = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);
  const g = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
  g.addColorStop(0, 'rgba(224, 247, 255, 0.72)');
  g.addColorStop(0.52, 'rgba(56, 189, 248, 0.56)');
  g.addColorStop(0.82, 'rgba(14, 165, 233, 0.72)');
  g.addColorStop(0.94, 'rgba(186, 230, 253, 0.85)');
  g.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(128, 128, 124, 0, Math.PI * 2); ctx.fill();

  // Crystalline frost fracture lines radiating across the frozen blast circle
  ctx.strokeStyle = 'rgba(240, 249, 255, 0.75)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * 18, 128 + Math.sin(a) * 18);
    ctx.lineTo(128 + Math.cos(a + 0.08) * 72, 128 + Math.sin(a + 0.08) * 72);
    ctx.lineTo(128 + Math.cos(a) * 116, 128 + Math.sin(a) * 116);
    ctx.stroke();
  }
  return canvas;
}

function createShockGrenadeTexture() {
  const { canvas, ctx } = makeCanvas(128, 128);
  ctx.clearRect(0, 0, 128, 128);
  // Vivid crackling electric cyan-blue corona aura
  const glow = ctx.createRadialGradient(64, 66, 6, 64, 66, 60);
  glow.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
  glow.addColorStop(0.28, 'rgba(110, 246, 255, 0.96)');
  glow.addColorStop(0.62, 'rgba(14, 165, 233, 0.62)');
  glow.addColorStop(1, 'rgba(37, 99, 235, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(64, 66, 60, 0, Math.PI * 2); ctx.fill();

  // Crackling lightning tendrils radiating around the canister
  ctx.strokeStyle = 'rgba(224, 252, 255, 0.92)';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.25;
    const midA = a + (i % 2 === 0 ? 0.16 : -0.16);
    ctx.beginPath();
    ctx.moveTo(64 + Math.cos(a) * 26, 68 + Math.sin(a) * 26);
    ctx.lineTo(64 + Math.cos(midA) * 40, 68 + Math.sin(midA) * 40);
    ctx.lineTo(64 + Math.cos(a) * 54, 68 + Math.sin(a) * 54);
    ctx.stroke();
  }

  // Dark metallic high-voltage Tesla sphere canister core with copper coil rings
  const coreGrad = ctx.createRadialGradient(54, 58, 4, 64, 68, 28);
  coreGrad.addColorStop(0, '#e0fcff');
  coreGrad.addColorStop(0.38, '#22d3ee');
  coreGrad.addColorStop(0.78, '#1d4ed8');
  coreGrad.addColorStop(1, '#0f172a');
  ctx.fillStyle = coreGrad;
  ctx.strokeStyle = '#67e8f9';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(64, 68, 26, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

  // Glowing golden-white lightning bolt emblem in center
  ctx.fillStyle = '#fef08a';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(68, 49);
  ctx.lineTo(54, 70);
  ctx.lineTo(64, 70);
  ctx.lineTo(60, 87);
  ctx.lineTo(75, 65);
  ctx.lineTo(65, 65);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Top voltage cap & yellow safety pull-ring
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(57, 30, 14, 12);
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(51, 35, 6.5, 0, Math.PI * 2); ctx.stroke();
  return canvas;
}

function createShockRingTexture() {
  const { canvas, ctx } = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);
  const g = ctx.createRadialGradient(128, 128, 16, 128, 128, 124);
  g.addColorStop(0, 'rgba(224, 252, 255, 0.72)');
  g.addColorStop(0.42, 'rgba(34, 211, 238, 0.44)');
  g.addColorStop(0.76, 'rgba(56, 189, 248, 0.76)');
  g.addColorStop(0.92, 'rgba(240, 253, 255, 0.92)');
  g.addColorStop(1, 'rgba(34, 211, 238, 0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(128, 128, 124, 0, Math.PI * 2); ctx.fill();

  // Jagged radial high-voltage arcs crackling across the shock blast circle
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * 18, 128 + Math.sin(a) * 18);
    ctx.lineTo(128 + Math.cos(a + 0.14) * 54, 128 + Math.sin(a + 0.14) * 54);
    ctx.lineTo(128 + Math.cos(a - 0.10) * 88, 128 + Math.sin(a - 0.10) * 88);
    ctx.lineTo(128 + Math.cos(a + 0.05) * 118, 128 + Math.sin(a + 0.05) * 118);
    ctx.stroke();
  }
  return canvas;
}

function createGasCanTexture() {
  const { canvas, ctx } = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);
  // Subtle fiery amber rim glow so the thrown jerrycan pops in flight
  const glow = ctx.createRadialGradient(128, 134, 18, 128, 134, 118);
  glow.addColorStop(0, 'rgba(255, 110, 20, 0.55)');
  glow.addColorStop(0.65, 'rgba(220, 38, 38, 0.25)');
  glow.addColorStop(1, 'rgba(220, 38, 38, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(128, 134, 118, 0, Math.PI * 2); ctx.fill();

  // Yellow angled pouring spout
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(162, 64); ctx.lineTo(198, 30); ctx.stroke();

  // Handle bar
  ctx.strokeStyle = '#991b1b';
  ctx.lineWidth = 16;
  ctx.beginPath();
  ctx.moveTo(86, 72); ctx.lineTo(86, 46); ctx.lineTo(148, 46); ctx.lineTo(156, 72);
  ctx.stroke();

  // Main red steel jerrycan body
  const bg = ctx.createLinearGradient(64, 70, 192, 224);
  bg.addColorStop(0, '#ef4444');
  bg.addColorStop(0.5, '#b91c1c');
  bg.addColorStop(1, '#7f1d1d');
  ctx.fillStyle = bg;
  ctx.strokeStyle = '#fca5a5';
  ctx.lineWidth = 5;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(66, 72, 124, 150, 16);
  else ctx.rect(66, 72, 124, 150);
  ctx.fill();
  ctx.stroke();

  // Stamped X-rib indentation
  ctx.strokeStyle = 'rgba(255, 220, 200, 0.45)';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(84, 96); ctx.lineTo(172, 198);
  ctx.moveTo(172, 96); ctx.lineTo(84, 198);
  ctx.stroke();

  // Yellow hazard flame badge
  ctx.fillStyle = '#fde047';
  ctx.beginPath();
  ctx.moveTo(128, 114);
  ctx.quadraticCurveTo(150, 140, 144, 162);
  ctx.quadraticCurveTo(128, 178, 112, 162);
  ctx.quadraticCurveTo(106, 140, 128, 114);
  ctx.fill();
  return canvas;
}

function createGasPoolTexture() {
  const { canvas, ctx } = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);
  // Dark glistening circular spilled gasoline ring with rainbow oil-slick iridescence
  const base = ctx.createRadialGradient(128, 128, 12, 128, 128, 122);
  base.addColorStop(0, 'rgba(18, 22, 28, 0.92)');
  base.addColorStop(0.55, 'rgba(28, 20, 38, 0.86)');
  base.addColorStop(0.82, 'rgba(16, 42, 48, 0.72)');
  base.addColorStop(0.94, 'rgba(255, 165, 30, 0.35)');
  base.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = base;
  ctx.beginPath(); ctx.arc(128, 128, 122, 0, Math.PI * 2); ctx.fill();

  // Iridescent gasoline sheen rings
  const ringColors = ['rgba(56,189,248,0.28)', 'rgba(192,132,252,0.26)', 'rgba(251,191,36,0.24)', 'rgba(52,211,153,0.22)'];
  for (let i = 0; i < 4; i++) {
    ctx.strokeStyle = ringColors[i];
    ctx.lineWidth = 8 - i;
    ctx.beginPath();
    ctx.arc(128 + (i - 1.5) * 4, 128 + (i - 1.5) * 3, 46 + i * 18, 0, Math.PI * 2);
    ctx.stroke();
  }
  return canvas;
}

function createFireFlameTexture() {
  const { canvas, ctx } = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);

  // Outer crimson-orange roaring fire halo
  const outer = ctx.createRadialGradient(128, 168, 10, 128, 146, 118);
  outer.addColorStop(0, 'rgba(255, 255, 215, 1.0)');
  outer.addColorStop(0.28, 'rgba(255, 210, 40, 0.96)');
  outer.addColorStop(0.58, 'rgba(255, 92, 12, 0.85)');
  outer.addColorStop(0.84, 'rgba(200, 24, 6, 0.42)');
  outer.addColorStop(1, 'rgba(120, 8, 0, 0)');
  ctx.fillStyle = outer;
  ctx.beginPath();
  ctx.moveTo(128, 18);
  ctx.bezierCurveTo(192, 74, 224, 156, 188, 224);
  ctx.quadraticCurveTo(128, 250, 68, 224);
  ctx.bezierCurveTo(32, 156, 64, 74, 128, 18);
  ctx.closePath();
  ctx.fill();

  // Inner licking white-gold flame tongues
  const core = ctx.createLinearGradient(128, 60, 128, 232);
  core.addColorStop(0, 'rgba(255, 240, 120, 0.95)');
  core.addColorStop(0.55, 'rgba(255, 255, 235, 0.98)');
  core.addColorStop(1, 'rgba(255, 170, 30, 0.4)');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.moveTo(128, 56);
  ctx.bezierCurveTo(164, 112, 174, 174, 154, 218);
  ctx.quadraticCurveTo(128, 234, 102, 218);
  ctx.bezierCurveTo(82, 174, 92, 112, 128, 56);
  ctx.closePath();
  ctx.fill();
  return canvas;
}

function createCigaretteTexture() {
  const { canvas, ctx } = makeCanvas(128, 128);
  ctx.clearRect(0, 0, 128, 128);
  // Blazing orange-red glowing ember aura
  const glow = ctx.createRadialGradient(92, 36, 3, 92, 36, 34);
  glow.addColorStop(0, 'rgba(255, 250, 180, 1.0)');
  glow.addColorStop(0.35, 'rgba(255, 115, 15, 0.95)');
  glow.addColorStop(1, 'rgba(255, 40, 0, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(92, 36, 34, 0, Math.PI * 2); ctx.fill();

  // Tilted cigarette stick (tan filter + white paper + red ember tip)
  ctx.save();
  ctx.translate(64, 64);
  ctx.rotate(-Math.PI / 4);
  ctx.fillStyle = '#d98a3c';
  ctx.fillRect(-34, -5, 18, 10);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(-16, -5, 42, 10);
  ctx.fillStyle = '#ff4500';
  ctx.fillRect(26, -5, 10, 10);
  ctx.fillStyle = '#fff3b0';
  ctx.fillRect(31, -3, 5, 6);
  ctx.restore();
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

function createMaxHealthDropHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const cx = 256, cy = 256;

  const glow = ctx.createRadialGradient(cx, cy, 24, cx, cy, 244);
  glow.addColorStop(0, 'rgba(255, 245, 245, 0.98)');
  glow.addColorStop(0.35, 'rgba(57, 255, 136, 0.72)');
  glow.addColorStop(0.7, 'rgba(255, 35, 95, 0.35)');
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(cx, cy, 244, 0, Math.PI * 2); ctx.fill();

  ctx.strokeStyle = '#ffd700';
  ctx.lineWidth = 14;
  ctx.beginPath(); ctx.arc(cx, cy, 158, 0, Math.PI * 2); ctx.stroke();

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

function createNukeBombDropHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const cx = 256, cy = 256;

  const glow = ctx.createRadialGradient(cx, cy, 24, cx, cy, 246);
  glow.addColorStop(0, 'rgba(255, 255, 220, 1.0)');
  glow.addColorStop(0.36, 'rgba(255, 215, 0, 0.82)');
  glow.addColorStop(0.7, 'rgba(255, 65, 0, 0.42)');
  glow.addColorStop(1, 'rgba(255, 20, 0, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(cx, cy, 246, 0, Math.PI * 2); ctx.fill();

  ctx.save();
  ctx.translate(cx, cy - 10);
  ctx.rotate(-0.42);

  ctx.fillStyle = '#ff3d00';
  ctx.strokeStyle = '#ffd700';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(-42, -110); ctx.lineTo(-92, -168); ctx.lineTo(92, -168); ctx.lineTo(42, -110);
  ctx.closePath();
  ctx.fill(); ctx.stroke();

  const bg = ctx.createLinearGradient(-80, 0, 80, 0);
  bg.addColorStop(0, '#2a1a12');
  bg.addColorStop(0.4, '#6b4428');
  bg.addColorStop(0.7, '#3d2214');
  bg.addColorStop(1, '#140a06');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(0, 12, 86, 134, 0, 0, Math.PI * 2);
  ctx.fill(); ctx.stroke();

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

function createMegaPowerupDropHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const cx = 256, cy = 248;

  // Deep dark-purple hovering aura surrounding the Dismember bomb
  const glow = ctx.createRadialGradient(cx, cy, 30, cx, cy, 248);
  glow.addColorStop(0.0, 'rgba(216, 180, 254, 0.92)');
  glow.addColorStop(0.26, 'rgba(126, 34, 206, 0.92)');
  glow.addColorStop(0.54, 'rgba(76, 16, 134, 0.80)');
  glow.addColorStop(0.78, 'rgba(46, 8, 84, 0.44)');
  glow.addColorStop(1.0, 'rgba(28, 4, 52, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(cx, cy, 248, 0, Math.PI * 2); ctx.fill();

  // Dark purple obsidian bomb body with glowing violet outer rim
  ctx.save();
  ctx.translate(cx, cy);
  ctx.shadowColor = 'rgba(147, 51, 234, 0.92)';
  ctx.shadowBlur = 24;
  ctx.strokeStyle = '#7e22ce';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(0, 0, 134, 0, Math.PI * 2);
  const coreGrad = ctx.createRadialGradient(-22, -26, 10, 0, 0, 134);
  coreGrad.addColorStop(0, '#c084fc');
  coreGrad.addColorStop(0.28, '#581c87');
  coreGrad.addColorStop(0.68, '#2e1065');
  coreGrad.addColorStop(1, '#120424');
  ctx.fillStyle = coreGrad;
  ctx.fill();
  ctx.stroke();

  // Inner dark-amethyst ring accent
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#a855f7';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(0, 0, 114, 0, Math.PI * 2);
  ctx.stroke();

  // Fierce triple-claw dismemberment slash marks in pale lavender-white
  ctx.fillStyle = '#f3e8ff';
  ctx.strokeStyle = '#1e0536';
  ctx.lineWidth = 7;
  const slashes = [
    { ox: -44, oy: -4, len: 146, w: 18, rot: -0.62 },
    { ox: 0, oy: 0, len: 172, w: 22, rot: -0.62 },
    { ox: 44, oy: 4, len: 146, w: 18, rot: -0.62 },
  ];
  for (const s of slashes) {
    ctx.save();
    ctx.translate(s.ox, s.oy);
    ctx.rotate(s.rot);
    ctx.beginPath();
    ctx.moveTo(0, -s.len * 0.5);
    ctx.quadraticCurveTo(s.w, -s.len * 0.1, s.w * 0.45, s.len * 0.5);
    ctx.quadraticCurveTo(-s.w * 0.75, s.len * 0.08, 0, -s.len * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();

  ctx.shadowColor = 'rgba(126, 34, 206, 0.95)';
  ctx.shadowBlur = 16;
  ctx.fillStyle = '#d8b4fe';
  ctx.strokeStyle = '#1a0430';
  ctx.lineWidth = 10;
  ctx.font = '900 44px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.strokeText('DISMEMBER', cx, 444);
  ctx.fillText('DISMEMBER', cx, 444);
  return canvas;
}

function createRpgRocketTexture() {
  const { canvas, ctx } = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);
  const cx = 128, cy = 128;
  const g = ctx.createRadialGradient(cx, cy, 8, cx, cy, 118);
  g.addColorStop(0, 'rgba(255, 255, 230, 1.0)');
  g.addColorStop(0.3, 'rgba(255, 160, 40, 0.92)');
  g.addColorStop(0.62, 'rgba(255, 58, 12, 0.55)');
  g.addColorStop(1, 'rgba(255, 30, 0, 0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(cx, cy, 118, 0, Math.PI * 2); ctx.fill();

  // Dark olive warhead core with glowing red tip
  ctx.fillStyle = '#2d3b22';
  ctx.strokeStyle = '#ffb300';
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(cx, cy, 34, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ff3d00';
  ctx.beginPath(); ctx.arc(cx, cy, 14, 0, Math.PI * 2); ctx.fill();
  return canvas;
}

function createWallBloodGashTexture() {
  const { canvas, ctx } = makeCanvas(256, 512);
  ctx.clearRect(0, 0, 256, 512);

  // Outer dark-red blood-soaked concrete fracture aura
  const aura = ctx.createLinearGradient(0, 0, 256, 0);
  aura.addColorStop(0.0, 'rgba(30, 2, 4, 0)');
  aura.addColorStop(0.24, 'rgba(62, 4, 9, 0.72)');
  aura.addColorStop(0.5, 'rgba(85, 6, 12, 0.92)');
  aura.addColorStop(0.76, 'rgba(62, 4, 9, 0.72)');
  aura.addColorStop(1.0, 'rgba(30, 2, 4, 0)');
  ctx.fillStyle = aura;
  ctx.fillRect(28, 0, 200, 512);

  // Jagged cut gash silhouette carved from ceiling to floor
  const leftEdge = [];
  const rightEdge = [];
  const steps = 28;
  let lx = 86;
  let rx = 170;
  for (let i = 0; i <= steps; i++) {
    const y = (i / steps) * 512;
    const taper = i === 0 ? 1.15 : i === steps ? 1.05 : 1.0;
    const jitterL = Math.sin(i * 2.7 + 0.5) * 14 + Math.cos(i * 5.3) * 7;
    const jitterR = Math.cos(i * 2.4 + 1.2) * 14 + Math.sin(i * 4.9) * 7;
    leftEdge.push([Math.max(46, Math.min(112, lx + jitterL * taper)), y]);
    rightEdge.push([Math.max(144, Math.min(210, rx + jitterR * taper)), y]);
  }

  // Torn dark rock/flesh bevel around the cut gash
  ctx.beginPath();
  ctx.moveTo(leftEdge[0][0] - 10, 0);
  for (const [x, y] of leftEdge) ctx.lineTo(x - 10, y);
  for (let i = rightEdge.length - 1; i >= 0; i--) ctx.lineTo(rightEdge[i][0] + 10, rightEdge[i][1]);
  ctx.closePath();
  ctx.fillStyle = 'rgba(42, 3, 7, 0.94)';
  ctx.fill();

  // Deep pitch-black recessed gash interior (looks physically cut into the wall!)
  ctx.beginPath();
  ctx.moveTo(leftEdge[0][0], 0);
  for (const [x, y] of leftEdge) ctx.lineTo(x, y);
  for (let i = rightEdge.length - 1; i >= 0; i--) ctx.lineTo(rightEdge[i][0], rightEdge[i][1]);
  ctx.closePath();
  const depthGrad = ctx.createLinearGradient(70, 0, 186, 0);
  depthGrad.addColorStop(0.0, 'rgba(68, 5, 10, 0.98)');
  depthGrad.addColorStop(0.22, 'rgba(14, 1, 2, 0.99)');
  depthGrad.addColorStop(0.5, 'rgba(4, 0, 1, 1.0)');
  depthGrad.addColorStop(0.78, 'rgba(14, 1, 2, 0.99)');
  depthGrad.addColorStop(1.0, 'rgba(68, 5, 10, 0.98)');
  ctx.fillStyle = depthGrad;
  ctx.fill();

  // Sharp hairline fracture cracks radiating out from the cut gash
  ctx.strokeStyle = 'rgba(18, 2, 3, 0.85)';
  ctx.lineWidth = 2.5;
  for (let i = 2; i < steps - 1; i += 3) {
    const [xL, yL] = leftEdge[i];
    ctx.beginPath();
    ctx.moveTo(xL, yL);
    ctx.lineTo(xL - 18, yL + (i % 2 === 0 ? 12 : -10));
    ctx.lineTo(xL - 30, yL + (i % 2 === 0 ? 22 : -18));
    ctx.stroke();

    const [xR, yR] = rightEdge[i];
    ctx.beginPath();
    ctx.moveTo(xR, yR);
    ctx.lineTo(xR + 18, yR + (i % 2 === 0 ? -10 : 14));
    ctx.lineTo(xR + 30, yR + (i % 2 === 0 ? -18 : 24));
    ctx.stroke();
  }
  return canvas;
}

function createBloodFlowStreamTexture() {
  const { canvas, ctx } = makeCanvas(256, 512);
  ctx.clearRect(0, 0, 256, 512);

  // Smooth glossy vertical liquid blood waterfall body
  const body = ctx.createLinearGradient(44, 0, 212, 0);
  body.addColorStop(0.0, 'rgba(54, 2, 8, 0.0)');
  body.addColorStop(0.18, 'rgba(96, 4, 12, 0.88)');
  body.addColorStop(0.5, 'rgba(148, 8, 20, 0.97)');
  body.addColorStop(0.82, 'rgba(96, 4, 12, 0.88)');
  body.addColorStop(1.0, 'rgba(54, 2, 8, 0.0)');
  ctx.fillStyle = body;
  ctx.fillRect(44, 0, 168, 512);

  // Smooth shiny liquid ribbons & crisp wet glass highlights
  for (let s = 0; s < 16; s++) {
    const sx = 68 + (s / 15) * 120 + Math.sin(s * 2.6) * 4;
    const w = 4.5 + (s % 4) * 3.0;
    const isBrightSheen = s % 5 === 2;
    const isHighlight = s % 3 === 1;
    ctx.fillStyle = isBrightSheen
      ? 'rgba(255, 224, 230, 0.42)'
      : isHighlight
      ? 'rgba(196, 22, 36, 0.64)'
      : 'rgba(52, 2, 7, 0.72)';
    ctx.fillRect(sx - w * 0.5, 0, w, 512);
  }

  // Flowing smooth glossy liquid beads (wrapped seamlessly top/bottom)
  for (let i = 0; i < 36; i++) {
    const x = 68 + ((i * 37) % 120);
    const y = (i * 53) % 512;
    const h = 26 + (i % 5) * 16;
    const w = 3.2 + (i % 3) * 2.4;
    const col = i % 4 === 0 ? 'rgba(255, 210, 218, 0.46)' : i % 2 === 0 ? 'rgba(178, 16, 28, 0.76)' : 'rgba(42, 1, 6, 0.78)';
    ctx.fillStyle = col;
    for (const dy of [0, -512, 512]) {
      ctx.beginPath();
      ctx.ellipse(x, y + dy, w, h * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return canvas;
}

function createBottomlessBloodPoolTexture() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const cx = 256, cy = 256;

  // Silky-smooth glossy dark-red liquid pool contour
  ctx.save();
  ctx.beginPath();
  const pts = 64;
  for (let i = 0; i <= pts; i++) {
    const a = (i / pts) * Math.PI * 2;
    const r = 226 + Math.sin(a * 4) * 9 + Math.cos(a * 6 + 1.1) * 5;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();

  // Deep smooth bottomless liquid gradient
  const grad = ctx.createRadialGradient(cx, cy, 10, cx, cy, 242);
  grad.addColorStop(0.0, 'rgba(6, 0, 2, 1.0)');
  grad.addColorStop(0.28, 'rgba(22, 1, 5, 0.99)');
  grad.addColorStop(0.54, 'rgba(68, 4, 11, 0.97)');
  grad.addColorStop(0.78, 'rgba(116, 7, 17, 0.95)');
  grad.addColorStop(0.92, 'rgba(148, 12, 24, 0.86)');
  grad.addColorStop(1.0, 'rgba(68, 3, 10, 0.0)');
  ctx.fillStyle = grad;
  ctx.fill();

  // Smooth concentric glossy liquid ripple sheen rings
  for (const ring of [
    { r: 82, w: 3.0, c: 'rgba(182, 22, 36, 0.36)' },
    { r: 132, w: 2.8, c: 'rgba(224, 62, 78, 0.34)' },
    { r: 176, w: 3.5, c: 'rgba(174, 18, 32, 0.32)' },
    { r: 210, w: 2.6, c: 'rgba(255, 192, 202, 0.34)' },
  ]) {
    ctx.strokeStyle = ring.c;
    ctx.lineWidth = ring.w;
    ctx.beginPath();
    ctx.arc(cx, cy, ring.r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Glossy liquid surface specular highlight crescents
  ctx.fillStyle = 'rgba(255, 232, 236, 0.42)';
  ctx.beginPath();
  ctx.ellipse(cx - 72, cy - 68, 56, 14, -0.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 242, 245, 0.55)';
  ctx.beginPath();
  ctx.ellipse(cx - 82, cy - 74, 24, 5.5, -0.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  return canvas;
}

// Dark ruptured concrete floor fissure / burrow hole for enemies crawling up through the floor (replaces red portals!)
function createFloorBreachFissureHD() {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);
  const cx = 256, cy = 256;

  // Scattered upturned concrete dust & shadow ring
  const dust = ctx.createRadialGradient(cx, cy, 42, cx, cy, 244);
  dust.addColorStop(0.0, 'rgba(6, 7, 10, 0.98)');
  dust.addColorStop(0.45, 'rgba(18, 20, 24, 0.92)');
  dust.addColorStop(0.72, 'rgba(38, 40, 44, 0.55)');
  dust.addColorStop(1.0, 'rgba(24, 26, 30, 0)');
  ctx.fillStyle = dust;
  ctx.beginPath();
  ctx.arc(cx, cy, 244, 0, Math.PI * 2);
  ctx.fill();

  // Deep pitch-black broken concrete pit center where monsters crawl upward from underground
  ctx.beginPath();
  const segs = 28;
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const r = 112 + Math.sin(i * 3.1) * 26 + Math.cos(i * 5.7) * 18;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  const holeGrad = ctx.createRadialGradient(cx, cy, 10, cx, cy, 148);
  holeGrad.addColorStop(0, 'rgba(2, 2, 4, 1.0)');
  holeGrad.addColorStop(0.68, 'rgba(9, 10, 13, 0.98)');
  holeGrad.addColorStop(1, 'rgba(36, 38, 42, 0.92)');
  ctx.fillStyle = holeGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(72, 76, 84, 0.85)';
  ctx.lineWidth = 6;
  ctx.stroke();

  // Jagged radial concrete cracks fracturing outward from the breach pit
  ctx.lineCap = 'round';
  for (let c = 0; c < 14; c++) {
    const ang = (c / 14) * Math.PI * 2 + Math.sin(c * 2.3) * 0.18;
    let x = cx + Math.cos(ang) * 95;
    let y = cy + Math.sin(ang) * 95;
    ctx.strokeStyle = c % 2 === 0 ? 'rgba(6, 7, 10, 0.92)' : 'rgba(28, 30, 34, 0.82)';
    ctx.lineWidth = 4.5 - (c % 3) * 1.0;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 1; s <= 4; s++) {
      const stepA = ang + Math.sin(c * 4.1 + s * 2.7) * 0.24;
      x += Math.cos(stepA) * 34;
      y += Math.sin(stepA) * 34;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // Upturned broken concrete rubble chunks around the rim
  for (let k = 0; k < 18; k++) {
    const a = (k / 18) * Math.PI * 2 + 0.14;
    const d = 126 + (k % 3) * 20;
    const rx = cx + Math.cos(a) * d;
    const ry = cy + Math.sin(a) * d;
    const rw = 10 + (k % 4) * 5;
    const rh = 7 + (k % 3) * 4;
    ctx.save();
    ctx.translate(rx, ry);
    ctx.rotate(a + k * 0.7);
    ctx.fillStyle = k % 2 === 0 ? 'rgba(66, 70, 78, 0.92)' : 'rgba(44, 47, 52, 0.92)';
    ctx.fillRect(-rw * 0.5, -rh * 0.5, rw, rh);
    ctx.fillStyle = 'rgba(115, 120, 130, 0.45)';
    ctx.fillRect(-rw * 0.5, -rh * 0.5, rw, 2.5);
    ctx.restore();
  }
  return canvas;
}


