// Pure WebGL 3D FPS Renderer + 2D Weapon Viewmodel & CoD HUD Canvas Overlay
// Zero external CDN dependencies — runs seamlessly in both standalone artifacts and live multiplayer builds.

import { MAP_CONFIG, WEAPONS } from '../shared/protocol.js';
import { createArenaTextures } from './textures.js';

// Lightweight 4x4 Column-Major Matrix math for WebGL
function mat4Identity(out = new Float32Array(16)) {
  out.fill(0);
  out[0] = out[5] = out[10] = out[15] = 1;
  return out;
}

function mat4Perspective(fovDeg, aspect, near, far) {
  const f = 1.0 / Math.tan((fovDeg * Math.PI) / 360);
  const nf = 1 / (near - far);
  const out = new Float32Array(16);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

function mat4View(camX, camY, camZ, yaw, pitch, roll = 0) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cr = Math.cos(roll), sr = Math.sin(roll);

  // Forward direction: yaw=0 looks along -Z
  const fx = -sy * cp;
  const fy = sp;
  const fz = -cy * cp;

  // Base right & up
  let rx = cy;
  let ry = 0;
  let rz = -sy;

  let ux = sy * sp;
  let uy = cp;
  let uz = cy * sp;

  // Apply subtle camera roll (strafe / tactical slide tilt)
  if (Math.abs(roll) > 1e-4) {
    const nrx = rx * cr + ux * sr;
    const nry = ry * cr + uy * sr;
    const nrz = rz * cr + uz * sr;
    const nux = ux * cr - rx * sr;
    const nuy = uy * cr - ry * sr;
    const nuz = uz * cr - rz * sr;
    rx = nrx; ry = nry; rz = nrz;
    ux = nux; uy = nuy; uz = nuz;
  }

  const out = new Float32Array(16);
  out[0] = rx; out[4] = ry; out[8] = rz; out[12] = -(rx * camX + ry * camY + rz * camZ);
  out[1] = ux; out[5] = uy; out[9] = uz; out[13] = -(ux * camX + uy * camY + uz * camZ);
  out[2] = -fx; out[6] = -fy; out[10] = -fz; out[14] = (fx * camX + fy * camY + fz * camZ);
  out[3] = 0; out[7] = 0; out[11] = 0; out[15] = 1;
  return { mat: out, right: [rx, ry, rz], up: [ux, uy, uz], forward: [fx, fy, fz] };
}

function mat4Multiply(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[0 * 4 + r] * b[c * 4 + 0] +
        a[1 * 4 + r] * b[c * 4 + 1] +
        a[2 * 4 + r] * b[c * 4 + 2] +
        a[3 * 4 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

function mat4Model(x, y, z, yaw, scaleY, scaleXZ = scaleY, attackPitch = 0) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(attackPitch), sp = Math.sin(attackPitch);
  // Rotate Y (yaw) * Rotate X (attackPitch) * Scale * Translate
  const out = new Float32Array(16);
  out[0] = cy * scaleXZ;
  out[1] = 0;
  out[2] = -sy * scaleXZ;
  out[3] = 0;

  out[4] = sy * sp * scaleY;
  out[5] = cp * scaleY;
  out[6] = cy * sp * scaleY;
  out[7] = 0;

  out[8] = sy * cp * scaleXZ;
  out[9] = -sp * scaleXZ;
  out[10] = cy * cp * scaleXZ;
  out[11] = 0;

  out[12] = x;
  out[13] = y;
  out[14] = z;
  out[15] = 1;
  return out;
}

const WORLD_VS = `
  attribute vec3 aPos;
  attribute vec3 aNorm;
  attribute vec2 aUV;
  attribute vec3 aColor;
  uniform mat4 uMVP;
  varying vec3 vWorldPos;
  varying vec3 vNorm;
  varying vec2 vUV;
  varying vec3 vColor;
  void main() {
    vWorldPos = aPos;
    vNorm = aNorm;
    vUV = aUV;
    vColor = aColor;
    gl_Position = uMVP * vec4(aPos, 1.0);
  }
`;

const WORLD_FS = `
  precision mediump float;
  uniform sampler2D uTex;
  uniform vec3 uCamPos;
  uniform vec3 uCamDir;
  uniform vec3 uFlashPos;
  uniform vec3 uFlashColor;
  uniform float uFlashIntensity;
  uniform float uOverdrive;
  uniform float uTime;
  uniform float uBrightness;
  varying vec3 vWorldPos;
  varying vec3 vNorm;
  varying vec2 vUV;
  varying vec3 vColor;
  void main() {
    vec4 tex = texture2D(uTex, vUV);
    if (tex.a < 0.1) discard;

    vec3 n = normalize(vNorm);
    vec3 viewVec = uCamPos - vWorldPos;
    float dist = length(viewVec);
    vec3 V = viewVec / max(dist, 0.001);

    // Dark horror subterranean blacksite ambient: oppressive cold shadows
    float overhead = max(dot(n, normalize(vec3(0.2, 0.96, 0.18))), 0.0);
    float rim = max(dot(n, normalize(vec3(-0.6, 0.25, -0.75))), 0.0);
    vec3 light = vec3(0.068, 0.072, 0.088)
               + vec3(0.18, 0.20, 0.24) * overhead
               + vec3(0.06, 0.03, 0.035) * rim;

    // Flickering broken crimson emergency lights in central hall & flanking corridors
    float flick1 = 0.62 + 0.38 * smoothstep(-0.2, 0.7, sin(uTime * 3.1) * sin(uTime * 11.7 + 0.8));
    vec3 toCenter = vec3(0.0, 6.2, 2.5) - vWorldPos;
    float cDist = length(toCenter);
    float cAtt = (1.65 * flick1) / (1.0 + cDist * cDist * 0.015);
    light += vec3(0.92, 0.16, 0.12) * cAtt * (0.35 + 0.65 * max(dot(n, toCenter / max(cDist, 0.001)), 0.0));

    float flick2 = 0.55 + 0.45 * sin(uTime * 2.3 + 1.4);
    vec3 toNorth = vec3(0.0, 6.2, -31.0) - vWorldPos;
    float nDist = length(toNorth);
    float nAtt = (1.35 * flick2) / (1.0 + nDist * nDist * 0.016);
    light += vec3(0.75, 0.18, 0.14) * nAtt * (0.35 + 0.65 * max(dot(n, toNorth / max(nDist, 0.001)), 0.0));

    // Faint warm-amber emergency beacon at south armory staging bay
    vec3 toSouth = vec3(0.0, 4.4, 31.5) - vWorldPos;
    float sDist = length(toSouth);
    float sAtt = 1.25 / (1.0 + sDist * sDist * 0.018);
    light += vec3(0.85, 0.58, 0.32) * sAtt * (0.35 + 0.65 * max(dot(n, toSouth / max(sDist, 0.001)), 0.0));

    // High-contrast tactical weapon flashlight cutting through the dark horror corridors
    float cosAng = dot(-V, normalize(uCamDir));
    float spot = smoothstep(0.60, 0.96, cosAng) / (1.0 + dist * dist * 0.0052);
    float halo = smoothstep(0.32, 0.80, cosAng) * 0.22 / (1.0 + dist * dist * 0.014);
    float ndotl = max(dot(n, V), 0.22);
    float spec = pow(max(dot(n, V), 0.0), 26.0) * 0.68;
    light += vec3(1.52, 1.46, 1.36) * (spot + halo) * (ndotl + spec);

    // Dynamic gunfire muzzle flash / explosion / nuke point light
    if (uFlashIntensity > 0.01) {
      vec3 toL = uFlashPos - vWorldPos;
      float d = length(toL);
      float att = uFlashIntensity / (1.0 + d * d * 0.032);
      vec3 L = toL / max(d, 0.001);
      vec3 H = normalize(L + V);
      float fSpec = pow(max(dot(n, H), 0.0), 20.0) * 0.48;
      light += uFlashColor * att * (1.0 + fSpec);
    }

    vec3 col = tex.rgb * vColor * light;

    // Deep pitch-black / crimson-tinted horror fog
    float fog = clamp((dist - 9.0) / 42.0, 0.0, 0.88);
    vec3 fogCol = vec3(0.015, 0.012, 0.018);
    col = mix(col, fogCol, fog);

    float br = max(0.35, uBrightness);
    col = pow(max(col, vec3(0.0)), vec3(1.0 / mix(1.0, br, 0.55))) * br + max(0.0, br - 1.0) * vec3(0.032);

    gl_FragColor = vec4(col, tex.a);
  }
`;

const MODEL_VS = `
  attribute vec3 aPos;
  attribute vec3 aNorm;
  attribute vec3 aColor;
  attribute float aPart;
  uniform mat4 uMVP;
  uniform mat4 uModel;
  uniform float uAnimPhase;
  uniform float uAttack;
  uniform float uIsFlying;
  uniform float uTwitch;
  varying vec3 vWorldPos;
  varying vec3 vNorm;
  varying vec3 vColor;
  varying float vPart;
  void main() {
    vec3 p = aPos;
    float s = sin(uAnimPhase);
    float s2 = sin(uAnimPhase * 2.0);
    // Uncanny horror twitch spasm (rapid erratic head/torso jerk)
    float twitchWave = sin(uAnimPhase * 5.7) * cos(uAnimPhase * 11.3);
    float twitchSnap = step(0.62, abs(twitchWave)) * sign(twitchWave) * uTwitch;

    // Part 5 = Static/Rigid 3D Blood & Gore Meshes (no limb animation)
    if (aPart > 4.5) {
      // Keep exact sculpted 3D blood/gore geometry
    } else if (aPart > 0.5 && aPart < 1.5) {
      // Left limbs / left wings / tentacles
      if (uIsFlying > 0.5) {
        p.y += s * abs(p.x) * 0.56;
        p.z += cos(uAnimPhase) * abs(p.x) * 0.14;
      } else {
        p.z += s * 0.14 + uAttack * 0.24;
        p.y += max(0.0, s) * 0.065 + uAttack * 0.14;
        p.x -= uAttack * 0.08;
      }
    } else if (aPart > 1.5 && aPart < 2.5) {
      // Right limbs / right wings / tentacles
      if (uIsFlying > 0.5) {
        p.y += s * abs(p.x) * 0.56;
        p.z += cos(uAnimPhase) * abs(p.x) * 0.14;
      } else {
        p.z -= s * 0.14 - uAttack * 0.24;
        p.y += max(0.0, -s) * 0.065 + uAttack * 0.14;
        p.x += uAttack * 0.08;
      }
    } else if (aPart > 2.5 && aPart < 3.5) {
      // Head / skull / jaw: erratic horror head-twitch + violent forward bite lunge!
      p.z += uAttack * 0.24;
      p.y += s2 * 0.032 - uAttack * 0.04;
      p.x += twitchSnap * 0.055;
      // Tilt head unnaturally during twitch
      float ang = twitchSnap * 0.42;
      float ca = cos(ang), sa = sin(ang);
      float rx = p.x * ca - (p.y - 0.8) * sa;
      float ry = p.x * sa + (p.y - 0.8) * ca + 0.8;
      p.x = rx;
      p.y = ry;
    } else if (aPart > 3.5 && aPart < 4.5) {
      // Self-illuminated predatory eyes & pulsing sacs (follow head lunge + throb!)
      float pulse = 1.0 + sin(uAnimPhase * 2.6) * 0.04;
      p.z += uAttack * 0.18;
      p.x += twitchSnap * 0.04;
      p.y += s2 * 0.015 * pulse;
    } else {
      // Hunched breathing torso + aggressive forward hunch on lunge
      p.z += uAttack * 0.08;
      p.y += s2 * 0.018;
      p.x += twitchSnap * 0.02;
    }

    vec4 worldPos = uModel * vec4(p, 1.0);
    vWorldPos = worldPos.xyz;
    // Transform normal by upper 3x3 of model matrix
    vNorm = normalize((uModel * vec4(aNorm, 0.0)).xyz);
    vColor = aColor;
    vPart = aPart;
    gl_Position = uMVP * worldPos;
  }
`;

const MODEL_FS = `
  precision mediump float;
  uniform vec3 uCamPos;
  uniform vec3 uCamDir;
  uniform vec3 uFlashPos;
  uniform vec3 uFlashColor;
  uniform float uFlashIntensity;
  uniform float uFlashWhite;
  uniform vec3 uOverrideColor;
  uniform float uOverrideMix;
  uniform float uTime;
  uniform float uBrightness;
  varying vec3 vWorldPos;
  varying vec3 vNorm;
  varying vec3 vColor;
  varying float vPart;
  void main() {
    vec3 n = normalize(vNorm);
    vec3 viewVec = uCamPos - vWorldPos;
    float dist = length(viewVec);
    vec3 V = viewVec / max(dist, 0.001);
    float br = max(0.35, uBrightness);

    // Part 4: Piercing self-illuminated predatory eyes, pulsing venom sacs, glowing cigarette ember & furnace maws
    // Burns straight through the dark horror fog!
    if (vPart > 3.5 && vPart < 4.5) {
      float throb = 1.5 + 0.38 * sin(uTime * 7.5 + vWorldPos.x * 2.0);
      vec3 em = vColor * throb;
      em = mix(em, vec3(1.0, 0.96, 0.85), uFlashWhite * 0.85);
      em = mix(em, uOverrideColor, uOverrideMix);
      float fogE = clamp((dist - 36.0) / 80.0, 0.0, 0.18);
      em = mix(em, vec3(0.015, 0.012, 0.018), fogE);
      em *= mix(0.75, 1.22, clamp((br - 0.5) / 1.3, 0.0, 1.0));
      gl_FragColor = vec4(em, 1.0);
      return;
    }

    // Part 5: Ultra-Glossy Wet Arterial 3D Blood, Clots, Organs & Bloody Bones!
    if (vPart > 4.5) {
      vec3 keyDir = normalize(vec3(0.3, 0.9, 0.35));
      float keyDiff = max(dot(n, keyDir), 0.0);
      vec3 keyH = normalize(keyDir + V);
      float wetSpec = pow(max(dot(n, keyH), 0.0), 56.0) * 1.35;
      float cosAng = dot(-V, normalize(uCamDir));
      float spot = smoothstep(0.45, 0.95, cosAng) / (1.0 + dist * dist * 0.0055);
      float spotSpec = pow(max(dot(n, V), 0.0), 64.0) * 1.95;
      float rim = pow(1.0 - max(dot(n, V), 0.0), 2.2);

      // Deep glistening crimson subsurface + dramatic wet flashlight reflection
      vec3 light = vec3(0.24, 0.14, 0.15)
                 + vec3(0.58, 0.44, 0.44) * keyDiff
                 + vec3(1.45, 1.25, 1.18) * spot * (max(dot(n, V), 0.25) + 0.45);
      if (uFlashIntensity > 0.01) {
        vec3 toL = uFlashPos - vWorldPos;
        float d = length(toL);
        light += uFlashColor * (uFlashIntensity / (1.0 + d * d * 0.036));
      }
      vec3 col = vColor * light
               + vec3(1.0, 0.82, 0.82) * (wetSpec * 0.42 + spotSpec * spot * 0.65)
               + vec3(0.55, 0.02, 0.04) * rim * 0.45;
      col = mix(col, uOverrideColor, uOverrideMix);
      float fogB = clamp((dist - 10.0) / 42.0, 0.0, 0.84);
      col = mix(col, vec3(0.015, 0.012, 0.018), fogB);
      col = pow(max(col, vec3(0.0)), vec3(1.0 / mix(1.0, br, 0.55))) * br + max(0.0, br - 1.0) * vec3(0.028);
      gl_FragColor = vec4(col, 1.0);
      return;
    }

    // Wet-gore & slimy chitin horror lighting: deep shadows + sharp slimy specular + sinister crimson rim!
    vec3 keyDir = normalize(vec3(0.35, 0.85, 0.42));
    float keyDiff = max(dot(n, keyDir), 0.0);
    vec3 keyH = normalize(keyDir + V);
    float keySpec = pow(max(dot(n, keyH), 0.0), 42.0) * 0.95;
    float fresnel = pow(1.0 - max(dot(n, V), 0.0), 2.4);

    // Deep pitch horror shadow + bloody/eerie rim silhouette
    vec3 light = vec3(0.08, 0.08, 0.10)
               + vec3(0.45, 0.44, 0.48) * keyDiff
               + vec3(0.68, 0.10, 0.14) * fresnel * 0.65
               + vec3(0.18, 0.24, 0.32) * fresnel * 0.26;

    // Weapon tactical flashlight illuminating the monster with wet, glistening slime specular!
    float cosAng = dot(-V, normalize(uCamDir));
    float spot = smoothstep(0.50, 0.96, cosAng) / (1.0 + dist * dist * 0.0052);
    float spotDiff = max(dot(n, V), 0.20);
    float spotSpec = pow(max(dot(n, V), 0.0), 46.0) * 1.45;
    light += vec3(1.55, 1.48, 1.38) * spot * (spotDiff + spotSpec);

    if (uFlashIntensity > 0.01) {
      vec3 toL = uFlashPos - vWorldPos;
      float d = length(toL);
      float att = uFlashIntensity / (1.0 + d * d * 0.036);
      light += uFlashColor * att * 1.05;
    }

    vec3 col = vColor * light + vec3(keySpec * 0.36);
    col = mix(col, vec3(1.0, 0.92, 0.72), uFlashWhite * 0.85);
    col = mix(col, uOverrideColor, uOverrideMix);

    float fog = clamp((dist - 10.0) / 44.0, 0.0, 0.84);
    col = mix(col, vec3(0.015, 0.012, 0.018), fog);
    col = pow(max(col, vec3(0.0)), vec3(1.0 / mix(1.0, br, 0.55))) * br + max(0.0, br - 1.0) * vec3(0.028);

    gl_FragColor = vec4(col, 1.0);
  }
`;

const SPRITE_VS = `
  attribute vec3 aPos;
  attribute vec2 aUV;
  attribute vec4 aColor;
  uniform mat4 uMVP;
  varying vec2 vUV;
  varying vec4 vColor;
  varying vec3 vWorldPos;
  void main() {
    vUV = aUV;
    vColor = aColor;
    vWorldPos = aPos;
    gl_Position = uMVP * vec4(aPos, 1.0);
  }
`;

const SPRITE_FS = `
  precision mediump float;
  uniform sampler2D uTex;
  uniform vec3 uCamPos;
  uniform vec3 uCamDir;
  uniform float uFogStrength;
  uniform float uFlashWhite;
  uniform vec3 uOverrideColor;
  uniform float uOverrideMix;
  uniform float uBrightness;
  varying vec2 vUV;
  varying vec4 vColor;
  varying vec3 vWorldPos;
  void main() {
    vec4 tex = texture2D(uTex, vUV);
    if (tex.a < 0.08) discard;

    vec3 fromCam = vWorldPos - uCamPos;
    float dist = length(fromCam);
    float cosAng = dot(fromCam / max(dist, 0.001), normalize(uCamDir));
    float spot = smoothstep(0.52, 0.95, cosAng) / (1.0 + dist * dist * 0.008);

    float shade = 0.56 + spot * 0.78;
    vec3 col = tex.rgb * vColor.rgb * min(1.42, shade);
    col = mix(col, vec3(1.0, 0.92, 0.72), uFlashWhite * 0.85);
    col = mix(col, uOverrideColor, uOverrideMix);

    float fog = clamp((dist - 11.0) / 42.0, 0.0, 0.84) * uFogStrength;
    col = mix(col, vec3(0.015, 0.012, 0.018), fog);

    float br = max(0.35, uBrightness);
    col = pow(max(col, vec3(0.0)), vec3(1.0 / mix(1.0, br, 0.45))) * mix(0.65, 1.38, clamp((br - 0.5) / 1.3, 0.0, 1.0));

    gl_FragColor = vec4(col, tex.a * vColor.a);
  }
`;

// 3D Modern Military Viewmodel Shader: machined gunmetal specular, matte polymer/Kevlar shading,
// Fresnel edge definition, real-time 3D muzzle-flash bounce light, and articulated bolt/pump/mag animation
const WEAPON_VS = `
  attribute vec3 aPos;
  attribute vec3 aNorm;
  attribute vec3 aColor;
  attribute float aPart;
  attribute float aMetal;
  uniform mat4 uProj;
  uniform mat4 uModel;
  uniform float uBoltBack;
  uniform float uPumpBack;
  uniform float uMagDrop;
  uniform float uFlashScale;
  uniform float uFlashSpin;
  uniform vec3 uMuzzlePos;
  varying vec3 vViewPos;
  varying vec3 vNorm;
  varying vec3 vColor;
  varying float vPart;
  varying float vMetal;
  varying float vLocalZ;
  void main() {
    vec3 p = aPos;
    vec3 n = aNorm;
    if (aPart > 0.5 && aPart < 1.5) {
      // Part 1: Reciprocating steel bolt carrier / slide / charging handle
      p.z += uBoltBack;
    } else if (aPart > 1.5 && aPart < 2.5) {
      // Part 2: Shotgun pump forend + gripping support hand
      p.z += uPumpBack;
    } else if (aPart > 2.5 && aPart < 3.5) {
      // Part 3: Detachable tactical magazine (drops out & seats back in on reload)
      p.y -= uMagDrop * 0.26;
      p.z += uMagDrop * 0.045;
    } else if (aPart > 5.5) {
      // Part 6: 3D multi-fin star muzzle flash at barrel tip
      float sc = uFlashScale > 0.01 ? (0.45 + uFlashScale * 0.95) : 0.0;
      vec3 rel = (p - uMuzzlePos) * sc;
      float cs = cos(uFlashSpin);
      float sn = sin(uFlashSpin);
      p = uMuzzlePos + vec3(rel.x * cs - rel.y * sn, rel.x * sn + rel.y * cs, rel.z);
    }
    vec4 viewPos = uModel * vec4(p, 1.0);
    vViewPos = viewPos.xyz;
    vNorm = normalize((uModel * vec4(n, 0.0)).xyz);
    vColor = aColor;
    vPart = aPart;
    vMetal = aMetal;
    vLocalZ = aPos.z;
    gl_Position = uProj * viewPos;
  }
`;

const WEAPON_FS = `
  precision mediump float;
  uniform float uMuzzleFlash;
  uniform vec3 uMuzzleViewPos;
  uniform float uOverclock;
  uniform float uTime;
  uniform float uBrightness;
  varying vec3 vViewPos;
  varying vec3 vNorm;
  varying vec3 vColor;
  varying float vPart;
  varying float vMetal;
  varying float vLocalZ;
  void main() {
    float br = max(0.35, uBrightness);
    // Part 6: 3D incandescent muzzle flash bloom
    if (vPart > 5.5) {
      if (uMuzzleFlash < 0.01) discard;
      vec3 fireCol = mix(vec3(1.0, 0.42, 0.08), vec3(1.0, 0.96, 0.84), clamp(vMetal, 0.0, 1.0));
      gl_FragColor = vec4(fireCol * (1.25 + uMuzzleFlash * 0.55), clamp(uMuzzleFlash * 0.95, 0.0, 0.94));
      return;
    }

    // Part 4: Self-illuminated tactical red-dot / holographic reticle, tritium sights & PEQ laser dot
    if (vPart > 3.5 && vPart < 4.5) {
      float pulse = 1.45 + 0.12 * sin(uTime * 14.0);
      gl_FragColor = vec4(vColor * pulse, 1.0);
      return;
    }

    vec3 n = normalize(vNorm);
    vec3 V = normalize(-vViewPos);

    // Part 5: Coated anti-reflective tactical optic glass lens (translucent so ADS stays crystal clear)
    if (vPart > 4.5 && vPart < 5.5) {
      float fres = pow(1.0 - max(dot(n, V), 0.0), 2.5);
      vec3 lensCol = mix(vColor, vec3(0.28, 0.72, 0.88), fres * 0.55);
      gl_FragColor = vec4(lensCol, 0.16 + fres * 0.22);
      return;
    }

    // Studio-grade tactical gunmetal & polymer lighting in camera space
    vec3 keyDir = normalize(vec3(0.36, 0.86, 0.44));
    vec3 fillDir = normalize(vec3(-0.70, 0.26, 0.62));
    vec3 backDir = normalize(vec3(0.15, -0.35, -0.92));

    float keyDiff = max(dot(n, keyDir), 0.0);
    float fillDiff = max(dot(n, fillDir), 0.0);
    float backDiff = max(dot(n, backDir), 0.0);

    vec3 keyH = normalize(keyDir + V);
    vec3 fillH = normalize(fillDir + V);
    float shininess = mix(14.0, 68.0, vMetal);
    float specStr = mix(0.16, 0.92, vMetal);
    float keySpec = pow(max(dot(n, keyH), 0.0), shininess) * specStr;
    float fillSpec = pow(max(dot(n, fillH), 0.0), shininess * 0.6) * specStr * 0.35;
    float fresnel = pow(1.0 - max(dot(n, V), 0.0), 3.0) * mix(0.16, 0.48, vMetal);

    vec3 ambient = vec3(0.26, 0.29, 0.33);
    vec3 diffuse = vec3(0.84, 0.87, 0.92) * keyDiff
                 + vec3(0.34, 0.30, 0.26) * fillDiff
                 + vec3(0.18, 0.22, 0.27) * backDiff;
    vec3 specCol = mix(vec3(0.75, 0.78, 0.82), vColor * 1.45 + vec3(0.32), vMetal);
    vec3 col = vColor * (ambient + diffuse)
             + specCol * (keySpec + fillSpec)
             + vec3(0.34, 0.40, 0.48) * fresnel;

    // Real-time 3D muzzle flash warm orange bounce light across barrel, rails & gloved hands
    if (uMuzzleFlash > 0.01) {
      vec3 toMuz = uMuzzleViewPos - vViewPos;
      float md = length(toMuz);
      vec3 ML = toMuz / max(md, 0.001);
      float mAtt = (uMuzzleFlash * 1.55) / (1.0 + md * md * 7.5);
      float mDiff = max(dot(n, ML), 0.15);
      vec3 mH = normalize(ML + V);
      float mSpec = pow(max(dot(n, mH), 0.0), 26.0) * (0.35 + vMetal * 0.65);
      col += vec3(1.0, 0.62, 0.22) * mAtt * (vColor * mDiff * 1.4 + mSpec);
    }

    // Subtle overclock heat-blued barrel & rail ember glow at higher upgrade tiers
    if (uOverclock > 0.01 && vMetal > 0.55) {
      float barrelHeat = smoothstep(-0.16, -0.44, vLocalZ) * uOverclock;
      float throb = 0.78 + 0.22 * sin(uTime * 8.0);
      col += vec3(0.95, 0.28, 0.05) * barrelHeat * 0.24 * throb;
    }

    col = pow(max(col, vec3(0.0)), vec3(1.0 / mix(1.0, br, 0.45))) * mix(0.65, 1.38, clamp((br - 0.5) / 1.3, 0.0, 1.0));

    gl_FragColor = vec4(col, 1.0);
  }
`;

// View-space 4x4 transform matrix: Translate(tx,ty,tz) * RotateY(yaw) * RotateX(pitch) * RotateZ(roll)
function mat4Viewmodel(tx, ty, tz, pitchX, yawY, rollZ) {
  const cy = Math.cos(yawY), sy = Math.sin(yawY);
  const cx = Math.cos(pitchX), sx = Math.sin(pitchX);
  const cz = Math.cos(rollZ), sz = Math.sin(rollZ);
  const out = new Float32Array(16);
  out[0] = cy * cz + sy * sx * sz;
  out[1] = cx * sz;
  out[2] = -sy * cz + cy * sx * sz;
  out[3] = 0;

  out[4] = -cy * sz + sy * sx * cz;
  out[5] = cx * cz;
  out[6] = sy * sz + cy * sx * cz;
  out[7] = 0;

  out[8] = sy * cx;
  out[9] = -sx;
  out[10] = cy * cx;
  out[11] = 0;

  out[12] = tx;
  out[13] = ty;
  out[14] = tz;
  out[15] = 1;
  return out;
}

// General 3D world transform matrix: Translate(x,y,z) * RotateY(ry) * RotateX(rx) * RotateZ(rz) * Scale(sx,sy,sz)
function mat4Transform3D(x, y, z, rx, ry, rz, sx, sy = sx, sz = sx) {
  const cy = Math.cos(ry), syr = Math.sin(ry);
  const cx = Math.cos(rx), sxr = Math.sin(rx);
  const cz = Math.cos(rz), szr = Math.sin(rz);
  const out = new Float32Array(16);
  out[0] = (cy * cz + syr * sxr * szr) * sx;
  out[1] = (cx * szr) * sx;
  out[2] = (-syr * cz + cy * sxr * szr) * sx;
  out[3] = 0;

  out[4] = (-cy * szr + syr * sxr * cz) * sy;
  out[5] = (cx * cz) * sy;
  out[6] = (syr * szr + cy * sxr * cz) * sy;
  out[7] = 0;

  out[8] = (syr * cx) * sz;
  out[9] = (-sxr) * sz;
  out[10] = (cy * cx) * sz;
  out[11] = 0;

  out[12] = x;
  out[13] = y;
  out[14] = z;
  out[15] = 1;
  return out;
}

export class GameRenderer {
  constructor(glCanvas, hudCanvas) {
    this.glCanvas = glCanvas;
    this.hudCanvas = hudCanvas;
    this.hudCtx = hudCanvas.getContext('2d');
    this.gl = glCanvas.getContext('webgl', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!this.gl) {
      throw new Error('WebGL not supported in this browser.');
    }

    this.textures = {};
    this.staticBatches = {};
    this.entityMeshes = {};
    this.weaponMeshes = {};
    this.wallWeaponMeshes = {};
    this.heroRifleMesh = null;
    this.bloodMeshes = {};
    this.bloodDecals = [];
    this.bloodGibs = [];
    this.bloodMounds3D = [];
    this.particles = [];
    this.tracers = [];
    this.visorBlood = [];
    this.shellCasings = [];

    this.brightness = 1.0;
    this.menuSmoke = [];
    this.menuAliens = [];
    this._menuSmokeAccum = 0;
    this._menuExhaleTimer = 0;

    this.dynamicLight = { x: 0, y: 2, z: 0, color: [1, 0.72, 0.35], intensity: 0 };
    this.time = 0;
    this.shotgunPumpTimer = 0;
    this._prevMuzzleFlash = 0;
    this._flashSpin = 0;
    this.contextLost = false;
    this._enabledAttribs = new Set();

    glCanvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
    }, false);
    glCanvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this._enabledAttribs.clear();
      this.textures = {};
      this.staticBatches = {};
      this.entityMeshes = {};
      this.weaponMeshes = {};
      this.wallWeaponMeshes = {};
      this.heroRifleMesh = null;
      this.bloodMeshes = {};
      this._initGL();
      this._uploadTextures();
      this._buildStaticArena();
      this._buildEntityModels();
      this._buildBloodModels();
      this._buildWeaponModels();
      this.resize(true);
    }, false);

    this._initGL();
    this._uploadTextures();
    this._buildStaticArena();
    this._buildEntityModels();
    this._buildBloodModels();
    this._buildWeaponModels();
    this._initMenuDiorama();
    this.resize(true);
  }

  setBrightness(val) {
    this.brightness = Math.max(0.45, Math.min(2.0, Number(val) || 1.0));
  }

  _initMenuDiorama() {
    // 22 animated 3D aliens stalking out of the dark horror corridor behind the smoking 3D soldier!
    const roster = [
      // Close flankers framing both sides of the soldier's shoulders
      { type: 'skitter', x: -3.2, z: 14.8, speed: 1.05, height: 1.88, laneX: -3.2, zMin: -12, zMax: 17.8 },
      { type: 'skitter', x: 3.6, z: 15.6, speed: 1.15, height: 1.92, laneX: 3.6, zMin: -12, zMax: 18.0 },
      { type: 'crawler', x: -1.6, z: 16.5, speed: 1.45, height: 0.96, crawler: true, laneX: -1.6, zMin: -10, zMax: 18.4 },
      { type: 'crawler', x: 2.3, z: 14.2, speed: 1.38, height: 0.94, crawler: true, laneX: 2.3, zMin: -10, zMax: 18.2 },
      // Mid-corridor pack surging forward around the central crates & pillars
      { type: 'spitter', x: -4.8, z: 11.4, speed: 0.92, height: 1.85, laneX: -4.8, zMin: -14, zMax: 17.4 },
      { type: 'mauler', x: 5.2, z: 11.8, speed: 0.85, height: 2.38, laneX: 5.2, zMin: -14, zMax: 17.2 },
      { type: 'skitter', x: -0.6, z: 12.2, speed: 1.22, height: 1.86, laneX: -0.6, zMin: -13, zMax: 17.2 },
      { type: 'crawler', x: 0.9, z: 10.6, speed: 1.50, height: 0.96, crawler: true, laneX: 0.9, zMin: -12, zMax: 18.1 },
      { type: 'spitter', x: 4.1, z: 8.6, speed: 0.95, height: 1.88, laneX: 4.1, zMin: -15, zMax: 17.5 },
      { type: 'skitter', x: -2.5, z: 8.1, speed: 1.18, height: 1.90, laneX: -2.5, zMin: -14, zMax: 17.6 },
      { type: 'mauler', x: -5.6, z: 6.4, speed: 0.88, height: 2.42, laneX: -5.6, zMin: -15, zMax: 17.0 },
      { type: 'crawler', x: -3.8, z: 6.8, speed: 1.42, height: 0.94, crawler: true, laneX: -3.8, zMin: -13, zMax: 18.2 },
      { type: 'skitter', x: 2.1, z: 5.4, speed: 1.26, height: 1.88, laneX: 2.1, zMin: -15, zMax: 17.6 },
      { type: 'crawler', x: 5.6, z: 4.9, speed: 1.35, height: 0.95, crawler: true, laneX: 5.6, zMin: -14, zMax: 18.0 },
      { type: 'spitter', x: -1.4, z: 3.2, speed: 0.90, height: 1.86, laneX: -1.4, zMin: -16, zMax: 17.2 },
      { type: 'skitter', x: 6.4, z: 2.4, speed: 1.12, height: 1.94, laneX: 6.4, zMin: -16, zMax: 17.4 },
      { type: 'mauler', x: 3.2, z: -0.8, speed: 0.84, height: 2.46, laneX: 3.2, zMin: -17, zMax: 17.0 },
      // Overhead swooping Plasma Wasps under the ceiling steel girders
      { type: 'wasp', x: -3.4, z: 12.6, y: 3.05, speed: 1.30, height: 0.88, flying: true, hoverHeight: 3.05, laneX: -3.4, zMin: -13, zMax: 17.5 },
      { type: 'wasp', x: 3.1, z: 9.2, y: 3.45, speed: 1.40, height: 0.86, flying: true, hoverHeight: 3.45, laneX: 3.1, zMin: -14, zMax: 17.5 },
      { type: 'wasp', x: -0.5, z: 5.8, y: 3.85, speed: 1.25, height: 0.90, flying: true, hoverHeight: 3.85, laneX: -0.5, zMin: -15, zMax: 17.5 },
      // Looming Horror Bosses towering in the crimson mist at the back of the corridor!
      { type: 'tyrant', x: -2.2, z: 1.6, speed: 0.62, height: 3.65, boss: true, laneX: -2.2, zMin: -16, zMax: 14.5 },
      { type: 'reaper', x: 2.4, z: -3.4, speed: 0.72, height: 3.55, boss: true, laneX: 2.4, zMin: -18, zMax: 14.2 },
    ];
    this.menuAliens = roster.map((a, idx) => ({
      ...a,
      y: a.y || 0,
      animOffset: idx * 0.73,
      weavePhase: idx * 1.17,
    }));
    this.menuSmoke = [];
  }

  _setEnabledAttribs(locs) {
    const gl = this.gl;
    const next = new Set();
    for (const loc of locs) {
      if (loc >= 0) next.add(loc);
    }
    for (const loc of this._enabledAttribs) {
      if (!next.has(loc)) gl.disableVertexAttribArray(loc);
    }
    for (const loc of next) {
      if (!this._enabledAttribs.has(loc)) gl.enableVertexAttribArray(loc);
    }
    this._enabledAttribs = next;
  }

  _compileShader(type, src) {
    const gl = this.gl;
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.error('Shader error:', gl.getShaderInfoLog(s));
    }
    return s;
  }

  _createProgram(vsSrc, fsSrc) {
    const gl = this.gl;
    const p = gl.createProgram();
    gl.attachShader(p, this._compileShader(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(p, this._compileShader(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.error('Program link error:', gl.getProgramInfoLog(p));
    }
    return p;
  }

  _initGL() {
    const gl = this.gl;
    this.worldProg = this._createProgram(WORLD_VS, WORLD_FS);
    this.modelProg = this._createProgram(MODEL_VS, MODEL_FS);
    this.spriteProg = this._createProgram(SPRITE_VS, SPRITE_FS);
    this.weaponProg = this._createProgram(WEAPON_VS, WEAPON_FS);

    this.wLoc = {
      aPos: gl.getAttribLocation(this.worldProg, 'aPos'),
      aNorm: gl.getAttribLocation(this.worldProg, 'aNorm'),
      aUV: gl.getAttribLocation(this.worldProg, 'aUV'),
      aColor: gl.getAttribLocation(this.worldProg, 'aColor'),
      uMVP: gl.getUniformLocation(this.worldProg, 'uMVP'),
      uTex: gl.getUniformLocation(this.worldProg, 'uTex'),
      uCamPos: gl.getUniformLocation(this.worldProg, 'uCamPos'),
      uCamDir: gl.getUniformLocation(this.worldProg, 'uCamDir'),
      uFlashPos: gl.getUniformLocation(this.worldProg, 'uFlashPos'),
      uFlashColor: gl.getUniformLocation(this.worldProg, 'uFlashColor'),
      uFlashIntensity: gl.getUniformLocation(this.worldProg, 'uFlashIntensity'),
      uOverdrive: gl.getUniformLocation(this.worldProg, 'uOverdrive'),
      uTime: gl.getUniformLocation(this.worldProg, 'uTime'),
      uBrightness: gl.getUniformLocation(this.worldProg, 'uBrightness'),
    };

    this.mLoc = {
      aPos: gl.getAttribLocation(this.modelProg, 'aPos'),
      aNorm: gl.getAttribLocation(this.modelProg, 'aNorm'),
      aColor: gl.getAttribLocation(this.modelProg, 'aColor'),
      aPart: gl.getAttribLocation(this.modelProg, 'aPart'),
      uMVP: gl.getUniformLocation(this.modelProg, 'uMVP'),
      uModel: gl.getUniformLocation(this.modelProg, 'uModel'),
      uAnimPhase: gl.getUniformLocation(this.modelProg, 'uAnimPhase'),
      uAttack: gl.getUniformLocation(this.modelProg, 'uAttack'),
      uIsFlying: gl.getUniformLocation(this.modelProg, 'uIsFlying'),
      uTwitch: gl.getUniformLocation(this.modelProg, 'uTwitch'),
      uTime: gl.getUniformLocation(this.modelProg, 'uTime'),
      uCamPos: gl.getUniformLocation(this.modelProg, 'uCamPos'),
      uCamDir: gl.getUniformLocation(this.modelProg, 'uCamDir'),
      uFlashPos: gl.getUniformLocation(this.modelProg, 'uFlashPos'),
      uFlashColor: gl.getUniformLocation(this.modelProg, 'uFlashColor'),
      uFlashIntensity: gl.getUniformLocation(this.modelProg, 'uFlashIntensity'),
      uFlashWhite: gl.getUniformLocation(this.modelProg, 'uFlashWhite'),
      uOverrideColor: gl.getUniformLocation(this.modelProg, 'uOverrideColor'),
      uOverrideMix: gl.getUniformLocation(this.modelProg, 'uOverrideMix'),
      uBrightness: gl.getUniformLocation(this.modelProg, 'uBrightness'),
    };

    this.sLoc = {
      aPos: gl.getAttribLocation(this.spriteProg, 'aPos'),
      aUV: gl.getAttribLocation(this.spriteProg, 'aUV'),
      aColor: gl.getAttribLocation(this.spriteProg, 'aColor'),
      uMVP: gl.getUniformLocation(this.spriteProg, 'uMVP'),
      uTex: gl.getUniformLocation(this.spriteProg, 'uTex'),
      uCamPos: gl.getUniformLocation(this.spriteProg, 'uCamPos'),
      uCamDir: gl.getUniformLocation(this.spriteProg, 'uCamDir'),
      uFogStrength: gl.getUniformLocation(this.spriteProg, 'uFogStrength'),
      uFlashWhite: gl.getUniformLocation(this.spriteProg, 'uFlashWhite'),
      uOverrideColor: gl.getUniformLocation(this.spriteProg, 'uOverrideColor'),
      uOverrideMix: gl.getUniformLocation(this.spriteProg, 'uOverrideMix'),
      uBrightness: gl.getUniformLocation(this.spriteProg, 'uBrightness'),
    };

    this.vmLoc = {
      aPos: gl.getAttribLocation(this.weaponProg, 'aPos'),
      aNorm: gl.getAttribLocation(this.weaponProg, 'aNorm'),
      aColor: gl.getAttribLocation(this.weaponProg, 'aColor'),
      aPart: gl.getAttribLocation(this.weaponProg, 'aPart'),
      aMetal: gl.getAttribLocation(this.weaponProg, 'aMetal'),
      uProj: gl.getUniformLocation(this.weaponProg, 'uProj'),
      uModel: gl.getUniformLocation(this.weaponProg, 'uModel'),
      uBoltBack: gl.getUniformLocation(this.weaponProg, 'uBoltBack'),
      uPumpBack: gl.getUniformLocation(this.weaponProg, 'uPumpBack'),
      uMagDrop: gl.getUniformLocation(this.weaponProg, 'uMagDrop'),
      uFlashScale: gl.getUniformLocation(this.weaponProg, 'uFlashScale'),
      uMuzzleFlash: gl.getUniformLocation(this.weaponProg, 'uMuzzleFlash'),
      uFlashSpin: gl.getUniformLocation(this.weaponProg, 'uFlashSpin'),
      uMuzzlePos: gl.getUniformLocation(this.weaponProg, 'uMuzzlePos'),
      uMuzzleViewPos: gl.getUniformLocation(this.weaponProg, 'uMuzzleViewPos'),
      uOverclock: gl.getUniformLocation(this.weaponProg, 'uOverclock'),
      uTime: gl.getUniformLocation(this.weaponProg, 'uTime'),
      uBrightness: gl.getUniformLocation(this.weaponProg, 'uBrightness'),
    };

    this.dynVbo = gl.createBuffer();
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  _uploadTextureCanvas(canvas, repeat = true) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    // Immediately release temporary 2D canvas IOSurface memory on iOS Safari
    canvas.width = 0;
    canvas.height = 0;
    return tex;
  }

  _uploadTextures() {
    const raw = createArenaTextures();
    for (const [key, val] of Object.entries(raw)) {
      const repeat = ['wall', 'floor', 'crate', 'pillar', 'platform', 'ramp'].includes(key);
      if (Array.isArray(val)) {
        this.textures[key] = val.map((c) => this._uploadTextureCanvas(c, false));
      } else {
        this.textures[key] = this._uploadTextureCanvas(val, repeat);
      }
    }
  }

  _buildStaticArena() {
    const gl = this.gl;
    const groups = {};
    const pushQuad = (texKey, p0, p1, p2, p3, norm, uv0, uv1, uv2, uv3, col) => {
      if (!groups[texKey]) groups[texKey] = [];
      const g = groups[texKey];
      const pushV = (p, uv) => {
        g.push(p[0], p[1], p[2], norm[0], norm[1], norm[2], uv[0], uv[1], col[0], col[1], col[2]);
      };
      pushV(p0, uv0); pushV(p1, uv1); pushV(p2, uv2);
      pushV(p0, uv0); pushV(p2, uv2); pushV(p3, uv3);
    };

    // Main Expanded Horror Facility Floor (76x76)
    const hs = MAP_CONFIG.halfSize;
    pushQuad(
      'floor',
      [-hs, 0, -hs], [hs, 0, -hs], [hs, 0, hs], [-hs, 0, hs],
      [0, 1, 0],
      [0, 0], [26, 0], [26, 26], [0, 26],
      [0.72, 0.76, 0.80]
    );

    // Arena Solid Boxes
    for (const b of MAP_CONFIG.boxes) {
      const x0 = b.x - b.w * 0.5, x1 = b.x + b.w * 0.5;
      const z0 = b.z - b.d * 0.5, z1 = b.z + b.d * 0.5;
      const y0 = b.y0, y1 = b.y1;
      const h = y1 - y0;
      const c = b.tint || [1, 1, 1];
      const uScale = b.tex === 'armory' ? 1 / Math.max(b.w, 1) : 0.28;
      const vScale = b.tex === 'armory' ? 1 / Math.max(h, 1) : 0.28;
      const uW = b.tex === 'armory' ? 1 : Math.max(1, Math.round(b.w * uScale));
      const uD = b.tex === 'armory' ? 1 : Math.max(1, Math.round(b.d * uScale));
      const vH = b.tex === 'armory' ? 1 : Math.max(1, Math.round(h * vScale));

      // Front (+Z)
      pushQuad(b.tex, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [0, vH], [uW, vH], [uW, 0], [0, 0], c);
      // Back (-Z)
      pushQuad(b.tex, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [0, vH], [uW, vH], [uW, 0], [0, 0], c);
      // Left (-X)
      pushQuad(b.tex, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [0, vH], [uD, vH], [uD, 0], [0, 0], c);
      // Right (+X)
      pushQuad(b.tex, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [0, vH], [uD, vH], [uD, 0], [0, 0], c);
      // Top (+Y)
      const topTex = b.tex === 'armory' ? 'platform' : b.tex;
      pushQuad(topTex, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], [0, 0], [uW, 0], [uW, uD], [0, uD], c);
    }

    // Walkable Sloped Ramps (supports both X-axis and Z-axis ramps)
    for (const r of MAP_CONFIG.ramps) {
      const c = r.tint || [0.7, 0.72, 0.76];
      if (r.axis === 'z') {
        const yBack = r.dir > 0 ? r.yLow : r.yHigh;   // at z0
        const yFront = r.dir > 0 ? r.yHigh : r.yLow;  // at z1
        pushQuad(
          'ramp',
          [r.x0, yFront, r.z1], [r.x1, yFront, r.z1], [r.x1, yBack, r.z0], [r.x0, yBack, r.z0],
          [0, 0.94, r.dir > 0 ? -0.32 : 0.32],
          [0, 0], [1, 0], [1, 3], [0, 3],
          c
        );
        // Side skirts on -X and +X
        pushQuad('platform', [r.x0, 0, r.z0], [r.x0, 0, r.z1], [r.x0, yFront, r.z1], [r.x0, yBack, r.z0], [-1, 0, 0], [0, 1], [2, 1], [2, 0], [0, 0], c);
        pushQuad('platform', [r.x1, 0, r.z1], [r.x1, 0, r.z0], [r.x1, yBack, r.z0], [r.x1, yFront, r.z1], [1, 0, 0], [0, 1], [2, 1], [2, 0], [0, 0], c);
      } else {
        const yL = r.dir > 0 ? r.yLow : r.yHigh;
        const yR = r.dir > 0 ? r.yHigh : r.yLow;
        // Sloped top deck
        pushQuad(
          'ramp',
          [r.x0, yL, r.z1], [r.x1, yR, r.z1], [r.x1, yR, r.z0], [r.x0, yL, r.z0],
          [r.dir > 0 ? -0.32 : 0.32, 0.94, 0],
          [0, 0], [3, 0], [3, 1], [0, 1],
          c
        );
        // Side skirts so ramps look solid from all angles
        pushQuad('platform', [r.x0, 0, r.z1], [r.x1, 0, r.z1], [r.x1, yR, r.z1], [r.x0, yL, r.z1], [0, 0, 1], [0, 1], [2, 1], [2, 0], [0, 0], c);
        pushQuad('platform', [r.x1, 0, r.z0], [r.x0, 0, r.z0], [r.x0, yL, r.z0], [r.x1, yR, r.z0], [0, 0, -1], [0, 1], [2, 1], [2, 0], [0, 0], c);
      }
    }

    for (const [texKey, verts] of Object.entries(groups)) {
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
      this.staticBatches[texKey] = { vbo, count: verts.length / 11 };
    }
  }

  _buildEntityModels() {
    const gl = this.gl;

    // 3D Primitive Builders outputting [x,y,z, nx,ny,nz, r,g,b, partId] (10 floats/vert)
    const addEllipsoid = (arr, cx, cy, cz, rx, ry, rz, col, part = 0, segs = 10, rings = 7) => {
      const pushV = (x, y, z, nx, ny, nz) => {
        arr.push(x, y, z, nx, ny, nz, col[0], col[1], col[2], part);
      };
      for (let r = 0; r < rings; r++) {
        const phi0 = (r / rings) * Math.PI;
        const phi1 = ((r + 1) / rings) * Math.PI;
        for (let s = 0; s < segs; s++) {
          const th0 = (s / segs) * Math.PI * 2;
          const th1 = ((s + 1) / segs) * Math.PI * 2;
          const pt = (phi, th) => {
            const nx = Math.sin(phi) * Math.cos(th);
            const ny = Math.cos(phi);
            const nz = Math.sin(phi) * Math.sin(th);
            return [cx + nx * rx, cy + ny * ry, cz + nz * rz, nx, ny, nz];
          };
          const p00 = pt(phi0, th0), p10 = pt(phi1, th0), p11 = pt(phi1, th1), p01 = pt(phi0, th1);
          pushV(...p00); pushV(...p10); pushV(...p11);
          pushV(...p00); pushV(...p11); pushV(...p01);
        }
      }
    };

    const addBox = (arr, cx, cy, cz, w, h, d, col, part = 0) => {
      const x0 = cx - w * 0.5, x1 = cx + w * 0.5;
      const y0 = cy - h * 0.5, y1 = cy + h * 0.5;
      const z0 = cz - d * 0.5, z1 = cz + d * 0.5;
      const quad = (p0, p1, p2, p3, n) => {
        const pv = (p) => arr.push(p[0], p[1], p[2], n[0], n[1], n[2], col[0], col[1], col[2], part);
        pv(p0); pv(p1); pv(p2); pv(p0); pv(p2); pv(p3);
      };
      quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]);
      quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]);
      quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]);
      quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]);
      quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0]);
      quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]);
    };

    // Connects 3D point A to point B with a volumetric 3D limb segment!
    const addLimb = (arr, x0, y0, z0, x1, y1, z1, r0, r1, col, part = 0) => {
      const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
      const len = Math.hypot(dx, dy, dz) || 0.001;
      const ux = dx / len, uy = dy / len, uz = dz / len;
      let px = -uz, py = 0, pz = ux;
      if (Math.hypot(px, py, pz) < 0.01) { px = 1; py = 0; pz = 0; }
      const plen = Math.hypot(px, py, pz);
      px /= plen; py /= plen; pz /= plen;
      const qx = uy * pz - uz * py;
      const qy = uz * px - ux * pz;
      const qz = ux * py - uy * px;
      const sides = 6;
      for (let i = 0; i < sides; i++) {
        const a0 = (i / sides) * Math.PI * 2;
        const a1 = ((i + 1) / sides) * Math.PI * 2;
        const c0 = Math.cos(a0), s0 = Math.sin(a0);
        const c1 = Math.cos(a1), s1 = Math.sin(a1);
        const n0 = [px * c0 + qx * s0, py * c0 + qy * s0, pz * c0 + qz * s0];
        const n1 = [px * c1 + qx * s1, py * c1 + qy * s1, pz * c1 + qz * s1];
        const b0 = [x0 + n0[0] * r0, y0 + n0[1] * r0, z0 + n0[2] * r0];
        const b1 = [x0 + n1[0] * r0, y0 + n1[1] * r0, z0 + n1[2] * r0];
        const t1 = [x1 + n1[0] * r1, y1 + n1[1] * r1, z1 + n1[2] * r1];
        const t0 = [x1 + n0[0] * r1, y1 + n0[1] * r1, z1 + n0[2] * r1];
        const pv = (p, n) => arr.push(p[0], p[1], p[2], n[0], n[1], n[2], col[0], col[1], col[2], part);
        pv(b0, n0); pv(b1, n1); pv(t1, n1);
        pv(b0, n0); pv(t1, n1); pv(t0, n0);
      }
    };

    const upload = (verts) => {
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
      return { vbo, count: verts.length / 10 };
    };

    // 1. SKITTERFIEND: Nightmarish hunched xenomorph-stalker with exposed spine, gaping fanged maw, 5 predator eyes & bloody scythes
    {
      const v = [];
      const flesh = [0.34, 0.24, 0.24];
      const darkChitin = [0.11, 0.10, 0.13];
      const bone = [0.78, 0.72, 0.58];
      const blood = [0.56, 0.03, 0.06];
      const darkMaw = [0.05, 0.01, 0.02];
      const eyeRed = [1.0, 0.08, 0.08];
      const eyeAmber = [1.0, 0.62, 0.08];
      // Emaciated hunched torso + pulsing bloody chest cavity + glistening ribs
      addEllipsoid(v, 0, 0.54, -0.02, 0.17, 0.23, 0.15, flesh, 0);
      addEllipsoid(v, 0, 0.52, 0.07, 0.12, 0.15, 0.10, blood, 0);
      addEllipsoid(v, 0, 0.52, 0.10, 0.055, 0.07, 0.05, [0.95, 0.08, 0.12], 4); // pulsing heart core
      for (let i = 0; i < 5; i++) {
        const ry = 0.41 + i * 0.052;
        addLimb(v, -0.15, ry, 0.02, -0.02, ry - 0.01, 0.16, 0.014, 0.01, bone, 0);
        addLimb(v, 0.15, ry, 0.02, 0.02, ry - 0.01, 0.16, 0.014, 0.01, bone, 0);
      }
      // Jagged exposed dorsal spine vertebrae curving down back
      for (let i = 0; i < 6; i++) {
        const sy = 0.36 + i * 0.08;
        const sz = -0.14 - Math.sin((i / 5) * Math.PI) * 0.05;
        addLimb(v, 0, sy, sz, 0, sy + 0.04, sz - 0.11, 0.024, 0.006, bone, 0);
      }
      // Elongated swept-back xenomorph skull + split gaping jaw + rows of curved fangs + inner tongue!
      addEllipsoid(v, 0, 0.85, 0.01, 0.13, 0.14, 0.26, darkChitin, 3);
      addEllipsoid(v, 0, 0.89, -0.14, 0.09, 0.09, 0.18, darkChitin, 3); // swept cranial crest
      addEllipsoid(v, 0, 0.74, 0.16, 0.10, 0.07, 0.12, darkMaw, 3); // gaping black throat
      addLimb(v, 0, 0.74, 0.16, 0, 0.71, 0.32, 0.022, 0.008, blood, 3); // protruding inner tongue
      // Split lower mandibles
      addLimb(v, -0.08, 0.74, 0.12, -0.11, 0.66, 0.27, 0.026, 0.012, flesh, 3);
      addLimb(v, 0.08, 0.74, 0.12, 0.11, 0.66, 0.27, 0.026, 0.012, flesh, 3);
      // Razor-sharp curved fangs (upper & lower rows)
      for (const fx of [-0.075, -0.038, 0.0, 0.038, 0.075]) {
        addLimb(v, fx, 0.79, 0.24, fx * 0.9, 0.73, 0.27, 0.012, 0.003, bone, 3);
        addLimb(v, fx * 0.85, 0.68, 0.23, fx * 0.8, 0.74, 0.26, 0.011, 0.003, bone, 3);
      }
      // 5 asymmetric piercing glowing predator eyes
      addEllipsoid(v, -0.075, 0.85, 0.22, 0.032, 0.022, 0.022, eyeRed, 4);
      addEllipsoid(v, 0.075, 0.85, 0.22, 0.032, 0.022, 0.022, eyeRed, 4);
      addEllipsoid(v, -0.042, 0.89, 0.21, 0.020, 0.018, 0.018, eyeAmber, 4);
      addEllipsoid(v, 0.042, 0.89, 0.21, 0.020, 0.018, 0.018, eyeAmber, 4);
      addEllipsoid(v, 0, 0.93, 0.19, 0.022, 0.022, 0.020, eyeRed, 4);
      // Digitigrade stalker legs with bony spurs
      addLimb(v, -0.12, 0.42, 0, -0.25, 0.24, -0.10, 0.052, 0.036, darkChitin, 1);
      addLimb(v, -0.25, 0.24, -0.10, -0.18, 0.0, 0.05, 0.036, 0.020, bone, 1);
      addLimb(v, 0.12, 0.42, 0, 0.25, 0.24, -0.10, 0.052, 0.036, darkChitin, 2);
      addLimb(v, 0.25, 0.24, -0.10, 0.18, 0.0, 0.05, 0.036, 0.020, bone, 2);
      // Long blood-soaked mantis scythe arms + secondary hook claws
      addLimb(v, -0.16, 0.66, 0.02, -0.38, 0.60, 0.20, 0.044, 0.028, flesh, 1);
      addLimb(v, -0.38, 0.60, 0.20, -0.20, 0.46, 0.50, 0.032, 0.008, bone, 1);
      addLimb(v, -0.26, 0.51, 0.39, -0.16, 0.41, 0.54, 0.018, 0.005, blood, 1);
      addLimb(v, 0.16, 0.66, 0.02, 0.38, 0.60, 0.20, 0.044, 0.028, flesh, 2);
      addLimb(v, 0.38, 0.60, 0.20, 0.20, 0.46, 0.50, 0.032, 0.008, bone, 2);
      addLimb(v, 0.26, 0.51, 0.39, 0.16, 0.41, 0.54, 0.018, 0.005, blood, 2);
      // Whipping barbed tail
      addLimb(v, 0, 0.38, -0.12, 0.08, 0.28, -0.38, 0.042, 0.024, darkChitin, 0);
      addLimb(v, 0.08, 0.28, -0.38, -0.06, 0.46, -0.58, 0.024, 0.006, blood, 0);
      this.entityMeshes.skitter = upload(v);
    }

    // 2. GORE-MAULER: Bloated meat-hulk with torn ribcage, festering glowing pustules, circular toothed lamprey maw & cleaver arms
    {
      const v = [];
      const flesh = [0.42, 0.14, 0.15];
      const dark = [0.18, 0.08, 0.09];
      const gore = [0.58, 0.03, 0.06];
      const bone = [0.82, 0.75, 0.62];
      const pustule = [0.95, 0.72, 0.12];
      // Massive bloated torso + torn open bloody gut + jagged protruding rib shards
      addEllipsoid(v, 0, 0.53, 0, 0.34, 0.29, 0.27, flesh, 0);
      addEllipsoid(v, 0, 0.50, 0.16, 0.18, 0.16, 0.12, gore, 0);
      for (let i = -2; i <= 2; i++) {
        addLimb(v, i * 0.08, 0.42, 0.24, i * 0.05, 0.50, 0.31, 0.016, 0.004, bone, 0);
        addLimb(v, i * 0.08, 0.60, 0.24, i * 0.05, 0.52, 0.31, 0.016, 0.004, bone, 0);
      }
      // Hunched meat-collar + tall bloody dorsal bone spikes + festering glowing boils
      addEllipsoid(v, 0, 0.70, -0.08, 0.29, 0.17, 0.22, dark, 0);
      for (let i = -2; i <= 2; i++) {
        addLimb(v, i * 0.11, 0.76, -0.08, i * 0.16, 0.98 - Math.abs(i) * 0.04, -0.24, 0.038, 0.008, bone, 0);
      }
      addEllipsoid(v, -0.24, 0.68, 0.08, 0.065, 0.055, 0.055, pustule, 4);
      addEllipsoid(v, 0.26, 0.62, 0.10, 0.055, 0.055, 0.05, [1.0, 0.36, 0.08], 4);
      addEllipsoid(v, -0.18, 0.78, -0.18, 0.06, 0.05, 0.05, pustule, 4);
      // Sunken skull with circular toothed lamprey maw + asymmetric burning eyes
      addEllipsoid(v, 0, 0.79, 0.16, 0.18, 0.16, 0.18, dark, 3);
      addEllipsoid(v, 0, 0.74, 0.30, 0.11, 0.095, 0.06, [0.05, 0.01, 0.02], 3);
      // Ring of 8 jagged lamprey teeth
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const tx = Math.cos(ang) * 0.095, ty = 0.74 + Math.sin(ang) * 0.082;
        addLimb(v, tx, ty, 0.32, tx * 0.55, 0.74 + Math.sin(ang) * 0.045, 0.36, 0.014, 0.003, bone, 3);
      }
      addEllipsoid(v, -0.08, 0.85, 0.30, 0.036, 0.026, 0.025, [1.0, 0.42, 0.05], 4);
      addEllipsoid(v, 0.08, 0.84, 0.30, 0.028, 0.034, 0.025, [1.0, 0.12, 0.08], 4);
      addEllipsoid(v, 0.02, 0.89, 0.29, 0.022, 0.020, 0.020, [1.0, 0.75, 0.12], 4);
      // Heavy stomping legs
      addLimb(v, -0.19, 0.34, 0, -0.22, 0.0, 0.03, 0.12, 0.095, dark, 1);
      addLimb(v, 0.19, 0.34, 0, 0.22, 0.0, 0.03, 0.12, 0.095, dark, 2);
      // Colossal mutated bone-cleaver arms with jagged bloody spurs
      addLimb(v, -0.32, 0.64, 0.04, -0.48, 0.34, 0.26, 0.11, 0.085, flesh, 1);
      addLimb(v, -0.48, 0.34, 0.26, -0.44, 0.18, 0.56, 0.072, 0.012, bone, 1);
      addLimb(v, -0.46, 0.26, 0.41, -0.38, 0.14, 0.58, 0.030, 0.006, gore, 1);
      addLimb(v, 0.32, 0.64, 0.04, 0.48, 0.34, 0.26, 0.11, 0.085, flesh, 2);
      addLimb(v, 0.48, 0.34, 0.26, 0.44, 0.18, 0.56, 0.072, 0.012, bone, 2);
      addLimb(v, 0.46, 0.26, 0.41, 0.38, 0.14, 0.58, 0.030, 0.006, gore, 2);
      this.entityMeshes.mauler = upload(v);
    }

    // 3. BILE-SPITTER: Floating necrotic wraith with skeletal ribcage cradling a pulsing acid sac, screaming unhinged skull & 8 writhing tentacles
    {
      const v = [];
      const skin = [0.24, 0.29, 0.22];
      const sac = [0.44, 0.98, 0.14];
      const dark = [0.11, 0.14, 0.11];
      const bone = [0.74, 0.76, 0.62];
      // Pulsing glowing acid sac clutched by crooked skeletal ribs
      addEllipsoid(v, 0, 0.56, -0.02, 0.22, 0.21, 0.22, sac, 4);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        addLimb(v, Math.cos(a) * 0.14, 0.72, Math.sin(a) * 0.14, Math.cos(a) * 0.25, 0.52, Math.sin(a) * 0.25, 0.018, 0.008, bone, 0);
      }
      // Elongated screaming skull with unhinged dripping acid jaw & bone halo
      addEllipsoid(v, 0, 0.84, 0.04, 0.14, 0.17, 0.16, skin, 3);
      addEllipsoid(v, 0, 0.72, 0.14, 0.09, 0.095, 0.08, [0.05, 0.12, 0.03], 3); // unhinged screaming mouth
      addEllipsoid(v, 0, 0.71, 0.17, 0.05, 0.055, 0.05, sac, 4); // glowing throat acid
      for (const fx of [-0.06, -0.02, 0.02, 0.06]) {
        addLimb(v, fx, 0.78, 0.19, fx, 0.73, 0.21, 0.010, 0.003, bone, 3);
      }
      // 4 eerie pinprick venom eyes
      addEllipsoid(v, -0.062, 0.87, 0.18, 0.032, 0.026, 0.024, [0.78, 1.0, 0.15], 4);
      addEllipsoid(v, 0.062, 0.87, 0.18, 0.032, 0.026, 0.024, [0.78, 1.0, 0.15], 4);
      addEllipsoid(v, -0.032, 0.92, 0.17, 0.020, 0.018, 0.018, [1.0, 0.95, 0.2], 4);
      addEllipsoid(v, 0.032, 0.92, 0.17, 0.020, 0.018, 0.018, [1.0, 0.95, 0.2], 4);
      // Halo of jagged back spines
      for (let i = -2; i <= 2; i++) {
        addLimb(v, i * 0.07, 0.88, -0.06, i * 0.16, 1.04 - Math.abs(i) * 0.03, -0.18, 0.018, 0.005, bone, 3);
      }
      // 8 multi-segmented writhing hanging tentacles
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const tx = Math.cos(a) * 0.17, tz = Math.sin(a) * 0.17;
        const mx = tx * 1.55, mz = tz * 1.55;
        const part = i % 2 === 0 ? 1 : 2;
        addLimb(v, tx, 0.42, tz, mx, 0.22, mz, 0.038, 0.022, dark, part);
        addLimb(v, mx, 0.22, mz, tx * 1.15, 0.02, tz * 1.15, 0.022, 0.006, skin, part);
      }
      this.entityMeshes.spitter = upload(v);
    }

    // 4. APEX XENO-TYRANT (BOSS): Towering 4-armed abyssal demon-alien with fanged furnace chest maw, curved demon horns, 6 burning eyes & barbed tail
    {
      const v = [];
      const armor = [0.16, 0.07, 0.09];
      const flesh = [0.46, 0.09, 0.11];
      const bone = [0.86, 0.78, 0.62];
      const core = [1.0, 0.36, 0.04];
      const blood = [0.64, 0.03, 0.05];
      // Towering armored chest + glowing hellfire furnace chest-maw ringed with vertical bone teeth!
      addEllipsoid(v, 0, 0.56, 0, 0.30, 0.28, 0.24, armor, 0);
      addEllipsoid(v, 0, 0.56, 0.17, 0.16, 0.14, 0.10, core, 4);
      for (let i = -3; i <= 3; i++) {
        addLimb(v, i * 0.048, 0.66, 0.22, i * 0.038, 0.58, 0.26, 0.014, 0.004, bone, 0);
        addLimb(v, i * 0.048, 0.46, 0.22, i * 0.038, 0.54, 0.26, 0.014, 0.004, bone, 0);
      }
      // Spiked shoulder pauldrons
      addLimb(v, -0.24, 0.74, 0, -0.44, 0.90, -0.06, 0.06, 0.012, bone, 0);
      addLimb(v, 0.24, 0.74, 0, 0.44, 0.90, -0.06, 0.06, 0.012, bone, 0);
      // Armored demon-skull + massive multi-segment curved horns + fanged jaw + 6 burning eyes
      addEllipsoid(v, 0, 0.86, 0.06, 0.17, 0.15, 0.20, armor, 3);
      addEllipsoid(v, 0, 0.76, 0.19, 0.11, 0.07, 0.10, [0.05, 0.01, 0.01], 3);
      for (const fx of [-0.07, -0.035, 0, 0.035, 0.07]) {
        addLimb(v, fx, 0.80, 0.25, fx, 0.74, 0.27, 0.013, 0.003, bone, 3);
      }
      // Giant curved demon horns
      addLimb(v, -0.11, 0.92, 0.02, -0.28, 1.04, -0.06, 0.048, 0.028, bone, 3);
      addLimb(v, -0.28, 1.04, -0.06, -0.34, 1.18, 0.08, 0.028, 0.008, bone, 3);
      addLimb(v, 0.11, 0.92, 0.02, 0.28, 1.04, -0.06, 0.048, 0.028, bone, 3);
      addLimb(v, 0.28, 1.04, -0.06, 0.34, 1.18, 0.08, 0.028, 0.008, bone, 3);
      // 6 blazing predatory eyes
      addEllipsoid(v, -0.085, 0.87, 0.22, 0.034, 0.024, 0.024, [1.0, 0.75, 0.08], 4);
      addEllipsoid(v, 0.085, 0.87, 0.22, 0.034, 0.024, 0.024, [1.0, 0.75, 0.08], 4);
      addEllipsoid(v, -0.045, 0.91, 0.22, 0.022, 0.018, 0.018, [1.0, 0.15, 0.08], 4);
      addEllipsoid(v, 0.045, 0.91, 0.22, 0.022, 0.018, 0.018, [1.0, 0.15, 0.08], 4);
      addEllipsoid(v, -0.11, 0.90, 0.19, 0.020, 0.018, 0.018, [1.0, 0.12, 0.08], 4);
      addEllipsoid(v, 0.11, 0.90, 0.19, 0.020, 0.018, 0.018, [1.0, 0.12, 0.08], 4);
      // Thick armored legs
      addLimb(v, -0.17, 0.34, 0, -0.20, 0.0, 0.02, 0.095, 0.078, armor, 1);
      addLimb(v, 0.17, 0.34, 0, 0.20, 0.0, 0.02, 0.095, 0.078, armor, 2);
      // 4 massive articulated double-jointed scythe arms with blood-soaked blades
      addLimb(v, -0.28, 0.70, 0, -0.52, 0.82, 0.16, 0.068, 0.042, flesh, 1);
      addLimb(v, -0.52, 0.82, 0.16, -0.40, 0.72, 0.48, 0.042, 0.010, bone, 1);
      addLimb(v, 0.28, 0.70, 0, 0.52, 0.82, 0.16, 0.068, 0.042, flesh, 2);
      addLimb(v, 0.52, 0.82, 0.16, 0.40, 0.72, 0.48, 0.042, 0.010, bone, 2);
      addLimb(v, -0.26, 0.52, 0, -0.50, 0.40, 0.24, 0.062, 0.036, armor, 1);
      addLimb(v, -0.50, 0.40, 0.24, -0.34, 0.28, 0.54, 0.036, 0.008, blood, 1);
      addLimb(v, 0.26, 0.52, 0, 0.50, 0.40, 0.24, 0.062, 0.036, armor, 2);
      addLimb(v, 0.50, 0.40, 0.24, 0.34, 0.28, 0.54, 0.036, 0.008, blood, 2);
      // Whipping spiked demon tail
      addLimb(v, 0, 0.34, -0.18, 0.10, 0.24, -0.48, 0.06, 0.03, armor, 0);
      addLimb(v, 0.10, 0.24, -0.48, -0.05, 0.46, -0.74, 0.03, 0.008, bone, 0);
      this.entityMeshes.tyrant = upload(v);
    }

    // 5. XENO-MITE (crawling): 8-legged facehugger arachnid with 6 glowing red spider eyes, serrated pincers & barbed venom sac
    {
      const v = [];
      const shell = [0.16, 0.17, 0.21];
      const venom = [0.46, 1.0, 0.12];
      const legCol = [0.10, 0.11, 0.14];
      const bone = [0.84, 0.76, 0.60];
      const blood = [0.62, 0.04, 0.06];
      addEllipsoid(v, 0, 0.42, 0.06, 0.36, 0.22, 0.42, shell, 0);
      addEllipsoid(v, 0, 0.64, -0.30, 0.29, 0.24, 0.34, venom, 4);
      // Dorsal carapace spikes
      for (const zOff of [-0.14, 0.04, 0.20]) {
        addLimb(v, 0, 0.56, zOff, 0, 0.74, zOff - 0.10, 0.032, 0.008, bone, 0);
      }
      // Cluster of 6 glowing crimson spider eyes!
      addEllipsoid(v, -0.13, 0.45, 0.44, 0.055, 0.045, 0.045, [1.0, 0.08, 0.08], 4);
      addEllipsoid(v, 0.13, 0.45, 0.44, 0.055, 0.045, 0.045, [1.0, 0.08, 0.08], 4);
      addEllipsoid(v, -0.05, 0.49, 0.46, 0.038, 0.034, 0.034, [1.0, 0.25, 0.08], 4);
      addEllipsoid(v, 0.05, 0.49, 0.46, 0.038, 0.034, 0.034, [1.0, 0.25, 0.08], 4);
      addEllipsoid(v, -0.20, 0.42, 0.38, 0.034, 0.030, 0.030, [1.0, 0.08, 0.08], 4);
      addEllipsoid(v, 0.20, 0.42, 0.38, 0.034, 0.030, 0.030, [1.0, 0.08, 0.08], 4);
      // Hooked blood-tipped snapping mandibles
      addLimb(v, -0.20, 0.32, 0.38, -0.26, 0.28, 0.58, 0.048, 0.028, bone, 3);
      addLimb(v, -0.26, 0.28, 0.58, -0.08, 0.20, 0.76, 0.028, 0.008, blood, 3);
      addLimb(v, 0.20, 0.32, 0.38, 0.26, 0.28, 0.58, 0.048, 0.028, bone, 3);
      addLimb(v, 0.26, 0.28, 0.58, 0.08, 0.20, 0.76, 0.028, 0.008, blood, 3);
      // 8 spindly high-arched arachnid legs!
      for (const zOff of [-0.26, -0.08, 0.10, 0.28]) {
        const reach = 0.72 + (zOff > 0 ? 0.10 : 0);
        addLimb(v, -0.28, 0.40, zOff, -reach, 0.56, zOff + 0.04, 0.044, 0.028, legCol, 1);
        addLimb(v, -reach, 0.56, zOff + 0.04, -reach - 0.14, 0.0, zOff + 0.10, 0.028, 0.010, bone, 1);
        addLimb(v, 0.28, 0.40, zOff, reach, 0.56, zOff + 0.04, 0.044, 0.028, legCol, 2);
        addLimb(v, reach, 0.56, zOff + 0.04, reach + 0.14, 0.0, zOff + 0.10, 0.028, 0.010, bone, 2);
      }
      this.entityMeshes.crawler = upload(v);
    }

    // 6. PLASMA WASP (flying): Swooping bio-hornet nightmare with snapping mandibles, dangling hooked talons & harpoon plasma stinger
    {
      const v = [];
      const body = [0.16, 0.13, 0.19];
      const stripe = [0.92, 0.52, 0.10];
      const wing = [0.58, 0.88, 0.96];
      const bone = [0.84, 0.76, 0.62];
      addEllipsoid(v, 0, 0.56, 0.08, 0.22, 0.20, 0.28, body, 0);
      addEllipsoid(v, 0, 0.36, -0.26, 0.18, 0.18, 0.36, stripe, 0);
      // Glowing harpoon plasma stinger
      addLimb(v, 0, 0.26, -0.50, 0, 0.06, -0.88, 0.062, 0.008, [0.1, 0.98, 1.0], 4);
      // Armored insect skull + 4 compound predator eyes + snapping fangs
      addEllipsoid(v, 0, 0.64, 0.36, 0.17, 0.17, 0.17, body, 3);
      addEllipsoid(v, -0.10, 0.67, 0.49, 0.062, 0.058, 0.042, [1.0, 0.22, 0.08], 4);
      addEllipsoid(v, 0.10, 0.67, 0.49, 0.062, 0.058, 0.042, [1.0, 0.22, 0.08], 4);
      addEllipsoid(v, 0, 0.74, 0.48, 0.032, 0.028, 0.028, [1.0, 0.85, 0.12], 4);
      addLimb(v, -0.09, 0.54, 0.44, -0.04, 0.42, 0.62, 0.028, 0.008, bone, 3);
      addLimb(v, 0.09, 0.54, 0.44, 0.04, 0.42, 0.62, 0.028, 0.008, bone, 3);
      // Dangling hooked predator talons
      addLimb(v, -0.14, 0.42, 0.14, -0.22, 0.18, 0.34, 0.030, 0.008, bone, 0);
      addLimb(v, 0.14, 0.42, 0.14, 0.22, 0.18, 0.34, 0.030, 0.008, bone, 0);
      // 4 sweeping 3D flapping wings!
      addBox(v, -0.58, 0.68, 0.04, 0.90, 0.025, 0.28, wing, 1);
      addBox(v, 0.58, 0.68, 0.04, 0.90, 0.025, 0.28, wing, 2);
      addBox(v, -0.46, 0.62, -0.18, 0.66, 0.02, 0.18, wing, 1);
      addBox(v, 0.46, 0.62, -0.18, 0.66, 0.02, 0.18, wing, 2);
      this.entityMeshes.wasp = upload(v);
    }

    // 7. HUMAN TACTICAL MARINE (multiplayer teammate with 3D modern military carbine)
    {
      const v = [];
      const armor = [0.24, 0.29, 0.34];
      const dark = [0.14, 0.16, 0.19];
      const fde = [0.46, 0.39, 0.29];
      addBox(v, 0, 0.58, 0, 0.34, 0.36, 0.22, armor, 0);
      addEllipsoid(v, 0, 0.88, 0, 0.13, 0.14, 0.14, armor, 3);
      addBox(v, 0, 0.89, 0.11, 0.18, 0.07, 0.06, [0.15, 0.88, 1.0], 4);
      addLimb(v, -0.10, 0.40, 0, -0.11, 0.0, 0, 0.075, 0.065, dark, 1);
      addLimb(v, 0.10, 0.40, 0, 0.11, 0.0, 0, 0.075, 0.065, dark, 2);
      addLimb(v, -0.22, 0.68, 0, -0.16, 0.52, 0.22, 0.055, 0.045, armor, 1);
      addLimb(v, 0.22, 0.68, 0, 0.12, 0.52, 0.18, 0.055, 0.045, armor, 2);
      // Teammate 3D tactical carbine (receiver + handguard + barrel + FDE mag + optic + stock)
      addBox(v, 0.04, 0.54, 0.24, 0.055, 0.075, 0.26, dark, 0);
      addBox(v, 0.04, 0.55, 0.44, 0.046, 0.052, 0.20, fde, 0);
      addLimb(v, 0.04, 0.55, 0.52, 0.04, 0.55, 0.72, 0.014, 0.014, dark, 0);
      addBox(v, 0.04, 0.44, 0.28, 0.036, 0.13, 0.06, fde, 0);
      addBox(v, 0.04, 0.61, 0.24, 0.042, 0.048, 0.08, dark, 0);
      addBox(v, 0.04, 0.52, 0.08, 0.045, 0.085, 0.14, dark, 0);
      this.entityMeshes.human_marine = upload(v);
    }

    // ===== 6 MORE UNIQUE HORROR BOSS 3D MODELS (7 TOTAL BOSSES EVERY 10 ROUNDS) =====

    // BOSS 2 (Wave 20): ABYSSAL BROODMOTHER — Colossal 8-legged arachnid matriarch with glowing venom sacs & bone crown
    {
      const v = [];
      const shell = [0.14, 0.11, 0.17];
      const armor = [0.22, 0.14, 0.24];
      const venom = [0.42, 1.0, 0.12];
      const bone = [0.85, 0.78, 0.62];
      const blood = [0.68, 0.03, 0.06];
      // Massive thorax + triple pulsing venom egg sacs
      addEllipsoid(v, 0, 0.44, 0.08, 0.38, 0.24, 0.44, shell, 0);
      addEllipsoid(v, 0, 0.66, -0.36, 0.36, 0.30, 0.42, venom, 4);
      addEllipsoid(v, -0.26, 0.58, -0.28, 0.17, 0.15, 0.18, [0.68, 1.0, 0.22], 4);
      addEllipsoid(v, 0.26, 0.58, -0.28, 0.17, 0.15, 0.18, [0.68, 1.0, 0.22], 4);
      // Dorsal jagged crown spikes
      for (let i = -2; i <= 2; i++) {
        addLimb(v, i * 0.11, 0.60, 0.04, i * 0.18, 0.92 - Math.abs(i) * 0.05, -0.14, 0.036, 0.008, bone, 0);
      }
      // Horrifying armored spider head + 8 blazing crimson spider eyes + huge blood-drenched pincers
      addEllipsoid(v, 0, 0.48, 0.46, 0.24, 0.18, 0.22, armor, 3);
      for (const [ex, ey, ez, er] of [
        [-0.14, 0.52, 0.62, 0.052], [0.14, 0.52, 0.62, 0.052],
        [-0.05, 0.56, 0.65, 0.042], [0.05, 0.56, 0.65, 0.042],
        [-0.22, 0.48, 0.55, 0.036], [0.22, 0.48, 0.55, 0.036],
        [-0.09, 0.62, 0.58, 0.030], [0.09, 0.62, 0.58, 0.030],
      ]) {
        addEllipsoid(v, ex, ey, ez, er, er * 0.9, er * 0.9, [1.0, 0.08, 0.10], 4);
      }
      addLimb(v, -0.22, 0.36, 0.54, -0.34, 0.30, 0.78, 0.058, 0.034, bone, 3);
      addLimb(v, -0.34, 0.30, 0.78, -0.10, 0.22, 0.98, 0.034, 0.008, blood, 3);
      addLimb(v, 0.22, 0.36, 0.54, 0.34, 0.30, 0.78, 0.058, 0.034, bone, 3);
      addLimb(v, 0.34, 0.30, 0.78, 0.10, 0.22, 0.98, 0.034, 0.008, blood, 3);
      // 8 towering blade-tipped arachnid legs
      for (const zOff of [-0.30, -0.10, 0.10, 0.30]) {
        const reach = 0.82 + (zOff > 0 ? 0.12 : 0);
        addLimb(v, -0.32, 0.44, zOff, -reach, 0.72, zOff + 0.05, 0.056, 0.034, shell, 1);
        addLimb(v, -reach, 0.72, zOff + 0.05, -reach - 0.18, 0.0, zOff + 0.14, 0.034, 0.010, bone, 1);
        addLimb(v, 0.32, 0.44, zOff, reach, 0.72, zOff + 0.05, 0.056, 0.034, shell, 2);
        addLimb(v, reach, 0.72, zOff + 0.05, reach + 0.18, 0.0, zOff + 0.14, 0.034, 0.010, bone, 2);
      }
      this.entityMeshes.broodmother = upload(v);
    }

    // BOSS 3 (Wave 30): THE FLESH BUTCHER — Stitched slaughterhouse corpse-titan with giant steel cleaver arm & meat hooks
    {
      const v = [];
      const flesh = [0.46, 0.16, 0.17];
      const darkFlesh = [0.24, 0.08, 0.09];
      const gore = [0.64, 0.02, 0.05];
      const steel = [0.38, 0.42, 0.46];
      const bone = [0.84, 0.76, 0.62];
      // Hulking stitched body + gaping bloody belly & exposed spine/ribs
      addEllipsoid(v, 0, 0.54, 0, 0.35, 0.31, 0.28, flesh, 0);
      addEllipsoid(v, 0, 0.48, 0.18, 0.22, 0.20, 0.14, gore, 0);
      addEllipsoid(v, 0, 0.50, 0.24, 0.10, 0.10, 0.08, [1.0, 0.18, 0.08], 4);
      for (let i = -2; i <= 2; i++) {
        addLimb(v, -0.22, 0.42 + i * 0.045, 0.14, -0.04, 0.44 + i * 0.045, 0.28, 0.018, 0.008, bone, 0);
        addLimb(v, 0.22, 0.42 + i * 0.045, 0.14, 0.04, 0.44 + i * 0.045, 0.28, 0.018, 0.008, bone, 0);
      }
      // Rust-stained iron meat hooks protruding from hunched shoulders
      addLimb(v, -0.28, 0.76, -0.04, -0.36, 0.98, 0.04, 0.032, 0.018, steel, 0);
      addLimb(v, -0.36, 0.98, 0.04, -0.26, 0.94, 0.18, 0.018, 0.006, gore, 0);
      addLimb(v, 0.28, 0.76, -0.04, 0.36, 0.98, 0.04, 0.032, 0.018, steel, 0);
      addLimb(v, 0.36, 0.98, 0.04, 0.26, 0.94, 0.18, 0.018, 0.006, gore, 0);
      // Caged iron butcher-mask skull with blazing furnace eyes & fanged jaw
      addEllipsoid(v, 0, 0.85, 0.10, 0.18, 0.18, 0.18, darkFlesh, 3);
      addBox(v, 0, 0.85, 0.26, 0.22, 0.025, 0.03, steel, 3);
      addBox(v, 0, 0.91, 0.25, 0.20, 0.025, 0.03, steel, 3);
      addEllipsoid(v, -0.075, 0.88, 0.25, 0.036, 0.028, 0.028, [1.0, 0.65, 0.06], 4);
      addEllipsoid(v, 0.075, 0.88, 0.25, 0.036, 0.028, 0.028, [1.0, 0.65, 0.06], 4);
      // Heavy stomping legs
      addLimb(v, -0.20, 0.34, 0, -0.22, 0.0, 0.02, 0.13, 0.10, darkFlesh, 1);
      addLimb(v, 0.20, 0.34, 0, 0.22, 0.0, 0.02, 0.13, 0.10, darkFlesh, 2);
      // Right arm: GIGANTIC blood-drenched steel butcher cleaver fused into the forearm!
      addLimb(v, 0.34, 0.66, 0.02, 0.50, 0.44, 0.24, 0.11, 0.085, flesh, 2);
      addBox(v, 0.48, 0.36, 0.54, 0.032, 0.24, 0.56, steel, 2);
      addBox(v, 0.48, 0.24, 0.56, 0.036, 0.06, 0.56, gore, 2); // dripping bloody blade edge
      // Left arm: spiked iron-and-bone hook flail
      addLimb(v, -0.34, 0.66, 0.02, -0.50, 0.42, 0.22, 0.11, 0.085, flesh, 1);
      addLimb(v, -0.50, 0.42, 0.22, -0.44, 0.24, 0.56, 0.048, 0.012, steel, 1);
      addLimb(v, -0.44, 0.24, 0.56, -0.28, 0.20, 0.62, 0.024, 0.006, gore, 1);
      this.entityMeshes.butcher = upload(v);
    }

    // BOSS 4 (Wave 40): PLAGUE LEVIATHAN — Floating eldritch horror with blinding toxic core, bone crown & 10 tentacles
    {
      const v = [];
      const skin = [0.15, 0.22, 0.15];
      const dark = [0.08, 0.12, 0.09];
      const acid = [0.46, 1.0, 0.12];
      const bone = [0.78, 0.80, 0.64];
      // Huge pulsing radioactive green core caged in 8 curved ribs
      addEllipsoid(v, 0, 0.58, 0, 0.29, 0.28, 0.29, acid, 4);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        addLimb(v, Math.cos(a) * 0.18, 0.82, Math.sin(a) * 0.18, Math.cos(a) * 0.34, 0.56, Math.sin(a) * 0.34, 0.024, 0.012, bone, 0);
        addLimb(v, Math.cos(a) * 0.34, 0.56, Math.sin(a) * 0.34, Math.cos(a) * 0.20, 0.34, Math.sin(a) * 0.20, 0.018, 0.008, bone, 0);
      }
      // Giant elongated horned plague skull + 6 neon green eyes + bone halo crown
      addEllipsoid(v, 0, 0.90, 0.06, 0.20, 0.22, 0.22, skin, 3);
      addEllipsoid(v, 0, 0.76, 0.20, 0.13, 0.12, 0.10, [0.03, 0.10, 0.02], 3);
      addEllipsoid(v, 0, 0.76, 0.24, 0.075, 0.07, 0.06, acid, 4);
      for (let i = -3; i <= 3; i++) {
        addLimb(v, i * 0.075, 0.98, -0.02, i * 0.18, 1.24 - Math.abs(i) * 0.04, -0.18, 0.028, 0.006, bone, 3);
      }
      for (const [ex, ey, ez, er] of [
        [-0.09, 0.93, 0.25, 0.040], [0.09, 0.93, 0.25, 0.040],
        [-0.045, 0.99, 0.24, 0.028], [0.045, 0.99, 0.24, 0.028],
        [-0.14, 0.98, 0.20, 0.024], [0.14, 0.98, 0.20, 0.024],
      ]) {
        addEllipsoid(v, ex, ey, ez, er, er * 0.85, er * 0.85, [0.80, 1.0, 0.18], 4);
      }
      // 10 massive writhing hanging tentacles with barbed tips
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const tx = Math.cos(a) * 0.24, tz = Math.sin(a) * 0.24;
        const mx = tx * 1.75, mz = tz * 1.75;
        const part = i % 2 === 0 ? 1 : 2;
        addLimb(v, tx, 0.40, tz, mx, 0.20, mz, 0.048, 0.026, dark, part);
        addLimb(v, mx, 0.20, mz, tx * 1.2, 0.0, tz * 1.2, 0.026, 0.007, skin, part);
      }
      this.entityMeshes.leviathan = upload(v);
    }

    // BOSS 5 (Wave 50): NIGHTMARE REAPER — Tall skeletal xenomorph assassin with colossal twin crimson scythes
    {
      const v = [];
      const obsidian = [0.08, 0.08, 0.11];
      const crimson = [0.72, 0.04, 0.09];
      const bone = [0.86, 0.80, 0.68];
      const glow = [1.0, 0.12, 0.22];
      // Gaunt tall torso + glowing crimson rib-core + swept dorsal razor fins
      addEllipsoid(v, 0, 0.58, 0, 0.18, 0.27, 0.16, obsidian, 0);
      addEllipsoid(v, 0, 0.58, 0.10, 0.09, 0.14, 0.07, glow, 4);
      for (let i = 0; i < 6; i++) {
        const sy = 0.40 + i * 0.08;
        addLimb(v, 0, sy, -0.14, 0, sy + 0.08, -0.34, 0.026, 0.006, crimson, 0);
      }
      // Swept elongated blade-crested alien skull + 6 blazing white-red eyes
      addEllipsoid(v, 0, 0.90, 0.02, 0.14, 0.15, 0.34, obsidian, 3);
      addLimb(v, 0, 0.95, -0.16, 0, 1.14, -0.54, 0.075, 0.010, bone, 3);
      for (const [ex, ey, ez] of [
        [-0.08, 0.90, 0.28], [0.08, 0.90, 0.28],
        [-0.045, 0.94, 0.26], [0.045, 0.94, 0.26],
        [-0.10, 0.94, 0.22], [0.10, 0.94, 0.22],
      ]) {
        addEllipsoid(v, ex, ey, ez, 0.030, 0.020, 0.022, [1.0, 0.92, 0.92], 4);
      }
      // Stalking digitigrade legs
      addLimb(v, -0.13, 0.42, 0, -0.26, 0.22, -0.12, 0.056, 0.038, obsidian, 1);
      addLimb(v, -0.26, 0.22, -0.12, -0.18, 0.0, 0.06, 0.038, 0.018, bone, 1);
      addLimb(v, 0.13, 0.42, 0, 0.26, 0.22, -0.12, 0.056, 0.038, obsidian, 2);
      addLimb(v, 0.26, 0.22, -0.12, 0.18, 0.0, 0.06, 0.038, 0.018, bone, 2);
      // COLOSSAL twin curved crimson bone-scythe arms!
      addLimb(v, -0.20, 0.74, 0.02, -0.54, 0.72, 0.24, 0.052, 0.034, obsidian, 1);
      addLimb(v, -0.54, 0.72, 0.24, -0.34, 0.56, 0.78, 0.046, 0.008, crimson, 1);
      addLimb(v, -0.44, 0.64, 0.52, -0.22, 0.44, 0.86, 0.028, 0.005, bone, 1);
      addLimb(v, 0.20, 0.74, 0.02, 0.54, 0.72, 0.24, 0.052, 0.034, obsidian, 2);
      addLimb(v, 0.54, 0.72, 0.24, 0.34, 0.56, 0.78, 0.046, 0.008, crimson, 2);
      addLimb(v, 0.44, 0.64, 0.52, 0.22, 0.44, 0.86, 0.028, 0.005, bone, 2);
      this.entityMeshes.reaper = upload(v);
    }

    // BOSS 6 (Wave 60): OBSIDIAN JUGGERNAUT — Heavily armored spiked iron-chitin siege titan with molten vents
    {
      const v = [];
      const armor = [0.12, 0.13, 0.16];
      const plate = [0.22, 0.23, 0.27];
      const magma = [1.0, 0.38, 0.04];
      const bone = [0.80, 0.72, 0.58];
      // Massive angular armored torso + glowing molten chest & shoulder furnace vents
      addBox(v, 0, 0.56, 0, 0.64, 0.46, 0.44, armor, 0);
      addBox(v, 0, 0.60, 0.22, 0.44, 0.24, 0.08, plate, 0);
      addBox(v, 0, 0.58, 0.26, 0.24, 0.12, 0.05, magma, 4);
      // Giant spiked shoulder armor pauldrons with dorsal magma exhaust chimneys
      addBox(v, -0.44, 0.76, 0, 0.26, 0.26, 0.34, plate, 0);
      addBox(v, 0.44, 0.76, 0, 0.26, 0.26, 0.34, plate, 0);
      addLimb(v, -0.44, 0.88, -0.04, -0.54, 1.12, -0.14, 0.055, 0.015, bone, 0);
      addLimb(v, 0.44, 0.88, -0.04, 0.54, 1.12, -0.14, 0.055, 0.015, bone, 0);
      addEllipsoid(v, -0.24, 0.86, -0.14, 0.07, 0.07, 0.07, magma, 4);
      addEllipsoid(v, 0.24, 0.86, -0.14, 0.07, 0.07, 0.07, magma, 4);
      // Armored battering-ram horned helmet head + blazing furnace visor slit
      addBox(v, 0, 0.88, 0.08, 0.30, 0.24, 0.30, armor, 3);
      addBox(v, 0, 0.89, 0.24, 0.22, 0.05, 0.04, [1.0, 0.72, 0.08], 4);
      addLimb(v, -0.14, 0.96, 0.14, -0.26, 1.08, 0.34, 0.045, 0.010, bone, 3);
      addLimb(v, 0.14, 0.96, 0.14, 0.26, 1.08, 0.34, 0.045, 0.010, bone, 3);
      // Pillar-like armored siege legs
      addLimb(v, -0.22, 0.34, 0, -0.24, 0.0, 0.02, 0.15, 0.12, armor, 1);
      addLimb(v, 0.22, 0.34, 0, 0.24, 0.0, 0.02, 0.15, 0.12, armor, 2);
      // Colossal spiked battering-ram crusher arms
      addLimb(v, -0.44, 0.66, 0.04, -0.58, 0.36, 0.24, 0.14, 0.12, armor, 1);
      addBox(v, -0.58, 0.28, 0.36, 0.22, 0.24, 0.28, plate, 1);
      addLimb(v, -0.58, 0.28, 0.48, -0.58, 0.28, 0.64, 0.036, 0.008, magma, 1);
      addLimb(v, 0.44, 0.66, 0.04, 0.58, 0.36, 0.24, 0.14, 0.12, armor, 2);
      addBox(v, 0.58, 0.28, 0.36, 0.22, 0.24, 0.28, plate, 2);
      addLimb(v, 0.58, 0.28, 0.48, 0.58, 0.28, 0.64, 0.036, 0.008, magma, 2);
      this.entityMeshes.juggernaut = upload(v);
    }

    // BOSS 7 (Wave 70): VOID OVERLORD — Hovering 4-winged triple-skulled nightmare deity with scarlet-violet void core
    {
      const v = [];
      const abyss = [0.08, 0.04, 0.12];
      const crimson = [0.68, 0.04, 0.18];
      const voidCore = [1.0, 0.14, 0.72];
      const bone = [0.88, 0.80, 0.68];
      const wingMem = [0.36, 0.04, 0.16];
      // Abyssal armored torso + blazing scarlet-violet void singularity chest core
      addEllipsoid(v, 0, 0.56, 0, 0.28, 0.30, 0.24, abyss, 0);
      addEllipsoid(v, 0, 0.58, 0.18, 0.16, 0.18, 0.12, voidCore, 4);
      // 3 Fused horned demonic skulls (center crown + 2 snarling shoulder skulls!)
      addEllipsoid(v, 0, 0.90, 0.06, 0.18, 0.18, 0.20, abyss, 3);
      addEllipsoid(v, -0.075, 0.92, 0.23, 0.038, 0.028, 0.026, [1.0, 0.15, 0.35], 4);
      addEllipsoid(v, 0.075, 0.92, 0.23, 0.038, 0.028, 0.026, [1.0, 0.15, 0.35], 4);
      addEllipsoid(v, 0, 0.98, 0.22, 0.030, 0.030, 0.024, [1.0, 0.85, 0.20], 4);
      // Center skull crown horns
      addLimb(v, -0.12, 0.98, 0.02, -0.34, 1.24, -0.10, 0.046, 0.008, bone, 3);
      addLimb(v, 0.12, 0.98, 0.02, 0.34, 1.24, -0.10, 0.046, 0.008, bone, 3);
      // Left & Right fused shoulder skulls
      addEllipsoid(v, -0.30, 0.78, 0.08, 0.12, 0.12, 0.14, crimson, 3);
      addEllipsoid(v, -0.30, 0.80, 0.21, 0.032, 0.024, 0.022, [1.0, 0.25, 0.85], 4);
      addEllipsoid(v, 0.30, 0.78, 0.08, 0.12, 0.12, 0.14, crimson, 3);
      addEllipsoid(v, 0.30, 0.80, 0.21, 0.032, 0.024, 0.022, [1.0, 0.25, 0.85], 4);
      // 4 MASSIVE sweeping skeletal demon wings (articulated left=1, right=2)
      addBox(v, -0.78, 0.74, -0.10, 1.18, 0.04, 0.42, wingMem, 1);
      addLimb(v, -0.22, 0.74, -0.10, -1.34, 0.92, -0.12, 0.044, 0.012, bone, 1);
      addBox(v, 0.78, 0.74, -0.10, 1.18, 0.04, 0.42, wingMem, 2);
      addLimb(v, 0.22, 0.74, -0.10, 1.34, 0.92, -0.12, 0.044, 0.012, bone, 2);
      addBox(v, -0.62, 0.52, -0.16, 0.88, 0.032, 0.28, wingMem, 1);
      addBox(v, 0.62, 0.52, -0.16, 0.88, 0.032, 0.28, wingMem, 2);
      // Dangling abyssal talons & whipping barbed tail
      addLimb(v, -0.18, 0.34, 0.06, -0.28, 0.04, 0.24, 0.056, 0.012, bone, 0);
      addLimb(v, 0.18, 0.34, 0.06, 0.28, 0.04, 0.24, 0.056, 0.012, bone, 0);
      addLimb(v, 0, 0.30, -0.12, 0, 0.02, -0.48, 0.06, 0.014, crimson, 0);
      this.entityMeshes.overlord = upload(v);
    }

    // 8. HERO HUMAN MILITARY OPERATOR (Home Menu 3D Diorama: battle-hardened soldier smoking a cigarette, gripping his 3D rifle!)
    {
      const v = [];
      const bduOlive = [0.23, 0.27, 0.21];
      const bduDark = [0.16, 0.19, 0.16];
      const vestCoyote = [0.36, 0.31, 0.23];
      const pouchTan = [0.44, 0.37, 0.27];
      const bootBlack = [0.09, 0.095, 0.105];
      const gearCharcoal = [0.14, 0.15, 0.17];
      const skin = [0.69, 0.51, 0.39];
      const skinShadow = [0.52, 0.36, 0.27];
      const stubble = [0.27, 0.21, 0.18];
      const helmetCol = [0.21, 0.25, 0.19];
      const goggleLens = [0.10, 0.14, 0.17];
      const cigFilter = [0.78, 0.54, 0.26];
      const cigPaper = [0.95, 0.94, 0.90];
      const cigAsh = [0.30, 0.30, 0.33];
      const cigEmber = [1.0, 0.34, 0.04];

      // Planted wide combat stance: Heavy treaded boots + armored BDU cargo pants + kneepads + drop-leg holster
      addBox(v, -0.105, 0.032, 0.035, 0.105, 0.064, 0.18, bootBlack, 0);
      addBox(v, 0.115, 0.032, 0.015, 0.105, 0.064, 0.18, bootBlack, 0);
      addLimb(v, -0.10, 0.06, 0.01, -0.095, 0.26, 0.02, 0.064, 0.068, bduDark, 0);
      addLimb(v, 0.11, 0.06, -0.01, 0.105, 0.26, 0.01, 0.064, 0.068, bduDark, 0);
      // Reinforced tactical kneepads
      addBox(v, -0.095, 0.26, 0.072, 0.088, 0.085, 0.045, gearCharcoal, 0);
      addBox(v, 0.105, 0.26, 0.062, 0.088, 0.085, 0.045, gearCharcoal, 0);
      // Muscular thighs + right drop-leg pistol holster + cargo pocket
      addLimb(v, -0.095, 0.26, 0.01, -0.085, 0.47, 0.0, 0.072, 0.082, bduOlive, 0);
      addLimb(v, 0.105, 0.26, 0.0, 0.090, 0.47, 0.0, 0.072, 0.082, bduOlive, 0);
      addBox(v, -0.165, 0.36, 0.02, 0.055, 0.11, 0.075, gearCharcoal, 0);
      addBox(v, 0.168, 0.35, 0.01, 0.045, 0.10, 0.085, bduDark, 0);

      // Pelvis + heavy tactical belt + brass buckle + side utility pouches
      addBox(v, 0.0, 0.465, 0.0, 0.26, 0.09, 0.165, bduDark, 0);
      addBox(v, 0.0, 0.505, 0.0, 0.275, 0.042, 0.18, bootBlack, 0);
      addBox(v, 0.0, 0.505, 0.095, 0.06, 0.046, 0.02, [0.58, 0.52, 0.32], 0);
      addBox(v, -0.155, 0.50, 0.03, 0.055, 0.08, 0.07, vestCoyote, 0);
      addBox(v, 0.155, 0.50, 0.03, 0.055, 0.08, 0.07, vestCoyote, 0);

      // Broad muscular torso + Ballistic Plate Carrier Vest + 3D chest magazine pouches + frag + tactical radio & whip antenna
      addBox(v, 0.0, 0.64, 0.0, 0.29, 0.25, 0.17, bduOlive, 0);
      addBox(v, 0.0, 0.65, 0.01, 0.26, 0.23, 0.20, vestCoyote, 0);
      // Triple MOLLE rifle mag pouches across lower front plate
      addBox(v, -0.075, 0.59, 0.118, 0.055, 0.095, 0.045, pouchTan, 0);
      addBox(v, 0.0, 0.59, 0.122, 0.055, 0.095, 0.045, pouchTan, 0);
      addBox(v, 0.075, 0.59, 0.118, 0.055, 0.095, 0.045, pouchTan, 0);
      // Chest admin patch + clipped frag grenade + shoulder straps
      addBox(v, 0.0, 0.70, 0.112, 0.11, 0.048, 0.02, gearCharcoal, 0);
      addEllipsoid(v, 0.105, 0.695, 0.115, 0.026, 0.034, 0.026, [0.22, 0.30, 0.20], 0);
      addBox(v, -0.105, 0.775, 0.01, 0.068, 0.042, 0.16, vestCoyote, 0);
      addBox(v, 0.105, 0.775, 0.01, 0.068, 0.042, 0.16, vestCoyote, 0);
      // Tactical comms radio on back-left + whip antenna rising past helmet!
      addBox(v, 0.13, 0.71, -0.10, 0.055, 0.11, 0.048, gearCharcoal, 0);
      addLimb(v, 0.145, 0.76, -0.105, 0.175, 1.03, -0.13, 0.008, 0.004, bootBlack, 0);
      // Armored tactical backpack on back
      addBox(v, 0.0, 0.64, -0.135, 0.22, 0.24, 0.10, bduDark, 0);

      // Rugged bare human neck + battle-hardened face + jaw stubble + brow + eyes + nose + cheek scar
      addLimb(v, 0.0, 0.76, 0.005, 0.0, 0.825, 0.012, 0.056, 0.050, skinShadow, 0);
      // Head cranium & jaw (Part 3 so head breathes calmly without twitch when uTwitch=0)
      addEllipsoid(v, 0.0, 0.875, 0.015, 0.088, 0.104, 0.096, skin, 3, 10, 8);
      // Rugged stubble jaw & chin
      addEllipsoid(v, 0.0, 0.822, 0.035, 0.066, 0.048, 0.072, stubble, 3, 8, 6);
      // Sculpted nose bridge & strong brow ridge
      addBox(v, 0.0, 0.868, 0.108, 0.024, 0.036, 0.030, skin, 3);
      addBox(v, 0.0, 0.896, 0.094, 0.118, 0.022, 0.034, skinShadow, 3);
      // Determined eyes under brow
      addBox(v, -0.036, 0.880, 0.098, 0.026, 0.014, 0.014, [0.84, 0.82, 0.78], 3);
      addBox(v, 0.036, 0.880, 0.098, 0.026, 0.014, 0.014, [0.84, 0.82, 0.78], 3);
      addBox(v, -0.035, 0.880, 0.105, 0.013, 0.012, 0.008, [0.06, 0.07, 0.09], 3);
      addBox(v, 0.035, 0.880, 0.105, 0.013, 0.012, 0.008, [0.06, 0.07, 0.09], 3);
      // Battle scar across left cheek + ears
      addLimb(v, 0.034, 0.872, 0.102, 0.062, 0.842, 0.088, 0.006, 0.004, [0.46, 0.18, 0.18], 3);
      addEllipsoid(v, -0.088, 0.872, 0.012, 0.016, 0.028, 0.018, skinShadow, 3, 5, 4);
      addEllipsoid(v, 0.088, 0.872, 0.012, 0.016, 0.028, 0.018, skinShadow, 3, 5, 4);

      // Tactical FAST Combat Helmet + NVG front mount shroud + side rails + pushed-up combat goggles + chinstrap
      addEllipsoid(v, 0.0, 0.922, 0.006, 0.108, 0.084, 0.118, helmetCol, 3, 10, 8);
      addBox(v, 0.0, 0.916, 0.095, 0.155, 0.024, 0.052, helmetCol, 3);
      // Front NVG mount shroud + side ARC accessory rails + tactical comms earmuffs
      addBox(v, 0.0, 0.946, 0.115, 0.044, 0.042, 0.026, gearCharcoal, 3);
      addBox(v, -0.106, 0.905, 0.02, 0.018, 0.028, 0.095, gearCharcoal, 3);
      addBox(v, 0.106, 0.905, 0.02, 0.018, 0.028, 0.095, gearCharcoal, 3);
      addEllipsoid(v, -0.104, 0.872, 0.008, 0.026, 0.036, 0.034, gearCharcoal, 3, 6, 5);
      addEllipsoid(v, 0.104, 0.872, 0.008, 0.026, 0.036, 0.034, gearCharcoal, 3, 6, 5);
      // Pushed-up tactical goggles resting on helmet front
      addBox(v, -0.042, 0.935, 0.110, 0.056, 0.036, 0.024, goggleLens, 3);
      addBox(v, 0.042, 0.935, 0.110, 0.056, 0.036, 0.024, goggleLens, 3);
      addBox(v, 0.0, 0.935, 0.112, 0.032, 0.018, 0.020, gearCharcoal, 3);
      // Black helmet chinstrap framing jawline
      addLimb(v, -0.086, 0.865, 0.025, -0.042, 0.802, 0.068, 0.009, 0.008, bootBlack, 3);
      addLimb(v, 0.086, 0.865, 0.025, 0.042, 0.802, 0.068, 0.009, 0.008, bootBlack, 3);

      // ===== 3D CIGARETTE CLENCHED IN CORNER OF MOUTH + GLOWING ORANGE EMBER TIP! =====
      // Tan cork filter at lips -> white rolled paper shaft -> grey ash collar -> SELF-ILLUMINATED burning ember (Part 4)!
      addLimb(v, -0.024, 0.830, 0.096, -0.040, 0.826, 0.124, 0.0085, 0.0082, cigFilter, 3);
      addLimb(v, -0.040, 0.826, 0.124, -0.072, 0.818, 0.178, 0.0082, 0.0078, cigPaper, 3);
      addLimb(v, -0.072, 0.818, 0.178, -0.079, 0.816, 0.190, 0.0078, 0.0072, cigAsh, 3);
      // Glowing incandescent burning ember tip (Part 4 self-illuminated throbbing orange-red!)
      addEllipsoid(v, -0.082, 0.815, 0.195, 0.0115, 0.0115, 0.0125, cigEmber, 4, 6, 5);

      // ===== MUSCULAR ARMS, ROLLED SLEEVES & TACTICAL GLOVES GRIPPING HIS 3D M4A1 RIFLE =====
      // Right shoulder -> elbow -> forearm -> black gloved trigger hand gripping pistol grip
      addEllipsoid(v, -0.185, 0.725, 0.0, 0.062, 0.065, 0.062, bduOlive, 0, 6, 5);
      addLimb(v, -0.185, 0.715, 0.0, -0.215, 0.585, 0.055, 0.056, 0.048, bduOlive, 0);
      addLimb(v, -0.215, 0.585, 0.055, -0.032, 0.578, 0.125, 0.044, 0.038, skin, 0);
      addEllipsoid(v, -0.022, 0.578, 0.128, 0.042, 0.040, 0.046, bootBlack, 0, 6, 5);

      // Left shoulder -> elbow -> bare muscular forearm -> black gloved support hand cradling quad-rail handguard
      addEllipsoid(v, 0.185, 0.725, 0.0, 0.062, 0.065, 0.062, bduOlive, 0, 6, 5);
      addLimb(v, 0.185, 0.715, 0.0, 0.245, 0.585, 0.095, 0.056, 0.048, bduOlive, 0);
      addLimb(v, 0.245, 0.585, 0.095, 0.172, 0.635, 0.215, 0.044, 0.038, skin, 0);
      addEllipsoid(v, 0.168, 0.638, 0.222, 0.042, 0.040, 0.048, bootBlack, 0, 6, 5);

      this.entityMeshes.menu_soldier = upload(v);
    }
  }

  // Build TRUE 3D Gruesome Blood & Gore Models (Part 5 = ultra-glossy wet arterial blood shader!)
  _buildBloodModels() {
    const gl = this.gl;
    const upload = (verts) => {
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
      return { vbo, count: verts.length / 10 };
    };

    const addEllipsoid = (arr, cx, cy, cz, rx, ry, rz, col, part = 5, segs = 7, rings = 5) => {
      const pushV = (x, y, z, nx, ny, nz) => {
        arr.push(x, y, z, nx, ny, nz, col[0], col[1], col[2], part);
      };
      for (let r = 0; r < rings; r++) {
        const phi0 = (r / rings) * Math.PI;
        const phi1 = ((r + 1) / rings) * Math.PI;
        for (let s = 0; s < segs; s++) {
          const th0 = (s / segs) * Math.PI * 2;
          const th1 = ((s + 1) / segs) * Math.PI * 2;
          const pt = (phi, th) => {
            const nx = Math.sin(phi) * Math.cos(th);
            const ny = Math.cos(phi);
            const nz = Math.sin(phi) * Math.sin(th);
            return [cx + nx * rx, cy + ny * ry, cz + nz * rz, nx, ny, nz];
          };
          const p00 = pt(phi0, th0), p10 = pt(phi1, th0), p11 = pt(phi1, th1), p01 = pt(phi0, th1);
          pushV(...p00); pushV(...p10); pushV(...p11);
          pushV(...p00); pushV(...p11); pushV(...p01);
        }
      }
    };

    const addLimb = (arr, x0, y0, z0, x1, y1, z1, r0, r1, col, part = 5) => {
      const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
      const len = Math.hypot(dx, dy, dz) || 0.001;
      const ux = dx / len, uy = dy / len, uz = dz / len;
      let px = -uz, py = 0, pz = ux;
      if (Math.hypot(px, py, pz) < 0.01) { px = 1; py = 0; pz = 0; }
      const plen = Math.hypot(px, py, pz);
      px /= plen; py /= plen; pz /= plen;
      const qx = uy * pz - uz * py;
      const qy = uz * px - ux * pz;
      const qz = ux * py - uy * px;
      const sides = 5;
      for (let i = 0; i < sides; i++) {
        const a0 = (i / sides) * Math.PI * 2;
        const a1 = ((i + 1) / sides) * Math.PI * 2;
        const c0 = Math.cos(a0), s0 = Math.sin(a0);
        const c1 = Math.cos(a1), s1 = Math.sin(a1);
        const n0 = [px * c0 + qx * s0, py * c0 + qy * s0, pz * c0 + qz * s0];
        const n1 = [px * c1 + qx * s1, py * c1 + qy * s1, pz * c1 + qz * s1];
        const b0 = [x0 + n0[0] * r0, y0 + n0[1] * r0, z0 + n0[2] * r0];
        const b1 = [x0 + n1[0] * r0, y0 + n1[1] * r0, z0 + n1[2] * r0];
        const t1 = [x1 + n1[0] * r1, y1 + n1[1] * r1, z1 + n1[2] * r1];
        const t0 = [x1 + n0[0] * r1, y1 + n0[1] * r1, z1 + n0[2] * r1];
        const pv = (p, n) => arr.push(p[0], p[1], p[2], n[0], n[1], n[2], col[0], col[1], col[2], part);
        pv(b0, n0); pv(b1, n1); pv(t1, n1);
        pv(b0, n0); pv(t1, n1); pv(t0, n0);
      }
    };

    const arterial = [0.76, 0.02, 0.04];
    const venous = [0.34, 0.01, 0.03];
    const brightBlood = [0.94, 0.04, 0.07];
    const tornMeat = [0.52, 0.06, 0.08];
    const boneIvory = [0.84, 0.77, 0.64];

    // 1. Elongated 3D glistening arterial blood globule / teardrop
    {
      const v = [];
      addEllipsoid(v, 0, 0, 0, 0.42, 0.38, 0.92, brightBlood, 5, 6, 4);
      addEllipsoid(v, 0.14, 0.10, -0.35, 0.24, 0.22, 0.45, arterial, 5, 5, 4);
      this.bloodMeshes.blood_drop = upload(v);
    }

    // 2. Jagged 3D bursting coagulated blood clot cluster
    {
      const v = [];
      addEllipsoid(v, 0, 0, 0, 0.55, 0.42, 0.58, arterial, 5, 6, 4);
      addEllipsoid(v, 0.38, 0.16, 0.22, 0.34, 0.26, 0.32, venous, 5, 5, 4);
      addEllipsoid(v, -0.35, -0.12, -0.24, 0.30, 0.24, 0.36, brightBlood, 5, 5, 4);
      addLimb(v, 0, 0, 0, 0.65, 0.35, -0.35, 0.18, 0.04, arterial, 5);
      addLimb(v, 0, 0, 0, -0.60, -0.20, 0.40, 0.16, 0.04, venous, 5);
      this.bloodMeshes.blood_clot = upload(v);
    }

    // 3. Gruesome 3D torn hunk of ragged meat & dripping sinew
    {
      const v = [];
      addEllipsoid(v, 0, 0, 0, 0.62, 0.38, 0.74, tornMeat, 5, 7, 5);
      addEllipsoid(v, 0.24, 0.18, 0.26, 0.36, 0.28, 0.34, arterial, 5, 6, 4);
      addEllipsoid(v, -0.28, -0.06, -0.28, 0.32, 0.24, 0.38, venous, 5, 6, 4);
      addLimb(v, 0.1, 0, 0.4, 0.45, -0.18, 0.95, 0.16, 0.04, brightBlood, 5);
      addLimb(v, -0.2, 0.1, -0.3, -0.52, 0.25, -0.78, 0.14, 0.03, arterial, 5);
      this.bloodMeshes.gore_meat = upload(v);
    }

    // 4. Gruesome 3D snapped bloody rib / bone shard dripping with gore
    {
      const v = [];
      addLimb(v, -0.68, -0.10, -0.22, 0.0, 0.14, 0.08, 0.14, 0.11, boneIvory, 5);
      addLimb(v, 0.0, 0.14, 0.08, 0.72, -0.08, -0.14, 0.11, 0.07, boneIvory, 5);
      // Bloody shattered bone ends + clinging meat chunks
      addEllipsoid(v, -0.68, -0.10, -0.22, 0.22, 0.18, 0.18, arterial, 5, 5, 4);
      addEllipsoid(v, 0.72, -0.08, -0.14, 0.18, 0.14, 0.16, brightBlood, 5, 5, 4);
      addEllipsoid(v, 0.12, 0.10, 0.06, 0.24, 0.16, 0.20, tornMeat, 5, 5, 4);
      this.bloodMeshes.gore_bone = upload(v);
    }

    // 5. Gruesome 3D glistening viscera / severed organ clump with trailing vein
    {
      const v = [];
      addEllipsoid(v, 0, 0.08, 0, 0.54, 0.44, 0.62, venous, 5, 7, 5);
      addEllipsoid(v, 0.32, -0.04, 0.26, 0.34, 0.30, 0.34, arterial, 5, 6, 4);
      addEllipsoid(v, -0.26, 0.18, -0.18, 0.30, 0.26, 0.32, brightBlood, 5, 6, 4);
      addLimb(v, -0.1, -0.1, 0.35, -0.45, -0.22, 0.96, 0.14, 0.05, tornMeat, 5);
      addLimb(v, -0.45, -0.22, 0.96, -0.15, -0.25, 1.38, 0.08, 0.03, arterial, 5);
      this.bloodMeshes.gore_organ = upload(v);
    }

    // 6. Raised 3D glossy coagulating floor blood mound with embedded clots & ribs
    {
      const v = [];
      addEllipsoid(v, 0, 0.04, 0, 1.0, 0.11, 0.92, venous, 5, 9, 4);
      addEllipsoid(v, 0.24, 0.07, 0.18, 0.64, 0.12, 0.58, arterial, 5, 7, 4);
      addEllipsoid(v, -0.34, 0.06, -0.22, 0.56, 0.10, 0.50, brightBlood, 5, 7, 4);
      addEllipsoid(v, 0.10, 0.13, -0.10, 0.24, 0.15, 0.26, tornMeat, 5, 5, 4);
      addLimb(v, -0.18, 0.05, 0.16, 0.22, 0.22, 0.42, 0.06, 0.03, boneIvory, 5);
      this.bloodMeshes.blood_mound = upload(v);
    }

    // 7. 3D bulging glossy wall blood splatter with thick coagulating vertical drip icicles
    {
      const v = [];
      addEllipsoid(v, 0, 0, 0.05, 0.58, 0.48, 0.16, arterial, 5, 7, 5);
      addEllipsoid(v, 0.26, 0.14, 0.07, 0.32, 0.28, 0.14, venous, 5, 6, 4);
      addLimb(v, -0.22, -0.15, 0.06, -0.24, -1.05, 0.05, 0.12, 0.04, brightBlood, 5);
      addLimb(v, 0.04, -0.12, 0.07, 0.06, -1.35, 0.06, 0.14, 0.045, arterial, 5);
      addLimb(v, 0.28, -0.10, 0.06, 0.26, -0.82, 0.05, 0.10, 0.035, venous, 5);
      this.bloodMeshes.wall_drip = upload(v);
    }
  }

  // Build TRUE 3D Modern Military First-Person Weapon Viewmodels (11 floats/vert: pos3, norm3, col3, part1, metal1)
  _buildWeaponModels() {
    const gl = this.gl;

    const upload = (verts, meta) => {
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
      return { vbo, count: verts.length / 11, ...meta };
    };

    // Transform & push oriented 3D box (supports pistol grip, curved PMAG, angled stock, bipod, glove geometry)
    const addRotatedBox = (arr, cx, cy, cz, w, h, d, rx, ry, rz, col, part = 0, metal = 0.65) => {
      const hx = w * 0.5, hy = h * 0.5, hz = d * 0.5;
      const sx = Math.sin(rx), cxr = Math.cos(rx);
      const sy = Math.sin(ry), cyr = Math.cos(ry);
      const sz = Math.sin(rz), czr = Math.cos(rz);
      const rot = (x, y, z) => {
        // Rz then Rx then Ry
        const x1 = x * czr - y * sz;
        const y1 = x * sz + y * czr;
        const z1 = z;
        const y2 = y1 * cxr - z1 * sx;
        const z2 = y1 * sx + z1 * cxr;
        const x2 = x1;
        return [x2 * cyr + z2 * sy, y2, -x2 * sy + z2 * cyr];
      };
      const quad = (p0, p1, p2, p3, n) => {
        const rn = rot(n[0], n[1], n[2]);
        const pv = (p) => {
          const rp = rot(p[0], p[1], p[2]);
          arr.push(cx + rp[0], cy + rp[1], cz + rp[2], rn[0], rn[1], rn[2], col[0], col[1], col[2], part, metal);
        };
        pv(p0); pv(p1); pv(p2); pv(p0); pv(p2); pv(p3);
      };
      quad([-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz], [0, 0, 1]);
      quad([hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz], [0, 0, -1]);
      quad([-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz], [-1, 0, 0]);
      quad([hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz], [1, 0, 0]);
      quad([-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz], [0, 1, 0]);
      quad([-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz], [0, -1, 0]);
    };

    const addBox = (arr, cx, cy, cz, w, h, d, col, part = 0, metal = 0.65) => {
      addRotatedBox(arr, cx, cy, cz, w, h, d, 0, 0, 0, col, part, metal);
    };

    // Cylindrical barrel / suppressor / tube / scope aligned along Z axis (z0 to z1)
    const addCylinderZ = (arr, cx, cy, z0, z1, r0, r1, col, part = 0, metal = 0.80, segs = 14, cap0 = true, cap1 = true, hollowWall = 0) => {
      const pv = (x, y, z, nx, ny, nz) => arr.push(x, y, z, nx, ny, nz, col[0], col[1], col[2], part, metal);
      const dz = z1 - z0;
      const dr = r0 - r1;
      const nLen = Math.hypot(dz, dr) || 1;
      const nRad = Math.abs(dz) / nLen;
      const nZ = (dz >= 0 ? dr : -dr) / nLen;

      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        const c0 = Math.cos(a0), s0 = Math.sin(a0);
        const c1 = Math.cos(a1), s1 = Math.sin(a1);
        const x00 = cx + c0 * r0, y00 = cy + s0 * r0;
        const x10 = cx + c1 * r0, y10 = cy + s1 * r0;
        const x01 = cx + c0 * r1, y01 = cy + s0 * r1;
        const x11 = cx + c1 * r1, y11 = cy + s1 * r1;

        pv(x00, y00, z0, c0 * nRad, s0 * nRad, nZ);
        pv(x10, y10, z0, c1 * nRad, s1 * nRad, nZ);
        pv(x11, y11, z1, c1 * nRad, s1 * nRad, nZ);
        pv(x00, y00, z0, c0 * nRad, s0 * nRad, nZ);
        pv(x11, y11, z1, c1 * nRad, s1 * nRad, nZ);
        pv(x01, y01, z1, c0 * nRad, s0 * nRad, nZ);

        // Optional hollow inner wall & rim rings (for open sniper scopes & wide muzzle bores!)
        if (hollowWall > 0) {
          const ir0 = Math.max(0.002, r0 - hollowWall);
          const ir1 = Math.max(0.002, r1 - hollowWall);
          const ix00 = cx + c0 * ir0, iy00 = cy + s0 * ir0;
          const ix10 = cx + c1 * ir0, iy10 = cy + s1 * ir0;
          const ix01 = cx + c0 * ir1, iy01 = cy + s0 * ir1;
          const ix11 = cx + c1 * ir1, iy11 = cy + s1 * ir1;
          // Inner bore wall (inward normals)
          pv(ix00, iy00, z0, -c0, -s0, 0);
          pv(ix11, iy11, z1, -c1, -s1, 0);
          pv(ix10, iy10, z0, -c1, -s1, 0);
          pv(ix00, iy00, z0, -c0, -s0, 0);
          pv(ix01, iy01, z1, -c0, -s0, 0);
          pv(ix11, iy11, z1, -c1, -s1, 0);
          // Front & rear bevel rings
          const nz0 = z0 > z1 ? 1 : -1;
          pv(x00, y00, z0, 0, 0, nz0); pv(ix10, iy10, z0, 0, 0, nz0); pv(x10, y10, z0, 0, 0, nz0);
          pv(x00, y00, z0, 0, 0, nz0); pv(ix00, iy00, z0, 0, 0, nz0); pv(ix10, iy10, z0, 0, 0, nz0);
          pv(x01, y01, z1, 0, 0, -nz0); pv(x11, y11, z1, 0, 0, -nz0); pv(ix11, iy11, z1, 0, 0, -nz0);
          pv(x01, y01, z1, 0, 0, -nz0); pv(ix11, iy11, z1, 0, 0, -nz0); pv(ix01, iy01, z1, 0, 0, -nz0);
        } else {
          if (cap0) {
            const nz0 = z0 > z1 ? 1 : -1;
            pv(cx, cy, z0, 0, 0, nz0);
            pv(x10, y10, z0, 0, 0, nz0);
            pv(x00, y00, z0, 0, 0, nz0);
          }
          if (cap1) {
            const nz1 = z1 > z0 ? 1 : -1;
            pv(cx, cy, z1, 0, 0, nz1);
            pv(x01, y01, z1, 0, 0, nz1);
            pv(x11, y11, z1, 0, 0, nz1);
          }
        }
      }
    };

    // Cylindrical turret / foregrip / knob aligned along Y or X axis
    const addCylinderY = (arr, cx, y0, y1, cz, r0, r1, col, part = 0, metal = 0.72, segs = 10) => {
      const pv = (x, y, z, nx, ny, nz) => arr.push(x, y, z, nx, ny, nz, col[0], col[1], col[2], part, metal);
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        const c0 = Math.cos(a0), s0 = Math.sin(a0);
        const c1 = Math.cos(a1), s1 = Math.sin(a1);
        const x00 = cx + c0 * r0, z00 = cz + s0 * r0;
        const x10 = cx + c1 * r0, z10 = cz + s1 * r0;
        const x01 = cx + c0 * r1, z01 = cz + s0 * r1;
        const x11 = cx + c1 * r1, z11 = cz + s1 * r1;
        pv(x00, y0, z00, c0, 0, s0); pv(x10, y0, z10, c1, 0, s1); pv(x11, y1, z11, c1, 0, s1);
        pv(x00, y0, z00, c0, 0, s0); pv(x11, y1, z11, c1, 0, s1); pv(x01, y1, z01, c0, 0, s0);
        pv(cx, y1, cz, 0, 1, 0); pv(x01, y1, z01, 0, 1, 0); pv(x11, y1, z11, 0, 1, 0);
        pv(cx, y0, cz, 0, -1, 0); pv(x10, y0, z10, 0, -1, 0); pv(x00, y0, z00, 0, -1, 0);
      }
    };

    const addCylinderX = (arr, x0, x1, cy, cz, r, col, part = 0, metal = 0.75, segs = 10) => {
      const pv = (x, y, z, nx, ny, nz) => arr.push(x, y, z, nx, ny, nz, col[0], col[1], col[2], part, metal);
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        const c0 = Math.cos(a0), s0 = Math.sin(a0);
        const c1 = Math.cos(a1), s1 = Math.sin(a1);
        pv(x0, cy + c0 * r, cz + s0 * r, 0, c0, s0);
        pv(x1, cy + c0 * r, cz + s0 * r, 0, c0, s0);
        pv(x1, cy + c1 * r, cz + s1 * r, 0, c1, s1);
        pv(x0, cy + c0 * r, cz + s0 * r, 0, c0, s0);
        pv(x1, cy + c1 * r, cz + s1 * r, 0, c1, s1);
        pv(x0, cy + c1 * r, cz + s1 * r, 0, c1, s1);
        pv(x1, cy, cz, 1, 0, 0); pv(x1, cy + c0 * r, cz + s0 * r, 1, 0, 0); pv(x1, cy + c1 * r, cz + s1 * r, 1, 0, 0);
        pv(x0, cy, cz, -1, 0, 0); pv(x0, cy + c1 * r, cz + s1 * r, -1, 0, 0); pv(x0, cy + c0 * r, cz + s0 * r, -1, 0, 0);
      }
    };

    // Real 3D machined Picatinny top rail slots
    const addRailTeeth = (arr, cx, yBase, zStart, zEnd, width, count, col, metal = 0.80) => {
      const len = zEnd - zStart;
      const step = len / count;
      const toothD = Math.abs(step) * 0.54;
      addBox(arr, cx, yBase, (zStart + zEnd) * 0.5, width * 0.84, 0.006, Math.abs(len), col, 0, metal);
      for (let i = 0; i < count; i++) {
        const z = zStart + (i + 0.5) * step;
        addBox(arr, cx, yBase + 0.0055, z, width, 0.0055, toothD, col, 0, metal);
      }
    };

    // Multi-fin 3D incandescent muzzle flash star geometry (Part 6, appended last for clean alpha blending)
    const addMuzzleFlash = (arr, mx, my, mz, scale = 1.0) => {
      const pushTri = (p0, p1, p2, heat) => {
        arr.push(p0[0], p0[1], p0[2], 0, 0, 1, 1.0, 0.72, 0.24, 6, heat);
        arr.push(p1[0], p1[1], p1[2], 0, 0, 1, 1.0, 0.52, 0.12, 6, heat * 0.5);
        arr.push(p2[0], p2[1], p2[2], 0, 0, 1, 1.0, 0.52, 0.12, 6, heat * 0.5);
      };
      // 4 radial star spikes perpendicular to barrel + forward jet cone
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const rOut = (i % 2 === 0 ? 0.105 : 0.072) * scale;
        const rW = 0.022 * scale;
        const dx = Math.cos(a), dy = Math.sin(a);
        const px = -dy * rW, py = dx * rW;
        const tip = [mx + dx * rOut, my + dy * rOut, mz - 0.028 * scale];
        const b1 = [mx + px, my + py, mz + 0.006 * scale];
        const b2 = [mx - px, my - py, mz + 0.006 * scale];
        pushTri(b1, b2, tip, 0.85);
        pushTri(b2, b1, tip, 0.85);
      }
      // Forward supersonic flame jet fins
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI;
        const dx = Math.cos(a) * 0.038 * scale;
        const dy = Math.sin(a) * 0.038 * scale;
        const nose = [mx, my, mz - 0.18 * scale];
        const s1 = [mx + dx, my + dy, mz];
        const s2 = [mx - dx, my - dy, mz];
        pushTri(s1, s2, nose, 1.0);
        pushTri(s2, s1, nose, 1.0);
      }
    };

    // Tactical operator gloved hands & olive/charcoal BDU forearms gripping pistol grip & handguard
    const addTacticalHands = (arr, gripPos, supPos, supPart = 0) => {
      const glove = [0.095, 0.105, 0.115];
      const knuckle = [0.16, 0.175, 0.19];
      const sleeve = [0.22, 0.25, 0.19];
      // Right trigger hand & forearm
      const [gx, gy, gz] = gripPos;
      addRotatedBox(arr, gx + 0.008, gy - 0.005, gz + 0.015, 0.056, 0.068, 0.074, 0.22, -0.06, 0, glove, 0, 0.06);
      addRotatedBox(arr, gx + 0.030, gy + 0.006, gz - 0.005, 0.014, 0.052, 0.045, 0.15, 0, 0, knuckle, 0, 0.18);
      addRotatedBox(arr, gx + 0.055, gy - 0.085, gz + 0.145, 0.072, 0.068, 0.22, -0.45, -0.26, 0.12, sleeve, 0, 0.08);
      // Left support hand & angled BDU forearm
      const [sx, sy, sz] = supPos;
      addRotatedBox(arr, sx - 0.006, sy - 0.018, sz, 0.064, 0.056, 0.084, 0.08, 0.12, -0.18, glove, supPart, 0.06);
      addRotatedBox(arr, sx - 0.032, sy - 0.004, sz - 0.004, 0.014, 0.042, 0.064, 0, 0, 0, knuckle, supPart, 0.18);
      addRotatedBox(arr, sx - 0.125, sy - 0.095, sz + 0.145, 0.074, 0.070, 0.26, -0.34, 0.56, -0.22, sleeve, supPart, 0.08);
    };

    // Clone pure 3D gun geometry (without operator hands or muzzle flash) onto a 3D tactical steel wall-buy plaque!
    const buildWallDisplay = (gunVerts, boardLen, zCenter, accentCol) => {
      const wv = gunVerts.slice();
      const plateCol = [0.08, 0.09, 0.11];
      const frameCol = [0.18, 0.21, 0.25];
      const pegCol = [0.42, 0.46, 0.52];
      // Dark armored steel mounting plaque sitting flush behind the 3D weapon (-X faces wall, +X faces room)
      addBox(wv, -0.068, -0.015, zCenter, 0.026, 0.34, boardLen, plateCol, 0, 0.55);
      // Raised steel bevel perimeter rails
      addBox(wv, -0.052, 0.155, zCenter, 0.018, 0.020, boardLen + 0.02, frameCol, 0, 0.82);
      addBox(wv, -0.052, -0.185, zCenter, 0.018, 0.020, boardLen + 0.02, frameCol, 0, 0.82);
      addBox(wv, -0.052, -0.015, zCenter - boardLen * 0.5, 0.018, 0.34, 0.020, frameCol, 0, 0.82);
      addBox(wv, -0.052, -0.015, zCenter + boardLen * 0.5, 0.018, 0.34, 0.020, frameCol, 0, 0.82);
      // Glowing neon-green / tactical horror LED outline strips so wall weapons stand out in the dark!
      addBox(wv, -0.041, 0.142, zCenter, 0.008, 0.010, boardLen - 0.04, accentCol, 4, 0.0);
      addBox(wv, -0.041, -0.172, zCenter, 0.008, 0.010, boardLen - 0.04, accentCol, 4, 0.0);
      addBox(wv, -0.041, -0.015, zCenter - boardLen * 0.48, 0.008, 0.30, 0.010, accentCol, 4, 0.0);
      addBox(wv, -0.041, -0.015, zCenter + boardLen * 0.48, 0.008, 0.30, 0.010, accentCol, 4, 0.0);
      // Steel wall-mount gun cradle pegs holding barrel & receiver
      addCylinderX(wv, -0.060, 0.016, -0.012, zCenter - boardLen * 0.22, 0.009, pegCol, 0, 0.88, 8);
      addCylinderX(wv, -0.060, 0.016, -0.012, zCenter + boardLen * 0.18, 0.009, pegCol, 0, 0.88, 8);
      return upload(wv, { boardLen, zCenter });
    };

    // Authentic modern military material palette
    const gunmetal = [0.17, 0.19, 0.22];
    const darkSteel = [0.11, 0.13, 0.155];
    const railSteel = [0.23, 0.26, 0.30];
    const chromeBolt = [0.60, 0.64, 0.70];
    const polymer = [0.10, 0.11, 0.12];
    const fde = [0.47, 0.40, 0.30];
    const fdeDark = [0.36, 0.30, 0.22];
    const olive = [0.24, 0.28, 0.21];
    const shellRed = [0.72, 0.10, 0.09];
    const brass = [0.78, 0.62, 0.24];
    const redDot = [1.0, 0.10, 0.14];
    const tritium = [0.20, 1.0, 0.42];
    const amberRet = [1.0, 0.68, 0.12];
    const lensTint = [0.08, 0.22, 0.28];

    // =========================================================================
    // 1. VX-47 / M4A1 SOPMOD BLOCK II — Modern Military Tactical Assault Rifle
    // =========================================================================
    {
      const v = [];
      const opticY = 0.086;
      const muzzlePos = [0, 0.024, -0.575];

      // Forged upper & lower receiver
      addBox(v, 0, 0.022, -0.005, 0.044, 0.042, 0.215, gunmetal, 0, 0.74);
      addBox(v, 0, -0.018, 0.008, 0.040, 0.042, 0.165, gunmetal, 0, 0.72);
      // Forward magwell flare
      addBox(v, 0, -0.028, -0.048, 0.044, 0.048, 0.068, darkSteel, 0, 0.72);
      // Brass deflector & forward assist on right side of receiver
      addBox(v, 0.027, 0.020, 0.022, 0.012, 0.020, 0.018, darkSteel, 0, 0.78);
      addCylinderZ(v, 0.026, 0.015, 0.042, 0.072, 0.007, 0.009, railSteel, 0, 0.85, 8);
      // Ejection port recess & reciprocating chrome steel bolt carrier (Part 1)
      addBox(v, 0.021, 0.023, -0.022, 0.006, 0.018, 0.072, [0.04, 0.045, 0.05], 0, 0.30);
      addBox(v, 0.0225, 0.023, -0.024, 0.007, 0.015, 0.062, chromeBolt, 1, 0.96);
      // T-handle charging latch at rear of upper receiver (Part 1)
      addBox(v, 0, 0.040, 0.106, 0.042, 0.010, 0.016, railSteel, 1, 0.84);
      // Full-length machined top Picatinny rail
      addRailTeeth(v, 0, 0.044, 0.095, -0.345, 0.024, 22, railSteel, 0.82);

      // Ventilated quad-rail / M-LOK handguard with Coyote FDE side rail panels
      addBox(v, 0, 0.020, -0.232, 0.048, 0.048, 0.235, darkSteel, 0, 0.72);
      addBox(v, -0.027, 0.020, -0.232, 0.008, 0.026, 0.195, fde, 0, 0.16);
      addBox(v, 0.027, 0.020, -0.232, 0.008, 0.026, 0.195, fde, 0, 0.16);
      addBox(v, 0, -0.008, -0.232, 0.024, 0.010, 0.220, railSteel, 0, 0.75);
      // Angled tactical polymer foregrip
      addRotatedBox(v, 0, -0.036, -0.245, 0.026, 0.056, 0.032, 0.35, 0, 0, polymer, 0, 0.10);

      // Free-floating cylindrical steel barrel, gas block, flip-up front sight & slotted compensator brake
      addCylinderZ(v, 0, 0.024, -0.345, -0.510, 0.0115, 0.0110, darkSteel, 0, 0.86, 14);
      addBox(v, 0, 0.028, -0.365, 0.024, 0.034, 0.028, railSteel, 0, 0.82);
      addBox(v, 0, 0.055, -0.365, 0.016, 0.024, 0.012, darkSteel, 0, 0.80);
      addCylinderZ(v, 0, 0.024, -0.508, -0.562, 0.0155, 0.0145, railSteel, 0, 0.88, 12, true, true, 0.004);
      // Muzzle brake side ports
      addBox(v, 0, 0.024, -0.535, 0.033, 0.010, 0.030, [0.05, 0.055, 0.06], 0, 0.40);

      // Side-mounted PEQ-15 Tactical Laser / IR Illuminator box on front top-right rail
      addBox(v, 0.026, 0.044, -0.285, 0.036, 0.022, 0.072, fdeDark, 0, 0.22);
      addCylinderZ(v, 0.033, 0.044, -0.320, -0.326, 0.0055, 0.0055, darkSteel, 0, 0.78, 8);
      addBox(v, 0.033, 0.044, -0.327, 0.0045, 0.0045, 0.002, redDot, 4, 0.0);

      // Curved 30-Round Coyote FDE PMAG Magazine (Part 3 — animates out/in during reload!)
      addRotatedBox(v, 0, -0.078, -0.048, 0.027, 0.078, 0.056, -0.08, 0, 0, fde, 3, 0.16);
      addRotatedBox(v, 0, -0.138, -0.058, 0.027, 0.068, 0.056, -0.22, 0, 0, fde, 3, 0.16);
      addRotatedBox(v, 0, -0.172, -0.066, 0.031, 0.012, 0.060, -0.22, 0, 0, polymer, 3, 0.10);

      // Ergonomic angled pistol grip, trigger guard & trigger
      addRotatedBox(v, 0, -0.078, 0.068, 0.030, 0.098, 0.042, 0.36, 0, 0, polymer, 0, 0.08);
      addBox(v, 0, -0.056, 0.018, 0.016, 0.006, 0.068, darkSteel, 0, 0.74);
      addRotatedBox(v, 0, -0.042, 0.026, 0.006, 0.024, 0.007, 0.25, 0, 0, chromeBolt, 0, 0.90);

      // Buffer tube & collapsible SOPMOD tactical buttstock
      addCylinderZ(v, 0, 0.022, 0.095, 0.255, 0.0165, 0.0165, darkSteel, 0, 0.78, 12);
      addBox(v, 0, 0.012, 0.225, 0.042, 0.074, 0.125, polymer, 0, 0.12);
      addBox(v, 0, -0.022, 0.242, 0.038, 0.048, 0.095, fde, 0, 0.14);

      // EOTech EXPS3 Holographic Sight (open hooded frame centered at y = opticY = 0.086)
      addBox(v, 0, 0.057, -0.022, 0.036, 0.014, 0.078, darkSteel, 0, 0.76);
      addBox(v, -0.022, opticY, -0.022, 0.007, 0.046, 0.064, gunmetal, 0, 0.76);
      addBox(v, 0.022, opticY, -0.022, 0.007, 0.046, 0.064, gunmetal, 0, 0.76);
      addBox(v, 0, opticY + 0.025, -0.022, 0.051, 0.007, 0.066, gunmetal, 0, 0.76);
      // Glowing red holographic reticle center dot + cardinal micro-ticks (Part 4)
      addBox(v, 0, opticY, -0.024, 0.0032, 0.0032, 0.002, redDot, 4, 0.0);
      addBox(v, -0.009, opticY, -0.024, 0.004, 0.0014, 0.002, redDot, 4, 0.0);
      addBox(v, 0.009, opticY, -0.024, 0.004, 0.0014, 0.002, redDot, 4, 0.0);
      addBox(v, 0, opticY + 0.009, -0.024, 0.0014, 0.004, 0.002, redDot, 4, 0.0);
      addBox(v, 0, opticY - 0.009, -0.024, 0.0014, 0.004, 0.002, redDot, 4, 0.0);

      // Build 3D wall-buy display model (pure gun on steel rack, no hands/flash) & standalone 3D rifle for home-menu soldier
      this.heroRifleMesh = upload(v, {});
      this.wallWeaponMeshes.pulse_rifle = buildWallDisplay(v, 0.98, -0.14, [0.22, 1.0, 0.35]);

      // Gloved operator hands
      addTacticalHands(v, [0.004, -0.074, 0.066], [-0.008, -0.018, -0.245], 0);

      // Translucent coated glass optic window (Part 5) & 3D muzzle flash (Part 6) appended last
      addBox(v, 0, opticY, -0.022, 0.037, 0.040, 0.003, lensTint, 5, 0.5);
      addMuzzleFlash(v, muzzlePos[0], muzzlePos[1], muzzlePos[2], 1.0);

      this.weaponMeshes.pulse_rifle = upload(v, {
        opticY,
        muzzlePos,
        hipPos: [0.19, -0.155, -0.37],
        adsZ: -0.245,
        boltTravel: 0.052,
        recoilKickZ: 0.065,
        recoilPitch: 0.135,
      });
    }

    // =========================================================================
    // 2. M880 BREACHER — Modern Military 12-Gauge Tactical Combat Shotgun
    // =========================================================================
    {
      const v = [];
      const opticY = 0.068;
      const muzzlePos = [0, 0.032, -0.625];

      // Heavy parkerized steel shotgun receiver
      addBox(v, 0, 0.012, -0.012, 0.048, 0.058, 0.245, gunmetal, 0, 0.78);
      // Right-side ejection port & reciprocating polished steel bolt (Part 1)
      addBox(v, 0.023, 0.018, -0.032, 0.006, 0.022, 0.088, [0.04, 0.045, 0.05], 0, 0.30);
      addBox(v, 0.0245, 0.018, -0.034, 0.007, 0.018, 0.076, chromeBolt, 1, 0.96);
      // Top tactical Picatinny rail + open Ghost-Ring rear aperture sight + tritium front blade
      addRailTeeth(v, 0, 0.042, 0.085, -0.115, 0.022, 10, railSteel, 0.82);
      // Rear ghost ring ears (open center at y = opticY = 0.068)
      addBox(v, -0.013, opticY - 0.004, 0.068, 0.005, 0.026, 0.014, darkSteel, 0, 0.80);
      addBox(v, 0.013, opticY - 0.004, 0.068, 0.005, 0.026, 0.014, darkSteel, 0, 0.80);
      addBox(v, 0, opticY + 0.010, 0.068, 0.030, 0.005, 0.012, darkSteel, 0, 0.80);
      addBox(v, -0.0095, opticY, 0.076, 0.003, 0.003, 0.002, tritium, 4, 0.0);
      addBox(v, 0.0095, opticY, 0.076, 0.003, 0.003, 0.002, tritium, 4, 0.0);

      // Heavy cylindrical 12-gauge barrel + ventilated heat shield + toothed breacher standoff choke
      addCylinderZ(v, 0, 0.032, -0.130, -0.565, 0.0155, 0.0150, darkSteel, 0, 0.86, 16, true, true, 0.0035);
      // Perforated top barrel heat shroud
      addBox(v, 0, 0.044, -0.295, 0.026, 0.010, 0.30, gunmetal, 0, 0.78);
      // Toothed breacher standoff choke at muzzle
      addCylinderZ(v, 0, 0.032, -0.562, -0.612, 0.0195, 0.0195, railSteel, 0, 0.88, 12, true, true, 0.0045);
      // Front winged sight post with glowing tritium bead aligned at y = opticY
      addBox(v, -0.010, opticY - 0.006, -0.542, 0.004, 0.024, 0.016, darkSteel, 0, 0.80);
      addBox(v, 0.010, opticY - 0.006, -0.542, 0.004, 0.024, 0.016, darkSteel, 0, 0.80);
      addBox(v, 0, opticY - 0.008, -0.542, 0.004, 0.016, 0.008, darkSteel, 0, 0.80);
      addBox(v, 0, opticY, -0.538, 0.0042, 0.0042, 0.004, tritium, 4, 0.0);

      // Full-length under-barrel cylindrical tubular magazine + steel barrel clamp + tactical light
      addCylinderZ(v, 0, -0.002, -0.130, -0.525, 0.0145, 0.0145, gunmetal, 0, 0.82, 14);
      addBox(v, 0, 0.015, -0.485, 0.036, 0.056, 0.024, railSteel, 0, 0.82);
      addCylinderZ(v, 0.028, 0.002, -0.445, -0.535, 0.011, 0.013, darkSteel, 0, 0.76, 10);

      // Left-side Tactical 4-Shell Side-Saddle Carrier (visible red 12ga buckshot shells + brass rims!)
      addBox(v, -0.027, 0.012, -0.015, 0.008, 0.044, 0.125, polymer, 0, 0.14);
      for (let i = 0; i < 4; i++) {
        const sz = -0.060 + i * 0.030;
        addCylinderY(v, -0.033, -0.014, 0.028, sz, 0.0085, 0.0085, shellRed, 0, 0.16, 10);
        addCylinderY(v, -0.033, 0.028, 0.041, sz, 0.0092, 0.0092, brass, 0, 0.94, 10);
      }

      // Ribbed Polymer Pump-Action Forend (Part 2 — slides back & forth on every shot!)
      addCylinderZ(v, 0, -0.003, -0.195, -0.390, 0.0245, 0.0235, polymer, 2, 0.10, 12);
      for (let i = 0; i < 7; i++) {
        const rz = -0.215 - i * 0.025;
        addBox(v, 0, -0.006, rz, 0.052, 0.044, 0.011, fdeDark, 2, 0.14);
      }

      // Tactical pistol grip, trigger guard & heavy combat buttstock
      addRotatedBox(v, 0, -0.068, 0.115, 0.034, 0.102, 0.044, 0.38, 0, 0, polymer, 0, 0.08);
      addBox(v, 0, -0.036, 0.052, 0.018, 0.007, 0.072, darkSteel, 0, 0.76);
      addRotatedBox(v, 0, -0.004, 0.225, 0.042, 0.076, 0.175, -0.08, 0, 0, polymer, 0, 0.10);

      // Build 3D wall-buy display model (pure shotgun on steel rack, no hands/flash)
      this.wallWeaponMeshes.shotgun = buildWallDisplay(v, 1.04, -0.15, [1.0, 0.45, 0.14]);

      // Gloved operator hands (Left hand is Part 2 so it physically pumps the forend!)
      addTacticalHands(v, [0.005, -0.064, 0.112], [-0.006, -0.016, -0.295], 2);

      // 3D Muzzle Flash (massive 12ga blast bloom)
      addMuzzleFlash(v, muzzlePos[0], muzzlePos[1], muzzlePos[2], 1.45);

      this.weaponMeshes.shotgun = upload(v, {
        opticY,
        muzzlePos,
        hipPos: [0.19, -0.155, -0.36],
        adsZ: -0.275,
        boltTravel: 0.068,
        recoilKickZ: 0.105,
        recoilPitch: 0.22,
      });
    }

    // =========================================================================
    // 3. KR-9 VECTOR — Modern Military Tactical PDW / SMG (.45 ACP)
    // =========================================================================
    {
      const v = [];
      const opticY = 0.084;
      const muzzlePos = [0, 0.012, -0.455];

      // Iconic two-tone angular KRISS Vector upper + deep forward-dropped lower recoil housing
      addBox(v, 0, 0.026, -0.025, 0.044, 0.040, 0.245, gunmetal, 0, 0.72);
      addBox(v, 0, -0.018, -0.092, 0.042, 0.062, 0.125, fde, 0, 0.18);
      addRotatedBox(v, 0, -0.022, -0.022, 0.040, 0.056, 0.076, 0.34, 0, 0, fdeDark, 0, 0.18);
      // Recessed side cooling vents
      addBox(v, -0.022, 0.026, -0.095, 0.006, 0.016, 0.078, [0.05, 0.055, 0.06], 0, 0.30);
      addBox(v, 0.022, 0.026, -0.095, 0.006, 0.016, 0.078, [0.05, 0.055, 0.06], 0, 0.30);
      // Reciprocating steel bolt & left-side folding charging handle (Part 1)
      addBox(v, 0.0225, 0.024, -0.042, 0.006, 0.014, 0.046, chromeBolt, 1, 0.94);
      addCylinderX(v, -0.046, -0.020, 0.028, -0.088, 0.006, railSteel, 1, 0.85, 8);
      // Full-length top Picatinny rail
      addRailTeeth(v, 0, 0.047, 0.088, -0.145, 0.024, 14, railSteel, 0.82);

      // Heavy cylindrical tactical military suppressor / barrel shroud with machined rings
      addCylinderZ(v, 0, 0.012, -0.155, -0.440, 0.0195, 0.0195, darkSteel, 0, 0.82, 16, true, true, 0.004);
      for (let i = 0; i < 4; i++) {
        const rz = -0.20 - i * 0.055;
        addCylinderZ(v, 0, 0.012, rz, rz - 0.012, 0.0215, 0.0215, railSteel, 0, 0.86, 16);
      }

      // Extended 38-round forward-canting stick magazine (Part 3)
      addRotatedBox(v, 0, -0.108, -0.118, 0.024, 0.145, 0.036, 0.18, 0, 0, polymer, 3, 0.12);
      addRotatedBox(v, 0, -0.178, -0.130, 0.028, 0.014, 0.042, 0.18, 0, 0, fdeDark, 3, 0.18);

      // Compact vertical foregrip & right-side weapon tactical flashlight
      addCylinderY(v, 0, -0.095, -0.042, -0.145, 0.013, 0.015, polymer, 0, 0.08, 10);
      addCylinderZ(v, 0.029, 0.008, -0.105, -0.192, 0.0095, 0.0115, darkSteel, 0, 0.78, 10);

      // Compact pistol grip & skeletonized side-folding tactical stock
      addRotatedBox(v, 0, -0.048, 0.058, 0.030, 0.094, 0.040, 0.34, 0, 0, polymer, 0, 0.08);
      addBox(v, 0, 0.022, 0.165, 0.032, 0.026, 0.145, polymer, 0, 0.12);
      addBox(v, 0, -0.014, 0.215, 0.032, 0.068, 0.045, polymer, 0, 0.10);

      // Compact Micro Red-Dot Reflex Sight (open frame centered at y = opticY = 0.084)
      addBox(v, 0, 0.059, -0.025, 0.030, 0.012, 0.052, darkSteel, 0, 0.78);
      addBox(v, -0.018, opticY, -0.025, 0.006, 0.038, 0.046, gunmetal, 0, 0.78);
      addBox(v, 0.018, opticY, -0.025, 0.006, 0.038, 0.046, gunmetal, 0, 0.78);
      addBox(v, 0, opticY + 0.020, -0.025, 0.042, 0.006, 0.048, gunmetal, 0, 0.78);
      addBox(v, 0, opticY, -0.026, 0.0036, 0.0036, 0.002, redDot, 4, 0.0);

      // Build 3D wall-buy display model (pure SMG on steel rack, no hands/flash)
      this.wallWeaponMeshes.smg = buildWallDisplay(v, 0.84, -0.11, [0.20, 0.92, 1.0]);

      // Gloved operator hands
      addTacticalHands(v, [0.004, -0.046, 0.056], [-0.006, -0.056, -0.148], 0);

      // Coated reflex glass (Part 5) & tight 3D muzzle flash (Part 6)
      addBox(v, 0, opticY, -0.025, 0.030, 0.032, 0.003, lensTint, 5, 0.5);
      addMuzzleFlash(v, muzzlePos[0], muzzlePos[1], muzzlePos[2], 0.80);

      this.weaponMeshes.smg = upload(v, {
        opticY,
        muzzlePos,
        hipPos: [0.175, -0.148, -0.335],
        adsZ: -0.235,
        boltTravel: 0.038,
        recoilKickZ: 0.048,
        recoilPitch: 0.10,
      });
    }

    // =========================================================================
    // 4. X-99 / BARRETT M82A1 .50 BMG — Heavy Anti-Materiel Military Sniper Rifle
    // =========================================================================
    {
      const v = [];
      const opticY = 0.098;
      const muzzlePos = [0, 0.024, -0.755];

      // Massive heavy-duty forged upper & lower anti-materiel receiver
      addBox(v, 0, 0.022, -0.025, 0.056, 0.054, 0.305, gunmetal, 0, 0.78);
      addBox(v, 0, -0.018, 0.005, 0.050, 0.044, 0.255, fdeDark, 0, 0.24);
      // Heavy steel bolt & oversized knurled bolt handle (Part 1)
      addBox(v, 0.029, 0.024, -0.035, 0.008, 0.020, 0.095, chromeBolt, 1, 0.96);
      addCylinderX(v, 0.028, 0.068, 0.022, -0.010, 0.007, railSteel, 1, 0.88, 8);
      addCylinderY(v, 0.068, 0.012, 0.032, -0.010, 0.011, 0.011, darkSteel, 1, 0.85, 8);
      // Full-length heavy Picatinny top rail
      addRailTeeth(v, 0, 0.050, 0.115, -0.365, 0.028, 24, railSteel, 0.84);

      // Ventilated heavy rectangular handguard shroud
      addBox(v, 0, 0.022, -0.270, 0.052, 0.050, 0.205, gunmetal, 0, 0.76);
      for (let i = 0; i < 4; i++) {
        const vz = -0.200 - i * 0.042;
        addBox(v, -0.027, 0.024, vz, 0.005, 0.014, 0.022, [0.04, 0.045, 0.05], 0, 0.30);
        addBox(v, 0.027, 0.024, vz, 0.005, 0.014, 0.022, [0.04, 0.045, 0.05], 0, 0.30);
      }

      // Folded twin tactical steel bipod legs tucked along the front shroud
      addCylinderZ(v, -0.034, -0.006, -0.345, -0.545, 0.008, 0.007, darkSteel, 0, 0.82, 8);
      addCylinderZ(v, 0.034, -0.006, -0.345, -0.545, 0.008, 0.007, darkSteel, 0, 0.82, 8);
      addBox(v, -0.034, -0.006, -0.550, 0.018, 0.022, 0.014, polymer, 0, 0.12);
      addBox(v, 0.034, -0.006, -0.550, 0.018, 0.022, 0.014, polymer, 0, 0.12);

      // Heavy fluted .50 BMG long barrel + iconic Barrett dual-baffle arrowhead muzzle brake!
      addCylinderZ(v, 0, 0.024, -0.370, -0.665, 0.0165, 0.0145, darkSteel, 0, 0.88, 16);
      // Iconic wedge/arrowhead dual-baffle muzzle brake
      addBox(v, 0, 0.024, -0.705, 0.072, 0.038, 0.088, railSteel, 0, 0.88);
      addBox(v, 0, 0.024, -0.684, 0.078, 0.018, 0.018, [0.04, 0.045, 0.05], 0, 0.40);
      addBox(v, 0, 0.024, -0.720, 0.078, 0.018, 0.018, [0.04, 0.045, 0.05], 0, 0.40);

      // Large heavy .50 BMG box magazine (Part 3)
      addBox(v, 0, -0.082, -0.082, 0.036, 0.112, 0.110, darkSteel, 3, 0.74);
      addBox(v, 0, -0.140, -0.082, 0.042, 0.014, 0.116, polymer, 3, 0.12);

      // Heavy buttstock with rubber recoil pad & ergonomic pistol grip
      addBox(v, 0, 0.008, 0.215, 0.048, 0.082, 0.185, gunmetal, 0, 0.74);
      addBox(v, 0, 0.008, 0.308, 0.050, 0.088, 0.018, polymer, 0, 0.08);
      addRotatedBox(v, 0, -0.074, 0.068, 0.032, 0.098, 0.044, 0.34, 0, 0, polymer, 0, 0.08);

      // Tactical Magnified Sniper Scope (hollow open tube centered at y = opticY = 0.098!)
      // Dual heavy scope mount rings
      addBox(v, 0, 0.066, 0.030, 0.032, 0.032, 0.022, darkSteel, 0, 0.84);
      addBox(v, 0, 0.066, -0.095, 0.032, 0.032, 0.022, darkSteel, 0, 0.84);
      // Hollow open ocular eyepiece, 34mm main tube & flared objective bell so ADS looks cleanly through!
      addCylinderZ(v, 0, opticY, 0.105, 0.040, 0.025, 0.022, darkSteel, 0, 0.78, 16, false, false, 0.0045);
      addCylinderZ(v, 0, opticY, 0.042, -0.115, 0.020, 0.020, gunmetal, 0, 0.80, 16, false, false, 0.004);
      addCylinderZ(v, 0, opticY, -0.112, -0.225, 0.020, 0.030, darkSteel, 0, 0.80, 16, false, false, 0.0045);
      // Elevation & windage tactical scope turrets
      addCylinderY(v, 0, opticY + 0.018, opticY + 0.038, -0.036, 0.011, 0.011, railSteel, 0, 0.86, 10);
      addCylinderX(v, 0.018, 0.038, opticY, -0.036, 0.010, railSteel, 0, 0.86, 10);
      // Illuminated tactical mil-dot sniper crosshair reticle inside scope (Part 4)
      addBox(v, 0, opticY, -0.060, 0.024, 0.0014, 0.0015, amberRet, 4, 0.0);
      addBox(v, 0, opticY, -0.060, 0.0014, 0.024, 0.0015, amberRet, 4, 0.0);
      addBox(v, 0, opticY, -0.058, 0.0036, 0.0036, 0.002, redDot, 4, 0.0);

      // Build 3D wall-buy display model (pure .50 cal sniper on steel rack, no hands/flash)
      this.wallWeaponMeshes.railgun = buildWallDisplay(v, 1.24, -0.22, [1.0, 0.78, 0.14]);

      // Gloved operator hands
      addTacticalHands(v, [0.005, -0.070, 0.066], [-0.010, -0.018, -0.240], 0);

      // Translucent scope lens (Part 5) & colossal .50 BMG 3D muzzle flash (Part 6)
      addCylinderZ(v, 0, opticY, -0.190, -0.194, 0.024, 0.024, lensTint, 5, 0.5, 14, true, true);
      addMuzzleFlash(v, muzzlePos[0], muzzlePos[1], muzzlePos[2], 1.65);

      this.weaponMeshes.railgun = upload(v, {
        opticY,
        muzzlePos,
        hipPos: [0.20, -0.165, -0.38],
        adsZ: -0.195,
        boltTravel: 0.082,
        recoilKickZ: 0.125,
        recoilPitch: 0.24,
      });
    }

    // =========================================================================
    // 5. MODERN MILITARY TACTICAL COMBAT KNIFE (3D Melee Viewmodel)
    // =========================================================================
    {
      const v = [];
      // Blackened steel tactical tanto blade + razor chrome cutting bevel
      addBox(v, 0, 0.012, -0.145, 0.007, 0.034, 0.185, darkSteel, 0, 0.86);
      addRotatedBox(v, 0, 0.014, -0.258, 0.006, 0.028, 0.062, -0.32, 0, 0, darkSteel, 0, 0.88);
      // Bright machined steel edge bevel
      addBox(v, 0, -0.005, -0.150, 0.004, 0.008, 0.195, chromeBolt, 0, 0.98);
      addRotatedBox(v, 0, 0.004, -0.262, 0.004, 0.008, 0.065, -0.32, 0, 0, chromeBolt, 0, 0.98);
      // Spine serrations
      for (let i = 0; i < 5; i++) {
        addBox(v, 0, 0.031, -0.075 - i * 0.014, 0.007, 0.006, 0.007, railSteel, 0, 0.84);
      }
      // Heavy steel crossguard, ribbed olive/black tactical grip & steel pommel
      addBox(v, 0, 0.008, -0.048, 0.018, 0.066, 0.014, gunmetal, 0, 0.84);
      addBox(v, 0, 0.006, 0.022, 0.024, 0.034, 0.128, olive, 0, 0.10);
      addBox(v, 0, 0.006, 0.092, 0.026, 0.038, 0.018, railSteel, 0, 0.84);
      // Gloved operator hand & BDU forearm gripping knife
      addRotatedBox(v, 0.006, 0.002, 0.024, 0.056, 0.058, 0.076, 0, 0, 0, [0.095, 0.105, 0.115], 0, 0.06);
      addRotatedBox(v, 0.035, -0.042, 0.185, 0.072, 0.068, 0.24, -0.22, -0.18, 0, olive, 0, 0.08);
      this.weaponMeshes.melee = upload(v, {
        opticY: 0,
        muzzlePos: [0, 0, -0.28],
        hipPos: [0, 0, -0.34],
        adsZ: -0.34,
        boltTravel: 0,
        recoilKickZ: 0,
        recoilPitch: 0,
      });
    }
  }

  _draw3DEntity(mesh, mvp, modelMat, camPos, camDir, opts = {}) {
    if (!mesh) return;
    const gl = this.gl;
    gl.useProgram(this.modelProg);
    gl.uniformMatrix4fv(this.mLoc.uMVP, false, mvp);
    gl.uniformMatrix4fv(this.mLoc.uModel, false, modelMat);
    gl.uniform1f(this.mLoc.uAnimPhase, opts.animPhase || 0);
    gl.uniform1f(this.mLoc.uAttack, opts.attack || 0);
    gl.uniform1f(this.mLoc.uIsFlying, opts.isFlying ? 1.0 : 0.0);
    gl.uniform1f(this.mLoc.uTwitch, opts.twitch || 0.0);
    gl.uniform1f(this.mLoc.uTime, this.time || 0.0);
    gl.uniform3f(this.mLoc.uCamPos, camPos[0], camPos[1], camPos[2]);
    gl.uniform3f(this.mLoc.uCamDir, camDir[0], camDir[1], camDir[2]);
    gl.uniform3f(this.mLoc.uFlashPos, this.dynamicLight.x, this.dynamicLight.y, this.dynamicLight.z);
    gl.uniform3f(this.mLoc.uFlashColor, this.dynamicLight.color[0], this.dynamicLight.color[1], this.dynamicLight.color[2]);
    gl.uniform1f(this.mLoc.uFlashIntensity, this.dynamicLight.intensity);
    gl.uniform1f(this.mLoc.uFlashWhite, opts.flashWhite || 0.0);
    const oc = opts.overrideColor || [1.0, 0.25, 0.2];
    gl.uniform3f(this.mLoc.uOverrideColor, oc[0], oc[1], oc[2]);
    gl.uniform1f(this.mLoc.uOverrideMix, opts.overrideMix || 0.0);
    gl.uniform1f(this.mLoc.uBrightness, this.brightness);

    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
    const stride = 10 * 4;
    this._setEnabledAttribs([this.mLoc.aPos, this.mLoc.aNorm, this.mLoc.aColor, this.mLoc.aPart]);
    if (this.mLoc.aPos >= 0) gl.vertexAttribPointer(this.mLoc.aPos, 3, gl.FLOAT, false, stride, 0);
    if (this.mLoc.aNorm >= 0) gl.vertexAttribPointer(this.mLoc.aNorm, 3, gl.FLOAT, false, stride, 3 * 4);
    if (this.mLoc.aColor >= 0) gl.vertexAttribPointer(this.mLoc.aColor, 3, gl.FLOAT, false, stride, 6 * 4);
    if (this.mLoc.aPart >= 0) gl.vertexAttribPointer(this.mLoc.aPart, 1, gl.FLOAT, false, stride, 9 * 4);

    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
  }

  resize(force = false) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, this.glCanvas.clientWidth || window.innerWidth || 1);
    const h = Math.max(1, this.glCanvas.clientHeight || window.innerHeight || 1);
    const pw = Math.max(1, Math.floor(w * dpr));
    const ph = Math.max(1, Math.floor(h * dpr));
    if (force || this.glCanvas.width !== pw || this.glCanvas.height !== ph) {
      this.glCanvas.width = pw;
      this.glCanvas.height = ph;
      this.hudCanvas.width = pw;
      this.hudCanvas.height = ph;
    }
    this.dpr = dpr;
    this.width = w;
    this.height = h;
    if (!this.contextLost && !this.gl.isContextLost()) {
      this.gl.viewport(0, 0, this.glCanvas.width, this.glCanvas.height);
    }
  }

  setDynamicLight(x, y, z, color, intensity) {
    this.dynamicLight.x = x;
    this.dynamicLight.y = y;
    this.dynamicLight.z = z;
    this.dynamicLight.color = color;
    this.dynamicLight.intensity = intensity;
  }

  addBloodDecal(x, y, z, normal = [0, 1, 0], size = 1.65, isIchor = false) {
    this.bloodDecals.push({
      x: x + normal[0] * (0.018 + Math.random() * 0.015),
      y: y + normal[1] * (0.018 + Math.random() * 0.015),
      z: z + normal[2] * (0.018 + Math.random() * 0.015),
      normal,
      size: size * (0.95 + Math.random() * 0.42),
      rot: Math.random() * Math.PI * 2,
      variant: Math.random() < 0.5 ? 0 : 1,
      isIchor,
      age: 0,
    });
    if (this.bloodDecals.length > 420) {
      this.bloodDecals.shift();
    }

    // Spawn a 3D raised glossy blood mound on floors or 3D bulging drip cluster on walls!
    if (!isIchor && size >= 1.25) {
      const isFloor = Math.abs(normal[1]) > 0.7;
      this.bloodMounds3D.push({
        meshKey: isFloor ? 'blood_mound' : 'wall_drip',
        x: x + normal[0] * 0.03,
        y: isFloor ? y : y + normal[1] * 0.02,
        z: z + normal[2] * 0.03,
        rx: 0,
        ry: isFloor ? Math.random() * Math.PI * 2 : Math.atan2(normal[0], normal[2]),
        rz: 0,
        sx: isFloor ? size * 0.36 : size * 0.24,
        sy: isFloor ? 0.55 + Math.random() * 0.45 : size * 0.28,
        sz: isFloor ? size * 0.36 : size * 0.24,
      });
      if (this.bloodMounds3D.length > 85) {
        this.bloodMounds3D.shift();
      }
    }
  }

  spawnBloodBurst(x, y, z, count = 34, isHeadshot = false, ichorHex = null) {
    // Parse optional neon ichor hex color so alien bugs & spitters erupt with vivid glowing ichor + crimson blood!
    let ir = 0.48, ig = 0.96, ib = 0.12;
    if (ichorHex && typeof ichorHex === 'string' && ichorHex.startsWith('#') && ichorHex.length === 7) {
      ir = parseInt(ichorHex.slice(1, 3), 16) / 255;
      ig = parseInt(ichorHex.slice(3, 5), 16) / 255;
      ib = parseInt(ichorHex.slice(5, 7), 16) / 255;
    }

    // 1. TRUE 3D Gruesome Blood Globs, Clots, Torn Meat Chunks, Bloody Bones & Organs!
    const isKill = count >= 38;
    const gibCount = Math.min(28, Math.max(5, Math.floor(count * (isHeadshot ? 0.42 : 0.30))));
    const goreTypes = isKill
      ? ['blood_drop', 'blood_clot', 'gore_meat', 'gore_bone', 'gore_organ', 'blood_clot', 'gore_meat']
      : ['blood_drop', 'blood_drop', 'blood_clot', 'gore_meat'];

    for (let i = 0; i < gibCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const meshKey = goreTypes[Math.floor(Math.random() * goreTypes.length)];
      const isDroplet = meshKey === 'blood_drop';
      const spd = (isDroplet ? 3.2 + Math.random() * 7.8 : 2.0 + Math.random() * 6.2) * (isHeadshot ? 1.35 : 1.0);
      const baseScale = meshKey === 'gore_organ'
        ? 0.22 + Math.random() * 0.14
        : meshKey === 'gore_bone'
        ? 0.24 + Math.random() * 0.16
        : meshKey === 'gore_meat'
        ? 0.20 + Math.random() * 0.14
        : meshKey === 'blood_clot'
        ? 0.16 + Math.random() * 0.12
        : 0.11 + Math.random() * 0.10;
      const isIchorGib = Boolean(ichorHex) && isDroplet && Math.random() < 0.22;

      this.bloodGibs.push({
        meshKey,
        x: x + (Math.random() - 0.5) * 0.48,
        y: Math.max(0.15, y + (Math.random() - 0.5) * 0.48),
        z: z + (Math.random() - 0.5) * 0.48,
        vx: Math.cos(ang) * spd,
        vy: (isDroplet ? 2.6 : 2.2) + Math.random() * (isHeadshot ? 7.8 : 5.4),
        vz: Math.sin(ang) * spd,
        rx: Math.random() * Math.PI * 2,
        ry: Math.random() * Math.PI * 2,
        rz: Math.random() * Math.PI * 2,
        vrx: (Math.random() - 0.5) * 14,
        vry: (Math.random() - 0.5) * 14,
        vrz: (Math.random() - 0.5) * 14,
        scale: baseScale,
        settled: false,
        life: isKill && !isDroplet ? 26.0 + Math.random() * 14.0 : 4.5 + Math.random() * 4.0,
        leavesStain: Math.random() < 0.45,
        overrideColor: isIchorGib ? [ir, ig, ib] : null,
      });
    }
    if (this.bloodGibs.length > 165) {
      this.bloodGibs.splice(0, this.bloodGibs.length - 165);
    }

    // 2. Fine arterial blood spray mist particles complementing the 3D blood & gore models
    const mult = isHeadshot ? 1.5 : 1.0;
    const total = Math.min(72, Math.floor(count * 0.72 * mult));
    for (let i = 0; i < total; i++) {
      const ang = Math.random() * Math.PI * 2;
      const isMist = i % 2 === 0;
      const spd = (isMist ? 1.2 + Math.random() * 4.2 : 2.6 + Math.random() * 8.4) * (isHeadshot ? 1.28 : 1.0);
      const isIchor = ichorHex && Math.random() < 0.25;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 0.45,
        y: y + (Math.random() - 0.5) * 0.45,
        z: z + (Math.random() - 0.5) * 0.45,
        vx: Math.cos(ang) * spd,
        vy: (isMist ? 0.6 : 1.8) + Math.random() * (isHeadshot ? 6.8 : 4.8),
        vz: Math.sin(ang) * spd,
        size: isMist ? (0.38 + Math.random() * 0.44) : (0.12 + Math.random() * 0.16),
        life: isMist ? (0.34 + Math.random() * 0.38) : (0.55 + Math.random() * 0.7),
        maxLife: 1.2,
        gravity: isMist ? 3.2 : 16.0,
        r: isIchor ? ir : 0.78 + Math.random() * 0.18,
        g: isIchor ? ig : 0.015 + Math.random() * 0.03,
        b: isIchor ? ib : 0.03 + Math.random() * 0.05,
        isBlood: true,
        leavesStain: false,
      });
    }
    if (this.particles.length > 360) {
      this.particles.splice(0, this.particles.length - 360);
    }
  }

  spawnSparks(x, y, z, color = [1, 0.78, 0.35], count = 10) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.0 + Math.random() * 5.0;
      this.particles.push({
        x, y, z,
        vx: Math.cos(ang) * spd,
        vy: 1.0 + Math.random() * 4.0,
        vz: Math.sin(ang) * spd,
        size: 0.07 + Math.random() * 0.08,
        life: 0.18 + Math.random() * 0.22,
        maxLife: 0.4,
        gravity: 9.0,
        r: color[0], g: color[1], b: color[2],
        isBlood: false,
      });
    }
  }

  spawnExplosion(x, y, z, color = [1.0, 0.42, 0.12]) {
    this.setDynamicLight(x, y + 1.2, z, color, 9.5);
    for (let i = 0; i < 48; i++) {
      const ang = Math.random() * Math.PI * 2;
      const elev = (Math.random() - 0.2) * Math.PI;
      const spd = 3 + Math.random() * 11;
      const bright = Math.random() < 0.4;
      this.particles.push({
        x, y: y + 0.3, z,
        vx: Math.cos(ang) * Math.cos(elev) * spd,
        vy: Math.abs(Math.sin(elev)) * spd + 2.5,
        vz: Math.sin(ang) * Math.cos(elev) * spd,
        size: 0.35 + Math.random() * 0.6,
        life: 0.38 + Math.random() * 0.48,
        maxLife: 0.86,
        gravity: 7.0,
        r: bright ? 1.0 : color[0],
        g: bright ? 0.82 : color[1],
        b: bright ? 0.28 : color[2],
        isBlood: false,
      });
    }
  }

  addTracer(x0, y0, z0, x1, y1, z1, color = [1.0, 0.78, 0.35]) {
    this.tracers.push({ x0, y0, z0, x1, y1, z1, color, life: 0.09, maxLife: 0.09 });
  }

  addVisorBloodSplatter(intensity = 1.0) {
    const drops = Math.floor(14 + intensity * 14);
    for (let i = 0; i < drops; i++) {
      const edge = Math.random() < 0.58;
      const x = edge ? (Math.random() < 0.5 ? Math.random() * 0.32 : 0.68 + Math.random() * 0.32) : (0.12 + Math.random() * 0.76);
      const y = edge ? Math.random() : (Math.random() < 0.5 ? Math.random() * 0.30 : 0.70 + Math.random() * 0.30);
      this.visorBlood.push({
        x, y,
        r: 12 + Math.random() * 48,
        life: 3.0 + Math.random() * 2.5,
        maxLife: 5.5,
        drip: 0,
        dripSpeed: 14 + Math.random() * 32,
      });
    }
    if (this.visorBlood.length > 74) this.visorBlood.splice(0, this.visorBlood.length - 74);
  }

  ejectShell(color = '#d4a64a') {
    this.shellCasings.push({
      x: 0.64,
      y: 0.73,
      vx: 0.35 + Math.random() * 0.25,
      vy: -0.45 - Math.random() * 0.35,
      rot: Math.random() * Math.PI,
      vrot: 10 + Math.random() * 10,
      life: 0.55,
      color,
    });
  }

  updateEffects(dt) {
    this.time += dt;
    this.dynamicLight.intensity = Math.max(0, this.dynamicLight.intensity - dt * 16);
    if (this.shotgunPumpTimer > 0) this.shotgunPumpTimer = Math.max(0, this.shotgunPumpTimer - dt);

    // Update 3D physics-driven blood droplets, clots, torn meat, bones & organs!
    const mapLim = MAP_CONFIG.halfSize - 0.4;
    for (let i = this.bloodGibs.length - 1; i >= 0; i--) {
      const g = this.bloodGibs[i];
      g.life -= dt;
      if (g.life <= 0) {
        this.bloodGibs.splice(i, 1);
        continue;
      }
      if (!g.settled) {
        g.vy -= 17.5 * dt;
        g.x += g.vx * dt;
        g.y += g.vy * dt;
        g.z += g.vz * dt;
        g.rx += g.vrx * dt;
        g.ry += g.vry * dt;
        g.rz += g.vrz * dt;

        // Clamp inside perimeter walls
        if (Math.abs(g.x) > mapLim) { g.x = Math.sign(g.x) * mapLim; g.vx *= -0.35; }
        if (Math.abs(g.z) > mapLim) { g.z = Math.sign(g.z) * mapLim; g.vz *= -0.35; }

        const floorRest = g.scale * 0.38;
        if (g.y <= floorRest) {
          g.y = floorRest;
          if (g.leavesStain) {
            g.leavesStain = false;
            this.addBloodDecal(g.x, 0.012, g.z, [0, 1, 0], 0.85 + Math.random() * 0.75, Boolean(g.overrideColor));
          }
          g.vy *= -0.26;
          g.vx *= 0.52;
          g.vz *= 0.52;
          g.vrx *= 0.5;
          g.vry *= 0.5;
          g.vrz *= 0.5;
          if (Math.abs(g.vy) < 0.45 && Math.hypot(g.vx, g.vz) < 0.45) {
            g.settled = true;
            g.vx = g.vy = g.vz = 0;
          }
        }
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.04) {
        p.y = 0.04;
        p.vy *= -0.22;
        p.vx *= 0.55;
        p.vz *= 0.55;
      }
    }

    for (let i = this.tracers.length - 1; i >= 0; i--) {
      this.tracers[i].life -= dt;
      if (this.tracers[i].life <= 0) this.tracers.splice(i, 1);
    }

    for (let i = this.visorBlood.length - 1; i >= 0; i--) {
      const b = this.visorBlood[i];
      b.life -= dt;
      b.drip += dt * (b.dripSpeed || 20);
      if (b.life <= 0) this.visorBlood.splice(i, 1);
    }

    for (let i = this.shellCasings.length - 1; i >= 0; i--) {
      const s = this.shellCasings[i];
      s.life -= dt;
      s.vy += 2.2 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.rot += s.vrot * dt;
      if (s.life <= 0) this.shellCasings.splice(i, 1);
    }
  }

  _drawWallWeapons(proj, viewMat, mvp, state, screenTags) {
    const gl = this.gl;
    if (!this.weaponProg || !this.wallWeaponMeshes || !MAP_CONFIG.wallWeapons) return;

    gl.useProgram(this.weaponProg);
    gl.uniformMatrix4fv(this.vmLoc.uProj, false, proj);
    gl.uniform1f(this.vmLoc.uBoltBack, 0);
    gl.uniform1f(this.vmLoc.uPumpBack, 0);
    gl.uniform1f(this.vmLoc.uMagDrop, 0);
    gl.uniform1f(this.vmLoc.uFlashScale, 0);
    gl.uniform1f(this.vmLoc.uMuzzleFlash, 0);
    gl.uniform1f(this.vmLoc.uFlashSpin, 0);
    gl.uniform3f(this.vmLoc.uMuzzlePos, 0, 0, -0.5);
    gl.uniform3f(this.vmLoc.uMuzzleViewPos, 0, 0, -0.5);
    gl.uniform1f(this.vmLoc.uOverclock, 0.35);
    gl.uniform1f(this.vmLoc.uTime, this.time);
    gl.uniform1f(this.vmLoc.uBrightness, this.brightness);

    const stride = 11 * 4;
    this._setEnabledAttribs([this.vmLoc.aPos, this.vmLoc.aNorm, this.vmLoc.aColor, this.vmLoc.aPart, this.vmLoc.aMetal]);

    for (const ww of MAP_CONFIG.wallWeapons) {
      const mesh = this.wallWeaponMeshes[ww.id];
      if (!mesh) continue;
      const [nx, , nz] = ww.normal;
      // Rotate so local +X (right side of gun) points outward along wall normal
      const yaw = Math.atan2(-nz, nx);
      const scale = ww.id === 'railgun' ? 1.85 : 2.1;
      const worldMat = mat4Model(ww.x, ww.y, ww.z, yaw, scale, scale, 0);
      const mvMat = mat4Multiply(viewMat, worldMat);

      gl.uniformMatrix4fv(this.vmLoc.uModel, false, mvMat);
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
      if (this.vmLoc.aPos >= 0) gl.vertexAttribPointer(this.vmLoc.aPos, 3, gl.FLOAT, false, stride, 0);
      if (this.vmLoc.aNorm >= 0) gl.vertexAttribPointer(this.vmLoc.aNorm, 3, gl.FLOAT, false, stride, 3 * 4);
      if (this.vmLoc.aColor >= 0) gl.vertexAttribPointer(this.vmLoc.aColor, 3, gl.FLOAT, false, stride, 6 * 4);
      if (this.vmLoc.aPart >= 0) gl.vertexAttribPointer(this.vmLoc.aPart, 1, gl.FLOAT, false, stride, 9 * 4);
      if (this.vmLoc.aMetal >= 0) gl.vertexAttribPointer(this.vmLoc.aMetal, 1, gl.FLOAT, false, stride, 10 * 4);
      gl.drawArrays(gl.TRIANGLES, 0, mesh.count);

      // Project crisp wall-buy label when within 18 units (skip on home menu diorama)
      if (!state.isMenu) {
        const sp = this._projectToScreen(ww.x + nx * 0.25, ww.y + 0.58, ww.z + nz * 0.25, mvp);
        if (sp && sp.dist < 18.5) {
          const wep = WEAPONS[ww.id];
          const owned = state.unlockedWeapons && state.unlockedWeapons[ww.id];
          const label = owned
            ? `${wep.name} AMMO · ${ww.ammoCost} PTS`
            : `${wep.name} · ${wep.cost} PTS`;
          screenTags.push({
            ...sp,
            isWallBuy: true,
            label,
            subLabel: owned ? 'WALL RESUPPLY [E]' : 'WALL BUY [E]',
            color: owned ? '#39ff14' : (wep.color || '#ffd54f'),
          });
        }
      }
    }
  }

  _drawSpriteQuads(tex, mvp, camPos, camDir, verts, opts = {}) {
    if (!verts.length) return;
    const gl = this.gl;
    gl.useProgram(this.spriteProg);
    gl.uniformMatrix4fv(this.sLoc.uMVP, false, mvp);
    gl.uniform3f(this.sLoc.uCamPos, camPos[0], camPos[1], camPos[2]);
    gl.uniform3f(this.sLoc.uCamDir, camDir[0], camDir[1], camDir[2]);
    gl.uniform1f(this.sLoc.uFogStrength, opts.fog !== undefined ? opts.fog : 1.0);
    gl.uniform1f(this.sLoc.uFlashWhite, opts.flashWhite || 0.0);
    const oc = opts.overrideColor || [0.95, 0.25, 0.2];
    gl.uniform3f(this.sLoc.uOverrideColor, oc[0], oc[1], oc[2]);
    gl.uniform1f(this.sLoc.uOverrideMix, opts.overrideMix || 0.0);
    gl.uniform1f(this.sLoc.uBrightness, this.brightness);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(this.sLoc.uTex, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.dynVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.DYNAMIC_DRAW);

    const stride = 9 * 4;
    this._setEnabledAttribs([this.sLoc.aPos, this.sLoc.aUV, this.sLoc.aColor]);
    if (this.sLoc.aPos >= 0) gl.vertexAttribPointer(this.sLoc.aPos, 3, gl.FLOAT, false, stride, 0);
    if (this.sLoc.aUV >= 0) gl.vertexAttribPointer(this.sLoc.aUV, 2, gl.FLOAT, false, stride, 3 * 4);
    if (this.sLoc.aColor >= 0) gl.vertexAttribPointer(this.sLoc.aColor, 4, gl.FLOAT, false, stride, 5 * 4);

    gl.drawArrays(gl.TRIANGLES, 0, verts.length / 9);
  }

  _pushBillboard(arr, x, y, z, w, h, right, up, col = [1, 1, 1, 1]) {
    const hw = w * 0.5;
    const rx = right[0] * hw, ry = right[1] * hw, rz = right[2] * hw;
    const ux = up[0] * h, uy = up[1] * h, uz = up[2] * h;

    const bl = [x - rx, y - ry, z - rz];
    const br = [x + rx, y + ry, z + rz];
    const tr = [x + rx + ux, y + ry + uy, z + rz + uz];
    const tl = [x - rx + ux, y - ry + uy, z - rz + uz];

    const v = (p, u, vv) => arr.push(p[0], p[1], p[2], u, vv, col[0], col[1], col[2], col[3]);
    v(bl, 0, 1); v(br, 1, 1); v(tr, 1, 0);
    v(bl, 0, 1); v(tr, 1, 0); v(tl, 0, 0);
  }

  _getMenuSoldierPose() {
    const sx = 0.76;
    const sy = 0.0;
    const sz = 20.6;
    const yaw = -0.30 + Math.sin(this.time * 0.42) * 0.025;
    const scale = 1.90;
    const breathY = Math.sin(this.time * 2.8) * 0.015;
    const cy = Math.cos(yaw), syr = Math.sin(yaw);
    // Exact world-space position of the glowing 3D cigarette tip in his mouth!
    const lx = -0.082, ly = 0.815, lz = 0.195;
    const cigX = sx + (lx * cy + lz * syr) * scale;
    const cigY = sy + ly * scale + breathY;
    const cigZ = sz + (-lx * syr + lz * cy) * scale;
    return { sx, sy, sz, yaw, scale, breathY, cigX, cigY, cigZ };
  }

  updateMenuDiorama(dt) {
    // 1. Advance the relentless 3D alien swarm stalking forward down the dark corridor behind the soldier!
    for (const a of this.menuAliens) {
      a.z += a.speed * dt;
      if (a.z > a.zMax) {
        a.z = a.zMin - Math.random() * 4.0;
      }
      a.x = a.laneX + Math.sin(this.time * (a.crawler ? 2.4 : 1.1) + a.weavePhase) * (a.boss ? 0.35 : 0.72);
      if (a.flying) {
        a.y = a.hoverHeight + Math.sin(this.time * 3.4 + a.weavePhase) * 0.36;
      } else if (a.crawler && Math.abs(a.x) < 3.1 && a.z > 15.1 && a.z < 16.9) {
        // Crawlers literally climb right over the low supply crate behind the soldier!
        a.y = 1.22;
      } else {
        a.y = 0;
      }
    }

    // 2. Cigarette ember glow & curling 3D smoke wisps + periodic exhale plumes!
    const pose = this._getMenuSoldierPose();
    const puffWave = Math.sin(this.time * 1.15);
    const puffGlow = puffWave > 0.55 ? (puffWave - 0.55) / 0.45 : 0;

    // Warm orange cigarette ember flicker lighting the soldier's jawline in the dark!
    this.dynamicLight.x = pose.cigX + 0.05;
    this.dynamicLight.y = pose.cigY + 0.04;
    this.dynamicLight.z = pose.cigZ + 0.18;
    this.dynamicLight.color = [1.0, 0.38, 0.12];
    this.dynamicLight.intensity = 0.48 + puffGlow * 0.72 + Math.sin(this.time * 17.0) * 0.08;

    // Continuous lazy curling cigarette smoke ribbon from the burning tip
    this._menuSmokeAccum += dt;
    while (this._menuSmokeAccum >= 0.095) {
      this._menuSmokeAccum -= 0.095;
      this.menuSmoke.push({
        x: pose.cigX + (Math.random() - 0.5) * 0.015,
        y: pose.cigY + 0.015,
        z: pose.cigZ + (Math.random() - 0.5) * 0.015,
        vx: -0.11 + (Math.random() - 0.5) * 0.09,
        vy: 0.28 + Math.random() * 0.16,
        vz: 0.04 + (Math.random() - 0.5) * 0.08,
        size: 0.048 + Math.random() * 0.032,
        grow: 0.18 + Math.random() * 0.10,
        life: 1.45 + Math.random() * 0.95,
        maxLife: 2.4,
        alpha: 0.13 + puffGlow * 0.08,
        ember: Math.random() < 0.06,
      });
    }

    // Periodic thicker smoke exhale billow after each slow drag
    this._menuExhaleTimer += dt;
    if (this._menuExhaleTimer >= 4.4) {
      this._menuExhaleTimer = 0;
      for (let i = 0; i < 8; i++) {
        this.menuSmoke.push({
          x: pose.cigX + 0.04 + (Math.random() - 0.5) * 0.04,
          y: pose.cigY + 0.02 + (Math.random() - 0.5) * 0.03,
          z: pose.cigZ + 0.02 + Math.random() * 0.05,
          vx: -0.26 - Math.random() * 0.20,
          vy: 0.16 + Math.random() * 0.20,
          vz: 0.20 + Math.random() * 0.20,
          size: 0.08 + Math.random() * 0.06,
          grow: 0.26 + Math.random() * 0.14,
          life: 1.35 + Math.random() * 0.8,
          maxLife: 2.15,
          alpha: 0.16,
          ember: false,
        });
      }
    }

    for (let i = this.menuSmoke.length - 1; i >= 0; i--) {
      const s = this.menuSmoke[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.menuSmoke.splice(i, 1);
        continue;
      }
      if (s.ember) {
        s.vy -= 1.2 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
      } else {
        s.x += (s.vx + Math.sin(this.time * 2.3 + i) * 0.07) * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        s.size += s.grow * dt;
        s.vx *= (1 - dt * 0.65);
        s.vz *= (1 - dt * 0.65);
      }
    }
    if (this.menuSmoke.length > 130) {
      this.menuSmoke.splice(0, this.menuSmoke.length - 130);
    }
  }

  _drawMenuDiorama(proj, viewData, mvp, camPos, camDir) {
    const gl = this.gl;
    const pose = this._getMenuSoldierPose();

    // 1. Draw the 22+ 3D Aliens Swarming Forward Behind the Soldier (sorted far -> near)
    const sorted = [...this.menuAliens].sort((a, b) => a.z - b.z);
    for (const a of sorted) {
      const mesh = this.entityMeshes[a.type] || this.entityMeshes.skitter;
      if (!mesh) continue;
      // Aliens face & stalk straight toward the soldier's back!
      const yawToSoldier = Math.atan2(pose.sx - a.x, pose.sz - a.z);
      const animSpeed = a.flying ? 26 : a.crawler ? 15.5 : a.type === 'skitter' ? 11.2 : a.boss ? 6.5 : 8.2;
      const animPhase = this.time * animSpeed + a.animOffset * 6.28;
      const closeFactor = Math.max(0, (a.z - 12.0) / 6.0);
      const attackAmt = Math.min(0.85, closeFactor * 0.65 + (Math.sin(this.time * 3.1 + a.weavePhase) > 0.7 ? 0.35 : 0));
      const scaleY = a.height;
      const scaleXZ = (a.crawler || a.flying) ? a.height * 1.18 : a.height;
      const modelMat = mat4Model(a.x, a.y, a.z, yawToSoldier, scaleY, scaleXZ, attackAmt * 0.25);

      this._draw3DEntity(mesh, mvp, modelMat, camPos, camDir, {
        animPhase,
        attack: attackAmt,
        isFlying: Boolean(a.flying),
        twitch: a.boss ? 0.55 : 0.95,
      });
    }

    // 2. Draw the Heroic 3D Human Military Soldier Smoking a Cigarette in Foreground!
    if (this.entityMeshes.menu_soldier) {
      const soldierMat = mat4Model(pose.sx, pose.sy, pose.sz, pose.yaw, pose.scale, pose.scale, 0);
      this._draw3DEntity(this.entityMeshes.menu_soldier, mvp, soldierMat, camPos, camDir, {
        animPhase: this.time * 1.4,
        attack: 0,
        isFlying: false,
        twitch: 0,
      });
    }

    // 3. Draw His Detailed TRUE 3D M4A1 SOPMOD Rifle Right in His Gloved Hands!
    if (this.heroRifleMesh && this.weaponProg) {
      const soldierBase = mat4Model(pose.sx, pose.sy, pose.sz, pose.yaw, 1.0, 1.0, 0);
      const rifleLocal = mat4Transform3D(0.05, 1.18 + pose.breathY, 0.26, 0.14, -2.12, -0.10, 1.42, 1.42, 1.42);
      const rifleWorld = mat4Multiply(soldierBase, rifleLocal);
      const rifleMv = mat4Multiply(viewData.mat, rifleWorld);

      gl.useProgram(this.weaponProg);
      gl.uniformMatrix4fv(this.vmLoc.uProj, false, proj);
      gl.uniformMatrix4fv(this.vmLoc.uModel, false, rifleMv);
      gl.uniform1f(this.vmLoc.uBoltBack, 0);
      gl.uniform1f(this.vmLoc.uPumpBack, 0);
      gl.uniform1f(this.vmLoc.uMagDrop, 0);
      gl.uniform1f(this.vmLoc.uFlashScale, 0);
      gl.uniform1f(this.vmLoc.uMuzzleFlash, 0);
      gl.uniform1f(this.vmLoc.uFlashSpin, 0);
      gl.uniform3f(this.vmLoc.uMuzzlePos, 0, 0, -0.58);
      gl.uniform3f(this.vmLoc.uMuzzleViewPos, 0, 0, -0.58);
      gl.uniform1f(this.vmLoc.uOverclock, 0.0);
      gl.uniform1f(this.vmLoc.uTime, this.time);
      gl.uniform1f(this.vmLoc.uBrightness, this.brightness);

      gl.bindBuffer(gl.ARRAY_BUFFER, this.heroRifleMesh.vbo);
      const stride = 11 * 4;
      this._setEnabledAttribs([this.vmLoc.aPos, this.vmLoc.aNorm, this.vmLoc.aColor, this.vmLoc.aPart, this.vmLoc.aMetal]);
      if (this.vmLoc.aPos >= 0) gl.vertexAttribPointer(this.vmLoc.aPos, 3, gl.FLOAT, false, stride, 0);
      if (this.vmLoc.aNorm >= 0) gl.vertexAttribPointer(this.vmLoc.aNorm, 3, gl.FLOAT, false, stride, 3 * 4);
      if (this.vmLoc.aColor >= 0) gl.vertexAttribPointer(this.vmLoc.aColor, 3, gl.FLOAT, false, stride, 6 * 4);
      if (this.vmLoc.aPart >= 0) gl.vertexAttribPointer(this.vmLoc.aPart, 1, gl.FLOAT, false, stride, 9 * 4);
      if (this.vmLoc.aMetal >= 0) gl.vertexAttribPointer(this.vmLoc.aMetal, 1, gl.FLOAT, false, stride, 10 * 4);
      gl.drawArrays(gl.TRIANGLES, 0, this.heroRifleMesh.count);
    }

    // 4. Draw Glowing Cigarette Ember Bloom + Rising Curling 3D Cigarette Smoke Plumes!
    gl.depthMask(false);
    const smokeVerts = [];
    const puffPulse = 0.65 + 0.35 * Math.sin(this.time * 1.15);
    this._pushBillboard(
      smokeVerts,
      pose.cigX, pose.cigY - 0.05, pose.cigZ,
      0.11 + puffPulse * 0.05, 0.11 + puffPulse * 0.05,
      viewData.right, viewData.up,
      [1.0, 0.42, 0.08, 0.72 + puffPulse * 0.22]
    );
    for (const s of this.menuSmoke) {
      const lifeNorm = Math.max(0, s.life / s.maxLife);
      const fade = Math.min(1, lifeNorm * 2.2) * Math.min(1, (1 - lifeNorm) * 4.5 + 0.35);
      if (s.ember) {
        this._pushBillboard(
          smokeVerts,
          s.x, s.y - 0.02, s.z,
          0.038, 0.038,
          viewData.right, viewData.up,
          [1.0, 0.48, 0.10, fade * 0.9]
        );
      } else {
        this._pushBillboard(
          smokeVerts,
          s.x, s.y - s.size * 0.5, s.z,
          s.size, s.size,
          viewData.right, viewData.up,
          [0.74, 0.78, 0.84, s.alpha * fade]
        );
      }
    }
    this._drawSpriteQuads(this.textures.particle, mvp, camPos, camDir, smokeVerts, { fog: 0.08 });
    gl.depthMask(true);
  }

  render(state) {
    const gl = this.gl;
    if (this.contextLost || gl.isContextLost()) return;
    const cam = state.camera;
    const aspect = this.glCanvas.width / Math.max(1, this.glCanvas.height);
    const proj = mat4Perspective(cam.fov, aspect, 0.1, 180);
    const viewData = mat4View(cam.x, cam.y, cam.z, cam.yaw, cam.pitch, cam.roll);
    const mvp = mat4Multiply(proj, viewData.mat);
    const camPos = [cam.x, cam.y, cam.z];
    const camDir = viewData.forward;

    // Pitch-dark subterranean horror abyss backdrop
    gl.clearColor(0.014, 0.011, 0.018, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 1. Draw Static Expanded Dark Horror Blacksite Arena World
    gl.useProgram(this.worldProg);
    gl.uniformMatrix4fv(this.wLoc.uMVP, false, mvp);
    gl.uniform3f(this.wLoc.uCamPos, cam.x, cam.y, cam.z);
    gl.uniform3f(this.wLoc.uCamDir, camDir[0], camDir[1], camDir[2]);
    gl.uniform3f(this.wLoc.uFlashPos, this.dynamicLight.x, this.dynamicLight.y, this.dynamicLight.z);
    gl.uniform3f(this.wLoc.uFlashColor, this.dynamicLight.color[0], this.dynamicLight.color[1], this.dynamicLight.color[2]);
    gl.uniform1f(this.wLoc.uFlashIntensity, this.dynamicLight.intensity);
    gl.uniform1f(this.wLoc.uOverdrive, 0.0);
    gl.uniform1f(this.wLoc.uTime, this.time);
    gl.uniform1f(this.wLoc.uBrightness, this.brightness);

    const stride = 11 * 4;
    this._setEnabledAttribs([this.wLoc.aPos, this.wLoc.aNorm, this.wLoc.aUV, this.wLoc.aColor]);
    for (const [texKey, batch] of Object.entries(this.staticBatches)) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.textures[texKey]);
      gl.uniform1i(this.wLoc.uTex, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, batch.vbo);
      if (this.wLoc.aPos >= 0) gl.vertexAttribPointer(this.wLoc.aPos, 3, gl.FLOAT, false, stride, 0);
      if (this.wLoc.aNorm >= 0) gl.vertexAttribPointer(this.wLoc.aNorm, 3, gl.FLOAT, false, stride, 3 * 4);
      if (this.wLoc.aUV >= 0) gl.vertexAttribPointer(this.wLoc.aUV, 2, gl.FLOAT, false, stride, 6 * 4);
      if (this.wLoc.aColor >= 0) gl.vertexAttribPointer(this.wLoc.aColor, 3, gl.FLOAT, false, stride, 8 * 4);
      gl.drawArrays(gl.TRIANGLES, 0, batch.count);
    }

    const screenTags = [];

    // 1B. Draw TRUE 3D Wall-Mounted Buyable Weapons in World Space!
    this._drawWallWeapons(proj, viewData.mat, mvp, state, screenTags);

    // 2. Draw Persistent Floor & Wall Glossy Arterial Blood / Ichor Decals
    gl.depthMask(false);
    const bloodVerts1 = [];
    const bloodVerts2 = [];
    const ichorVerts = [];
    for (const d of this.bloodDecals) {
      const target = d.isIchor ? ichorVerts : (d.variant === 1 ? bloodVerts2 : bloodVerts1);
      const n = d.normal;
      const s = d.size * 0.5;
      let t1, t2;
      if (Math.abs(n[1]) > 0.7) {
        const c = Math.cos(d.rot) * s, si = Math.sin(d.rot) * s;
        t1 = [c, 0, si];
        t2 = [-si, 0, c];
      } else if (Math.abs(n[0]) > 0.7) {
        t1 = [0, 0, s];
        t2 = [0, s, 0];
      } else {
        t1 = [s, 0, 0];
        t2 = [0, s, 0];
      }
      const p0 = [d.x - t1[0] - t2[0], d.y - t1[1] - t2[1], d.z - t1[2] - t2[2]];
      const p1 = [d.x + t1[0] - t2[0], d.y + t1[1] - t2[1], d.z + t1[2] - t2[2]];
      const p2 = [d.x + t1[0] + t2[0], d.y + t1[1] + t2[1], d.z + t1[2] + t2[2]];
      const p3 = [d.x - t1[0] + t2[0], d.y - t1[1] + t2[1], d.z - t1[2] + t2[2]];
      const push = (p, u, v) => target.push(p[0], p[1], p[2], u, v, 1, 1, 1, 0.96);
      push(p0, 0, 1); push(p1, 1, 1); push(p2, 1, 0);
      push(p0, 0, 1); push(p2, 1, 0); push(p3, 0, 0);
    }
    this._drawSpriteQuads(this.textures.bloodDecal, mvp, camPos, camDir, bloodVerts1);
    this._drawSpriteQuads(this.textures.bloodDecal2, mvp, camPos, camDir, bloodVerts2);
    this._drawSpriteQuads(this.textures.ichorDecal, mvp, camPos, camDir, ichorVerts);

    // 3. Draw Containment Breach Portals + Flickering Crimson Core & Flying Shadows
    const flatRight = [Math.cos(cam.yaw), 0, -Math.sin(cam.yaw)];
    const worldUp = [0, 1, 0];
    const portalVerts = [];
    for (let i = 0; i < MAP_CONFIG.spawnPortals.length; i++) {
      const sp = MAP_CONFIG.spawnPortals[i];
      const pulse = 3.0 + Math.sin(this.time * 3.8 + i) * 0.25;
      this._pushBillboard(portalVerts, sp.x, sp.y + 0.15, sp.z, pulse, pulse, flatRight, worldUp, [1, 1, 1, 0.9]);
    }
    this._drawSpriteQuads(this.textures.portal, mvp, camPos, camDir, portalVerts, { fog: 0.45 });

    const coreVerts = [];
    const coreWave = 0.5 + 0.5 * Math.sin(this.time * 3.4);
    this._pushBillboard(coreVerts, 0, 1.1, 2.5, 1.2 + coreWave * 0.22, 6.2, flatRight, worldUp, [0.95, 0.12, 0.12, 0.20]);
    for (const a of state.aliens) {
      if (a.hp > 0 && a.flying) {
        const s = a.boss ? 1.15 : 0.52;
        const fy = 0.04;
        const push = (p, u, v) => coreVerts.push(p[0], p[1], p[2], u, v, 0.02, 0.02, 0.03, 0.55);
        push([a.x - s, fy, a.z - s], 0, 1); push([a.x + s, fy, a.z - s], 1, 1); push([a.x + s, fy, a.z + s], 1, 0);
        push([a.x - s, fy, a.z - s], 0, 1); push([a.x + s, fy, a.z + s], 1, 0); push([a.x - s, fy, a.z + s], 0, 0);
      }
    }
    this._drawSpriteQuads(this.textures.particle, mvp, camPos, camDir, coreVerts, { fog: 0.35 });
    gl.depthMask(true);

    // 3B. Draw TRUE 3D Gruesome Blood Mounds, Wall Blood Drips & Flying/Settled 3D Gore Gibs, Bones & Organs!
    for (const m of this.bloodMounds3D) {
      const mesh = this.bloodMeshes[m.meshKey];
      if (!mesh) continue;
      const modelMat = mat4Transform3D(m.x, m.y, m.z, m.rx, m.ry, m.rz, m.sx, m.sy, m.sz);
      this._draw3DEntity(mesh, mvp, modelMat, camPos, camDir, {});
    }
    for (const g of this.bloodGibs) {
      const mesh = this.bloodMeshes[g.meshKey] || this.bloodMeshes.blood_drop;
      if (!mesh) continue;
      const stretch = (!g.settled && g.meshKey === 'blood_drop') ? 1.45 : 1.0;
      const modelMat = mat4Transform3D(g.x, g.y, g.z, g.rx, g.ry, g.rz, g.scale, g.scale, g.scale * stretch);
      this._draw3DEntity(mesh, mvp, modelMat, camPos, camDir, {
        overrideColor: g.overrideColor || [0.76, 0.02, 0.04],
        overrideMix: g.overrideColor ? 0.72 : 0.0,
      });
    }

    // 4. Draw TRUE 3D Articulated Enemy Models (including all 7 Unique Bosses) + 3D Multiplayer Teammates!
    const entities = [];
    for (const a of state.aliens) {
      if (a.hp <= 0) continue;
      const dx = a.x - cam.x, dz = a.z - cam.z;
      entities.push({ kind: 'alien', distSq: dx * dx + dz * dz, data: a });
    }
    for (const rp of state.remotePlayers) {
      if (!rp.alive) continue;
      const dx = rp.x - cam.x, dz = rp.z - cam.z;
      entities.push({ kind: 'player', distSq: dx * dx + dz * dz, data: rp });
    }
    entities.sort((a, b) => b.distSq - a.distSq);

    for (const ent of entities) {
      if (ent.kind === 'alien') {
        const a = ent.data;
        const mesh = this.entityMeshes[a.type] || this.entityMeshes.skitter;
        const yawToCam = Math.atan2(cam.x - a.x, cam.z - a.z);
        const dist = Math.sqrt(ent.distSq);
        const animSpeed = a.flying ? (a.boss ? 14 : 28) : a.crawler ? 15.3 : a.type === 'skitter' ? 11.5 : 8.2;
        const animPhase = this.time * animSpeed + (a.animOffset || 0) * 6.28;
        const lungeBoost = a.lungeTimer > 0 ? 0.55 : 0;
        const attackAmt = Math.min(1.25, (a.attackAnim > 0 ? Math.min(1, a.attackAnim * 3.2) : 0) + lungeBoost);
        const baseTwitch = a.type === 'skitter' || a.type === 'reaper' ? 1.15 : a.crawler ? 1.05 : a.type === 'spitter' || a.type === 'leviathan' ? 0.85 : a.boss ? 0.65 : 0.75;
        const proxBoost = dist < 8.5 ? (1.0 - dist / 8.5) * 0.9 : 0;
        const twitch = baseTwitch + proxBoost + attackAmt * 0.8;
        const scaleY = a.height;
        const scaleXZ = (a.crawler || a.flying || a.type === 'broodmother') ? a.height * 1.18 : a.height;
        const modelMat = mat4Model(a.x, a.y, a.z, yawToCam, scaleY, scaleXZ, attackAmt * 0.38);

        this._draw3DEntity(mesh, mvp, modelMat, camPos, camDir, {
          animPhase,
          attack: attackAmt,
          isFlying: !!a.flying,
          twitch,
          flashWhite: Math.min(1, a.hitFlash || 0),
        });

        if (a.boss || a.hp < a.maxHp) {
          const sp = this._projectToScreen(a.x, a.y + a.height + 0.25, a.z, mvp);
          if (sp) screenTags.push({ ...sp, hp: a.hp, maxHp: a.maxHp, label: a.boss ? a.name : '', isBoss: a.boss });
        }
      } else {
        const rp = ent.data;
        const isAlienTeam = rp.team === 'alien';
        const mesh = isAlienTeam ? this.entityMeshes.skitter : this.entityMeshes.human_marine;
        const yawToCam = rp.yaw !== undefined ? -rp.yaw : Math.atan2(cam.x - rp.x, cam.z - rp.z);
        const modelMat = mat4Model(rp.x, rp.y, rp.z, yawToCam, 1.85, 1.85, 0);
        this._draw3DEntity(mesh, mvp, modelMat, camPos, camDir, { animPhase: this.time * 7 });
        const sp = this._projectToScreen(rp.x, rp.y + 2.15, rp.z, mvp);
        if (sp) {
          screenTags.push({
            ...sp,
            hp: rp.hp,
            maxHp: rp.maxHp || 100,
            label: rp.name,
            isTeammate: !isAlienTeam,
            isEnemyPlayer: isAlienTeam,
          });
        }
      }
    }

    // 5. Projectiles (Acid Orbs & Frag Grenades) + Glowing 3D Power-Up Pickups!
    gl.depthMask(false);
    const acidVerts = [];
    const grenVerts = [];
    for (const pr of state.projectiles) {
      if (pr.kind === 'acid') {
        const col = pr.color || [1, 1, 1, 1];
        this._pushBillboard(acidVerts, pr.x, pr.y - 0.3, pr.z, pr.size || 0.65, pr.size || 0.65, viewData.right, viewData.up, col);
      } else {
        this._pushBillboard(grenVerts, pr.x, pr.y - 0.2, pr.z, 0.48, 0.48, viewData.right, viewData.up, [1, 1, 1, 1]);
      }
    }
    this._drawSpriteQuads(this.textures.acidOrb, mvp, camPos, camDir, acidVerts, { fog: 0.25 });
    this._drawSpriteQuads(this.textures.grenade, mvp, camPos, camDir, grenVerts, { fog: 0.25 });

    if (state.pickups && state.pickups.length > 0) {
      const ammoVerts = [];
      const healthVerts = [];
      const nukeVerts = [];
      for (const pk of state.pickups) {
        const bob = Math.sin(this.time * 4.8 + pk.phase) * 0.24;
        const pulse = 1.62 + Math.sin(this.time * 6.5 + pk.phase) * 0.18;
        const blink = pk.life < 5.0 && Math.floor(this.time * 10) % 2 === 0 ? 0.35 : 1.0;
        const target = pk.kind === 'max_health' ? healthVerts : pk.kind === 'nuke' ? nukeVerts : ammoVerts;
        this._pushBillboard(target, pk.x, pk.y + 0.35 + bob, pk.z, pulse, pulse, flatRight, worldUp, [1, 1, 1, blink]);
        const sp = this._projectToScreen(pk.x, pk.y + 2.05 + bob, pk.z, mvp);
        if (sp && sp.dist < 44) {
          const label = pk.kind === 'max_health' ? '♥ MAX HEALTH' : pk.kind === 'nuke' ? '☢ NUKE BOMB!' : '✦ MAX AMMO';
          const color = pk.kind === 'max_health' ? '#39ff88' : pk.kind === 'nuke' ? '#ff6d00' : '#ffd54f';
          screenTags.push({ ...sp, hp: 1, maxHp: 1, label, pickupColor: color, isPickup: true });
        }
      }
      this._drawSpriteQuads(this.textures.maxAmmo, mvp, camPos, camDir, ammoVerts, { fog: 0.14 });
      this._drawSpriteQuads(this.textures.maxHealth, mvp, camPos, camDir, healthVerts, { fog: 0.14 });
      this._drawSpriteQuads(this.textures.nukeBomb, mvp, camPos, camDir, nukeVerts, { fog: 0.14 });
    }

    // 6. Bullet Tracers
    if (this.tracers.length > 0) {
      const tVerts = [];
      for (const tr of this.tracers) {
        const a = tr.life / tr.maxLife;
        const sx = viewData.up[0] * 0.036, sy = viewData.up[1] * 0.036, sz = viewData.up[2] * 0.036;
        const c = [tr.color[0], tr.color[1], tr.color[2], a * 0.92];
        const p0 = [tr.x0 - sx, tr.y0 - sy, tr.z0 - sz];
        const p1 = [tr.x0 + sx, tr.y0 + sy, tr.z0 + sz];
        const p2 = [tr.x1 + sx, tr.y1 + sy, tr.z1 + sz];
        const p3 = [tr.x1 - sx, tr.y1 - sy, tr.z1 - sz];
        const push = (p, u, v) => tVerts.push(p[0], p[1], p[2], u, v, c[0], c[1], c[2], c[3]);
        push(p0, 0.5, 0.5); push(p1, 0.5, 0.5); push(p2, 0.5, 0.5);
        push(p0, 0.5, 0.5); push(p2, 0.5, 0.5); push(p3, 0.5, 0.5);
      }
      this._drawSpriteQuads(this.textures.particle, mvp, camPos, camDir, tVerts, { fog: 0.1 });
    }

    // 7. Fine Blood Mist & Spark Particles
    if (this.particles.length > 0) {
      const pVerts = [];
      for (const p of this.particles) {
        const alpha = Math.min(1, p.life / (p.maxLife * 0.45));
        this._pushBillboard(
          pVerts,
          p.x, p.y - p.size * 0.5, p.z,
          p.size, p.size,
          viewData.right, viewData.up,
          [p.r, p.g, p.b, alpha]
        );
      }
      this._drawSpriteQuads(this.textures.particle, mvp, camPos, camDir, pVerts, { fog: 0.28 });
    }
    gl.depthMask(true);

    // 8. If on Home Menu, draw the 3D Smoking Military Soldier holding his 3D Rifle + Swarm of 3D Aliens Behind Him!
    if (state.isMenu) {
      this._drawMenuDiorama(proj, viewData, mvp, camPos, camDir);
    } else {
      // 9. Draw TRUE 3D Modern Military Weapon Viewmodel (or 3D Combat Knife on Melee) in WebGL!
      this._draw3DWeaponViewmodel(state, aspect);
    }

    // 10. Draw Crisp Tactical HUD Overlay (Ejected Brass Casings, Crosshair, Hitmarker, Visor FX, Minimap)
    this._renderHUDCanvas(state, screenTags);
  }

  _draw3DWeaponViewmodel(state, aspect) {
    const gl = this.gl;
    if (!this.weaponProg || !this.weaponMeshes) return;

    const flash = Math.max(0, state.muzzleFlash || 0);
    // Trigger 3D shotgun pump-action rack right after a shotgun blast & randomize muzzle flash spin
    if (flash > 0.72 && this._prevMuzzleFlash <= 0.72) {
      this._flashSpin = Math.random() * Math.PI * 2;
      if (state.weaponId === 'shotgun') {
        this.shotgunPumpTimer = 0.44;
      }
    }
    this._prevMuzzleFlash = flash;

    // Clear depth buffer only so 3D weapon always renders cleanly in front of arena walls & enemies
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);

    const isMelee = (state.meleeAnim || 0) > 0.01;
    const mesh = isMelee
      ? this.weaponMeshes.melee
      : (this.weaponMeshes[state.weaponId] || this.weaponMeshes.pulse_rifle);
    if (!mesh) return;

    const vmFov = isMelee ? 56 : (54 - (state.adsBlend || 0) * 10);
    const proj = mat4Perspective(vmFov, aspect, 0.025, 10.0);

    let modelMat;
    let boltBack = 0;
    let pumpBack = 0;
    let magDrop = 0;
    let muzzleFlash = 0;
    let ocNorm = 0;

    if (isMelee) {
      const swing = Math.sin(state.meleeAnim * Math.PI);
      const t = state.meleeAnim;
      const tx = 0.28 - swing * 0.56;
      const ty = -0.18 + Math.sin(t * Math.PI) * 0.14;
      const tz = -0.34 - swing * 0.10;
      const pitchX = -0.12 + swing * 0.28;
      const yawY = 0.85 - swing * 2.05;
      const rollZ = -0.45 + swing * 1.15;
      modelMat = mat4Viewmodel(tx, ty, tz, pitchX, yawY, rollZ);
    } else {
      const ads = Math.max(0, Math.min(1, state.adsBlend || 0));
      const recoil = Math.max(0, Math.min(1, state.recoilKick || 0));
      const moveAmt = state.moveAmt || 0;
      const walk = state.walkCycle || 0;
      const sprintAmt = (state.sprinting && ads < 0.15 && !state.reloading) ? 1.0 : 0.0;

      const bobScale = (1 - ads * 0.85) * moveAmt;
      const bobX = Math.sin(walk) * 0.014 * bobScale;
      const bobY = Math.abs(Math.cos(walk)) * 0.012 * bobScale;
      const swayX = (state.swayX || 0) * 0.016 * (1 - ads * 0.72);
      const swayY = (state.swayY || 0) * 0.014 * (1 - ads * 0.72);
      const idleBreath = Math.sin(this.time * 2.1) * 0.0025 * (1 - ads * 0.7);

      // Keep 3D hip position nicely framed on both widescreen desktop and narrow mobile portrait screens
      const aspectScale = Math.min(1.0, Math.max(0.68, aspect / 1.15));
      const hipX = mesh.hipPos[0] * aspectScale;
      const hipY = mesh.hipPos[1];
      const hipZ = mesh.hipPos[2];

      // Smoothly interpolate from hipfire into exact 3D optic ADS alignment (x=0, y=-opticY)
      let tx = hipX * (1 - ads) + bobX + swayX;
      let ty = hipY * (1 - ads) + (-mesh.opticY) * ads - bobY + swayY + idleBreath;
      let tz = hipZ * (1 - ads) + mesh.adsZ * ads;

      let pitchX = -0.025 * (1 - ads);
      let yawY = 0.068 * (1 - ads);
      let rollZ = -0.03 * (1 - ads) - swayX * 1.8;

      // Tactical sprint low-ready cant across chest
      if (sprintAmt > 0) {
        tx -= 0.065;
        ty -= 0.048;
        tz += 0.025;
        pitchX -= 0.18;
        yawY += 0.44;
        rollZ += 0.28;
      }

      // 3-Stage articulated 3D reload animation (tilt weapon -> mag drops & inserts -> bolt/pump rack!)
      if (state.reloading) {
        const rp = Math.max(0, Math.min(1, state.reloadProgress || 0));
        const tiltEnv = Math.sin(rp * Math.PI);
        tx -= tiltEnv * 0.045;
        ty -= tiltEnv * 0.055;
        pitchX += tiltEnv * 0.24;
        yawY += tiltEnv * 0.30;
        rollZ += tiltEnv * 0.56;
        // Magazine pulls out cleanly from rp 0.12..0.55 and slaps back home by rp 0.72
        if (rp < 0.74) {
          magDrop = Math.sin(Math.max(0, Math.min(1, (rp - 0.08) / 0.66)) * Math.PI);
        }
        // Final charging-handle bolt rack / shotgun pump at end of reload (rp 0.76..0.98)
        if (rp > 0.74) {
          const rackWave = Math.sin(((rp - 0.74) / 0.26) * Math.PI);
          boltBack = mesh.boltTravel * rackWave;
          if (state.weaponId === 'shotgun') {
            pumpBack = 0.095 * rackWave;
          }
        }
      }

      // Recoil kickback, muzzle climb & reciprocating bolt carrier
      const adsRecoilMult = 1 - ads * 0.42;
      tz += recoil * mesh.recoilKickZ * adsRecoilMult;
      ty += recoil * 0.008 * adsRecoilMult;
      pitchX += recoil * mesh.recoilPitch * adsRecoilMult;
      boltBack = Math.max(boltBack, recoil * mesh.boltTravel);

      // Post-shot 12-gauge shotgun pump-action stroke (CHAK-CHUK!)
      if (state.weaponId === 'shotgun' && this.shotgunPumpTimer > 0) {
        // Active between timer 0.28s and 0.02s (~180ms after firing, synced with pump audio!)
        const pNorm = 1 - this.shotgunPumpTimer / 0.44;
        if (pNorm > 0.32 && pNorm < 0.94) {
          const wave = Math.sin(((pNorm - 0.32) / 0.62) * Math.PI);
          pumpBack = Math.max(pumpBack, wave * 0.098);
          boltBack = Math.max(boltBack, wave * mesh.boltTravel);
          rollZ += wave * 0.08;
          pitchX += wave * 0.05;
        }
      }

      modelMat = mat4Viewmodel(tx, ty, tz, pitchX, yawY, rollZ);
      muzzleFlash = flash;
      const ocTier = (state.weaponOverclock && state.weaponOverclock[state.weaponId]) || 0;
      ocNorm = Math.min(1, ocTier / 3);
    }

    // Transform local muzzle point into view-space for real-time 3D muzzle-flash bounce lighting
    const mp = mesh.muzzlePos;
    const mvx = modelMat[0] * mp[0] + modelMat[4] * mp[1] + modelMat[8] * mp[2] + modelMat[12];
    const mvy = modelMat[1] * mp[0] + modelMat[5] * mp[1] + modelMat[9] * mp[2] + modelMat[13];
    const mvz = modelMat[2] * mp[0] + modelMat[6] * mp[1] + modelMat[10] * mp[2] + modelMat[14];

    gl.useProgram(this.weaponProg);
    gl.uniformMatrix4fv(this.vmLoc.uProj, false, proj);
    gl.uniformMatrix4fv(this.vmLoc.uModel, false, modelMat);
    gl.uniform1f(this.vmLoc.uBoltBack, boltBack);
    gl.uniform1f(this.vmLoc.uPumpBack, pumpBack);
    gl.uniform1f(this.vmLoc.uMagDrop, magDrop);
    gl.uniform1f(this.vmLoc.uFlashScale, muzzleFlash);
    gl.uniform1f(this.vmLoc.uMuzzleFlash, muzzleFlash);
    gl.uniform1f(this.vmLoc.uFlashSpin, this._flashSpin);
    gl.uniform3f(this.vmLoc.uMuzzlePos, mp[0], mp[1], mp[2]);
    gl.uniform3f(this.vmLoc.uMuzzleViewPos, mvx, mvy, mvz);
    gl.uniform1f(this.vmLoc.uOverclock, ocNorm);
    gl.uniform1f(this.vmLoc.uTime, this.time);
    gl.uniform1f(this.vmLoc.uBrightness, this.brightness);

    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
    const stride = 11 * 4;
    this._setEnabledAttribs([this.vmLoc.aPos, this.vmLoc.aNorm, this.vmLoc.aColor, this.vmLoc.aPart, this.vmLoc.aMetal]);
    if (this.vmLoc.aPos >= 0) gl.vertexAttribPointer(this.vmLoc.aPos, 3, gl.FLOAT, false, stride, 0);
    if (this.vmLoc.aNorm >= 0) gl.vertexAttribPointer(this.vmLoc.aNorm, 3, gl.FLOAT, false, stride, 3 * 4);
    if (this.vmLoc.aColor >= 0) gl.vertexAttribPointer(this.vmLoc.aColor, 3, gl.FLOAT, false, stride, 6 * 4);
    if (this.vmLoc.aPart >= 0) gl.vertexAttribPointer(this.vmLoc.aPart, 1, gl.FLOAT, false, stride, 9 * 4);
    if (this.vmLoc.aMetal >= 0) gl.vertexAttribPointer(this.vmLoc.aMetal, 1, gl.FLOAT, false, stride, 10 * 4);

    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
  }

  _projectToScreen(x, y, z, mvp) {
    const cx = mvp[0] * x + mvp[4] * y + mvp[8] * z + mvp[12];
    const cy = mvp[1] * x + mvp[5] * y + mvp[9] * z + mvp[13];
    const cw = mvp[3] * x + mvp[7] * y + mvp[11] * z + mvp[15];
    if (cw <= 0.1) return null;
    const ndcX = cx / cw;
    const ndcY = cy / cw;
    if (ndcX < -1.1 || ndcX > 1.1 || ndcY < -1.1 || ndcY > 1.1) return null;
    return {
      sx: (ndcX * 0.5 + 0.5) * this.width,
      sy: (0.5 - ndcY * 0.5) * this.height,
      dist: cw,
    };
  }

  _renderHUDCanvas(state, screenTags) {
    const ctx = this.hudCtx;
    const w = this.width;
    const h = this.height;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.clearRect(0, 0, w, h);

    // Oppressive dark horror edge vignette
    const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.30, w * 0.5, h * 0.5, Math.max(w, h) * 0.74);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(0.72, 'rgba(10, 2, 4, 0.24)');
    vig.addColorStop(1, 'rgba(4, 0, 2, 0.62)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    // Keep Home Menu diorama completely unobstructed (no crosshair, minimap, or gameplay HUD)
    if (state.isMenu) {
      ctx.restore();
      return;
    }

    // A. Floating World-Space Health Bars, Wall-Buy Weapon Labels & Power-Up Labels
    for (const tag of screenTags) {
      if (tag.isWallBuy) {
        ctx.save();
        ctx.font = '900 13px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        const tw = Math.max(128, ctx.measureText(tag.label).width + 18);
        const bx = tag.sx - tw * 0.5;
        const by = tag.sy - 28;
        ctx.fillStyle = 'rgba(6, 9, 13, 0.84)';
        ctx.strokeStyle = tag.color || '#39ff14';
        ctx.lineWidth = 1.6;
        this._roundRect(ctx, bx, by, tw, 32, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = tag.color || '#39ff14';
        ctx.fillText(tag.label, tag.sx, by + 14);
        ctx.font = '800 10px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
        ctx.fillStyle = '#e2e8f0';
        ctx.fillText(tag.subLabel || 'WALL BUY [E]', tag.sx, by + 26);
        ctx.restore();
        continue;
      }
      if (tag.isPickup) {
        ctx.font = '900 14px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = '#0c0518';
        ctx.lineWidth = 4.5;
        ctx.strokeText(tag.label, tag.sx, tag.sy);
        ctx.fillStyle = tag.pickupColor || '#ffd54f';
        ctx.fillText(tag.label, tag.sx, tag.sy);
        continue;
      }
      const bw = tag.isBoss ? 140 : 58;
      const bh = tag.isBoss ? 8 : 5;
      const pct = Math.max(0, Math.min(1, tag.hp / tag.maxHp));
      ctx.fillStyle = 'rgba(10, 4, 8, 0.88)';
      ctx.strokeStyle = tag.isBoss ? '#ef4444' : '#ffd54f';
      ctx.lineWidth = 1.5;
      ctx.fillRect(tag.sx - bw * 0.5 - 1, tag.sy - bh - 1, bw + 2, bh + 2);
      ctx.strokeRect(tag.sx - bw * 0.5 - 1, tag.sy - bh - 1, bw + 2, bh + 2);
      ctx.fillStyle = tag.isTeammate ? '#00f5ff' : tag.isBoss ? '#ff1744' : '#ff1744';
      ctx.fillRect(tag.sx - bw * 0.5, tag.sy - bh, bw * pct, bh);
      if (tag.label) {
        ctx.font = '900 12px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = '#0c0518';
        ctx.lineWidth = 3.5;
        ctx.strokeText(tag.label, tag.sx, tag.sy - bh - 6);
        ctx.fillStyle = tag.isTeammate ? '#80f5ff' : '#ffd700';
        ctx.fillText(tag.label, tag.sx, tag.sy - bh - 6);
      }
    }

    // A2. Epic Top-Center Boss Fight Health Bar (active during every 10-round Boss Fight!)
    const activeBoss = (state.aliens || []).find((a) => a.boss && a.hp > 0);
    if (activeBoss) {
      const bw = Math.min(360, w * 0.44);
      const bh = 14;
      const bx = (w - bw) * 0.5;
      const by = 52;
      const pct = Math.max(0, Math.min(1, activeBoss.hp / Math.max(1, activeBoss.maxHp)));
      ctx.save();
      ctx.fillStyle = 'rgba(8, 3, 6, 0.88)';
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.82)';
      ctx.lineWidth = 2;
      this._roundRect(ctx, bx - 8, by - 26, bw + 16, 48, 7);
      ctx.fill();
      ctx.stroke();

      ctx.font = '900 13px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ff3b4e';
      ctx.fillText(`☠ BOSS: ${activeBoss.name}`, w * 0.5, by - 9);

      ctx.fillStyle = 'rgba(40, 8, 12, 0.9)';
      ctx.fillRect(bx, by, bw, bh);
      const bg = ctx.createLinearGradient(bx, by, bx + bw, by);
      bg.addColorStop(0, '#991b1b');
      bg.addColorStop(0.55, '#ef4444');
      bg.addColorStop(1, '#ff6d00');
      ctx.fillStyle = bg;
      ctx.fillRect(bx, by, bw * pct, bh);
      ctx.strokeStyle = 'rgba(255, 190, 190, 0.45)';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, bw, bh);

      ctx.font = '800 10.5px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`${Math.ceil(activeBoss.hp)} / ${activeBoss.maxHp}`, w * 0.5, by + 11);
      ctx.restore();
    }

    // Golden screen-edge flash on MAX AMMO! pickup
    if (state.maxAmmoFlash > 0) {
      const a = Math.min(0.48, state.maxAmmoFlash * 0.55);
      const mg = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.22, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      mg.addColorStop(0, 'rgba(255, 215, 79, 0)');
      mg.addColorStop(1, `rgba(255, 195, 15, ${a})`);
      ctx.fillStyle = mg;
      ctx.fillRect(0, 0, w, h);
    }

    // Emerald-ruby vitality flash on MAX HEALTH! pickup
    if (state.healthFlash > 0) {
      const a = Math.min(0.52, state.healthFlash * 0.62);
      const hg = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.2, w * 0.5, h * 0.5, Math.max(w, h) * 0.74);
      hg.addColorStop(0, 'rgba(57, 255, 136, 0)');
      hg.addColorStop(1, `rgba(57, 255, 136, ${a})`);
      ctx.fillStyle = hg;
      ctx.fillRect(0, 0, w, h);
    }

    // Blinding white-gold nuclear shockwave flash on NUKE BOMB! pickup
    if (state.nukeFlash > 0) {
      const a = Math.min(0.92, state.nukeFlash);
      ctx.fillStyle = `rgba(255, 248, 210, ${a * 0.85})`;
      ctx.fillRect(0, 0, w, h);
    }

    // B. Ejected Brass Shell Casings Overlay
    this._drawWeaponViewmodel(ctx, w, h, state);

    // C. Visceral Glossy Arterial Visor Blood Splatters & Oozing Crimson Drip Trails!
    for (const b of this.visorBlood) {
      const alpha = Math.min(0.92, (b.life / b.maxLife) * 1.35);
      const px = b.x * w;
      const py = b.y * h + b.drip;
      if (b.drip > 3) {
        const trail = ctx.createLinearGradient(px, b.y * h, px, py);
        trail.addColorStop(0, 'rgba(110, 0, 10, 0)');
        trail.addColorStop(1, `rgba(175, 4, 18, ${alpha * 0.88})`);
        ctx.strokeStyle = trail;
        ctx.lineWidth = Math.max(3, b.r * 0.28);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(px, b.y * h);
        ctx.lineTo(px, py);
        ctx.stroke();
      }
      const grad = ctx.createRadialGradient(px, py, 2, px, py, b.r);
      grad.addColorStop(0, `rgba(95, 0, 10, ${alpha})`);
      grad.addColorStop(0.55, `rgba(205, 5, 22, ${alpha * 0.94})`);
      grad.addColorStop(1, 'rgba(65, 0, 8, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(px, py, b.r * 0.8, b.r * 1.18, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // D. Proximity Stalker Terror Vignette + Visceral Claw-Slash Gouges + Low Health Red Vignette
    const terror = state.terrorLevel || 0;
    if (terror > 0.04) {
      const flicker = 0.85 + 0.15 * Math.sin(this.time * 29.0) * Math.cos(this.time * 13.0);
      const tAlpha = Math.min(0.72, terror * 0.58 * flicker);
      const tv = ctx.createRadialGradient(w * 0.5, h * 0.5, h * (0.36 - terror * 0.14), w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      tv.addColorStop(0, 'rgba(0, 0, 0, 0)');
      tv.addColorStop(0.65, `rgba(28, 2, 8, ${tAlpha * 0.58})`);
      tv.addColorStop(1, `rgba(6, 0, 4, ${tAlpha})`);
      ctx.fillStyle = tv;
      ctx.fillRect(0, 0, w, h);
    }

    if (state.jumpscareFlash > 0.01) {
      const ja = Math.min(0.55, state.jumpscareFlash * 0.65);
      const jg = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.12, w * 0.5, h * 0.5, Math.max(w, h) * 0.68);
      jg.addColorStop(0, 'rgba(255, 0, 20, 0)');
      jg.addColorStop(0.7, `rgba(180, 0, 18, ${ja * 0.6})`);
      jg.addColorStop(1, `rgba(255, 10, 30, ${ja})`);
      ctx.fillStyle = jg;
      ctx.fillRect(0, 0, w, h);
    }

    // Visceral bloody claw-slash marks ripping diagonally across the visor on melee hits!
    if (state.clawSlashTimer > 0.01) {
      const ca = Math.min(1, state.clawSlashTimer * 1.65);
      const dir = state.clawSlashDir || 1;
      ctx.save();
      ctx.translate(w * 0.5, h * 0.5);
      ctx.scale(dir, 1);
      for (let i = -1; i <= 1; i++) {
        const off = i * Math.min(w, h) * 0.085;
        const len = Math.min(w, h) * (0.42 - Math.abs(i) * 0.05);
        const x0 = -len * 0.78 + off * 0.55;
        const y0 = -len * 0.52 + off;
        const x1 = len * 0.78 + off * 0.55;
        const y1 = len * 0.52 + off;
        const cx = off * 0.85;
        const cy = off * 0.4 - Math.min(w, h) * 0.04;
        ctx.strokeStyle = `rgba(120, 0, 12, ${ca * 0.72})`;
        ctx.lineWidth = 22 - Math.abs(i) * 4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(cx, cy, x1, y1);
        ctx.stroke();
        ctx.strokeStyle = `rgba(245, 16, 36, ${ca * 0.92})`;
        ctx.lineWidth = 9 - Math.abs(i) * 2;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(cx, cy, x1, y1);
        ctx.stroke();
        ctx.strokeStyle = `rgba(255, 220, 220, ${ca * 0.55})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(x0 * 0.85, y0 * 0.85);
        ctx.quadraticCurveTo(cx, cy, x1 * 0.85, y1 * 0.85);
        ctx.stroke();
      }
      ctx.restore();
    }

    const hpRatio = state.player.hp / state.player.maxHp;
    if (hpRatio < 0.55 || state.damageFlash > 0) {
      const pulse = hpRatio < 0.35 ? 0.16 * Math.sin(this.time * 8.5) : 0;
      const alpha = Math.min(0.78, (1 - hpRatio) * 0.58 + state.damageFlash * 0.62 + pulse);
      const vg = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.22, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      vg.addColorStop(0, 'rgba(200, 0, 20, 0)');
      vg.addColorStop(1, `rgba(185, 0, 24, ${alpha})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, w, h);
    }

    if (state.damageDirTimer > 0 && state.damageAngle !== null) {
      const rel = state.damageAngle - state.camera.yaw;
      ctx.save();
      ctx.translate(w * 0.5, h * 0.5);
      ctx.rotate(-rel);
      ctx.strokeStyle = `rgba(255, 25, 65, ${Math.min(1, state.damageDirTimer * 1.4)})`;
      ctx.lineWidth = 11;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, Math.min(w, h) * 0.2, -Math.PI * 0.65, -Math.PI * 0.35);
      ctx.stroke();
      ctx.restore();
    }

    // E. Tactical Crosshair + Hitmarker
    this._drawCrosshairAndHitmarker(ctx, w, h, state);

    // F. Floating Score Popups
    for (const pop of state.scorePopups) {
      const t = 1 - pop.life / pop.maxLife;
      const scale = t < 0.14 ? 0.6 + (t / 0.14) * 0.6 : 1.0;
      const alpha = pop.life < 0.35 ? pop.life / 0.35 : 1.0;
      const px = w * 0.5 + 78 + pop.offsetX;
      const py = h * 0.5 - 12 - t * 56 + pop.offsetY;
      ctx.save();
      ctx.translate(px, py);
      ctx.scale(scale, scale);
      ctx.globalAlpha = alpha;
      ctx.font = '900 22px Georgia, serif';
      ctx.textAlign = 'left';
      ctx.strokeStyle = '#0c0518';
      ctx.lineWidth = 5;
      ctx.strokeText(pop.pointsText, 0, 0);
      ctx.fillStyle = pop.color || '#39ff14';
      ctx.fillText(pop.pointsText, 0, 0);

      ctx.font = '800 12.5px Georgia, serif';
      ctx.lineWidth = 3.5;
      ctx.strokeText(pop.label, 2, 18);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(pop.label, 2, 18);
      ctx.restore();
    }

    // G. Tactical Dark Horror Minimap
    this._drawMinimap(ctx, w, h, state);

    ctx.restore();
  }

  _drawWeaponViewmodel(ctx, w, h, state) {
    // Weapons and combat knife are now rendered as true 3D WebGL modern military models in _draw3DWeaponViewmodel().
    // Render spinning ejected brass casings / red 12-gauge shotgun hulls cleanly on the HUD overlay.
    const isShotgun = state && state.weaponId === 'shotgun';
    for (const s of this.shellCasings) {
      ctx.save();
      ctx.translate(s.x * w, s.y * h);
      ctx.rotate(s.rot);
      if (isShotgun) {
        ctx.fillStyle = '#b71c1c';
        ctx.fillRect(-7, -3.2, 10, 6.4);
        ctx.fillStyle = '#d4a64a';
        ctx.fillRect(3, -3.4, 4.5, 6.8);
      } else {
        ctx.fillStyle = '#c9a24b';
        ctx.fillRect(-6, -2.5, 12, 5);
        ctx.fillStyle = '#f2dc9b';
        ctx.fillRect(-4, -1.5, 7, 2);
      }
      ctx.restore();
    }
  }

  _roundRect(ctx, x, y, w, h, r) {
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
  }

  _drawCrosshairAndHitmarker(ctx, w, h, state) {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const spreadPx = Math.max(4, (state.currentSpread * 520) * (1 - state.adsBlend * 0.72));
    const len = 9.5 * (1 - state.adsBlend * 0.55);

    ctx.strokeStyle = 'rgba(230, 240, 250, 0.88)';
    ctx.lineWidth = 2.0;
    if (len > 3) {
      ctx.beginPath();
      ctx.moveTo(cx - spreadPx - len, cy); ctx.lineTo(cx - spreadPx, cy);
      ctx.moveTo(cx + spreadPx, cy); ctx.lineTo(cx + spreadPx + len, cy);
      ctx.moveTo(cx, cy - spreadPx - len); ctx.lineTo(cx, cy - spreadPx);
      ctx.moveTo(cx, cy + spreadPx); ctx.lineTo(cx, cy + spreadPx + len);
      ctx.stroke();
    }
    ctx.fillStyle = state.adsBlend > 0.4 ? '#ff2e4c' : '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, state.adsBlend > 0.4 ? 2.6 : 1.8, 0, Math.PI * 2);
    ctx.fill();

    if (state.reloading) {
      ctx.strokeStyle = '#ffd54f';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(cx, cy, 24, -Math.PI * 0.5, -Math.PI * 0.5 + state.reloadProgress * Math.PI * 2);
      ctx.stroke();
    }

    if (state.hitmarkerTimer > 0) {
      const a = Math.min(1, state.hitmarkerTimer * 5);
      const sz = state.hitmarkerKill ? 17 : 12;
      const gap = 5;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.strokeStyle = state.hitmarkerHeadshot ? '#ffd54f' : state.hitmarkerKill ? '#ff1744' : '#ffffff';
      ctx.lineWidth = state.hitmarkerKill ? 3.5 : 2.5;
      ctx.beginPath();
      ctx.moveTo(cx - sz, cy - sz); ctx.lineTo(cx - gap, cy - gap);
      ctx.moveTo(cx + sz, cy - sz); ctx.lineTo(cx + gap, cy - gap);
      ctx.moveTo(cx - sz, cy + sz); ctx.lineTo(cx - gap, cy + gap);
      ctx.moveTo(cx + sz, cy + sz); ctx.lineTo(cx + gap, cy + gap);
      ctx.stroke();

      if (state.hitmarkerHeadshot) {
        ctx.strokeStyle = '#ff1744';
        ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.arc(cx, cy, sz + 5, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawMinimap(ctx, w, h, state) {
    const size = Math.min(110, Math.max(86, w * 0.105));
    const pad = 12;
    const x0 = pad;
    const y0 = pad;
    const scale = size / (MAP_CONFIG.halfSize * 2);

    ctx.save();
    ctx.fillStyle = 'rgba(6, 9, 13, 0.84)';
    ctx.strokeStyle = 'rgba(220, 38, 38, 0.45)';
    ctx.lineWidth = 1.6;
    this._roundRect(ctx, x0, y0, size, size, 6);
    ctx.fill();
    ctx.stroke();

    const toMapX = (wx) => x0 + (wx + MAP_CONFIG.halfSize) * scale;
    const toMapY = (wz) => y0 + (wz + MAP_CONFIG.halfSize) * scale;

    ctx.fillStyle = 'rgba(130, 145, 165, 0.30)';
    for (const b of MAP_CONFIG.boxes) {
      if (b.y0 > 2.8) continue;
      ctx.fillRect(toMapX(b.x - b.w * 0.5), toMapY(b.z - b.d * 0.5), Math.max(2, b.w * scale), Math.max(2, b.d * scale));
    }
    ctx.fillStyle = 'rgba(120, 185, 200, 0.36)';
    for (const r of MAP_CONFIG.ramps) {
      ctx.fillRect(toMapX(r.x0), toMapY(r.z0), (r.x1 - r.x0) * scale, (r.z1 - r.z0) * scale);
    }

    // Wall-Buy 3D Weapon Stations on Minimap
    for (const ww of MAP_CONFIG.wallWeapons || []) {
      const mx = toMapX(ww.x);
      const my = toMapY(ww.z);
      ctx.fillStyle = '#39ff14';
      ctx.fillRect(mx - 2.6, my - 2.6, 5.2, 5.2);
    }

    const ak = MAP_CONFIG.armoryKiosk;
    ctx.fillStyle = '#ffd54f';
    ctx.beginPath(); ctx.arc(toMapX(ak.x), toMapY(ak.z), 3.6, 0, Math.PI * 2); ctx.fill();

    if (state.pickups) {
      for (const pk of state.pickups) {
        const mx = toMapX(pk.x);
        const my = toMapY(pk.z);
        const pr = 4.5 + Math.sin(this.time * 8) * 1.1;
        ctx.fillStyle = pk.kind === 'max_health' ? '#39ff88' : pk.kind === 'nuke' ? '#ff5722' : '#ffd54f';
        ctx.beginPath();
        ctx.moveTo(mx, my - pr); ctx.lineTo(mx + pr, my); ctx.lineTo(mx, my + pr); ctx.lineTo(mx - pr, my);
        ctx.closePath();
        ctx.fill();
      }
    }

    for (const a of state.aliens) {
      if (a.hp <= 0) continue;
      const dist = Math.hypot(a.x - state.player.x, a.z - state.player.z);
      if (dist > 34 && !a.boss) continue;
      const mx = toMapX(a.x);
      const my = toMapY(a.z);
      ctx.fillStyle = a.boss ? '#ffb300' : a.flying ? '#4dd0e1' : a.crawler ? '#8bc34a' : '#ef5350';
      ctx.beginPath();
      ctx.arc(mx, my, a.boss ? 4.8 : 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const rp of state.remotePlayers) {
      if (!rp.alive) continue;
      ctx.fillStyle = rp.team === 'alien' ? '#ef5350' : '#4dd0e1';
      ctx.beginPath(); ctx.arc(toMapX(rp.x), toMapY(rp.z), 3.4, 0, Math.PI * 2); ctx.fill();
    }

    const px = toMapX(state.player.x);
    const py = toMapY(state.player.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-state.camera.yaw);
    ctx.fillStyle = 'rgba(200, 225, 255, 0.20)';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-14, -22); ctx.lineTo(14, -22); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(4.5, 5); ctx.lineTo(-4.5, 5); ctx.closePath(); ctx.fill();
    ctx.restore();

    ctx.restore();
  }
}
