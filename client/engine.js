// Pure WebGL 3D FPS Renderer + 2D Weapon Viewmodel & CoD HUD Canvas Overlay
// Zero external CDN dependencies — runs seamlessly in both standalone artifacts and live multiplayer builds.

import { BOSS_TROPHIES, MAP_CONFIG, SCREEN_BLOOD_DISSOLVE_DURATION, WEAPONS, clampToArenaBounds, getBossTrophy } from '../shared/protocol.js';
import { createArenaTextures } from './textures.js';

export const FLOOR_BLOOD_FADE_DURATION = 3.5;

export function computeFloorBloodFade(age, duration = FLOOR_BLOOD_FADE_DURATION) {
  if (age <= 0) return 1;
  if (age >= duration) return 0;
  const t = age / duration;
  return 1 - t * t * (3 - 2 * t);
}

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

const GLSL_PREC = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
  #else
    precision mediump float;
  #endif
`;

// Shared Cook-Torrance GGX PBR + ACES Filmic Tone Mapping helpers
const GLSL_PBR_COMMON = `
  const float PI = 3.14159265;

  float distributionGGX(vec3 N, vec3 H, float roughness) {
    float a = roughness * roughness;
    float a2 = a * a;
    float NdotH = max(dot(N, H), 0.0);
    float NdotH2 = NdotH * NdotH;
    float denom = (NdotH2 * (a2 - 1.0) + 1.0);
    return a2 / max(PI * denom * denom, 0.0005);
  }

  float geometrySchlickGGX(float NdotV, float roughness) {
    float r = roughness + 1.0;
    float k = (r * r) * 0.125;
    return NdotV / max(NdotV * (1.0 - k) + k, 0.0005);
  }

  float geometrySmith(vec3 N, vec3 V, vec3 L, float roughness) {
    float NdotV = max(dot(N, V), 0.0);
    float NdotL = max(dot(N, L), 0.0);
    return geometrySchlickGGX(NdotV, roughness) * geometrySchlickGGX(NdotL, roughness);
  }

  vec3 fresnelSchlick(float cosTheta, vec3 F0) {
    return F0 + (1.0 - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
  }

  vec3 evalPBRLight(vec3 N, vec3 V, vec3 L, vec3 radiance, vec3 albedo, float roughness, float metallic, vec3 F0) {
    float NdotL = max(dot(N, L), 0.0);
    if (NdotL <= 0.0001) return vec3(0.0);
    vec3 H = normalize(V + L);
    float D = distributionGGX(N, H, roughness);
    float G = geometrySmith(N, V, L, roughness);
    vec3 F = fresnelSchlick(max(dot(H, V), 0.0), F0);
    vec3 spec = (D * G * F) / max(4.0 * max(dot(N, V), 0.001) * NdotL, 0.001);
    vec3 kD = (vec3(1.0) - F) * (1.0 - metallic);
    return (kD * albedo / PI + spec) * radiance * NdotL;
  }

  vec3 acesFilm(vec3 x) {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  }

  vec3 encodeOutput(vec3 hdrCol, float directToneMap, float brightness) {
    if (directToneMap > 0.5) {
      float br = max(0.35, brightness);
      vec3 mapped = acesFilm(hdrCol * br * 1.15);
      mapped = pow(max(mapped, vec3(0.0)), vec3(1.0 / 2.2));
      return mapped * 0.94;
    }
    // Gamma-2 HDR packing into RGBA8 FBO (0..2.5 linear HDR range with deep shadow precision)
    return sqrt(clamp(hdrCol * 0.40, 0.0, 1.0));
  }
`;

const WORLD_VS = `
  attribute vec3 aPos;
  attribute vec3 aNorm;
  attribute vec2 aUV;
  attribute vec3 aColor;
  uniform mat4 uMVP;
  varying vec3 vWorldPos;
  varying vec3 vNorm;
  varying vec3 vTangent;
  varying vec3 vBitangent;
  varying vec2 vUV;
  varying vec3 vColor;
  void main() {
    vWorldPos = aPos;
    vec3 n = normalize(aNorm);
    vNorm = n;
    vec3 t;
    vec3 b;
    if (abs(n.y) > 0.72) {
      t = vec3(1.0, 0.0, 0.0);
      b = normalize(cross(n, t));
      t = normalize(cross(b, n));
    } else {
      t = normalize(cross(vec3(0.0, 1.0, 0.0), n));
      b = normalize(cross(n, t));
    }
    vTangent = t;
    vBitangent = b;
    vUV = aUV;
    vColor = aColor;
    gl_Position = uMVP * vec4(aPos, 1.0);
  }
`;

const WORLD_FS = GLSL_PREC + GLSL_PBR_COMMON + `
  uniform sampler2D uTex;
  uniform sampler2D uNormalTex;
  uniform vec3 uCamPos;
  uniform vec3 uCamDir;
  uniform vec3 uFlashPos;
  uniform vec3 uFlashColor;
  uniform float uFlashIntensity;
  uniform float uOverdrive;
  uniform float uTime;
  uniform float uBrightness;
  uniform float uDirectToneMap;
  uniform float uMaterialMetal;
  varying vec3 vWorldPos;
  varying vec3 vNorm;
  varying vec3 vTangent;
  varying vec3 vBitangent;
  varying vec2 vUV;
  varying vec3 vColor;

  void main() {
    vec4 tex = texture2D(uTex, vUV);
    if (tex.a < 0.1) discard;

    vec4 nr = texture2D(uNormalTex, vUV);
    vec3 tn = normalize(nr.rgb * 2.0 - 1.0);
    float roughness = clamp(nr.a, 0.07, 0.96);

    vec3 gN = normalize(vNorm);
    vec3 T = normalize(vTangent);
    vec3 B = normalize(vBitangent);

    // Non-repeating world-space macro wetness & grime breaks up tiling across the 76x76 facility
    float wp1 = sin(vWorldPos.x * 0.19 + cos(vWorldPos.z * 0.17) * 1.6) * cos(vWorldPos.z * 0.23 - sin(vWorldPos.x * 0.14) * 1.4);
    float wp2 = sin(vWorldPos.x * 0.47 - vWorldPos.z * 0.39 + 1.2) * cos(vWorldPos.x * 0.31 + vWorldPos.z * 0.53);
    float macroNoise = wp1 * 0.65 + wp2 * 0.35;
    float isFloor = step(0.85, gN.y) * (step(vWorldPos.y, 0.12) * step(-0.2, vWorldPos.y) + step(vWorldPos.y, -3.85));
    float puddleMask = smoothstep(0.18, 0.56, macroNoise) * isFloor;

    // Flatten concrete bump smoothly inside standing water puddles for mirror-like liquid reflections!
    vec3 wetTn = normalize(mix(tn, vec3(0.0, 0.0, 1.0), puddleMask * 0.88));
    vec3 N = normalize(T * wetTn.x + B * wetTn.y + gN * wetTn.z);
    roughness = mix(roughness, 0.08, puddleMask);

    vec3 viewVec = uCamPos - vWorldPos;
    float dist = length(viewVec);
    vec3 V = viewVec / max(dist, 0.001);
    float NdotV = max(dot(N, V), 0.0);

    // Linearize sRGB albedo; physically darken wet puddles & apply subtle world-space grime variation
    float grimeMod = 0.86 + 0.18 * clamp(macroNoise * 0.5 + 0.5, 0.0, 1.0);
    vec3 albedo = pow(max(tex.rgb * vColor * grimeMod, vec3(0.001)), vec3(2.15));
    float wetness = max(puddleMask, 1.0 - smoothstep(0.08, 0.42, roughness));
    albedo *= mix(1.0, 0.56, wetness * (1.0 - uMaterialMetal));

    float metallic = clamp(uMaterialMetal * (1.0 - roughness * 0.45), 0.0, 0.92);
    vec3 F0 = mix(vec3(0.045), albedo, metallic);

    // Architectural contact ambient occlusion (floor-wall joints, ceiling joints, +15% circular perimeter wall & underground vault)
    float isUnderground = step(vWorldPos.y, -0.25);
    float localFloorH = mix(vWorldPos.y, vWorldPos.y + 4.0, isUnderground);
    float floorAO = mix(0.50, 1.0, smoothstep(0.0, 1.05, localFloorH));
    float ceilAO = mix(0.58, 1.0, smoothstep(0.0, 0.95, mix(8.4 - vWorldPos.y, -0.45 - vWorldPos.y, isUnderground)));
    float wallRadial = mix(0.58, 1.0, smoothstep(0.0, 2.4, 27.3125 - length(vWorldPos.xz)));
    float ao = (abs(gN.y) > 0.72 ? mix(wallRadial, 0.92, isUnderground) : (floorAO * ceilAO));
    ao = mix(0.68, 1.0, ao);

    // Procedural dark-facility IBL ambient + wet-surface environment reflection
    float hemi = 0.5 + 0.5 * N.y;
    vec3 envDiff = mix(vec3(0.022, 0.024, 0.032), vec3(0.068, 0.078, 0.102), hemi);
    envDiff += vec3(0.085, 0.065, 0.032) * isUnderground;
    vec3 R = reflect(-V, N);
    float envCeil = smoothstep(0.15, 0.85, R.y);
    vec3 envSpecCol = mix(vec3(0.05, 0.03, 0.04), vec3(0.28, 0.34, 0.44), envCeil);
    // Subtle crimson emergency reflections in puddles
    float crimsonRefl = pow(max(dot(R, normalize(vec3(0.0, 0.65, -0.75))), 0.0), 6.0);
    envSpecCol += vec3(0.42, 0.05, 0.04) * crimsonRefl;
    vec3 F_ibl = fresnelSchlick(NdotV, F0);
    vec3 col = albedo * envDiff * ao * (1.0 - metallic * 0.75)
             + envSpecCol * F_ibl * (1.0 - roughness * 0.86) * ao * 0.85;

    // 1. Flickering Crimson Emergency Beacon (Central Reactor Hall)
    float flick1 = 0.65 + 0.35 * smoothstep(-0.2, 0.7, sin(uTime * 3.1) * sin(uTime * 11.7 + 0.8));
    vec3 toC = vec3(0.0, 6.4, 0.0) - vWorldPos;
    float dC = length(toC);
    vec3 radC = vec3(2.85, 0.32, 0.22) * (flick1 / (1.0 + dC * dC * 0.014));
    col += evalPBRLight(N, V, toC / max(dC, 0.001), radC, albedo, roughness, metallic, F0);

    // 2. North Containment Emergency Beacon
    float flick2 = 0.58 + 0.42 * sin(uTime * 2.3 + 1.4);
    vec3 toN = vec3(0.0, 6.4, -17.8) - vWorldPos;
    float dN = length(toN);
    vec3 radN = vec3(2.25, 0.38, 0.26) * (flick2 / (1.0 + dN * dN * 0.015));
    col += evalPBRLight(N, V, toN / max(dN, 0.001), radN, albedo, roughness, metallic, F0);

    // 3. Warm Amber Armory Staging Lamp (South)
    vec3 toS = vec3(0.0, 4.6, 19.8) - vWorldPos;
    float dS = length(toS);
    vec3 radS = vec3(2.35, 1.48, 0.74) * (1.0 / (1.0 + dS * dS * 0.017));
    col += evalPBRLight(N, V, toS / max(dS, 0.001), radS, albedo, roughness, metallic, F0);

    // 4. Cold Subterranean Fluorescent Overhead Lamp (Mid-South Hallway / Menu Corridor)
    float flickH = 0.90 + 0.10 * sin(uTime * 19.0 + sin(uTime * 3.7) * 2.0);
    vec3 toH = vec3(0.0, 7.6, 10.6) - vWorldPos;
    float dH = length(toH);
    vec3 radH = vec3(1.15, 1.38, 1.65) * (flickH / (1.0 + dH * dH * 0.015));
    col += evalPBRLight(N, V, toH / max(dH, 0.001), radH, albedo, roughness, metallic, F0);

    // 4B. Warm Golden Gallery Lights inside Vance's Underground Trophy Vault & Stairwell
    if (vWorldPos.y < 1.2 && vWorldPos.x > 2.5 && vWorldPos.z > 8.0) {
      vec3 toV1 = vec3(8.5, -1.0, 18.9) - vWorldPos;
      float dV1 = length(toV1);
      col += evalPBRLight(N, V, toV1 / max(dV1, 0.001), vec3(2.45, 1.92, 1.10) / (1.0 + dV1 * dV1 * 0.055), albedo, roughness, metallic, F0);
      vec3 toV2 = vec3(14.8, -1.1, 17.8) - vWorldPos;
      float dV2 = length(toV2);
      col += evalPBRLight(N, V, toV2 / max(dV2, 0.001), vec3(2.20, 1.65, 0.88) / (1.0 + dV2 * dV2 * 0.055), albedo, roughness, metallic, F0);
    }

    // 5. High-Contrast Tactical Weapon Flashlight (Dual-ring optical beam + GGX wet reflections)
    float cosAng = dot(-V, normalize(uCamDir));
    float innerCone = smoothstep(0.84, 0.985, cosAng);
    float outerCone = smoothstep(0.56, 0.94, cosAng);
    float ringArtifact = smoothstep(0.76, 0.84, cosAng) * (1.0 - smoothstep(0.84, 0.90, cosAng)) * 0.22;
    float beamAtt = 1.0 / (1.0 + dist * dist * 0.0044);
    float beamPower = (outerCone * 2.35 + innerCone * 1.45 + ringArtifact) * beamAtt;
    float spill = smoothstep(0.28, 0.78, cosAng) * 0.34 / (1.0 + dist * dist * 0.014);
    vec3 flashRad = vec3(1.62, 1.54, 1.40) * (beamPower + spill);
    col += evalPBRLight(N, V, V, flashRad, albedo, roughness, metallic, F0);

    // 6. Dynamic Gunfire Muzzle Flash / Explosion / Cigarette Ember Point Light
    if (uFlashIntensity > 0.01) {
      vec3 toL = uFlashPos - vWorldPos;
      float d = length(toL);
      float att = (uFlashIntensity * 2.15) / (1.0 + d * d * 0.032);
      col += evalPBRLight(N, V, toL / max(d, 0.001), uFlashColor * att, albedo, roughness, metallic, F0);
    }

    // Physically plausible height-layered exponential horror fog + volumetric beam scatter
    float heightFactor = exp(-max(vWorldPos.y, 0.0) * 0.28);
    float fogDensity = 0.022 + 0.016 * heightFactor;
    float fog = clamp(1.0 - exp(-max(dist - 4.0, 0.0) * fogDensity), 0.0, 0.89);
    vec3 fogCol = vec3(0.012, 0.010, 0.016)
                + vec3(0.028, 0.006, 0.007) * flick1 * exp(-abs(vWorldPos.z - 2.5) * 0.04)
                + vec3(0.042, 0.044, 0.050) * outerCone * clamp(dist / 26.0, 0.0, 1.0);
    col = mix(col, fogCol, fog);

    gl_FragColor = vec4(encodeOutput(col, uDirectToneMap, uBrightness), tex.a);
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
  varying vec3 vLocalPos;
  varying vec3 vNorm;
  varying vec3 vColor;
  varying float vPart;
  void main() {
    vec3 p = aPos;
    float s = sin(uAnimPhase);
    float s2 = sin(uAnimPhase * 2.0);
    float twitchWave = sin(uAnimPhase * 5.7) * cos(uAnimPhase * 11.3);
    float twitchSnap = step(0.62, abs(twitchWave)) * sign(twitchWave) * uTwitch;

    if (aPart > 4.5) {
      // Part 5: Static/Rigid 3D Blood & Gore Meshes
    } else if (aPart > 0.5 && aPart < 1.5) {
      if (uIsFlying > 0.5) {
        p.y += s * abs(p.x) * 0.56;
        p.z += cos(uAnimPhase) * abs(p.x) * 0.14;
      } else {
        p.z += s * 0.14 + uAttack * 0.24;
        p.y += max(0.0, s) * 0.065 + uAttack * 0.14;
        p.x -= uAttack * 0.08;
      }
    } else if (aPart > 1.5 && aPart < 2.5) {
      if (uIsFlying > 0.5) {
        p.y += s * abs(p.x) * 0.56;
        p.z += cos(uAnimPhase) * abs(p.x) * 0.14;
      } else {
        p.z -= s * 0.14 - uAttack * 0.24;
        p.y += max(0.0, -s) * 0.065 + uAttack * 0.14;
        p.x += uAttack * 0.08;
      }
    } else if (aPart > 2.5 && aPart < 3.5) {
      p.z += uAttack * 0.24;
      p.y += s2 * 0.032 - uAttack * 0.04;
      p.x += twitchSnap * 0.055;
      float ang = twitchSnap * 0.42;
      float ca = cos(ang), sa = sin(ang);
      float rx = p.x * ca - (p.y - 0.8) * sa;
      float ry = p.x * sa + (p.y - 0.8) * ca + 0.8;
      p.x = rx;
      p.y = ry;
    } else if (aPart > 3.5 && aPart < 4.5) {
      float pulse = 1.0 + sin(uAnimPhase * 2.6) * 0.04;
      p.z += uAttack * 0.18;
      p.x += twitchSnap * 0.04;
      p.y += s2 * 0.015 * pulse;
    } else {
      p.z += uAttack * 0.08;
      p.y += s2 * 0.018;
      p.x += twitchSnap * 0.02;
    }

    vec4 worldPos = uModel * vec4(p, 1.0);
    vWorldPos = worldPos.xyz;
    vLocalPos = aPos;
    vNorm = normalize((uModel * vec4(aNorm, 0.0)).xyz);
    vColor = aColor;
    vPart = aPart;
    gl_Position = uMVP * worldPos;
  }
`;

const MODEL_FS = GLSL_PREC + GLSL_PBR_COMMON + `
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
  uniform float uDirectToneMap;
  uniform float uAlpha;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;
  varying vec3 vNorm;
  varying vec3 vColor;
  varying float vPart;

  // Fast 3D procedural organic/fabric micro-surface perturbation (sticks to model in local space)
  vec3 microNormalOffset(vec3 p, float freq) {
    vec3 q = p * freq;
    float nx = sin(q.y * 1.3 + cos(q.z * 1.7)) * cos(q.x * 1.1);
    float ny = sin(q.z * 1.5 + cos(q.x * 1.3)) * cos(q.y * 1.2);
    float nz = sin(q.x * 1.4 + cos(q.y * 1.6)) * cos(q.z * 1.1);
    return vec3(nx, ny, nz);
  }

  void main() {
    vec3 gN = normalize(vNorm);
    vec3 viewVec = uCamPos - vWorldPos;
    float dist = length(viewVec);
    vec3 V = viewVec / max(dist, 0.001);

    // Part 4: True HDR Emissive Eyes, Venom Sacs, Cigarette Ember & Furnace Maws (drives optical bloom!)
    if (vPart > 3.5 && vPart < 4.5) {
      float throb = 1.95 + 0.45 * sin(uTime * 7.5 + vWorldPos.x * 2.0);
      vec3 em = pow(max(vColor, vec3(0.01)), vec3(1.6)) * throb;
      em = mix(em, vec3(2.4, 2.2, 1.85), uFlashWhite * 0.85);
      em = mix(em, uOverrideColor * 1.8, uOverrideMix);
      float fogE = clamp((dist - 36.0) / 80.0, 0.0, 0.16);
      em = mix(em, vec3(0.012, 0.010, 0.016), fogE);
      gl_FragColor = vec4(encodeOutput(em, uDirectToneMap, uBrightness), uAlpha);
      return;
    }

    // Part 5: Silky-Smooth Mirror-Glossy Wet Arterial 3D Blood, Clots, Organs & Bloody Bones with Clearcoat & SSS!
    if (vPart > 4.5) {
      vec3 ripple = microNormalOffset(vLocalPos, 10.0) * 0.042;
      vec3 N = normalize(gN + ripple);
      float NdotV = max(dot(N, V), 0.0);
      vec3 albedo = pow(max(vColor, vec3(0.005)), vec3(1.95));
      vec3 F0 = vec3(0.088);
      float rough = 0.035;

      vec3 col = albedo * vec3(0.18, 0.06, 0.075);
      vec3 keyDir = normalize(vec3(0.32, 0.90, 0.35));
      col += evalPBRLight(N, V, keyDir, vec3(1.75, 1.52, 1.48), albedo, rough, 0.0, F0);

      // Sharp liquid clearcoat specular glint from overhead key light
      vec3 Hk = normalize(keyDir + V);
      float ccKey = distributionGGX(N, Hk, 0.048) * 0.14;
      col += vec3(1.0, 0.92, 0.94) * ccKey;

      float cosAng = dot(-V, normalize(uCamDir));
      float spot = smoothstep(0.46, 0.96, cosAng) / (1.0 + dist * dist * 0.005);
      col += evalPBRLight(N, V, V, vec3(3.4, 3.0, 2.8) * spot, albedo, rough, 0.0, F0);
      float ccFlash = distributionGGX(N, V, 0.055) * 0.18 * spot;
      col += vec3(1.0, 0.94, 0.96) * ccFlash;

      if (uFlashIntensity > 0.01) {
        vec3 toL = uFlashPos - vWorldPos;
        float d = length(toL);
        col += evalPBRLight(N, V, toL / max(d, 0.001), uFlashColor * (uFlashIntensity * 2.1 / (1.0 + d * d * 0.036)), albedo, rough, 0.0, F0);
      }

      // Glossy wet arterial subsurface rim glow
      float rim = pow(1.0 - NdotV, 2.2);
      col += vec3(0.78, 0.04, 0.06) * rim * (0.55 + spot * 0.95);
      col = mix(col, uOverrideColor, uOverrideMix);
      float fogB = clamp(1.0 - exp(-max(dist - 5.0, 0.0) * 0.024), 0.0, 0.84);
      col = mix(col, vec3(0.012, 0.010, 0.016), fogB);
      gl_FragColor = vec4(encodeOutput(col, uDirectToneMap, uBrightness), uAlpha);
      return;
    }

    // Parts 0..3: Photorealistic Sculpted 3D Aliens, 7 Bosses & Tactical Military Soldier
    // Multi-octave 3D micro-detail (chitin pores, wet flesh veins, tactical Kevlar weave)
    vec3 micro1 = microNormalOffset(vLocalPos, 28.0);
    vec3 micro2 = microNormalOffset(vLocalPos + vec3(3.1, 1.7, 2.4), 68.0);
    vec3 N = normalize(gN + micro1 * 0.095 + micro2 * 0.042);
    float NdotV = max(dot(N, V), 0.0);

    // Subtle procedural albedo micro-variation for organic skin/chitin/camo realism
    float grain = 0.91 + 0.14 * (micro1.x * 0.6 + micro2.y * 0.4);
    vec3 albedo = pow(max(vColor * grain, vec3(0.002)), vec3(2.05));

    // Material inference: dark metallic gear vs glistening wet organic chitin/skin
    float sat = max(max(vColor.r, vColor.g), vColor.b) - min(min(vColor.r, vColor.g), vColor.b);
    float isMetal = smoothstep(0.18, 0.04, sat) * smoothstep(0.12, 0.42, (vColor.r + vColor.g + vColor.b) * 0.33);
    float roughness = mix(0.36, 0.24, isMetal) + micro2.z * 0.05;
    roughness = clamp(roughness, 0.14, 0.65);
    float metallic = isMetal * 0.62;
    vec3 F0 = mix(vec3(0.048), albedo, metallic);

    // Ground-contact & crease cavity AO
    float footAO = mix(0.54, 1.0, smoothstep(0.0, 0.28, vLocalPos.y));
    float cavity = (0.76 + 0.24 * clamp(N.y * 0.52 + abs(N.x) * 0.28 + max(N.z, 0.0) * 0.24, 0.0, 1.0)) * footAO;
    float hemi = 0.5 + 0.5 * N.y;

    // Cold subterranean IBL ambient + wet clearcoat Fresnel rim
    vec3 envAmbient = mix(vec3(0.042, 0.046, 0.062), vec3(0.135, 0.148, 0.185), hemi);
    vec3 col = albedo * envAmbient * cavity;

    // Key, cool steel fill, and crimson rim-back directional studio+facility rig
    vec3 keyDir = normalize(vec3(0.42, 0.80, 0.56));
    vec3 fillDir = normalize(vec3(-0.68, 0.28, 0.42));
    vec3 backDir = normalize(vec3(-0.22, 0.35, -0.91));
    col += evalPBRLight(N, V, keyDir, vec3(1.42, 1.38, 1.48), albedo, roughness, metallic, F0) * cavity;
    col += evalPBRLight(N, V, fillDir, vec3(0.48, 0.62, 0.84), albedo, roughness, metallic, F0);
    col += evalPBRLight(N, V, backDir, vec3(0.75, 0.22, 0.24), albedo, roughness, metallic, F0);

    // Facility central crimson beacon bounce on characters
    vec3 toC = vec3(0.0, 6.2, 2.5) - vWorldPos;
    float dC = length(toC);
    col += evalPBRLight(N, V, toC / max(dC, 0.001), vec3(1.65, 0.22, 0.16) / (1.0 + dC * dC * 0.018), albedo, roughness, metallic, F0);

    // High-contrast tactical weapon flashlight + wet clearcoat slime sheen!
    float cosAng = dot(-V, normalize(uCamDir));
    float spot = smoothstep(0.46, 0.96, cosAng) / (1.0 + dist * dist * 0.0044);
    vec3 flashRad = vec3(2.85, 2.74, 2.52) * spot;
    col += evalPBRLight(N, V, V, flashRad, albedo, roughness, metallic, F0);
    // Wet organic clearcoat layer (glints on wet xenomorph carapace & soldier goggles)
    float clearcoatSpec = distributionGGX(N, V, 0.13) * 0.08 * (1.0 - isMetal * 0.4);
    col += vec3(0.95, 0.96, 1.0) * clearcoatSpec * (0.28 + spot * 0.95);

    // Subsurface scattering (SSS) wrap light on organic flesh/skin + crisp silhouette Fresnel rim
    float sssWrap = max(0.0, (dot(N, keyDir) + 0.45) / 1.45) * (1.0 - isMetal);
    float fresnel = pow(1.0 - NdotV, 2.8);
    col += albedo * vec3(0.45, 0.14, 0.12) * sssWrap * 0.22;
    col += (vec3(0.68, 0.12, 0.15) * 0.52 + vec3(0.26, 0.42, 0.62) * 0.48) * fresnel * (0.55 + spot * 0.55);

    // Dynamic gunfire / cigarette ember / explosion point light
    if (uFlashIntensity > 0.01) {
      vec3 toL = uFlashPos - vWorldPos;
      float d = length(toL);
      float att = (uFlashIntensity * 2.25) / (1.0 + d * d * 0.030);
      col += evalPBRLight(N, V, toL / max(d, 0.001), uFlashColor * att, albedo, roughness, metallic, F0);
    }

    // Hit-confirmation flash & override
    col = mix(col, vec3(2.1, 1.9, 1.45), uFlashWhite * 0.85);
    col = mix(col, uOverrideColor, uOverrideMix);

    float fog = clamp(1.0 - exp(-max(dist - 6.0, 0.0) * 0.023), 0.0, 0.82);
    col = mix(col, vec3(0.012, 0.010, 0.016), fog);

    gl_FragColor = vec4(encodeOutput(col, uDirectToneMap, uBrightness), uAlpha);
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

const SPRITE_FS = GLSL_PREC + GLSL_PBR_COMMON + `
  uniform sampler2D uTex;
  uniform vec3 uCamPos;
  uniform vec3 uCamDir;
  uniform float uFogStrength;
  uniform float uFlashWhite;
  uniform vec3 uOverrideColor;
  uniform float uOverrideMix;
  uniform float uBrightness;
  uniform float uDirectToneMap;
  varying vec2 vUV;
  varying vec4 vColor;
  varying vec3 vWorldPos;
  void main() {
    vec4 tex = texture2D(uTex, vUV);
    if (tex.a < 0.04) discard;

    vec3 fromCam = vWorldPos - uCamPos;
    float dist = length(fromCam);
    float cosAng = dot(fromCam / max(dist, 0.001), normalize(uCamDir));
    float spot = smoothstep(0.50, 0.96, cosAng) / (1.0 + dist * dist * 0.0075);

    vec3 baseLin = pow(max(tex.rgb * vColor.rgb, vec3(0.001)), vec3(1.85));
    // Emissive/unfogged sprites (tracers, embers, portals, pickups) pop into HDR for natural bloom
    float hdrBoost = mix(1.85, 1.0, clamp(uFogStrength, 0.0, 1.0));
    float shade = (0.48 + spot * 1.15) * hdrBoost;
    vec3 col = baseLin * min(2.4, shade);
    col = mix(col, vec3(2.0, 1.85, 1.4), uFlashWhite * 0.85);
    col = mix(col, uOverrideColor, uOverrideMix);

    float fog = clamp(1.0 - exp(-max(dist - 6.0, 0.0) * 0.025), 0.0, 0.85) * uFogStrength;
    col = mix(col, vec3(0.012, 0.010, 0.016), fog);

    gl_FragColor = vec4(encodeOutput(col, uDirectToneMap, uBrightness), tex.a * vColor.a);
  }
`;

// Photorealistic 3D Modern Military Viewmodel Shader:
// Anisotropic brushed CNC gunmetal, stippled tactical polymer, IBL reflections, GGX microfacet specular,
// multi-coated AR optic glass, and true HDR incandescent muzzle flash + dynamic bounce light!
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
  varying vec3 vLocalPos;
  varying vec3 vNorm;
  varying vec3 vColor;
  varying float vPart;
  varying float vMetal;
  varying float vLocalZ;
  void main() {
    vec3 p = aPos;
    vec3 n = aNorm;
    if (aPart > 0.5 && aPart < 1.5) {
      p.z += uBoltBack;
    } else if (aPart > 1.5 && aPart < 2.5) {
      p.z += uPumpBack;
    } else if (aPart > 2.5 && aPart < 3.5) {
      p.y -= uMagDrop * 0.26;
      p.z += uMagDrop * 0.045;
    } else if (aPart > 5.5) {
      float sc = uFlashScale > 0.01 ? (0.45 + uFlashScale * 0.95) : 0.0;
      vec3 rel = (p - uMuzzlePos) * sc;
      float cs = cos(uFlashSpin);
      float sn = sin(uFlashSpin);
      p = uMuzzlePos + vec3(rel.x * cs - rel.y * sn, rel.x * sn + rel.y * cs, rel.z);
    }
    vec4 viewPos = uModel * vec4(p, 1.0);
    vViewPos = viewPos.xyz;
    vLocalPos = aPos;
    vNorm = normalize((uModel * vec4(n, 0.0)).xyz);
    vColor = aColor;
    vPart = aPart;
    vMetal = aMetal;
    vLocalZ = aPos.z;
    gl_Position = uProj * viewPos;
  }
`;

const WEAPON_FS = GLSL_PREC + GLSL_PBR_COMMON + `
  uniform float uMuzzleFlash;
  uniform vec3 uMuzzleViewPos;
  uniform float uOverclock;
  uniform float uTime;
  uniform float uBrightness;
  uniform float uDirectToneMap;
  varying vec3 vViewPos;
  varying vec3 vLocalPos;
  varying vec3 vNorm;
  varying vec3 vColor;
  varying float vPart;
  varying float vMetal;
  varying float vLocalZ;

  void main() {
    // Part 6: True HDR incandescent 3D muzzle flash (+15% rich flare, blooms organically in post-FX!)
    if (vPart > 5.5) {
      if (uMuzzleFlash < 0.01) discard;
      vec3 fireCol = mix(vec3(2.2, 0.85, 0.14), vec3(2.45, 2.38, 2.05), clamp(vMetal, 0.0, 1.0));
      vec3 hdrFire = fireCol * (0.95 + uMuzzleFlash * 0.65);
      gl_FragColor = vec4(encodeOutput(hdrFire, uDirectToneMap, uBrightness), clamp(uMuzzleFlash * 1.04, 0.0, 0.98));
      return;
    }

    // Part 4: Self-illuminated tactical holographic red-dot reticle, tritium sights & PEQ laser emitter
    if (vPart > 3.5 && vPart < 4.5) {
      float pulse = 2.05 + 0.16 * sin(uTime * 14.0);
      vec3 hdrDot = pow(max(vColor, vec3(0.01)), vec3(1.4)) * pulse;
      gl_FragColor = vec4(encodeOutput(hdrDot, uDirectToneMap, uBrightness), 1.0);
      return;
    }

    vec3 gN = normalize(vNorm);
    vec3 V = normalize(-vViewPos);

    // Part 5: Multi-coated anti-reflective tactical optic glass lens (crystal clear ADS with subtle AR glint)
    if (vPart > 4.5 && vPart < 5.5) {
      float fres = pow(1.0 - max(dot(gN, V), 0.0), 2.8);
      vec3 lensCol = mix(vColor * 0.55, vec3(0.32, 0.88, 1.05), fres * 0.68);
      gl_FragColor = vec4(encodeOutput(lensCol, uDirectToneMap, uBrightness), 0.14 + fres * 0.24);
      return;
    }

    // Procedural brushed CNC gunmetal (anisotropic along Z) vs fine stippled polymer & glove fabric
    float brushed = sin(vLocalPos.x * 260.0 + vLocalPos.y * 220.0) * 0.5 + sin(vLocalPos.z * 48.0) * 0.5;
    float stipple = sin(vLocalPos.x * 340.0) * cos(vLocalPos.y * 340.0) * sin(vLocalPos.z * 340.0);
    vec3 nPerturb = mix(
      vec3(stipple, stipple * 0.7, -stipple) * 0.075,
      vec3(brushed, -brushed * 0.6, 0.0) * 0.045,
      vMetal
    );
    vec3 N = normalize(gN + nPerturb);
    float NdotV = max(dot(N, V), 0.0);

    vec3 albedo = pow(max(vColor, vec3(0.004)), vec3(2.05));
    // Subtle bare-steel edge wear on machined gunmetal receivers & rails
    float edgeWear = pow(1.0 - NdotV, 3.6) * vMetal;
    albedo = mix(albedo, vec3(0.62, 0.66, 0.72), edgeWear * 0.24);
    // Fine micro-grain albedo variation
    albedo *= 0.94 + 0.09 * mix(stipple, brushed, vMetal);

    float metallic = clamp(vMetal * 0.92, 0.0, 0.94);
    float roughness = clamp(mix(0.64, 0.22, vMetal) + mix(stipple, brushed, vMetal) * 0.06, 0.14, 0.82);
    vec3 F0 = mix(vec3(0.045), albedo, metallic);

    // Synthetic dark-blacksite HDR IBL reflection probe for convincing CNC gunmetal reflections
    vec3 R = reflect(-V, N);
    float skyBand = smoothstep(-0.2, 0.85, R.y);
    vec3 iblSpec = mix(vec3(0.08, 0.07, 0.10), vec3(0.62, 0.72, 0.86), skyBand);
    iblSpec += vec3(0.65, 0.12, 0.10) * pow(max(dot(R, normalize(vec3(-0.5, 0.35, -0.78))), 0.0), 5.0);
    iblSpec += vec3(0.95, 0.90, 0.84) * pow(max(dot(R, normalize(vec3(0.35, 0.85, 0.40))), 0.0), 10.0);
    vec3 F_ibl = fresnelSchlick(NdotV, F0);

    vec3 col = albedo * vec3(0.20, 0.22, 0.27) * (1.0 - metallic * 0.68)
             + iblSpec * F_ibl * (1.0 - roughness * 0.74) * 1.42;

    // 3-Point studio-grade tactical lighting in view space
    vec3 keyDir = normalize(vec3(0.36, 0.86, 0.44));
    vec3 fillDir = normalize(vec3(-0.70, 0.26, 0.62));
    vec3 backDir = normalize(vec3(0.15, -0.35, -0.92));
    col += evalPBRLight(N, V, keyDir, vec3(2.15, 2.22, 2.34), albedo, roughness, metallic, F0);
    col += evalPBRLight(N, V, fillDir, vec3(0.76, 0.66, 0.60), albedo, roughness, metallic, F0);
    col += evalPBRLight(N, V, backDir, vec3(0.54, 0.64, 0.78), albedo, roughness, metallic, F0);

    // Real-time 3D muzzle flash warm incandescent bounce light across barrel, rails & gloved hands (+15%)
    if (uMuzzleFlash > 0.01) {
      vec3 toMuz = uMuzzleViewPos - vViewPos;
      float md = length(toMuz);
      vec3 ML = toMuz / max(md, 0.001);
      float mAtt = (uMuzzleFlash * 3.85) / (1.0 + md * md * 5.8);
      col += evalPBRLight(N, V, ML, vec3(1.0, 0.58, 0.18) * mAtt, albedo, roughness, metallic, F0);
    }

    // Overclock heat-blued barrel ember glow at higher upgrade tiers
    if (uOverclock > 0.01 && vMetal > 0.55) {
      float barrelHeat = smoothstep(-0.16, -0.44, vLocalZ) * uOverclock;
      float throb = 0.78 + 0.22 * sin(uTime * 8.0);
      col += vec3(1.45, 0.34, 0.05) * barrelHeat * 0.32 * throb;
    }

    gl_FragColor = vec4(encodeOutput(col, uDirectToneMap, uBrightness), 1.0);
  }
`;

// =========================================================================
// MULTI-PASS 1080p CINEMATIC HDR POST-PROCESSING PIPELINE
// Pass 1: Bright-Extract HDR Emissives & Specular Highlights
// Pass 2 & 3: Separable 9-Tap Gaussian Optical Bloom (H + V)
// Pass 4: 1080p CAS Sharpening + Chromatic Aberration + ACES Filmic + Grain
// =========================================================================

const POST_VS = `
  attribute vec2 aPos;
  varying vec2 vUV;
  void main() {
    vUV = aPos * 0.5 + 0.5;
    gl_Position = vec4(aPos, 0.0, 1.0);
  }
`;

const BLOOM_EXTRACT_FS = GLSL_PREC + `
  uniform sampler2D uSceneTex;
  uniform float uThreshold;
  varying vec2 vUV;
  void main() {
    vec3 enc = texture2D(uSceneTex, vUV).rgb;
    vec3 hdr = (enc * enc) / 0.40;
    float lum = dot(hdr, vec3(0.2126, 0.7152, 0.0722));
    float knee = smoothstep(uThreshold * 0.72, uThreshold * 1.45, lum);
    vec3 bright = hdr * knee * clamp((lum - uThreshold * 0.55) / max(lum, 0.001), 0.0, 1.25);
    gl_FragColor = vec4(min(bright, vec3(3.0)) * 0.33, 1.0);
  }
`;

const BLUR_FS = GLSL_PREC + `
  uniform sampler2D uTex;
  uniform vec2 uDir;
  varying vec2 vUV;
  void main() {
    vec3 sum = texture2D(uTex, vUV).rgb * 0.227027;
    sum += texture2D(uTex, vUV + uDir * 1.384615).rgb * 0.316216;
    sum += texture2D(uTex, vUV - uDir * 1.384615).rgb * 0.316216;
    sum += texture2D(uTex, vUV + uDir * 3.230769).rgb * 0.070270;
    sum += texture2D(uTex, vUV - uDir * 3.230769).rgb * 0.070270;
    gl_FragColor = vec4(sum, 1.0);
  }
`;

const POST_COMPOSITE_FS = GLSL_PREC + GLSL_PBR_COMMON + `
  uniform sampler2D uSceneTex;
  uniform sampler2D uBloomTex;
  uniform vec2 uTexelSize;
  uniform float uTime;
  uniform float uBrightness;
  uniform float uBloomStrength;
  uniform float uSharpness;
  uniform float uChroma;
  varying vec2 vUV;

  vec3 sampleHDR(vec2 uv) {
    vec3 enc = texture2D(uSceneTex, clamp(uv, vec2(0.001), vec2(0.999))).rgb;
    return (enc * enc) / 0.40;
  }

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec2 centered = vUV - 0.5;
    float r2 = dot(centered, centered);

    // Subtle physical lens chromatic aberration near edges (amplified on gunfire/damage)
    vec2 caShift = centered * (0.0014 + uChroma * 0.0085) * r2 * 2.4;
    vec3 hdrC = sampleHDR(vUV);
    float rCh = sampleHDR(vUV + caShift).r;
    float bCh = sampleHDR(vUV - caShift).b;
    vec3 col = vec3(rCh, hdrC.g, bCh);

    // 1080p Contrast-Adaptive Unsharp Mask (brings out micro-rivets, concrete pores & gunmetal!)
    if (uSharpness > 0.01) {
      vec3 n = sampleHDR(vUV + vec2(0.0, uTexelSize.y));
      vec3 s = sampleHDR(vUV - vec2(0.0, uTexelSize.y));
      vec3 e = sampleHDR(vUV + vec2(uTexelSize.x, 0.0));
      vec3 w = sampleHDR(vUV - vec2(uTexelSize.x, 0.0));
      vec3 blur4 = (n + s + e + w) * 0.25;
      vec3 detail = hdrC - blur4;
      // Clamp sharpening halo to prevent ringing on high-contrast edges
      detail = clamp(detail, vec3(-0.18), vec3(0.18));
      col = max(col + detail * uSharpness, vec3(0.0));
    }

    // Add silky wide optical bloom from HDR emissives & wet specular highlights
    if (uBloomStrength > 0.01) {
      vec3 bloom = texture2D(uBloomTex, vUV).rgb * 3.0;
      col += bloom * uBloomStrength;
    }

    // Live exposure + ACES Filmic Tone Mapping
    float br = max(0.35, uBrightness);
    col = acesFilm(col * br * 1.18);

    // Subtle cinema color grade: cool deep shadows, rich crimson accents, natural tungsten highlights
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    vec3 coolShadows = col * vec3(0.96, 0.99, 1.05);
    vec3 warmHighs = col * vec3(1.03, 1.00, 0.97);
    col = mix(coolShadows, warmHighs, smoothstep(0.12, 0.78, lum));
    // Slight micro-contrast boost
    col = mix(vec3(lum), col, 1.06);

    // Optical physical lens vignette
    float lensVig = 1.0 - smoothstep(0.28, 0.92, r2 * 1.45) * 0.24;
    col *= lensVig;

    // Subtle 35mm photographic sensor film grain (prevents dark-corridor color banding at 1080p)
    float grain = (hash12(gl_FragCoord.xy + fract(uTime * 17.3) * 197.0) - 0.5) * 0.018;
    col = clamp(col + grain * (0.45 + 0.55 * (1.0 - lum)), 0.0, 1.0);

    // Linear -> sRGB gamma + 6% darker horror tint
    col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
    col += max(0.0, br - 1.0) * vec3(0.022);
    col *= 0.94;

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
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
    this.normalTextures = {};
    this.defaultNormalTex = null;
    this.staticBatches = {};
    this.entityMeshes = {};
    this.weaponMeshes = {};
    this.wallWeaponMeshes = {};
    this.armoryWeaponMeshes = {};
    this.armoryTableMesh = null;
    this.trophyMeshes = {};
    this.coinMesh = null;
    this.heroRifleMesh = null;
    this.bloodMeshes = {};
    this.bloodDecals = [];
    this.bloodGibs = [];
    this.bloodMounds3D = [];
    this.floorBreaches = [];
    this.wallBloodGashes = [];
    this.randomizeWallBloodGashes();
    this.particles = [];
    this.explosionEffects = [];
    this.tracers = [];
    this.visorBlood = [];
    this.shellCasings = [];
    this.ambientDust = [];

    this.brightness = 1.0;
    this.qualityPreset = 'ultra1080'; // 'ultra1080' | 'high1080' | 'perf720'
    this.postFxReady = false;
    this.postFBOs = null;
    this._directToneMap = 1.0;
    this.anisoExt = null;
    this.maxAniso = 1;
    this.hudScaleX = 1;
    this.hudScaleY = 1;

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
    this._dynScratchBuf = new Float32Array(8192);

    glCanvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
    }, false);
    glCanvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this._enabledAttribs.clear();
      this.textures = {};
      this.normalTextures = {};
      this.defaultNormalTex = null;
      this.postFBOs = null;
      this.postFxReady = false;
      this.staticBatches = {};
      this.entityMeshes = {};
      this.weaponMeshes = {};
      this.wallWeaponMeshes = {};
      this.armoryWeaponMeshes = {};
      this.armoryTableMesh = null;
      this.trophyMeshes = {};
      this.coinMesh = null;
      this.heroRifleMesh = null;
      this.shieldVestHoverMesh = null;
      this.revivalBandageMesh = null;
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
    this._initAmbientDust();
    this.resize(true);
  }

  setBrightness(val) {
    this.brightness = Math.max(0.45, Math.min(2.0, Number(val) || 1.0));
  }

  setQualityPreset(preset) {
    const valid = ['ultra1080', 'high1080', 'perf720'];
    const next = valid.includes(preset) ? preset : 'ultra1080';
    if (this.qualityPreset !== next) {
      this.qualityPreset = next;
      this.resize(true);
    }
  }

  getRenderResolution() {
    return {
      width: this.glCanvas.width,
      height: this.glCanvas.height,
      preset: this.qualityPreset,
      postFxActive: this.postFxReady && this.qualityPreset !== 'perf720',
      anisotropy: this.maxAniso,
    };
  }

  _initAmbientDust() {
    this.ambientDust = [];
    for (let i = 0; i < 56; i++) {
      this.ambientDust.push({
        ox: (Math.random() - 0.5) * 26,
        oy: 0.35 + Math.random() * 5.8,
        oz: (Math.random() - 0.5) * 26,
        phase: Math.random() * Math.PI * 2,
        speed: 0.25 + Math.random() * 0.55,
        size: 0.032 + Math.random() * 0.048,
        ember: i % 9 === 0,
      });
    }
  }

  _initMenuDiorama() {
    // Menu enemies removed — keep the dark corridor clean behind Sgt. Vance
    this.menuAliens = [];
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

    // Enable hardware anisotropic texture filtering (up to 16x) so 1080p corridors stay razor-sharp!
    this.anisoExt = gl.getExtension('EXT_texture_filter_anisotropic')
      || gl.getExtension('MOZ_EXT_texture_filter_anisotropic')
      || gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
    this.maxAniso = this.anisoExt
      ? Math.min(16, gl.getParameter(this.anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 4)
      : 1;

    this.worldProg = this._createProgram(WORLD_VS, WORLD_FS);
    this.modelProg = this._createProgram(MODEL_VS, MODEL_FS);
    this.spriteProg = this._createProgram(SPRITE_VS, SPRITE_FS);
    this.weaponProg = this._createProgram(WEAPON_VS, WEAPON_FS);
    this.bloomExtractProg = this._createProgram(POST_VS, BLOOM_EXTRACT_FS);
    this.blurProg = this._createProgram(POST_VS, BLUR_FS);
    this.postCompProg = this._createProgram(POST_VS, POST_COMPOSITE_FS);

    this.wLoc = {
      aPos: gl.getAttribLocation(this.worldProg, 'aPos'),
      aNorm: gl.getAttribLocation(this.worldProg, 'aNorm'),
      aUV: gl.getAttribLocation(this.worldProg, 'aUV'),
      aColor: gl.getAttribLocation(this.worldProg, 'aColor'),
      uMVP: gl.getUniformLocation(this.worldProg, 'uMVP'),
      uTex: gl.getUniformLocation(this.worldProg, 'uTex'),
      uNormalTex: gl.getUniformLocation(this.worldProg, 'uNormalTex'),
      uCamPos: gl.getUniformLocation(this.worldProg, 'uCamPos'),
      uCamDir: gl.getUniformLocation(this.worldProg, 'uCamDir'),
      uFlashPos: gl.getUniformLocation(this.worldProg, 'uFlashPos'),
      uFlashColor: gl.getUniformLocation(this.worldProg, 'uFlashColor'),
      uFlashIntensity: gl.getUniformLocation(this.worldProg, 'uFlashIntensity'),
      uOverdrive: gl.getUniformLocation(this.worldProg, 'uOverdrive'),
      uTime: gl.getUniformLocation(this.worldProg, 'uTime'),
      uBrightness: gl.getUniformLocation(this.worldProg, 'uBrightness'),
      uDirectToneMap: gl.getUniformLocation(this.worldProg, 'uDirectToneMap'),
      uMaterialMetal: gl.getUniformLocation(this.worldProg, 'uMaterialMetal'),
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
      uDirectToneMap: gl.getUniformLocation(this.modelProg, 'uDirectToneMap'),
      uAlpha: gl.getUniformLocation(this.modelProg, 'uAlpha'),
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
      uDirectToneMap: gl.getUniformLocation(this.spriteProg, 'uDirectToneMap'),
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
      uDirectToneMap: gl.getUniformLocation(this.weaponProg, 'uDirectToneMap'),
    };

    this.postLoc = {
      extract: {
        aPos: gl.getAttribLocation(this.bloomExtractProg, 'aPos'),
        uSceneTex: gl.getUniformLocation(this.bloomExtractProg, 'uSceneTex'),
        uThreshold: gl.getUniformLocation(this.bloomExtractProg, 'uThreshold'),
      },
      blur: {
        aPos: gl.getAttribLocation(this.blurProg, 'aPos'),
        uTex: gl.getUniformLocation(this.blurProg, 'uTex'),
        uDir: gl.getUniformLocation(this.blurProg, 'uDir'),
      },
      comp: {
        aPos: gl.getAttribLocation(this.postCompProg, 'aPos'),
        uSceneTex: gl.getUniformLocation(this.postCompProg, 'uSceneTex'),
        uBloomTex: gl.getUniformLocation(this.postCompProg, 'uBloomTex'),
        uTexelSize: gl.getUniformLocation(this.postCompProg, 'uTexelSize'),
        uTime: gl.getUniformLocation(this.postCompProg, 'uTime'),
        uBrightness: gl.getUniformLocation(this.postCompProg, 'uBrightness'),
        uBloomStrength: gl.getUniformLocation(this.postCompProg, 'uBloomStrength'),
        uSharpness: gl.getUniformLocation(this.postCompProg, 'uSharpness'),
        uChroma: gl.getUniformLocation(this.postCompProg, 'uChroma'),
      },
    };

    // Full-screen clip-space quad for HDR bloom & 1080p ACES post-FX composite
    this.postQuadVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.postQuadVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);

    // 1x1 flat normal+roughness fallback texture (0,0,1 normal, roughness=0.6)
    const fn = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, fn);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 255, 155]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.defaultNormalTex = fn;

    this.dynVbo = gl.createBuffer();
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  _createRenderTarget(width, height, withDepth = false) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

    let depthRb = null;
    if (withDepth) {
      depthRb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, depthRb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthRb);
    }

    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    if (!ok) {
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(tex);
      if (depthRb) gl.deleteRenderbuffer(depthRb);
      return null;
    }
    return { fbo, tex, depthRb, width, height };
  }

  _destroyPostFBOs() {
    if (!this.postFBOs) return;
    const gl = this.gl;
    for (const rt of [this.postFBOs.scene, this.postFBOs.bloomA, this.postFBOs.bloomB]) {
      if (!rt) continue;
      if (rt.fbo) gl.deleteFramebuffer(rt.fbo);
      if (rt.tex) gl.deleteTexture(rt.tex);
      if (rt.depthRb) gl.deleteRenderbuffer(rt.depthRb);
    }
    this.postFBOs = null;
    this.postFxReady = false;
  }

  _rebuildPostFBOs(width, height) {
    if (this.contextLost || this.gl.isContextLost()) return;
    this._destroyPostFBOs();
    if (this.qualityPreset === 'perf720') return;
    const bw = Math.max(64, Math.floor(width / 4));
    const bh = Math.max(64, Math.floor(height / 4));
    const scene = this._createRenderTarget(width, height, true);
    const bloomA = scene ? this._createRenderTarget(bw, bh, false) : null;
    const bloomB = bloomA ? this._createRenderTarget(bw, bh, false) : null;
    if (scene && bloomA && bloomB) {
      this.postFBOs = { scene, bloomA, bloomB };
      this.postFxReady = true;
    } else {
      this.postFBOs = { scene, bloomA, bloomB };
      this._destroyPostFBOs();
    }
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
    if (repeat && this.anisoExt && this.maxAniso > 1) {
      gl.texParameterf(gl.TEXTURE_2D, this.anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, this.maxAniso);
    }
    gl.generateMipmap(gl.TEXTURE_2D);
    // Immediately release temporary 2D canvas IOSurface memory on iOS Safari
    canvas.width = 0;
    canvas.height = 0;
    return tex;
  }

  _uploadTextures() {
    const raw = createArenaTextures();
    const repeatKeys = new Set(['wall', 'floor', 'ceiling', 'crate', 'pillar', 'platform', 'ramp', 'bloodFlow']);
    for (const [key, val] of Object.entries(raw)) {
      if (key === 'normalMaps' && val && typeof val === 'object') {
        for (const [nKey, nCanvas] of Object.entries(val)) {
          this.normalTextures[nKey] = this._uploadTextureCanvas(nCanvas, repeatKeys.has(nKey));
        }
        continue;
      }
      const repeat = repeatKeys.has(key);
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

    const pushTri = (texKey, p0, p1, p2, n0, n1, n2, uv0, uv1, uv2, col) => {
      if (!groups[texKey]) groups[texKey] = [];
      const g = groups[texKey];
      const pushV = (p, n, uv) => {
        g.push(p[0], p[1], p[2], n[0], n[1], n[2], uv[0], uv[1], col[0], col[1], col[2]);
      };
      pushV(p0, n0, uv0); pushV(p1, n1, uv1); pushV(p2, n2, uv2);
    };

    const hs = MAP_CONFIG.radius || MAP_CONFIG.halfSize;
    const ceilY = MAP_CONFIG.wallHeight || 8.4;

    if (MAP_CONFIG.circular) {
      // +15% Larger Circular Horror Facility Rotunda Floor (with exact stairwell cutout for Underground Trophy Vault), Ceiling & Smooth Curved Perimeter Bunker Wall
      const segs = MAP_CONFIG.perimeterSegments || 52;
      const floorTile = 3.0;
      const ceilTile = 3.8;
      const wallURepeat = Math.max(12, Math.round((2 * Math.PI * hs) * 0.28));
      const wallVRepeat = Math.max(1, Math.round(ceilY * 0.28));
      const floorCol = [0.78, 0.82, 0.86];
      const ceilCol = [0.64, 0.68, 0.74];
      const wallCol = [0.67, 0.69, 0.72];

      const tr = MAP_CONFIG.trophyRoom;
      const st = tr && tr.stairs;
      if (st) {
        // Build exact circular floor grid with razor-sharp rectangular cutout at [st.x0..st.x1] x [st.z0..st.z1]
        const buildAxisBreaks = (b0, b1) => {
          const vals = [-hs, hs, b0, b1];
          const step = 3.2;
          for (let v = -hs + step; v < hs - 0.5; v += step) {
            if (Math.abs(v - b0) > 0.35 && Math.abs(v - b1) > 0.35) vals.push(v);
          }
          vals.sort((a, b) => a - b);
          return vals;
        };
        const xs = buildAxisBreaks(st.x0, st.x1);
        const zs = buildAxisBreaks(st.z0, st.z1);
        const clampR = hs + 0.08;
        const snapToCircle = (px, pz) => {
          const d = Math.hypot(px, pz);
          if (d > clampR && d > 1e-6) {
            const k = clampR / d;
            return [px * k, 0, pz * k];
          }
          return [px, 0, pz];
        };
        for (let ix = 0; ix < xs.length - 1; ix++) {
          const x0 = xs[ix], x1 = xs[ix + 1];
          const xm = (x0 + x1) * 0.5;
          for (let iz = 0; iz < zs.length - 1; iz++) {
            const z0 = zs[iz], z1 = zs[iz + 1];
            const zm = (z0 + z1) * 0.5;
            // Skip exact stairwell opening!
            if (xm > st.x0 && xm < st.x1 && zm > st.z0 && zm < st.z1) continue;
            // Skip cells completely outside the circular arena
            const d00 = Math.hypot(x0, z0), d10 = Math.hypot(x1, z0);
            const d11 = Math.hypot(x1, z1), d01 = Math.hypot(x0, z1);
            if (d00 > clampR && d10 > clampR && d11 > clampR && d01 > clampR) continue;
            const p00 = snapToCircle(x0, z0);
            const p10 = snapToCircle(x1, z0);
            const p11 = snapToCircle(x1, z1);
            const p01 = snapToCircle(x0, z1);
            pushQuad(
              'floor',
              p01, p11, p10, p00,
              [0, 1, 0],
              [p01[0] / floorTile, p01[2] / floorTile],
              [p11[0] / floorTile, p11[2] / floorTile],
              [p10[0] / floorTile, p10[2] / floorTile],
              [p00[0] / floorTile, p00[2] / floorTile],
              floorCol
            );
          }
        }
      }

      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        const c0 = Math.cos(a0), s0 = Math.sin(a0);
        const c1 = Math.cos(a1), s1 = Math.sin(a1);
        const x0 = c0 * hs, z0 = s0 * hs;
        const x1 = c1 * hs, z1 = s1 * hs;

        // Circular floor wedge fallback when no stairwell cutout exists
        if (!st) {
          pushTri(
            'floor',
            [0, 0, 0], [x1, 0, z1], [x0, 0, z0],
            [0, 1, 0], [0, 1, 0], [0, 1, 0],
            [0, 0], [x1 / floorTile, z1 / floorTile], [x0 / floorTile, z0 / floorTile],
            floorCol
          );
        }

        // Circular ceiling wedge (-Y normal)
        pushTri(
          'ceiling',
          [0, ceilY, 0], [x0, ceilY, z0], [x1, ceilY, z1],
          [0, -1, 0], [0, -1, 0], [0, -1, 0],
          [0, 0], [x0 / ceilTile, z0 / ceilTile], [x1 / ceilTile, z1 / ceilTile],
          ceilCol
        );

        // Curved inward-facing circular perimeter bunker wall with smooth radial normals
        const n0 = [-c0, 0, -s0];
        const n1 = [-c1, 0, -s1];
        const u0 = (i / segs) * wallURepeat;
        const u1 = ((i + 1) / segs) * wallURepeat;
        pushTri(
          'wall',
          [x0, 0, z0], [x1, 0, z1], [x1, ceilY, z1],
          n0, n1, n1,
          [u0, wallVRepeat], [u1, wallVRepeat], [u1, 0],
          wallCol
        );
        pushTri(
          'wall',
          [x0, 0, z0], [x1, ceilY, z1], [x0, ceilY, z0],
          n0, n1, n0,
          [u0, wallVRepeat], [u1, 0], [u0, 0],
          wallCol
        );
      }

      // ===== UNDERGROUND ACCESSIBLE TROPHY VAULT FOR VANCE'S BOSS TROPHIES =====
      if (tr && tr.stairs && tr.chamber) {
        const s = tr.stairs;
        const c = tr.chamber;
        const vWallCol = [0.62, 0.56, 0.48];
        const vFloorCol = [0.72, 0.66, 0.54];
        const vCeilCol = [0.50, 0.48, 0.50];
        const trimGold = [0.92, 0.74, 0.34];
        const pedStone = [0.46, 0.44, 0.48];

        // 1. Smooth descending ramp surface + 12 carved stair treads from (yTop=0 at z0) down to (yBottom=-4.0 at z1)
        const dzStair = s.z1 - s.z0;
        const dyStair = s.yTop - s.yBottom;
        const nLen = Math.hypot(dyStair, dzStair);
        const stairN = [0, dzStair / nLen, -dyStair / nLen];
        pushQuad(
          'ramp',
          [s.x0, s.yBottom, s.z1], [s.x1, s.yBottom, s.z1], [s.x1, s.yTop, s.z0], [s.x0, s.yTop, s.z0],
          stairN,
          [0, 0], [1.4, 0], [1.4, 3.2], [0, 3.2],
          [0.74, 0.68, 0.56]
        );
        const numSteps = 12;
        for (let i = 0; i < numSteps; i++) {
          const t0 = i / numSteps;
          const t1 = (i + 1) / numSteps;
          const zA = s.z0 + t0 * dzStair;
          const zB = s.z0 + t1 * dzStair;
          const yStep = s.yTop - t1 * dyStair;
          const yPrev = s.yTop - t0 * dyStair;
          // Step tread (+Y)
          pushQuad('platform', [s.x0, yStep, zB], [s.x1, yStep, zB], [s.x1, yStep, zA], [s.x0, yStep, zA], [0, 1, 0], [0, 0], [1.2, 0], [1.2, 0.3], [0, 0.3], trimGold);
          // Step riser (-Z)
          pushQuad('wall', [s.x1, yStep, zA], [s.x0, yStep, zA], [s.x0, yPrev, zA], [s.x1, yPrev, zA], [0, 0, -1], [0, 0.25], [1.2, 0.25], [1.2, 0], [0, 0], [0.54, 0.50, 0.44]);
        }

        // 2. Stairwell shaft walls (West wall x=s.x0, East wall x=s.x1, South slab lip at z=s.z1)
        pushQuad('wall', [s.x0, c.floorY, s.z0], [s.x0, c.floorY, c.z0], [s.x0, 0, c.z0], [s.x0, 0, s.z0], [1, 0, 0], [0, 2], [2.4, 2], [2.4, 0], [0, 0], vWallCol);
        pushQuad('wall', [s.x1, c.floorY, c.z0], [s.x1, c.floorY, s.z0], [s.x1, 0, s.z0], [s.x1, 0, c.z0], [-1, 0, 0], [0, 2], [2.4, 2], [2.4, 0], [0, 0], vWallCol);
        // Slab lip thickness at South end of stairwell opening (y from c.ceilY up to 0)
        pushQuad('platform', [s.x0, c.ceilY, s.z1], [s.x1, c.ceilY, s.z1], [s.x1, 0, s.z1], [s.x0, 0, s.z1], [0, 0, -1], [0, 0.4], [1.4, 0.4], [1.4, 0], [0, 0], trimGold);

        // 3. Overhead Trophy Vault Entrance Archway on main arena floor at z=s.z0
        const pushBoxMini = (tex, bx0, bx1, by0, by1, bz0, bz1, col) => {
          pushQuad(tex, [bx0, by0, bz1], [bx1, by0, bz1], [bx1, by1, bz1], [bx0, by1, bz1], [0, 0, 1], [0, 1], [1, 1], [1, 0], [0, 0], col);
          pushQuad(tex, [bx1, by0, bz0], [bx0, by0, bz0], [bx0, by1, bz0], [bx1, by1, bz0], [0, 0, -1], [0, 1], [1, 1], [1, 0], [0, 0], col);
          pushQuad(tex, [bx0, by0, bz0], [bx0, by0, bz1], [bx0, by1, bz1], [bx0, by1, bz0], [-1, 0, 0], [0, 1], [1, 1], [1, 0], [0, 0], col);
          pushQuad(tex, [bx1, by0, bz1], [bx1, by0, bz0], [bx1, by1, bz0], [bx1, by1, bz1], [1, 0, 0], [0, 1], [1, 1], [1, 0], [0, 0], col);
          pushQuad(tex, [bx0, by1, bz1], [bx1, by1, bz1], [bx1, by1, bz0], [bx0, by1, bz0], [0, 1, 0], [0, 0], [1, 0], [1, 1], [0, 1], col);
          pushQuad(tex, [bx0, by0, bz0], [bx1, by0, bz0], [bx1, by0, bz1], [bx0, by0, bz1], [0, -1, 0], [0, 0], [1, 0], [1, 1], [0, 1], col);
        };
        pushBoxMini('pillar', s.x0 - 0.34, s.x0 - 0.04, 0, 2.85, s.z0 - 0.16, s.z0 + 0.16, trimGold);
        pushBoxMini('pillar', s.x1 + 0.04, s.x1 + 0.34, 0, 2.85, s.z0 - 0.16, s.z0 + 0.16, trimGold);
        pushBoxMini('platform', s.x0 - 0.34, s.x1 + 0.34, 2.55, 2.95, s.z0 - 0.22, s.z0 + 0.22, trimGold);

        // 4. Underground Trophy Vault Chamber floor, ceiling & 4 enclosing gallery walls
        const cw = c.x1 - c.x0;
        const cd = c.z1 - c.z0;
        const ch = c.ceilY - c.floorY;
        // Polished chamber floor (+Y)
        pushQuad('floor', [c.x0, c.floorY, c.z1], [c.x1, c.floorY, c.z1], [c.x1, c.floorY, c.z0], [c.x0, c.floorY, c.z0], [0, 1, 0], [0, 0], [cw / 2.2, 0], [cw / 2.2, cd / 2.2], [0, cd / 2.2], vFloorCol);
        // Vault ceiling (-Y) covering left section & rear section (keeps stairwell landing open!)
        pushQuad('ceiling', [c.x0, c.ceilY, c.z0], [c.x1, c.ceilY, c.z0], [c.x1, c.ceilY, c.z1], [c.x0, c.ceilY, c.z1], [0, -1, 0], [0, 0], [cw / 2.6, 0], [cw / 2.6, cd / 2.6], [0, cd / 2.6], vCeilCol);
        // South gallery wall (z = c.z1, faces -Z)
        pushQuad('wall', [c.x1, c.floorY, c.z1], [c.x0, c.floorY, c.z1], [c.x0, c.ceilY, c.z1], [c.x1, c.ceilY, c.z1], [0, 0, -1], [0, 1.5], [cw * 0.32, 1.5], [cw * 0.32, 0], [0, 0], vWallCol);
        // West gallery wall (x = c.x0, faces +X)
        pushQuad('wall', [c.x0, c.floorY, c.z0], [c.x0, c.floorY, c.z1], [c.x0, c.ceilY, c.z1], [c.x0, c.ceilY, c.z0], [1, 0, 0], [0, 1.5], [cd * 0.32, 1.5], [cd * 0.32, 0], [0, 0], vWallCol);
        // East gallery wall (x = c.x1, faces -X)
        pushQuad('wall', [c.x1, c.floorY, c.z1], [c.x1, c.floorY, c.z0], [c.x1, c.ceilY, c.z0], [c.x1, c.ceilY, c.z1], [-1, 0, 0], [0, 1.5], [cd * 0.32, 1.5], [cd * 0.32, 0], [0, 0], vWallCol);
        // North gallery wall (z = c.z0, spans c.x0 -> s.x0, leaving stairwell entry s.x0..s.x1 wide open!)
        const northWallW = Math.max(0.5, s.x0 - c.x0);
        pushQuad('wall', [c.x0, c.floorY, c.z0], [s.x0, c.floorY, c.z0], [s.x0, c.ceilY, c.z0], [c.x0, c.ceilY, c.z0], [0, 0, 1], [0, 1.5], [northWallW * 0.32, 1.5], [northWallW * 0.32, 0], [0, 0], vWallCol);
        // Subtle golden baseboard & crown gallery trim bars inside vault
        pushBoxMini('platform', c.x0 + 0.05, c.x1 - 0.05, c.ceilY - 0.14, c.ceilY, c.z1 - 0.14, c.z1 - 0.02, trimGold);
        pushBoxMini('platform', c.x0 + 0.05, s.x0, c.ceilY - 0.14, c.ceilY, c.z0 + 0.02, c.z0 + 0.14, trimGold);

        // 5. Build 8 Sculpted Boss Trophy Museum Pedestals inside Vance's Underground Trophy Vault
        for (const ped of tr.pedestals || []) {
          const isMaul = ped.bossId === 'maul_unending';
          const pw = isMaul ? 0.56 : 0.44;
          const baseH = isMaul ? 1.05 : 0.92;
          // Stepped dark obsidian base plinth
          pushBoxMini('pillar', ped.x - pw * 1.15, ped.x + pw * 1.15, ped.y, ped.y + 0.16, ped.z - pw * 1.15, ped.z + pw * 1.15, [0.34, 0.32, 0.38]);
          // Main column pedestal
          pushBoxMini('pillar', ped.x - pw, ped.x + pw, ped.y + 0.16, ped.y + baseH, ped.z - pw, ped.z + pw, pedStone);
          // Bronze-gold museum display cap plate
          pushBoxMini('platform', ped.x - pw * 1.12, ped.x + pw * 1.12, ped.y + baseH, ped.y + baseH + 0.10, ped.z - pw * 1.12, ped.z + pw * 1.12, trimGold);
        }
      }
    } else {
      // Fallback rectangular floor & ceiling
      pushQuad(
        'floor',
        [-hs, 0, -hs], [hs, 0, -hs], [hs, 0, hs], [-hs, 0, hs],
        [0, 1, 0],
        [0, 0], [16, 0], [16, 16], [0, 16],
        [0.78, 0.82, 0.86]
      );
      pushQuad(
        'ceiling',
        [-hs, ceilY, hs], [hs, ceilY, hs], [hs, ceilY, -hs], [-hs, ceilY, -hs],
        [0, -1, 0],
        [0, 0], [14, 0], [14, 14], [0, 14],
        [0.64, 0.68, 0.74]
      );
    }

    // Arena Solid Boxes
    for (const b of MAP_CONFIG.boxes) {
      if (b.collisionOnly) continue;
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
      // Underside (-Y) for overhead steel ceiling girders so they render solid from below
      if (y0 > 0.5) {
        pushQuad(topTex, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], [0, 0], [uW, 0], [uW, uD], [0, uD], c);
      }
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

    // High-Definition 3D Primitive Builders outputting [x,y,z, nx,ny,nz, r,g,b, partId] (10 floats/vert)
    const addEllipsoid = (arr, cx, cy, cz, rx, ry, rz, col, part = 0, segs = 12, rings = 9) => {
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

    // Rotated 3D box (pitch rx, yaw ry, roll rz) with exact transformed normals for angled armor, blades & facial planes!
    const addRotBox = (arr, cx, cy, cz, w, h, d, rx, ry, rz, col, part = 0) => {
      const cX = Math.cos(rx), sX = Math.sin(rx);
      const cY = Math.cos(ry), sY = Math.sin(ry);
      const cZ = Math.cos(rz), sZ = Math.sin(rz);
      const rot = (x, y, z) => {
        const x1 = x * cZ - y * sZ, y1 = x * sZ + y * cZ, z1 = z;
        const y2 = y1 * cX - z1 * sX, z2 = y1 * sX + z1 * cX, x2 = x1;
        return [x2 * cY + z2 * sY, y2, -x2 * sY + z2 * cY];
      };
      const hw = w * 0.5, hh = h * 0.5, hd = d * 0.5;
      const faces = [
        { p: [[-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd]], n: [0, 0, 1] },
        { p: [[hw, -hh, -hd], [-hw, -hh, -hd], [-hw, hh, -hd], [hw, hh, -hd]], n: [0, 0, -1] },
        { p: [[-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd], [-hw, hh, -hd]], n: [-1, 0, 0] },
        { p: [[hw, -hh, hd], [hw, -hh, -hd], [hw, hh, -hd], [hw, hh, hd]], n: [1, 0, 0] },
        { p: [[-hw, hh, hd], [hw, hh, hd], [hw, hh, -hd], [-hw, hh, -hd]], n: [0, 1, 0] },
        { p: [[-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd], [-hw, -hh, hd]], n: [0, -1, 0] },
      ];
      for (const f of faces) {
        const rn = rot(f.n[0], f.n[1], f.n[2]);
        const pts = f.p.map((v) => {
          const rv = rot(v[0], v[1], v[2]);
          return [cx + rv[0], cy + rv[1], cz + rv[2]];
        });
        const pv = (p) => arr.push(p[0], p[1], p[2], rn[0], rn[1], rn[2], col[0], col[1], col[2], part);
        pv(pts[0]); pv(pts[1]); pv(pts[2]);
        pv(pts[0]); pv(pts[2]); pv(pts[3]);
      }
    };

    // Connects 3D point A to point B with a volumetric capped 3D limb/horn/plate tube!
    const addLimb = (arr, x0, y0, z0, x1, y1, z1, r0, r1, col, part = 0, sides = 8) => {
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
      const pv = (p, n) => arr.push(p[0], p[1], p[2], n[0], n[1], n[2], col[0], col[1], col[2], part);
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
        pv(b0, n0); pv(b1, n1); pv(t1, n1);
        pv(b0, n0); pv(t1, n1); pv(t0, n0);
        if (r0 > 0.008) {
          pv([x0, y0, z0], [-ux, -uy, -uz]); pv(b1, [-ux, -uy, -uz]); pv(b0, [-ux, -uy, -uz]);
        }
        if (r1 > 0.008) {
          pv([x1, y1, z1], [ux, uy, uz]); pv(t0, [ux, uy, uz]); pv(t1, [ux, uy, uz]);
        }
      }
    };

    // 3D Torus / Ring for tactical collars, goggle rims, furnace rings, belts, halos & armor bands
    const addRing = (arr, cx, cy, cz, majorR, minorR, axis, col, part = 0, segs = 14, tubeSegs = 6) => {
      const toWorld = (u, v, w) => {
        if (axis === 'x') return [cx + w, cy + u, cz + v];
        if (axis === 'z') return [cx + u, cy + v, cz + w];
        return [cx + u, cy + w, cz + v]; // default 'y' (horizontal ring)
      };
      const toNorm = (u, v, w) => {
        if (axis === 'x') return [w, u, v];
        if (axis === 'z') return [u, v, w];
        return [u, w, v];
      };
      const pt = (th, ph) => {
        const ct = Math.cos(th), st = Math.sin(th);
        const cp = Math.cos(ph), sp = Math.sin(ph);
        const r = majorR + minorR * cp;
        const pos = toWorld(r * ct, r * st, minorR * sp);
        const n = toNorm(cp * ct, cp * st, sp);
        return [pos[0], pos[1], pos[2], n[0], n[1], n[2]];
      };
      const pv = (p) => arr.push(p[0], p[1], p[2], p[3], p[4], p[5], col[0], col[1], col[2], part);
      for (let i = 0; i < segs; i++) {
        const t0 = (i / segs) * Math.PI * 2;
        const t1 = ((i + 1) / segs) * Math.PI * 2;
        for (let j = 0; j < tubeSegs; j++) {
          const p0 = (j / tubeSegs) * Math.PI * 2;
          const p1 = ((j + 1) / tubeSegs) * Math.PI * 2;
          const a = pt(t0, p0), b = pt(t1, p0), c = pt(t1, p1), d = pt(t0, p1);
          pv(a); pv(b); pv(c);
          pv(a); pv(c); pv(d);
        }
      }
    };

    // Sculpted double-sided 3D tapered wing / fin / blade panel with crisp lighting normals
    const addTriPanel = (arr, p0, p1, p2, col, part = 0, thickness = 0.012) => {
      const e1x = p1[0] - p0[0], e1y = p1[1] - p0[1], e1z = p1[2] - p0[2];
      const e2x = p2[0] - p0[0], e2y = p2[1] - p0[1], e2z = p2[2] - p0[2];
      let nx = e1y * e2z - e1z * e2y;
      let ny = e1z * e2x - e1x * e2z;
      let nz = e1x * e2y - e1y * e2x;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      const off = thickness * 0.5;
      const f0 = [p0[0] + nx * off, p0[1] + ny * off, p0[2] + nz * off];
      const f1 = [p1[0] + nx * off, p1[1] + ny * off, p1[2] + nz * off];
      const f2 = [p2[0] + nx * off, p2[1] + ny * off, p2[2] + nz * off];
      const b0 = [p0[0] - nx * off, p0[1] - ny * off, p0[2] - nz * off];
      const b1 = [p1[0] - nx * off, p1[1] - ny * off, p1[2] - nz * off];
      const b2 = [p2[0] - nx * off, p2[1] - ny * off, p2[2] - nz * off];
      const pv = (p, n) => arr.push(p[0], p[1], p[2], n[0], n[1], n[2], col[0], col[1], col[2], part);
      pv(f0, [nx, ny, nz]); pv(f1, [nx, ny, nz]); pv(f2, [nx, ny, nz]);
      pv(b0, [-nx, -ny, -nz]); pv(b2, [-nx, -ny, -nz]); pv(b1, [-nx, -ny, -nz]);
    };

    const upload = (verts) => {
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
      return { vbo, count: verts.length / 10 };
    };

    // 1. SKITTERFIEND: Hyper-defined hunched xenomorph-stalker with layered carapace armor, exposed sternum/ribs, split fanged maw, inner jaw, 5 recessed eyes, razor scythes & barbed tail
    {
      const v = [];
      const flesh = [0.33, 0.21, 0.22];
      const tendon = [0.45, 0.14, 0.16];
      const darkChitin = [0.10, 0.10, 0.14];
      const ridgeChitin = [0.20, 0.21, 0.27];
      const bone = [0.84, 0.77, 0.62];
      const blood = [0.62, 0.03, 0.06];
      const darkMaw = [0.04, 0.01, 0.02];
      const eyeRed = [1.0, 0.09, 0.09];
      const eyeAmber = [1.0, 0.66, 0.10];

      // Sculpted lean pelvis + muscular abs + hunched rib-plated chest cavity + pulsing heart core
      addEllipsoid(v, 0, 0.40, -0.02, 0.13, 0.09, 0.11, darkChitin, 0, 10, 7);
      addEllipsoid(v, 0, 0.56, -0.02, 0.175, 0.22, 0.155, flesh, 0, 12, 9);
      addEllipsoid(v, 0, 0.54, 0.075, 0.125, 0.15, 0.095, blood, 0, 10, 7);
      addEllipsoid(v, 0, 0.55, 0.11, 0.055, 0.072, 0.052, [1.0, 0.10, 0.14], 4, 9, 7);
      // Sternum bone plate + 6 pairs of sculpted curved ribs framing the exposed chest cavity
      addLimb(v, 0, 0.68, 0.135, 0, 0.43, 0.135, 0.016, 0.012, bone, 0, 6);
      for (let i = 0; i < 6; i++) {
        const ry = 0.41 + i * 0.048;
        const flare = 0.155 + Math.sin((i / 5) * Math.PI) * 0.035;
        addLimb(v, -flare, ry, 0.01, -0.11, ry - 0.01, 0.13, 0.016, 0.013, bone, 0, 6);
        addLimb(v, -0.11, ry - 0.01, 0.13, -0.02, ry - 0.015, 0.165, 0.013, 0.008, bone, 0, 6);
        addLimb(v, flare, ry, 0.01, 0.11, ry - 0.01, 0.13, 0.016, 0.013, bone, 0, 6);
        addLimb(v, 0.11, ry - 0.01, 0.13, 0.02, ry - 0.015, 0.165, 0.013, 0.008, bone, 0, 6);
      }
      // Layered overlapping dorsal chitin plates + 7 jagged exposed spine spikes
      for (let i = 0; i < 4; i++) {
        const py = 0.46 + i * 0.078;
        addRotBox(v, 0, py, -0.135, 0.24 - i * 0.018, 0.055, 0.065, -0.32, 0, 0, ridgeChitin, 0);
      }
      for (let i = 0; i < 7; i++) {
        const sy = 0.36 + i * 0.068;
        const sz = -0.155 - Math.sin((i / 6) * Math.PI) * 0.045;
        addLimb(v, 0, sy, sz, 0, sy + 0.045, sz - 0.13, 0.024, 0.005, bone, 0, 6);
      }
      // Sculpted shoulder collarbones & neck tendons
      addLimb(v, -0.17, 0.69, 0.02, 0, 0.72, 0.09, 0.028, 0.022, ridgeChitin, 0, 6);
      addLimb(v, 0.17, 0.69, 0.02, 0, 0.72, 0.09, 0.028, 0.022, ridgeChitin, 0, 6);
      addLimb(v, -0.045, 0.71, 0.04, -0.03, 0.80, 0.08, 0.018, 0.014, tendon, 0, 6);
      addLimb(v, 0.045, 0.71, 0.04, 0.03, 0.80, 0.08, 0.018, 0.014, tendon, 0, 6);

      // Elongated sculpted xenomorph skull with ribbed cranial dome, brow ridges, cheekbones, split mandibles & inner jaw
      addEllipsoid(v, 0, 0.855, 0.01, 0.128, 0.135, 0.255, darkChitin, 3, 12, 9);
      addEllipsoid(v, 0, 0.895, -0.165, 0.088, 0.082, 0.20, ridgeChitin, 3, 10, 8);
      // Cranial dorsal fin-ribs along dome
      for (let i = 0; i < 4; i++) {
        addRotBox(v, 0, 0.96 - i * 0.012, 0.06 - i * 0.095, 0.028, 0.032, 0.068, -0.25, 0, 0, bone, 3);
      }
      // Heavy angled brow ridges & sculpted cheekbones framing the eyes
      addRotBox(v, -0.065, 0.885, 0.205, 0.072, 0.022, 0.048, 0.12, 0.25, -0.22, ridgeChitin, 3);
      addRotBox(v, 0.065, 0.885, 0.205, 0.072, 0.022, 0.048, 0.12, -0.25, 0.22, ridgeChitin, 3);
      addEllipsoid(v, 0, 0.745, 0.165, 0.105, 0.072, 0.125, darkMaw, 3, 9, 7);
      // Protruding barbed inner pharyngeal jaw + tendon tongue
      addLimb(v, 0, 0.745, 0.14, 0, 0.715, 0.34, 0.024, 0.012, blood, 3, 7);
      addEllipsoid(v, 0, 0.715, 0.345, 0.026, 0.022, 0.032, darkChitin, 3, 6, 5);
      addLimb(v, -0.014, 0.725, 0.36, -0.012, 0.695, 0.38, 0.007, 0.002, bone, 3, 5);
      addLimb(v, 0.014, 0.725, 0.36, 0.012, 0.695, 0.38, 0.007, 0.002, bone, 3, 5);
      // Articulated split lower mandibles with outer chitin guards
      addLimb(v, -0.088, 0.76, 0.11, -0.118, 0.655, 0.275, 0.028, 0.014, ridgeChitin, 3, 7);
      addLimb(v, 0.088, 0.76, 0.11, 0.118, 0.655, 0.275, 0.028, 0.014, ridgeChitin, 3, 7);
      addLimb(v, -0.095, 0.72, 0.16, -0.105, 0.67, 0.26, 0.016, 0.010, tendon, 3, 6);
      addLimb(v, 0.095, 0.72, 0.16, 0.105, 0.67, 0.26, 0.016, 0.010, tendon, 3, 6);
      // Upper & lower curved fangs
      for (const fx of [-0.082, -0.048, -0.016, 0.016, 0.048, 0.082]) {
        addLimb(v, fx, 0.798, 0.245, fx * 0.92, 0.732, 0.28, 0.012, 0.0025, bone, 3, 5);
        addLimb(v, fx * 0.88, 0.675, 0.235, fx * 0.82, 0.742, 0.268, 0.011, 0.0025, bone, 3, 5);
      }
      // 5 piercing asymmetric predatory eyes
      addEllipsoid(v, -0.078, 0.855, 0.228, 0.032, 0.021, 0.022, eyeRed, 4, 8, 6);
      addEllipsoid(v, 0.078, 0.855, 0.228, 0.032, 0.021, 0.022, eyeRed, 4, 8, 6);
      addEllipsoid(v, -0.042, 0.895, 0.218, 0.021, 0.017, 0.018, eyeAmber, 4, 7, 5);
      addEllipsoid(v, 0.042, 0.895, 0.218, 0.021, 0.017, 0.018, eyeAmber, 4, 7, 5);
      addEllipsoid(v, 0, 0.932, 0.198, 0.023, 0.021, 0.020, eyeRed, 4, 7, 5);

      // Digitigrade stalker legs with thigh plates, knee spurs, shin tendons & 3-toed talons
      for (const s of [-1, 1]) {
        const p = s < 0 ? 1 : 2;
        addEllipsoid(v, s * 0.13, 0.40, 0.0, 0.056, 0.062, 0.060, ridgeChitin, p, 8, 6);
        addLimb(v, s * 0.13, 0.40, 0.0, s * 0.255, 0.24, -0.105, 0.055, 0.038, darkChitin, p, 8);
        addEllipsoid(v, s * 0.255, 0.24, -0.105, 0.040, 0.042, 0.042, ridgeChitin, p, 7, 5);
        addLimb(v, s * 0.255, 0.24, -0.105, s * 0.28, 0.29, -0.19, 0.022, 0.005, bone, p, 6); // hock spur
        addLimb(v, s * 0.255, 0.24, -0.105, s * 0.18, 0.02, 0.05, 0.038, 0.024, flesh, p, 8);
        // 3 clawed talons per foot
        addLimb(v, s * 0.18, 0.025, 0.05, s * 0.18, 0.0, 0.145, 0.018, 0.004, bone, p, 5);
        addLimb(v, s * 0.18, 0.025, 0.05, s * 0.23, 0.0, 0.12, 0.015, 0.004, bone, p, 5);
        addLimb(v, s * 0.18, 0.025, 0.05, s * 0.13, 0.0, 0.12, 0.015, 0.004, bone, p, 5);
      }

      // Articulated shoulder plates + muscular upper arms + elbow spurs + serrated blood-soaked mantis scythe blades!
      for (const s of [-1, 1]) {
        const p = s < 0 ? 1 : 2;
        addEllipsoid(v, s * 0.175, 0.675, 0.015, 0.062, 0.058, 0.062, ridgeChitin, p, 8, 6);
        addLimb(v, s * 0.18, 0.675, 0.015, s * 0.26, 0.77, -0.05, 0.026, 0.006, bone, p, 6); // shoulder spike
        addLimb(v, s * 0.17, 0.665, 0.02, s * 0.39, 0.60, 0.20, 0.048, 0.032, flesh, p, 8);
        addEllipsoid(v, s * 0.39, 0.60, 0.20, 0.038, 0.038, 0.038, darkChitin, p, 7, 5);
        addLimb(v, s * 0.39, 0.60, 0.20, s * 0.45, 0.66, 0.12, 0.022, 0.005, bone, p, 5); // elbow spur
        // Primary razor bone-scythe blade + bloody inner cutting edge
        addLimb(v, s * 0.39, 0.60, 0.20, s * 0.20, 0.45, 0.54, 0.035, 0.007, bone, p, 7);
        addTriPanel(v, [s * 0.38, 0.59, 0.22], [s * 0.29, 0.48, 0.38], [s * 0.18, 0.43, 0.56], blood, p, 0.012);
        addLimb(v, s * 0.31, 0.53, 0.34, s * 0.24, 0.43, 0.48, 0.016, 0.004, blood, p, 5);
      }

      // Multi-segment armored whipping xenomorph tail with serrated spear-tip
      addLimb(v, 0, 0.38, -0.11, 0.06, 0.30, -0.32, 0.044, 0.030, darkChitin, 0, 7);
      addLimb(v, 0.06, 0.30, -0.32, 0.02, 0.38, -0.52, 0.030, 0.018, ridgeChitin, 0, 7);
      addLimb(v, 0.02, 0.38, -0.52, -0.05, 0.52, -0.68, 0.018, 0.004, blood, 0, 6);
      addTriPanel(v, [0.02, 0.38, -0.52], [-0.02, 0.48, -0.62], [-0.07, 0.55, -0.71], bone, 0, 0.012);
      this.entityMeshes.skitter = upload(v);
    }

    // 2. GORE-MAULER: Hyper-detailed bloated meat-hulk with scarred muscle folds, torn open abdominal maw, festering boils, concentric lamprey fangs & serrated bone cleavers
    {
      const v = [];
      const flesh = [0.43, 0.14, 0.15];
      const scarFlesh = [0.54, 0.22, 0.21];
      const dark = [0.16, 0.07, 0.09];
      const gore = [0.64, 0.025, 0.05];
      const bone = [0.85, 0.78, 0.64];
      const pustule = [0.98, 0.76, 0.12];

      // Sculpted massive torso + pectoral slabs + torn open bloody gut maw + dangling organs + broken jagged ribs
      addEllipsoid(v, 0, 0.53, -0.01, 0.345, 0.295, 0.27, flesh, 0, 14, 10);
      addEllipsoid(v, -0.14, 0.64, 0.13, 0.14, 0.11, 0.12, scarFlesh, 0, 10, 7); // left pec
      addEllipsoid(v, 0.14, 0.64, 0.13, 0.14, 0.11, 0.12, scarFlesh, 0, 10, 7);  // right pec
      addEllipsoid(v, 0, 0.48, 0.17, 0.20, 0.175, 0.125, gore, 0, 10, 8);
      addEllipsoid(v, 0, 0.49, 0.23, 0.085, 0.08, 0.06, [0.96, 0.12, 0.10], 4, 8, 6); // exposed throbbing organ
      // Jagged broken chest & stomach rib teeth framing torn gut
      for (let i = -3; i <= 3; i++) {
        const bx = i * 0.056;
        addLimb(v, bx, 0.38, 0.24, bx * 0.75, 0.47, 0.32, 0.018, 0.004, bone, 0, 6);
        addLimb(v, bx, 0.59, 0.24, bx * 0.75, 0.51, 0.32, 0.018, 0.004, bone, 0, 6);
      }
      // Hunched armored bone-collar hump + 7 massive curved dorsal bone spikes + collared glowing boils
      addEllipsoid(v, 0, 0.72, -0.09, 0.31, 0.18, 0.23, dark, 0, 12, 8);
      for (let i = -3; i <= 3; i++) {
        const h = 1.02 - Math.abs(i) * 0.045;
        addLimb(v, i * 0.09, 0.78, -0.08, i * 0.14, h, -0.25, 0.038, 0.007, bone, 0, 7);
      }
      for (const [px, py, pz, pr, pc] of [
        [-0.25, 0.69, 0.09, 0.068, pustule],
        [0.27, 0.63, 0.11, 0.058, [1.0, 0.38, 0.08]],
        [-0.19, 0.79, -0.18, 0.062, pustule],
        [0.16, 0.77, -0.19, 0.052, [1.0, 0.55, 0.10]],
        [-0.28, 0.48, 0.06, 0.048, pustule],
      ]) {
        addEllipsoid(v, px, py, pz, pr * 1.18, pr * 1.12, pr * 0.9, dark, 0, 7, 5);
        addEllipsoid(v, px * 1.03, py + 0.005, pz * 1.04, pr, pr * 0.88, pr * 0.88, pc, 4, 8, 6);
      }

      // Heavy sunken armored skull with brow horn-ridges, circular lamprey maw & double tooth rings!
      addEllipsoid(v, 0, 0.80, 0.16, 0.185, 0.165, 0.19, dark, 3, 12, 9);
      addRotBox(v, 0, 0.895, 0.26, 0.26, 0.042, 0.075, 0.22, 0, 0, bone, 3); // heavy bone brow crest
      addRing(v, 0, 0.74, 0.31, 0.105, 0.026, 'z', scarFlesh, 3, 12, 6); // swollen lip ring
      addEllipsoid(v, 0, 0.74, 0.295, 0.105, 0.092, 0.065, [0.04, 0.01, 0.015], 3, 9, 7);
      // Concentric ring of 10 curved lamprey teeth
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * Math.PI * 2;
        const tx = Math.cos(ang) * 0.10, ty = 0.74 + Math.sin(ang) * 0.088;
        addLimb(v, tx, ty, 0.325, tx * 0.52, 0.74 + Math.sin(ang) * 0.046, 0.375, 0.015, 0.003, bone, 3, 5);
      }
      // 4 blazing asymmetric sunken eyes
      addEllipsoid(v, -0.082, 0.855, 0.315, 0.036, 0.025, 0.024, [1.0, 0.44, 0.06], 4, 7, 5);
      addEllipsoid(v, 0.082, 0.845, 0.315, 0.030, 0.034, 0.024, [1.0, 0.12, 0.08], 4, 7, 5);
      addEllipsoid(v, 0.022, 0.898, 0.305, 0.023, 0.020, 0.020, [1.0, 0.78, 0.12], 4, 6, 5);
      addEllipsoid(v, -0.035, 0.902, 0.302, 0.018, 0.018, 0.018, [1.0, 0.22, 0.08], 4, 6, 5);

      // Heavy armored stomping legs with bone knee-guards & cloven claws
      for (const s of [-1, 1]) {
        const p = s < 0 ? 1 : 2;
        addLimb(v, s * 0.20, 0.36, 0, s * 0.23, 0.17, 0.02, 0.135, 0.115, flesh, p, 8);
        addEllipsoid(v, s * 0.23, 0.18, 0.09, 0.075, 0.065, 0.055, bone, p, 7, 5); // bone kneecap
        addLimb(v, s * 0.23, 0.17, 0.02, s * 0.22, 0.0, 0.04, 0.115, 0.10, dark, p, 8);
        addLimb(v, s * 0.18, 0.03, 0.10, s * 0.17, 0.0, 0.21, 0.032, 0.008, bone, p, 5);
        addLimb(v, s * 0.26, 0.03, 0.10, s * 0.28, 0.0, 0.21, 0.032, 0.008, bone, p, 5);
      }

      // Colossal mutated shoulder pauldrons & serrated bone-cleaver arms with meat hooks!
      for (const s of [-1, 1]) {
        const p = s < 0 ? 1 : 2;
        addEllipsoid(v, s * 0.34, 0.67, 0.02, 0.13, 0.12, 0.12, scarFlesh, p, 9, 7);
        addLimb(v, s * 0.34, 0.74, 0.0, s * 0.46, 0.88, -0.06, 0.042, 0.008, bone, p, 6);
        addLimb(v, s * 0.33, 0.64, 0.04, s * 0.49, 0.34, 0.26, 0.118, 0.092, flesh, p, 8);
        addLimb(v, s * 0.49, 0.34, 0.26, s * 0.56, 0.42, 0.18, 0.038, 0.008, bone, p, 6); // elbow spike
        // Massive serrated bone cleaver fused to forearm + dripping gore edge
        addLimb(v, s * 0.49, 0.34, 0.26, s * 0.44, 0.16, 0.60, 0.075, 0.012, bone, p, 8);
        addTriPanel(v, [s * 0.48, 0.34, 0.28], [s * 0.47, 0.14, 0.45], [s * 0.42, 0.15, 0.62], gore, p, 0.022);
        addLimb(v, s * 0.47, 0.26, 0.42, s * 0.37, 0.13, 0.60, 0.030, 0.006, gore, p, 6);
      }
      this.entityMeshes.mauler = upload(v);
    }

    // 3. BILE-SPITTER: Floating necrotic acid wraith with cathedral skeletal ribcage, veined pulsing bile heart, horned screaming skull & 8 barbed sucker-tentacles
    {
      const v = [];
      const skin = [0.22, 0.29, 0.20];
      const dark = [0.09, 0.14, 0.10];
      const sac = [0.46, 1.0, 0.14];
      const sacHot = [0.76, 1.0, 0.28];
      const bone = [0.80, 0.82, 0.66];

      // Multi-lobed pulsing radioactive acid heart-sac + glowing nodes + curved dorsal spine
      addEllipsoid(v, 0, 0.56, -0.02, 0.21, 0.215, 0.215, sac, 4, 12, 9);
      addEllipsoid(v, -0.12, 0.52, 0.09, 0.085, 0.085, 0.08, sacHot, 4, 8, 6);
      addEllipsoid(v, 0.12, 0.52, 0.09, 0.085, 0.085, 0.08, sacHot, 4, 8, 6);
      addRing(v, 0, 0.69, -0.01, 0.175, 0.024, 'y', bone, 0, 12, 6); // upper collarbone ring
      // 8 sculpted two-segment skeletal ribs cradling the acid core
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        addLimb(v, ca * 0.14, 0.72, sa * 0.14, ca * 0.27, 0.56, sa * 0.27, 0.020, 0.014, bone, 0, 6);
        addLimb(v, ca * 0.27, 0.56, sa * 0.27, ca * 0.16, 0.39, sa * 0.16, 0.014, 0.008, bone, 0, 6);
      }
      // Sculpted shoulder bone fins
      addLimb(v, -0.18, 0.70, -0.04, -0.34, 0.84, -0.14, 0.032, 0.006, bone, 0, 6);
      addLimb(v, 0.18, 0.70, -0.04, 0.34, 0.84, -0.14, 0.032, 0.006, bone, 0, 6);

      // Elongated screaming wraith skull with cheekbones, recessed eye sockets, unhinged acid jaw & 7-spine bone crown
      addEllipsoid(v, 0, 0.85, 0.04, 0.145, 0.175, 0.165, skin, 3, 12, 9);
      addRotBox(v, -0.10, 0.83, 0.12, 0.055, 0.032, 0.08, 0.15, 0.35, -0.2, bone, 3); // cheekbone L
      addRotBox(v, 0.10, 0.83, 0.12, 0.055, 0.032, 0.08, 0.15, -0.35, 0.2, bone, 3);  // cheekbone R
      addEllipsoid(v, 0, 0.72, 0.145, 0.095, 0.10, 0.085, [0.03, 0.10, 0.02], 3, 9, 7);
      addEllipsoid(v, 0, 0.71, 0.178, 0.055, 0.058, 0.052, sacHot, 4, 8, 6);
      // Hinged skeletal lower jaw struts + sharp acid fangs
      addLimb(v, -0.095, 0.78, 0.11, -0.075, 0.62, 0.20, 0.018, 0.012, bone, 3, 6);
      addLimb(v, 0.095, 0.78, 0.11, 0.075, 0.62, 0.20, 0.018, 0.012, bone, 3, 6);
      addLimb(v, -0.075, 0.62, 0.20, 0.075, 0.62, 0.20, 0.014, 0.014, bone, 3, 6);
      for (const fx of [-0.062, -0.031, 0.0, 0.031, 0.062]) {
        addLimb(v, fx, 0.785, 0.195, fx, 0.73, 0.218, 0.010, 0.0025, bone, 3, 5);
        addLimb(v, fx * 0.85, 0.635, 0.205, fx * 0.85, 0.685, 0.215, 0.009, 0.0025, bone, 3, 5);
      }
      // 4 glowing venomous eyes
      addEllipsoid(v, -0.064, 0.875, 0.188, 0.033, 0.026, 0.024, [0.80, 1.0, 0.16], 4, 7, 5);
      addEllipsoid(v, 0.064, 0.875, 0.188, 0.033, 0.026, 0.024, [0.80, 1.0, 0.16], 4, 7, 5);
      addEllipsoid(v, -0.034, 0.925, 0.175, 0.021, 0.018, 0.018, [1.0, 0.96, 0.22], 4, 6, 5);
      addEllipsoid(v, 0.034, 0.925, 0.175, 0.021, 0.018, 0.018, [1.0, 0.96, 0.22], 4, 6, 5);
      // 7-spine radial bone crown halo
      for (let i = -3; i <= 3; i++) {
        addLimb(v, i * 0.055, 0.89, -0.05, i * 0.135, 1.09 - Math.abs(i) * 0.025, -0.18, 0.020, 0.004, bone, 3, 6);
      }
      // 8 triple-segmented writhing hanging tentacles with glowing acid sucker nodes & barbed bone tips
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const tx = ca * 0.17, tz = sa * 0.17;
        const mx = ca * 0.27, mz = sa * 0.27;
        const lx = ca * 0.22, lz = sa * 0.22;
        const part = i % 2 === 0 ? 1 : 2;
        addLimb(v, tx, 0.41, tz, mx, 0.25, mz, 0.040, 0.026, dark, part, 7);
        addEllipsoid(v, mx, 0.25, mz, 0.028, 0.022, 0.028, sac, 4, 6, 4);
        addLimb(v, mx, 0.25, mz, lx, 0.09, lz, 0.026, 0.014, skin, part, 7);
        addLimb(v, lx, 0.09, lz, ca * 0.16, 0.0, sa * 0.16, 0.014, 0.004, bone, part, 6);
      }
      this.entityMeshes.spitter = upload(v);
    }

    // 4. BOSS 1 (Wave 10): APEX XENO-TYRANT — Ultra-detailed towering 4-armed abyssal furnace demon-lord!
    {
      const v = [];
      const armor = [0.13, 0.06, 0.08];
      const plate = [0.24, 0.11, 0.14];
      const flesh = [0.46, 0.09, 0.11];
      const bone = [0.88, 0.80, 0.64];
      const core = [1.0, 0.36, 0.04];
      const coreHot = [1.0, 0.82, 0.22];
      const blood = [0.68, 0.025, 0.05];

      // Sculpted armored pelvis + abdominal armor slabs + towering demonic rib-plated torso
      addEllipsoid(v, 0, 0.38, 0.0, 0.21, 0.11, 0.17, armor, 0, 12, 8);
      for (let i = 0; i < 3; i++) {
        addRotBox(v, 0, 0.39 + i * 0.055, 0.15 - i * 0.008, 0.24 - i * 0.02, 0.044, 0.075, -0.15, 0, 0, plate, 0);
      }
      addEllipsoid(v, 0, 0.59, -0.02, 0.32, 0.27, 0.25, armor, 0, 14, 11);
      // Heavy layered pectoral armor slabs flanking the furnace chest-maw
      addRotBox(v, -0.22, 0.68, 0.14, 0.18, 0.16, 0.11, 0.12, 0.32, -0.15, plate, 0);
      addRotBox(v, 0.22, 0.68, 0.14, 0.18, 0.16, 0.11, 0.12, -0.32, 0.15, plate, 0);
      // Multi-layered ROARING HELLFIRE FURNACE CHEST-MAW (dark rim + orange magma ring + white-hot core + 14 curved bone teeth!)
      addRing(v, 0, 0.58, 0.19, 0.165, 0.032, 'z', plate, 0, 14, 6);
      addEllipsoid(v, 0, 0.58, 0.185, 0.155, 0.145, 0.095, core, 4, 12, 9);
      addEllipsoid(v, 0, 0.58, 0.225, 0.088, 0.082, 0.055, coreHot, 4, 9, 7);
      for (let i = -3; i <= 3; i++) {
        addLimb(v, i * 0.046, 0.70, 0.22, i * 0.036, 0.60, 0.285, 0.016, 0.003, bone, 0, 6);
        addLimb(v, i * 0.046, 0.46, 0.22, i * 0.036, 0.55, 0.285, 0.016, 0.003, bone, 0, 6);
      }
      // Sculpted dorsal spine ridge + 8 curved bone dorsal spikes down the back
      for (let i = 0; i < 8; i++) {
        const sy = 0.38 + i * 0.062;
        const sz = -0.23 - Math.sin((i / 7) * Math.PI) * 0.05;
        addRotBox(v, 0, sy, sz + 0.03, 0.14, 0.045, 0.06, -0.25, 0, 0, plate, 0);
        addLimb(v, 0, sy, sz, 0, sy + 0.07, sz - 0.19, 0.032, 0.006, bone, 0, 6);
      }
      // Multi-plate spiked siege shoulder pauldrons + glowing shoulder magma vents!
      for (const s of [-1, 1]) {
        addRotBox(v, s * 0.32, 0.77, 0.0, 0.20, 0.15, 0.24, 0, 0, s * -0.35, plate, 0);
        addRotBox(v, s * 0.38, 0.72, 0.0, 0.14, 0.10, 0.20, 0, 0, s * -0.55, armor, 0);
        addLimb(v, s * 0.28, 0.80, 0.0, s * 0.52, 1.00, -0.06, 0.056, 0.010, bone, 0, 8);
        addLimb(v, s * 0.35, 0.77, -0.08, s * 0.54, 0.90, -0.20, 0.034, 0.007, bone, 0, 6);
        addEllipsoid(v, s * 0.27, 0.78, 0.10, 0.040, 0.032, 0.035, core, 4, 7, 5);
      }

      // Intricately sculpted horned abyssal demon skull + armored crest + 3-segment sweeping curved horns + 6 blazing eyes + fanged jaw
      addEllipsoid(v, 0, 0.88, 0.06, 0.175, 0.155, 0.215, armor, 3, 14, 10);
      addRotBox(v, 0, 0.96, 0.02, 0.15, 0.065, 0.28, -0.20, 0, 0, plate, 3); // central cranial crest
      addRotBox(v, 0, 0.91, 0.21, 0.24, 0.042, 0.085, 0.25, 0, 0, plate, 3); // heavy armored brow ridge
      addEllipsoid(v, 0, 0.765, 0.205, 0.12, 0.075, 0.115, [0.04, 0.01, 0.01], 3, 10, 7);
      addEllipsoid(v, 0, 0.765, 0.22, 0.062, 0.042, 0.05, core, 4, 7, 5); // burning furnace throat
      // Hinged split lower demon jaw + 10 curved fangs
      addLimb(v, -0.11, 0.79, 0.14, -0.10, 0.69, 0.29, 0.032, 0.018, plate, 3, 7);
      addLimb(v, 0.11, 0.79, 0.14, 0.10, 0.69, 0.29, 0.032, 0.018, plate, 3, 7);
      addLimb(v, -0.10, 0.69, 0.29, 0.10, 0.69, 0.29, 0.020, 0.020, plate, 3, 7);
      for (const fx of [-0.084, -0.048, -0.016, 0.016, 0.048, 0.084]) {
        addLimb(v, fx, 0.815, 0.265, fx * 0.92, 0.745, 0.295, 0.014, 0.0025, bone, 3, 5);
        addLimb(v, fx * 0.85, 0.70, 0.28, fx * 0.82, 0.76, 0.295, 0.012, 0.0025, bone, 3, 5);
      }
      // Colossal 3-segment sweeping curved demon horns + secondary temple horns
      for (const s of [-1, 1]) {
        addLimb(v, s * 0.11, 0.94, 0.02, s * 0.27, 1.04, -0.06, 0.056, 0.038, plate, 3, 8);
        addLimb(v, s * 0.27, 1.04, -0.06, s * 0.37, 1.16, 0.02, 0.038, 0.022, bone, 3, 8);
        addLimb(v, s * 0.37, 1.16, 0.02, s * 0.33, 1.30, 0.16, 0.022, 0.006, bone, 3, 7);
        // Secondary lower brow horns
        addLimb(v, s * 0.14, 0.87, 0.06, s * 0.26, 0.92, 0.16, 0.024, 0.006, bone, 3, 6);
      }
      // 6 blazing predatory eyes
      for (const [ex, ey, ez, rx, ry, col] of [
        [-0.088, 0.88, 0.235, 0.036, 0.024, [1.0, 0.78, 0.10]],
        [0.088, 0.88, 0.235, 0.036, 0.024, [1.0, 0.78, 0.10]],
        [-0.044, 0.92, 0.235, 0.024, 0.018, [1.0, 0.16, 0.08]],
        [0.044, 0.92, 0.235, 0.024, 0.018, [1.0, 0.16, 0.08]],
        [-0.120, 0.91, 0.20, 0.022, 0.018, [1.0, 0.14, 0.08]],
        [0.120, 0.91, 0.20, 0.022, 0.018, [1.0, 0.14, 0.08]],
      ]) {
        addEllipsoid(v, ex, ey, ez, rx, ry, ry, col, 4, 7, 5);
      }

      // Armored digitigrade titan legs with thigh plates, spiked knee guards & 3-clawed war hooves
      for (const s of [-1, 1]) {
        const p = s < 0 ? 1 : 2;
        addLimb(v, s * 0.18, 0.36, 0.0, s * 0.24, 0.19, -0.05, 0.108, 0.088, armor, p, 9);
        addRotBox(v, s * 0.23, 0.22, 0.05, 0.11, 0.11, 0.075, -0.25, 0, 0, plate, p);
        addLimb(v, s * 0.23, 0.22, 0.08, s * 0.24, 0.27, 0.17, 0.028, 0.006, bone, p, 6); // knee spike
        addLimb(v, s * 0.24, 0.19, -0.05, s * 0.20, 0.02, 0.04, 0.088, 0.074, plate, p, 9);
        addLimb(v, s * 0.20, 0.03, 0.06, s * 0.20, 0.0, 0.20, 0.032, 0.007, bone, p, 6);
        addLimb(v, s * 0.15, 0.03, 0.06, s * 0.13, 0.0, 0.18, 0.024, 0.006, bone, p, 5);
        addLimb(v, s * 0.25, 0.03, 0.06, s * 0.28, 0.0, 0.18, 0.024, 0.006, bone, p, 5);
      }

      // 4 MASSIVE articulated double-jointed demon arms with elbow spurs & sculpted double-edged bone/magma scythes!
      for (const s of [-1, 1]) {
        const p = s < 0 ? 1 : 2;
        // Upper pair: muscular flesh arms -> armored bracers -> colossal serrated bone scythes
        addEllipsoid(v, s * 0.30, 0.72, 0.02, 0.085, 0.082, 0.082, flesh, p, 8, 6);
        addLimb(v, s * 0.30, 0.71, 0.02, s * 0.55, 0.84, 0.16, 0.074, 0.050, flesh, p, 8);
        addEllipsoid(v, s * 0.55, 0.84, 0.16, 0.054, 0.054, 0.054, plate, p, 7, 5);
        addLimb(v, s * 0.55, 0.84, 0.16, s * 0.64, 0.94, 0.06, 0.028, 0.006, bone, p, 6);
        addLimb(v, s * 0.55, 0.84, 0.16, s * 0.41, 0.71, 0.56, 0.048, 0.009, bone, p, 8);
        addTriPanel(v, [s * 0.54, 0.83, 0.18], [s * 0.46, 0.66, 0.40], [s * 0.39, 0.69, 0.58], blood, p, 0.018);

        // Lower pair: obsidian armored arms -> blazing magma-rimmed curved war blades!
        addEllipsoid(v, s * 0.27, 0.52, 0.02, 0.074, 0.072, 0.072, armor, p, 8, 6);
        addLimb(v, s * 0.27, 0.52, 0.02, s * 0.52, 0.40, 0.24, 0.066, 0.044, armor, p, 8);
        addEllipsoid(v, s * 0.52, 0.40, 0.24, 0.048, 0.048, 0.048, plate, p, 7, 5);
        addLimb(v, s * 0.52, 0.40, 0.24, s * 0.34, 0.26, 0.60, 0.042, 0.008, blood, p, 8);
        addTriPanel(v, [s * 0.50, 0.39, 0.26], [s * 0.42, 0.22, 0.44], [s * 0.32, 0.24, 0.62], core, p, 0.016);
      }

      // 5-segment armored whipping scorpion-demon tail ending in a blazing barbed harpoon blade!
      addLimb(v, 0, 0.35, -0.18, 0.06, 0.26, -0.38, 0.068, 0.048, armor, 0, 8);
      addLimb(v, 0.06, 0.26, -0.38, 0.09, 0.26, -0.58, 0.048, 0.034, plate, 0, 8);
      addLimb(v, 0.09, 0.26, -0.58, 0.02, 0.40, -0.76, 0.034, 0.022, armor, 0, 7);
      addLimb(v, 0.02, 0.40, -0.76, -0.06, 0.58, -0.84, 0.022, 0.006, bone, 0, 7);
      addTriPanel(v, [0.02, 0.40, -0.76], [-0.02, 0.52, -0.82], [-0.08, 0.62, -0.86], core, 0, 0.016);
      this.entityMeshes.tyrant = upload(v);
    }

    // 4B. MOTHER OF NOTHING (Round 10 Solo Boss): Single-headed 9 ft tall slender skinny upright pale worm with NO legs,
    // eerie pale ringed skin, hollow dark eye sockets, venomous throat, and a terrifying ear-to-ear distinct SMILE when lunging!
    {
      const buildMotherOfNothing = (isLunging) => {
        const v = [];
        const pale = [0.90, 0.88, 0.84];
        const paleHi = [0.96, 0.95, 0.92];
        const paleRing = [0.73, 0.70, 0.67];
        const vein = [0.58, 0.56, 0.66];
        const socket = [0.03, 0.02, 0.04];
        const pupil = [0.88, 0.94, 0.90];
        const mawDark = [0.02, 0.008, 0.014];
        const gum = [0.46, 0.06, 0.11];
        const tooth = [0.97, 0.96, 0.90];
        const poison = [0.46, 0.98, 0.14];

        // Tapered legless worm tail coiled flat on the ground behind her base (NO legs!)
        const tailPts = [
          [0.0, 0.025, 0.01, 0.062],
          [-0.035, 0.022, -0.07, 0.056],
          [-0.062, 0.020, -0.15, 0.048],
          [-0.025, 0.018, -0.23, 0.038],
          [0.045, 0.015, -0.27, 0.028],
          [0.095, 0.012, -0.24, 0.018],
          [0.115, 0.009, -0.18, 0.009],
        ];
        for (let i = 0; i < tailPts.length - 1; i++) {
          const a = tailPts[i];
          const b = tailPts[i + 1];
          addLimb(v, a[0], a[1], a[2], b[0], b[1], b[2], a[3], b[3], i % 2 === 0 ? pale : paleRing, 0, 10);
        }

        // Tall, slender, skinny upright worm spine (16 segmented rings rising from ground to 9 ft)
        const lungeLean = isLunging ? 0.10 : 0.0;
        const spinePts = [];
        const segCount = 16;
        for (let i = 0; i <= segCount; i++) {
          const u = i / segCount; // 0 (floor) -> 1 (top of neck at y=0.84)
          const sy = 0.025 + u * 0.815;
          // Subtle eerie serpentine S-sway while standing upright
          const sx = Math.sin(u * Math.PI * 2.15) * (0.032 * (1 - u * 0.45));
          const sz = Math.sin(u * Math.PI * 1.35) * 0.042 + u * u * lungeLean;
          // Slender skinny worm profile: narrow waist, slightly thicker lower trunk, thin eerie neck
          const r = 0.064 - u * 0.024 + Math.sin(u * Math.PI) * 0.008;
          spinePts.push([sx, sy, sz, r]);
        }
        for (let i = 0; i < segCount; i++) {
          const p0 = spinePts[i];
          const p1 = spinePts[i + 1];
          const part = i >= 12 ? 3 : 0;
          addLimb(v, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p0[3], p1[3], pale, part, 11);
          // Pale segmented worm ring crease & translucent subcutaneous rib-like band
          if (i % 2 === 1 && i < 14) {
            addEllipsoid(v, p0[0], p0[1], p0[2], p0[3] * 1.09, 0.013, p0[3] * 1.09, paleRing, part, 10, 6);
          }
          // Subtle pale-violet dorsal vein ridge along the spine
          if (i >= 2 && i <= 13) {
            addLimb(v, p0[0], p0[1], p0[2] - p0[3] * 0.88, p1[0], p1[1], p1[2] - p1[3] * 0.88, 0.008, 0.007, vein, part, 6);
          }
          // Faint venomous throat gland pulse under the upper neck
          if (i === 13) {
            addEllipsoid(v, p0[0], p0[1], p0[2] + p0[3] * 0.85, 0.024, 0.030, 0.020, isLunging ? poison : [0.76, 0.84, 0.72], 3, 8, 6);
          }
        }

        // SINGLE HEAD perched atop the upright slender pale worm body
        const top = spinePts[segCount];
        const hx = top[0];
        const hy = top[1] + 0.072;
        const hz = top[2] + (isLunging ? 0.045 : 0.018);

        // Elongated pale hairless cranium & gaunt cheeks
        addEllipsoid(v, hx, hy + 0.012, hz, 0.064, 0.084, 0.074, paleHi, 3, 14, 10);
        addEllipsoid(v, hx, hy - 0.034, hz + 0.014, 0.052, 0.050, 0.058, pale, 3, 12, 8);
        // Subtle sunken temples & pale ridge crest
        addEllipsoid(v, hx, hy + 0.068, hz - 0.012, 0.044, 0.034, 0.052, paleRing, 3, 10, 6);

        // Two deeply sunken hollow dark eye sockets with tiny cold pale pinprick eyes
        for (const s of [-1, 1]) {
          addEllipsoid(v, hx + s * 0.028, hy + 0.024, hz + 0.056, 0.016, 0.018, 0.014, socket, 3, 8, 6);
          addEllipsoid(v, hx + s * 0.028, hy + 0.024, hz + 0.067, 0.0045, 0.0045, 0.0045, pupil, 4, 6, 4);
        }

        if (isLunging) {
          // DISTINCT WIDE GROTESQUE SMILE WHEN LUNGING!
          // Pitch-black crescent grin stretching ear-to-ear and curving sharply up toward the cheeks
          const smilePts = 9;
          for (let i = 0; i < smilePts; i++) {
            const t = (i / (smilePts - 1)) * 2 - 1; // -1..+1
            const mx = hx + t * 0.064;
            const curveUp = t * t * 0.042;
            const my = hy - 0.036 + curveUp;
            const mz = hz + 0.064 - t * t * 0.024;
            const openH = 0.020 * (1 - t * t * 0.45);
            // Dark gaping smiling maw
            addEllipsoid(v, mx, my, mz, 0.013, openH, 0.014, mawDark, 3, 7, 5);
            // Bruised crimson stretched smile lips (top & bottom border)
            addEllipsoid(v, mx, my + openH * 0.92, mz + 0.004, 0.012, 0.0045, 0.008, gum, 3, 6, 4);
            addEllipsoid(v, mx, my - openH * 0.92, mz + 0.004, 0.012, 0.0045, 0.008, gum, 3, 6, 4);
            // Gleaming ivory smile teeth along both upper and lower smile arc
            addLimb(v, mx, my + openH * 0.85, mz + 0.008, mx, my + openH * 0.15, mz + 0.011, 0.0042, 0.0012, tooth, 4, 5);
            addLimb(v, mx, my - openH * 0.85, mz + 0.008, mx, my - openH * 0.15, mz + 0.011, 0.0040, 0.0012, tooth, 4, 5);
          }
          // Glowing toxic green poison oozing from the smiling mouth corners and throat
          addEllipsoid(v, hx, hy - 0.038, hz + 0.062, 0.020, 0.012, 0.012, poison, 4, 7, 5);
          addEllipsoid(v, hx - 0.056, hy - 0.002, hz + 0.044, 0.009, 0.012, 0.009, poison, 4, 6, 4);
          addEllipsoid(v, hx + 0.056, hy - 0.002, hz + 0.044, 0.009, 0.012, 0.009, poison, 4, 6, 4);
        } else {
          // Closed uncanny thin pale mouth slit with a subtle unsettling upturn & poison drip
          const slitPts = 7;
          for (let i = 0; i < slitPts; i++) {
            const t = (i / (slitPts - 1)) * 2 - 1;
            const mx = hx + t * 0.044;
            const my = hy - 0.032 + t * t * 0.014;
            const mz = hz + 0.062 - t * t * 0.015;
            addEllipsoid(v, mx, my, mz, 0.009, 0.0038, 0.007, mawDark, 3, 6, 4);
          }
          // Subtle poison bead glistening at the center of the mouth
          addEllipsoid(v, hx, hy - 0.039, hz + 0.064, 0.007, 0.010, 0.007, poison, 4, 6, 4);
        }

        return upload(v);
      };

      this.entityMeshes.mother_of_nothing = buildMotherOfNothing(false);
      this.entityMeshes.mother_of_nothing_lunge = buildMotherOfNothing(true);
    }

    // 5. XENO-MITE (crawling): Hyper-detailed 8-legged facehugger arachnid with segmented chitin carapace, veined pulsing venom sac, 6 recessed crimson eyes, pedipalps & serrated pincers
    {
      const v = [];
      const shell = [0.14, 0.15, 0.20];
      const plate = [0.24, 0.26, 0.33];
      const venom = [0.48, 1.0, 0.14];
      const legCol = [0.09, 0.10, 0.14];
      const bone = [0.86, 0.78, 0.62];
      const blood = [0.68, 0.03, 0.06];

      // Sculpted armored cephalothorax + 4 overlapping beveled dorsal chitin plates
      addEllipsoid(v, 0, 0.41, 0.08, 0.35, 0.21, 0.42, shell, 0, 12, 9);
      for (let i = 0; i < 4; i++) {
        const pz = -0.14 + i * 0.15;
        addRotBox(v, 0, 0.57 - Math.abs(i - 1.5) * 0.018, pz, 0.46 - Math.abs(i - 1.5) * 0.06, 0.055, 0.12, 0.18, 0, 0, plate, 0);
        addLimb(v, 0, 0.59, pz, 0, 0.76, pz - 0.11, 0.030, 0.006, bone, 0, 6);
      }
      // Bulbous glowing venom abdomen caged in curved obsidian rib bands + twin barbed spinnerets
      addEllipsoid(v, 0, 0.65, -0.34, 0.30, 0.25, 0.36, venom, 4, 12, 9);
      for (const rz of [-0.18, -0.34, -0.50]) {
        addRing(v, 0, 0.65, rz, 0.27 - Math.abs(rz + 0.34) * 0.32, 0.022, 'z', plate, 0, 12, 5);
      }
      addLimb(v, -0.10, 0.64, -0.64, -0.18, 0.72, -0.84, 0.028, 0.006, bone, 0, 6);
      addLimb(v, 0.10, 0.64, -0.64, 0.18, 0.72, -0.84, 0.028, 0.006, bone, 0, 6);

      // Sculpted armored brow shield + 6 glowing crimson spider eyes + snapping double-jointed serrated mandibles + pedipalps!
      addRotBox(v, 0, 0.52, 0.42, 0.38, 0.05, 0.12, 0.25, 0, 0, plate, 3);
      for (const [ex, ey, ez, rx, ry, col] of [
        [-0.13, 0.455, 0.45, 0.056, 0.046, [1.0, 0.08, 0.08]],
        [0.13, 0.455, 0.45, 0.056, 0.046, [1.0, 0.08, 0.08]],
        [-0.05, 0.495, 0.47, 0.038, 0.034, [1.0, 0.28, 0.08]],
        [0.05, 0.495, 0.47, 0.038, 0.034, [1.0, 0.28, 0.08]],
        [-0.21, 0.425, 0.39, 0.034, 0.030, [1.0, 0.08, 0.08]],
        [0.21, 0.425, 0.39, 0.034, 0.030, [1.0, 0.08, 0.08]],
      ]) {
        addEllipsoid(v, ex, ey, ez, rx, ry, ry, col, 4, 7, 5);
      }
      for (const s of [-1, 1]) {
        // Serrated bloody pincers + inner fang tooth + pedipalp feeler
        addLimb(v, s * 0.20, 0.33, 0.38, s * 0.29, 0.29, 0.60, 0.050, 0.030, bone, 3, 7);
        addLimb(v, s * 0.29, 0.29, 0.60, s * 0.08, 0.20, 0.80, 0.030, 0.006, blood, 3, 7);
        addLimb(v, s * 0.22, 0.25, 0.66, s * 0.12, 0.24, 0.69, 0.015, 0.004, bone, 3, 5);
        addLimb(v, s * 0.28, 0.39, 0.36, s * 0.40, 0.42, 0.56, 0.022, 0.012, plate, 3, 6);
        addLimb(v, s * 0.40, 0.42, 0.56, s * 0.36, 0.26, 0.68, 0.012, 0.004, bone, 3, 5);
      }
      // 8 triple-segmented high-arched arachnid legs with knee joints & dorsal leg spikes!
      for (const zOff of [-0.26, -0.08, 0.10, 0.28]) {
        const reach = 0.72 + (zOff > 0 ? 0.10 : 0);
        for (const s of [-1, 1]) {
          const p = s < 0 ? 1 : 2;
          addEllipsoid(v, s * 0.29, 0.40, zOff, 0.052, 0.048, 0.048, plate, p, 6, 5);
          addLimb(v, s * 0.29, 0.40, zOff, s * reach, 0.60, zOff + 0.04, 0.046, 0.030, legCol, p, 7);
          addEllipsoid(v, s * reach, 0.60, zOff + 0.04, 0.038, 0.038, 0.038, plate, p, 6, 5);
          addLimb(v, s * reach, 0.60, zOff + 0.04, s * (reach + 0.06), 0.72, zOff + 0.02, 0.018, 0.004, bone, p, 5);
          addLimb(v, s * reach, 0.60, zOff + 0.04, s * (reach + 0.10), 0.26, zOff + 0.08, 0.030, 0.018, shell, p, 7);
          addLimb(v, s * (reach + 0.10), 0.26, zOff + 0.08, s * (reach + 0.16), 0.0, zOff + 0.12, 0.018, 0.006, bone, p, 6);
        }
      }
      this.entityMeshes.crawler = upload(v);
    }

    // 5B. FLESHEATER SPIDER (crawler swarm spawned with Boss 2 Broodmother): Raw-flesh blood-drenched 8-legged predatory spider with glowing eyes & bone fangs!
    {
      const v = [];
      const flesh = [0.56, 0.12, 0.14];
      const darkFlesh = [0.28, 0.05, 0.07];
      const gore = [0.85, 0.04, 0.08];
      const bone = [0.90, 0.82, 0.68];
      const legCol = [0.16, 0.04, 0.06];

      // Fleshy segmented cephalothorax + bloated arterial-red flesh abdomen
      addEllipsoid(v, 0, 0.40, 0.10, 0.32, 0.19, 0.38, flesh, 0, 9, 7);
      addEllipsoid(v, 0, 0.62, -0.32, 0.31, 0.25, 0.37, gore, 4, 9, 7);
      addRotBox(v, 0, 0.54, 0.08, 0.40, 0.05, 0.28, 0.14, 0, 0, darkFlesh, 0);
      // 6 glowing blood-amber spider eyes + serrated bloody bone fangs
      for (const [ex, ey, ez, er] of [
        [-0.12, 0.46, 0.44, 0.050], [0.12, 0.46, 0.44, 0.050],
        [-0.045, 0.49, 0.46, 0.036], [0.045, 0.49, 0.46, 0.036],
        [-0.19, 0.42, 0.38, 0.030], [0.19, 0.42, 0.38, 0.030],
      ]) {
        addEllipsoid(v, ex, ey, ez, er, er * 0.9, er * 0.9, [1.0, 0.26, 0.06], 4, 6, 4);
      }
      for (const s of [-1, 1]) {
        addLimb(v, s * 0.18, 0.33, 0.38, s * 0.27, 0.28, 0.60, 0.046, 0.026, bone, 3, 5);
        addLimb(v, s * 0.27, 0.28, 0.60, s * 0.07, 0.19, 0.78, 0.026, 0.006, gore, 3, 5);
      }
      // 8 arched razor-tipped spider legs
      for (const zOff of [-0.24, -0.07, 0.10, 0.27]) {
        const reach = 0.74 + (zOff > 0 ? 0.10 : 0);
        for (const s of [-1, 1]) {
          const p = s < 0 ? 1 : 2;
          addLimb(v, s * 0.27, 0.39, zOff, s * reach, 0.62, zOff + 0.04, 0.042, 0.026, legCol, p, 5);
          addLimb(v, s * reach, 0.62, zOff + 0.04, s * (reach + 0.10), 0.25, zOff + 0.08, 0.026, 0.014, darkFlesh, p, 5);
          addLimb(v, s * (reach + 0.10), 0.25, zOff + 0.08, s * (reach + 0.16), 0.0, zOff + 0.12, 0.015, 0.005, bone, p, 5);
        }
      }
      this.entityMeshes.flesheater_spider = upload(v);
    }

    // 5C. DEFORMED BUG (spawns in pairs after Round 7+ with +15% HP): Grotesque asymmetric mutant horror beetle with bloated pustule sac, lopsided compound eyes, uneven gnarled scythe-legs & crooked serrated claw!
    {
      const v = [];
      const husk = [0.22, 0.16, 0.14];
      const bruised = [0.36, 0.10, 0.22];
      const pustule = [0.86, 0.96, 0.12];
      const tumorPink = [0.92, 0.18, 0.48];
      const bone = [0.88, 0.80, 0.62];
      const legCol = [0.11, 0.08, 0.10];
      const gore = [0.74, 0.04, 0.10];

      // Twisted, hunched asymmetric thorax + jagged cracked carapace plates
      addEllipsoid(v, 0.04, 0.44, 0.06, 0.36, 0.24, 0.44, husk, 0, 10, 8);
      addRotBox(v, -0.06, 0.60, 0.02, 0.42, 0.07, 0.28, 0.22, 0.16, -0.24, bruised, 0);
      addRotBox(v, 0.12, 0.56, -0.14, 0.34, 0.06, 0.24, -0.14, -0.22, 0.28, husk, 0);

      // Oversized deformed bloated pustule sac bulging off the left flank + toxic glowing blisters along crooked spine
      addEllipsoid(v, -0.26, 0.68, -0.24, 0.34, 0.30, 0.40, pustule, 4, 10, 8);
      addEllipsoid(v, 0.20, 0.60, -0.34, 0.22, 0.20, 0.28, tumorPink, 4, 8, 6);
      addEllipsoid(v, 0.14, 0.74, -0.06, 0.14, 0.13, 0.15, pustule, 4, 7, 5);
      addEllipsoid(v, -0.14, 0.72, 0.18, 0.11, 0.10, 0.12, tumorPink, 4, 7, 5);
      // Crooked jagged bone ribs bursting asymmetrically out of the right carapace
      addLimb(v, 0.18, 0.56, -0.18, 0.44, 0.88, -0.28, 0.036, 0.007, bone, 0, 6);
      addLimb(v, 0.14, 0.60, 0.04, 0.38, 0.92, 0.00, 0.032, 0.006, bone, 0, 6);
      addLimb(v, -0.08, 0.62, -0.44, -0.28, 0.90, -0.66, 0.034, 0.006, bone, 0, 6);

      // Lopsided mutant head with 1 huge bulging sickly eye + 3 tiny clustered eyes + mismatched pincers (1 huge crooked claw, 1 stunted twitching mandible)
      addEllipsoid(v, -0.05, 0.44, 0.44, 0.24, 0.19, 0.22, bruised, 3, 8, 6);
      addEllipsoid(v, -0.15, 0.50, 0.56, 0.082, 0.072, 0.068, [1.0, 0.94, 0.10], 4, 7, 5); // Huge deformed left eye
      addEllipsoid(v, 0.10, 0.46, 0.56, 0.034, 0.032, 0.032, [1.0, 0.18, 0.42], 4, 6, 4);  // Clustered tiny right eyes
      addEllipsoid(v, 0.16, 0.51, 0.52, 0.028, 0.028, 0.028, [1.0, 0.94, 0.10], 4, 6, 4);
      addEllipsoid(v, 0.06, 0.53, 0.54, 0.025, 0.025, 0.025, [1.0, 0.18, 0.42], 4, 6, 4);
      // Giant crooked right pincer claw
      addLimb(v, 0.16, 0.34, 0.46, 0.36, 0.32, 0.72, 0.064, 0.036, bone, 3, 6);
      addLimb(v, 0.36, 0.32, 0.72, 0.06, 0.22, 0.94, 0.036, 0.008, gore, 3, 6);
      // Stunted twisted left mandible
      addLimb(v, -0.22, 0.36, 0.44, -0.32, 0.28, 0.62, 0.034, 0.012, gore, 3, 5);

      // Asymmetric grotesque gnarled legs (uneven reach & heights + 1 raised scythe-leg)
      const leftLegs = [
        { z: -0.26, reach: 0.78, kneeY: 0.68, part: 1 },
        { z: -0.04, reach: 0.64, kneeY: 0.52, part: 1 },
        { z: 0.20, reach: 0.88, kneeY: 0.82, part: 1 }, // Elongated deformed scythe-leg
      ];
      const rightLegs = [
        { z: -0.30, reach: 0.70, kneeY: 0.58, part: 2 },
        { z: -0.10, reach: 0.86, kneeY: 0.74, part: 2 },
        { z: 0.12, reach: 0.60, kneeY: 0.46, part: 2 },  // Stunted leg
        { z: 0.30, reach: 0.82, kneeY: 0.66, part: 2 },
      ];
      for (const leg of leftLegs) {
        addLimb(v, -0.28, 0.40, leg.z, -leg.reach, leg.kneeY, leg.z + 0.05, 0.050, 0.030, legCol, leg.part, 6);
        addLimb(v, -leg.reach, leg.kneeY, leg.z + 0.05, -(leg.reach + 0.12), 0.24, leg.z + 0.10, 0.030, 0.016, bruised, leg.part, 6);
        addLimb(v, -(leg.reach + 0.12), 0.24, leg.z + 0.10, -(leg.reach + 0.18), 0.0, leg.z + 0.14, 0.018, 0.006, bone, leg.part, 5);
      }
      for (const leg of rightLegs) {
        addLimb(v, 0.28, 0.40, leg.z, leg.reach, leg.kneeY, leg.z + 0.04, 0.048, 0.028, legCol, leg.part, 6);
        addLimb(v, leg.reach, leg.kneeY, leg.z + 0.04, leg.reach + 0.10, 0.24, leg.z + 0.09, 0.028, 0.015, husk, leg.part, 6);
        addLimb(v, leg.reach + 0.10, 0.24, leg.z + 0.09, leg.reach + 0.16, 0.0, leg.z + 0.12, 0.016, 0.006, bone, leg.part, 5);
      }
      this.entityMeshes.deformed_bug = upload(v);
    }

    // 6. PLASMA WASP (flying): Hyper-detailed swooping bio-hornet with banded segmented abdomen, plasma core vents, faceted eyes, antennae, serrated mandibles & veined aerodynamic wings!
    {
      const v = [];
      const body = [0.14, 0.12, 0.18];
      const armor = [0.24, 0.21, 0.29];
      const stripe = [0.96, 0.56, 0.10];
      const wingMem = [0.54, 0.90, 0.98];
      const wingSpar = [0.18, 0.22, 0.28];
      const plasma = [0.12, 0.98, 1.0];
      const bone = [0.86, 0.78, 0.62];

      // Armored hornet thorax with dorsal ridge plates + glowing lateral plasma vents
      addEllipsoid(v, 0, 0.56, 0.08, 0.22, 0.20, 0.28, body, 0, 12, 9);
      addRotBox(v, 0, 0.72, 0.06, 0.24, 0.06, 0.34, -0.15, 0, 0, armor, 0);
      addEllipsoid(v, -0.20, 0.58, 0.06, 0.036, 0.048, 0.09, plasma, 4, 6, 5);
      addEllipsoid(v, 0.20, 0.58, 0.06, 0.036, 0.048, 0.09, plasma, 4, 6, 5);

      // Segmented yellow-amber & obsidian banded hornet abdomen (5 crisp overlapping rings!)
      for (let i = 0; i < 5; i++) {
        const t = i / 4;
        const az = -0.14 - t * 0.36;
        const ay = 0.44 - t * 0.16;
        const rad = 0.185 - Math.abs(t - 0.35) * 0.11;
        const col = i % 2 === 0 ? stripe : body;
        addEllipsoid(v, 0, ay, az, rad, rad * 0.92, 0.095, col, 0, 10, 7);
        if (i % 2 === 1) {
          addRing(v, 0, ay, az, rad * 0.95, 0.015, 'z', plasma, 4, 10, 4);
        }
      }
      // Barbed glowing plasma harpoon stinger
      addLimb(v, 0, 0.26, -0.50, 0, 0.05, -0.92, 0.062, 0.006, plasma, 4, 8);
      addLimb(v, -0.04, 0.16, -0.68, -0.11, 0.20, -0.60, 0.016, 0.004, bone, 0, 5);
      addLimb(v, 0.04, 0.16, -0.68, 0.11, 0.20, -0.60, 0.016, 0.004, bone, 0, 5);

      // Angular armored hornet skull + faceted compound eyes + ocelli + swept antennae + serrated mandibles!
      addEllipsoid(v, 0, 0.64, 0.37, 0.175, 0.175, 0.175, body, 3, 12, 9);
      addRotBox(v, 0, 0.74, 0.42, 0.22, 0.045, 0.14, 0.24, 0, 0, armor, 3);
      addEllipsoid(v, -0.11, 0.67, 0.49, 0.066, 0.064, 0.046, [1.0, 0.20, 0.08], 4, 8, 6);
      addEllipsoid(v, 0.11, 0.67, 0.49, 0.066, 0.064, 0.046, [1.0, 0.20, 0.08], 4, 8, 6);
      addEllipsoid(v, 0, 0.745, 0.49, 0.032, 0.028, 0.028, [1.0, 0.88, 0.14], 4, 6, 5);
      // Articulated swept insect antennae
      for (const s of [-1, 1]) {
        addLimb(v, s * 0.06, 0.76, 0.46, s * 0.16, 0.90, 0.56, 0.016, 0.010, armor, 3, 5);
        addLimb(v, s * 0.16, 0.90, 0.56, s * 0.26, 0.84, 0.68, 0.010, 0.004, stripe, 3, 5);
        // Snapping serrated pincers
        addLimb(v, s * 0.10, 0.54, 0.44, s * 0.12, 0.46, 0.56, 0.030, 0.018, armor, 3, 6);
        addLimb(v, s * 0.12, 0.46, 0.56, s * 0.03, 0.39, 0.66, 0.018, 0.005, bone, 3, 6);
      }
      // 4 dangling articulated predator talons
      for (const s of [-1, 1]) {
        addLimb(v, s * 0.14, 0.43, 0.18, s * 0.24, 0.26, 0.28, 0.030, 0.018, armor, 0, 6);
        addLimb(v, s * 0.24, 0.26, 0.28, s * 0.19, 0.10, 0.42, 0.018, 0.005, bone, 0, 6);
        addLimb(v, s * 0.14, 0.40, -0.02, s * 0.26, 0.22, 0.04, 0.026, 0.015, body, 0, 6);
        addLimb(v, s * 0.26, 0.22, 0.04, s * 0.22, 0.08, 0.18, 0.015, 0.005, bone, 0, 6);
      }
      // 4 sculpted veined aerodynamic tapered bio-wings with dark chitin spars!
      for (const s of [-1, 1]) {
        const p = s < 0 ? 1 : 2;
        // Forewing leading spar + tapered membrane panels
        addLimb(v, s * 0.14, 0.68, 0.12, s * 1.12, 0.78, 0.08, 0.024, 0.008, wingSpar, p, 6);
        addLimb(v, s * 0.16, 0.67, 0.08, s * 0.82, 0.70, -0.14, 0.014, 0.005, wingSpar, p, 5);
        addTriPanel(v, [s * 0.14, 0.68, 0.12], [s * 1.12, 0.78, 0.08], [s * 0.84, 0.70, -0.15], wingMem, p, 0.014);
        addTriPanel(v, [s * 0.14, 0.68, 0.12], [s * 0.84, 0.70, -0.15], [s * 0.16, 0.66, -0.08], wingMem, p, 0.014);
        // Hindwing spar + tapered membrane
        addLimb(v, s * 0.14, 0.62, -0.08, s * 0.84, 0.66, -0.24, 0.018, 0.006, wingSpar, p, 5);
        addTriPanel(v, [s * 0.14, 0.62, -0.08], [s * 0.84, 0.66, -0.24], [s * 0.56, 0.60, -0.38], wingMem, p, 0.012);
        addTriPanel(v, [s * 0.14, 0.62, -0.08], [s * 0.56, 0.60, -0.38], [s * 0.14, 0.58, -0.24], wingMem, p, 0.012);
      }
      this.entityMeshes.wasp = upload(v);
    }

    // 7. HUMAN TACTICAL MARINE (detailed multiplayer teammate with plate carrier, FAST helmet, cyan visor & 3D carbine)
    {
      const v = [];
      const armor = [0.24, 0.29, 0.34];
      const plate = [0.34, 0.30, 0.23];
      const dark = [0.13, 0.15, 0.18];
      const fde = [0.46, 0.39, 0.29];
      addBox(v, 0, 0.58, 0, 0.32, 0.35, 0.20, armor, 0);
      addBox(v, 0, 0.60, 0.01, 0.28, 0.26, 0.23, plate, 0);
      addBox(v, -0.07, 0.54, 0.13, 0.055, 0.09, 0.04, fde, 0);
      addBox(v, 0.0, 0.54, 0.13, 0.055, 0.09, 0.04, fde, 0);
      addBox(v, 0.07, 0.54, 0.13, 0.055, 0.09, 0.04, fde, 0);
      addBox(v, 0, 0.62, -0.14, 0.22, 0.24, 0.10, dark, 0);
      addEllipsoid(v, 0, 0.88, 0, 0.135, 0.14, 0.145, armor, 3, 12, 9);
      addBox(v, 0, 0.89, 0.115, 0.18, 0.068, 0.06, [0.16, 0.90, 1.0], 4);
      addBox(v, 0, 0.95, 0.12, 0.048, 0.042, 0.03, dark, 3);
      addLimb(v, -0.10, 0.40, 0, -0.11, 0.0, 0, 0.075, 0.065, dark, 1, 8);
      addLimb(v, 0.10, 0.40, 0, 0.11, 0.0, 0, 0.075, 0.065, dark, 2, 8);
      addBox(v, -0.105, 0.22, 0.065, 0.08, 0.08, 0.04, dark, 1);
      addBox(v, 0.105, 0.22, 0.065, 0.08, 0.08, 0.04, dark, 2);
      addLimb(v, -0.22, 0.68, 0, -0.16, 0.52, 0.22, 0.058, 0.046, armor, 1, 8);
      addLimb(v, 0.22, 0.68, 0, 0.12, 0.52, 0.18, 0.058, 0.046, armor, 2, 8);
      // Teammate 3D tactical carbine
      addBox(v, 0.04, 0.54, 0.24, 0.055, 0.075, 0.26, dark, 0);
      addBox(v, 0.04, 0.55, 0.44, 0.046, 0.052, 0.20, fde, 0);
      addLimb(v, 0.04, 0.55, 0.52, 0.04, 0.55, 0.72, 0.014, 0.014, dark, 0, 7);
      addBox(v, 0.04, 0.44, 0.28, 0.036, 0.13, 0.06, fde, 0);
      addBox(v, 0.04, 0.61, 0.24, 0.042, 0.048, 0.08, dark, 0);
      addBox(v, 0.04, 0.52, 0.08, 0.045, 0.085, 0.14, dark, 0);
      this.entityMeshes.human_marine = upload(v);
    }

    // 7B. SPARK — Massive, Intense, Intimidating Black Labrador Dog in a Pressurized Combat Astronaut Space Suit!
    {
      const v = [];
      const labBlack = [0.042, 0.045, 0.054];     // Glossy jet-black Labrador coat
      const labSheen = [0.10, 0.11, 0.13];        // Subtle muscle highlight on black fur
      const suitWhite = [0.88, 0.90, 0.94];       // Pressurized NASA-white spacesuit torso & limbs
      const suitGrey = [0.36, 0.39, 0.44];        // Ribbed pressure-suit joints & under-armor
      const suitArmor = [0.16, 0.18, 0.22];       // Tactical charcoal chest/shoulder armor plates
      const nasaOrange = [1.0, 0.38, 0.06];       // Mission-orange astronaut suit trim
      const goldTrim = [0.92, 0.72, 0.22];        // Gold-anodized astronaut helmet ring & clasps
      const fangWhite = [0.96, 0.94, 0.88];       // Razor-sharp canine fangs
      const gumRed = [0.68, 0.06, 0.09];          // Snarling crimson gums & tongue
      const eyeFierce = [1.0, 0.56, 0.08];        // Blazing intense molten-amber predator eyes (HDR)
      const hudCyan = [0.16, 0.94, 1.0];          // Astronaut helmet & backpack telemetry glow (HDR)

      // 1. Massive, Muscular Pressurized Astronaut Space Suit Torso (quadruped predator stance, facing +Z)
      addEllipsoid(v, 0, 0.52, 0.16, 0.28, 0.25, 0.34, suitWhite, 0, 16, 12);   // Deep broad barrel chest
      addEllipsoid(v, 0, 0.50, -0.22, 0.22, 0.20, 0.32, suitWhite, 0, 14, 10);  // Muscular tucked waist & hindquarters
      // Armored tactical chest harness & mission-orange shoulder stripes
      addRotBox(v, 0, 0.50, 0.30, 0.44, 0.28, 0.18, 0.24, 0, 0, suitArmor, 0);
      addBox(v, 0, 0.54, 0.39, 0.18, 0.14, 0.04, hudCyan, 4);                   // Glowing chest telemetry core
      for (const s of [-1, 1]) {
        addRotBox(v, s * 0.25, 0.56, 0.18, 0.09, 0.20, 0.30, 0, 0, s * 0.18, nasaOrange, 0);
        addRotBox(v, s * 0.21, 0.54, -0.22, 0.08, 0.16, 0.24, 0, 0, s * 0.14, suitGrey, 0);
      }

      // 2. Astronaut Life-Support Backpack (PLSS) with Dual Thruster Nozzles & Glowing Power Cores
      addBox(v, 0, 0.77, -0.02, 0.36, 0.18, 0.42, suitWhite, 0);
      addBox(v, 0, 0.86, -0.02, 0.28, 0.05, 0.34, suitArmor, 0);
      addBox(v, 0, 0.80, -0.24, 0.24, 0.10, 0.04, nasaOrange, 0);
      for (const s of [-1, 1]) {
        // Dual pressurized oxygen tanks + glowing cyan power strips + rear thruster bells
        addLimb(v, s * 0.14, 0.78, 0.16, s * 0.14, 0.78, -0.24, 0.068, 0.068, suitGrey, 0, 10);
        addBox(v, s * 0.19, 0.78, -0.02, 0.03, 0.045, 0.28, hudCyan, 4);
        addLimb(v, s * 0.12, 0.74, -0.24, s * 0.14, 0.72, -0.34, 0.042, 0.056, suitArmor, 0, 8);
        addEllipsoid(v, s * 0.14, 0.72, -0.34, 0.035, 0.035, 0.02, nasaOrange, 4, 8, 6);
      }

      // 3. Gold-Anodized Astronaut Neck Collar & Open Combat Helmet Ring (frames his snarling Black Lab head!)
      addRing(v, 0, 0.68, 0.42, 0.20, 0.038, 'z', goldTrim, 3, 16, 8);
      addRing(v, 0, 0.74, 0.56, 0.24, 0.024, 'z', suitWhite, 3, 16, 8);
      addRing(v, 0, 0.74, 0.59, 0.245, 0.014, 'z', hudCyan, 4, 16, 6); // Glowing holographic visor rim
      // Curved upper astronaut helmet dome arching over the top & back of his head (open in front so his fangs & eyes terrify!)
      addEllipsoid(v, 0, 0.85, 0.48, 0.23, 0.14, 0.22, suitWhite, 3, 14, 10);
      addBox(v, 0, 0.96, 0.48, 0.09, 0.04, 0.24, nasaOrange, 3);
      for (const s of [-1, 1]) {
        // Side helmet comms pods with gold hinge bolts
        addEllipsoid(v, s * 0.24, 0.76, 0.50, 0.05, 0.075, 0.075, suitArmor, 3, 10, 8);
        addEllipsoid(v, s * 0.27, 0.76, 0.50, 0.025, 0.035, 0.035, goldTrim, 3, 8, 6);
      }

      // 4. Intense, Intimidating Jet-Black Labrador Head, Broad Snout, Folded Ears, Blazing Eyes & Bared Fangs!
      addEllipsoid(v, 0, 0.74, 0.54, 0.18, 0.16, 0.20, labBlack, 3, 16, 12);     // Broad muscular black Lab skull
      addEllipsoid(v, 0, 0.79, 0.62, 0.14, 0.07, 0.12, labSheen, 3, 12, 8);      // Furrowed aggressive brow ridge
      // Broad square Labrador muzzle (upper snout + glossy black nose)
      addEllipsoid(v, 0, 0.71, 0.74, 0.115, 0.082, 0.16, labBlack, 3, 14, 10);
      addEllipsoid(v, 0, 0.73, 0.89, 0.058, 0.042, 0.042, [0.02, 0.02, 0.025], 3, 10, 8); // Glossy wet nose
      // Snarling open lower jaw + crimson mouth cavity & tongue
      addRotBox(v, 0, 0.59, 0.73, 0.17, 0.065, 0.24, 0.26, 0, 0, labBlack, 3);
      addEllipsoid(v, 0, 0.635, 0.74, 0.082, 0.035, 0.14, gumRed, 3, 10, 6);
      // 4 long razor-sharp white canine fangs + inner incisors (ready to chew enemies gruesomely!)
      for (const s of [-1, 1]) {
        // Upper long predator canines
        addLimb(v, s * 0.072, 0.68, 0.83, s * 0.070, 0.59, 0.85, 0.020, 0.004, fangWhite, 3, 7);
        // Lower canines
        addLimb(v, s * 0.058, 0.59, 0.81, s * 0.062, 0.66, 0.83, 0.017, 0.004, fangWhite, 3, 7);
        // Side carnassial teeth
        addLimb(v, s * 0.082, 0.67, 0.74, s * 0.080, 0.615, 0.74, 0.014, 0.004, fangWhite, 3, 6);
        addLimb(v, s * 0.078, 0.67, 0.68, s * 0.076, 0.625, 0.68, 0.013, 0.004, fangWhite, 3, 6);
      }
      // Blazing fierce molten-amber predator eyes angled inward under furrowed black brow
      for (const s of [-1, 1]) {
        addEllipsoid(v, s * 0.088, 0.785, 0.695, 0.034, 0.024, 0.028, eyeFierce, 4, 10, 8);
        // Classic folded triangular black Labrador ears pinned back fiercely inside helmet sides
        addRotBox(v, s * 0.185, 0.71, 0.52, 0.055, 0.17, 0.13, -0.18, 0, s * 0.28, labBlack, 3);
      }

      // 5. Four Heavily Muscled Articulated Galloping Legs in Pressurized Spacesuit Sleeves & Heavy Titanium Space Boots!
      const dogLegs = [
        { x: -0.22, zHip: 0.28,  zKnee: 0.34,  zPaw: 0.32,  part: 1, front: true },
        { x:  0.22, zHip: 0.28,  zKnee: 0.34,  zPaw: 0.32,  part: 2, front: true },
        { x: -0.20, zHip: -0.32, zKnee: -0.44, zPaw: -0.36, part: 2, front: false },
        { x:  0.20, zHip: -0.32, zKnee: -0.44, zPaw: -0.36, part: 1, front: false },
      ];
      for (const lg of dogLegs) {
        // Muscular shoulder/thigh cuff
        addEllipsoid(v, lg.x, 0.44, lg.zHip, 0.095, 0.11, 0.11, suitWhite, lg.part, 10, 8);
        // Upper armored leg sleeve
        addLimb(v, lg.x, 0.44, lg.zHip, lg.x, 0.24, lg.zKnee, 0.078, 0.058, suitWhite, lg.part, 10);
        // Ribbed charcoal pressure knee joint
        addEllipsoid(v, lg.x, 0.24, lg.zKnee, 0.062, 0.055, 0.062, suitGrey, lg.part, 8, 6);
        // Lower leg shin with orange cuff ring
        addLimb(v, lg.x, 0.24, lg.zKnee, lg.x, 0.07, lg.zPaw, 0.055, 0.048, suitArmor, lg.part, 10);
        addRing(v, lg.x, 0.13, lg.zPaw, 0.052, 0.016, 'y', nasaOrange, lg.part, 10, 5);
        // Heavy titanium traction space-boot paw + 3 metallic claws
        addEllipsoid(v, lg.x, 0.045, lg.zPaw + 0.04, 0.078, 0.048, 0.11, suitArmor, lg.part, 10, 8);
        for (const cx of [-0.042, 0, 0.042]) {
          addLimb(v, lg.x + cx, 0.035, lg.zPaw + 0.12, lg.x + cx, 0.01, lg.zPaw + 0.18, 0.015, 0.004, fangWhite, lg.part, 6);
        }
      }

      // 6. Thick Black Labrador Otter Tail emerging from pressurized tail cuff
      addRing(v, 0, 0.54, -0.50, 0.075, 0.022, 'z', goldTrim, 0, 10, 5);
      addLimb(v, 0, 0.54, -0.50, 0, 0.62, -0.78, 0.062, 0.038, labBlack, 0, 10);
      addLimb(v, 0, 0.62, -0.78, 0, 0.68, -0.98, 0.038, 0.016, labBlack, 0, 8);

      this.entityMeshes.spark_dog = upload(v);
    }

    // ===== 6 MORE UNIQUE HORROR BOSS 3D MODELS (7 TOTAL BOSSES EVERY 10 ROUNDS) =====

    // BOSS 2 (Wave 20): THE ENDLESS HUNGER — Terrifying, realistic, smooth-yet-hairy colossal predator spider (solo boss)
    // Glossy obsidian-charcoal smooth anatomical cephalothorax & bulbous velvety abdomen with crimson markings, dense spider setae/hairs across body & legs, 8 glistening predator eyes, hairy chelicerae with curved venom fangs, fuzzy pedipalps & 8 multi-segmented hairy arachnid legs!
    {
      const v = [];
      const smoothObsidian = [0.055, 0.050, 0.062]; // Smooth glossy jet-black chitin
      const velvetDark = [0.085, 0.072, 0.082];     // Velvety dark charcoal-umber abdomen
      const chitinSheen = [0.14, 0.11, 0.13];       // Subtle smooth carapace highlight
      const hairDark = [0.16, 0.11, 0.09];          // Dense dark tarantula bristles
      const hairRusset = [0.28, 0.13, 0.08];        // Burnt-russet sensory leg & abdomen hairs
      const crimsonMark = [0.58, 0.025, 0.045];     // Deep blood-crimson widow hourglass/vein marking
      const fangJet = [0.04, 0.03, 0.04];           // Glossy razor-black venom fangs
      const fangBlood = [0.68, 0.02, 0.04];         // Blood-slick fang tips
      const venomGlow = [0.45, 1.0, 0.16];          // Dripping toxic green venom beads
      const eyeRed = [1.0, 0.06, 0.08];             // Glistening predator spider eyes
      const eyeCore = [1.0, 0.42, 0.18];            // Inner ocular glare

      // 1. Smooth anatomical cephalothorax (prosoma) with subtle fovea depression & tapered pedicel waist
      addEllipsoid(v, 0, 0.44, 0.14, 0.34, 0.21, 0.42, smoothObsidian, 0, 18, 14);
      addEllipsoid(v, 0, 0.51, 0.22, 0.24, 0.13, 0.26, chitinSheen, 0, 16, 12);
      // Narrow organic pedicel waist connecting prosoma to abdomen
      addEllipsoid(v, 0, 0.45, -0.24, 0.11, 0.095, 0.14, smoothObsidian, 0, 12, 8);

      // 2. Massive, smooth, bulbous velvety-black spider abdomen (opisthosoma) with subtle blood-crimson dorsal markings
      addEllipsoid(v, 0, 0.62, -0.66, 0.45, 0.37, 0.56, velvetDark, 0, 20, 16);
      addEllipsoid(v, 0, 0.55, -0.62, 0.41, 0.28, 0.48, smoothObsidian, 0, 16, 12);
      // Subtle sinister crimson hourglass / jagged dorsal predator pattern embedded smoothly into the abdomen
      addEllipsoid(v, 0, 0.96, -0.56, 0.11, 0.035, 0.16, crimsonMark, 0, 12, 8);
      addEllipsoid(v, 0, 0.94, -0.78, 0.15, 0.035, 0.19, crimsonMark, 0, 12, 8);
      for (const s of [-1, 1]) {
        addEllipsoid(v, s * 0.22, 0.84, -0.66, 0.075, 0.03, 0.18, crimsonMark, 0, 10, 8);
      }
      // Realistic twin hairy rear spinnerets at the tip of the abdomen
      for (const s of [-1, 1]) {
        addLimb(v, s * 0.09, 0.54, -1.16, s * 0.15, 0.50, -1.34, 0.042, 0.016, smoothObsidian, 0, 8);
        addLimb(v, s * 0.15, 0.50, -1.34, s * 0.18, 0.48, -1.42, 0.014, 0.004, hairRusset, 0, 6);
      }

      // 3. Realistic Hairy Coat (fine tapered spider setae/bristles across smooth abdomen & cephalothorax flanks)
      for (let i = 0; i < 42; i++) {
        const phi = (i * 2.39996); // golden angle spiral for natural organic hair distribution
        const t = (i + 0.5) / 42;
        const elev = -0.15 + t * 1.45;
        const cx = Math.cos(phi) * Math.cos(elev);
        const cy = Math.sin(elev);
        const cz = Math.sin(phi) * Math.cos(elev);
        const bx = cx * 0.43;
        const by = 0.62 + cy * 0.35;
        const bz = -0.66 + cz * 0.54;
        const hLen = 0.10 + (i % 3) * 0.035;
        const col = i % 3 === 0 ? hairRusset : hairDark;
        addLimb(v, bx, by, bz, bx + cx * hLen, by + cy * hLen + 0.02, bz + cz * hLen - 0.04, 0.013, 0.0022, col, 0, 5);
      }
      // Bristling hairs around the rim of the smooth cephalothorax
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2;
        const bx = Math.cos(ang) * 0.31;
        const bz = 0.14 + Math.sin(ang) * 0.38;
        const col = i % 2 === 0 ? hairDark : hairRusset;
        addLimb(v, bx, 0.46, bz, bx * 1.24, 0.54, bz + Math.sin(ang) * 0.08, 0.012, 0.002, col, 0, 5);
      }

      // 4. Terrifying Realistic Spider Face: smooth ocular tubercle, 8 glistening predator eyes, hairy chelicerae, curved fangs & fuzzy pedipalps
      addEllipsoid(v, 0, 0.48, 0.47, 0.24, 0.17, 0.21, smoothObsidian, 3, 16, 12);
      addEllipsoid(v, 0, 0.57, 0.54, 0.17, 0.08, 0.13, chitinSheen, 3, 12, 10);
      // 8 realistic spider eyes (2 huge forward primary predator eyes + 2 mid + 4 lateral eyes)
      for (const [ex, ey, ez, er, core] of [
        [-0.072, 0.535, 0.655, 0.056, true],  [0.072, 0.535, 0.655, 0.056, true],
        [-0.165, 0.520, 0.610, 0.038, false], [0.165, 0.520, 0.610, 0.038, false],
        [-0.032, 0.600, 0.635, 0.028, false], [0.032, 0.600, 0.635, 0.028, false],
        [-0.128, 0.592, 0.585, 0.030, false], [0.128, 0.592, 0.585, 0.030, false],
      ]) {
        addEllipsoid(v, ex, ey, ez, er, er * 0.94, er * 0.85, eyeRed, 4, 10, 8);
        if (core) {
          addEllipsoid(v, ex, ey + 0.01, ez + er * 0.55, er * 0.42, er * 0.42, er * 0.35, eyeCore, 4, 8, 6);
        }
      }
      // Massive twin hairy chelicerae (jaw bulbs) + long razor-curved glossy black/blood fangs + venom beads + hairy pedipalps
      for (const s of [-1, 1]) {
        // Muscular hairy chelicera bulb
        addEllipsoid(v, s * 0.11, 0.38, 0.61, 0.095, 0.12, 0.10, velvetDark, 3, 12, 10);
        for (let h = 0; h < 4; h++) {
          const hy = 0.32 + h * 0.04;
          addLimb(v, s * 0.15, hy, 0.66, s * 0.21, hy - 0.02, 0.74, 0.010, 0.002, hairRusset, 3, 5);
        }
        // Curved glossy black-to-blood spider venom fang
        addLimb(v, s * 0.11, 0.31, 0.66, s * 0.14, 0.20, 0.78, 0.042, 0.022, fangJet, 3, 10);
        addLimb(v, s * 0.14, 0.20, 0.78, s * 0.04, 0.12, 0.88, 0.022, 0.004, fangBlood, 3, 10);
        // Dripping glowing green venom droplet at fang tip
        addEllipsoid(v, s * 0.045, 0.115, 0.875, 0.018, 0.024, 0.018, venomGlow, 4, 8, 6);

        // Fuzzy 3-segment articulated pedipalps (tactile spider feelers)
        addLimb(v, s * 0.23, 0.42, 0.52, s * 0.42, 0.49, 0.72, 0.042, 0.032, velvetDark, 3, 9);
        addLimb(v, s * 0.42, 0.49, 0.72, s * 0.46, 0.30, 0.92, 0.032, 0.020, smoothObsidian, 3, 9);
        addLimb(v, s * 0.46, 0.30, 0.92, s * 0.34, 0.16, 1.02, 0.020, 0.008, hairDark, 3, 8);
        // Pedipalp sensory hairs
        for (let ph = 0; ph < 4; ph++) {
          const t = (ph + 1) / 5;
          const px = s * (0.42 + (0.46 - 0.42) * t);
          const py = 0.49 + (0.30 - 0.49) * t;
          const pz = 0.72 + (0.92 - 0.72) * t;
          addLimb(v, px, py, pz, px + s * 0.075, py + 0.03, pz + 0.04, 0.009, 0.002, hairRusset, 3, 5);
        }
      }

      // 5. Eight Realistic Smooth-Jointed Hairy Arachnid Legs (4 pairs, radiating naturally with bristling hairs on femur & tibia!)
      const legConfigs = [
        { z0: 0.32,  zKnee: 0.64,  zMid: 0.86,  zTip: 1.02,  reach: 0.94, kneeY: 0.84 },
        { z0: 0.16,  zKnee: 0.28,  zMid: 0.38,  zTip: 0.46,  reach: 1.04, kneeY: 0.88 },
        { z0: -0.02, zKnee: -0.14, zMid: -0.24, zTip: -0.34, reach: 1.02, kneeY: 0.86 },
        { z0: -0.20, zKnee: -0.58, zMid: -0.84, zTip: -1.06, reach: 0.96, kneeY: 0.82 },
      ];
      for (let li = 0; li < legConfigs.length; li++) {
        const lc = legConfigs[li];
        for (const s of [-1, 1]) {
          // Alternate left/right pairs across parts 1 and 2 for realistic alternating spider gait
          const p = ((li + (s < 0 ? 0 : 1)) % 2 === 0) ? 1 : 2;
          const x0 = s * 0.28;
          const y0 = 0.42;
          const xKnee = s * lc.reach;
          const yKnee = lc.kneeY;
          const xMid = s * (lc.reach + 0.24);
          const yMid = 0.36;
          const xTip = s * (lc.reach + 0.36);
          const yTip = 0.0;

          // Smooth coxa & trochanter socket
          addEllipsoid(v, x0, y0, lc.z0, 0.068, 0.060, 0.064, smoothObsidian, p, 10, 8);
          // Smooth arched femur
          addLimb(v, x0, y0, lc.z0, xKnee, yKnee, lc.zKnee, 0.058, 0.042, smoothObsidian, p, 10);
          // Smooth patella knee joint
          addEllipsoid(v, xKnee, yKnee, lc.zKnee, 0.048, 0.048, 0.048, chitinSheen, p, 10, 8);
          // Smooth descending tibia
          addLimb(v, xKnee, yKnee, lc.zKnee, xMid, yMid, lc.zMid, 0.042, 0.026, velvetDark, p, 10);
          // Smooth metatarsus + razor tarsus claw
          addLimb(v, xMid, yMid, lc.zMid, xTip, yTip, lc.zTip, 0.025, 0.007, smoothObsidian, p, 9);

          // Bristling realistic spider hairs along the femur & tibia!
          for (let h = 1; h <= 4; h++) {
            const t = h / 5;
            const fx = x0 + (xKnee - x0) * t;
            const fy = y0 + (yKnee - y0) * t;
            const fz = lc.z0 + (lc.zKnee - lc.z0) * t;
            const hCol = h % 2 === 0 ? hairRusset : hairDark;
            addLimb(v, fx, fy, fz, fx + s * 0.04, fy + 0.095, fz - 0.03, 0.011, 0.002, hCol, p, 5);
            addLimb(v, fx, fy, fz, fx + s * 0.06, fy - 0.065, fz + 0.04, 0.010, 0.002, hairDark, p, 5);
          }
          for (let h = 1; h <= 4; h++) {
            const t = h / 5;
            const tx = xKnee + (xMid - xKnee) * t;
            const ty = yKnee + (yMid - yKnee) * t;
            const tz = lc.zKnee + (lc.zMid - lc.zKnee) * t;
            const hCol = h % 2 === 1 ? hairRusset : hairDark;
            addLimb(v, tx, ty, tz, tx + s * 0.085, ty + 0.04, tz + (li < 2 ? 0.04 : -0.04), 0.010, 0.002, hCol, p, 5);
            addLimb(v, tx, ty, tz, tx - s * 0.045, ty - 0.04, tz - 0.03, 0.009, 0.002, hairDark, p, 5);
          }
        }
      }
      this.entityMeshes.broodmother = upload(v);
    }

    // BOSS 3 (Wave 30): HOLLOW CELESTIAL — Colossal desert-sandstone celestial scorpion with segmented armored prosoma, hollow glowing starlit cavity, twin giant serrated pincer claws, 8 spiked scorpion legs & towering arched 5-segment metasoma tail with glowing celestial stinger!
    {
      const v = [];
      const sandArmor = [0.76, 0.59, 0.35];      // Sun-bleached desert sandstone carapace
      const duneChitin = [0.54, 0.39, 0.21];     // Weathered ochre-bronze chitin
      const darkChitin = [0.22, 0.14, 0.08];     // Scorched obsidian-umber undersides & joints
      const boneEdge = [0.93, 0.84, 0.62];       // Razor-sharp bleached ivory-sandstone blades/spines
      const hollowVoid = [0.05, 0.035, 0.07];    // Hollow cosmic interior core
      const celestialGold = [1.0, 0.78, 0.24];   // Part 4 HDR glowing celestial amber-gold
      const celestialCore = [1.0, 0.94, 0.60];   // Part 4 HDR starlight white-gold core

      // 1. Hollow Cosmic Core & Segmented Scorpion Prosoma / Mesosoma Body (low, wide, armored)
      addEllipsoid(v, 0, 0.30, 0.02, 0.27, 0.13, 0.44, hollowVoid, 0, 12, 8);
      // Glowing hollow celestial rift shimmering inside the hollowed ribcage cavity!
      addEllipsoid(v, 0, 0.31, 0.05, 0.18, 0.085, 0.30, celestialGold, 4, 10, 8);
      addEllipsoid(v, 0, 0.31, 0.10, 0.09, 0.045, 0.16, celestialCore, 4, 8, 6);

      // 6 overlapping angular desert-sandstone tergite armor plates with razor keels & lateral spikes
      for (let i = 0; i < 6; i++) {
        const pz = 0.34 - i * 0.135;
        const wPlate = 0.52 - Math.abs(i - 1.8) * 0.062;
        const hPlate = 0.42 + (i < 2 ? 0.02 : -i * 0.012);
        addRotBox(v, 0, hPlate, pz, wPlate, 0.058, 0.145, 0.14 - i * 0.03, 0, 0, i % 2 === 0 ? sandArmor : duneChitin, 0);
        // Sharp central dorsal ridge fin + twin angled flank spines
        addLimb(v, 0, hPlate + 0.02, pz, 0, hPlate + 0.11, pz - 0.05, 0.022, 0.004, boneEdge, 0, 5);
        for (const s of [-1, 1]) {
          // Hollowed rib-straps hugging the glowing cosmic core
          addLimb(v, s * (wPlate * 0.48), hPlate - 0.01, pz, s * (wPlate * 0.32), 0.20, pz, 0.026, 0.018, darkChitin, 0, 6);
          addLimb(v, s * (wPlate * 0.48), hPlate, pz, s * (wPlate * 0.62), hPlate + 0.05, pz - 0.04, 0.020, 0.004, boneEdge, 0, 5);
        }
      }
      // Armored ventral sternum skid plate
      addRotBox(v, 0, 0.19, 0.04, 0.34, 0.045, 0.66, 0, 0, 0, darkChitin, 0);

      // 2. Angular Scorpion Prosoma Head, Twin Jagged Desert Crown Horns, 6 Celestial Eyes & Serrated Chelicerae (Part 3)
      addRotBox(v, 0, 0.38, 0.46, 0.44, 0.13, 0.26, 0.12, 0, 0, sandArmor, 3);
      addRotBox(v, 0, 0.45, 0.50, 0.36, 0.048, 0.18, 0.24, 0, 0, boneEdge, 3);
      // Hollow brow slit with blazing starlight core
      addBox(v, 0, 0.40, 0.58, 0.28, 0.038, 0.04, hollowVoid, 3);
      for (const [ex, ey, ez, er] of [
        [-0.068, 0.435, 0.59, 0.034], [0.068, 0.435, 0.59, 0.034],
        [-0.145, 0.405, 0.565, 0.026], [0.145, 0.405, 0.565, 0.026],
        [-0.205, 0.390, 0.515, 0.022], [0.205, 0.390, 0.515, 0.022],
      ]) {
        addEllipsoid(v, ex, ey, ez, er, er * 0.85, er * 0.85, er > 0.03 ? celestialCore : celestialGold, 4, 8, 6);
      }
      // Swept-back razor desert crown horns & snapping inner chelicerae pincers
      for (const s of [-1, 1]) {
        addLimb(v, s * 0.16, 0.46, 0.46, s * 0.29, 0.63, 0.30, 0.036, 0.006, boneEdge, 3, 6);
        addLimb(v, s * 0.09, 0.47, 0.48, s * 0.15, 0.58, 0.38, 0.022, 0.004, duneChitin, 3, 5);
        // Snapping inner scorpion chelicerae jaws
        addLimb(v, s * 0.11, 0.31, 0.56, s * 0.16, 0.27, 0.72, 0.036, 0.020, darkChitin, 3, 6);
        addLimb(v, s * 0.16, 0.27, 0.72, s * 0.04, 0.24, 0.80, 0.022, 0.005, boneEdge, 3, 6);
        addLimb(v, s * 0.08, 0.30, 0.60, s * 0.05, 0.23, 0.71, 0.014, 0.004, celestialGold, 4, 5);
      }

      // 3. TWO MASSIVE ARTICULATED SCORPION PINCER CLAWS (PEDIPALPS) — Left = Part 1, Right = Part 2
      for (const s of [-1, 1]) {
        const p = s < 0 ? 1 : 2;
        // Heavy armored shoulder & outstretched femur
        addEllipsoid(v, s * 0.28, 0.36, 0.40, 0.085, 0.070, 0.080, darkChitin, p, 8, 6);
        addLimb(v, s * 0.28, 0.36, 0.40, s * 0.62, 0.42, 0.56, 0.074, 0.060, duneChitin, p, 8);
        // Spiked armored elbow (patella)
        addEllipsoid(v, s * 0.62, 0.42, 0.56, 0.082, 0.072, 0.086, sandArmor, p, 9, 7);
        addLimb(v, s * 0.62, 0.44, 0.56, s * 0.76, 0.52, 0.48, 0.028, 0.005, boneEdge, p, 5);
        // Colossal faceted claw palm (manus/chela) sweeping forward
        addLimb(v, s * 0.62, 0.42, 0.56, s * 0.56, 0.40, 0.86, 0.082, 0.105, sandArmor, p, 8);
        addRotBox(v, s * 0.57, 0.43, 0.78, 0.16, 0.12, 0.24, 0.08, -s * 0.22, 0, duneChitin, p);
        // Glowing celestial rift line running down the claw palm!
        addRotBox(v, s * 0.57, 0.44, 0.79, 0.04, 0.04, 0.20, 0.08, -s * 0.22, 0, celestialGold, 4);
        // Huge OUTER razor-sharp curved pincer blade (tarsus)
        addLimb(v, s * 0.61, 0.40, 0.88, s * 0.64, 0.42, 1.12, 0.056, 0.032, sandArmor, p, 7);
        addLimb(v, s * 0.64, 0.42, 1.12, s * 0.40, 0.38, 1.32, 0.032, 0.006, boneEdge, p, 7);
        // Huge INNER serrated counter-pincer blade (fixed finger)
        addLimb(v, s * 0.49, 0.38, 0.88, s * 0.40, 0.37, 1.09, 0.048, 0.028, darkChitin, p, 7);
        addLimb(v, s * 0.40, 0.37, 1.09, s * 0.36, 0.36, 1.25, 0.028, 0.006, boneEdge, p, 7);
        // Sharp inner serrated pincer teeth!
        for (let t = 0; t < 3; t++) {
          const tz = 0.96 + t * 0.085;
          addLimb(v, s * 0.58, 0.40, tz, s * 0.49, 0.39, tz + 0.02, 0.016, 0.003, boneEdge, p, 5);
          addLimb(v, s * 0.43, 0.38, tz, s * 0.50, 0.38, tz + 0.02, 0.014, 0.003, boneEdge, p, 5);
        }
      }

      // 4. EIGHT SHARP 3-SEGMENT ARTICULATED SCORPION WALKING LEGS (4 pairs)
      for (const leg of [
        { z: 0.22, reach: 0.66, kneeY: 0.52, tipZ: 0.32 },
        { z: 0.05, reach: 0.78, kneeY: 0.56, tipZ: 0.08 },
        { z: -0.12, reach: 0.80, kneeY: 0.55, tipZ: -0.18 },
        { z: -0.28, reach: 0.72, kneeY: 0.50, tipZ: -0.42 },
      ]) {
        for (const s of [-1, 1]) {
          const p = s < 0 ? 1 : 2;
          addEllipsoid(v, s * 0.26, 0.29, leg.z, 0.056, 0.048, 0.052, darkChitin, p, 7, 5);
          // Upward-angled femur
          addLimb(v, s * 0.26, 0.29, leg.z, s * leg.reach, leg.kneeY, (leg.z + leg.tipZ) * 0.5, 0.048, 0.032, duneChitin, p, 7);
          // Sharp spiked knee joint
          addEllipsoid(v, s * leg.reach, leg.kneeY, (leg.z + leg.tipZ) * 0.5, 0.044, 0.044, 0.044, sandArmor, p, 6, 5);
          addLimb(v, s * leg.reach, leg.kneeY, (leg.z + leg.tipZ) * 0.5, s * (leg.reach + 0.08), leg.kneeY + 0.12, (leg.z + leg.tipZ) * 0.5, 0.020, 0.004, boneEdge, p, 5);
          // Steep downward tibia + razor-pointed desert spear tarsus touching ground y=0
          addLimb(v, s * leg.reach, leg.kneeY, (leg.z + leg.tipZ) * 0.5, s * (leg.reach + 0.12), 0.24, leg.tipZ, 0.032, 0.020, sandArmor, p, 7);
          addLimb(v, s * (leg.reach + 0.12), 0.24, leg.tipZ, s * (leg.reach + 0.18), 0.0, leg.tipZ + (leg.tipZ - leg.z) * 0.25, 0.020, 0.005, boneEdge, p, 6);
        }
      }

      // 5. ICONIC TOWERING 5-SEGMENT ARCHED SCORPION TAIL (METASOMA) & RAZOR CELESTIAL STINGER (TELSON)
      const tailPts = [
        { y: 0.34, z: -0.34, r: 0.145 },
        { y: 0.48, z: -0.58, r: 0.122 },
        { y: 0.72, z: -0.68, r: 0.105 },
        { y: 0.94, z: -0.52, r: 0.092 },
        { y: 1.05, z: -0.22, r: 0.082 },
        { y: 1.03, z: 0.10, r: 0.072 },
      ];
      for (let i = 0; i < tailPts.length - 1; i++) {
        const a = tailPts[i];
        const b = tailPts[i + 1];
        const mx = 0;
        const my = (a.y + b.y) * 0.5;
        const mz = (a.z + b.z) * 0.5;
        // Core tail segment + angled sandstone armor carina + glowing celestial joint ring
        addLimb(v, 0, a.y, a.z, 0, b.y, b.z, a.r, b.r, i % 2 === 0 ? sandArmor : duneChitin, 0, 8);
        addRing(v, 0, b.y, b.z, b.r * 1.06, 0.018, 'z', celestialGold, 4, 12, 5);
        // Sharp twin lateral tail spines + outer dorsal barb on each metasoma segment
        for (const s of [-1, 1]) {
          addLimb(v, s * a.r * 0.75, my, mz, s * (a.r * 1.45), my + 0.05, mz - 0.06, 0.020, 0.004, boneEdge, 0, 5);
        }
        addLimb(v, mx, my + a.r * 0.6, mz - 0.02, mx, my + a.r * 1.45, mz - 0.08, 0.022, 0.004, boneEdge, 0, 5);
      }

      // Swollen Celestial Venom Bulb (Telson) + Razor-Sharp Curved Stinger Barb (Aculeus, Part 3 snaps on strike!)
      addEllipsoid(v, 0, 1.00, 0.24, 0.105, 0.092, 0.145, darkChitin, 3, 12, 9);
      addEllipsoid(v, 0, 1.00, 0.24, 0.082, 0.068, 0.115, celestialGold, 4, 10, 8);
      // Curved deadly stinger needle arcing forward and down over the head!
      addLimb(v, 0, 0.99, 0.36, 0, 0.91, 0.52, 0.042, 0.018, boneEdge, 3, 8);
      addLimb(v, 0, 0.91, 0.52, 0, 0.74, 0.58, 0.018, 0.003, celestialCore, 4, 7);

      // Floating Sharp Celestial Sand-Halo Shards framing the towering tail apex!
      for (const s of [-1, 1]) {
        addTriPanel(v, [s * 0.22, 1.04, -0.26], [s * 0.42, 1.14, -0.34], [s * 0.28, 0.94, -0.14], celestialGold, 4, 0.016);
        addTriPanel(v, [s * 0.32, 0.86, -0.54], [s * 0.52, 0.92, -0.62], [s * 0.38, 0.74, -0.44], boneEdge, 0, 0.014);
      }

      this.entityMeshes.hollow_celestial = upload(v);
    }

    // LEGACY BOSS 3: THE FLESH BUTCHER — Ultra-detailed stitched slaughterhouse titan with iron-caged head, stapled torn torso, leather butcher apron, hanging meat-hooks & colossal notched steel cleaver!
    {
      const v = [];
      const flesh = [0.47, 0.16, 0.17];
      const paleFlesh = [0.58, 0.26, 0.24];
      const darkFlesh = [0.22, 0.07, 0.08];
      const gore = [0.68, 0.02, 0.045];
      const apron = [0.16, 0.08, 0.06];
      const steel = [0.42, 0.46, 0.52];
      const rust = [0.36, 0.18, 0.12];
      const bone = [0.86, 0.78, 0.64];

      // Hulking stitched corpse torso + surgical iron staples + gaping bloody belly & exposed ribcage/heart!
      addEllipsoid(v, 0, 0.55, -0.01, 0.36, 0.31, 0.28, flesh, 0, 14, 10);
      addEllipsoid(v, -0.15, 0.68, 0.14, 0.15, 0.12, 0.12, paleFlesh, 0, 10, 7);
      addEllipsoid(v, 0.15, 0.68, 0.14, 0.15, 0.12, 0.12, paleFlesh, 0, 10, 7);
      addEllipsoid(v, 0, 0.50, 0.18, 0.22, 0.20, 0.14, gore, 0, 10, 8);
      addEllipsoid(v, 0, 0.52, 0.25, 0.105, 0.105, 0.08, [1.0, 0.16, 0.08], 4, 9, 7);
      // Exposed curved ribs + iron surgical staples stitched across chest wounds!
      for (let i = -2; i <= 2; i++) {
        addLimb(v, -0.24, 0.42 + i * 0.048, 0.14, -0.04, 0.45 + i * 0.048, 0.295, 0.020, 0.008, bone, 0, 6);
        addLimb(v, 0.24, 0.42 + i * 0.048, 0.14, 0.04, 0.45 + i * 0.048, 0.295, 0.020, 0.008, bone, 0, 6);
        addBox(v, -0.19, 0.62 + i * 0.04, 0.23, 0.042, 0.010, 0.014, steel, 0); // surgical staples
        addBox(v, 0.19, 0.62 + i * 0.04, 0.23, 0.042, 0.010, 0.014, steel, 0);
      }
      // Heavy blood-stained leather butcher apron waist-wrap + tattered front flap + iron chain belt!
      addRing(v, 0, 0.36, 0.0, 0.33, 0.036, 'y', rust, 0, 16, 6);
      addRotBox(v, 0, 0.24, 0.22, 0.36, 0.26, 0.04, -0.10, 0, 0, apron, 0);
      addRotBox(v, 0, 0.16, 0.235, 0.32, 0.10, 0.045, -0.10, 0, 0, gore, 0); // blood-soaked hem
      // Trophy skull hanging on iron belt chain!
      addEllipsoid(v, -0.25, 0.32, 0.22, 0.065, 0.075, 0.068, bone, 0, 8, 6);
      addEllipsoid(v, -0.27, 0.33, 0.28, 0.016, 0.014, 0.012, [0.05, 0.02, 0.02], 0, 5, 4);
      addEllipsoid(v, -0.23, 0.33, 0.28, 0.016, 0.014, 0.012, [0.05, 0.02, 0.02], 0, 5, 4);

      // Massive iron meat-hook rack bolted into hunched shoulders & back!
      addBox(v, 0, 0.78, -0.14, 0.56, 0.065, 0.09, rust, 0);
      for (const s of [-1, 1]) {
        addLimb(v, s * 0.26, 0.78, -0.12, s * 0.38, 1.06, -0.02, 0.034, 0.020, steel, 0, 7);
        addLimb(v, s * 0.38, 1.06, -0.02, s * 0.26, 1.02, 0.18, 0.020, 0.005, gore, 0, 7);
        addLimb(v, s * 0.14, 0.80, -0.14, s * 0.18, 1.04, -0.24, 0.026, 0.006, rust, 0, 6);
      }

      // Riveted IRON-CAGE BUTCHER MASK skull with vertical & horizontal grate bars, bolts, blazing eyes & steel teeth!
      addEllipsoid(v, 0, 0.86, 0.10, 0.19, 0.185, 0.19, darkFlesh, 3, 14, 10);
      addRing(v, 0, 0.86, 0.10, 0.198, 0.020, 'y', rust, 3, 14, 5);
      addRing(v, 0, 0.94, 0.10, 0.185, 0.018, 'y', steel, 3, 14, 5);
      addRing(v, 0, 0.77, 0.11, 0.185, 0.018, 'y', steel, 3, 14, 5);
      // Vertical iron mask cage bars + crown bolts
      for (let i = -3; i <= 3; i++) {
        const bx = i * 0.048;
        addBox(v, bx, 0.86, 0.275 - Math.abs(i) * 0.012, 0.016, 0.20, 0.018, steel, 3);
      }
      addBox(v, 0, 0.85, 0.285, 0.26, 0.022, 0.024, rust, 3);
      addBox(v, 0, 0.92, 0.275, 0.24, 0.022, 0.024, steel, 3);
      addEllipsoid(v, -0.075, 0.885, 0.26, 0.038, 0.028, 0.028, [1.0, 0.68, 0.06], 4, 8, 6);
      addEllipsoid(v, 0.075, 0.885, 0.26, 0.038, 0.028, 0.028, [1.0, 0.68, 0.06], 4, 8, 6);

      // Heavy armored stomping slaughterhouse legs with bolted iron shin plates & spiked iron boots
      for (const s of [-1, 1]) {
        const p = s < 0 ? 1 : 2;
        addLimb(v, s * 0.21, 0.35, 0, s * 0.23, 0.16, 0.02, 0.135, 0.115, darkFlesh, p, 9);
        addBox(v, s * 0.23, 0.16, 0.10, 0.13, 0.16, 0.055, rust, p); // iron shin plate
        addLimb(v, s * 0.23, 0.16, 0.02, s * 0.22, 0.0, 0.04, 0.115, 0.105, apron, p, 9);
        addBox(v, s * 0.22, 0.035, 0.08, 0.16, 0.07, 0.22, steel, p);
      }

      // RIGHT ARM: Swollen stapled bicep + riveted iron gauntlet bolted into a COLOSSAL NOTCHED STEEL BUTCHER CLEAVER!
      addEllipsoid(v, 0.36, 0.69, 0.02, 0.13, 0.12, 0.12, paleFlesh, 2, 10, 8);
      addLimb(v, 0.35, 0.66, 0.02, 0.52, 0.44, 0.24, 0.115, 0.092, flesh, 2, 9);
      addRing(v, 0.51, 0.45, 0.23, 0.096, 0.024, 'z', rust, 2, 12, 5); // bolted steel wrist collar
      addBox(v, 0.50, 0.42, 0.56, 0.030, 0.055, 0.64, rust, 2);   // thick cleaver spine
      addBox(v, 0.50, 0.32, 0.58, 0.026, 0.19, 0.62, steel, 2);   // main steel cleaver face
      addBox(v, 0.50, 0.20, 0.59, 0.032, 0.058, 0.63, gore, 2);   // razor blood-drenched cutting edge
      // Iron rivets + hanging cleaver ring at blade tip
      for (let r = 0; r < 4; r++) {
        addBox(v, 0.50, 0.40, 0.34 + r * 0.14, 0.042, 0.022, 0.022, steel, 2);
      }
      addRing(v, 0.50, 0.38, 0.84, 0.035, 0.010, 'x', bone, 2, 10, 4);

      // LEFT ARM: Chained iron gauntlet wielding a massive curved slaughterhouse meat-hook & twin spiked bone gaffs!
      addEllipsoid(v, -0.36, 0.69, 0.02, 0.13, 0.12, 0.12, flesh, 1, 10, 8);
      addLimb(v, -0.35, 0.66, 0.02, -0.52, 0.42, 0.22, 0.115, 0.090, flesh, 1, 9);
      addRing(v, -0.51, 0.43, 0.22, 0.095, 0.022, 'z', rust, 1, 12, 5);
      addLimb(v, -0.52, 0.42, 0.22, -0.46, 0.24, 0.60, 0.050, 0.020, steel, 1, 8);
      addLimb(v, -0.46, 0.24, 0.60, -0.24, 0.18, 0.68, 0.026, 0.005, gore, 1, 7); // huge curved meat hook
      addLimb(v, -0.49, 0.32, 0.42, -0.62, 0.24, 0.58, 0.024, 0.006, bone, 1, 6); // secondary bone gaff
      this.entityMeshes.butcher = upload(v);
    }

    // BOSS 4 (Wave 40): PLAGUE LEVIATHAN — Ultra-detailed floating eldritch acid deity with multi-ring toxic singularity core, cathedral ribcage, orbiting bone halo, 9-spire crown & 10 triple-segment barbed tentacles!
    {
      const v = [];
      const skin = [0.14, 0.22, 0.15];
      const dark = [0.07, 0.11, 0.08];
      const acid = [0.46, 1.0, 0.12];
      const acidHot = [0.80, 1.0, 0.30];
      const bone = [0.82, 0.84, 0.68];

      // Blinding multi-layered radioactive acid core + inner hot nucleus + orbiting skeletal halo rings!
      addEllipsoid(v, 0, 0.58, 0, 0.29, 0.29, 0.29, acid, 4, 14, 11);
      addEllipsoid(v, 0, 0.58, 0.18, 0.14, 0.14, 0.14, acidHot, 4, 10, 8);
      addRing(v, 0, 0.80, 0, 0.25, 0.028, 'y', bone, 0, 16, 6);
      addRing(v, 0, 0.38, 0, 0.24, 0.026, 'y', bone, 0, 16, 6);
      // 10 curved cathedral skeletal ribs encasing the pulsing acid furnace
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        addLimb(v, ca * 0.18, 0.83, sa * 0.18, ca * 0.37, 0.58, sa * 0.37, 0.026, 0.016, bone, 0, 7);
        addLimb(v, ca * 0.37, 0.58, sa * 0.37, ca * 0.22, 0.35, sa * 0.22, 0.020, 0.010, bone, 0, 7);
        if (i % 2 === 0) {
          addEllipsoid(v, ca * 0.37, 0.58, sa * 0.37, 0.045, 0.045, 0.045, acidHot, 4, 7, 5);
        }
      }
      // Sculpted decayed floating shoulder mantle plates + glowing spore nodules
      for (const s of [-1, 1]) {
        addRotBox(v, s * 0.34, 0.82, -0.02, 0.24, 0.075, 0.28, 0.12, 0, s * -0.45, dark, 0);
        addLimb(v, s * 0.36, 0.86, -0.04, s * 0.56, 1.08, -0.18, 0.036, 0.007, bone, 0, 7);
        addEllipsoid(v, s * 0.32, 0.87, 0.06, 0.055, 0.050, 0.055, acid, 4, 8, 6);
      }

      // Colossal horned plague-wraith skull + hollow sculpted cheekbones + 6 blazing toxic eyes + unhinged jaw + 9-spire bone crown!
      addEllipsoid(v, 0, 0.92, 0.06, 0.21, 0.23, 0.23, skin, 3, 14, 11);
      addRotBox(v, -0.15, 0.89, 0.18, 0.075, 0.044, 0.10, 0.15, 0.35, -0.22, bone, 3);
      addRotBox(v, 0.15, 0.89, 0.18, 0.075, 0.044, 0.10, 0.15, -0.35, 0.22, bone, 3);
      addEllipsoid(v, 0, 0.76, 0.21, 0.135, 0.125, 0.105, [0.02, 0.09, 0.02], 3, 10, 8);
      addEllipsoid(v, 0, 0.76, 0.255, 0.082, 0.078, 0.065, acidHot, 4, 8, 6);
      // Hinged screaming jaw + dripping acid tongue + upper/lower fang rows
      addLimb(v, -0.13, 0.82, 0.16, -0.10, 0.63, 0.27, 0.024, 0.015, bone, 3, 6);
      addLimb(v, 0.13, 0.82, 0.16, 0.10, 0.63, 0.27, 0.024, 0.015, bone, 3, 6);
      addLimb(v, -0.10, 0.63, 0.27, 0.10, 0.63, 0.27, 0.018, 0.018, bone, 3, 6);
      for (const fx of [-0.08, -0.04, 0, 0.04, 0.08]) {
        addLimb(v, fx, 0.84, 0.27, fx, 0.77, 0.295, 0.013, 0.003, bone, 3, 5);
        addLimb(v, fx * 0.85, 0.65, 0.27, fx * 0.85, 0.71, 0.285, 0.011, 0.003, bone, 3, 5);
      }
      // Grand 9-spire radial bone crown halo
      for (let i = -4; i <= 4; i++) {
        addLimb(v, i * 0.062, 1.00, -0.02, i * 0.165, 1.32 - Math.abs(i) * 0.038, -0.20, 0.028, 0.005, bone, 3, 7);
      }
      for (const [ex, ey, ez, er] of [
        [-0.095, 0.94, 0.265, 0.042], [0.095, 0.94, 0.265, 0.042],
        [-0.048, 1.00, 0.255, 0.030], [0.048, 1.00, 0.255, 0.030],
        [-0.148, 0.99, 0.215, 0.026], [0.148, 0.99, 0.215, 0.026],
      ]) {
        addEllipsoid(v, ex, ey, ez, er, er * 0.85, er * 0.85, [0.82, 1.0, 0.20], 4, 8, 6);
      }
      // 10 massive triple-segmented writhing hanging tentacles with glowing acid suction nodes & bone harpoon barbs!
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const tx = ca * 0.24, tz = sa * 0.24;
        const mx = ca * 0.42, mz = sa * 0.42;
        const lx = ca * 0.34, lz = sa * 0.34;
        const part = i % 2 === 0 ? 1 : 2;
        addLimb(v, tx, 0.39, tz, mx, 0.23, mz, 0.052, 0.032, dark, part, 8);
        addEllipsoid(v, mx, 0.23, mz, 0.036, 0.028, 0.036, acid, 4, 7, 5);
        addLimb(v, mx, 0.23, mz, lx, 0.08, lz, 0.032, 0.018, skin, part, 7);
        addLimb(v, lx, 0.08, lz, ca * 0.24, 0.0, sa * 0.24, 0.018, 0.005, bone, part, 6);
      }
      this.entityMeshes.leviathan = upload(v);
    }

    // BOSS 5 (Wave 50): NIGHTMARE REAPER — Ultra-detailed sleek obsidian xenomorph apex assassin with ribbed blade-skull, plasma sternum core, 8 swept dorsal razor fins & colossal double-edged crimson scythes!
    {
      const v = [];
      const obsidian = [0.08, 0.08, 0.12];
      const darkPlate = [0.18, 0.18, 0.24];
      const crimson = [0.76, 0.035, 0.09];
      const bone = [0.88, 0.82, 0.70];
      const glow = [1.0, 0.14, 0.24];

      // Gaunt anatomical rib-armored torso + glowing crimson plasma spine/sternum + 6 curved obsidian chest ribs!
      addEllipsoid(v, 0, 0.40, 0.0, 0.13, 0.085, 0.11, obsidian, 0, 10, 7);
      addEllipsoid(v, 0, 0.60, 0.0, 0.185, 0.26, 0.165, obsidian, 0, 14, 10);
      addEllipsoid(v, 0, 0.60, 0.115, 0.085, 0.155, 0.068, glow, 4, 10, 8);
      for (let i = 0; i < 6; i++) {
        const ry = 0.46 + i * 0.048;
        addLimb(v, -0.17, ry, 0.02, -0.04, ry - 0.01, 0.175, 0.017, 0.008, darkPlate, 0, 6);
        addLimb(v, 0.17, ry, 0.02, 0.04, ry - 0.01, 0.175, 0.017, 0.008, darkPlate, 0, 6);
      }
      // Swept jagged collar shoulder blades + 8 razor-edged dorsal dorsal fins curving back!
      addRotBox(v, -0.21, 0.76, -0.02, 0.14, 0.055, 0.22, -0.20, 0.25, -0.45, darkPlate, 0);
      addRotBox(v, 0.21, 0.76, -0.02, 0.14, 0.055, 0.22, -0.20, -0.25, 0.45, darkPlate, 0);
      for (let i = 0; i < 8; i++) {
        const sy = 0.36 + i * 0.064;
        const len = 0.24 + Math.sin((i / 7) * Math.PI) * 0.16;
        addLimb(v, 0, sy, -0.14, 0, sy + 0.09, -0.14 - len, 0.026, 0.004, crimson, 0, 6);
        addTriPanel(v, [0, sy - 0.02, -0.14], [0, sy + 0.09, -0.14 - len], [0, sy + 0.02, -0.12 - len * 0.72], bone, 0, 0.010);
      }

      // Ultra-elongated swept blade-crested xenomorph skull + metallic fangs + inner jaw + 6 blazing white-red eyes!
      addEllipsoid(v, 0, 0.90, 0.02, 0.145, 0.15, 0.36, obsidian, 3, 14, 10);
      addLimb(v, 0, 0.96, -0.12, 0, 1.18, -0.60, 0.082, 0.008, darkPlate, 3, 8);
      addTriPanel(v, [0, 1.02, 0.08], [0, 1.24, -0.64], [0, 0.94, -0.34], crimson, 3, 0.014); // swept dorsal skull blade
      // Sleek armored split mandibles + chrome-bone fangs + protruding inner killer jaw
      addLimb(v, -0.095, 0.80, 0.18, -0.115, 0.72, 0.36, 0.024, 0.012, darkPlate, 3, 7);
      addLimb(v, 0.095, 0.80, 0.18, 0.115, 0.72, 0.36, 0.024, 0.012, darkPlate, 3, 7);
      addLimb(v, 0, 0.78, 0.22, 0, 0.75, 0.42, 0.022, 0.010, crimson, 3, 7);
      for (const fx of [-0.078, -0.042, 0, 0.042, 0.078]) {
        addLimb(v, fx, 0.83, 0.31, fx * 0.9, 0.76, 0.35, 0.012, 0.0025, bone, 3, 5);
        addLimb(v, fx * 0.88, 0.73, 0.32, fx * 0.85, 0.79, 0.35, 0.011, 0.0025, bone, 3, 5);
      }
      for (const [ex, ey, ez] of [
        [-0.082, 0.905, 0.295], [0.082, 0.905, 0.295],
        [-0.046, 0.945, 0.275], [0.046, 0.945, 0.275],
        [-0.105, 0.945, 0.230], [0.105, 0.945, 0.230],
      ]) {
        addEllipsoid(v, ex, ey, ez, 0.032, 0.020, 0.022, [1.0, 0.92, 0.92], 4, 7, 5);
      }

      // High-speed digitigrade predator legs with knee spurs, shin blades & 3-clawed raptor feet!
      for (const s of [-1, 1]) {
        const p = s < 0 ? 1 : 2;
        addLimb(v, s * 0.13, 0.42, 0, s * 0.27, 0.23, -0.13, 0.058, 0.040, obsidian, p, 8);
        addEllipsoid(v, s * 0.27, 0.23, -0.13, 0.044, 0.044, 0.044, darkPlate, p, 7, 5);
        addLimb(v, s * 0.27, 0.23, -0.13, s * 0.30, 0.31, -0.25, 0.022, 0.005, crimson, p, 6);
        addLimb(v, s * 0.27, 0.23, -0.13, s * 0.18, 0.02, 0.06, 0.040, 0.022, darkPlate, p, 8);
        addLimb(v, s * 0.18, 0.025, 0.06, s * 0.18, 0.0, 0.18, 0.020, 0.004, bone, p, 5);
        addLimb(v, s * 0.14, 0.025, 0.06, s * 0.12, 0.0, 0.16, 0.015, 0.004, bone, p, 5);
        addLimb(v, s * 0.22, 0.025, 0.06, s * 0.25, 0.0, 0.16, 0.015, 0.004, bone, p, 5);
      }

      // COLOSSAL twin articulated double-edged crimson & bone scythe-arms with elbow counter-blades & glowing edge trim!
      for (const s of [-1, 1]) {
        const p = s < 0 ? 1 : 2;
        addEllipsoid(v, s * 0.21, 0.74, 0.02, 0.068, 0.064, 0.068, darkPlate, p, 8, 6);
        addLimb(v, s * 0.21, 0.74, 0.02, s * 0.56, 0.72, 0.24, 0.056, 0.036, obsidian, p, 8);
        addEllipsoid(v, s * 0.56, 0.72, 0.24, 0.048, 0.048, 0.048, darkPlate, p, 7, 5);
        // Swept back elbow counter-blade
        addLimb(v, s * 0.56, 0.72, 0.24, s * 0.72, 0.86, -0.08, 0.028, 0.005, crimson, p, 6);
        // Colossal forward curving scythe spine + razor crimson/bone blade panels + glowing plasma edge!
        addLimb(v, s * 0.56, 0.72, 0.24, s * 0.36, 0.56, 0.82, 0.048, 0.008, crimson, p, 8);
        addLimb(v, s * 0.44, 0.64, 0.54, s * 0.20, 0.42, 0.92, 0.028, 0.004, bone, p, 7);
        addTriPanel(v, [s * 0.54, 0.71, 0.26], [s * 0.44, 0.54, 0.60], [s * 0.20, 0.42, 0.92], crimson, p, 0.016);
        addTriPanel(v, [s * 0.44, 0.54, 0.60], [s * 0.32, 0.44, 0.78], [s * 0.19, 0.41, 0.94], glow, p, 0.010);
      }

      // Segmented bladed assassin whip-tail
      addLimb(v, 0, 0.38, -0.12, 0.08, 0.28, -0.44, 0.044, 0.026, obsidian, 0, 7);
      addLimb(v, 0.08, 0.28, -0.44, -0.04, 0.46, -0.78, 0.026, 0.008, crimson, 0, 7);
      addTriPanel(v, [-0.04, 0.46, -0.78], [0.02, 0.56, -0.92], [-0.08, 0.62, -1.00], bone, 0, 0.014);
      this.entityMeshes.reaper = upload(v);
    }

    // BOSS 6 (Wave 60): OBSIDIAN JUGGERNAUT — Ultra-detailed heavily armored siege dreadnought with beveled fortress plates, multi-slat magma furnace, twin exhaust smokestacks, horned ram helm & spiked crusher gauntlets!
    {
      const v = [];
      const armor = [0.11, 0.12, 0.15];
      const plate = [0.22, 0.24, 0.29];
      const trim = [0.34, 0.36, 0.42];
      const magma = [1.0, 0.38, 0.04];
      const magmaHot = [1.0, 0.82, 0.18];
      const bone = [0.84, 0.76, 0.62];

      // Massive beveled obsidian fortress torso + armored gorget collar + multi-slat recessed magma chest furnace!
      addBox(v, 0, 0.56, 0, 0.66, 0.46, 0.46, armor, 0);
      addRotBox(v, 0, 0.62, 0.22, 0.50, 0.26, 0.09, -0.10, 0, 0, plate, 0);
      addBox(v, 0, 0.43, 0.22, 0.40, 0.12, 0.08, plate, 0); // lower abdominal plate
      addBox(v, 0, 0.59, 0.27, 0.28, 0.14, 0.045, magma, 4);
      addBox(v, 0, 0.59, 0.285, 0.18, 0.08, 0.03, magmaHot, 4);
      // Armored iron furnace grille slats across chest reactor
      for (const gx of [-0.10, -0.033, 0.033, 0.10]) {
        addBox(v, gx, 0.59, 0.298, 0.020, 0.16, 0.020, trim, 0);
      }
      addRing(v, 0, 0.78, 0.02, 0.22, 0.036, 'y', plate, 0, 14, 6); // heavy gorget neck armor

      // Colossal multi-tiered spiked siege shoulder pauldrons + twin angled dorsal magma exhaust smokestacks!
      for (const s of [-1, 1]) {
        addBox(v, s * 0.46, 0.77, 0, 0.28, 0.27, 0.36, plate, 0);
        addRotBox(v, s * 0.52, 0.82, 0, 0.22, 0.14, 0.32, 0, 0, s * -0.45, trim, 0);
        addBox(v, s * 0.46, 0.77, 0.19, 0.18, 0.06, 0.03, magma, 4); // pauldron front magma slit
        // Triple forged siege spikes per shoulder
        addLimb(v, s * 0.44, 0.90, -0.04, s * 0.56, 1.18, -0.14, 0.056, 0.012, bone, 0, 8);
        addLimb(v, s * 0.54, 0.84, 0.06, s * 0.72, 1.02, 0.12, 0.040, 0.008, bone, 0, 7);
        addLimb(v, s * 0.54, 0.84, -0.10, s * 0.70, 0.98, -0.22, 0.036, 0.008, bone, 0, 7);
        // Dorsal magma exhaust smokestack pipes venting molten orange!
        addLimb(v, s * 0.22, 0.76, -0.20, s * 0.28, 1.10, -0.30, 0.064, 0.056, plate, 0, 9);
        addRing(v, s * 0.28, 1.10, -0.30, 0.058, 0.014, 'y', trim, 0, 10, 5);
        addEllipsoid(v, s * 0.28, 1.12, -0.30, 0.048, 0.044, 0.048, magma, 4, 8, 6);
      }

      // Armored battering-ram horned siege helm + blazing molten visor slit + riveted jaw guard + forward ram tusks!
      addBox(v, 0, 0.90, 0.08, 0.31, 0.25, 0.32, armor, 3);
      addRotBox(v, 0, 1.03, 0.06, 0.10, 0.08, 0.34, -0.12, 0, 0, trim, 3); // central helmet mohawk ridge
      addBox(v, 0, 0.905, 0.248, 0.24, 0.048, 0.042, magmaHot, 4); // blazing furnace visor
      addBox(v, 0, 0.81, 0.22, 0.24, 0.075, 0.10, plate, 3); // heavy steel jaw guard
      for (const s of [-1, 1]) {
        addLimb(v, s * 0.15, 0.98, 0.14, s * 0.28, 1.10, 0.36, 0.050, 0.010, bone, 3, 8);
        addLimb(v, s * 0.17, 0.84, 0.18, s * 0.24, 0.82, 0.36, 0.026, 0.006, trim, 3, 6); // jaw tusks
      }

      // Pillar-like dreadnought siege legs with heavy knee rams, hydraulic struts & wide iron greaves!
      for (const s of [-1, 1]) {
        const p = s < 0 ? 1 : 2;
        addLimb(v, s * 0.23, 0.36, 0, s * 0.25, 0.17, 0.02, 0.155, 0.135, armor, p, 9);
        addBox(v, s * 0.25, 0.20, 0.14, 0.15, 0.14, 0.08, trim, p); // knee battering ram
        addLimb(v, s * 0.25, 0.20, 0.18, s * 0.25, 0.24, 0.28, 0.032, 0.008, bone, p, 6);
        addLimb(v, s * 0.25, 0.17, 0.02, s * 0.24, 0.0, 0.03, 0.135, 0.125, plate, p, 9);
        addBox(v, s * 0.24, 0.045, 0.08, 0.22, 0.09, 0.28, trim, p);
      }

      // Colossal spiked siege-hammer / battering-ram crusher arms with shield plates & molten magma knuckle spikes!
      for (const s of [-1, 1]) {
        const p = s < 0 ? 1 : 2;
        addLimb(v, s * 0.46, 0.66, 0.04, s * 0.60, 0.36, 0.24, 0.145, 0.125, armor, p, 9);
        addRotBox(v, s * 0.68, 0.44, 0.20, 0.06, 0.28, 0.28, 0, 0, s * 0.18, trim, p); // forearm shield plate
        addBox(v, s * 0.60, 0.28, 0.38, 0.24, 0.26, 0.30, plate, p);
        addBox(v, s * 0.60, 0.28, 0.535, 0.20, 0.18, 0.04, trim, p); // knuckle impact ram
        for (const ky of [0.21, 0.28, 0.35]) {
          addLimb(v, s * 0.60, ky, 0.54, s * 0.60, ky, 0.72, 0.030, 0.007, magma, p, 7);
        }
      }
      this.entityMeshes.juggernaut = upload(v);
    }

    // BOSS 7 (Wave 70): VOID OVERLORD — Ultra-detailed hovering 4-winged triple-skulled abyssal apex deity with orbiting void shards, skeletal-ribbed demon wings, twin war-skulls & blazing singularity core!
    {
      const v = [];
      const abyss = [0.07, 0.035, 0.11];
      const darkViolet = [0.18, 0.06, 0.26];
      const crimson = [0.72, 0.04, 0.20];
      const voidCore = [1.0, 0.14, 0.78];
      const voidHot = [1.0, 0.78, 0.96];
      const bone = [0.90, 0.82, 0.70];
      const wingMem = [0.38, 0.04, 0.18];

      // Sculpted royal abyssal carapace torso + blazing double-layered void singularity core + orbiting crystalline rib cage!
      addEllipsoid(v, 0, 0.56, 0, 0.29, 0.31, 0.25, abyss, 0, 14, 11);
      addRing(v, 0, 0.58, 0.18, 0.185, 0.026, 'z', darkViolet, 0, 16, 6);
      addEllipsoid(v, 0, 0.58, 0.18, 0.165, 0.185, 0.125, voidCore, 4, 12, 9);
      addEllipsoid(v, 0, 0.58, 0.24, 0.088, 0.095, 0.065, voidHot, 4, 9, 7);
      // Curved skeletal chest ribs & floating obsidian void shards framing the singularity
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        addLimb(v, Math.cos(a) * 0.22, 0.58 + Math.sin(a) * 0.22, 0.18, Math.cos(a) * 0.32, 0.58 + Math.sin(a) * 0.30, 0.26, 0.018, 0.005, bone, 0, 6);
      }

      // TOWERING CENTRAL SOVEREIGN DEMON SKULL + 5-horn royal void crown + tri-eye constellation + fanged maw!
      addEllipsoid(v, 0, 0.92, 0.06, 0.19, 0.19, 0.22, abyss, 3, 14, 11);
      addRotBox(v, 0, 0.98, 0.18, 0.24, 0.042, 0.10, 0.22, 0, 0, darkViolet, 3);
      addEllipsoid(v, -0.078, 0.93, 0.245, 0.040, 0.028, 0.026, [1.0, 0.16, 0.38], 4, 8, 6);
      addEllipsoid(v, 0.078, 0.93, 0.245, 0.040, 0.028, 0.026, [1.0, 0.16, 0.38], 4, 8, 6);
      addEllipsoid(v, 0, 0.995, 0.235, 0.032, 0.032, 0.024, [1.0, 0.88, 0.22], 4, 7, 5);
      // Fanged glowing void maw
      addEllipsoid(v, 0, 0.81, 0.21, 0.11, 0.075, 0.09, [0.04, 0.01, 0.05], 3, 9, 7);
      addEllipsoid(v, 0, 0.81, 0.24, 0.055, 0.04, 0.04, voidCore, 4, 7, 5);
      for (const fx of [-0.07, -0.035, 0, 0.035, 0.07]) {
        addLimb(v, fx, 0.85, 0.26, fx, 0.79, 0.28, 0.012, 0.0025, bone, 3, 5);
      }
      // 5-horn sovereign abyssal crown (2 massive multi-segment outer horns + 3 vertical crown spires!)
      for (const s of [-1, 1]) {
        addLimb(v, s * 0.12, 1.00, 0.02, s * 0.28, 1.15, -0.06, 0.048, 0.028, darkViolet, 3, 8);
        addLimb(v, s * 0.28, 1.15, -0.06, s * 0.40, 1.34, 0.06, 0.028, 0.006, bone, 3, 7);
      }
      addLimb(v, 0, 1.08, 0.04, 0, 1.36, -0.04, 0.032, 0.006, bone, 3, 7);
      addLimb(v, -0.09, 1.06, 0.06, -0.14, 1.26, 0.02, 0.022, 0.005, crimson, 3, 6);
      addLimb(v, 0.09, 1.06, 0.06, 0.14, 1.26, 0.02, 0.022, 0.005, crimson, 3, 6);

      // TWO SNARLING FUSED SHOULDER WAR-SKULLS with glowing violet eyes, horns & fangs!
      for (const s of [-1, 1]) {
        addEllipsoid(v, s * 0.33, 0.79, 0.08, 0.135, 0.13, 0.155, crimson, 3, 11, 8);
        addEllipsoid(v, s * 0.30, 0.82, 0.225, 0.032, 0.024, 0.022, [1.0, 0.26, 0.88], 4, 7, 5);
        addEllipsoid(v, s * 0.38, 0.81, 0.205, 0.028, 0.022, 0.020, [1.0, 0.26, 0.88], 4, 7, 5);
        addLimb(v, s * 0.34, 0.88, 0.06, s * 0.50, 1.04, 0.02, 0.028, 0.006, bone, 3, 6);
        addLimb(v, s * 0.29, 0.73, 0.21, s * 0.29, 0.67, 0.23, 0.012, 0.003, bone, 3, 5);
        addLimb(v, s * 0.36, 0.73, 0.20, s * 0.36, 0.67, 0.22, 0.012, 0.003, bone, 3, 5);
      }

      // 4 MASSIVE ARTICULATED SKELETAL-RIBBED DEMON WINGS (upper primary + lower secondary wings with fanning finger-spars & layered tattered membrane panels!)
      for (const s of [-1, 1]) {
        const p = s < 0 ? 1 : 2;
        // Upper primary wing: shoulder bone -> elbow joint -> wing tip + 3 fanning finger-ribs + tapered membrane!
        addLimb(v, s * 0.22, 0.74, -0.10, s * 0.80, 0.94, -0.12, 0.048, 0.032, bone, p, 8);
        addLimb(v, s * 0.80, 0.94, -0.12, s * 1.48, 1.04, -0.06, 0.032, 0.008, bone, p, 7);
        addLimb(v, s * 0.80, 0.94, -0.12, s * 1.36, 0.68, -0.16, 0.024, 0.006, bone, p, 6);
        addLimb(v, s * 0.80, 0.94, -0.12, s * 1.06, 0.50, -0.20, 0.022, 0.006, bone, p, 6);
        addLimb(v, s * 0.80, 0.94, -0.12, s * 0.86, 1.08, -0.04, 0.022, 0.005, crimson, p, 5); // wing thumb claw
        addTriPanel(v, [s * 0.24, 0.74, -0.10], [s * 0.80, 0.94, -0.12], [s * 1.06, 0.50, -0.20], wingMem, p, 0.018);
        addTriPanel(v, [s * 0.80, 0.94, -0.12], [s * 1.48, 1.04, -0.06], [s * 1.36, 0.68, -0.16], wingMem, p, 0.016);
        addTriPanel(v, [s * 0.80, 0.94, -0.12], [s * 1.36, 0.68, -0.16], [s * 1.06, 0.50, -0.20], crimson, p, 0.016);

        // Lower secondary demon wings!
        addLimb(v, s * 0.20, 0.54, -0.14, s * 0.98, 0.56, -0.20, 0.032, 0.008, bone, p, 7);
        addLimb(v, s * 0.20, 0.54, -0.14, s * 0.76, 0.34, -0.26, 0.022, 0.006, bone, p, 6);
        addTriPanel(v, [s * 0.20, 0.54, -0.14], [s * 0.98, 0.56, -0.20], [s * 0.76, 0.34, -0.26], wingMem, p, 0.015);
        addTriPanel(v, [s * 0.20, 0.54, -0.14], [s * 0.76, 0.34, -0.26], [s * 0.24, 0.38, -0.18], darkViolet, p, 0.015);
      }

      // Articulated void-claw arms + dangling abyssal raptor talons + segmented blazing void-blade tail!
      for (const s of [-1, 1]) {
        const p = s < 0 ? 1 : 2;
        addLimb(v, s * 0.26, 0.62, 0.06, s * 0.44, 0.44, 0.24, 0.052, 0.034, darkViolet, p, 8);
        addLimb(v, s * 0.44, 0.44, 0.24, s * 0.36, 0.32, 0.48, 0.034, 0.008, voidCore, p, 7);
        // Dangling talons
        addLimb(v, s * 0.18, 0.34, 0.06, s * 0.28, 0.14, 0.16, 0.056, 0.032, abyss, 0, 8);
        addLimb(v, s * 0.28, 0.14, 0.16, s * 0.24, 0.0, 0.30, 0.032, 0.008, bone, 0, 7);
      }
      addLimb(v, 0, 0.30, -0.12, 0, 0.12, -0.36, 0.062, 0.036, darkViolet, 0, 8);
      addLimb(v, 0, 0.12, -0.36, 0, 0.0, -0.66, 0.036, 0.010, crimson, 0, 7);
      addTriPanel(v, [0, 0.04, -0.58], [0.06, 0.0, -0.74], [-0.06, 0.0, -0.74], voidCore, 0, 0.016);
      this.entityMeshes.overlord = upload(v);
    }

    // FINAL BOSS (Level 55): MAUL THE UNENDING — Colossal, truly LONG articulated 22-segment bug-serpent leviathan that winds and wraps around arena pillars!
    // Built as 3 articulated world-space meshes: maul_unending (head/hood), maul_segment (body link), and maul_tail (whipping barbed stinger).
    {
      const chitinDark = [0.09, 0.08, 0.11];
      const chitinMid = [0.18, 0.14, 0.18];
      const wormFlesh = [0.30, 0.14, 0.14];
      const bellyScale = [0.44, 0.37, 0.27];
      const spineBone = [0.72, 0.66, 0.50];
      const toxicSeam = [0.76, 1.0, 0.14];
      const eyeGlow = [1.0, 0.72, 0.08];
      const mawCrimson = [0.58, 0.04, 0.08];

      // 1. MAUL HEAD + FLARED VIPER-CHITIN HOOD + GAPING FANG MAW + TWIN COLOSSAL MANDIBLES (oriented forward along +Z)
      const vh = [];
      // Muscular arched neck bridge connecting cleanly to segment 1 behind (-Z)
      addLimb(vh, 0, 0.24, -0.44, 0, 0.42, -0.14, 0.22, 0.21, chitinDark, 0, 10);
      addLimb(vh, 0, 0.42, -0.14, 0, 0.56, 0.14, 0.21, 0.19, chitinDark, 3, 10);
      addEllipsoid(vh, 0, 0.30, -0.26, 0.18, 0.12, 0.22, bellyScale, 0, 8, 5);
      addEllipsoid(vh, 0, 0.50, -0.12, 0.22, 0.08, 0.24, chitinMid, 3, 8, 5);
      // Dorsal neck spines
      addLimb(vh, 0, 0.48, -0.34, 0, 0.70, -0.44, 0.032, 0.005, spineBone, 0, 5);
      addLimb(vh, 0, 0.58, -0.10, 0, 0.80, -0.20, 0.030, 0.005, spineBone, 3, 5);

      // Flared Cobra-Chitin Hood Ribs framing the elevated serpent head
      for (const s of [-1, 1]) {
        const p = s < 0 ? 1 : 2;
        addTriPanel(vh, [s * 0.14, 0.62, 0.06], [s * 0.46, 0.56, -0.06], [s * 0.18, 0.30, -0.22], chitinMid, p, 0.028);
        addTriPanel(vh, [s * 0.16, 0.60, 0.08], [s * 0.38, 0.54, -0.03], [s * 0.20, 0.34, -0.18], mawCrimson, p, 0.015);
        for (let r = 0; r < 3; r++) {
          const ry = 0.60 - r * 0.09;
          addLimb(vh, s * 0.14, ry, 0.02 - r * 0.06, s * (0.44 - r * 0.05), ry - 0.04, -0.08 - r * 0.06, 0.022, 0.005, spineBone, p, 5);
        }
        // Glowing bioluminescent hood vents
        addEllipsoid(vh, s * 0.28, 0.50, 0.01, 0.036, 0.024, 0.042, toxicSeam, 4, 6, 4);
      }

      // Elongated Predatory Bug-Serpent Skull
      const hx = 0, hy = 0.58, hz = 0.24;
      addEllipsoid(vh, hx, hy, hz, 0.24, 0.18, 0.32, chitinDark, 3, 10, 7);
      addEllipsoid(vh, hx, hy + 0.12, hz - 0.04, 0.22, 0.08, 0.28, chitinMid, 3, 8, 5);
      // Gaping circular lamprey-worm mouth interior
      addEllipsoid(vh, hx, hy - 0.02, hz + 0.26, 0.15, 0.14, 0.10, mawCrimson, 3, 8, 6);
      // Ring of 10 inward-curving serrated fangs around maw
      for (let f = 0; f < 10; f++) {
        const fa = (f / 10) * Math.PI * 2;
        const fx0 = hx + Math.cos(fa) * 0.13;
        const fy0 = (hy - 0.02) + Math.sin(fa) * 0.12;
        const fx1 = hx + Math.cos(fa) * 0.055;
        const fy1 = (hy - 0.02) + Math.sin(fa) * 0.05;
        addLimb(vh, fx0, fy0, hz + 0.28, fx1, fy1, hz + 0.39, 0.017, 0.003, spineBone, 3, 5);
      }
      // Twin colossal serrated insectoid pincer mandibles + long sweeping antennae + 8 glowing amber eyes
      for (const s of [-1, 1]) {
        const p = s < 0 ? 1 : 2;
        addLimb(vh, s * 0.18, hy - 0.03, hz + 0.16, s * 0.34, hy - 0.06, hz + 0.38, 0.044, 0.026, chitinMid, p, 7);
        addLimb(vh, s * 0.34, hy - 0.06, hz + 0.38, s * 0.15, hy - 0.09, hz + 0.56, 0.026, 0.006, spineBone, p, 7);
        addLimb(vh, s * 0.10, hy + 0.14, hz + 0.12, s * 0.30, hy + 0.28, hz + 0.30, 0.016, 0.009, chitinMid, p, 5);
        addLimb(vh, s * 0.30, hy + 0.28, hz + 0.30, s * 0.44, hy + 0.20, hz + 0.48, 0.009, 0.003, toxicSeam, p, 5);
        addEllipsoid(vh, s * 0.15, hy + 0.06, hz + 0.20, 0.038, 0.030, 0.032, eyeGlow, 4, 6, 4);
        addEllipsoid(vh, s * 0.19, hy + 0.02, hz + 0.14, 0.028, 0.024, 0.026, eyeGlow, 4, 6, 4);
        addEllipsoid(vh, s * 0.09, hy + 0.09, hz + 0.23, 0.026, 0.022, 0.024, eyeGlow, 4, 6, 4);
        addEllipsoid(vh, s * 0.21, hy + 0.07, hz + 0.06, 0.022, 0.018, 0.020, eyeGlow, 4, 6, 4);
      }
      this.entityMeshes.maul_unending = upload(vh);

      // 2. MAUL ELONGATED ARTICULATED BODY SEGMENT (connects seamlessly front-to-back along Z, with overlapping chitin shell, spines & centipede legs!)
      const vs = [];
      // Core muscular elongated serpent torso capsule along Z (-0.42 -> +0.42)
      addLimb(vs, 0, 0.22, -0.44, 0, 0.22, 0.44, 0.24, 0.24, chitinDark, 0, 10);
      // Fleshy pulsing inter-segment ring bulge
      addEllipsoid(vs, 0, 0.23, 0.0, 0.27, 0.22, 0.34, wormFlesh, 0, 10, 6);
      // Overlapping armored dorsal carapace shell plate
      addEllipsoid(vs, 0, 0.36, 0.02, 0.25, 0.10, 0.36, chitinMid, 0, 9, 5);
      // Snake ventral belly scale plate on underside
      addEllipsoid(vs, 0, 0.08, 0.0, 0.22, 0.07, 0.34, bellyScale, 0, 8, 4);
      // Twin serrated dorsal bone spine fins sweeping backward
      addLimb(vs, 0, 0.42, 0.12, 0, 0.64, -0.02, 0.032, 0.005, spineBone, 0, 5);
      addLimb(vs, 0, 0.40, -0.14, 0, 0.58, -0.26, 0.026, 0.005, spineBone, 0, 5);
      // Left & right glowing toxic spiracle glands + articulated centipede legs
      for (const s of [-1, 1]) {
        const p = s < 0 ? 1 : 2;
        addEllipsoid(vs, s * 0.24, 0.28, 0.0, 0.042, 0.032, 0.055, toxicSeam, 4, 6, 4);
        // Front & rear pair of jointed centipede legs per segment
        for (const lz of [-0.14, 0.16]) {
          addLimb(vs, s * 0.22, 0.18, lz, s * 0.44, 0.24, lz + 0.04, 0.032, 0.020, chitinMid, p, 5);
          addLimb(vs, s * 0.44, 0.24, lz + 0.04, s * 0.56, 0.01, lz + 0.10, 0.020, 0.005, spineBone, p, 5);
        }
      }
      this.entityMeshes.maul_segment = upload(vs);

      // 3. MAUL LONG TAPERED VENOMOUS TAIL + RAZOR STINGER
      const vt = [];
      addLimb(vt, 0, 0.20, 0.42, 0, 0.16, 0.0, 0.22, 0.15, chitinDark, 0, 9);
      addLimb(vt, 0, 0.16, 0.0, 0, 0.14, -0.44, 0.15, 0.08, wormFlesh, 2, 8);
      addLimb(vt, 0, 0.14, -0.44, 0, 0.24, -0.82, 0.08, 0.028, chitinMid, 2, 7);
      // Glowing curved venomous tail stinger tip
      addLimb(vt, 0, 0.24, -0.82, 0, 0.42, -1.06, 0.036, 0.005, toxicSeam, 4, 6);
      // Rear spines along tail ridge
      addLimb(vt, 0, 0.28, 0.18, 0, 0.46, 0.06, 0.024, 0.004, spineBone, 0, 5);
      addLimb(vt, 0, 0.22, -0.18, 0, 0.36, -0.30, 0.018, 0.004, spineBone, 2, 5);
      this.entityMeshes.maul_tail = upload(vt);
    }

    // 8. HERO HUMAN MILITARY OPERATOR (Home Menu 3D Diorama: ultra-detailed Special Forces Sgt. Vance smoking a cigarette, gripping his 3D M4A1 SOPMOD!)
    {
      const v = [];
      const bduOlive = [0.22, 0.27, 0.20];
      const bduMid = [0.28, 0.33, 0.25];
      const bduDark = [0.14, 0.17, 0.14];
      const vestCoyote = [0.38, 0.32, 0.23];
      const vestTrim = [0.28, 0.23, 0.17];
      const pouchTan = [0.48, 0.40, 0.29];
      const bootBlack = [0.08, 0.085, 0.095];
      const bootSole = [0.05, 0.055, 0.06];
      const gearCharcoal = [0.14, 0.155, 0.18];
      const steel = [0.42, 0.46, 0.52];
      const brass = [0.76, 0.63, 0.30];
      const skin = [0.71, 0.52, 0.39];
      const skinHi = [0.79, 0.60, 0.46];
      const skinShadow = [0.51, 0.35, 0.26];
      const stubble = [0.26, 0.20, 0.17];
      const hairDark = [0.14, 0.11, 0.09];
      const helmetCol = [0.20, 0.24, 0.18];
      const helmetRail = [0.28, 0.30, 0.26];
      const goggleLens = [0.10, 0.18, 0.24];
      const goggleRim = [0.11, 0.12, 0.14];
      const scarfCol = [0.34, 0.30, 0.25];
      const cigFilter = [0.80, 0.55, 0.26];
      const cigPaper = [0.96, 0.95, 0.91];
      const cigAsh = [0.32, 0.32, 0.35];
      const cigEmber = [1.0, 0.36, 0.04];

      // === COMBAT BOOTS, BLOUSED TROUSERS, KNEEPADS & DROP-LEG RIG ===
      for (const side of [-1, 1]) {
        const bx = side < 0 ? -0.105 : 0.115;
        const bz = side < 0 ? 0.035 : 0.015;
        // Lugged sole + boot heel + reinforced leather toe cap + laced ankle shaft
        addBox(v, bx, 0.012, bz, 0.110, 0.024, 0.195, bootSole, 0);
        addBox(v, bx, 0.036, bz - 0.005, 0.102, 0.042, 0.175, bootBlack, 0);
        addEllipsoid(v, bx, 0.038, bz + 0.072, 0.049, 0.032, 0.048, gearCharcoal, 0, 8, 6);
        addLimb(v, bx, 0.045, bz - 0.025, bx * 0.95, 0.135, bz - 0.02, 0.056, 0.058, bootBlack, 0, 8);
        // Boot lace cross-bars on front shin
        for (let l = 0; l < 3; l++) {
          addBox(v, bx, 0.068 + l * 0.022, bz + 0.036, 0.044, 0.008, 0.012, gearCharcoal, 0);
        }
        // Bloused trouser cuff fold + sculpted calf
        addRing(v, bx * 0.95, 0.142, bz - 0.015, 0.062, 0.018, 'y', bduDark, 0, 10, 5);
        addLimb(v, bx * 0.95, 0.14, bz - 0.015, bx * 0.92, 0.265, bz - 0.005, 0.064, 0.070, bduDark, 0, 9);
        // Articulated hard-shell polymer kneepad + dual elastic leg straps + brass rivets
        addRotBox(v, bx * 0.92, 0.262, bz + 0.048, 0.092, 0.092, 0.042, -0.08, 0, 0, gearCharcoal, 0);
        addBox(v, bx * 0.92, 0.262, bz + 0.066, 0.068, 0.064, 0.016, bootBlack, 0);
        addRing(v, bx * 0.92, 0.285, bz - 0.002, 0.069, 0.009, 'y', bootBlack, 0, 10, 4);
        addRing(v, bx * 0.92, 0.238, bz - 0.004, 0.067, 0.009, 'y', bootBlack, 0, 10, 4);
        // Muscular BDU thighs
        addLimb(v, bx * 0.92, 0.265, bz - 0.005, side * 0.088, 0.47, 0.0, 0.074, 0.084, bduOlive, 0, 9);
      }
      // Right-thigh molded Kydex drop-leg holster + visible pistol grip & slide + retention leg straps
      addRing(v, -0.092, 0.39, 0.005, 0.082, 0.010, 'y', bootBlack, 0, 10, 4);
      addRing(v, -0.094, 0.33, 0.008, 0.078, 0.010, 'y', bootBlack, 0, 10, 4);
      addBox(v, -0.172, 0.365, 0.020, 0.056, 0.118, 0.078, gearCharcoal, 0);
      addRotBox(v, -0.180, 0.428, 0.002, 0.032, 0.064, 0.038, -0.35, 0, 0.08, bootBlack, 0); // sidearm grip
      addBox(v, -0.180, 0.422, 0.042, 0.028, 0.032, 0.072, steel, 0); // sidearm slide
      // Left-thigh pleated cargo pocket + flap + dual mag sub-pouch
      addBox(v, 0.172, 0.355, 0.010, 0.048, 0.115, 0.092, bduDark, 0);
      addBox(v, 0.176, 0.402, 0.010, 0.048, 0.026, 0.095, bduMid, 0);
      addBox(v, 0.176, 0.370, 0.042, 0.024, 0.068, 0.036, pouchTan, 0);

      // === LAYERED BATTLE BELT, COBRA BUCKLE, SHEATHED COMBAT KNIFE & POUCHES ===
      addBox(v, 0.0, 0.468, 0.0, 0.268, 0.092, 0.170, bduDark, 0);
      addBox(v, 0.0, 0.506, 0.0, 0.286, 0.048, 0.188, vestTrim, 0);
      addBox(v, 0.0, 0.506, 0.002, 0.292, 0.030, 0.194, bootBlack, 0);
      // Heavy machined brass/steel COBRA quick-release buckle
      addBox(v, 0.0, 0.506, 0.102, 0.064, 0.042, 0.020, steel, 0);
      addBox(v, 0.0, 0.506, 0.108, 0.044, 0.024, 0.014, brass, 0);
      // Horizontal tactical fixed-blade combat knife sheathed at front-left hip
      addRotBox(v, 0.095, 0.510, 0.104, 0.115, 0.026, 0.024, 0, -0.18, 0.10, bootBlack, 0);
      addRotBox(v, 0.165, 0.518, 0.092, 0.056, 0.024, 0.026, 0, -0.18, 0.10, vestCoyote, 0); // knife handle
      addRotBox(v, 0.136, 0.514, 0.098, 0.012, 0.044, 0.028, 0, -0.18, 0.10, steel, 0); // steel crossguard
      // Hip utility/IFAK & dump pouches
      addBox(v, -0.162, 0.500, 0.030, 0.058, 0.088, 0.078, vestCoyote, 0);
      addBox(v, -0.168, 0.525, 0.030, 0.056, 0.022, 0.080, pouchTan, 0);
      addBox(v, 0.162, 0.498, -0.020, 0.058, 0.092, 0.082, vestCoyote, 0);

      // === SCULPTED BALLISTIC SAPI PLATE CARRIER, MOLLE WEBBING, MAGS, FRAG, CHEM-LIGHTS & ASSAULT PACK ===
      addBox(v, 0.0, 0.642, 0.0, 0.298, 0.255, 0.175, bduOlive, 0);
      // Cummerbund wrap + beveled front/back ballistic armor plates
      addBox(v, 0.0, 0.618, 0.0, 0.305, 0.145, 0.195, vestTrim, 0);
      addBox(v, 0.0, 0.652, 0.012, 0.256, 0.228, 0.208, vestCoyote, 0);
      addRotBox(v, 0.0, 0.752, 0.012, 0.215, 0.058, 0.192, 0, 0, 0, vestCoyote, 0); // angled upper SAPI cut
      // Crisp horizontal MOLLE webbing strips across chest
      for (let row = 0; row < 4; row++) {
        addBox(v, 0.0, 0.578 + row * 0.038, 0.119, 0.242, 0.012, 0.010, vestTrim, 0);
      }
      // Triple curved FDE PMAG pouches with visible magazine tops & retention bungees
      for (const mx of [-0.076, 0.0, 0.076]) {
        const mz = mx === 0 ? 0.128 : 0.123;
        addBox(v, mx, 0.586, mz, 0.054, 0.096, 0.044, pouchTan, 0);
        addBox(v, mx, 0.638, mz - 0.003, 0.044, 0.024, 0.032, gearCharcoal, 0); // exposed mag top
        addBox(v, mx, 0.618, mz + 0.022, 0.050, 0.008, 0.008, bootBlack, 0); // bungee cord
      }
      // Upper chest admin pouch + tactical squad morale patch + clipped M67 frag grenade + twin glowing chem-lights!
      addBox(v, -0.022, 0.708, 0.120, 0.118, 0.054, 0.022, gearCharcoal, 0);
      addBox(v, -0.022, 0.710, 0.132, 0.088, 0.034, 0.008, pouchTan, 0); // velcro patch
      addBox(v, -0.042, 0.716, 0.137, 0.034, 0.016, 0.004, [0.18, 0.25, 0.42], 0); // patch canton
      addBox(v, 0.002, 0.716, 0.137, 0.040, 0.006, 0.004, [0.68, 0.16, 0.16], 0);
      addBox(v, 0.002, 0.704, 0.137, 0.040, 0.006, 0.004, [0.68, 0.16, 0.16], 0);
      // Clipped M67 Frag Grenade with metallic fuse & spoon
      addEllipsoid(v, 0.106, 0.696, 0.120, 0.027, 0.034, 0.027, [0.22, 0.31, 0.20], 0, 9, 7);
      addBox(v, 0.106, 0.732, 0.120, 0.018, 0.018, 0.018, steel, 0);
      addBox(v, 0.120, 0.715, 0.122, 0.008, 0.032, 0.012, brass, 0);
      // Twin tactical chem-lights tucked into shoulder MOLLE (subtle self-illuminated tactical glow!)
      addLimb(v, -0.105, 0.692, 0.122, -0.105, 0.742, 0.122, 0.0055, 0.0055, [0.24, 1.0, 0.38], 4, 6);
      addLimb(v, -0.090, 0.692, 0.122, -0.090, 0.736, 0.122, 0.0050, 0.0050, [1.0, 0.56, 0.10], 4, 6);

      // Heavy padded ballistic shoulder straps + PTT comms push-to-talk box + coiled comms cable
      addBox(v, -0.106, 0.778, 0.010, 0.072, 0.044, 0.168, vestCoyote, 0);
      addBox(v, 0.106, 0.778, 0.010, 0.072, 0.044, 0.168, vestCoyote, 0);
      addBox(v, -0.106, 0.785, 0.055, 0.076, 0.014, 0.022, bootBlack, 0);
      addBox(v, 0.106, 0.752, 0.096, 0.036, 0.044, 0.024, bootBlack, 0); // PTT unit
      addBox(v, 0.106, 0.752, 0.110, 0.018, 0.018, 0.008, [0.85, 0.16, 0.14], 0); // PTT red button
      addLimb(v, 0.115, 0.772, 0.088, 0.112, 0.855, 0.030, 0.006, 0.006, bootBlack, 0, 5); // comms cable

      // PRC-152 tactical radio + whip antenna + sculpted assault backpack with horizontal straps
      addBox(v, 0.135, 0.715, -0.105, 0.058, 0.118, 0.050, gearCharcoal, 0);
      addLimb(v, 0.148, 0.772, -0.110, 0.180, 1.055, -0.135, 0.008, 0.0035, bootBlack, 0, 6);
      addBox(v, 0.0, 0.648, -0.145, 0.230, 0.255, 0.110, bduDark, 0);
      addBox(v, 0.0, 0.700, -0.200, 0.185, 0.105, 0.036, vestTrim, 0);
      addBox(v, 0.0, 0.585, -0.202, 0.195, 0.095, 0.038, bduOlive, 0);
      addBox(v, 0.0, 0.652, -0.210, 0.235, 0.016, 0.022, bootBlack, 0);

      // === SHEMAGH TACTICAL NECK SCARF, DOG-TAGS & MUSCULAR CORDED NECK ===
      addRing(v, 0.0, 0.785, 0.012, 0.072, 0.028, 'y', scarfCol, 0, 12, 6);
      addRing(v, 0.0, 0.768, 0.018, 0.080, 0.024, 'y', vestTrim, 0, 12, 5);
      addLimb(v, 0.0, 0.772, 0.005, 0.0, 0.835, 0.014, 0.055, 0.048, skinShadow, 0, 10);
      // Neck sternocleidomastoid muscle cords + metallic dog tags peeking over collar
      addLimb(v, -0.042, 0.78, 0.035, -0.024, 0.832, 0.042, 0.014, 0.011, skin, 0, 6);
      addLimb(v, 0.042, 0.78, 0.035, 0.024, 0.832, 0.042, 0.014, 0.011, skin, 0, 6);
      addBox(v, 0.016, 0.776, 0.086, 0.020, 0.028, 0.005, steel, 0);

      // === SCULPTED BATTLE-HARDENED FACE (CHEEKBONES, STUBBLE JAW, FURROWED BROW, DEFINED EYES, NOSE, LIPS & SCAR) ===
      addEllipsoid(v, 0.0, 0.876, 0.016, 0.088, 0.104, 0.096, skin, 3, 14, 11);
      // Sculpted cheekbones & square masculine jaw + 5-o'clock stubble beard & chin cleft
      addEllipsoid(v, -0.055, 0.860, 0.068, 0.032, 0.026, 0.032, skinHi, 3, 8, 6);
      addEllipsoid(v, 0.055, 0.860, 0.068, 0.032, 0.026, 0.032, skinHi, 3, 8, 6);
      addEllipsoid(v, 0.0, 0.822, 0.036, 0.068, 0.049, 0.074, stubble, 3, 10, 8);
      addBox(v, 0.0, 0.808, 0.072, 0.058, 0.032, 0.044, stubble, 3); // strong squared chin
      // Sculpted nose bridge, tip & nostrils
      addRotBox(v, 0.0, 0.869, 0.106, 0.022, 0.038, 0.032, -0.22, 0, 0, skinHi, 3);
      addEllipsoid(v, 0.0, 0.854, 0.114, 0.018, 0.012, 0.015, skin, 3, 7, 5);
      // Upper & lower lips clenching the cigarette
      addBox(v, 0.0, 0.836, 0.101, 0.048, 0.011, 0.018, skinShadow, 3);
      addBox(v, 0.0, 0.826, 0.099, 0.044, 0.010, 0.017, [0.56, 0.34, 0.28], 3);
      // Prominent furrowed brow ridge + dark angled eyebrows (steely determined squint!)
      addBox(v, 0.0, 0.896, 0.095, 0.122, 0.022, 0.034, skinShadow, 3);
      addRotBox(v, -0.038, 0.897, 0.108, 0.040, 0.011, 0.012, 0, 0, 0.14, hairDark, 3);
      addRotBox(v, 0.038, 0.897, 0.108, 0.040, 0.011, 0.012, 0, 0, -0.14, hairDark, 3);
      // Crisp recessed eyes: upper eyelids, sclera, steel-blue irises & dark pupils
      for (const s of [-1, 1]) {
        addBox(v, s * 0.037, 0.885, 0.100, 0.032, 0.008, 0.016, skinShadow, 3); // upper lid
        addBox(v, s * 0.037, 0.879, 0.099, 0.027, 0.013, 0.013, [0.88, 0.86, 0.82], 3); // sclera
        addBox(v, s * 0.036, 0.879, 0.105, 0.014, 0.012, 0.008, [0.22, 0.38, 0.50], 3); // iris
        addBox(v, s * 0.036, 0.879, 0.108, 0.007, 0.007, 0.005, [0.04, 0.05, 0.07], 3); // pupil
      }
      // Jagged battle scar across left cheek + subtle pale scar ridge + sculpted ears
      addLimb(v, 0.033, 0.872, 0.104, 0.064, 0.840, 0.088, 0.006, 0.0035, [0.50, 0.18, 0.17], 3, 6);
      addLimb(v, 0.038, 0.870, 0.103, 0.066, 0.842, 0.089, 0.003, 0.002, [0.80, 0.64, 0.54], 3, 5);
      addEllipsoid(v, -0.088, 0.872, 0.012, 0.016, 0.028, 0.018, skinShadow, 3, 7, 5);
      addEllipsoid(v, 0.088, 0.872, 0.012, 0.016, 0.028, 0.018, skinShadow, 3, 7, 5);

      // === HIGH-CUT FAST BALLISTIC HELMET, ARC RAILS, HELMET LIGHT, COMTAC HEADSET + BOOM MIC & FRAMED GOGGLES ===
      addEllipsoid(v, 0.0, 0.924, 0.006, 0.110, 0.086, 0.122, helmetCol, 3, 14, 10);
      addBox(v, 0.0, 0.916, 0.096, 0.160, 0.022, 0.052, helmetCol, 3);
      // Helmet top velcro IR patch + rear counterweight battery pack + side ARC rails
      addBox(v, 0.0, 1.005, 0.005, 0.068, 0.010, 0.095, vestTrim, 3);
      addBox(v, 0.0, 0.915, -0.118, 0.088, 0.048, 0.034, gearCharcoal, 3);
      addBox(v, -0.108, 0.906, 0.020, 0.020, 0.028, 0.104, helmetRail, 3);
      addBox(v, 0.108, 0.906, 0.020, 0.020, 0.028, 0.104, helmetRail, 3);
      // Right-side helmet-mounted tactical strobe/flashlight
      addLimb(v, -0.122, 0.914, -0.015, -0.122, 0.914, 0.075, 0.013, 0.015, gearCharcoal, 3, 8);
      addEllipsoid(v, -0.122, 0.914, 0.078, 0.011, 0.011, 0.006, [0.92, 0.96, 1.0], 4, 6, 5);
      // Peltor ComTac active comms earmuffs + steel rail brackets + articulated boom microphone!
      for (const s of [-1, 1]) {
        addEllipsoid(v, s * 0.106, 0.870, 0.008, 0.028, 0.040, 0.036, gearCharcoal, 3, 9, 7);
        addEllipsoid(v, s * 0.114, 0.870, 0.008, 0.020, 0.030, 0.026, vestCoyote, 3, 7, 5);
        addLimb(v, s * 0.108, 0.902, 0.008, s * 0.116, 0.875, 0.008, 0.006, 0.006, steel, 3, 5);
      }
      // Boom mic sweeping from left earmuff toward corner of his jaw
      addLimb(v, 0.106, 0.858, 0.032, 0.068, 0.834, 0.092, 0.005, 0.004, bootBlack, 3, 5);
      addEllipsoid(v, 0.062, 0.832, 0.098, 0.011, 0.008, 0.009, gearCharcoal, 3, 6, 5);
      // Wilcox G24 NVG mount shroud + bungee retention cords
      addBox(v, 0.0, 0.958, 0.118, 0.048, 0.046, 0.028, gearCharcoal, 3);
      addBox(v, 0.0, 0.958, 0.130, 0.028, 0.028, 0.012, steel, 3);
      // Pushed-up tactical ballistic goggles with sculpted rubber frames, smoked lenses & wrap-around strap!
      addBox(v, -0.044, 0.935, 0.112, 0.062, 0.042, 0.026, goggleRim, 3);
      addBox(v, 0.044, 0.935, 0.112, 0.062, 0.042, 0.026, goggleRim, 3);
      addBox(v, -0.044, 0.935, 0.123, 0.048, 0.028, 0.010, goggleLens, 3);
      addBox(v, 0.044, 0.935, 0.123, 0.048, 0.028, 0.010, goggleLens, 3);
      addBox(v, 0.0, 0.936, 0.116, 0.032, 0.018, 0.022, goggleRim, 3);
      addRing(v, 0.0, 0.932, 0.006, 0.113, 0.010, 'y', bootBlack, 3, 14, 5); // goggle wrap strap
      // 4-point black tactical chinstrap + padded chin cup
      addLimb(v, -0.088, 0.868, 0.025, -0.040, 0.800, 0.068, 0.008, 0.007, bootBlack, 3, 6);
      addLimb(v, 0.088, 0.868, 0.025, 0.040, 0.800, 0.068, 0.008, 0.007, bootBlack, 3, 6);
      addBox(v, 0.0, 0.798, 0.072, 0.062, 0.016, 0.022, gearCharcoal, 3);

      // ===== 3D CIGARETTE CLENCHED IN CORNER OF MOUTH + GLOWING ORANGE EMBER TIP! =====
      addLimb(v, -0.024, 0.830, 0.096, -0.040, 0.826, 0.124, 0.0085, 0.0082, cigFilter, 3, 8);
      addLimb(v, -0.039, 0.826, 0.122, -0.042, 0.8255, 0.127, 0.0088, 0.0088, brass, 3, 7); // gold band
      addLimb(v, -0.040, 0.826, 0.124, -0.072, 0.818, 0.178, 0.0082, 0.0078, cigPaper, 3, 8);
      addLimb(v, -0.072, 0.818, 0.178, -0.079, 0.816, 0.190, 0.0078, 0.0070, cigAsh, 3, 8);
      // Glowing incandescent burning ember tip (Part 4 self-illuminated throbbing orange-red!)
      addEllipsoid(v, -0.082, 0.815, 0.195, 0.0115, 0.0115, 0.0125, cigEmber, 4, 8, 6);

      // ===== MUSCULAR ARMS, ROLLED SLEEVES, TACTICAL WATCH & CARBON-KNUCKLE GLOVES GRIPPING HIS 3D M4A1 =====
      // Right arm: shoulder pad -> bicep sleeve -> rolled cuff -> muscular bare forearm -> tactical glove
      addEllipsoid(v, -0.188, 0.728, 0.0, 0.066, 0.068, 0.066, bduOlive, 0, 10, 8);
      addBox(v, -0.238, 0.722, 0.004, 0.016, 0.056, 0.058, vestTrim, 0); // shoulder velcro patch
      addLimb(v, -0.185, 0.715, 0.0, -0.215, 0.585, 0.055, 0.058, 0.050, bduOlive, 0, 9);
      addRing(v, -0.212, 0.592, 0.052, 0.052, 0.014, 'y', bduDark, 0, 10, 5); // rolled sleeve cuff
      addLimb(v, -0.215, 0.585, 0.055, -0.032, 0.578, 0.125, 0.045, 0.036, skin, 0, 9);
      // Right Mechanix tactical glove + knuckle guard + gripping thumb & fingers
      addEllipsoid(v, -0.022, 0.578, 0.128, 0.042, 0.040, 0.046, bootBlack, 0, 9, 7);
      addBox(v, -0.028, 0.592, 0.148, 0.036, 0.016, 0.026, gearCharcoal, 0); // carbon knuckle guard
      addLimb(v, -0.010, 0.598, 0.135, 0.014, 0.608, 0.155, 0.013, 0.010, bootBlack, 0, 6);

      // Left arm: shoulder pad -> bicep sleeve -> rolled cuff -> muscular forearm -> tactical watch -> support glove
      addEllipsoid(v, 0.188, 0.728, 0.0, 0.066, 0.068, 0.066, bduOlive, 0, 10, 8);
      addBox(v, 0.238, 0.722, 0.004, 0.016, 0.056, 0.058, vestTrim, 0);
      addLimb(v, 0.185, 0.715, 0.0, 0.245, 0.585, 0.095, 0.058, 0.050, bduOlive, 0, 9);
      addRing(v, 0.240, 0.592, 0.090, 0.052, 0.014, 'y', bduDark, 0, 10, 5);
      addLimb(v, 0.245, 0.585, 0.095, 0.172, 0.635, 0.215, 0.045, 0.036, skin, 0, 9);
      // Matte tactical field watch on left wrist with faint glowing green dial!
      addRing(v, 0.186, 0.626, 0.192, 0.039, 0.009, 'z', bootBlack, 0, 10, 5);
      addBox(v, 0.176, 0.646, 0.198, 0.026, 0.012, 0.028, gearCharcoal, 0);
      addBox(v, 0.176, 0.652, 0.198, 0.016, 0.004, 0.016, [0.16, 0.92, 0.42], 4);
      // Left Mechanix glove cradling quad-rail handguard
      addEllipsoid(v, 0.168, 0.638, 0.222, 0.042, 0.040, 0.048, bootBlack, 0, 9, 7);
      addBox(v, 0.176, 0.625, 0.245, 0.038, 0.018, 0.026, gearCharcoal, 0);
      addLimb(v, 0.155, 0.655, 0.232, 0.132, 0.668, 0.248, 0.013, 0.010, bootBlack, 0, 6);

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

    // Multi-fin 3D incandescent muzzle flash star geometry (Part 6, +15% bigger & brighter blast)
    const addMuzzleFlash = (arr, mx, my, mz, scale = 1.0) => {
      const s = scale * 1.15;
      const pushTri = (p0, p1, p2, heat) => {
        arr.push(p0[0], p0[1], p0[2], 0, 0, 1, 1.0, 0.78, 0.28, 6, heat);
        arr.push(p1[0], p1[1], p1[2], 0, 0, 1, 1.0, 0.56, 0.14, 6, heat * 0.52);
        arr.push(p2[0], p2[1], p2[2], 0, 0, 1, 1.0, 0.56, 0.14, 6, heat * 0.52);
      };
      // 8 radial star spikes perpendicular to barrel (alternating primary/secondary rays)
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const rOut = (i % 2 === 0 ? 0.108 : 0.074) * s;
        const rW = (i % 2 === 0 ? 0.023 : 0.017) * s;
        const dx = Math.cos(a), dy = Math.sin(a);
        const px = -dy * rW, py = dx * rW;
        const tip = [mx + dx * rOut, my + dy * rOut, mz - 0.030 * s];
        const b1 = [mx + px, my + py, mz + 0.006 * s];
        const b2 = [mx - px, my - py, mz + 0.006 * s];
        pushTri(b1, b2, tip, i % 2 === 0 ? 0.92 : 0.78);
        pushTri(b2, b1, tip, i % 2 === 0 ? 0.92 : 0.78);
      }
      // Forward supersonic flame jet fins + white-hot core cone
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI;
        const dx = Math.cos(a) * 0.040 * s;
        const dy = Math.sin(a) * 0.040 * s;
        const nose = [mx, my, mz - 0.185 * s];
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

    // Clone pure 3D gun geometry (without operator hands or muzzle flash) onto a bright glowing 3D wall-buy plaque!
    const buildWallDisplay = (gunVerts, boardLen, zCenter, accentCol) => {
      const wv = gunVerts.slice();
      const plateCol = [0.09, 0.11, 0.14];
      const frameCol = [0.22, 0.26, 0.32];
      const pegCol = [0.55, 0.60, 0.68];
      const hotCore = [
        Math.min(1.0, accentCol[0] * 0.55 + 0.55),
        Math.min(1.0, accentCol[1] * 0.55 + 0.55),
        Math.min(1.0, accentCol[2] * 0.55 + 0.55),
      ];
      // Armored steel mounting plaque sitting flush behind the 3D weapon (-X faces wall, +X faces room)
      addBox(wv, -0.072, -0.015, zCenter, 0.026, 0.42, boardLen + 0.08, plateCol, 0, 0.55);
      // Raised steel bevel perimeter rails
      addBox(wv, -0.056, 0.195, zCenter, 0.018, 0.024, boardLen + 0.10, frameCol, 0, 0.82);
      addBox(wv, -0.056, -0.225, zCenter, 0.018, 0.024, boardLen + 0.10, frameCol, 0, 0.82);
      addBox(wv, -0.056, -0.015, zCenter - (boardLen + 0.08) * 0.5, 0.018, 0.42, 0.024, frameCol, 0, 0.82);
      addBox(wv, -0.056, -0.015, zCenter + (boardLen + 0.08) * 0.5, 0.018, 0.42, 0.024, frameCol, 0, 0.82);

      // High-intensity wide HDR emissive neon frame rails + inner glowing light-panel strips (blooms brightly!)
      addBox(wv, -0.042, 0.175, zCenter, 0.016, 0.026, boardLen + 0.04, accentCol, 4, 0.0);
      addBox(wv, -0.042, -0.205, zCenter, 0.016, 0.026, boardLen + 0.04, accentCol, 4, 0.0);
      addBox(wv, -0.042, -0.015, zCenter - (boardLen + 0.02) * 0.5, 0.016, 0.39, 0.026, accentCol, 4, 0.0);
      addBox(wv, -0.042, -0.015, zCenter + (boardLen + 0.02) * 0.5, 0.016, 0.39, 0.026, accentCol, 4, 0.0);
      // Bright luminous center backlight bars behind the 3D weapon silhouette
      addBox(wv, -0.053, 0.045, zCenter, 0.010, 0.042, boardLen - 0.08, hotCore, 4, 0.0);
      addBox(wv, -0.053, -0.075, zCenter, 0.010, 0.042, boardLen - 0.08, hotCore, 4, 0.0);
      // Glowing corner beacon pods so wallbuys catch the eye immediately in dark corridors
      for (const sy of [0.185, -0.215]) {
        for (const sz of [zCenter - (boardLen + 0.04) * 0.5, zCenter + (boardLen + 0.04) * 0.5]) {
          addBox(wv, -0.036, sy, sz, 0.026, 0.036, 0.036, hotCore, 4, 0.0);
        }
      }
      // Steel wall-mount gun cradle pegs holding barrel & receiver
      addCylinderX(wv, -0.060, 0.016, -0.012, zCenter - boardLen * 0.22, 0.009, pegCol, 0, 0.88, 8);
      addCylinderX(wv, -0.060, 0.016, -0.012, zCenter + boardLen * 0.18, 0.009, pegCol, 0, 0.88, 8);
      return upload(wv, { boardLen, zCenter, accentCol });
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

      // Build 3D wall-buy display model (pure gun on steel rack, no hands/flash) & standalone 3D rifle for menu/armory table
      this.heroRifleMesh = upload(v, {});
      this.armoryWeaponMeshes.pulse_rifle = this.heroRifleMesh;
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

      // Build 3D wall-buy & armory table display models (pure shotgun, no hands/flash)
      this.armoryWeaponMeshes.shotgun = upload(v, {});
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

      // Build 3D wall-buy & armory table display models (pure SMG, no hands/flash)
      this.armoryWeaponMeshes.smg = upload(v, {});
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
    // 4B. RPG-7 GRENADE LAUNCHER (3D Shoulder-Fired Rocket Tube + Warhead)
    // =========================================================================
    {
      const v = [];
      const opticY = 0.078;
      const muzzlePos = [0, 0.015, -0.58];
      const tubeGreen = [0.18, 0.24, 0.14];
      const woodGuard = [0.42, 0.24, 0.11];
      const warheadOlive = [0.22, 0.29, 0.16];
      const warheadBand = [0.88, 0.62, 0.12];

      // Main cylindrical steel launch tube + flared rear exhaust bell
      addCylinderZ(v, 0, 0.015, 0.36, -0.42, 0.036, 0.036, gunmetal, 0, 0.78, 16, true, true);
      addCylinderZ(v, 0, 0.015, 0.44, 0.35, 0.052, 0.036, darkSteel, 0, 0.80, 16, false, false, 0.006);
      // Center wooden/heat-shield grip sleeve wrapped around tube
      addCylinderZ(v, 0, 0.015, 0.10, -0.18, 0.044, 0.044, woodGuard, 0, 0.18, 14, true, true);
      // Reinforced steel barrel bands
      addCylinderZ(v, 0, 0.015, 0.115, 0.095, 0.047, 0.047, darkSteel, 0, 0.84, 14, true, true);
      addCylinderZ(v, 0, 0.015, -0.175, -0.195, 0.047, 0.047, darkSteel, 0, 0.84, 14, true, true);
      addCylinderZ(v, 0, 0.015, -0.39, -0.425, 0.043, 0.046, darkSteel, 0, 0.85, 14, true, true);

      // Protruding PG-7V high-explosive warhead loaded into front muzzle!
      addCylinderZ(v, 0, 0.015, -0.41, -0.47, 0.022, 0.048, warheadOlive, 0, 0.42, 14, true, true);
      addCylinderZ(v, 0, 0.015, -0.47, -0.52, 0.048, 0.050, warheadOlive, 0, 0.44, 14, true, true);
      addCylinderZ(v, 0, 0.015, -0.52, -0.59, 0.050, 0.012, tubeGreen, 0, 0.48, 14, true, true);
      // High-visibility yellow explosive hazard stripe + red impact fuze tip
      addCylinderZ(v, 0, 0.015, -0.495, -0.512, 0.051, 0.051, warheadBand, 0, 0.25, 14, true, true);
      addCylinderZ(v, 0, 0.015, -0.585, -0.615, 0.012, 0.005, [0.95, 0.20, 0.08], 4, 0.2, 10, true, true);

      // Dual pistol grips (trigger grip + forward stabilizing grip)
      addRotatedBox(v, 0, -0.068, 0.045, 0.032, 0.095, 0.042, 0.28, 0, 0, woodGuard, 0, 0.14);
      addRotatedBox(v, 0, -0.064, -0.155, 0.030, 0.086, 0.038, -0.12, 0, 0, polymer, 0, 0.10);
      addBox(v, 0, -0.035, 0.015, 0.016, 0.022, 0.055, darkSteel, 0, 0.80);

      // Flip-up iron sight leaf + glowing red/amber aiming post
      addBox(v, 0, 0.066, -0.28, 0.026, 0.048, 0.006, darkSteel, 0, 0.82);
      addBox(v, 0, 0.064, 0.02, 0.024, 0.038, 0.006, darkSteel, 0, 0.82);
      addBox(v, 0, opticY, -0.278, 0.005, 0.012, 0.005, redDot, 4, 0.0);

      // Build 3D wall-buy & armory table display models for RPG-7
      this.armoryWeaponMeshes.rpg = upload(v, {});
      this.wallWeaponMeshes.rpg = buildWallDisplay(v, 1.24, -0.10, [1.0, 0.34, 0.08]);

      // Gloved operator hands
      addTacticalHands(v, [0.005, -0.066, 0.042], [-0.006, -0.060, -0.152], 0);

      // Fiery backblast/muzzle flash cone (Part 6)
      addMuzzleFlash(v, muzzlePos[0], muzzlePos[1], muzzlePos[2], 1.75);

      this.weaponMeshes.rpg = upload(v, {
        opticY,
        muzzlePos,
        hipPos: [0.22, -0.17, -0.34],
        adsZ: -0.22,
        boltTravel: 0.02,
        recoilKickZ: 0.16,
        recoilPitch: 0.28,
      });
    }

    // =========================================================================
    // 4C. DUAL AKIMBO DESERT EAGLES (.50 AE MATTE BLACK + DETAILED 3D SKULLS)
    // =========================================================================
    {
      const v = [];
      const opticY = 0.058;
      const muzzlePos = [0, 0.024, -0.345];
      const obsidianBlack = [0.036, 0.040, 0.048];
      const matteBlack = [0.055, 0.060, 0.070];
      const carbonGrip = [0.030, 0.032, 0.038];
      const skullBone = [0.88, 0.85, 0.79];
      const skullShade = [0.64, 0.61, 0.57];
      const skullSocket = [0.008, 0.008, 0.010];
      const skullEmber = [0.95, 0.14, 0.10];

      // Iconic Desert Eagle heavy triangular-profile fixed barrel + front muzzle crown
      addBox(v, 0, 0.024, -0.185, 0.034, 0.038, 0.285, obsidianBlack, 0, 0.82);
      // Tapered upper barrel bevels (signature Desert Eagle triangular silhouette)
      addRotatedBox(v, -0.014, 0.043, -0.185, 0.014, 0.016, 0.280, 0, 0, 0.58, matteBlack, 0, 0.84);
      addRotatedBox(v, 0.014, 0.043, -0.185, 0.014, 0.016, 0.280, 0, 0, -0.58, matteBlack, 0, 0.84);
      // Top integral weaver rail & compensator ports
      addRailTeeth(v, 0, 0.048, -0.085, -0.295, 0.018, 9, obsidianBlack, 0.86);
      addCylinderZ(v, 0, 0.025, -0.315, -0.345, 0.0125, 0.0125, obsidianBlack, 0, 0.90, 12, true, true, 0.0038);
      // Under-barrel gas cylinder & dust cover
      addBox(v, 0, -0.002, -0.175, 0.032, 0.022, 0.265, matteBlack, 0, 0.78);

      // Heavy reciprocating black machined Desert Eagle slide (Part 1 = blows back on each shot!)
      addBox(v, 0, 0.026, 0.012, 0.038, 0.042, 0.168, obsidianBlack, 1, 0.86);
      addBox(v, 0, 0.047, 0.012, 0.028, 0.009, 0.164, matteBlack, 1, 0.88);
      // Rear angled slide serrations (both sides)
      for (let i = 0; i < 6; i++) {
        const sz = 0.042 + i * 0.009;
        addRotatedBox(v, -0.0195, 0.025, sz, 0.003, 0.030, 0.004, 0.22, 0, 0, matteBlack, 1, 0.90);
        addRotatedBox(v, 0.0195, 0.025, sz, 0.003, 0.030, 0.004, 0.22, 0, 0, matteBlack, 1, 0.90);
      }
      // Combat night sights (rear twin dots + front tritium blade)
      addBox(v, -0.009, 0.054, 0.082, 0.006, 0.010, 0.012, obsidianBlack, 1, 0.84);
      addBox(v, 0.009, 0.054, 0.082, 0.006, 0.010, 0.012, obsidianBlack, 1, 0.84);
      addBox(v, 0, 0.054, -0.312, 0.005, 0.012, 0.016, obsidianBlack, 0, 0.84);
      addBox(v, -0.009, 0.056, 0.089, 0.0028, 0.0028, 0.002, [0.35, 0.95, 0.45], 4, 0.0);
      addBox(v, 0.009, 0.056, 0.089, 0.0028, 0.0028, 0.002, [0.35, 0.95, 0.45], 4, 0.0);
      addBox(v, 0, 0.057, -0.304, 0.0032, 0.0032, 0.002, redDot, 4, 0.0);

      // Detailed 3D Sculpted Skull relief helper (places an intricate raised 3D skull on any side panel!)
      const addDetailed3DSkull = (sideSign, xFace, cy, cz, scale, partId) => {
        const ox = sideSign * 0.0022 * scale;
        const oxDeep = sideSign * 0.0038 * scale;
        // Domed cranium & forehead plate
        addBox(v, xFace + ox, cy + 0.0075 * scale, cz, 0.0048 * scale, 0.0135 * scale, 0.0185 * scale, skullBone, partId, 0.62);
        addBox(v, xFace + ox * 0.85, cy + 0.0125 * scale, cz, 0.0042 * scale, 0.0065 * scale, 0.0145 * scale, skullBone, partId, 0.64);
        // Sculpted brow ridge + zygomatic cheekbones
        addBox(v, xFace + oxDeep, cy + 0.0052 * scale, cz, 0.0036 * scale, 0.0032 * scale, 0.0195 * scale, skullBone, partId, 0.66);
        addBox(v, xFace + oxDeep, cy - 0.0025 * scale, cz - 0.0075 * scale, 0.0038 * scale, 0.0055 * scale, 0.0055 * scale, skullShade, partId, 0.58);
        addBox(v, xFace + oxDeep, cy - 0.0025 * scale, cz + 0.0075 * scale, 0.0038 * scale, 0.0055 * scale, 0.0055 * scale, skullShade, partId, 0.58);
        // Sunken dark eye sockets + fierce crimson/ember pinpoint pupils!
        addBox(v, xFace + oxDeep * 1.15, cy + 0.0012 * scale, cz - 0.0048 * scale, 0.0024 * scale, 0.0052 * scale, 0.0052 * scale, skullSocket, partId, 0.15);
        addBox(v, xFace + oxDeep * 1.15, cy + 0.0012 * scale, cz + 0.0048 * scale, 0.0024 * scale, 0.0052 * scale, 0.0052 * scale, skullSocket, partId, 0.15);
        addBox(v, xFace + oxDeep * 1.32, cy + 0.0012 * scale, cz - 0.0048 * scale, 0.0016 * scale, 0.0019 * scale, 0.0019 * scale, skullEmber, 4, 0.0);
        addBox(v, xFace + oxDeep * 1.32, cy + 0.0012 * scale, cz + 0.0048 * scale, 0.0016 * scale, 0.0019 * scale, 0.0019 * scale, skullEmber, 4, 0.0);
        // Nasal cavity (inverted triangular dark slit)
        addBox(v, xFace + oxDeep * 1.15, cy - 0.0042 * scale, cz, 0.0024 * scale, 0.0045 * scale, 0.0032 * scale, skullSocket, partId, 0.15);
        // Maxilla & clenched 5-tooth jawbone grille!
        addBox(v, xFace + ox, cy - 0.0095 * scale, cz, 0.0042 * scale, 0.0068 * scale, 0.0128 * scale, skullBone, partId, 0.60);
        for (let t = -2; t <= 2; t++) {
          addBox(v, xFace + oxDeep * 1.12, cy - 0.0112 * scale, cz + t * 0.0026 * scale, 0.0022 * scale, 0.0042 * scale, 0.0016 * scale, skullBone, partId, 0.65);
          if (t < 2) {
            addBox(v, xFace + oxDeep * 1.18, cy - 0.0112 * scale, cz + (t + 0.5) * 0.0026 * scale, 0.0018 * scale, 0.0040 * scale, 0.0009 * scale, skullSocket, partId, 0.12);
          }
        }
        // Crossed bone filigree bars behind the skull
        addRotatedBox(v, xFace + ox * 0.55, cy, cz, 0.0024 * scale, 0.0030 * scale, 0.032 * scale, 0.52, 0, 0, skullShade, partId, 0.56);
        addRotatedBox(v, xFace + ox * 0.55, cy, cz, 0.0024 * scale, 0.0030 * scale, 0.032 * scale, -0.52, 0, 0, skullShade, partId, 0.56);
      };

      // Sculpt detailed 3D skulls onto BOTH sides of the black Desert Eagle barrel & slide!
      addDetailed3DSkull(-1, -0.0172, 0.024, -0.175, 1.18, 0);
      addDetailed3DSkull(1, 0.0172, 0.024, -0.175, 1.18, 0);
      addDetailed3DSkull(-1, -0.0192, 0.026, -0.015, 0.96, 1);
      addDetailed3DSkull(1, 0.0192, 0.026, -0.015, 0.96, 1);

      // Lower frame, beaver-tail, skeletonized hammer, squared trigger guard & trigger
      addBox(v, 0, -0.004, 0.010, 0.034, 0.024, 0.165, obsidianBlack, 0, 0.80);
      addRotatedBox(v, 0, 0.014, 0.098, 0.012, 0.022, 0.016, -0.45, 0, 0, matteBlack, 0, 0.86);
      addBox(v, 0, -0.032, -0.048, 0.016, 0.006, 0.068, obsidianBlack, 0, 0.82);
      addBox(v, 0, -0.018, -0.080, 0.016, 0.030, 0.008, obsidianBlack, 0, 0.82);
      addRotatedBox(v, 0, -0.018, -0.038, 0.007, 0.022, 0.008, 0.25, 0, 0, [0.35, 0.38, 0.42], 0, 0.90);

      // Heavy angled Desert Eagle black grip + skull medallions on grip panels
      addRotatedBox(v, 0, -0.068, 0.038, 0.036, 0.118, 0.056, 0.26, 0, 0, carbonGrip, 0, 0.18);
      addDetailed3DSkull(-1, -0.0185, -0.068, 0.038, 0.86, 0);
      addDetailed3DSkull(1, 0.0185, -0.068, 0.038, 0.86, 0);

      // Extended .50 AE black steel magazine (Part 3 = drops smoothly on reload!)
      addRotatedBox(v, 0, -0.095, 0.045, 0.028, 0.095, 0.044, 0.26, 0, 0, matteBlack, 3, 0.82);
      addBox(v, 0, -0.132, 0.055, 0.034, 0.014, 0.052, obsidianBlack, 3, 0.78);

      // Save standalone Desert Eagle display mesh (no hand/flash) for the Armory Weapons Table
      this.armoryWeaponMeshes.deagle_akimbo = upload(v, {});

      // Single tactical gloved hand + forearm holding the Desert Eagle
      const gloveCol = [0.095, 0.105, 0.115];
      const sleeveCol = [0.22, 0.25, 0.19];
      addRotatedBox(v, 0.002, -0.072, 0.036, 0.048, 0.066, 0.058, 0.26, 0, 0, gloveCol, 0, 0.12);
      addRotatedBox(v, 0.014, -0.125, 0.145, 0.058, 0.060, 0.220, 0.34, 0.08, 0, sleeveCol, 0, 0.08);

      // Powerful .50 AE 3D muzzle flash cone (Part 6) — +50% larger blast flash
      addMuzzleFlash(v, muzzlePos[0], muzzlePos[1], muzzlePos[2], 2.22);

      this.weaponMeshes.deagle_akimbo = upload(v, {
        opticY,
        muzzlePos,
        hipPos: [0.22, -0.155, -0.34],
        adsZ: -0.26,
        boltTravel: 0.052,
        recoilKickZ: 0.095,
        recoilPitch: 0.30,
        akimbo: true,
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
      // Save standalone Combat Knife display mesh (no hand) for the Armory Weapons Table
      this.armoryWeaponMeshes.melee = upload(v, {});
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

    // =========================================================================
    // 6. RED STEEL JERRYCAN / GAS CAN (3D Gas Pour & Throw Viewmodel)
    // =========================================================================
    {
      const v = [];
      const jerryRed = [0.76, 0.10, 0.08];
      const jerryDark = [0.46, 0.05, 0.05];
      const spoutYellow = [0.95, 0.74, 0.14];
      const gloveCol = [0.10, 0.11, 0.12];
      // Main stamped red steel jerrycan body
      addBox(v, 0, -0.02, -0.18, 0.12, 0.21, 0.16, jerryRed, 0, 0.55);
      // Recessed dark side panels + stamped X-ribs
      addBox(v, 0.062, -0.02, -0.18, 0.008, 0.16, 0.12, jerryDark, 0, 0.45);
      addBox(v, -0.062, -0.02, -0.18, 0.008, 0.16, 0.12, jerryDark, 0, 0.45);
      addRotatedBox(v, 0.065, -0.02, -0.18, 0.008, 0.14, 0.018, 0.68, 0, 0, jerryRed, 0, 0.65);
      addRotatedBox(v, 0.065, -0.02, -0.18, 0.008, 0.14, 0.018, -0.68, 0, 0, jerryRed, 0, 0.65);
      // Top carry handle & collar
      addBox(v, 0, 0.11, -0.16, 0.036, 0.024, 0.13, jerryDark, 0, 0.60);
      addBox(v, 0, 0.095, -0.105, 0.032, 0.035, 0.024, jerryDark, 0, 0.60);
      addBox(v, 0, 0.095, -0.215, 0.032, 0.035, 0.024, jerryDark, 0, 0.60);
      // Angled yellow pouring nozzle & cap
      addRotatedBox(v, 0, 0.135, -0.265, 0.026, 0.026, 0.11, -0.58, 0, 0, spoutYellow, 0, 0.35);
      addBox(v, 0, 0.098, -0.235, 0.038, 0.022, 0.038, darkSteel, 0, 0.80);
      // Gloved operator hands & BDU forearms gripping handle & base
      addBox(v, 0.01, 0.115, -0.155, 0.066, 0.056, 0.075, gloveCol, 0, 0.08);
      addRotatedBox(v, 0.065, 0.055, -0.01, 0.072, 0.068, 0.24, -0.22, -0.24, 0, olive, 0, 0.08);
      addBox(v, -0.055, -0.075, -0.135, 0.058, 0.056, 0.072, gloveCol, 0, 0.08);
      addRotatedBox(v, -0.115, -0.135, 0.01, 0.070, 0.066, 0.22, -0.18, 0.26, 0, olive, 0, 0.08);
      this.weaponMeshes.gas_can = upload(v, {
        opticY: 0,
        muzzlePos: [0, 0.16, -0.32],
        hipPos: [0.06, -0.16, -0.36],
        adsZ: -0.36,
        boltTravel: 0,
        recoilKickZ: 0,
        recoilPitch: 0,
      });
    }

    // =========================================================================
    // 7. SGT. VANCE'S GLOVED HAND + LIT CIGARETTE (Cigarette Flick Viewmodel)
    // =========================================================================
    {
      const v = [];
      const gloveCol = [0.10, 0.11, 0.12];
      const filterTan = [0.84, 0.54, 0.22];
      const paperWhite = [0.95, 0.94, 0.90];
      const emberHot = [2.4, 0.72, 0.12];
      // Gloved hand + thumb & two fingers pinching the cigarette
      addBox(v, 0.01, -0.01, -0.08, 0.062, 0.054, 0.082, gloveCol, 0, 0.08);
      addRotatedBox(v, -0.014, 0.018, -0.135, 0.018, 0.018, 0.065, -0.12, 0.18, 0, gloveCol, 0, 0.08);
      addRotatedBox(v, 0.016, 0.016, -0.132, 0.018, 0.018, 0.062, -0.12, -0.12, 0, gloveCol, 0, 0.08);
      // BDU sleeve forearm
      addRotatedBox(v, 0.045, -0.058, 0.075, 0.072, 0.066, 0.24, -0.24, -0.22, 0, olive, 0, 0.08);
      // Lit cigarette (tan filter + white paper + blazing glowing ember tip!)
      addRotatedBox(v, -0.002, 0.028, -0.155, 0.011, 0.011, 0.026, -0.18, 0.12, 0, filterTan, 0, 0.05);
      addRotatedBox(v, -0.006, 0.036, -0.195, 0.010, 0.010, 0.058, -0.18, 0.12, 0, paperWhite, 0, 0.05);
      addRotatedBox(v, -0.009, 0.043, -0.228, 0.012, 0.012, 0.014, -0.18, 0.12, 0, emberHot, 3, 0.95);
      this.weaponMeshes.cigarette_hand = upload(v, {
        opticY: 0,
        muzzlePos: [-0.01, 0.045, -0.235],
        hipPos: [0.08, -0.12, -0.30],
        adsZ: -0.30,
        boltTravel: 0,
        recoilKickZ: 0,
        recoilPitch: 0,
      });
    }

    // =========================================================================
    // 8. 3D 5-TIER BALLISTIC SHIELD VEST DISPLAY STATION (25% BIGGER, BLUE BAY + HOVERING BLACK DETAILED VEST)
    // =========================================================================
    {
      const v = [];
      const rackSteel = [0.10, 0.13, 0.18];
      const rackTrim = [0.22, 0.28, 0.36];
      const blueBack = [0.06, 0.32, 0.85];
      const shieldBlue = [0.12, 0.62, 1.0];
      const shieldCyan = [0.18, 0.86, 1.0];
      const shieldBright = [0.68, 0.96, 1.0];

      // Armored display chamber frame sitting on the enlarged pedestal beside the Armory Box
      addBox(v, 0, 0.88, 0.38, 1.62, 1.76, 0.12, rackSteel, 0, 0.68);
      addBox(v, 0, 1.76, 0.28, 1.70, 0.10, 0.30, rackTrim, 0, 0.84);
      addBox(v, -0.82, 0.88, 0.28, 0.10, 1.76, 0.30, rackTrim, 0, 0.84);
      addBox(v, 0.82, 0.88, 0.28, 0.10, 1.76, 0.30, rackTrim, 0, 0.84);
      // Radiant electric-blue holographic backlight panel behind the hovering black vest
      addBox(v, 0, 0.86, 0.29, 1.42, 1.48, 0.03, blueBack, 4, 0.0);
      addBox(v, 0, 0.86, 0.26, 1.12, 1.18, 0.02, shieldBlue, 4, 0.0);
      // Glowing electric-blue/cyan perimeter light rails around the Shield Vest Station
      addBox(v, 0, 1.68, 0.16, 1.54, 0.05, 0.05, shieldCyan, 4, 0.0);
      addBox(v, 0, 0.06, 0.16, 1.54, 0.05, 0.05, shieldCyan, 4, 0.0);
      addBox(v, -0.75, 0.88, 0.16, 0.05, 1.66, 0.05, shieldCyan, 4, 0.0);
      addBox(v, 0.75, 0.88, 0.16, 0.05, 1.66, 0.05, shieldCyan, 4, 0.0);
      // Anti-gravity magnetic levitation emitter pad at bottom center (no pole — vest hovers freely!)
      addBox(v, 0, 0.05, -0.02, 0.76, 0.08, 0.62, rackTrim, 0, 0.86);
      addBox(v, 0, 0.10, -0.02, 0.56, 0.03, 0.44, shieldCyan, 4, 0.0);
      addBox(v, 0, 0.12, -0.02, 0.34, 0.02, 0.28, shieldBright, 4, 0.0);

      // 5 glowing horizontal Shield Tier Indicator Bars displayed across the top header!
      for (let t = 0; t < 5; t++) {
        const bx = -0.50 + t * 0.25;
        addBox(v, bx, 1.54, 0.12, 0.19, 0.095, 0.06, shieldBright, 4, 0.0);
      }

      this.shieldVestMesh = upload(v, {});
    }

    // 8B. HOVERING CLEAR 3D BLACK DETAILED TACTICAL BALLISTIC VEST (floats & gently rotates inside the blue bay!)
    {
      const v = [];
      const jetBlack = [0.05, 0.055, 0.065];       // Deep matte tactical black Cordura carrier
      const carbonPlate = [0.09, 0.10, 0.115];     // Hard ceramic SAPI armor plates
      const gunmetalTrim = [0.22, 0.24, 0.28];     // Crisp metallic buckles, D-rings & plate bevels
      const webbingBlack = [0.13, 0.14, 0.16];     // Raised horizontal MOLLE webbing strips
      const kevlarStitch = [0.17, 0.185, 0.21];    // Subtle edge highlights so every detail is crystal clear
      const buckleSteel = [0.46, 0.50, 0.56];      // Metallic shoulder quick-release clasps

      // Core armored black torso carrier (centered at y = 0 for clean hover rotation)
      addBox(v, 0, 0.0, 0.0, 0.68, 0.72, 0.26, jetBlack, 0, 0.22);
      // Sculpted front & rear SAPI ballistic ceramic plates with tapered upper chest cut
      addBox(v, 0, -0.02, -0.145, 0.52, 0.56, 0.065, carbonPlate, 0, 0.52);
      addBox(v, 0, 0.28, -0.14, 0.38, 0.14, 0.06, carbonPlate, 0, 0.52);
      addBox(v, 0, -0.02, 0.145, 0.52, 0.56, 0.065, carbonPlate, 0, 0.52);
      addBox(v, 0, 0.28, 0.14, 0.38, 0.14, 0.06, carbonPlate, 0, 0.52);
      // Crisp beveled plate frame edges for sharp 3D silhouette readability against the blue glow
      addBox(v, 0, 0.0, -0.182, 0.44, 0.46, 0.014, kevlarStitch, 0, 0.62);
      addBox(v, 0, 0.0, 0.182, 0.44, 0.46, 0.014, kevlarStitch, 0, 0.62);

      // Detailed horizontal MOLLE webbing rows across front chest & lower abdomen
      for (let row = 0; row < 5; row++) {
        const wy = -0.22 + row * 0.095;
        addBox(v, 0, wy, -0.192, 0.46, 0.028, 0.018, webbingBlack, 0, 0.30);
        addBox(v, 0, wy, 0.192, 0.46, 0.028, 0.018, webbingBlack, 0, 0.30);
      }
      // Upper chest tactical Velcro ID panel & drag handle on back
      addBox(v, 0, 0.22, -0.186, 0.28, 0.10, 0.02, gunmetalTrim, 0, 0.42);
      addBox(v, 0, 0.30, 0.185, 0.20, 0.04, 0.035, gunmetalTrim, 0, 0.65);

      // Padded black tactical shoulder straps with metallic quick-release buckles & armored collar guard
      for (const s of [-1, 1]) {
        addBox(v, s * 0.24, 0.40, 0.0, 0.16, 0.12, 0.32, jetBlack, 0, 0.20);
        addBox(v, s * 0.24, 0.465, 0.0, 0.13, 0.03, 0.28, gunmetalTrim, 0, 0.55);
        // Front quick-release metallic buckle clasp
        addBox(v, s * 0.22, 0.31, -0.165, 0.085, 0.075, 0.04, buckleSteel, 0, 0.88);
        // Side ballistic cummerbunds + rigid side SAPI plate pouches
        addBox(v, s * 0.37, -0.12, 0.0, 0.09, 0.34, 0.24, carbonPlate, 0, 0.42);
        addBox(v, s * 0.42, -0.12, 0.0, 0.025, 0.24, 0.18, webbingBlack, 0, 0.30);
      }
      // Sculpted armored throat & rear neck collar guard
      addBox(v, 0, 0.38, 0.12, 0.34, 0.13, 0.07, carbonPlate, 0, 0.46);
      addBox(v, 0, 0.36, -0.12, 0.26, 0.08, 0.05, gunmetalTrim, 0, 0.46);

      // 3 detailed front tactical black magazine/utility pouches with retention flaps & metal snaps
      for (const px of [-0.17, 0.0, 0.17]) {
        addBox(v, px, -0.18, -0.22, 0.135, 0.22, 0.075, jetBlack, 0, 0.20);
        addBox(v, px, -0.09, -0.258, 0.125, 0.06, 0.022, gunmetalTrim, 0, 0.48);
        addBox(v, px, -0.12, -0.268, 0.03, 0.03, 0.015, buckleSteel, 0, 0.90);
      }

      // Lower groin ballistic armor flap
      addBox(v, 0, -0.42, -0.12, 0.34, 0.14, 0.06, carbonPlate, 0, 0.44);

      this.shieldVestHoverMesh = upload(v, {});
    }

    // 8C. CLEAR 3D REVIVAL BANDAGE (SQUARE-SHAPED STERILE WHITE PAD WITH BOLD RED ADDITION-SIGN CROSS '+')
    {
      const v = [];
      const sterileWhite = [0.97, 0.98, 1.0];      // Crisp pure sterile medical white
      const gauzeEdge = [0.85, 0.88, 0.92];        // Subtle beveled square gauze border for sharp 3D depth
      const cornerClip = [0.76, 0.80, 0.86];       // Sealed sterile bandage corner seams
      const redCross = [0.92, 0.06, 0.10];         // Bold bright medical crimson-red '+' cross
      const redCrossEmissive = [1.0, 0.12, 0.16];  // Glowing red cross trim so it reads unmistakably in dark horror lighting

      // Main square-shaped white 3D bandage block (centered at origin for clean hover rotation)
      addBox(v, 0, 0, 0, 0.66, 0.66, 0.18, sterileWhite, 0, 0.15);
      // Outer crisp square bandage seam frame (gives unmistakable square pillowed bandage silhouette)
      addBox(v, 0, 0, 0, 0.72, 0.72, 0.11, gauzeEdge, 0, 0.10);
      // Subtle sterile white corner seal tabs
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          addBox(v, sx * 0.27, sy * 0.27, 0, 0.12, 0.12, 0.195, cornerClip, 0, 0.18);
        }
      }
      // Bold raised RED CROSS like an addition sign ('+') on BOTH front (-Z) and back (+Z) faces
      for (const sz of [-1, 1]) {
        const zFace = sz * 0.102;
        // Vertical bar of '+'
        addBox(v, 0, 0, zFace, 0.145, 0.44, 0.036, redCross, 4, 0.0);
        // Horizontal bar of '+'
        addBox(v, 0, 0, zFace, 0.44, 0.145, 0.036, redCross, 4, 0.0);
        // Crisp inner bright-red core highlight
        addBox(v, 0, 0, zFace + sz * 0.012, 0.105, 0.38, 0.018, redCrossEmissive, 4, 0.0);
        addBox(v, 0, 0, zFace + sz * 0.012, 0.38, 0.105, 0.018, redCrossEmissive, 4, 0.0);
      }
      // Clean red cross band accent along top edge
      addBox(v, 0, 0.34, 0, 0.14, 0.025, 0.14, redCross, 4, 0.0);

      this.revivalBandageMesh = upload(v, {});
    }

    // 8D. LONGISH 3D TACTICAL ARMORY WEAPONS TABLE (6.6m STEEL WORKBENCH + CRADLES + AMMO RACK — REPLACES ARMORY BOX)
    {
      const v = [];
      const tableSteel = [0.16, 0.18, 0.21];      // Heavy brushed gunmetal tabletop & structural frame
      const tableDark = [0.09, 0.105, 0.125];     // Deep matte steel under-frame & leg columns
      const tableTrim = [0.30, 0.34, 0.39];       // Machined bright steel edge trim & bolted brackets
      const rubberMat = [0.075, 0.082, 0.092];    // Non-slip dark gunsmithing workbench mat
      const foamTray = [0.11, 0.12, 0.14];        // Beveled tactical foam tray for Dual Desert Eagles & Knife
      const ammoOlive = [0.22, 0.28, 0.18];       // Military olive steel ammo cans
      const gasRed = [0.74, 0.10, 0.09];          // Red fuel canister on lower rack
      const brassClip = [0.82, 0.66, 0.24];       // Brass latches & cartridge tips
      const amberGlow = [1.0, 0.68, 0.14];        // Warm amber tactical armory LED strip
      const screenAmber = [1.0, 0.78, 0.24];      // Illuminated armory requisition pad

      const W = 6.60;
      const D = 1.50;
      const topY = 0.985;

      // 1) Heavy beveled armored steel tabletop slab (top surface at y = 1.03)
      addBox(v, 0, topY, 0, W, 0.088, D, tableSteel, 0, 0.76);
      // Machined perimeter steel bumper rails framing the tabletop
      addBox(v, 0, topY + 0.012, -D * 0.5 - 0.012, W + 0.04, 0.056, 0.036, tableTrim, 0, 0.86);
      addBox(v, 0, topY + 0.012,  D * 0.5 + 0.012, W + 0.04, 0.056, 0.036, tableTrim, 0, 0.86);
      addBox(v, -W * 0.5 - 0.012, topY + 0.012, 0, 0.036, 0.056, D + 0.04, tableTrim, 0, 0.86);
      addBox(v,  W * 0.5 + 0.012, topY + 0.012, 0, 0.036, 0.056, D + 0.04, tableTrim, 0, 0.86);
      // Matte dark tactical rubber gunsmithing workbench mat inlaid on top (y = 1.036)
      addBox(v, 0, 1.034, 0, W - 0.24, 0.014, D - 0.22, rubberMat, 0, 0.12);
      // Subtle machined station divider lines across the tabletop mat
      for (const sx of [-1.76, -0.48, 0.62, 1.62]) {
        addBox(v, sx, 1.042, 0, 0.022, 0.004, D - 0.30, tableTrim, 0, 0.72);
      }
      // Warm amber glowing front tactical work-edge LED strip (unmistakable armory workbench glow)
      addBox(v, 0, topY + 0.010, -D * 0.5 - 0.032, W - 0.20, 0.020, 0.014, amberGlow, 4, 0.0);
      for (const sx of [-W * 0.48, 0, W * 0.48]) {
        addBox(v, sx, topY + 0.010, -D * 0.5 - 0.036, 0.12, 0.032, 0.020, screenAmber, 4, 0.0);
      }

      // 2) Open-frame heavy steel table legs (6 sturdy I-column legs — open air visible beneath table!)
      const legXs = [-3.08, 0.0, 3.08];
      const legZs = [-0.62, 0.62];
      for (const lx of legXs) {
        for (const lz of legZs) {
          addBox(v, lx, 0.47, lz, 0.115, 0.94, 0.115, tableDark, 0, 0.72);
          // Bolted steel floor footplate
          addBox(v, lx, 0.022, lz, 0.23, 0.044, 0.23, tableTrim, 0, 0.84);
          // Upper gusset collar under tabletop
          addBox(v, lx, 0.89, lz, 0.17, 0.09, 0.17, tableTrim, 0, 0.80);
        }
        // Front-to-back lower steel cross-brace between leg pair
        addBox(v, lx, 0.26, 0, 0.075, 0.065, 1.24, tableDark, 0, 0.74);
      }
      // Longitudinal steel under-table apron rails & lower shelf rails
      for (const lz of legZs) {
        addBox(v, 0, 0.90, lz, W - 0.36, 0.075, 0.065, tableDark, 0, 0.76);
        addBox(v, 0, 0.26, lz, W - 0.36, 0.055, 0.055, tableDark, 0, 0.76);
      }
      // Slatted industrial steel lower storage shelf (y = 0.28)
      for (let s = -2; s <= 2; s++) {
        addBox(v, 0, 0.285, s * 0.21, W - 0.48, 0.024, 0.15, tableSteel, 0, 0.70);
      }

      // 3) Military ordnance gear stowed cleanly on the lower shelf
      // Two olive steel ammo cans on left lower shelf
      for (const ax of [-2.35, -1.82]) {
        addBox(v, ax, 0.43, 0.05, 0.42, 0.26, 0.24, ammoOlive, 0, 0.46);
        addBox(v, ax, 0.568, 0.05, 0.44, 0.032, 0.26, tableDark, 0, 0.68);
        addBox(v, ax, 0.51, -0.078, 0.08, 0.07, 0.024, brassClip, 0, 0.88);
      }
      // Reinforced black rifle transit case on center lower shelf
      addBox(v, -0.45, 0.37, 0.06, 1.18, 0.15, 0.42, tableDark, 0, 0.32);
      addBox(v, -0.45, 0.45, 0.06, 1.16, 0.024, 0.40, tableSteel, 0, 0.52);
      for (const lx of [-0.82, -0.45, -0.08]) {
        addBox(v, lx, 0.39, -0.155, 0.07, 0.06, 0.022, tableTrim, 0, 0.86);
      }
      // Red tactical gas canister + spare olive ammo crate on right lower shelf
      addBox(v, 1.25, 0.48, 0.04, 0.28, 0.37, 0.18, gasRed, 0, 0.44);
      addBox(v, 1.25, 0.68, 0.04, 0.18, 0.05, 0.06, gasRed, 0, 0.44);
      addBox(v, 1.34, 0.69, 0.04, 0.05, 0.07, 0.05, brassClip, 0, 0.86);
      addBox(v, 2.25, 0.44, 0.04, 0.56, 0.28, 0.32, ammoOlive, 0, 0.46);
      addBox(v, 2.25, 0.59, 0.04, 0.58, 0.035, 0.34, tableDark, 0, 0.68);

      // 4) Tabletop steel gun-display cradles so each weapon sits angled proudly toward the player
      const addGunCradle = (cx, cz, span, height) => {
        // Low beveled steel base rail with amber accent
        addBox(v, cx, 1.052, cz, span + 0.16, 0.022, 0.24, tableDark, 0, 0.78);
        addBox(v, cx, 1.064, cz - 0.105, span + 0.08, 0.010, 0.016, amberGlow, 4, 0.0);
        // Twin steel V-rest support posts
        for (const side of [-1, 1]) {
          const px = cx + side * span * 0.42;
          addBox(v, px, 1.06 + height * 0.5, cz, 0.042, height, 0.052, tableTrim, 0, 0.84);
          addBox(v, px, 1.06 + height, cz - 0.028, 0.046, 0.038, 0.022, tableTrim, 0, 0.86);
          addBox(v, px, 1.06 + height, cz + 0.028, 0.046, 0.052, 0.022, tableTrim, 0, 0.86);
        }
      };
      // Cradles matching M4A1 (-2.42), Shotgun (-1.10), SMG (+0.08), and RPG-7 (+2.38)
      addGunCradle(-2.42, 0.08, 0.56, 0.12);
      addGunCradle(-1.10, 0.08, 0.56, 0.12);
      addGunCradle( 0.08, 0.04, 0.42, 0.13);
      addGunCradle( 2.38, 0.06, 0.70, 0.16);

      // Raised tactical foam display tray for Dual .50 AE Desert Eagles & Combat Knife (+1.05)
      addBox(v, 1.05, 1.058, -0.04, 0.84, 0.036, 0.92, foamTray, 0, 0.22);
      addBox(v, 1.05, 1.078, -0.49, 0.84, 0.012, 0.020, amberGlow, 4, 0.0);

      // Tabletop tactical detail props: compact glowing requisition tablet + spare magazines + frag grenades
      addRotatedBox(v, -3.02, 1.11, -0.44, 0.34, 0.20, 0.03, -0.42, 0.28, 0, tableDark, 0, 0.72);
      addRotatedBox(v, -3.01, 1.115, -0.452, 0.28, 0.145, 0.012, -0.42, 0.28, 0, screenAmber, 4, 0.0);
      // Spare rifle mags & brass ammo box on back-left tabletop
      addBox(v, -2.92, 1.07, 0.38, 0.24, 0.075, 0.15, ammoOlive, 0, 0.52);
      addBox(v, -2.55, 1.055, -0.46, 0.18, 0.032, 0.07, tableDark, 0, 0.50);
      addBox(v, -2.55, 1.055, -0.35, 0.18, 0.032, 0.07, tableDark, 0, 0.50);
      addBox(v, -2.47, 1.058, -0.46, 0.03, 0.028, 0.06, brassClip, 0, 0.90);
      // Pair of olive M67 frag grenades near front-center
      for (const gx of [-0.52, -0.34]) {
        addCylinderY(v, gx, 1.045, 1.135, -0.44, 0.044, 0.044, ammoOlive, 0, 0.38, 10);
        addBox(v, gx, 1.152, -0.44, 0.032, 0.028, 0.032, tableTrim, 0, 0.86);
      }

      this.armoryTableMesh = upload(v, {});
    }

    // =========================================================================
    // 9. SPARK'S ARMORED PROTECTIVE BOX (HEAVY KENNEL BUNKER — ONLY SPARK CAN ENTER)
    // =========================================================================
    {
      const v = [];
      const armorDark = [0.11, 0.13, 0.16];
      const armorPlate = [0.20, 0.24, 0.29];
      const armorTrim = [0.34, 0.38, 0.44];
      const hazardGold = [0.95, 0.72, 0.10];
      const hazardDark = [0.08, 0.08, 0.09];
      const doorSteel = [0.15, 0.18, 0.22];
      const sparkCyan = [0.15, 0.92, 1.0];
      const sparkAmber = [1.0, 0.52, 0.10];

      // Heavy armored bunker shell (2.5m wide x 2.3m tall x 2.2m deep, front faces -Z toward arena)
      addBox(v, 0, 1.12, 0.08, 2.48, 2.24, 2.04, armorDark, 0, 0.72);
      // Beveled armored roof canopy & heavy corner reinforcement pillars
      addBox(v, 0, 2.28, 0.0, 2.62, 0.16, 2.30, armorPlate, 0, 0.84);
      for (const sx of [-1.22, 1.22]) {
        for (const sz of [-1.02, 1.06]) {
          addBox(v, sx, 1.14, sz, 0.24, 2.26, 0.24, armorTrim, 0, 0.88);
        }
      }
      // Side armored ventilation louvers & bolted armor plating
      for (const sx of [-1.26, 1.26]) {
        addBox(v, sx, 1.15, 0.02, 0.06, 1.55, 1.48, armorPlate, 0, 0.78);
        for (let lv = 0; lv < 4; lv++) {
          addBox(v, sx + (sx < 0 ? -0.04 : 0.04), 1.45 - lv * 0.22, 0.02, 0.03, 0.08, 1.12, armorDark, 0, 0.55);
        }
      }
      // Reinforced Front Blast-Door Frame (-Z face) with black/yellow hazard chevron trim
      addBox(v, 0, 1.96, -1.04, 2.36, 0.36, 0.20, armorPlate, 0, 0.82);
      addBox(v, -0.96, 0.98, -1.04, 0.44, 1.96, 0.20, armorPlate, 0, 0.82);
      addBox(v, 0.96, 0.98, -1.04, 0.44, 1.96, 0.20, armorPlate, 0, 0.82);
      // Hazard warning stripe bar along top lintel
      for (let i = -4; i <= 4; i++) {
        addBox(v, i * 0.24, 1.84, -1.15, 0.12, 0.12, 0.04, i % 2 === 0 ? hazardGold : hazardDark, 0, 0.45);
      }
      // Armored kennel blast door recessed inside frame + glowing tactical viewport slit
      addBox(v, 0, 0.88, -0.98, 1.48, 1.72, 0.14, doorSteel, 0, 0.76);
      addBox(v, 0, 1.38, -1.06, 1.06, 0.20, 0.05, sparkCyan, 4, 0.0);
      addBox(v, 0, 0.88, -1.06, 1.32, 0.08, 0.05, armorTrim, 0, 0.88);
      addBox(v, 0, 0.38, -1.06, 1.32, 0.08, 0.05, armorTrim, 0, 0.88);
      // Top glowing status beacon strip (visible across the south staging bay)
      addBox(v, 0, 2.40, -0.65, 1.25, 0.12, 0.24, sparkAmber, 4, 0.0);
      addBox(v, -0.82, 2.40, -0.65, 0.18, 0.14, 0.26, sparkCyan, 4, 0.0);
      addBox(v, 0.82, 2.40, -0.65, 0.18, 0.14, 0.26, sparkCyan, 4, 0.0);

      this.sparkBoxMesh = upload(v, {});
    }

    // =========================================================================
    // 10. 3D BOSS TROPHY MESHES (UNIQUE RELIC FOR EVERY BOSS) + 3D GOLD COIN
    // =========================================================================
    const addSphere = (arr, cx, cy, cz, rx, ry, rz, col, part = 0, metal = 0.28, segs = 14, rings = 10) => {
      const pv = (x, y, z, nx, ny, nz) => arr.push(x, y, z, nx, ny, nz, col[0], col[1], col[2], part, metal);
      for (let r = 0; r < rings; r++) {
        const t0 = (r / rings) * Math.PI;
        const t1 = ((r + 1) / rings) * Math.PI;
        const st0 = Math.sin(t0), ct0 = Math.cos(t0);
        const st1 = Math.sin(t1), ct1 = Math.cos(t1);
        for (let s = 0; s < segs; s++) {
          const p0 = (s / segs) * Math.PI * 2;
          const p1 = ((s + 1) / segs) * Math.PI * 2;
          const sp0 = Math.sin(p0), cp0 = Math.cos(p0);
          const sp1 = Math.sin(p1), cp1 = Math.cos(p1);
          const pt = (st, ct, sp, cp) => {
            const nx = st * cp;
            const ny = ct;
            const nz = st * sp;
            const nLen = Math.hypot(nx / Math.max(0.001, rx), ny / Math.max(0.001, ry), nz / Math.max(0.001, rz)) || 1;
            return [cx + nx * rx, cy + ny * ry, cz + nz * rz, (nx / rx) / nLen, (ny / ry) / nLen, (nz / rz) / nLen];
          };
          const a = pt(st0, ct0, sp0, cp0);
          const b = pt(st1, ct1, sp0, cp0);
          const c = pt(st1, ct1, sp1, cp1);
          const d = pt(st0, ct0, sp1, cp1);
          if (r > 0) {
            pv(...a); pv(...b); pv(...d);
          }
          if (r < rings - 1) {
            pv(...b); pv(...c); pv(...d);
          }
        }
      }
    };

    // Smooth curved tapered fang/horn/stinger loft along a 3D spine with optional razor-beveled blade edge
    const addCurvedFang = (arr, spine, colBase, colTip, part = 0, metal = 0.52, segs = 10, sharpEdge = true) => {
      const rings = [];
      for (let i = 0; i < spine.length; i++) {
        const cur = spine[i];
        const prev = spine[Math.max(0, i - 1)];
        const next = spine[Math.min(spine.length - 1, i + 1)];
        let tx = next.x - prev.x;
        let ty = next.y - prev.y;
        let tz = next.z - prev.z;
        const tLen = Math.hypot(tx, ty, tz) || 1;
        tx /= tLen; ty /= tLen; tz /= tLen;
        // Local right (mostly X) and forward/inner normal orthogonal to tangent
        let rx = 1, ry = 0, rz = 0;
        const dotX = rx * tx + ry * ty + rz * tz;
        rx -= dotX * tx; ry -= dotX * ty; rz -= dotX * tz;
        const rLen = Math.hypot(rx, ry, rz) || 1;
        rx /= rLen; ry /= rLen; rz /= rLen;
        // Cross tangent x right -> binormal
        const bx = ty * rz - tz * ry;
        const by = tz * rx - tx * rz;
        const bz = tx * ry - ty * rx;

        const u = i / Math.max(1, spine.length - 1);
        const col = [
          colBase[0] + (colTip[0] - colBase[0]) * u,
          colBase[1] + (colTip[1] - colBase[1]) * u,
          colBase[2] + (colTip[2] - colBase[2]) * u,
        ];
        const ring = [];
        for (let s = 0; s < segs; s++) {
          const ang = (s / segs) * Math.PI * 2;
          let ca = Math.cos(ang);
          let sa = Math.sin(ang);
          // Diamond-pinched razor edges along +B / -B for deadly sharp fang/blade silhouette
          if (sharpEdge) {
            ca = Math.sign(ca) * Math.pow(Math.abs(ca), 1.35);
            sa = Math.sign(sa) * Math.pow(Math.abs(sa), 0.78);
          }
          const ox = rx * ca * cur.rx + bx * sa * cur.rz;
          const oy = ry * ca * cur.rx + by * sa * cur.rz;
          const oz = rz * ca * cur.rx + bz * sa * cur.rz;
          const nLen = Math.hypot(ox, oy, oz) || 1;
          ring.push([cur.x + ox, cur.y + oy, cur.z + oz, ox / nLen, oy / nLen, oz / nLen, col[0], col[1], col[2]]);
        }
        rings.push(ring);
      }
      for (let i = 0; i < rings.length - 1; i++) {
        const r0 = rings[i];
        const r1 = rings[i + 1];
        for (let s = 0; s < segs; s++) {
          const sn = (s + 1) % segs;
          const p0 = r0[s], p1 = r0[sn], p2 = r1[sn], p3 = r1[s];
          arr.push(p0[0], p0[1], p0[2], p0[3], p0[4], p0[5], p0[6], p0[7], p0[8], part, metal);
          arr.push(p1[0], p1[1], p1[2], p1[3], p1[4], p1[5], p1[6], p1[7], p1[8], part, metal);
          arr.push(p2[0], p2[1], p2[2], p2[3], p2[4], p2[5], p2[6], p2[7], p2[8], part, metal);
          arr.push(p0[0], p0[1], p0[2], p0[3], p0[4], p0[5], p0[6], p0[7], p0[8], part, metal);
          arr.push(p2[0], p2[1], p2[2], p2[3], p2[4], p2[5], p2[6], p2[7], p2[8], part, metal);
          arr.push(p3[0], p3[1], p3[2], p3[3], p3[4], p3[5], p3[6], p3[7], p3[8], part, metal);
        }
      }
    };

    this.trophyMeshes = {};

    // 10A. ROUND 10 BOSS TROPHY — 1-FOOT-LONG SHARP FANGTOOTH (Mother of Nothing)
    // Authentic ~1 foot (0.32m) tall, wickedly curved razor-sharp pale ivory fang with bloody torn root & gleaming blade edge
    {
      const v = [];
      const rootBlood = [0.46, 0.05, 0.09];
      const boneBase = [0.84, 0.80, 0.70];
      const razorIvory = [0.98, 0.99, 0.94];
      const venomGlint = [0.74, 1.0, 0.62];

      // Torn bloodied root base socket (~0.06m base)
      const rootSpine = [
        { x: 0, y: -0.165, z: -0.025, rx: 0.012, rz: 0.015 },
        { x: 0, y: -0.145, z: -0.020, rx: 0.032, rz: 0.042 },
        { x: 0, y: -0.115, z: -0.012, rx: 0.036, rz: 0.050 },
      ];
      addCurvedFang(v, rootSpine, rootBlood, boneBase, 0, 0.25, 10, false);

      // Main 1-foot (~0.32m) wickedly curved, needle-sharp fangtooth blade tapering to a pinpoint!
      const fangSpine = [
        { x: 0, y: -0.120, z: -0.014, rx: 0.035, rz: 0.050 },
        { x: 0, y: -0.075, z: -0.004, rx: 0.031, rz: 0.046 },
        { x: 0, y: -0.025, z:  0.009, rx: 0.026, rz: 0.040 },
        { x: 0, y:  0.025, z:  0.026, rx: 0.021, rz: 0.033 },
        { x: 0, y:  0.072, z:  0.047, rx: 0.015, rz: 0.025 },
        { x: 0, y:  0.112, z:  0.072, rx: 0.009, rz: 0.016 },
        { x: 0, y:  0.142, z:  0.098, rx: 0.0045, rz: 0.0085 },
        { x: 0, y:  0.162, z:  0.122, rx: 0.0012, rz: 0.0022 },
      ];
      addCurvedFang(v, fangSpine, boneBase, razorIvory, 0, 0.78, 12, true);

      // Gleaming razor-honed inner cutting edge highlight + faint pale venom shimmer at the needle tip
      const edgeSpine = [
        { x: 0, y: -0.035, z:  0.034, rx: 0.003, rz: 0.007 },
        { x: 0, y:  0.045, z:  0.058, rx: 0.0026, rz: 0.006 },
        { x: 0, y:  0.115, z:  0.088, rx: 0.002, rz: 0.0045 },
        { x: 0, y:  0.162, z:  0.122, rx: 0.001, rz: 0.0015 },
      ];
      addCurvedFang(v, edgeSpine, venomGlint, razorIvory, 4, 0.0, 6, true);

      // Wet dark-blood gum tissue clots clinging around the torn socket
      addSphere(v, -0.022, -0.128, -0.008, 0.020, 0.026, 0.022, rootBlood, 0, 0.40, 8, 6);
      addSphere(v,  0.020, -0.132, -0.018, 0.018, 0.024, 0.020, [0.58, 0.04, 0.08], 0, 0.42, 8, 6);
      addSphere(v,  0.0,   -0.155, -0.026, 0.016, 0.022, 0.018, [0.35, 0.02, 0.04], 0, 0.35, 8, 6);

      this.trophyMeshes.fangtooth = upload(v, { worldScale: 1.0 });
    }

    // 10B. ROUND 20 BOSS TROPHY — GLOSSY RED EYEBALL (The Endless Hunger)
    // Vivid blood-red 3D eyeball with glowing crimson iris, jet-black spider pupil, wet cornea, crimson veins & severed optic nerve
    {
      const v = [];
      const redSclera = [0.84, 0.06, 0.10];
      const deepCrimson = [0.48, 0.02, 0.05];
      const glowRedIris = [1.0, 0.09, 0.14];
      const brightIrisCore = [1.0, 0.32, 0.18];
      const jetPupil = [0.02, 0.01, 0.02];
      const nerveRed = [0.64, 0.08, 0.12];
      const catchlight = [1.0, 0.94, 0.94];

      // Main spherical red eyeball (0.34m diameter)
      addSphere(v, 0, 0, 0, 0.172, 0.172, 0.172, redSclera, 0, 0.38, 18, 14);
      // Darker bloodshot back hemisphere tint & bulging veins wrapping around the eyeball
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2 + 0.3;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const veinSpine = [
          { x: ca * 0.06, y: sa * 0.06, z:  0.165, rx: 0.012, rz: 0.010 },
          { x: ca * 0.14, y: sa * 0.14, z:  0.095, rx: 0.010, rz: 0.009 },
          { x: ca * 0.174, y: sa * 0.174, z: 0.0,   rx: 0.008, rz: 0.007 },
          { x: ca * 0.148, y: sa * 0.148, z: -0.092, rx: 0.005, rz: 0.005 },
        ];
        addCurvedFang(v, veinSpine, deepCrimson, [0.72, 0.03, 0.06], 0, 0.25, 6, false);
      }
      // Vivid glowing crimson-red iris disc on front (-Z)
      addCylinderZ(v, 0, 0, -0.178, -0.152, 0.086, 0.094, glowRedIris, 4, 0.0, 18, true, false);
      // Fiery bright inner iris ring around the pupil
      addCylinderZ(v, 0, 0, -0.181, -0.164, 0.056, 0.064, brightIrisCore, 4, 0.0, 16, true, false);
      // Deep glossy jet-black spider pupil center
      addCylinderZ(v, 0, 0, -0.186, -0.168, 0.038, 0.042, jetPupil, 0, 0.92, 16, true, false);
      // Crisp bright wet specular eye catchlight dot
      addSphere(v, 0.032, 0.036, -0.183, 0.013, 0.013, 0.008, catchlight, 4, 0.0, 8, 6);
      // Translucent glistening wet corneal lens dome (part=5)
      addSphere(v, 0, 0, -0.118, 0.096, 0.096, 0.078, [1.0, 0.35, 0.35], 5, 0.95, 14, 10);

      // Severed bloody optic nerve stalk + 3 dangling crimson tendons trailing behind (+Z)
      const mainNerve = [
        { x: 0, y: 0, z: 0.145, rx: 0.046, rz: 0.046 },
        { x: 0.015, y: -0.018, z: 0.235, rx: 0.032, rz: 0.032 },
        { x: -0.018, y: -0.048, z: 0.320, rx: 0.018, rz: 0.018 },
        { x: -0.032, y: -0.080, z: 0.375, rx: 0.008, rz: 0.008 },
      ];
      addCurvedFang(v, mainNerve, nerveRed, deepCrimson, 0, 0.28, 8, false);
      for (const [ox, oy, oz] of [[-0.06, 0.04, 0.29], [0.07, 0.02, 0.28], [0.02, -0.07, 0.30]]) {
        const tendril = [
          { x: ox * 0.45, y: oy * 0.45, z: 0.16, rx: 0.014, rz: 0.014 },
          { x: ox, y: oy - 0.02, z: oz * 0.85, rx: 0.009, rz: 0.009 },
          { x: ox * 1.2, y: oy - 0.06, z: oz + 0.05, rx: 0.003, rz: 0.003 },
        ];
        addCurvedFang(v, tendril, deepCrimson, nerveRed, 0, 0.22, 6, false);
      }

      this.trophyMeshes.red_eyeball = upload(v, { worldScale: 1.0 });
    }

    // 10C. ROUND 30 BOSS TROPHY — CELESTIAL SCORPION STINGER (Hollow Celestial)
    {
      const v = [];
      const sandGold = [0.88, 0.68, 0.28];
      const darkChitin = [0.42, 0.26, 0.10];
      const amberVenom = [1.0, 0.78, 0.18];
      // Bulbous scorpion venom telson ampulla
      addSphere(v, 0, -0.09, -0.03, 0.085, 0.105, 0.095, sandGold, 0, 0.68, 12, 10);
      addSphere(v, 0, -0.14, -0.04, 0.058, 0.050, 0.058, darkChitin, 0, 0.62, 10, 8);
      // Sweeping sharp golden-black scorpion stinger barb
      const stingerSpine = [
        { x: 0, y: -0.02, z: -0.02, rx: 0.042, rz: 0.048 },
        { x: 0, y:  0.07, z:  0.01, rx: 0.028, rz: 0.034 },
        { x: 0, y:  0.14, z:  0.065, rx: 0.016, rz: 0.020 },
        { x: 0, y:  0.175, z: 0.135, rx: 0.007, rz: 0.009 },
        { x: 0, y:  0.160, z: 0.188, rx: 0.0015, rz: 0.002 },
      ];
      addCurvedFang(v, stingerSpine, sandGold, darkChitin, 0, 0.80, 10, true);
      // Glowing amber venom droplet at stinger tip
      addSphere(v, 0, 0.155, 0.192, 0.018, 0.022, 0.018, amberVenom, 4, 0.0, 8, 6);
      this.trophyMeshes.stinger = upload(v, { worldScale: 1.05 });
    }

    // 10D. ROUND 40 BOSS TROPHY — PLAGUE ACID CORE (Plague Leviathan)
    {
      const v = [];
      const acidCore = [0.55, 1.0, 0.12];
      const darkRib = [0.16, 0.20, 0.15];
      // Pulsing glowing radioactive crystal core
      addSphere(v, 0, 0.02, 0, 0.115, 0.145, 0.115, acidCore, 4, 0.0, 10, 8);
      // 4 curved blackened bone ribs caging the core
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2 + 0.4;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const rib = [
          { x: ca * 0.05, y: -0.17, z: sa * 0.05, rx: 0.018, rz: 0.018 },
          { x: ca * 0.16, y: -0.02, z: sa * 0.16, rx: 0.020, rz: 0.020 },
          { x: ca * 0.13, y:  0.14, z: sa * 0.13, rx: 0.014, rz: 0.014 },
          { x: ca * 0.05, y:  0.21, z: sa * 0.05, rx: 0.005, rz: 0.005 },
        ];
        addCurvedFang(v, rib, darkRib, [0.36, 0.42, 0.30], 0, 0.55, 8, true);
      }
      this.trophyMeshes.acid_core = upload(v, { worldScale: 1.05 });
    }

    // 10E. ROUND 50 BOSS TROPHY — REAPER SCYTHE CLAW (Nightmare Reaper)
    {
      const v = [];
      const obsidian = [0.12, 0.10, 0.14];
      const boneSteel = [0.36, 0.34, 0.40];
      const crimsonEdge = [1.0, 0.12, 0.24];
      const clawSpine = [
        { x: 0, y: -0.18, z: -0.05, rx: 0.026, rz: 0.048 },
        { x: 0, y: -0.05, z: -0.01, rx: 0.020, rz: 0.052 },
        { x: 0, y:  0.08, z:  0.05, rx: 0.014, rz: 0.044 },
        { x: 0, y:  0.17, z:  0.13, rx: 0.008, rz: 0.028 },
        { x: 0, y:  0.20, z:  0.22, rx: 0.002, rz: 0.005 },
      ];
      addCurvedFang(v, clawSpine, obsidian, boneSteel, 0, 0.88, 10, true);
      const edgeSpine = [
        { x: 0, y: -0.12, z:  0.02, rx: 0.004, rz: 0.009 },
        { x: 0, y:  0.03, z:  0.075, rx: 0.0035, rz: 0.008 },
        { x: 0, y:  0.14, z:  0.145, rx: 0.003, rz: 0.007 },
        { x: 0, y:  0.20, z:  0.22, rx: 0.0015, rz: 0.003 },
      ];
      addCurvedFang(v, edgeSpine, crimsonEdge, crimsonEdge, 4, 0.0, 6, true);
      this.trophyMeshes.scythe_claw = upload(v, { worldScale: 1.08 });
    }

    // 10F. ROUND 60 BOSS TROPHY — OBSIDIAN MOLTEN HORN (Obsidian Juggernaut / Tyrant)
    {
      const v = [];
      const ironChitin = [0.16, 0.14, 0.16];
      const magmaGlow = [1.0, 0.42, 0.06];
      const hornSpine = [
        { x: 0, y: -0.16, z: -0.04, rx: 0.068, rz: 0.074 },
        { x: 0, y: -0.04, z:  0.00, rx: 0.052, rz: 0.058 },
        { x: 0, y:  0.08, z:  0.055, rx: 0.034, rz: 0.038 },
        { x: 0, y:  0.17, z:  0.115, rx: 0.016, rz: 0.018 },
        { x: 0, y:  0.23, z:  0.165, rx: 0.003, rz: 0.004 },
      ];
      addCurvedFang(v, hornSpine, ironChitin, [0.34, 0.24, 0.20], 0, 0.82, 10, false);
      // Glowing molten furnace crack bands
      for (const fy of [-0.09, -0.01, 0.07]) {
        addRotatedBox(v, 0, fy, 0.02 + fy * 0.35, 0.105 - fy * 0.2, 0.018, 0.11 - fy * 0.2, 0.2, 0, 0, magmaGlow, 4, 0.0);
      }
      this.trophyMeshes.molten_horn = upload(v, { worldScale: 1.05 });
    }

    // 10G. ROUND 70 BOSS TROPHY — ABYSSAL SKULL RELIC (Void Overlord)
    {
      const v = [];
      const voidBone = [0.22, 0.18, 0.30];
      const violetGlow = [0.82, 0.28, 1.0];
      // Miniature sculpted abyssal skull cranium + jaw
      addSphere(v, 0, 0.04, 0, 0.135, 0.145, 0.145, voidBone, 0, 0.65, 14, 10);
      addBox(v, 0, -0.08, -0.04, 0.13, 0.095, 0.11, [0.16, 0.13, 0.22], 0, 0.62);
      // Triple glowing violet eyes (left, right, and third forehead eye)
      addSphere(v, -0.048, 0.035, -0.128, 0.024, 0.020, 0.018, violetGlow, 4, 0.0, 8, 6);
      addSphere(v,  0.048, 0.035, -0.128, 0.024, 0.020, 0.018, violetGlow, 4, 0.0, 8, 6);
      addSphere(v,  0.0,   0.098, -0.122, 0.020, 0.024, 0.018, violetGlow, 4, 0.0, 8, 6);
      // Twin swept crown horns
      for (const s of [-1, 1]) {
        const hSpine = [
          { x: s * 0.09, y: 0.11, z: 0.01, rx: 0.024, rz: 0.024 },
          { x: s * 0.15, y: 0.20, z: 0.04, rx: 0.014, rz: 0.014 },
          { x: s * 0.12, y: 0.28, z: 0.07, rx: 0.003, rz: 0.003 },
        ];
        addCurvedFang(v, hSpine, voidBone, violetGlow, 0, 0.78, 8, true);
      }
      this.trophyMeshes.void_skull = upload(v, { worldScale: 1.05 });
    }

    // 10H. LEVEL 55 FINAL BOSS TROPHY — MAUL CROWN MANDIBLE (Maul the Unending)
    {
      const v = [];
      const maulChitin = [0.16, 0.12, 0.20];
      const acidGold = [0.84, 1.0, 0.22];
      // Armored crown bridge
      addBox(v, 0, -0.10, -0.02, 0.24, 0.08, 0.09, maulChitin, 0, 0.78);
      addSphere(v, 0, -0.09, -0.055, 0.042, 0.042, 0.036, acidGold, 4, 0.0, 10, 8);
      // Twin huge razor apex mandibles curving inward
      for (const s of [-1, 1]) {
        const mSpine = [
          { x: s * 0.11, y: -0.08, z: -0.01, rx: 0.034, rz: 0.042 },
          { x: s * 0.15, y:  0.04, z:  0.02, rx: 0.024, rz: 0.032 },
          { x: s * 0.11, y:  0.15, z:  0.05, rx: 0.014, rz: 0.020 },
          { x: s * 0.04, y:  0.22, z:  0.07, rx: 0.003, rz: 0.004 },
        ];
        addCurvedFang(v, mSpine, maulChitin, acidGold, 0, 0.85, 10, true);
      }
      this.trophyMeshes.maul_mandible = upload(v, { worldScale: 1.15 });
    }

    // 10I. 3D METALLIC GOLD COIN MESH (DROPPED IN SHOWERS WHEN ANY BOSS IS DEFEATED)
    {
      const v = [];
      const goldBody = [1.0, 0.76, 0.14];
      const goldRim = [1.0, 0.89, 0.36];
      const goldDark = [0.76, 0.52, 0.06];
      const goldSpark = [1.0, 0.90, 0.32];

      // Main thick circular stamped gold coin disk (0.22m diameter, stands upright in XY plane so Y-spin flashes both faces!)
      addCylinderZ(v, 0, 0, -0.015, 0.015, 0.108, 0.108, goldBody, 0, 0.96, 16, true, true);
      // Raised milled coin outer rim bevels on front & back
      addCylinderZ(v, 0, 0, -0.021, -0.014, 0.114, 0.114, goldRim, 0, 0.98, 16, true, false, 0.018);
      addCylinderZ(v, 0, 0,  0.014,  0.021, 0.114, 0.114, goldRim, 0, 0.98, 16, false, true, 0.018);
      // Recessed inner coin relief medallion & embossed gold diamond crest on both faces
      addCylinderZ(v, 0, 0, -0.018, 0.018, 0.072, 0.072, goldDark, 0, 0.92, 12, true, true);
      addRotatedBox(v, 0, 0, -0.020, 0.062, 0.062, 0.008, 0, 0, Math.PI * 0.25, goldSpark, 4, 0.0);
      addRotatedBox(v, 0, 0,  0.020, 0.062, 0.062, 0.008, 0, 0, Math.PI * 0.25, goldSpark, 4, 0.0);

      this.coinMesh = upload(v, {});
    }
  }

  _begin3DEntityPass(mvp, camPos, camDir) {
    const gl = this.gl;
    gl.useProgram(this.modelProg);
    gl.uniformMatrix4fv(this.mLoc.uMVP, false, mvp);
    gl.uniform1f(this.mLoc.uTime, this.time || 0.0);
    gl.uniform3f(this.mLoc.uCamPos, camPos[0], camPos[1], camPos[2]);
    gl.uniform3f(this.mLoc.uCamDir, camDir[0], camDir[1], camDir[2]);
    gl.uniform3f(this.mLoc.uFlashPos, this.dynamicLight.x, this.dynamicLight.y, this.dynamicLight.z);
    gl.uniform3f(this.mLoc.uFlashColor, this.dynamicLight.color[0], this.dynamicLight.color[1], this.dynamicLight.color[2]);
    gl.uniform1f(this.mLoc.uFlashIntensity, this.dynamicLight.intensity);
    gl.uniform1f(this.mLoc.uBrightness, this.brightness);
    gl.uniform1f(this.mLoc.uDirectToneMap, this._directToneMap);
    this._setEnabledAttribs([this.mLoc.aPos, this.mLoc.aNorm, this.mLoc.aColor, this.mLoc.aPart]);
    this._modelPassActive = true;
    this._lastModelVbo = null;
  }

  _end3DEntityPass() {
    this._modelPassActive = false;
    this._lastModelVbo = null;
  }

  _draw3DEntity(mesh, mvp, modelMat, camPos, camDir, opts = {}) {
    if (!mesh) return;
    const gl = this.gl;
    if (!this._modelPassActive) {
      gl.useProgram(this.modelProg);
      gl.uniformMatrix4fv(this.mLoc.uMVP, false, mvp);
      gl.uniform1f(this.mLoc.uTime, this.time || 0.0);
      gl.uniform3f(this.mLoc.uCamPos, camPos[0], camPos[1], camPos[2]);
      gl.uniform3f(this.mLoc.uCamDir, camDir[0], camDir[1], camDir[2]);
      gl.uniform3f(this.mLoc.uFlashPos, this.dynamicLight.x, this.dynamicLight.y, this.dynamicLight.z);
      gl.uniform3f(this.mLoc.uFlashColor, this.dynamicLight.color[0], this.dynamicLight.color[1], this.dynamicLight.color[2]);
      gl.uniform1f(this.mLoc.uFlashIntensity, this.dynamicLight.intensity);
      gl.uniform1f(this.mLoc.uBrightness, this.brightness);
      gl.uniform1f(this.mLoc.uDirectToneMap, this._directToneMap);
      this._setEnabledAttribs([this.mLoc.aPos, this.mLoc.aNorm, this.mLoc.aColor, this.mLoc.aPart]);
    }
    gl.uniformMatrix4fv(this.mLoc.uModel, false, modelMat);
    gl.uniform1f(this.mLoc.uAnimPhase, opts.animPhase || 0);
    gl.uniform1f(this.mLoc.uAttack, opts.attack || 0);
    gl.uniform1f(this.mLoc.uIsFlying, opts.isFlying ? 1.0 : 0.0);
    gl.uniform1f(this.mLoc.uTwitch, opts.twitch || 0.0);
    gl.uniform1f(this.mLoc.uFlashWhite, opts.flashWhite || 0.0);
    const oc = opts.overrideColor || [1.0, 0.25, 0.2];
    gl.uniform3f(this.mLoc.uOverrideColor, oc[0], oc[1], oc[2]);
    gl.uniform1f(this.mLoc.uOverrideMix, opts.overrideMix || 0.0);
    gl.uniform1f(this.mLoc.uAlpha, opts.alpha !== undefined ? opts.alpha : 1.0);

    if (!this._modelPassActive || this._lastModelVbo !== mesh.vbo) {
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
      const stride = 10 * 4;
      if (this.mLoc.aPos >= 0) gl.vertexAttribPointer(this.mLoc.aPos, 3, gl.FLOAT, false, stride, 0);
      if (this.mLoc.aNorm >= 0) gl.vertexAttribPointer(this.mLoc.aNorm, 3, gl.FLOAT, false, stride, 3 * 4);
      if (this.mLoc.aColor >= 0) gl.vertexAttribPointer(this.mLoc.aColor, 3, gl.FLOAT, false, stride, 6 * 4);
      if (this.mLoc.aPart >= 0) gl.vertexAttribPointer(this.mLoc.aPart, 1, gl.FLOAT, false, stride, 9 * 4);
      if (this._modelPassActive) this._lastModelVbo = mesh.vbo;
    }

    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
  }

  resize(force = false) {
    const gl = this.gl;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, this.glCanvas.clientWidth || window.innerWidth || 1);
    const h = Math.max(1, this.glCanvas.clientHeight || window.innerHeight || 1);
    const aspect = w / h;
    const isMobile = (navigator.maxTouchPoints > 0 && Math.min(w, h) <= 560)
      || /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '');

    const maxGpuDim = (!this.contextLost && !gl.isContextLost())
      ? Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) || 2048)
      : 2048;
    const maxLong = Math.min(isMobile ? 1600 : 2560, maxGpuDim);

    let pw;
    let ph;
    const nativeShort = Math.max(360, Math.round(Math.min(w, h) * dpr));
    if (this.qualityPreset === 'perf720') {
      const targetShort = Math.min(720, nativeShort);
      if (w >= h) {
        ph = targetShort;
        pw = Math.round(ph * aspect);
      } else {
        pw = targetShort;
        ph = Math.round(pw / aspect);
      }
    } else if (isMobile) {
      // Smooth crisp native resolution on iPhone/mobile without wasteful 1080p supersampling lag
      const targetShort = Math.min(860, nativeShort);
      if (w >= h) {
        ph = targetShort;
        pw = Math.round(ph * aspect);
      } else {
        pw = targetShort;
        ph = Math.round(pw / aspect);
      }
    } else {
      const targetShort = Math.min(1440, Math.max(Math.min(1080, nativeShort), Math.min(1080, Math.round(Math.min(w, h) * 1.25))));
      if (w >= h) {
        ph = targetShort;
        pw = Math.round(ph * aspect);
      } else {
        pw = targetShort;
        ph = Math.round(pw / aspect);
      }
    }

    // Clamp proportionally to GPU limits while preserving exact viewport aspect ratio
    const longSide = Math.max(pw, ph);
    if (longSide > maxLong) {
      const scale = maxLong / longSide;
      pw = Math.max(1, Math.round(pw * scale));
      ph = Math.max(1, Math.round(ph * scale));
    }

    // Keep 2D HUD canvas crisp without heavy 2x/3x software-composited fill-rate lag on iPhone
    const hudDpr = isMobile ? Math.min(dpr, 1.5) : dpr;
    const hudW = Math.max(1, Math.round(w * hudDpr));
    const hudH = Math.max(1, Math.round(h * hudDpr));

    const sizeChanged = this.glCanvas.width !== pw || this.glCanvas.height !== ph || this.hudCanvas.width !== hudW || this.hudCanvas.height !== hudH;
    if (force || sizeChanged) {
      this.glCanvas.width = pw;
      this.glCanvas.height = ph;
      this.hudCanvas.width = hudW;
      this.hudCanvas.height = hudH;
      this._rebuildPostFBOs(pw, ph);
    }
    this.dpr = dpr;
    this.hudScaleX = hudW / w;
    this.hudScaleY = hudH / h;
    this.width = w;
    this.height = h;
    if (!this.contextLost && !gl.isContextLost()) {
      gl.viewport(0, 0, this.glCanvas.width, this.glCanvas.height);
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
    const isFloor = normal[1] > 0.7;
    this.bloodDecals.push({
      x: x + normal[0] * (0.018 + Math.random() * 0.015),
      y: y + normal[1] * (0.018 + Math.random() * 0.015),
      z: z + normal[2] * (0.018 + Math.random() * 0.015),
      normal,
      size: size * (0.95 + Math.random() * 0.42),
      rot: Math.random() * Math.PI * 2,
      variant: Math.random() < 0.5 ? 0 : 1,
      isIchor,
      isFloor,
      age: 0,
      maxAge: isFloor ? FLOOR_BLOOD_FADE_DURATION : Infinity,
    });
    if (this.bloodDecals.length > 260) {
      this.bloodDecals.shift();
    }

    // Spawn a 3D raised glossy blood mound on floors or 3D bulging drip cluster on walls!
    if (!isIchor && size >= 1.25) {
      this.bloodMounds3D.push({
        meshKey: isFloor ? 'blood_mound' : 'wall_drip',
        isFloor,
        age: 0,
        maxAge: isFloor ? FLOOR_BLOOD_FADE_DURATION : Infinity,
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
    const gibCount = Math.min(34, Math.max(7, Math.floor(count * (isHeadshot ? 0.48 : 0.36))));
    const goreTypes = isKill
      ? ['blood_drop', 'blood_drop', 'blood_clot', 'gore_meat', 'gore_bone', 'gore_organ', 'blood_clot', 'gore_meat']
      : ['blood_drop', 'blood_drop', 'blood_drop', 'blood_clot', 'gore_meat'];

    for (let i = 0; i < gibCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const meshKey = goreTypes[Math.floor(Math.random() * goreTypes.length)];
      const isDroplet = meshKey === 'blood_drop';
      const spd = (isDroplet ? 3.6 + Math.random() * 8.6 : 2.1 + Math.random() * 6.4) * (isHeadshot ? 1.38 : 1.0);
      const baseScale = meshKey === 'gore_organ'
        ? 0.22 + Math.random() * 0.14
        : meshKey === 'gore_bone'
        ? 0.24 + Math.random() * 0.16
        : meshKey === 'gore_meat'
        ? 0.20 + Math.random() * 0.14
        : meshKey === 'blood_clot'
        ? 0.15 + Math.random() * 0.12
        : 0.09 + Math.random() * 0.11;
      const isIchorGib = Boolean(ichorHex) && isDroplet && Math.random() < 0.20;

      this.bloodGibs.push({
        meshKey,
        x: x + (Math.random() - 0.5) * 0.44,
        y: Math.max(0.15, y + (Math.random() - 0.5) * 0.44),
        z: z + (Math.random() - 0.5) * 0.44,
        vx: Math.cos(ang) * spd,
        vy: (isDroplet ? 2.8 : 2.2) + Math.random() * (isHeadshot ? 8.2 : 5.8),
        vz: Math.sin(ang) * spd,
        rx: Math.random() * Math.PI * 2,
        ry: Math.random() * Math.PI * 2,
        rz: Math.random() * Math.PI * 2,
        vrx: (Math.random() - 0.5) * 15,
        vry: (Math.random() - 0.5) * 15,
        vrz: (Math.random() - 0.5) * 15,
        scale: baseScale,
        settled: false,
        life: isKill && !isDroplet ? 28.0 + Math.random() * 14.0 : 5.2 + Math.random() * 4.5,
        leavesStain: Math.random() < 0.62,
        overrideColor: isIchorGib ? [ir, ig, ib] : null,
      });
    }
    if (this.bloodGibs.length > 210) {
      this.bloodGibs.splice(0, this.bloodGibs.length - 210);
    }

    // 2. Pressurized arterial jet droplets + realistic dark-crimson hemoglobin aerosol mist
    const mult = isHeadshot ? 1.55 : 1.0;
    const total = Math.min(92, Math.floor(count * 0.92 * mult));
    const jetAngle = Math.random() * Math.PI * 2;
    for (let i = 0; i < total; i++) {
      const isJet = i % 5 === 0;
      const isMist = !isJet && i % 2 === 0;
      const ang = isJet ? (jetAngle + (Math.random() - 0.5) * 0.55) : (Math.random() * Math.PI * 2);
      const spd = (isJet ? 5.2 + Math.random() * 7.8 : isMist ? 1.0 + Math.random() * 3.8 : 2.8 + Math.random() * 8.2) * (isHeadshot ? 1.28 : 1.0);
      const isIchor = ichorHex && Math.random() < 0.22;
      const deepShade = 0.42 + Math.random() * 0.34;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 0.42,
        y: y + (Math.random() - 0.5) * 0.42,
        z: z + (Math.random() - 0.5) * 0.42,
        vx: Math.cos(ang) * spd,
        vy: (isJet ? 2.4 : isMist ? 0.5 : 1.8) + Math.random() * (isHeadshot ? 7.2 : 5.0),
        vz: Math.sin(ang) * spd,
        size: isMist ? (0.34 + Math.random() * 0.42) : isJet ? (0.08 + Math.random() * 0.11) : (0.10 + Math.random() * 0.14),
        life: isMist ? (0.36 + Math.random() * 0.44) : (0.58 + Math.random() * 0.72),
        maxLife: 1.25,
        gravity: isMist ? 2.4 : isJet ? 18.5 : 16.5,
        r: isIchor ? ir : deepShade,
        g: isIchor ? ig : 0.008 + Math.random() * 0.018,
        b: isIchor ? ib : 0.014 + Math.random() * 0.028,
        isBlood: true,
        leavesStain: isJet && Math.random() < 0.45,
      });
    }
    if (this.particles.length > 300) {
      this.particles.splice(0, this.particles.length - 300);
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

  spawnExplosion(x, y, z, color = [1.0, 0.48, 0.08]) {
    this.setDynamicLight(x, y + 1.4, z, [1.0, 0.56, 0.12], 14.0);
    if (!this.explosionEffects) this.explosionEffects = [];

    // Multi-layered modern fireball & blast shockwave billboards (fire orange, blazing yellow & white-gold core)
    this.explosionEffects.push({
      kind: 'fire_flash',
      x, y: y + 0.55, z,
      life: 0.24,
      maxLife: 0.24,
      sizeStart: 1.6,
      sizeEnd: 6.2,
      r: 1.0, g: 0.96, b: 0.62,
    });
    this.explosionEffects.push({
      kind: 'fire_ring',
      x, y: y + 0.16, z,
      life: 0.46,
      maxLife: 0.46,
      sizeStart: 1.4,
      sizeEnd: 11.5,
      r: 1.0, g: 0.58, b: 0.10,
    });
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const rad = 0.25 + Math.random() * 1.45;
      const isYellow = i % 2 === 0;
      this.explosionEffects.push({
        kind: 'fire_plume',
        x: x + Math.cos(ang) * rad,
        y: y + 0.15 + Math.random() * 0.65,
        z: z + Math.sin(ang) * rad,
        vx: Math.cos(ang) * (1.2 + Math.random() * 2.4),
        vy: 1.4 + Math.random() * 2.8,
        vz: Math.sin(ang) * (1.2 + Math.random() * 2.4),
        life: 0.48 + Math.random() * 0.34,
        maxLife: 0.82,
        sizeStart: 1.35 + Math.random() * 0.85,
        sizeEnd: 3.4 + Math.random() * 1.4,
        r: 1.0,
        g: isYellow ? 0.86 : 0.48,
        b: isYellow ? 0.16 : 0.04,
      });
    }

    // Modern layered fire-orange & bright-yellow embers + rising dark-warm smoke puffs
    for (let i = 0; i < 68; i++) {
      const ang = Math.random() * Math.PI * 2;
      const elev = (Math.random() - 0.15) * Math.PI;
      const isSmoke = i >= 50;
      const isCoreYellow = !isSmoke && i < 24;
      const isFireOrange = !isSmoke && i >= 24 && i < 44;
      const spd = isSmoke ? (1.4 + Math.random() * 3.4) : (3.5 + Math.random() * 12.5);
      this.particles.push({
        x: x + (Math.random() - 0.5) * 0.7,
        y: y + 0.35 + Math.random() * 0.4,
        z: z + (Math.random() - 0.5) * 0.7,
        vx: Math.cos(ang) * Math.cos(elev) * spd,
        vy: isSmoke ? (2.2 + Math.random() * 2.8) : (Math.abs(Math.sin(elev)) * spd + 2.8),
        vz: Math.sin(ang) * Math.cos(elev) * spd,
        size: isSmoke ? (0.9 + Math.random() * 1.1) : isCoreYellow ? (0.45 + Math.random() * 0.65) : isFireOrange ? (0.38 + Math.random() * 0.55) : (0.14 + Math.random() * 0.16),
        life: isSmoke ? (0.72 + Math.random() * 0.55) : (0.36 + Math.random() * 0.48),
        maxLife: isSmoke ? 1.25 : 0.84,
        gravity: isSmoke ? -1.4 : 7.5,
        r: isSmoke ? 0.20 : isCoreYellow ? 1.0 : isFireOrange ? 1.0 : 1.0,
        g: isSmoke ? 0.14 : isCoreYellow ? (0.86 + Math.random() * 0.12) : isFireOrange ? (0.42 + Math.random() * 0.22) : 0.74,
        b: isSmoke ? 0.10 : isCoreYellow ? 0.18 : isFireOrange ? 0.04 : 0.14,
        isBlood: false,
      });
    }
    if (this.particles.length > 300) {
      this.particles.splice(0, this.particles.length - 300);
    }
  }

  spawnFreezeExplosion(x, y, z) {
    this.setDynamicLight(x, y + 1.4, z, [0.22, 0.86, 1.0], 13.5);
    if (!this.explosionEffects) this.explosionEffects = [];

    // Crystalline ice-blue cryo shockwave & frost mist dome
    this.explosionEffects.push({
      kind: 'ice_flash',
      x, y: y + 0.5, z,
      life: 0.34,
      maxLife: 0.34,
      sizeStart: 1.8,
      sizeEnd: 8.6,
      r: 0.75, g: 0.96, b: 1.0,
    });
    this.explosionEffects.push({
      kind: 'ice_ring',
      x, y: y + 0.14, z,
      life: 0.65,
      maxLife: 0.65,
      sizeStart: 2.0,
      sizeEnd: 16.5,
      r: 0.25, g: 0.85, b: 1.0,
    });
    for (let i = 0; i < 64; i++) {
      const ang = Math.random() * Math.PI * 2;
      const elev = (Math.random() - 0.18) * Math.PI;
      const isMist = i >= 44;
      const spd = isMist ? (1.6 + Math.random() * 4.2) : (4.0 + Math.random() * 11.5);
      const bright = Math.random() < 0.48;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 0.8,
        y: y + 0.3 + Math.random() * 0.5,
        z: z + (Math.random() - 0.5) * 0.8,
        vx: Math.cos(ang) * Math.cos(elev) * spd,
        vy: isMist ? (1.2 + Math.random() * 2.2) : (Math.abs(Math.sin(elev)) * spd + 2.2),
        vz: Math.sin(ang) * Math.cos(elev) * spd,
        size: isMist ? (0.85 + Math.random() * 0.95) : (0.18 + Math.random() * 0.32),
        life: isMist ? (0.85 + Math.random() * 0.65) : (0.42 + Math.random() * 0.46),
        maxLife: isMist ? 1.45 : 0.88,
        gravity: isMist ? -0.6 : 6.2,
        r: bright ? 0.82 : 0.18,
        g: bright ? 0.96 : 0.78,
        b: 1.0,
        isBlood: false,
      });
    }
    if (this.particles.length > 300) {
      this.particles.splice(0, this.particles.length - 300);
    }
  }

  spawnShockExplosion(x, y, z) {
    this.setDynamicLight(x, y + 1.5, z, [0.22, 0.92, 1.0], 18.0);
    if (!this.explosionEffects) this.explosionEffects = [];

    // Brilliant electric-cyan & white-hot Tesla arc dome + expanding electrified ring
    this.explosionEffects.push({
      kind: 'shock_flash',
      x, y: y + 0.65, z,
      life: 0.36,
      maxLife: 0.36,
      sizeStart: 1.9,
      sizeEnd: 9.8,
      r: 0.82, g: 0.98, b: 1.0,
    });
    this.explosionEffects.push({
      kind: 'shock_ring',
      x, y: y + 0.16, z,
      life: 0.72,
      maxLife: 0.72,
      sizeStart: 2.2,
      sizeEnd: 18.5,
      r: 0.28, g: 0.94, b: 1.0,
    });
    for (let i = 0; i < 72; i++) {
      const ang = Math.random() * Math.PI * 2;
      const elev = (Math.random() - 0.16) * Math.PI;
      const spd = 5.2 + Math.random() * 14.5;
      const isGold = i % 5 === 0;
      const isWhite = i % 3 === 0;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 0.9,
        y: y + 0.4 + Math.random() * 0.6,
        z: z + (Math.random() - 0.5) * 0.9,
        vx: Math.cos(ang) * Math.cos(elev) * spd,
        vy: Math.abs(Math.sin(elev)) * spd + 2.6,
        vz: Math.sin(ang) * Math.cos(elev) * spd,
        size: 0.16 + Math.random() * 0.30,
        life: 0.35 + Math.random() * 0.48,
        maxLife: 0.83,
        gravity: 7.4,
        r: isGold ? 1.0 : isWhite ? 0.94 : 0.18,
        g: isGold ? 0.94 : isWhite ? 0.99 : 0.90,
        b: isGold ? 0.45 : 1.0,
        isBlood: false,
      });
    }
    if (this.particles.length > 320) {
      this.particles.splice(0, this.particles.length - 320);
    }
  }

  addTracer(x0, y0, z0, x1, y1, z1, color = [1.0, 0.78, 0.35]) {
    this.tracers.push({ x0, y0, z0, x1, y1, z1, color, life: 0.09, maxLife: 0.09 });
  }

  addFloorBreach(x, y, z, radius = 1.6) {
    if (!this.floorBreaches) this.floorBreaches = [];
    this.floorBreaches.push({
      x,
      y: y || 0,
      z,
      radius,
      rot: Math.random() * Math.PI * 2,
      life: 6.5,
      maxLife: 6.5,
    });
    if (this.floorBreaches.length > 36) {
      this.floorBreaches.splice(0, this.floorBreaches.length - 36);
    }
  }

  addVisorBloodSplatter(intensity = 1.0) {
    const drops = Math.floor(11 + intensity * 12);
    const dur = SCREEN_BLOOD_DISSOLVE_DURATION;
    for (let i = 0; i < drops; i++) {
      const edge = Math.random() < 0.58;
      const x = edge ? (Math.random() < 0.5 ? Math.random() * 0.32 : 0.68 + Math.random() * 0.32) : (0.12 + Math.random() * 0.76);
      const y = edge ? Math.random() : (Math.random() < 0.5 ? Math.random() * 0.30 : 0.70 + Math.random() * 0.30);
      this.visorBlood.push({
        x, y,
        r: 11 + Math.random() * 40,
        life: dur,
        maxLife: dur,
        drip: 0,
        dripSpeed: 18 + Math.random() * 34,
      });
    }
    if (this.visorBlood.length > 56) this.visorBlood.splice(0, this.visorBlood.length - 56);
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

    // Decay floor burrow cracks where enemies crawled up out of the floor
    if (this.floorBreaches && this.floorBreaches.length > 0) {
      for (let i = this.floorBreaches.length - 1; i >= 0; i--) {
        this.floorBreaches[i].life -= dt;
        if (this.floorBreaches[i].life <= 0) this.floorBreaches.splice(i, 1);
      }
    }

    // Slowly fade out floor blood stains & 3D floor blood mounds over 3.5 seconds
    for (let i = this.bloodDecals.length - 1; i >= 0; i--) {
      const d = this.bloodDecals[i];
      d.age += dt;
      if (d.isFloor && d.age >= d.maxAge) {
        this.bloodDecals.splice(i, 1);
      }
    }
    for (let i = this.bloodMounds3D.length - 1; i >= 0; i--) {
      const m = this.bloodMounds3D[i];
      m.age += dt;
      if (m.isFloor && m.age >= m.maxAge) {
        this.bloodMounds3D.splice(i, 1);
      }
    }

    // Update 3D physics-driven blood droplets, clots, torn meat, bones & organs!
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

        // Clamp inside circular perimeter walls
        const clampedGib = clampToArenaBounds(g.x, g.z, 0.4);
        if (clampedGib.clamped) {
          g.x = clampedGib.x;
          g.z = clampedGib.z;
          g.vx *= -0.35;
          g.vz *= -0.35;
        }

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

    if (this.explosionEffects) {
      for (let i = this.explosionEffects.length - 1; i >= 0; i--) {
        const ef = this.explosionEffects[i];
        ef.life -= dt;
        if (ef.life <= 0) {
          this.explosionEffects.splice(i, 1);
          continue;
        }
        if (ef.vx) ef.x += ef.vx * dt;
        if (ef.vy) ef.y += ef.vy * dt;
        if (ef.vz) ef.z += ef.vz * dt;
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

  _isPlayerInFrontOfWallBuy(state, ww) {
    if (!state || state.isMenu || !state.player || !ww) return false;
    const p = state.player;
    const [nx, , nz] = ww.normal || [0, 0, 1];
    const dx = p.x - ww.x;
    const dz = p.z - ww.z;
    const dVert = Math.abs((p.y || 0) - (ww.floorY || 0));
    if (dVert > 2.2) return false;
    const forwardDist = dx * nx + dz * nz;
    if (forwardDist < 0.1 || forwardDist > 5.5) return false;
    const lateralDist = Math.abs(dx * -nz + dz * nx);
    return lateralDist <= 4.2;
  }

  // Randomize 8 cut wall gashes across circular arena perimeter wall with ceiling-to-floor flowing dark red blood & bottomless 6 ft wide pools
  randomizeWallBloodGashes() {
    const wallR = (MAP_CONFIG.radius || MAP_CONFIG.halfSize) - 0.04;
    // Leaves North Overwatch RPG wall (-115..-65 deg), Trophy Vault SE arc (28..58 deg), and South Armory/Shield arc (62..118 deg) unobstructed
    const candidateAnglesDeg = [
      -152, -134, -46, -28,
      -10, 8, 22, 132,
      150, 168, 188, -170,
      142, -38, -162, -18,
    ];

    for (let i = candidateAnglesDeg.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = candidateAnglesDeg[i];
      candidateAnglesDeg[i] = candidateAnglesDeg[j];
      candidateAnglesDeg[j] = tmp;
    }

    this.wallBloodGashes = candidateAnglesDeg.slice(0, 8).map((deg, idx) => {
      const ang = ((deg + (Math.random() - 0.5) * 6.0) * Math.PI) / 180;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      return {
        x: ca * wallR,
        z: sa * wallR,
        nx: -ca,
        nz: -sa,
        width: 1.02 + Math.random() * 0.34,
        ceilingY: MAP_CONFIG.wallHeight || 8.4,
        poolDiameter: 1.90,
        flowSpeed: 0.72 + Math.random() * 0.32,
        phase: idx * 1.13 + Math.random() * 3.0,
      };
    });
  }

  _drawWallBloodGashes(mvp, camPos, camDir) {
    if (!this.wallBloodGashes || !this.wallBloodGashes.length) return;
    if (!this.textures.bloodGash || !this.textures.bloodFlow || !this.textures.bloodPoolBottomless) return;

    const gashVerts = [];
    const flowVerts = [];
    const poolVerts = [];

    const pushQuad = (arr, p0, p1, p2, p3, u0, v0, u1, v1, r, g, b, a) => {
      arr.push(
        p0[0], p0[1], p0[2], u0, v0, r, g, b, a,
        p1[0], p1[1], p1[2], u1, v0, r, g, b, a,
        p2[0], p2[1], p2[2], u1, v1, r, g, b, a,
        p0[0], p0[1], p0[2], u0, v0, r, g, b, a,
        p2[0], p2[1], p2[2], u1, v1, r, g, b, a,
        p3[0], p3[1], p3[2], u0, v1, r, g, b, a
      );
    };

    for (const g of this.wallBloodGashes) {
      // Tangent vector along wall face
      const tx = -g.nz;
      const tz = g.nx;
      const hw = g.width * 0.5;
      const yTop = g.ceilingY;

      // 1. Cut jagged wall gash flush against wall from ceiling to floor
      const gx = g.x + g.nx * 0.032;
      const gz = g.z + g.nz * 0.032;
      pushQuad(
        gashVerts,
        [gx - tx * hw, 0.01, gz - tz * hw],
        [gx + tx * hw, 0.01, gz + tz * hw],
        [gx + tx * hw, yTop, gz + tz * hw],
        [gx - tx * hw, yTop, gz - tz * hw],
        0, 1, 1, 0,
        0.92, 0.90, 0.90, 0.98
      );

      // 2. Flowing dark red blood pouring continuously from the ceiling down the gash into the pool
      const vScroll = -(this.time * g.flowSpeed + g.phase);
      const vRepeat = 3.2;
      const fx = g.x + g.nx * 0.068;
      const fz = g.z + g.nz * 0.068;
      const fhw = hw * 0.72;
      pushQuad(
        flowVerts,
        [fx - tx * fhw, 0.02, fz - tz * fhw],
        [fx + tx * fhw, 0.02, fz + tz * fhw],
        [fx + tx * fhw, yTop, fz + tz * fhw],
        [fx - tx * fhw, yTop, fz - tz * fhw],
        0, vScroll + vRepeat, 1, vScroll,
        0.86, 0.82, 0.82, 0.95
      );
      // Secondary arching dark-red blood cascade sheet falling slightly forward from the ceiling into the pool center
      const topX = g.x + g.nx * 0.14;
      const topZ = g.z + g.nz * 0.14;
      const botX = g.x + g.nx * 0.62;
      const botZ = g.z + g.nz * 0.62;
      const chw = hw * 0.42;
      const vScroll2 = -(this.time * (g.flowSpeed * 1.28) + g.phase * 1.7);
      pushQuad(
        flowVerts,
        [botX - tx * chw, 0.02, botZ - tz * chw],
        [botX + tx * chw, 0.02, botZ + tz * chw],
        [topX + tx * chw, yTop, topZ + tz * chw],
        [topX - tx * chw, yTop, topZ - tz * chw],
        0, vScroll2 + vRepeat, 1, vScroll2,
        0.78, 0.72, 0.72, 0.88
      );

      // 3. Bottomless 6 ft wide (1.90 world units diameter) dark red blood pool on the floor!
      const poolPulse = 1.0 + Math.sin(this.time * 2.2 + g.phase) * 0.022;
      const pr = (g.poolDiameter * 0.5) * poolPulse;
      const pcx = g.x + g.nx * (pr * 0.84);
      const pcz = g.z + g.nz * (pr * 0.84);
      const py = 0.026;
      pushQuad(
        poolVerts,
        [pcx - pr, py, pcz - pr],
        [pcx + pr, py, pcz - pr],
        [pcx + pr, py, pcz + pr],
        [pcx - pr, py, pcz + pr],
        0, 1, 1, 0,
        0.92, 0.88, 0.88, 0.98
      );
    }

    this._drawSpriteQuads(this.textures.bloodGash, mvp, camPos, camDir, gashVerts, { fog: 0.35 });
    this._drawSpriteQuads(this.textures.bloodFlow, mvp, camPos, camDir, flowVerts, { fog: 0.25 });
    this._drawSpriteQuads(this.textures.bloodPoolBottomless, mvp, camPos, camDir, poolVerts, { fog: 0.30 });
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
    gl.uniform1f(this.vmLoc.uOverclock, 0.75);
    gl.uniform1f(this.vmLoc.uTime, this.time);
    gl.uniform1f(this.vmLoc.uBrightness, this.brightness);
    gl.uniform1f(this.vmLoc.uDirectToneMap, this._directToneMap);

    const stride = 11 * 4;
    this._setEnabledAttribs([this.vmLoc.aPos, this.vmLoc.aNorm, this.vmLoc.aColor, this.vmLoc.aPart, this.vmLoc.aMetal]);

    const bindAndDraw = (mesh, worldMat) => {
      const mvMat = mat4Multiply(viewMat, worldMat);
      gl.uniformMatrix4fv(this.vmLoc.uModel, false, mvMat);
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
      if (this.vmLoc.aPos >= 0) gl.vertexAttribPointer(this.vmLoc.aPos, 3, gl.FLOAT, false, stride, 0);
      if (this.vmLoc.aNorm >= 0) gl.vertexAttribPointer(this.vmLoc.aNorm, 3, gl.FLOAT, false, stride, 3 * 4);
      if (this.vmLoc.aColor >= 0) gl.vertexAttribPointer(this.vmLoc.aColor, 3, gl.FLOAT, false, stride, 6 * 4);
      if (this.vmLoc.aPart >= 0) gl.vertexAttribPointer(this.vmLoc.aPart, 1, gl.FLOAT, false, stride, 9 * 4);
      if (this.vmLoc.aMetal >= 0) gl.vertexAttribPointer(this.vmLoc.aMetal, 1, gl.FLOAT, false, stride, 10 * 4);
      gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    };

    // Wall weapon buys are ONLY visible when standing in front of them on the wall (otherwise shown as box icons on minimap)
    for (const ww of MAP_CONFIG.wallWeapons) {
      if (!this._isPlayerInFrontOfWallBuy(state, ww)) continue;
      const mesh = this.wallWeaponMeshes[ww.id];
      if (!mesh) continue;
      const [nx, , nz] = ww.normal;
      // Rotate so local +X (right side of gun) points outward along wall normal
      const yaw = Math.atan2(-nz, nx);
      const scale = ww.id === 'rpg' ? 2.15 : 2.38;
      bindAndDraw(mesh, mat4Model(ww.x, ww.y, ww.z, yaw, scale, scale, 0));

      const sp = this._projectToScreen(ww.x + nx * 0.35, ww.y + 0.72, ww.z + nz * 0.35, mvp);
      if (sp && sp.dist < 8.0) {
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

    // Draw the 25% BIGGER 3D 5-Tier Shield Vest Station + Hovering Black Detailed 3D Vest inside the Blue!
    const ss = MAP_CONFIG.shieldStation;
    if (ss && this.shieldVestMesh) {
      const ssScale = ss.scale || 1.25;
      bindAndDraw(this.shieldVestMesh, mat4Model(ss.displayX, ss.displayY, ss.displayZ, 0, ssScale, ssScale, 0));

      if (this.shieldVestHoverMesh) {
        const hoverBob = Math.sin(this.time * 2.5) * 0.085;
        const hoverYaw = Math.sin(this.time * 1.15) * 0.36;
        const vestY = ss.displayY + 0.90 * ssScale + hoverBob;
        const vestZ = ss.displayZ - 0.04 * ssScale;
        bindAndDraw(this.shieldVestHoverMesh, mat4Model(ss.displayX, vestY, vestZ, hoverYaw, ssScale * 1.04, ssScale * 1.04, 0));
      }

      // Draw Longish 3D Tactical Armory Weapons Table (replaces Armory Box) with 3D displayed weapons!
      if (MAP_CONFIG.armoryKiosk) {
        const ak = MAP_CONFIG.armoryKiosk;
        const tx = ak.tableX ?? ak.x;
        const tz = ak.tableZ ?? 24.25;
        if (this.armoryTableMesh) {
          bindAndDraw(this.armoryTableMesh, mat4Model(tx, 0, tz, 0, 1.0, 1.0, 0));
        }
        if (this.armoryWeaponMeshes) {
          const awm = this.armoryWeaponMeshes;
          if (awm.pulse_rifle) {
            bindAndDraw(awm.pulse_rifle, mat4Transform3D(tx - 2.42, 1.24, tz + 0.08, 0, Math.PI * 0.5 - 0.10, 0.30, 1.48));
          }
          if (awm.shotgun) {
            bindAndDraw(awm.shotgun, mat4Transform3D(tx - 1.10, 1.24, tz + 0.08, 0, Math.PI * 0.5 + 0.06, 0.32, 1.44));
          }
          if (awm.smg) {
            bindAndDraw(awm.smg, mat4Transform3D(tx + 0.08, 1.25, tz + 0.04, 0, Math.PI * 0.5 - 0.08, 0.32, 1.48));
          }
          if (awm.deagle_akimbo) {
            bindAndDraw(awm.deagle_akimbo, mat4Transform3D(tx + 0.90, 1.11, tz - 0.14, 0, Math.PI * 0.5 - 0.34, Math.PI * 0.45, 1.65));
            bindAndDraw(awm.deagle_akimbo, mat4Transform3D(tx + 1.16, 1.11, tz + 0.14, 0, Math.PI * 0.5 + 0.36, Math.PI * 0.45, 1.65));
          }
          if (awm.melee) {
            bindAndDraw(awm.melee, mat4Transform3D(tx + 0.98, 1.09, tz - 0.42, 0, Math.PI * 0.5 - 0.14, Math.PI * 0.48, 1.45));
          }
          if (awm.rpg) {
            bindAndDraw(awm.rpg, mat4Transform3D(tx + 2.38, 1.28, tz + 0.06, 0, Math.PI * 0.5 + 0.08, 0.28, 1.32));
          }
        }

        if (this.revivalBandageMesh) {
          const revBob = Math.sin(this.time * 2.8 + 0.9) * 0.08;
          const revYaw = this.time * 1.15;
          bindAndDraw(this.revivalBandageMesh, mat4Model(tx, 2.08 + revBob, tz, revYaw, 0.96, 0.96, 0));
        }

        if (!state.isMenu) {
          const asp = this._projectToScreen(tx, 2.75, tz - 0.25, mvp);
          if (asp && asp.dist < 42.0) {
            screenTags.push({
              ...asp,
              isWallBuy: true,
              label: 'ARMORY WEAPONS TABLE',
              subLabel: 'WEAPONS & UPGRADES · PRESS [E] OR [B]',
              color: '#f59e0b',
            });
          }
        }
      }

      if (!state.isMenu) {
        const sp = this._projectToScreen(ss.displayX, ss.displayY + 2.25 * ssScale, ss.displayZ - 0.3, mvp);
        if (sp && sp.dist < 40.0) {
          const curTier = (state.player && state.player.shieldTier) || 0;
          const curShield = (state.player && state.player.shield) || 0;
          const maxShield = (state.player && state.player.maxShield) || 0;
          let label;
          let subLabel;
          if (curTier < 5) {
            label = `🛡 SHIELD VEST T${curTier + 1}/5 · 250 PTS`;
            subLabel = `ARMOR +40 (${(curTier + 1) * 40} MAX) · PRESS [E]`;
          } else if (curShield < maxShield) {
            label = `🛡 REFILL SHIELD T5/5 · 250 PTS`;
            subLabel = `RESTORE 200 ARMOR · PRESS [E]`;
          } else {
            label = `🛡 SHIELD VEST TIER 5/5 MAX`;
            subLabel = `${Math.ceil(curShield)} / ${maxShield} BALLISTIC ARMOR`;
          }
          screenTags.push({
            ...sp,
            isWallBuy: true,
            label,
            subLabel,
            color: '#38bdf8',
          });
        }
      }
    }

    // Draw Vance's Underground Trophy Vault 3D Mounted Boss Trophies + Entrance Marker
    if (!state.isMenu && MAP_CONFIG.trophyRoom) {
      const trRoom = MAP_CONFIG.trophyRoom;
      const st = trRoom.stairs;
      const collectedList = state.collectedTrophies || [];
      const collectedByBoss = new Map();
      for (const ct of collectedList) {
        collectedByBoss.set(ct.bossId, ct);
      }

      // Main floor stairwell entrance marker
      const pY = state.player ? (state.player.y || 0) : 0;
      if (pY > -2.0) {
        const entX = (st.x0 + st.x1) * 0.5;
        const esp = this._projectToScreen(entX, 2.85, st.z0, mvp);
        if (esp && esp.dist < 38.0) {
          screenTags.push({
            ...esp,
            isWallBuy: true,
            label: `▼ VANCE'S TROPHY VAULT`,
            subLabel: `${collectedByBoss.size} / ${(trRoom.pedestals || []).length} BOSS TROPHIES MOUNTED`,
            color: '#facc15',
          });
        }
      }

      // Mounted 3D Trophies spinning on their underground pedestals + ability plaques
      const floorY = trRoom.chamber.floorY;
      for (let pi = 0; pi < (trRoom.pedestals || []).length; pi++) {
        const ped = trRoom.pedestals[pi];
        const owned = collectedByBoss.get(ped.bossId);
        const spec = owned || BOSS_TROPHIES[ped.bossId] || getBossTrophy(ped.bossId);
        const topY = floorY + 1.08;
        if (owned && this.trophyMeshes) {
          const mesh = this.trophyMeshes[owned.meshKey] || this.trophyMeshes.fangtooth;
          if (mesh) {
            const bob = Math.sin(this.time * 2.4 + pi * 0.9) * 0.055;
            const yaw = this.time * 1.15 + pi * 0.7;
            const s = (mesh.worldScale || 1.0) * 1.12;
            bindAndDraw(mesh, mat4Model(ped.x, topY + 0.34 + bob, ped.z, yaw, s, s, 0.06));
          }
        }
        // Display pedestal plaques when Vance enters the stairwell or underground trophy vault
        if (pY < -0.5) {
          const psp = this._projectToScreen(ped.x, topY + (owned ? 0.96 : 0.42), ped.z, mvp);
          if (psp && psp.dist < 11.5) {
            if (owned) {
              screenTags.push({
                ...psp,
                isWallBuy: true,
                label: `🏆 ${owned.name} · ${owned.abilityName || 'ACTIVE'}`,
                subLabel: owned.abilityDesc || 'BOSS TROPHY POWER ACTIVE',
                color: owned.color || '#facc15',
              });
            } else {
              screenTags.push({
                ...psp,
                isWallBuy: true,
                label: `🔒 ${ped.label || (spec && spec.name) || 'BOSS TROPHY'}`,
                subLabel: spec && spec.abilityName ? `UNLOCKS: ${spec.abilityName}` : 'DEFEAT BOSS TO CLAIM',
                color: '#94a3b8',
              });
            }
          }
        }
      }
    }

    // Draw dropped 3D Boss Trophies (each unlocks a permanent Physical Ability + mounts in Vance's Trophy Vault!)
    if (!state.isMenu && state.trophies && state.trophies.length > 0 && this.trophyMeshes) {
      for (const tr of state.trophies) {
        const mesh = this.trophyMeshes[tr.meshKey] || this.trophyMeshes.fangtooth;
        if (!mesh) continue;
        const bob = tr.grounded ? Math.sin(this.time * 3.1 + tr.phase) * 0.085 : 0;
        const hoverY = tr.y + (tr.grounded ? 0.42 : 0.22) + bob;
        const yaw = (tr.spin || 0) + this.time * 1.65;
        const tilt = tr.grounded ? Math.sin(this.time * 1.9 + tr.phase) * 0.14 : (tr.tilt || 0);
        const s = mesh.worldScale || 1.0;
        bindAndDraw(mesh, mat4Model(tr.x, hoverY, tr.z, yaw, s, s, tilt));

        const sp = this._projectToScreen(tr.x, hoverY + 0.56, tr.z, mvp);
        if (sp && sp.dist < 56.0) {
          screenTags.push({
            ...sp,
            isWallBuy: true,
            label: `🏆 ${tr.name}`,
            subLabel: tr.abilityName
              ? `⚡ ${tr.abilityName} · +${tr.bonusPoints || 350} PTS`
              : `BOSS TROPHY · +${tr.bonusPoints || 350} PTS`,
            color: tr.color || '#ffd54f',
          });
        }
      }
    }

    // Draw dropped spinning 3D Gold Coins from defeated Bosses
    if (!state.isMenu && state.coins && state.coins.length > 0 && this.coinMesh) {
      for (const c of state.coins) {
        const bob = c.grounded ? Math.sin(this.time * 5.2 + c.phase) * 0.04 : 0;
        const coinY = c.y + 0.14 + bob;
        const yaw = (c.spin || 0) + this.time * (c.spinSpeed || 5.4);
        const pitch = c.grounded ? Math.sin(this.time * 3.4 + c.phase) * 0.16 : (c.tumble || 0);
        const sc = c.scale || 1.0;
        bindAndDraw(this.coinMesh, mat4Model(c.x, coinY, c.z, yaw, sc, sc, pitch));
      }
    }

  }

  _drawProtectiveWall(mvp, camPos, camDir, state) {
    if (state && state.isMenu) return;
    const p = state && state.player;
    const px = p ? p.x : camPos[0];
    const pz = p ? p.z : camPos[2];
    const half = (MAP_CONFIG.radius || MAP_CONFIG.halfSize) - 0.62;
    const h = 6.6;
    const verts = [];
    const pulse = 0.85 + 0.15 * Math.sin(this.time * 2.8);

    const pushWall = (x0, z0, x1, z1, distToPlayer) => {
      // Subtle always-on containment shimmer + stronger protective glow when player approaches within 10m
      const prox = Math.max(0, 1 - distToPlayer / 10.5);
      const alpha = (0.045 + prox * prox * 0.24) * pulse;
      if (alpha <= 0.01) return;
      const r = 0.14, g = 0.82, b = 0.96;
      const push = (x, y, z, u, v, a) => verts.push(x, y, z, u, v, r, g, b, a);
      const topA = alpha * 0.22;
      const botA = alpha;
      push(x0, 0.04, z0, 0, 1, botA);
      push(x1, 0.04, z1, 1, 1, botA);
      push(x1, h, z1, 1, 0, topA);
      push(x0, 0.04, z0, 0, 1, botA);
      push(x1, h, z1, 1, 0, topA);
      push(x0, h, z0, 0, 0, topA);
    };

    if (MAP_CONFIG.circular) {
      const segs = MAP_CONFIG.perimeterSegments || 48;
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        const x0 = Math.cos(a0) * half, z0 = Math.sin(a0) * half;
        const x1 = Math.cos(a1) * half, z1 = Math.sin(a1) * half;
        const mx = (x0 + x1) * 0.5;
        const mz = (z0 + z1) * 0.5;
        pushWall(x0, z0, x1, z1, Math.hypot(px - mx, pz - mz));
      }
    } else {
      pushWall(-half, -half, half, -half, Math.abs(pz - (-half)));
      pushWall(half, half, -half, half, Math.abs(pz - half));
      pushWall(-half, half, -half, -half, Math.abs(px - (-half)));
      pushWall(half, -half, half, half, Math.abs(px - half));
    }

    if (verts.length) {
      const gl = this.gl;
      gl.depthMask(false);
      this._drawSpriteQuads(this.textures.particle, mvp, camPos, camDir, verts, { fog: 0.12 });
      gl.depthMask(true);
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
    gl.uniform1f(this.sLoc.uDirectToneMap, this._directToneMap);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(this.sLoc.uTex, 0);

    // Reuse pre-allocated scratch Float32Array to avoid per-draw GC allocations
    const n = verts.length;
    if (!this._dynScratchBuf || this._dynScratchBuf.length < n) {
      let nextCap = Math.max(8192, this._dynScratchBuf ? this._dynScratchBuf.length * 2 : 8192);
      while (nextCap < n) nextCap *= 2;
      this._dynScratchBuf = new Float32Array(nextCap);
    }
    for (let i = 0; i < n; i++) this._dynScratchBuf[i] = verts[i];

    gl.bindBuffer(gl.ARRAY_BUFFER, this.dynVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this._dynScratchBuf.subarray(0, n), gl.DYNAMIC_DRAW);

    const stride = 9 * 4;
    this._setEnabledAttribs([this.sLoc.aPos, this.sLoc.aUV, this.sLoc.aColor]);
    if (this.sLoc.aPos >= 0) gl.vertexAttribPointer(this.sLoc.aPos, 3, gl.FLOAT, false, stride, 0);
    if (this.sLoc.aUV >= 0) gl.vertexAttribPointer(this.sLoc.aUV, 2, gl.FLOAT, false, stride, 3 * 4);
    if (this.sLoc.aColor >= 0) gl.vertexAttribPointer(this.sLoc.aColor, 4, gl.FLOAT, false, stride, 5 * 4);

    gl.drawArrays(gl.TRIANGLES, 0, n / 9);
  }

  _pushBillboard(arr, x, y, z, w, h, right, up, col = [1, 1, 1, 1]) {
    const hw = w * 0.5;
    const rx = right[0] * hw, ry = right[1] * hw, rz = right[2] * hw;
    const ux = up[0] * h, uy = up[1] * h, uz = up[2] * h;
    const r = col[0], g = col[1], b = col[2], a = col[3];

    const blx = x - rx, bly = y - ry, blz = z - rz;
    const brx = x + rx, bry = y + ry, brz = z + rz;
    const trx = brx + ux, try_ = bry + uy, trz = brz + uz;
    const tlx = blx + ux, tly = bly + uy, tlz = blz + uz;

    arr.push(
      blx, bly, blz, 0, 1, r, g, b, a,
      brx, bry, brz, 1, 1, r, g, b, a,
      trx, try_, trz, 1, 0, r, g, b, a,
      blx, bly, blz, 0, 1, r, g, b, a,
      trx, try_, trz, 1, 0, r, g, b, a,
      tlx, tly, tlz, 0, 0, r, g, b, a
    );
  }

  updateMenuDiorama(dt) {
    // Clean atmospheric dark subterranean Bio-Lab corridor backdrop (Soldier Vance removed from menu)
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 1.4);
    this.dynamicLight.x = 0.0;
    this.dynamicLight.y = 4.2;
    this.dynamicLight.z = 16.0;
    this.dynamicLight.color = [0.85, 0.14, 0.10];
    this.dynamicLight.intensity = 0.28 + pulse * 0.22;
  }

  _drawMenuDiorama(proj, viewData, mvp, camPos, camDir) {
    // Soldier Vance & menu swarm removed — clean 3D subterranean corridor background
  }

  _drawAmbientAtmosphere(mvp, camPos, camDir, viewData) {
    if (!this.ambientDust.length) return;
    const dustVerts = [];
    const t = this.time;
    const flick1 = 0.65 + 0.35 * Math.sin(t * 3.1) * Math.sin(t * 11.7 + 0.8);

    // Overhead volumetric emergency beacon glow halos (scaled +15% + golden Trophy Vault beacons)
    const beacons = [
      { x: 0, y: 7.0, z: 0.0, s: 3.8, col: [1.0, 0.16, 0.10, 0.26 * flick1] },
      { x: 0, y: 7.0, z: -17.8, s: 3.4, col: [0.95, 0.20, 0.14, 0.20] },
      { x: 0, y: 7.5, z: 10.6, s: 3.2, col: [0.68, 0.84, 1.0, 0.18] },
      { x: 0, y: 5.2, z: 19.8, s: 2.8, col: [1.0, 0.72, 0.34, 0.22] },
      { x: 10.6, y: -0.9, z: 18.9, s: 2.8, col: [1.0, 0.80, 0.32, 0.24] },
    ];
    for (const b of beacons) {
      this._pushBillboard(dustVerts, b.x, b.y - b.s * 0.5, b.z, b.s, b.s, viewData.right, viewData.up, b.col);
    }

    // Floating 3D dust motes & drifting facility ash embers illuminated by flashlight & beacons
    for (const d of this.ambientDust) {
      const wx = camPos[0] + ((d.ox + Math.sin(t * d.speed + d.phase) * 1.1 + 13) % 26 + 26) % 26 - 13;
      const wz = camPos[2] + ((d.oz + Math.cos(t * d.speed * 0.8 + d.phase) * 1.1 + 13) % 26 + 26) % 26 - 13;
      const wy = ((d.oy + t * (d.ember ? 0.22 : -0.06)) % 6.2 + 6.2) % 6.2 + 0.25;
      const col = d.ember
        ? [1.0, 0.36, 0.12, 0.42]
        : [0.72, 0.78, 0.88, 0.16];
      this._pushBillboard(dustVerts, wx, wy, wz, d.size, d.size, viewData.right, viewData.up, col);
    }
    this._drawSpriteQuads(this.textures.particle, mvp, camPos, camDir, dustVerts, { fog: 0.32 });
  }

  _runPostProcessing(state) {
    const gl = this.gl;
    const fbos = this.postFBOs;
    if (!fbos || !this.postFxReady) return;

    const isUltra = this.qualityPreset === 'ultra1080';
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.postQuadVbo);

    // Pass 1: Extract HDR Emissive & Specular Bloom into quarter-res bloomA
    if (isUltra) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbos.bloomA.fbo);
      gl.viewport(0, 0, fbos.bloomA.width, fbos.bloomA.height);
      gl.useProgram(this.bloomExtractProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, fbos.scene.tex);
      gl.uniform1i(this.postLoc.extract.uSceneTex, 0);
      gl.uniform1f(this.postLoc.extract.uThreshold, 0.78);
      this._setEnabledAttribs([this.postLoc.extract.aPos]);
      gl.vertexAttribPointer(this.postLoc.extract.aPos, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      // Pass 2: Horizontal 9-tap Gaussian blur (bloomA -> bloomB)
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbos.bloomB.fbo);
      gl.useProgram(this.blurProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, fbos.bloomA.tex);
      gl.uniform1i(this.postLoc.blur.uTex, 0);
      gl.uniform2f(this.postLoc.blur.uDir, 1.35 / fbos.bloomA.width, 0.0);
      this._setEnabledAttribs([this.postLoc.blur.aPos]);
      gl.vertexAttribPointer(this.postLoc.blur.aPos, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      // Pass 3: Vertical 9-tap Gaussian blur (bloomB -> bloomA)
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbos.bloomA.fbo);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, fbos.bloomB.tex);
      gl.uniform2f(this.postLoc.blur.uDir, 0.0, 1.35 / fbos.bloomA.height);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    // Pass 4: Final 1080p Composite (CAS Sharpening + Chromatic Aberration + Optical Bloom + ACES Filmic + Grain)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.glCanvas.width, this.glCanvas.height);
    gl.useProgram(this.postCompProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, fbos.scene.tex);
    gl.uniform1i(this.postLoc.comp.uSceneTex, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, fbos.bloomA.tex);
    gl.uniform1i(this.postLoc.comp.uBloomTex, 1);
    gl.uniform2f(this.postLoc.comp.uTexelSize, 1.0 / this.glCanvas.width, 1.0 / this.glCanvas.height);
    gl.uniform1f(this.postLoc.comp.uTime, this.time);
    gl.uniform1f(this.postLoc.comp.uBrightness, this.brightness);
    gl.uniform1f(this.postLoc.comp.uBloomStrength, isUltra ? 0.54 : 0.0);
    gl.uniform1f(this.postLoc.comp.uSharpness, isUltra ? 0.42 : 0.25);
    const dmgChroma = Math.min(1.0, (state.damageFlash || 0) * 1.4 + (state.muzzleFlash || 0) * 0.35 + (state.nukeFlash || 0));
    gl.uniform1f(this.postLoc.comp.uChroma, isUltra ? dmgChroma : 0.0);
    this._setEnabledAttribs([this.postLoc.comp.aPos]);
    gl.vertexAttribPointer(this.postLoc.comp.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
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

    const usePostFx = this.postFxReady && this.postFBOs && this.qualityPreset !== 'perf720';
    this._directToneMap = usePostFx ? 0.0 : 1.0;

    if (usePostFx) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.postFBOs.scene.fbo);
      gl.viewport(0, 0, this.postFBOs.scene.width, this.postFBOs.scene.height);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.glCanvas.width, this.glCanvas.height);
    }

    // Pitch-dark subterranean horror abyss backdrop
    gl.clearColor(0.008, 0.007, 0.012, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 1. Draw Static Expanded Dark Horror Blacksite Arena World (1024p PBR Albedo + Tangent Normal/Roughness Maps)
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
    gl.uniform1f(this.wLoc.uDirectToneMap, this._directToneMap);

    const metalByTex = {
      wall: 0.42,
      floor: 0.06,
      ceiling: 0.16,
      crate: 0.34,
      pillar: 0.46,
      platform: 0.72,
      ramp: 0.68,
      armory: 0.52,
    };

    const stride = 11 * 4;
    this._setEnabledAttribs([this.wLoc.aPos, this.wLoc.aNorm, this.wLoc.aUV, this.wLoc.aColor]);
    for (const [texKey, batch] of Object.entries(this.staticBatches)) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.textures[texKey]);
      gl.uniform1i(this.wLoc.uTex, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.normalTextures[texKey] || this.defaultNormalTex);
      gl.uniform1i(this.wLoc.uNormalTex, 1);

      gl.uniform1f(this.wLoc.uMaterialMetal, metalByTex[texKey] !== undefined ? metalByTex[texKey] : 0.25);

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

    // 2. Draw Floor (3.5s Fade) & Persistent Wall Glossy Arterial Blood / Ichor Decals
    gl.depthMask(false);
    const bloodVerts1 = [];
    const bloodVerts2 = [];
    const ichorVerts = [];
    for (const d of this.bloodDecals) {
      let alpha = 0.96;
      if (d.isFloor) {
        const fade = computeFloorBloodFade(d.age, d.maxAge);
        if (fade <= 0.004) continue;
        alpha = 0.96 * fade;
      }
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
      const push = (p, u, v) => target.push(p[0], p[1], p[2], u, v, 1, 1, 1, alpha);
      push(p0, 0, 1); push(p1, 1, 1); push(p2, 1, 0);
      push(p0, 0, 1); push(p2, 1, 0); push(p3, 0, 0);
    }
    this._drawSpriteQuads(this.textures.bloodDecal, mvp, camPos, camDir, bloodVerts1);
    this._drawSpriteQuads(this.textures.bloodDecal2, mvp, camPos, camDir, bloodVerts2);
    this._drawSpriteQuads(this.textures.ichorDecal, mvp, camPos, camDir, ichorVerts);

    // 2B. Draw 8 Randomized Cut Wall Gashes with Ceiling-to-Floor Flowing Dark Red Blood & Bottomless 6ft Pools!
    this._drawWallBloodGashes(mvp, camPos, camDir);

    // 2C. Draw Smooth Protective Perimeter Containment Wall
    this._drawProtectiveWall(mvp, camPos, camDir, state);

    // 3. Draw Cracked Floor Breach Burrow Fissures (enemies crawl up through the floor — red portals removed!)
    const flatRight = [Math.cos(cam.yaw), 0, -Math.sin(cam.yaw)];
    const worldUp = [0, 1, 0];
    if (this.floorBreaches && this.floorBreaches.length > 0 && this.textures.floorBreach) {
      const breachVerts = [];
      for (const br of this.floorBreaches) {
        const lifeT = Math.max(0, Math.min(1, br.life / Math.max(0.1, br.maxLife)));
        const openT = Math.min(1, (br.maxLife - br.life) / 0.25);
        const alpha = (lifeT < 0.35 ? lifeT / 0.35 : 1.0) * 0.94;
        const r = br.radius * (0.45 + 0.55 * openT);
        const fy = (br.y || 0) + 0.022;
        const c = Math.cos(br.rot || 0);
        const s = Math.sin(br.rot || 0);
        const x0 = br.x + (-r * c - -r * s), z0 = br.z + (-r * s + -r * c);
        const x1 = br.x + (r * c - -r * s),  z1 = br.z + (r * s + -r * c);
        const x2 = br.x + (r * c - r * s),   z2 = br.z + (r * s + r * c);
        const x3 = br.x + (-r * c - r * s),  z3 = br.z + (-r * s + r * c);
        breachVerts.push(
          x0, fy, z0, 0, 1, 1, 1, 1, alpha,
          x1, fy, z1, 1, 1, 1, 1, 1, alpha,
          x2, fy, z2, 1, 0, 1, 1, 1, alpha,
          x0, fy, z0, 0, 1, 1, 1, 1, alpha,
          x2, fy, z2, 1, 0, 1, 1, 1, alpha,
          x3, fy, z3, 0, 0, 1, 1, 1, alpha
        );
      }
      if (breachVerts.length) {
        this._drawSpriteQuads(this.textures.floorBreach, mvp, camPos, camDir, breachVerts, { fog: 0.45 });
      }
    }

    const coreVerts = [];
    const coreWave = 0.5 + 0.5 * Math.sin(this.time * 3.4);
    this._pushBillboard(coreVerts, 0, 1.1, 0.0, 1.2 + coreWave * 0.22, 6.2, flatRight, worldUp, [0.95, 0.12, 0.12, 0.20]);
    // Wall-buy glow halos, Shield Station glow, Armory Table light, and Vance's Underground Trophy Vault gold beacons
    if (!state.isMenu && MAP_CONFIG.wallWeapons) {
      const wallGlowVerts = [];
      for (let i = 0; i < MAP_CONFIG.wallWeapons.length; i++) {
        const ww = MAP_CONFIG.wallWeapons[i];
        if (!this._isPlayerInFrontOfWallBuy(state, ww)) continue;
        const [nx, , nz] = ww.normal;
        const mesh = this.wallWeaponMeshes[ww.id];
        const ac = (mesh && mesh.accentCol) || [0.25, 1.0, 0.35];
        const pulse = 0.84 + 0.22 * Math.sin(this.time * 4.5 + i * 1.4);
        const gx = ww.x + nx * 0.28;
        const gy = ww.y - 0.1;
        const gz = ww.z + nz * 0.28;
        this._pushBillboard(wallGlowVerts, gx, gy - 1.45, gz, 3.6 * pulse, 3.0 * pulse, viewData.right, viewData.up, [ac[0], ac[1], ac[2], 0.45 * pulse]);
        this._pushBillboard(wallGlowVerts, gx, gy - 0.80, gz, 2.0 * pulse, 1.7 * pulse, viewData.right, viewData.up, [Math.min(1, ac[0] + 0.45), Math.min(1, ac[1] + 0.45), Math.min(1, ac[2] + 0.45), 0.65 * pulse]);
      }
      if (MAP_CONFIG.shieldStation) {
        const ss = MAP_CONFIG.shieldStation;
        const ssScale = ss.scale || 1.25;
        const spulse = 0.88 + 0.18 * Math.sin(this.time * 4.6);
        this._pushBillboard(wallGlowVerts, ss.displayX, ss.displayY - 0.35 * ssScale, ss.displayZ - 0.35, 3.8 * ssScale * spulse, 3.5 * ssScale * spulse, viewData.right, viewData.up, [0.12, 0.72, 1.0, 0.56 * spulse]);
        this._pushBillboard(wallGlowVerts, ss.displayX, 0.05, ss.displayZ - 0.35, 1.35 * ssScale * spulse, 3.5 * ssScale, flatRight, worldUp, [0.18, 0.85, 1.0, 0.32 * spulse]);
      }
      if (MAP_CONFIG.armoryKiosk) {
        const ak = MAP_CONFIG.armoryKiosk;
        const tx = ak.tableX ?? ak.x;
        const tz = ak.tableZ ?? 24.25;
        const apulse = 0.90 + 0.12 * Math.sin(this.time * 3.4);
        for (const ox of [-2.1, 0.0, 2.1]) {
          this._pushBillboard(wallGlowVerts, tx + ox, 0.85, tz - 0.55, 2.6 * apulse, 1.8 * apulse, viewData.right, viewData.up, [1.0, 0.68, 0.18, 0.24 * apulse]);
        }
      }
      // Vance's Underground Trophy Vault entrance & collected pedestal aura halos
      if (MAP_CONFIG.trophyRoom) {
        const st = MAP_CONFIG.trophyRoom.stairs;
        const entX = (st.x0 + st.x1) * 0.5;
        const gp = 0.85 + 0.18 * Math.sin(this.time * 3.2);
        this._pushBillboard(wallGlowVerts, entX, 1.85, st.z0, 2.8 * gp, 2.2 * gp, viewData.right, viewData.up, [1.0, 0.78, 0.22, 0.34 * gp]);
        const collectedMap = new Map();
        for (const ct of (state.collectedTrophies || [])) collectedMap.set(ct.bossId, ct);
        for (const ped of (MAP_CONFIG.trophyRoom.pedestals || [])) {
          const owned = collectedMap.get(ped.bossId);
          if (!owned) continue;
          const gc = owned.glowColor || [1.0, 0.82, 0.25];
          const pp = 0.86 + 0.16 * Math.sin(this.time * 4.2 + ped.x);
          const py = MAP_CONFIG.trophyRoom.chamber.floorY + 1.28;
          this._pushBillboard(wallGlowVerts, ped.x, py - 0.25, ped.z, 1.35 * pp, 1.35 * pp, viewData.right, viewData.up, [gc[0], gc[1], gc[2], 0.38]);
        }
      }
      if (wallGlowVerts.length) {
        this._drawSpriteQuads(this.textures.particle, mvp, camPos, camDir, wallGlowVerts, { fog: 0.04 });
      }
    }
    for (const a of state.aliens) {
      if (a.hp > 0 && a.flying) {
        const s = a.boss ? 1.15 : a.type === 'wasp' ? 1.04 : 0.52;
        const fy = 0.04;
        coreVerts.push(
          a.x - s, fy, a.z - s, 0, 1, 0.02, 0.02, 0.03, 0.55,
          a.x + s, fy, a.z - s, 1, 1, 0.02, 0.02, 0.03, 0.55,
          a.x + s, fy, a.z + s, 1, 0, 0.02, 0.02, 0.03, 0.55,
          a.x - s, fy, a.z - s, 0, 1, 0.02, 0.02, 0.03, 0.55,
          a.x + s, fy, a.z + s, 1, 0, 0.02, 0.02, 0.03, 0.55,
          a.x - s, fy, a.z + s, 0, 0, 0.02, 0.02, 0.03, 0.55
        );
      }
    }
    this._drawSpriteQuads(this.textures.particle, mvp, camPos, camDir, coreVerts, { fog: 0.35 });
    gl.depthMask(true);

    // 3B. Batched TRUE 3D Glossy Blood Mounds, Wall Drips, Gore Gibs & 3D Articulated Entities
    this._begin3DEntityPass(mvp, camPos, camDir);
    for (const m of this.bloodMounds3D) {
      if (m.isFloor) continue;
      const mesh = this.bloodMeshes[m.meshKey];
      if (!mesh) continue;
      const modelMat = mat4Transform3D(m.x, m.y, m.z, m.rx, m.ry, m.rz, m.sx, m.sy, m.sz);
      this._draw3DEntity(mesh, mvp, modelMat, camPos, camDir, {});
    }
    gl.depthMask(false);
    for (const m of this.bloodMounds3D) {
      if (!m.isFloor) continue;
      const mesh = this.bloodMeshes[m.meshKey];
      if (!mesh) continue;
      const fade = computeFloorBloodFade(m.age, m.maxAge);
      if (fade <= 0.004) continue;
      const sy = m.sy * (0.25 + 0.75 * fade);
      const modelMat = mat4Transform3D(m.x, m.y, m.z, m.rx, m.ry, m.rz, m.sx, sy, m.sz);
      this._draw3DEntity(mesh, mvp, modelMat, camPos, camDir, { alpha: fade });
    }
    gl.depthMask(true);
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

    // 4. Draw TRUE 3D Articulated Enemy Models (including long multi-segment Maul the Unending!) + Multiplayer Teammates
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
        const isFrozen = (a.frozenTimer || 0) > 0 || Boolean(a.frozen);
        const isShocked = !isFrozen && ((a.shockTimer || 0) > 0 || Boolean(a.shocked));
        const isEmerging = (a.emergeTimer || 0) > 0 && (a.emergeDuration || 0) > 0;
        const emergeProg = isEmerging ? (1 - Math.max(0, Math.min(1, a.emergeTimer / a.emergeDuration))) : 1;
        const emergeEase = isEmerging ? (1 - Math.pow(1 - emergeProg, 2.6)) : 1;
        const shockJitX = isShocked ? Math.sin(this.time * 68.0 + (a.animOffset || 0) * 11.0) * 0.085 : 0;
        const shockJitZ = isShocked ? Math.cos(this.time * 74.0 + (a.animOffset || 0) * 13.0) * 0.085 : 0;
        const shockStrobe = isShocked ? (0.5 + 0.5 * Math.sin(this.time * 46.0 + (a.animOffset || 0) * 7.0)) : 0;
        const flashWhite = Math.min(1, Math.max(a.hitFlash || 0, isShocked ? shockStrobe * 0.45 : 0));
        const overrideColor = isFrozen
          ? [0.30, 0.88, 1.0]
          : isShocked
          ? (shockStrobe > 0.65 ? [0.92, 0.99, 1.0] : [0.16, 0.92, 1.0])
          : undefined;
        const overrideMix = isFrozen ? 0.72 : isShocked ? (0.48 + shockStrobe * 0.36) : 0.0;

        // Special articulated 22-segment long serpentine rendering for MAUL THE UNENDING!
        if (a.type === 'maul_unending' && a.segments && a.segments.length > 0 && this.entityMeshes.maul_segment) {
          const segs = a.segments;
          const totalSegs = segs.length;
          const attackAmt = (isFrozen || isShocked) ? 0 : Math.min(1.2, a.attackAnim > 0 ? a.attackAnim * 3.0 : 0);
          const baseAnim = isFrozen ? (a.frozenPhase || 0) : this.time * (isShocked ? 12.0 : 5.4);
          for (let si = totalSegs - 1; si >= 0; si--) {
            const seg = segs[si];
            const frac = si / Math.max(1, totalSegs - 1);
            // Smooth staggered floor-emergence along Maul's length so he slithers up out of the cracked floor!
            const segEmerge = isEmerging
              ? Math.max(0, Math.min(1, (emergeProg * 1.45 - frac * 0.45)))
              : 1;
            const segYOff = isEmerging ? -2.4 * (1 - segEmerge) : 0;
            const segMesh = si === 0
              ? this.entityMeshes.maul_unending
              : si === totalSegs - 1
              ? (this.entityMeshes.maul_tail || this.entityMeshes.maul_segment)
              : this.entityMeshes.maul_segment;
            // Taper gently from massive broad fore-body down to sinuous venomous tail
            const segScaleXZ = si === 0
              ? 1.15
              : si === totalSegs - 1
              ? 0.92
              : (1.06 - frac * 0.34);
            const segScaleY = si === 0
              ? 1.16
              : si === totalSegs - 1
              ? 0.92
              : (1.02 - frac * 0.28);
            const waveRise = isFrozen ? 0 : Math.sin(this.time * 4.2 - si * 0.55) * 0.09 * (1 - frac * 0.4);
            const segYaw = seg.yaw !== undefined ? seg.yaw : Math.atan2(cam.x - seg.x, cam.z - seg.z);
            const pitch = si === 0 ? (attackAmt * 0.34 + (isEmerging ? (1 - segEmerge) * 0.55 : 0)) : 0;
            const modelMat = mat4Model(
              seg.x + shockJitX,
              (seg.y || 0) + waveRise + segYOff,
              seg.z + shockJitZ,
              segYaw,
              segScaleY,
              segScaleXZ,
              pitch
            );
            this._draw3DEntity(segMesh, mvp, modelMat, camPos, camDir, {
              animPhase: baseAnim - si * 0.62,
              attack: si === 0 ? attackAmt : 0,
              isFlying: false,
              twitch: isFrozen ? 0 : isShocked ? 2.4 : (si === 0 ? 0.32 : 0.16),
              flashWhite,
              overrideColor,
              overrideMix,
            });
          }
          // Bosses use ONLY the one dedicated top-center boss health bar (no floating duplicate)
          continue;
        }

        const isMotherLunging = a.type === 'mother_of_nothing' && !isFrozen && !isShocked && (a.lungeTimer || 0) > 0;
        const mesh = isMotherLunging
          ? (this.entityMeshes.mother_of_nothing_lunge || this.entityMeshes.mother_of_nothing)
          : (this.entityMeshes[a.type] || this.entityMeshes.skitter);
        const yawToCam = Math.atan2(cam.x - a.x, cam.z - a.z);
        const dist = Math.sqrt(ent.distSq);
        const animSpeed = a.type === 'mother_of_nothing'
          ? (isMotherLunging ? 9.5 : 3.2)
          : a.type === 'broodmother' ? 7.6
          : a.type === 'maul_unending' ? 4.4 : a.type === 'hollow_celestial' ? 10.6 : a.flying ? (a.boss ? 14 : 28) : a.crawler ? 15.3 : a.type === 'skitter' ? 11.5 : 8.2;
        const effectiveAnimSpeed = isEmerging ? animSpeed * 1.65 : animSpeed;
        const animPhase = isFrozen
          ? (a.frozenPhase !== undefined ? a.frozenPhase : (a.animOffset || 0) * 6.28)
          : (this.time * (isShocked ? effectiveAnimSpeed * 2.4 : effectiveAnimSpeed) + (a.animOffset || 0) * 6.28);
        const lungeBoost = (!isFrozen && !isShocked && a.lungeTimer > 0) ? (a.type === 'mother_of_nothing' ? 0.72 : 0.55) : 0;
        const attackAmt = (isFrozen || isShocked) ? 0 : Math.min(1.25, (a.attackAnim > 0 ? Math.min(1, a.attackAnim * 3.2) : 0) + lungeBoost);
        const baseTwitch = a.type === 'mother_of_nothing' ? (isMotherLunging ? 0.95 : 0.24) : a.type === 'broodmother' ? 0.22 : a.type === 'maul_unending' ? 0.32 : a.type === 'hollow_celestial' ? 0.88 : a.type === 'skitter' || a.type === 'reaper' ? 1.15 : a.crawler ? 1.05 : a.type === 'spitter' || a.type === 'leviathan' ? 0.85 : a.boss ? 0.65 : 0.75;
        const proxBoost = dist < 8.5 ? (1.0 - dist / 8.5) * (a.type === 'broodmother' ? 0.25 : 0.9) : 0;
        const twitch = isFrozen ? 0 : isShocked ? (baseTwitch + 2.35) : (baseTwitch + proxBoost + attackAmt * 0.8);
        const scaleY = a.height;
        const scaleXZ = a.type === 'mother_of_nothing'
          ? a.height * 0.78
          : a.type === 'hollow_celestial' ? a.height * 1.38 : (a.crawler || a.flying || a.type === 'broodmother') ? a.height * 1.18 : a.height;
        let renderY = a.y;
        let crawlPitch = attackAmt * 0.38;
        if (a.type === 'mother_of_nothing' && (a.revealTimer || 0) > 0 && (a.revealDuration || 0) > 0) {
          const revT = 1 - Math.max(0, Math.min(1, a.revealTimer / a.revealDuration));
          const eased = 1 - Math.pow(1 - revT, 3);
          renderY = a.y - a.height * 0.92 * (1 - eased);
        } else if (isEmerging) {
          // Enemies visibly crawl up out of the cracked floor instead of portals!
          renderY = a.y - a.height * 0.94 * (1 - emergeEase);
          crawlPitch += (1 - emergeEase) * 0.56;
        }
        const modelMat = mat4Model(a.x + shockJitX, renderY, a.z + shockJitZ, yawToCam, scaleY, scaleXZ, crawlPitch);

        this._draw3DEntity(mesh, mvp, modelMat, camPos, camDir, {
          animPhase,
          attack: attackAmt,
          isFlying: !!a.flying && !isFrozen,
          twitch,
          flashWhite,
          overrideColor,
          overrideMix,
        });

        // Only non-boss enemies get floating overhead health bars (bosses use the ONE dedicated boss health bar!)
        if (!a.boss && (a.hp < a.maxHp || isFrozen || isShocked)) {
          const sp = this._projectToScreen(a.x, renderY + a.height + 0.25, a.z, mvp);
          if (sp) {
            const statusSuffix = isFrozen ? '❄ FROZEN' : isShocked ? '⚡ SHOCKED' : '';
            screenTags.push({
              ...sp,
              hp: a.hp,
              maxHp: a.maxHp,
              label: statusSuffix,
              isBoss: false,
              isFrozen,
              isShocked,
            });
          }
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
    this._end3DEntityPass();

    // 5. Projectiles (Acid Orbs, Frag Grenades, Ice Cryo Grenades, Thrown Gas Cans & Lit Cigarettes) + Poured Gas Circles, Freeze Zones & Fire Blasts!
    gl.depthMask(false);

    // 5A. Poured Gasoline Circles on the floor (glistening dark oil slick ring)
    if (state.gasZones && state.gasZones.length > 0) {
      const poolVerts = [];
      for (const gz of state.gasZones) {
        const r = gz.radius * Math.min(1, gz.spread || 1);
        const fy = (gz.y || 0) + 0.055;
        const alpha = gz.ignited ? Math.min(0.85, (gz.life || 1) / 5.0 + 0.25) : 0.92;
        const push = (p, u, v) => poolVerts.push(p[0], p[1], p[2], u, v, 1, 1, 1, alpha);
        push([gz.x - r, fy, gz.z - r], 0, 1); push([gz.x + r, fy, gz.z - r], 1, 1); push([gz.x + r, fy, gz.z + r], 1, 0);
        push([gz.x - r, fy, gz.z - r], 0, 1); push([gz.x + r, fy, gz.z + r], 1, 0); push([gz.x - r, fy, gz.z + r], 0, 0);
      }
      this._drawSpriteQuads(this.textures.gasPool, mvp, camPos, camDir, poolVerts, { fog: 0.25 });
    }

    // 5A2. Cryo Ice Grenade Frozen Ground Rings (shimmering ice-blue frost zone)
    if (state.freezeZones && state.freezeZones.length > 0) {
      const iceRingVerts = [];
      for (const cz of state.freezeZones) {
        const fade = Math.min(1, cz.life / 0.8);
        const r = cz.radius;
        const fy = (cz.y || 0) + 0.065;
        const push = (p, u, v) => iceRingVerts.push(p[0], p[1], p[2], u, v, 0.72, 0.94, 1.0, 0.78 * fade);
        push([cz.x - r, fy, cz.z - r], 0, 1); push([cz.x + r, fy, cz.z - r], 1, 1); push([cz.x + r, fy, cz.z + r], 1, 0);
        push([cz.x - r, fy, cz.z - r], 0, 1); push([cz.x + r, fy, cz.z + r], 1, 0); push([cz.x - r, fy, cz.z + r], 0, 0);
      }
      this._drawSpriteQuads(this.textures.iceRing, mvp, camPos, camDir, iceRingVerts, { fog: 0.12 });
    }

    // 5A3. Electric Shock Grenade Electrified Ground Rings (crackling cyan-white high-voltage field)
    if (state.shockZones && state.shockZones.length > 0) {
      const shockRingVerts = [];
      for (const sz of state.shockZones) {
        const fade = Math.min(1, sz.life / 0.85);
        const pulse = 0.78 + 0.22 * Math.sin(this.time * 32.0 + (sz.x + sz.z));
        const r = sz.radius;
        const fy = (sz.y || 0) + 0.072;
        const push = (p, u, v) => shockRingVerts.push(p[0], p[1], p[2], u, v, 0.45, 0.96, 1.0, 0.82 * fade * pulse);
        push([sz.x - r, fy, sz.z - r], 0, 1); push([sz.x + r, fy, sz.z - r], 1, 1); push([sz.x + r, fy, sz.z + r], 1, 0);
        push([sz.x - r, fy, sz.z - r], 0, 1); push([sz.x + r, fy, sz.z + r], 1, 0); push([sz.x - r, fy, sz.z + r], 0, 0);
      }
      this._drawSpriteQuads(this.textures.shockRing, mvp, camPos, camDir, shockRingVerts, { fog: 0.08 });
    }

    // 5B. Active 5-Second Circular Fire Blasts engulfing enemies inside!
    if (state.fireZones && state.fireZones.length > 0) {
      const flameVerts = [];
      const glowFloorVerts = [];
      for (const fz of state.fireZones) {
        const fade = Math.min(1, fz.life / 0.85);
        const r = fz.radius;
        const fy = (fz.y || 0) + 0.07;
        // Blazing circular fire floor glow
        const fPush = (p, u, v) => glowFloorVerts.push(p[0], p[1], p[2], u, v, 1.0, 0.45, 0.08, 0.65 * fade);
        fPush([fz.x - r * 1.08, fy, fz.z - r * 1.08], 0, 1);
        fPush([fz.x + r * 1.08, fy, fz.z - r * 1.08], 1, 1);
        fPush([fz.x + r * 1.08, fy, fz.z + r * 1.08], 1, 0);
        fPush([fz.x - r * 1.08, fy, fz.z - r * 1.08], 0, 1);
        fPush([fz.x + r * 1.08, fy, fz.z + r * 1.08], 1, 0);
        fPush([fz.x - r * 1.08, fy, fz.z + r * 1.08], 0, 0);

        // Dense outer fire wall ring + inner swirling flames engulfing the whole circle
        const ringCount = 22;
        for (let k = 0; k < ringCount; k++) {
          const ang = (k / ringCount) * Math.PI * 2 + this.time * 0.85;
          const wobble = 0.88 + 0.16 * Math.sin(this.time * 9.5 + k * 2.1);
          const fx = fz.x + Math.cos(ang) * r * 0.92 * wobble;
          const fzPos = fz.z + Math.sin(ang) * r * 0.92 * wobble;
          const fh = (2.7 + 1.1 * Math.sin(this.time * 12 + k * 1.7)) * fade;
          const fw = (1.9 + 0.4 * Math.cos(this.time * 10 + k)) * fade;
          this._pushBillboard(flameVerts, fx, fy - 0.1, fzPos, fw, fh, flatRight, worldUp, [1.0, 0.95, 0.82, 0.92 * fade]);
        }
        const innerCount = 10;
        for (let k = 0; k < innerCount; k++) {
          const ang = (k / innerCount) * Math.PI * 2 - this.time * 1.3;
          const ir = r * (0.25 + (k % 3) * 0.20);
          const fx = fz.x + Math.cos(ang) * ir;
          const fzPos = fz.z + Math.sin(ang) * ir;
          const fh = (2.1 + 0.9 * Math.sin(this.time * 14 + k * 2.4)) * fade;
          const fw = 1.65 * fade;
          this._pushBillboard(flameVerts, fx, fy - 0.1, fzPos, fw, fh, flatRight, worldUp, [1.0, 0.88, 0.68, 0.88 * fade]);
        }
      }
      this._drawSpriteQuads(this.textures.particle, mvp, camPos, camDir, glowFloorVerts, { fog: 0.12 });
      this._drawSpriteQuads(this.textures.fireFlame, mvp, camPos, camDir, flameVerts, { fog: 0.10 });
    }

    const acidVerts = [];
    const grenVerts = [];
    const iceGrenVerts = [];
    const shockGrenVerts = [];
    const gasCanVerts = [];
    const cigVerts = [];
    const rpgVerts = [];
    for (const pr of state.projectiles) {
      if (pr.kind === 'acid') {
        const col = pr.color || [1, 1, 1, 1];
        this._pushBillboard(acidVerts, pr.x, pr.y - 0.3, pr.z, pr.size || 0.65, pr.size || 0.65, viewData.right, viewData.up, col);
      } else if (pr.kind === 'ice_grenade') {
        this._pushBillboard(iceGrenVerts, pr.x, pr.y - 0.26, pr.z, 0.62, 0.62, viewData.right, viewData.up, [1, 1, 1, 1]);
      } else if (pr.kind === 'shock_grenade') {
        this._pushBillboard(shockGrenVerts, pr.x, pr.y - 0.28, pr.z, 0.66, 0.66, viewData.right, viewData.up, [1, 1, 1, 1]);
      } else if (pr.kind === 'gas_can') {
        this._pushBillboard(gasCanVerts, pr.x, pr.y - 0.35, pr.z, 0.82, 0.82, viewData.right, viewData.up, [1, 1, 1, 1]);
      } else if (pr.kind === 'cigarette') {
        this._pushBillboard(cigVerts, pr.x, pr.y - 0.18, pr.z, 0.42, 0.42, viewData.right, viewData.up, [1, 1, 1, 1]);
      } else if (pr.kind === 'rpg_rocket') {
        this._pushBillboard(rpgVerts, pr.x, pr.y - 0.35, pr.z, 0.92, 0.92, viewData.right, viewData.up, [1, 1, 1, 1]);
      } else {
        this._pushBillboard(grenVerts, pr.x, pr.y - 0.24, pr.z, 0.56, 0.56, viewData.right, viewData.up, [1, 1, 1, 1]);
      }
    }
    this._drawSpriteQuads(this.textures.acidOrb, mvp, camPos, camDir, acidVerts, { fog: 0.25 });
    this._drawSpriteQuads(this.textures.grenade, mvp, camPos, camDir, grenVerts, { fog: 0.15 });
    this._drawSpriteQuads(this.textures.iceGrenade, mvp, camPos, camDir, iceGrenVerts, { fog: 0.10 });
    this._drawSpriteQuads(this.textures.shockGrenade, mvp, camPos, camDir, shockGrenVerts, { fog: 0.08 });
    this._drawSpriteQuads(this.textures.gasCan, mvp, camPos, camDir, gasCanVerts, { fog: 0.18 });
    this._drawSpriteQuads(this.textures.cigarette, mvp, camPos, camDir, cigVerts, { fog: 0.10 });
    this._drawSpriteQuads(this.textures.rpgRocket, mvp, camPos, camDir, rpgVerts, { fog: 0.08 });

    // 5C. Live 3D Electric Chain Lightning Strings connecting shocked enemies together!
    if (state.shockChains && state.shockChains.length > 0) {
      const boltGlowVerts = [];
      const boltCoreVerts = [];
      const nodeHaloVerts = [];
      const alienPosById = new Map();
      for (const a of (state.aliens || [])) {
        if (a.hp > 0) {
          alienPosById.set(a.id, [a.x, a.y + (a.height || 1.8) * 0.56, a.z]);
        }
      }
      const t = this.time;
      const pushSegmentQuad = (verts, ax, ay, az, bx, by, bz, halfW, col) => {
        const dx = bx - ax, dy = by - ay, dz = bz - az;
        let sx = dy * camDir[2] - dz * camDir[1];
        let sy = dz * camDir[0] - dx * camDir[2];
        let sz = dx * camDir[1] - dy * camDir[0];
        const sLen = Math.hypot(sx, sy, sz);
        if (sLen > 0.0001) {
          sx = (sx / sLen) * halfW;
          sy = (sy / sLen) * halfW;
          sz = (sz / sLen) * halfW;
        } else {
          sx = viewData.up[0] * halfW;
          sy = viewData.up[1] * halfW;
          sz = viewData.up[2] * halfW;
        }
        const push = (px, py, pz) => verts.push(px, py, pz, 0.5, 0.5, col[0], col[1], col[2], col[3]);
        push(ax - sx, ay - sy, az - sz);
        push(ax + sx, ay + sy, az + sz);
        push(bx + sx, by + sy, bz + sz);
        push(ax - sx, ay - sy, az - sz);
        push(bx + sx, by + sy, bz + sz);
        push(bx - sx, by - sy, bz - sz);
      };
      const pushJaggedBolt = (pA, pB, seed, alpha, jitterScale = 0.42, glowW = 0.16, coreW = 0.058) => {
        const dx = pB[0] - pA[0], dy = pB[1] - pA[1], dz = pB[2] - pA[2];
        const len = Math.hypot(dx, dy, dz);
        if (len < 0.08) return;
        const ux = dx / len, uy = dy / len, uz = dz / len;
        // Build orthonormal basis perpendicular to the bolt
        let px = -uz, py = 0, pz = ux;
        let pLen = Math.hypot(px, py, pz);
        if (pLen < 0.01) { px = 1; py = 0; pz = 0; pLen = 1; }
        px /= pLen; py /= pLen; pz /= pLen;
        const qx = uy * pz - uz * py;
        const qy = uz * px - ux * pz;
        const qz = ux * py - uy * px;
        const segs = Math.min(11, Math.max(5, Math.round(len * 1.4)));
        const amp = Math.min(0.85, Math.max(0.14, len * 0.095)) * jitterScale;
        const glowCol = [0.16, 0.90, 1.0, Math.min(0.92, 0.72 * alpha)];
        const coreCol = [0.96, 0.99, 1.0, Math.min(1.0, 0.98 * alpha)];
        let prevX = pA[0], prevY = pA[1], prevZ = pA[2];
        const snapT = Math.floor(t * 28.0);
        for (let s = 1; s <= segs; s++) {
          const u = s / segs;
          let nx = pA[0] + dx * u;
          let ny = pA[1] + dy * u;
          let nz = pA[2] + dz * u;
          if (s < segs) {
            const env = Math.sin(u * Math.PI);
            const j1 = Math.sin(snapT * 1.7 + seed * 5.3 + s * 3.1) * 0.65
              + Math.cos(t * 52.0 + seed * 2.1 + s * 6.7) * 0.35;
            const j2 = Math.cos(snapT * 2.3 + seed * 4.1 + s * 4.7) * 0.65
              + Math.sin(t * 46.0 - seed * 3.4 + s * 5.3) * 0.35;
            nx += (px * j1 + qx * j2) * amp * env;
            ny += (py * j1 + qy * j2) * amp * env;
            nz += (pz * j1 + qz * j2) * amp * env;
          }
          pushSegmentQuad(boltGlowVerts, prevX, prevY, prevZ, nx, ny, nz, glowW, glowCol);
          pushSegmentQuad(boltCoreVerts, prevX, prevY, prevZ, nx, ny, nz, coreW, coreCol);
          prevX = nx; prevY = ny; prevZ = nz;
        }
      };

      for (const ch of state.shockChains) {
        const fade = Math.min(1, ch.life / 0.65);
        const flicker = 0.72 + 0.28 * Math.abs(Math.sin(t * 42.0 + (ch.id || 1) * 2.7));
        const alpha = fade * flicker;
        const drawnNodes = new Set();

        // Initial discharge bolt from grenade core to first strung enemy
        if (ch.origin && ch.links && ch.links.length > 0 && ch.life > (ch.maxLife || 3.5) - 0.85) {
          const coreFade = Math.max(0, 1 - ((ch.maxLife || 3.5) - ch.life) / 0.85);
          const firstTarget = alienPosById.get(ch.links[0].fromId) || ch.links[0].fromPos;
          if (firstTarget) {
            pushJaggedBolt(ch.origin, firstTarget, (ch.id || 1) * 19, coreFade * 1.1, 0.9, 0.20, 0.075);
          }
        }

        for (let li = 0; li < (ch.links || []).length; li++) {
          const lk = ch.links[li];
          const pA = alienPosById.get(lk.fromId) || lk.fromPos;
          const pB = alienPosById.get(lk.toId) || lk.toPos;
          if (!pA || !pB) continue;
          // Primary thick high-voltage chain string + secondary dancing plasma filament
          pushJaggedBolt(pA, pB, (ch.id || 1) * 31 + li * 7, alpha, 1.0, 0.19, 0.068);
          pushJaggedBolt(pA, pB, (ch.id || 1) * 53 + li * 13 + 3, alpha * 0.75, 1.45, 0.10, 0.036);

          // Glowing electric shock halos around each strung enemy's torso
          for (const [nid, pos] of [[lk.fromId, pA], [lk.toId, pB]]) {
            if (!nid || drawnNodes.has(nid)) continue;
            drawnNodes.add(nid);
            const hs = 1.25 + 0.35 * Math.sin(t * 36.0 + li * 2.1);
            this._pushBillboard(nodeHaloVerts, pos[0], pos[1] - hs * 0.45, pos[2], hs, hs, viewData.right, viewData.up, [0.22, 0.92, 1.0, 0.56 * alpha]);
            this._pushBillboard(nodeHaloVerts, pos[0], pos[1] - hs * 0.22, pos[2], hs * 0.48, hs * 0.48, viewData.right, viewData.up, [0.96, 1.0, 1.0, 0.75 * alpha]);
          }
        }

        // Single-target shock crackling arcs around the lone target (if only 1 enemy was caught!)
        if ((!ch.links || ch.links.length === 0) && ch.nodes && ch.nodes.length === 1) {
          const n0 = ch.nodes[0];
          const p0 = alienPosById.get(n0.id) || n0.pos;
          if (p0) {
            const top = [p0[0], p0[1] + 0.75, p0[2]];
            const bot = [p0[0], Math.max(0.15, p0[1] - 0.75), p0[2]];
            pushJaggedBolt(bot, top, (ch.id || 1) * 41, alpha, 1.5, 0.16, 0.055);
            pushJaggedBolt(top, bot, (ch.id || 1) * 67, alpha * 0.8, 1.8, 0.11, 0.038);
            const hs = 1.35 + 0.3 * Math.sin(t * 36.0);
            this._pushBillboard(nodeHaloVerts, p0[0], p0[1] - hs * 0.45, p0[2], hs, hs, viewData.right, viewData.up, [0.22, 0.92, 1.0, 0.58 * alpha]);
          }
        }
      }

      if (nodeHaloVerts.length > 0) {
        this._drawSpriteQuads(this.textures.particle, mvp, camPos, camDir, nodeHaloVerts, { fog: 0.05 });
      }
      if (boltGlowVerts.length > 0) {
        this._drawSpriteQuads(this.textures.particle, mvp, camPos, camDir, boltGlowVerts, { fog: 0.04 });
      }
      if (boltCoreVerts.length > 0) {
        this._drawSpriteQuads(this.textures.particle, mvp, camPos, camDir, boltCoreVerts, { fog: 0.02 });
      }
    }

    if (state.pickups && state.pickups.length > 0) {
      const ammoVerts = [];
      const healthVerts = [];
      const nukeVerts = [];
      const megaGlowVerts = [];
      const megaVerts = [];
      for (const pk of state.pickups) {
        const isMega = pk.kind === 'mega_wipe';
        const blink = pk.life < 5.0 && Math.floor(this.time * 10) % 2 === 0 ? 0.35 : 1.0;
        let drawX = pk.x;
        let drawY = pk.y + 0.35;
        let drawZ = pk.z;
        let pulse;
        if (isMega) {
          // Dark-purple slow eerie hover with very gentle low-frequency tremor (much calmer than before)
          const t = this.time;
          const pOff = pk.phase || 0;
          const slowHover = Math.sin(t * 2.15 + pOff) * 0.22;
          const gentleTremorX = Math.sin(t * 14.0 + pOff) * 0.024 + Math.cos(t * 21.0 + pOff * 1.4) * 0.012;
          const gentleTremorY = Math.cos(t * 16.0 + pOff * 1.2) * 0.018;
          const gentleTremorZ = Math.sin(t * 17.5 + pOff * 1.9) * 0.018;
          drawX += flatRight[0] * gentleTremorX + camDir[0] * gentleTremorZ;
          drawY += 0.32 + slowHover + gentleTremorY;
          drawZ += flatRight[2] * gentleTremorX + camDir[2] * gentleTremorZ;
          pulse = 2.25 + Math.sin(t * 3.4 + pOff) * 0.11;

          const glowPulse = 0.90 + 0.12 * Math.sin(t * 3.0 + pOff);
          const outerSize = pulse * 1.85 * glowPulse;
          const midSize = pulse * 1.36 * glowPulse;
          this._pushBillboard(megaGlowVerts, drawX, drawY - outerSize * 0.22, drawZ, outerSize, outerSize, flatRight, worldUp, [0.34, 0.06, 0.60, 0.68 * blink]);
          this._pushBillboard(megaGlowVerts, drawX, drawY - midSize * 0.14, drawZ, midSize, midSize, flatRight, worldUp, [0.58, 0.16, 0.92, 0.76 * blink]);
          this._pushBillboard(megaVerts, drawX, drawY, drawZ, pulse, pulse, flatRight, worldUp, [1, 1, 1, blink]);
        } else {
          const bob = Math.sin(this.time * 4.8 + pk.phase) * 0.24;
          drawY += bob;
          pulse = 1.62 + Math.sin(this.time * 6.5 + pk.phase) * 0.18;
          const target = pk.kind === 'max_health' ? healthVerts : pk.kind === 'nuke' ? nukeVerts : ammoVerts;
          this._pushBillboard(target, drawX, drawY, drawZ, pulse, pulse, flatRight, worldUp, [1, 1, 1, blink]);
        }
        const sp = this._projectToScreen(drawX, drawY + (isMega ? 2.25 : 1.70), drawZ, mvp);
        if (sp && sp.dist < (isMega ? 68 : 44)) {
          const label = pk.kind === 'max_health'
            ? '♥ MAX HEALTH'
            : pk.kind === 'nuke'
            ? '☢ NUKE BOMB!'
            : isMega
            ? 'DISMEMBER!'
            : '✦ MAX AMMO';
          const color = pk.kind === 'max_health'
            ? '#39ff88'
            : pk.kind === 'nuke'
            ? '#ff6d00'
            : isMega
            ? '#c084fc'
            : '#ffd54f';
          screenTags.push({ ...sp, hp: 1, maxHp: 1, label, pickupColor: color, isPickup: true });
        }
      }
      this._drawSpriteQuads(this.textures.maxAmmo, mvp, camPos, camDir, ammoVerts, { fog: 0.14 });
      this._drawSpriteQuads(this.textures.maxHealth, mvp, camPos, camDir, healthVerts, { fog: 0.14 });
      this._drawSpriteQuads(this.textures.nukeBomb, mvp, camPos, camDir, nukeVerts, { fog: 0.14 });
      this._drawSpriteQuads(this.textures.particle, mvp, camPos, camDir, megaGlowVerts, { fog: 0.05 });
      this._drawSpriteQuads(this.textures.megaPowerup, mvp, camPos, camDir, megaVerts, { fog: 0.06 });
    }

    // 5B. Pulsing HDR aura beacons for dropped 3D Boss Trophies & Gold Coins
    if (!state.isMenu && ((state.trophies && state.trophies.length > 0) || (state.coins && state.coins.length > 0))) {
      const lootGlowVerts = [];
      if (state.trophies) {
        for (const tr of state.trophies) {
          const gc = tr.glowColor || [1.0, 0.82, 0.25];
          const p = 0.85 + 0.2 * Math.sin(this.time * 5.2 + (tr.phase || 0));
          const bob = tr.grounded ? Math.sin(this.time * 3.1 + (tr.phase || 0)) * 0.085 : 0;
          const hy = tr.y + (tr.grounded ? 0.34 : 0.18) + bob;
          this._pushBillboard(lootGlowVerts, tr.x, hy - 0.18, tr.z, 1.35 * p, 1.35 * p, flatRight, worldUp, [gc[0], gc[1], gc[2], 0.44]);
          this._pushBillboard(lootGlowVerts, tr.x, hy - 0.06, tr.z, 0.72 * p, 0.72 * p, flatRight, worldUp, [1.0, 0.96, 0.82, 0.34]);
        }
      }
      if (state.coins) {
        for (const c of state.coins) {
          const sparkle = 0.78 + 0.28 * Math.sin(this.time * 9.0 + (c.phase || 0));
          this._pushBillboard(lootGlowVerts, c.x, c.y + 0.04, c.z, 0.42 * sparkle, 0.42 * sparkle, flatRight, worldUp, [1.0, 0.82, 0.18, 0.36]);
        }
      }
      if (lootGlowVerts.length > 0) {
        this._drawSpriteQuads(this.textures.particle, mvp, camPos, camDir, lootGlowVerts, { fog: 0.08 });
      }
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

    // 6B. Modern Fire-Orange & Yellow Grenade Fireballs + Ice-Blue Cryo + Electric Shock Blast Shockwaves!
    if (this.explosionEffects && this.explosionEffects.length > 0) {
      const expFireVerts = [];
      const expGlowVerts = [];
      const expIceRingVerts = [];
      const expShockRingVerts = [];
      for (const ef of this.explosionEffects) {
        const t = 1 - Math.max(0, ef.life / ef.maxLife);
        const sz = ef.sizeStart + (ef.sizeEnd - ef.sizeStart) * Math.pow(t, 0.65);
        const alpha = Math.pow(Math.max(0, ef.life / ef.maxLife), 0.7);
        if (ef.kind === 'fire_plume') {
          this._pushBillboard(expFireVerts, ef.x, ef.y - sz * 0.25, ef.z, sz, sz * 1.18, flatRight, worldUp, [ef.r, ef.g, ef.b, alpha * 0.95]);
        } else if (ef.kind === 'fire_ring' || ef.kind === 'ice_ring' || ef.kind === 'shock_ring') {
          const r = sz * 0.5;
          const fy = Math.max(0.08, ef.y);
          const target = ef.kind === 'shock_ring' ? expShockRingVerts : ef.kind === 'ice_ring' ? expIceRingVerts : expGlowVerts;
          const push = (p, u, v) => target.push(p[0], p[1], p[2], u, v, ef.r, ef.g, ef.b, alpha * 0.85);
          push([ef.x - r, fy, ef.z - r], 0, 1); push([ef.x + r, fy, ef.z - r], 1, 1); push([ef.x + r, fy, ef.z + r], 1, 0);
          push([ef.x - r, fy, ef.z - r], 0, 1); push([ef.x + r, fy, ef.z + r], 1, 0); push([ef.x - r, fy, ef.z + r], 0, 0);
        } else {
          this._pushBillboard(expGlowVerts, ef.x, ef.y - sz * 0.5, ef.z, sz, sz, viewData.right, viewData.up, [ef.r, ef.g, ef.b, alpha * 0.95]);
        }
      }
      this._drawSpriteQuads(this.textures.particle, mvp, camPos, camDir, expGlowVerts, { fog: 0.06 });
      this._drawSpriteQuads(this.textures.fireFlame, mvp, camPos, camDir, expFireVerts, { fog: 0.06 });
      this._drawSpriteQuads(this.textures.iceRing, mvp, camPos, camDir, expIceRingVerts, { fog: 0.08 });
      this._drawSpriteQuads(this.textures.shockRing, mvp, camPos, camDir, expShockRingVerts, { fog: 0.06 });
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
    // 7B. Volumetric Facility Dust Motes & Overhead Emergency Beacon Glow Halos
    this._drawAmbientAtmosphere(mvp, camPos, camDir, viewData);
    gl.depthMask(true);

    // 8. If on Home Menu, draw the 3D Smoking Military Soldier holding his 3D Rifle + Swarm of 3D Aliens Behind Him!
    if (state.isMenu) {
      this._drawMenuDiorama(proj, viewData, mvp, camPos, camDir);
    } else {
      // 9. Draw TRUE 3D Modern Military Weapon Viewmodel (or 3D Combat Knife on Melee) in WebGL!
      this._draw3DWeaponViewmodel(state, aspect);
    }

    // 9B. Run Multi-Pass 1080p HDR Optical Bloom + CAS Sharpening + ACES Filmic Tone Mapping Composite
    if (usePostFx) {
      this._runPostProcessing(state);
    }

    // 10. Draw Crisp 1080p Tactical HUD Overlay (Ejected Brass Casings, Crosshair, Hitmarker, Visor FX, Minimap)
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

    const gasAnim = state.gasAnim || 0; // counts down from 1.15 -> 0
    const isGasPour = gasAnim > 0.50;
    const isCigFlick = gasAnim > 0.01 && gasAnim <= 0.50;
    const isMelee = !isGasPour && !isCigFlick && (state.meleeAnim || 0) > 0.01;
    const mesh = isGasPour
      ? this.weaponMeshes.gas_can
      : isCigFlick
        ? this.weaponMeshes.cigarette_hand
        : isMelee
          ? this.weaponMeshes.melee
          : (this.weaponMeshes[state.weaponId] || this.weaponMeshes.pulse_rifle);
    if (!mesh) return;

    const vmFov = (isMelee || isGasPour || isCigFlick) ? 56 : (54 - (state.adsBlend || 0) * 10);
    const proj = mat4Perspective(vmFov, aspect, 0.025, 10.0);

    let modelMat;
    let boltBack = 0;
    let pumpBack = 0;
    let magDrop = 0;
    let muzzleFlash = 0;
    let ocNorm = 0;

    if (isGasPour) {
      // Phase 1 (gasAnim 1.15 -> 0.50): Tilt & sweep red gas can in a pouring circle, then heave it forward!
      const p = Math.max(0, Math.min(1, (1.15 - gasAnim) / 0.65)); // 0..1
      if (p < 0.72) {
        const sweep = p / 0.72; // circular pour sweep
        const tx = Math.sin(sweep * Math.PI * 2.0) * 0.14;
        const ty = -0.14 + Math.cos(sweep * Math.PI * 2.0) * 0.03;
        const tz = -0.34 - Math.sin(sweep * Math.PI) * 0.05;
        const pitchX = -0.58 - Math.sin(sweep * Math.PI) * 0.24; // tipped forward pouring gas!
        const yawY = -Math.sin(sweep * Math.PI * 2.0) * 0.35;
        const rollZ = Math.cos(sweep * Math.PI * 2.0) * 0.42;
        modelMat = mat4Viewmodel(tx, ty, tz, pitchX, yawY, rollZ);
      } else {
        // Heave/throw the gas can forward!
        const thr = (p - 0.72) / 0.28;
        const tx = 0.04 * (1 - thr);
        const ty = -0.12 + Math.sin(thr * Math.PI) * 0.14 - thr * 0.16;
        const tz = -0.34 - thr * 0.28;
        const pitchX = -0.35 + thr * 0.85;
        const yawY = 0;
        const rollZ = thr * 0.35;
        modelMat = mat4Viewmodel(tx, ty, tz, pitchX, yawY, rollZ);
      }
    } else if (isCigFlick) {
      // Phase 2 (gasAnim 0.50 -> 0.0): Sgt. Vance raises his gloved hand with glowing cigarette & flicks it into the gas circle!
      const c = Math.max(0, Math.min(1, (0.50 - gasAnim) / 0.50)); // 0..1
      const flick = c > 0.42 ? Math.sin(Math.min(1, (c - 0.42) / 0.45) * Math.PI) : 0;
      const tx = 0.08 - flick * 0.12;
      const ty = -0.18 + Math.sin(Math.min(1, c * 1.4) * Math.PI * 0.5) * 0.10 + flick * 0.06 - Math.max(0, c - 0.75) * 0.45;
      const tz = -0.28 - flick * 0.14;
      const pitchX = 0.15 - flick * 0.65;
      const yawY = 0.18 - flick * 0.42;
      const rollZ = -0.12 + flick * 0.52;
      modelMat = mat4Viewmodel(tx, ty, tz, pitchX, yawY, rollZ);
    } else if (isMelee) {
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

    const drawSingleMesh = (mMat, bBack, pBack, mDrop, mFlash) => {
      const mp = mesh.muzzlePos;
      const mvx = mMat[0] * mp[0] + mMat[4] * mp[1] + mMat[8] * mp[2] + mMat[12];
      const mvy = mMat[1] * mp[0] + mMat[5] * mp[1] + mMat[9] * mp[2] + mMat[13];
      const mvz = mMat[2] * mp[0] + mMat[6] * mp[1] + mMat[10] * mp[2] + mMat[14];

      gl.useProgram(this.weaponProg);
      gl.uniformMatrix4fv(this.vmLoc.uProj, false, proj);
      gl.uniformMatrix4fv(this.vmLoc.uModel, false, mMat);
      gl.uniform1f(this.vmLoc.uBoltBack, bBack);
      gl.uniform1f(this.vmLoc.uPumpBack, pBack);
      gl.uniform1f(this.vmLoc.uMagDrop, mDrop);
      gl.uniform1f(this.vmLoc.uFlashScale, Math.min(1.0, mFlash));
      gl.uniform1f(this.vmLoc.uMuzzleFlash, mFlash);
      gl.uniform1f(this.vmLoc.uFlashSpin, this._flashSpin);
      gl.uniform3f(this.vmLoc.uMuzzlePos, mp[0], mp[1], mp[2]);
      gl.uniform3f(this.vmLoc.uMuzzleViewPos, mvx, mvy, mvz);
      gl.uniform1f(this.vmLoc.uOverclock, ocNorm);
      gl.uniform1f(this.vmLoc.uTime, this.time);
      gl.uniform1f(this.vmLoc.uBrightness, this.brightness);
      gl.uniform1f(this.vmLoc.uDirectToneMap, this._directToneMap);

      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
      const stride = 11 * 4;
      this._setEnabledAttribs([this.vmLoc.aPos, this.vmLoc.aNorm, this.vmLoc.aColor, this.vmLoc.aPart, this.vmLoc.aMetal]);
      if (this.vmLoc.aPos >= 0) gl.vertexAttribPointer(this.vmLoc.aPos, 3, gl.FLOAT, false, stride, 0);
      if (this.vmLoc.aNorm >= 0) gl.vertexAttribPointer(this.vmLoc.aNorm, 3, gl.FLOAT, false, stride, 3 * 4);
      if (this.vmLoc.aColor >= 0) gl.vertexAttribPointer(this.vmLoc.aColor, 3, gl.FLOAT, false, stride, 6 * 4);
      if (this.vmLoc.aPart >= 0) gl.vertexAttribPointer(this.vmLoc.aPart, 1, gl.FLOAT, false, stride, 9 * 4);
      if (this.vmLoc.aMetal >= 0) gl.vertexAttribPointer(this.vmLoc.aMetal, 1, gl.FLOAT, false, stride, 10 * 4);

      gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    };

    // Dual Akimbo Desert Eagles: render both LEFT & RIGHT 3D black skull pistols with alternating firing kick!
    if (mesh.akimbo && !isMelee && !isGasPour && !isCigFlick) {
      const ads = Math.max(0, Math.min(1, state.adsBlend || 0));
      const recoil = Math.max(0, Math.min(1, state.recoilKick || 0));
      const moveAmt = state.moveAmt || 0;
      const walk = state.walkCycle || 0;
      const sprintAmt = (state.sprinting && ads < 0.15 && !state.reloading) ? 1.0 : 0.0;
      const bobScale = (1 - ads * 0.65) * moveAmt;
      const bobX = Math.sin(walk) * 0.013 * bobScale;
      const bobY = Math.abs(Math.cos(walk)) * 0.011 * bobScale;
      const swayX = (state.swayX || 0) * 0.014 * (1 - ads * 0.6);
      const swayY = (state.swayY || 0) * 0.012 * (1 - ads * 0.6);
      const idleBreath = Math.sin(this.time * 2.1) * 0.0025;
      const aspectScale = Math.min(1.0, Math.max(0.70, aspect / 1.15));
      const spreadX = (0.215 - ads * 0.068) * aspectScale;
      const activeSide = state.akimboSide ? 1 : 0; // 0 = left pistol, 1 = right pistol

      for (const side of [-1, 1]) {
        const isFiringHand = (side === -1 && activeSide === 0) || (side === 1 && activeSide === 1);
        const handRecoil = isFiringHand ? recoil : recoil * 0.14;
        const handFlash = isFiringHand ? muzzleFlash * 1.5 : 0;
        let tx = side * spreadX + bobX + swayX;
        let ty = mesh.hipPos[1] + ads * 0.032 - bobY + swayY + idleBreath + (side === -1 ? Math.sin(walk + 1.4) * 0.004 * bobScale : 0);
        let tz = mesh.hipPos[2] + ads * 0.055;
        let pitchX = -0.02 + handRecoil * mesh.recoilPitch;
        let yawY = side * (0.11 - ads * 0.05);
        let rollZ = side * (-0.07 + ads * 0.03) - swayX * 1.4;

        if (sprintAmt > 0) {
          ty -= 0.042;
          tz += 0.02;
          pitchX -= 0.22;
          yawY += side * 0.18;
          rollZ += side * 0.16;
        }
        let handBolt = Math.max(boltBack, handRecoil * mesh.boltTravel);
        let handMag = magDrop;
        if (state.reloading) {
          const rp = Math.max(0, Math.min(1, state.reloadProgress || 0));
          const tiltEnv = Math.sin(rp * Math.PI);
          ty -= tiltEnv * 0.05;
          pitchX += tiltEnv * 0.26;
          rollZ += side * tiltEnv * 0.45;
        }
        tz += handRecoil * mesh.recoilKickZ;
        ty += handRecoil * 0.012;
        const mMat = mat4Viewmodel(tx, ty, tz, pitchX, yawY, rollZ);
        drawSingleMesh(mMat, handBolt, 0, handMag, handFlash);
      }
      return;
    }

    drawSingleMesh(modelMat, boltBack, pumpBack, magDrop, muzzleFlash);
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
    ctx.scale(this.hudScaleX || this.dpr, this.hudScaleY || this.dpr);
    ctx.clearRect(0, 0, w, h);

    // Oppressive dark horror edge vignette (balanced with optical post-FX vignette)
    const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.34, w * 0.5, h * 0.5, Math.max(w, h) * 0.76);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(0.75, 'rgba(8, 2, 4, 0.16)');
    vig.addColorStop(1, 'rgba(3, 0, 2, 0.44)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    // Keep Home Menu diorama completely unobstructed (no crosshair, minimap, or gameplay HUD)
    if (state.isMenu) {
      ctx.restore();
      return;
    }

    // A. Floating World-Space Health Bars (non-boss only), Wall-Buy Labels & Power-Up Labels (13% smaller)
    for (const tag of screenTags) {
      if (tag.isWallBuy) {
        ctx.save();
        const col = tag.color || '#39ff14';
        ctx.translate(tag.sx, tag.sy);
        ctx.scale(0.87, 0.87);
        ctx.font = '300 13.5px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        const tw = Math.max(146, Math.max(ctx.measureText(tag.label).width, ctx.measureText(tag.subLabel || '').width * 0.82) + 26);
        const bx = -tw * 0.5;
        const by = -32;
        ctx.fillStyle = 'rgba(4, 8, 12, 0.88)';
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.2;
        this._roundRect(ctx, bx, by, tw, 36, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.fillText(tag.label, 0, by + 16);
        ctx.font = '300 10.5px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(tag.subLabel || 'WALL BUY [E]', 0, by + 29);
        ctx.restore();
        continue;
      }
      if (tag.isPickup) {
        ctx.font = '300 12.2px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = '#0c0518';
        ctx.lineWidth = 3.8;
        ctx.strokeText(tag.label, tag.sx, tag.sy);
        ctx.fillStyle = tag.pickupColor || '#ffd54f';
        ctx.fillText(tag.label, tag.sx, tag.sy);
        continue;
      }
      // Never draw floating boss health bars — bosses use the ONE dedicated top-center boss health bar!
      if (tag.isBoss) continue;
      const bw = 50;
      const bh = 4.5;
      const pct = Math.max(0, Math.min(1, tag.hp / tag.maxHp));
      ctx.fillStyle = 'rgba(10, 4, 8, 0.88)';
      ctx.strokeStyle = tag.isFrozen ? '#38bdf8' : tag.isShocked ? '#38f2ff' : '#ffd54f';
      ctx.lineWidth = 1.3;
      ctx.fillRect(tag.sx - bw * 0.5 - 1, tag.sy - bh - 1, bw + 2, bh + 2);
      ctx.strokeRect(tag.sx - bw * 0.5 - 1, tag.sy - bh - 1, bw + 2, bh + 2);
      ctx.fillStyle = tag.isFrozen ? '#38bdf8' : tag.isShocked ? '#38f2ff' : tag.isTeammate ? '#00f5ff' : '#ff1744';
      ctx.fillRect(tag.sx - bw * 0.5, tag.sy - bh, bw * pct, bh);
      if (tag.label) {
        ctx.font = '300 10.5px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = '#0c0518';
        ctx.lineWidth = 3.0;
        ctx.strokeText(tag.label, tag.sx, tag.sy - bh - 5);
        ctx.fillStyle = tag.isFrozen ? '#7dd3fc' : tag.isShocked ? '#fef08a' : tag.isTeammate ? '#80f5ff' : '#ffd700';
        ctx.fillText(tag.label, tag.sx, tag.sy - bh - 5);
      }
    }

    // A2. ONE Dedicated Top-Center Boss Fight Health Bar (13% smaller — scaled cleanly by 0.87)
    const activeBoss = (state.aliens || []).find((a) => a.boss && a.hp > 0);
    if (activeBoss) {
      const pct = Math.max(0, Math.min(1, activeBoss.hp / Math.max(1, activeBoss.maxHp)));
      const bossFrozen = (activeBoss.frozenTimer || 0) > 0 || Boolean(activeBoss.frozen);
      const bossShocked = !bossFrozen && ((activeBoss.shockTimer || 0) > 0 || Boolean(activeBoss.shocked));
      const statusBadge = bossFrozen ? ' · ❄ FROZEN' : bossShocked ? ' · ⚡ SHOCKED' : '';
      const cx = w * 0.5;
      ctx.save();
      ctx.translate(cx, 48);
      ctx.scale(0.87, 0.87);
      ctx.translate(-cx, -48);
      if (activeBoss.type === 'hollow_celestial') {
        // SANDY & SHARP ANGULAR NAMEPLATE HUD FOR HOLLOW CELESTIAL (zero rounded corners!)
        const bw = Math.min(390, w * 0.48);
        const bh = 15;
        const bx = cx - bw * 0.5;
        const by = 52;
        const padX = 24;
        const topY = by - 32;
        const botY = by + bh + 12;
        const midY = (topY + botY) * 0.5;

        ctx.save();
        const drawSharpPlatePath = (inset = 0) => {
          const lx = bx - padX + inset;
          const rx = bx + bw + padX - inset;
          const ty = topY + inset * 0.7;
          const bty = botY - inset * 0.7;
          const tipOut = Math.max(6, 17 - inset * 0.6);
          const notch = Math.max(6, 12 - inset * 0.4);
          ctx.beginPath();
          ctx.moveTo(lx - tipOut, midY);
          ctx.lineTo(lx + notch, ty);
          ctx.lineTo(cx - 26, ty);
          ctx.lineTo(cx, ty - Math.max(3, 8 - inset * 0.4));
          ctx.lineTo(cx + 26, ty);
          ctx.lineTo(rx - notch, ty);
          ctx.lineTo(rx + tipOut, midY);
          ctx.lineTo(rx - notch, bty);
          ctx.lineTo(cx + 20, bty);
          ctx.lineTo(cx, bty + Math.max(2, 5 - inset * 0.3));
          ctx.lineTo(cx - 20, bty);
          ctx.lineTo(lx + notch, bty);
          ctx.closePath();
        };

        drawSharpPlatePath(0);
        const plateGrad = ctx.createLinearGradient(bx - padX, topY, bx + bw + padX, botY);
        plateGrad.addColorStop(0, 'rgba(42, 27, 13, 0.95)');
        plateGrad.addColorStop(0.28, 'rgba(26, 17, 9, 0.96)');
        plateGrad.addColorStop(0.5, 'rgba(54, 35, 16, 0.95)');
        plateGrad.addColorStop(0.74, 'rgba(24, 15, 8, 0.96)');
        plateGrad.addColorStop(1, 'rgba(46, 29, 14, 0.95)');
        ctx.fillStyle = plateGrad;
        ctx.fill();

        ctx.save();
        drawSharpPlatePath(1);
        ctx.clip();
        ctx.strokeStyle = 'rgba(235, 195, 118, 0.13)';
        ctx.lineWidth = 1.2;
        for (let i = -3; i <= 14; i++) {
          const sx = bx - padX + i * 32;
          ctx.beginPath();
          ctx.moveTo(sx, botY + 6);
          ctx.lineTo(sx + 26, topY - 8);
          ctx.stroke();
        }
        const grainSpanW = bw + padX * 2 + 34;
        const grainSpanH = botY - topY + 14;
        for (let g = 0; g < 60; g++) {
          const gx = bx - padX - 17 + ((g * 73.13 + (g % 7) * 19.7) % grainSpanW);
          const gy = topY - 7 + ((g * 41.37 + (g % 5) * 11.3) % grainSpanH);
          const sz = g % 3 === 0 ? 1.8 : 1.15;
          ctx.fillStyle = g % 2 === 0 ? 'rgba(245, 214, 146, 0.22)' : 'rgba(138, 92, 38, 0.26)';
          ctx.fillRect(gx, gy, sz, sz);
        }
        const shimmerX = bx - padX + (((this.time * 58) % (grainSpanW + 120)) - 60);
        const shimGrad = ctx.createLinearGradient(shimmerX - 36, topY, shimmerX + 36, botY);
        shimGrad.addColorStop(0, 'rgba(255, 236, 179, 0)');
        shimGrad.addColorStop(0.5, 'rgba(255, 236, 179, 0.14)');
        shimGrad.addColorStop(1, 'rgba(255, 236, 179, 0)');
        ctx.fillStyle = shimGrad;
        ctx.fillRect(bx - padX - 24, topY - 10, grainSpanW + 24, grainSpanH + 10);
        ctx.restore();

        drawSharpPlatePath(0);
        const rimGrad = ctx.createLinearGradient(cx, topY - 8, cx, botY + 6);
        rimGrad.addColorStop(0, '#fff3c4');
        rimGrad.addColorStop(0.35, '#e6b85c');
        rimGrad.addColorStop(0.75, '#a86f24');
        rimGrad.addColorStop(1, '#e8c474');
        ctx.strokeStyle = rimGrad;
        ctx.lineWidth = 2.2;
        ctx.lineJoin = 'miter';
        ctx.miterLimit = 6;
        ctx.stroke();

        drawSharpPlatePath(4);
        ctx.strokeStyle = 'rgba(245, 208, 128, 0.34)';
        ctx.lineWidth = 1;
        ctx.stroke();

        for (const s of [-1, 1]) {
          const edgeX = s < 0 ? bx - padX - 17 : bx + bw + padX + 17;
          ctx.beginPath();
          ctx.moveTo(edgeX, midY);
          ctx.lineTo(edgeX + s * 13, midY - 6);
          ctx.lineTo(edgeX + s * 6, midY);
          ctx.lineTo(edgeX + s * 13, midY + 6);
          ctx.closePath();
          ctx.fillStyle = '#e8bf68';
          ctx.fill();
          ctx.strokeStyle = '#3b240c';
          ctx.lineWidth = 1;
          ctx.stroke();
        }

        ctx.font = '300 14.5px Georgia, "Times New Roman", serif';
        ctx.textAlign = 'center';
        const titleText = `◆ ▸ ${activeBoss.name}${statusBadge} ◂ ◆`;
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = '#140c04';
        ctx.strokeText(titleText, cx, by - 11);
        const titleGrad = ctx.createLinearGradient(cx, by - 25, cx, by - 8);
        titleGrad.addColorStop(0, '#fff9df');
        titleGrad.addColorStop(0.55, '#f0c365');
        titleGrad.addColorStop(1, '#c98628');
        ctx.fillStyle = titleGrad;
        ctx.fillText(titleText, cx, by - 11);

        const cut = 8;
        const drawBarPoly = (x, y, width, height, rightSkew = cut) => {
          const leftCut = Math.min(cut, width * 0.4);
          const rightCut = Math.min(rightSkew, width * 0.4);
          ctx.beginPath();
          ctx.moveTo(x + leftCut, y);
          ctx.lineTo(x + width, y);
          ctx.lineTo(x + width - rightCut, y + height);
          ctx.lineTo(x, y + height);
          ctx.closePath();
        };

        drawBarPoly(bx, by, bw, bh, cut);
        ctx.fillStyle = 'rgba(18, 11, 5, 0.94)';
        ctx.fill();

        if (pct > 0) {
          ctx.save();
          drawBarPoly(bx, by, bw, bh, cut);
          ctx.clip();
          const fillW = Math.max(4, bw * pct);
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(bx + fillW + 3, by);
          ctx.lineTo(bx + fillW - 6, by + bh);
          ctx.lineTo(bx, by + bh);
          ctx.closePath();
          if (bossFrozen) {
            ctx.fillStyle = '#38bdf8';
          } else {
            const bg = ctx.createLinearGradient(bx, by, bx + bw, by);
            bg.addColorStop(0, '#784210');
            bg.addColorStop(0.38, '#c9892b');
            bg.addColorStop(0.76, '#f0c462');
            bg.addColorStop(1, '#fff3c4');
            ctx.fillStyle = bg;
          }
          ctx.fill();

          ctx.fillStyle = 'rgba(255, 248, 214, 0.32)';
          ctx.fillRect(bx, by, fillW, 3);
          ctx.strokeStyle = 'rgba(42, 24, 8, 0.45)';
          ctx.lineWidth = 1;
          for (let n = 1; n < 8; n++) {
            const nx = bx + (bw * n) / 8;
            ctx.beginPath();
            ctx.moveTo(nx + 2, by);
            ctx.lineTo(nx - 2, by + bh);
            ctx.stroke();
          }
          ctx.restore();
        }

        drawBarPoly(bx, by, bw, bh, cut);
        ctx.strokeStyle = bossFrozen ? '#38bdf8' : bossShocked ? '#38f2ff' : '#e7c172';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        ctx.font = '300 10.5px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
        ctx.strokeStyle = 'rgba(20, 11, 4, 0.95)';
        ctx.lineWidth = 3;
        const hpStr = `${Math.ceil(activeBoss.hp)} / ${activeBoss.maxHp}`;
        ctx.strokeText(hpStr, cx, by + 11.5);
        ctx.fillStyle = '#fff9e6';
        ctx.fillText(hpStr, cx, by + 11.5);
        ctx.restore();
      } else if (activeBoss.type === 'mother_of_nothing') {
        const bw = Math.min(380, w * 0.46);
        const bh = 13;
        const bx = cx - bw * 0.5;
        const by = 50;
        ctx.save();
        ctx.fillStyle = 'rgba(4, 4, 7, 0.92)';
        ctx.strokeStyle = bossFrozen ? '#38bdf8' : 'rgba(226, 224, 214, 0.62)';
        ctx.lineWidth = 1.5;
        ctx.fillRect(bx - 12, by - 28, bw + 24, 50);
        ctx.strokeRect(bx - 12, by - 28, bw + 24, 50);
        ctx.strokeStyle = 'rgba(118, 255, 3, 0.22)';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx - 9, by - 25, bw + 18, 44);

        ctx.font = '300 13.5px Georgia, "Times New Roman", serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#edeae0';
        ctx.fillText(`M O T H E R   O F   N O T H I N G${statusBadge}`, cx, by - 10);

        ctx.fillStyle = 'rgba(14, 16, 14, 0.96)';
        ctx.fillRect(bx, by, bw, bh);
        const bg = ctx.createLinearGradient(bx, by, bx + bw, by);
        bg.addColorStop(0, '#3a0a16');
        bg.addColorStop(0.55, '#8c1d2c');
        bg.addColorStop(0.88, '#c7d8b6');
        bg.addColorStop(1, '#76ff03');
        ctx.fillStyle = bossFrozen ? '#38bdf8' : bg;
        ctx.fillRect(bx, by, bw * pct, bh);
        ctx.strokeStyle = 'rgba(232, 228, 216, 0.48)';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx, by, bw, bh);

        ctx.font = '300 10px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(`${Math.ceil(activeBoss.hp)} / ${activeBoss.maxHp}`, cx, by + 10.5);
        ctx.restore();
      } else {
        const bw = Math.min(368, w * 0.45);
        const bh = 14;
        const bx = cx - bw * 0.5;
        const by = 48;
        const isMaul = activeBoss.type === 'maul_unending';
        ctx.save();
        ctx.fillStyle = 'rgba(8, 3, 6, 0.90)';
        ctx.strokeStyle = bossFrozen ? '#38bdf8' : bossShocked ? '#38f2ff' : isMaul ? 'rgba(192, 38, 211, 0.85)' : 'rgba(239, 68, 68, 0.84)';
        ctx.lineWidth = 2;
        this._roundRect(ctx, bx - 10, by - 26, bw + 20, 48, 7);
        ctx.fill();
        ctx.stroke();

        ctx.font = '300 13px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = bossFrozen ? '#7dd3fc' : isMaul ? '#f0abfc' : '#ff3b4e';
        ctx.fillText(`☠ BOSS: ${activeBoss.name}${statusBadge}`, cx, by - 9);

        ctx.fillStyle = 'rgba(40, 8, 12, 0.9)';
        ctx.fillRect(bx, by, bw, bh);
        const bg = ctx.createLinearGradient(bx, by, bx + bw, by);
        if (bossFrozen) {
          bg.addColorStop(0, '#0284c7');
          bg.addColorStop(1, '#7dd3fc');
        } else if (isMaul) {
          bg.addColorStop(0, '#4c0519');
          bg.addColorStop(0.55, '#be123c');
          bg.addColorStop(1, '#c026d3');
        } else {
          bg.addColorStop(0, '#991b1b');
          bg.addColorStop(0.55, '#ef4444');
          bg.addColorStop(1, '#ff6d00');
        }
        ctx.fillStyle = bg;
        ctx.fillRect(bx, by, bw * pct, bh);
        ctx.strokeStyle = 'rgba(255, 190, 190, 0.45)';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx, by, bw, bh);

        ctx.font = '300 10.5px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(`${Math.ceil(activeBoss.hp)} / ${activeBoss.maxHp}`, cx, by + 11);
        ctx.restore();
      }
      ctx.restore();

      // Ominous horror slow-reveal overlay while Mother of Nothing rises from the floor (drawn unscaled over full viewport)
      if (activeBoss.type === 'mother_of_nothing' && (activeBoss.revealTimer || 0) > 0 && (activeBoss.revealDuration || 0) > 0) {
        const revRem = activeBoss.revealTimer;
        const revDur = activeBoss.revealDuration;
        const revProg = 1 - Math.max(0, Math.min(1, revRem / revDur));
        const fadeOut = revRem < 1.3 ? revRem / 1.3 : 1.0;
        const vigA = Math.min(0.84, (0.58 + Math.sin(this.time * 1.4) * 0.08) * fadeOut);
        ctx.save();
        const vg = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.14, w * 0.5, h * 0.5, Math.max(w, h) * 0.68);
        vg.addColorStop(0, 'rgba(0, 0, 0, 0)');
        vg.addColorStop(0.65, `rgba(6, 7, 10, ${vigA * 0.55})`);
        vg.addColorStop(1, `rgba(2, 2, 4, ${vigA})`);
        ctx.fillStyle = vg;
        ctx.fillRect(0, 0, w, h);

        const textA = Math.min(1, revProg * 2.2) * fadeOut;
        const jitterX = (Math.sin(this.time * 27.3) * 0.6) * (revProg > 0.45 ? 1 : 0);
        ctx.textAlign = 'center';
        ctx.font = '300 9.6px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
        ctx.fillStyle = `rgba(186, 212, 178, ${textA * 0.85})`;
        ctx.fillText('ALL OTHER HOSTILES HAVE VANISHED', w * 0.5, h * 0.77);
        ctx.font = '300 21px Georgia, "Times New Roman", serif';
        ctx.fillStyle = `rgba(242, 239, 230, ${textA * 0.96})`;
        ctx.fillText('MOTHER OF NOTHING', w * 0.5 + jitterX, h * 0.825);
        ctx.restore();
      }
    }

    // Blazing burning-fire edge framing the entire HUD whenever a powerup announcement is active!
    if (state.powerupBurnTimer > 0) {
      const dur = Math.max(0.5, state.powerupBurnDuration || 2.8);
      const rem = Math.max(0, state.powerupBurnTimer);
      const elapsed = Math.max(0, dur - rem);
      const igniteIn = Math.min(1, elapsed / 0.20);
      const fadeOut = rem < 0.78 ? Math.pow(rem / 0.78, 1.35) : 1.0;
      const intensity = igniteIn * fadeOut;

      if (intensity > 0.01) {
        ctx.save();
        const t = this.time;
        const flicker = 0.86 + 0.14 * Math.sin(t * 27.0) * Math.cos(t * 16.5);
        const edgeDepth = Math.min(w, h) * (0.088 + 0.022 * Math.sin(t * 14.0)) * (0.72 + 0.28 * intensity);
        const aBase = Math.min(0.95, intensity * flicker);

        const drawBurnStrip = (x0, y0, x1, y1, rx, ry, rw, rh) => {
          const g = ctx.createLinearGradient(x0, y0, x1, y1);
          g.addColorStop(0.0, `rgba(255, 244, 184, ${0.88 * aBase})`);
          g.addColorStop(0.14, `rgba(255, 168, 28, ${0.82 * aBase})`);
          g.addColorStop(0.42, `rgba(234, 62, 10, ${0.56 * aBase})`);
          g.addColorStop(0.75, `rgba(168, 16, 4, ${0.24 * aBase})`);
          g.addColorStop(1.0, 'rgba(120, 8, 0, 0)');
          ctx.fillStyle = g;
          ctx.fillRect(rx, ry, rw, rh);
        };
        drawBurnStrip(0, 0, 0, edgeDepth * 1.15, 0, 0, w, edgeDepth * 1.15);
        drawBurnStrip(0, h, 0, h - edgeDepth * 1.15, 0, h - edgeDepth * 1.15, w, edgeDepth * 1.15);
        drawBurnStrip(0, 0, edgeDepth * 1.15, 0, 0, 0, edgeDepth * 1.15, h);
        drawBurnStrip(w, 0, w - edgeDepth * 1.15, 0, w - edgeDepth * 1.15, 0, edgeDepth * 1.15, h);

        const drawFlameEdge = (side, reachMult, fillStyle, speedMult, phaseOff) => {
          const segs = side === 'top' || side === 'bottom' ? 32 : 20;
          ctx.beginPath();
          if (side === 'top') {
            ctx.moveTo(0, 0);
            for (let i = 0; i <= segs; i++) {
              const u = i / segs;
              const px = u * w;
              const wave = 0.52
                + 0.28 * Math.sin(u * 26.0 + t * 13.0 * speedMult + phaseOff)
                + 0.20 * Math.cos(u * 47.0 - t * 19.0 * speedMult + phaseOff * 1.7)
                + 0.14 * Math.sin(u * 83.0 + t * 29.0 * speedMult);
              const reach = Math.max(4, edgeDepth * reachMult * Math.max(0.18, wave));
              ctx.lineTo(px, reach);
            }
            ctx.lineTo(w, 0);
          } else if (side === 'bottom') {
            ctx.moveTo(0, h);
            for (let i = 0; i <= segs; i++) {
              const u = i / segs;
              const px = u * w;
              const wave = 0.52
                + 0.28 * Math.sin(u * 28.0 - t * 14.0 * speedMult + phaseOff + 1.1)
                + 0.20 * Math.cos(u * 51.0 + t * 21.0 * speedMult + phaseOff)
                + 0.14 * Math.sin(u * 79.0 - t * 31.0 * speedMult);
              const reach = Math.max(4, edgeDepth * reachMult * Math.max(0.18, wave));
              ctx.lineTo(px, h - reach);
            }
            ctx.lineTo(w, h);
          } else if (side === 'left') {
            ctx.moveTo(0, 0);
            for (let i = 0; i <= segs; i++) {
              const u = i / segs;
              const py = u * h;
              const wave = 0.52
                + 0.28 * Math.sin(u * 22.0 - t * 15.0 * speedMult + phaseOff + 2.3)
                + 0.20 * Math.cos(u * 43.0 + t * 23.0 * speedMult + phaseOff)
                + 0.14 * Math.sin(u * 71.0 + t * 27.0 * speedMult);
              const reach = Math.max(4, edgeDepth * reachMult * Math.max(0.18, wave));
              ctx.lineTo(reach, py);
            }
            ctx.lineTo(0, h);
          } else {
            ctx.moveTo(w, 0);
            for (let i = 0; i <= segs; i++) {
              const u = i / segs;
              const py = u * h;
              const wave = 0.52
                + 0.28 * Math.sin(u * 24.0 + t * 15.5 * speedMult + phaseOff + 3.7)
                + 0.20 * Math.cos(u * 45.0 - t * 22.0 * speedMult + phaseOff)
                + 0.14 * Math.sin(u * 73.0 - t * 28.0 * speedMult);
              const reach = Math.max(4, edgeDepth * reachMult * Math.max(0.18, wave));
              ctx.lineTo(w - reach, py);
            }
            ctx.lineTo(w, h);
          }
          ctx.closePath();
          ctx.fillStyle = fillStyle;
          ctx.fill();
        };

        for (const side of ['top', 'bottom', 'left', 'right']) {
          drawFlameEdge(side, 0.92, `rgba(235, 58, 8, ${0.42 * aBase})`, 1.0, 0.0);
          drawFlameEdge(side, 0.52, `rgba(255, 162, 24, ${0.56 * aBase})`, 1.35, 2.4);
          drawFlameEdge(side, 0.24, `rgba(255, 242, 178, ${0.62 * aBase})`, 1.75, 4.9);
        }

        ctx.strokeStyle = `rgba(255, 224, 128, ${Math.min(1, 0.92 * aBase)})`;
        ctx.lineWidth = 3.0;
        ctx.strokeRect(2, 2, w - 4, h - 4);

        const emberCount = 28;
        for (let i = 0; i < emberCount; i++) {
          const edgeIdx = i % 4;
          const speed = 0.75 + ((i * 37) % 100) / 110;
          const cycle = (t * speed + i * 0.273) % 1;
          const along = ((i * 0.161803 + Math.sin(t * 2.2 + i) * 0.015) % 1 + 1) % 1;
          const drift = edgeDepth * (0.12 + cycle * 1.35);
          let ex, ey;
          if (edgeIdx === 0) { ex = along * w; ey = drift; }
          else if (edgeIdx === 1) { ex = along * w; ey = h - drift; }
          else if (edgeIdx === 2) { ex = drift; ey = along * h; }
          else { ex = w - drift; ey = along * h; }
          const eAlpha = (1 - cycle) * aBase * 0.92;
          const eRad = (1.4 + (i % 3) * 0.95) * (1 - cycle * 0.45);
          ctx.fillStyle = i % 3 === 0
            ? `rgba(255, 248, 200, ${eAlpha})`
            : `rgba(255, 138, 24, ${eAlpha})`;
          ctx.beginPath();
          ctx.arc(ex, ey, eRad, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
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

    // Luminous blue screen-edge shine when armor shield cracks through the 5 tiers or shatters on the final tier!
    const shBreak = state.shieldBreakFlash || 0;
    const shCrack = state.shieldCrackFlash || 0;
    const shBase = state.shieldFlash || 0;
    const shStrength = Math.max(shBase * 0.65, shCrack * 0.92, shBreak * 1.15);
    if (shStrength > 0.01) {
      ctx.save();
      const edgeDepth = Math.min(w, h) * (shBreak > 0.05 ? 0.16 : 0.11);
      const alpha = Math.min(0.86, shStrength * 0.72);
      const brightRim = Math.min(0.95, shStrength * 0.88);

      const sg = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.28, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      sg.addColorStop(0, 'rgba(56, 189, 248, 0)');
      sg.addColorStop(0.68, `rgba(14, 165, 233, ${alpha * 0.28})`);
      sg.addColorStop(1, `rgba(56, 189, 248, ${alpha})`);
      ctx.fillStyle = sg;
      ctx.fillRect(0, 0, w, h);

      const drawEdgeShine = (x0, y0, x1, y1, rx, ry, rw, rh) => {
        const g = ctx.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, `rgba(186, 240, 255, ${brightRim})`);
        g.addColorStop(0.22, `rgba(56, 189, 248, ${alpha * 0.85})`);
        g.addColorStop(0.65, `rgba(2, 132, 199, ${alpha * 0.30})`);
        g.addColorStop(1, 'rgba(2, 132, 199, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(rx, ry, rw, rh);
      };
      drawEdgeShine(0, 0, 0, edgeDepth, 0, 0, w, edgeDepth);
      drawEdgeShine(0, h, 0, h - edgeDepth, 0, h - edgeDepth, w, edgeDepth);
      drawEdgeShine(0, 0, edgeDepth, 0, 0, 0, edgeDepth, h);
      drawEdgeShine(w, 0, w - edgeDepth, 0, w - edgeDepth, 0, edgeDepth, h);

      ctx.strokeStyle = `rgba(186, 242, 255, ${Math.min(1, brightRim)})`;
      ctx.lineWidth = shBreak > 0.05 ? 4.2 : 2.4;
      ctx.strokeRect(2, 2, w - 4, h - 4);

      if (shBreak > 0.05 || shCrack > 0.05) {
        const crackA = Math.min(0.95, Math.max(shBreak, shCrack * 0.72));
        ctx.strokeStyle = `rgba(214, 246, 255, ${crackA})`;
        ctx.lineWidth = shBreak > 0.05 ? 2.2 : 1.4;
        const corners = [
          [0, 0, 1, 1],
          [w, 0, -1, 1],
          [0, h, 1, -1],
          [w, h, -1, -1],
        ];
        const span = Math.min(w, h) * (shBreak > 0.05 ? 0.17 : 0.10);
        for (const [cx0, cy0, sx, sy] of corners) {
          ctx.beginPath();
          ctx.moveTo(cx0, cy0);
          ctx.lineTo(cx0 + sx * span * 0.45, cy0 + sy * span * 0.26);
          ctx.lineTo(cx0 + sx * span * 0.75, cy0 + sy * span * 0.62);
          ctx.lineTo(cx0 + sx * span, cy0 + sy * span * 0.55);
          ctx.moveTo(cx0 + sx * span * 0.45, cy0 + sy * span * 0.26);
          ctx.lineTo(cx0 + sx * span * 0.30, cy0 + sy * span * 0.78);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // Blinding flash on NUKE BOMB or Dark-Purple DISMEMBER detonation
    if (state.nukeFlash > 0) {
      const a = Math.min(0.92, state.nukeFlash);
      ctx.fillStyle = state.dismemberTimer > 0
        ? `rgba(147, 51, 234, ${a * 0.56})`
        : `rgba(255, 248, 210, ${a * 0.85})`;
      ctx.fillRect(0, 0, w, h);
    }

    // DISMEMBER Detonation Animation: smooth glossy liquid blood across the screen that dissolves cleanly in 2.5 seconds!
    if (state.dismemberTimer > 0) {
      const totalDur = SCREEN_BLOOD_DISSOLVE_DURATION;
      const rem = Math.max(0, Math.min(totalDur, state.dismemberTimer));
      const elapsed = totalDur - rem;
      // Dissolve curve: holds full wet splatter for ~0.95s while dripping, then smoothly dissolves away to 0 at 2.5s
      const dissolveStart = totalDur * 0.38;
      const dissolveProgress = elapsed > dissolveStart ? Math.min(1, (elapsed - dissolveStart) / (totalDur - dissolveStart)) : 0;
      const globalAlpha = 1 - dissolveProgress * dissolveProgress;

      const seedBase = (state.dismemberSeed || 1337) >>> 0;
      const rand = (idx) => {
        let x = (seedBase + idx * 374761393) >>> 0;
        x = Math.imul(x ^ (x >>> 13), 1274126177) >>> 0;
        return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
      };

      ctx.save();

      // 1. Expanding violet-crimson shockwave + smooth arterial spray rays flying outward (0.0s -> 0.52s)
      if (elapsed < 0.52) {
        const blastT = elapsed / 0.52;
        const maxR = Math.hypot(w, h) * 0.72;
        const ringR = maxR * (0.08 + 0.92 * Math.pow(blastT, 0.55));
        const ringAlpha = (1 - blastT) * 0.85;

        ctx.strokeStyle = `rgba(168, 85, 247, ${ringAlpha * 0.78})`;
        ctx.lineWidth = Math.max(4, (1 - blastT) * 30);
        ctx.beginPath();
        ctx.arc(w * 0.5, h * 0.5, ringR, 0, Math.PI * 2);
        ctx.stroke();

        for (let i = 0; i < 24; i++) {
          const ang = (i / 24) * Math.PI * 2 + (rand(i + 10) - 0.5) * 0.20;
          const speed = 0.7 + rand(i + 50) * 0.65;
          const rStart = maxR * Math.max(0, blastT * speed - 0.28);
          const rEnd = maxR * Math.min(1.15, blastT * speed);
          if (rEnd <= rStart) continue;
          ctx.strokeStyle = i % 3 === 0
            ? `rgba(135, 0, 20, ${ringAlpha * 0.92})`
            : `rgba(215, 16, 36, ${ringAlpha * 0.88})`;
          ctx.lineWidth = (2.5 + rand(i + 90) * 6.0) * (1 - blastT * 0.45);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(w * 0.5 + Math.cos(ang) * rStart, h * 0.5 + Math.sin(ang) * rStart);
          ctx.lineTo(w * 0.5 + Math.cos(ang) * rEnd, h * 0.5 + Math.sin(ang) * rEnd);
          ctx.stroke();
        }
      }

      // 2. Glossy crimson blood-soaked radial vignette
      const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.14, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
      vig.addColorStop(0, 'rgba(130, 0, 14, 0)');
      vig.addColorStop(0.55, `rgba(145, 4, 18, ${0.24 * globalAlpha})`);
      vig.addColorStop(1, `rgba(105, 0, 14, ${0.64 * globalAlpha})`);
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);

      // 3. Smooth glossy curved liquid blood blotches with shiny wet highlights, dissolving cleanly in 2.5s
      const splatCount = 28;
      const minDim = Math.min(w, h);
      for (let i = 0; i < splatCount; i++) {
        const appearAt = 0.02 + rand(i * 11 + 1) * 0.24;
        if (elapsed < appearAt) continue;

        const localAge = elapsed - appearAt;
        const impactT = Math.min(1, localAge / 0.14);
        const impactScale = impactT < 0.7
          ? (impactT / 0.7) * 1.15
          : 1.15 - ((impactT - 0.7) / 0.3) * 0.15;

        const splatDissolveStart = 0.85 + rand(i * 11 + 2) * 0.45;
        const splatDissolveT = elapsed > splatDissolveStart
          ? Math.min(1, (elapsed - splatDissolveStart) / Math.max(0.35, totalDur - splatDissolveStart))
          : 0;
        const splatAlpha = (1 - splatDissolveT * splatDissolveT) * (0.80 + rand(i * 11 + 3) * 0.20);
        if (splatAlpha <= 0.01) continue;

        const baseX = (0.04 + rand(i * 11 + 4) * 0.92) * w;
        const baseY = (0.04 + rand(i * 11 + 5) * 0.86) * h;
        const baseR = minDim * (0.022 + rand(i * 11 + 6) * 0.052) * impactScale * (1 - splatDissolveT * 0.38);
        const dripSpeed = (22 + rand(i * 11 + 7) * 42) * (h / 720);
        const dripLen = Math.min(h * 0.28, Math.max(0, localAge - 0.08) * dripSpeed) * (1 - splatDissolveT * 0.50);
        const isDark = i % 3 === 0;
        const fillMain = isDark
          ? `rgba(128, 3, 18, ${splatAlpha})`
          : `rgba(196, 10, 28, ${splatAlpha})`;
        const fillCore = isDark
          ? `rgba(82, 0, 12, ${splatAlpha * 0.95})`
          : `rgba(148, 3, 18, ${splatAlpha * 0.92})`;

        // Smooth organic Bezier-curved liquid blotch (zero harsh jagged corners)
        ctx.fillStyle = fillMain;
        ctx.beginPath();
        const lobes = 8;
        const pts = [];
        for (let k = 0; k < lobes; k++) {
          const a = (k / lobes) * Math.PI * 2;
          const wobble = 0.78 + rand(i * 23 + k + 100) * 0.42;
          pts.push([baseX + Math.cos(a) * baseR * wobble, baseY + Math.sin(a) * baseR * wobble]);
        }
        const firstMidX = (pts[lobes - 1][0] + pts[0][0]) * 0.5;
        const firstMidY = (pts[lobes - 1][1] + pts[0][1]) * 0.5;
        ctx.moveTo(firstMidX, firstMidY);
        for (let k = 0; k < lobes; k++) {
          const next = pts[(k + 1) % lobes];
          const mx = (pts[k][0] + next[0]) * 0.5;
          const my = (pts[k][1] + next[1]) * 0.5;
          ctx.quadraticCurveTo(pts[k][0], pts[k][1], mx, my);
        }
        ctx.closePath();
        ctx.fill();

        // Rich glossy inner pool
        ctx.fillStyle = fillCore;
        ctx.beginPath();
        ctx.arc(baseX, baseY, baseR * 0.58, 0, Math.PI * 2);
        ctx.fill();

        // Smooth wet gravity drip streak
        if (dripLen > 3) {
          const dripW = Math.max(2.2, baseR * 0.24);
          ctx.fillStyle = fillMain;
          ctx.beginPath();
          ctx.moveTo(baseX - dripW * 0.52, baseY + baseR * 0.2);
          ctx.lineTo(baseX + dripW * 0.52, baseY + baseR * 0.2);
          ctx.lineTo(baseX + dripW * 0.34, baseY + baseR * 0.3 + dripLen);
          ctx.arc(baseX, baseY + baseR * 0.3 + dripLen, dripW * 0.42, 0, Math.PI, false);
          ctx.lineTo(baseX - dripW * 0.34, baseY + baseR * 0.3 + dripLen);
          ctx.closePath();
          ctx.fill();
        }

        // Smooth round satellite droplets
        for (let d = 0; d < 3; d++) {
          const da = rand(i * 17 + d * 3 + 200) * Math.PI * 2;
          const dDist = baseR * (1.25 + rand(i * 17 + d * 3 + 201) * 1.35) * Math.min(1, localAge / 0.14);
          const dRad = Math.max(1.5, baseR * (0.12 + rand(i * 17 + d * 3 + 202) * 0.16));
          const dx = baseX + Math.cos(da) * dDist;
          const dy = baseY + Math.sin(da) * dDist + Math.max(0, localAge - 0.16) * dripSpeed * 0.22;
          ctx.fillStyle = fillMain;
          ctx.beginPath();
          ctx.arc(dx, dy, dRad, 0, Math.PI * 2);
          ctx.fill();
        }

        // Bright shiny glossy specular highlight crescent + wet pinpoint glint!
        if (splatDissolveT < 0.78) {
          const shineA = (1 - splatDissolveT / 0.78) * splatAlpha;
          ctx.fillStyle = `rgba(255, 228, 232, ${shineA * 0.62})`;
          ctx.beginPath();
          ctx.ellipse(baseX - baseR * 0.22, baseY - baseR * 0.24, Math.max(2, baseR * 0.24), Math.max(1.5, baseR * 0.14), -0.45, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = `rgba(255, 255, 255, ${shineA * 0.56})`;
          ctx.beginPath();
          ctx.arc(baseX - baseR * 0.28, baseY - baseR * 0.30, Math.max(1.4, baseR * 0.09), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.restore();
    }

    // Flashing radiant GOLD screen effect every 75 kills (13% smaller text)
    if (state.goldMilestoneFlash > 0) {
      const fade = Math.min(1, state.goldMilestoneFlash / 0.85);
      const strobe = 0.35 + 0.65 * Math.abs(Math.sin(this.time * 16.0));
      const goldAlpha = fade * strobe;

      ctx.fillStyle = `rgba(255, 215, 40, ${goldAlpha * 0.28})`;
      ctx.fillRect(0, 0, w, h);

      const gg = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.16, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      gg.addColorStop(0, 'rgba(255, 230, 80, 0)');
      gg.addColorStop(0.62, `rgba(255, 200, 20, ${goldAlpha * 0.32})`);
      gg.addColorStop(1, `rgba(255, 215, 0, ${goldAlpha * 0.82})`);
      ctx.fillStyle = gg;
      ctx.fillRect(0, 0, w, h);

      ctx.save();
      ctx.globalAlpha = Math.min(1, fade * (0.68 + 0.32 * strobe));
      ctx.textAlign = 'center';
      ctx.font = `300 ${Math.round(Math.min(48, Math.max(26, w * 0.036)) * 0.87)}px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif`;
      const mKills = state.goldMilestoneKills || 75;
      ctx.strokeStyle = 'rgba(40, 24, 0, 0.92)';
      ctx.lineWidth = 5;
      const headline = `★ ${mKills} KILLS — GOLD RUSH! ★`;
      ctx.strokeText(headline, w * 0.5, h * 0.22);
      ctx.fillStyle = strobe > 0.65 ? '#fff7b0' : '#ffd700';
      ctx.fillText(headline, w * 0.5, h * 0.22);
      ctx.font = '300 13px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
      ctx.lineWidth = 2.6;
      ctx.strokeText('+1,000 PTS', w * 0.5, h * 0.22 + 24);
      ctx.fillStyle = '#fde047';
      ctx.fillText('+1,000 PTS', w * 0.5, h * 0.22 + 24);
      ctx.restore();
    }

    // Dark-green 5-second Aegis Immunity protective aura overlay (13% smaller text)
    if (state.immunityTimer > 0) {
      const pulse = 0.65 + 0.35 * Math.sin(this.time * 9.5);
      const fade = Math.min(1, state.immunityTimer / 0.6);
      const ig = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.24, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      ig.addColorStop(0, 'rgba(21, 128, 61, 0)');
      ig.addColorStop(0.68, `rgba(22, 101, 52, ${0.18 * pulse * fade})`);
      ig.addColorStop(1, `rgba(21, 128, 61, ${0.56 * pulse * fade})`);
      ctx.fillStyle = ig;
      ctx.fillRect(0, 0, w, h);

      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = '300 11.3px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
      ctx.fillStyle = `rgba(134, 239, 172, ${0.92 * fade})`;
      ctx.fillText(`${state.immunityTimer.toFixed(1)}s`, w * 0.5, h * 0.14);
      ctx.restore();
    }

    // B. Ejected Brass Shell Casings Overlay
    this._drawWeaponViewmodel(ctx, w, h, state);

    // B2. Pink Double Dash Kinetic Speed-Line & Edge-Burst Animation!
    if (state.dashAnim > 0.01) {
      const dashNorm = Math.min(1, state.dashAnim / 0.44);
      const isSecond = (state.dashCombo || 0) >= 2;
      const cx = w * 0.5;
      const cy = h * 0.5;
      const maxR = Math.hypot(cx, cy);

      ctx.save();
      // Neon-pink peripheral kinetic vignette
      const dg = ctx.createRadialGradient(cx, cy, maxR * 0.28, cx, cy, maxR * 1.02);
      dg.addColorStop(0, 'rgba(255, 79, 216, 0)');
      dg.addColorStop(0.68, `rgba(255, 79, 216, ${(dashNorm * (isSecond ? 0.26 : 0.18)).toFixed(3)})`);
      dg.addColorStop(1, `rgba(255, 20, 180, ${(dashNorm * (isSecond ? 0.52 : 0.38)).toFixed(3)})`);
      ctx.fillStyle = dg;
      ctx.fillRect(0, 0, w, h);

      // Radial neon-pink / white speed streaks shooting outward
      const streakCount = isSecond ? 32 : 24;
      ctx.lineCap = 'round';
      for (let i = 0; i < streakCount; i++) {
        const ang = (i / streakCount) * Math.PI * 2 + (isSecond ? 0.12 : 0);
        const phase = ((i * 0.37 + (1 - dashNorm) * 1.65) % 1);
        const innerR = maxR * (0.34 + 0.18 * phase);
        const outerR = maxR * (0.78 + 0.28 * phase);
        const x0 = cx + Math.cos(ang) * innerR;
        const y0 = cy + Math.sin(ang) * innerR;
        const x1 = cx + Math.cos(ang) * outerR;
        const y1 = cy + Math.sin(ang) * outerR;
        const sg = ctx.createLinearGradient(x0, y0, x1, y1);
        const bright = i % 3 === 0;
        sg.addColorStop(0, 'rgba(255, 79, 216, 0)');
        sg.addColorStop(0.55, bright
          ? `rgba(255, 224, 248, ${(dashNorm * 0.78).toFixed(3)})`
          : `rgba(255, 79, 216, ${(dashNorm * 0.72).toFixed(3)})`);
        sg.addColorStop(1, `rgba(255, 20, 180, ${(dashNorm * 0.18).toFixed(3)})`);
        ctx.strokeStyle = sg;
        ctx.lineWidth = bright ? (isSecond ? 3.8 : 3.0) : 2.2;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }

      // Expanding neon-pink shockwave ring on 2nd Double Dash burst
      if (isSecond) {
        const ringR = maxR * (0.18 + (1 - dashNorm) * 0.72);
        ctx.strokeStyle = `rgba(255, 130, 232, ${(dashNorm * 0.65).toFixed(3)})`;
        ctx.lineWidth = 4.5 * dashNorm + 1;
        ctx.beginPath();
        ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // B3. Double Jump Reddish-Purple Aura of Colors Effect!
    if (state.doubleJumpAnim > 0.01) {
      const auraMax = 0.82;
      const auraNorm = Math.max(0, Math.min(1, state.doubleJumpAnim / auraMax));
      const progress = 1 - auraNorm;
      const env = Math.min(1, progress * 5.2) * Math.pow(auraNorm, 0.68);
      const cx = w * 0.5;
      const cy = h * 0.5;
      const maxR = Math.hypot(cx, cy);
      const shimmer = 0.5 + 0.5 * Math.sin(this.time * 18.0);

      ctx.save();
      // Layered reddish-purple peripheral aura wash (deep violet -> plum-magenta -> crimson red)
      const ag = ctx.createRadialGradient(cx, cy * 0.94, maxR * 0.24, cx, cy, maxR * 1.04);
      ag.addColorStop(0, 'rgba(92, 16, 138, 0)');
      ag.addColorStop(0.56, `rgba(116, 20, 146, ${(env * (0.17 + 0.06 * shimmer)).toFixed(3)})`);
      ag.addColorStop(0.80, `rgba(182, 22, 92, ${(env * (0.34 + 0.08 * (1 - shimmer))).toFixed(3)})`);
      ag.addColorStop(1, `rgba(214, 24, 58, ${(env * 0.54).toFixed(3)})`);
      ctx.fillStyle = ag;
      ctx.fillRect(0, 0, w, h);

      // Rising reddish-purple color aura plumes along the bottom & side edges
      const botAura = ctx.createLinearGradient(0, h, 0, h * 0.42);
      botAura.addColorStop(0, `rgba(196, 20, 68, ${(env * 0.46).toFixed(3)})`);
      botAura.addColorStop(0.45, `rgba(128, 20, 148, ${(env * 0.28).toFixed(3)})`);
      botAura.addColorStop(1, 'rgba(72, 10, 112, 0)');
      ctx.fillStyle = botAura;
      ctx.fillRect(0, h * 0.42, w, h * 0.58);

      // Upward-rising multi-hued reddish-purple aura ribbons around viewport edges
      const ribbonPalette = [
        [98, 18, 152],  // deep royal purple
        [156, 22, 122], // reddish purple / plum
        [204, 22, 74],  // crimson magenta
        [224, 30, 56],  // blood crimson
      ];
      ctx.lineCap = 'round';
      const ribbonCount = 26;
      for (let i = 0; i < ribbonCount; i++) {
        const side = i % 2 === 0 ? 0 : 1;
        const lane = Math.floor(i / 2) / (ribbonCount * 0.5);
        const edgeBand = 0.02 + Math.pow(lane, 1.35) * 0.24;
        const rx = side === 0 ? w * edgeBand : w * (1 - edgeBand);
        const rise = ((i * 0.23 + progress * 1.65) % 1);
        const yBottom = h * (1.08 - rise * 1.05);
        const segLen = h * (0.14 + (i % 4) * 0.045);
        const yTop = yBottom - segLen;
        const [cr, cg, cb] = ribbonPalette[i % ribbonPalette.length];
        const rg = ctx.createLinearGradient(rx, yBottom, rx, yTop);
        rg.addColorStop(0, `rgba(${cr}, ${cg}, ${cb}, 0)`);
        rg.addColorStop(0.45, `rgba(${cr}, ${cg}, ${cb}, ${(env * 0.72).toFixed(3)})`);
        rg.addColorStop(1, `rgba(244, 114, 182, ${(env * 0.16).toFixed(3)})`);
        ctx.strokeStyle = rg;
        ctx.lineWidth = 2.4 + (i % 3) * 1.4;
        ctx.beginPath();
        ctx.moveTo(rx, yBottom);
        ctx.lineTo(rx + Math.sin(this.time * 12 + i) * 7, yTop);
        ctx.stroke();
      }

      // Dual expanding vertical-lift aura rings (deep purple + reddish crimson)
      const outerR = maxR * (0.14 + progress * 0.68);
      const innerR = maxR * (0.08 + progress * 0.54);
      ctx.strokeStyle = `rgba(134, 24, 168, ${(env * 0.58).toFixed(3)})`;
      ctx.lineWidth = 5.0 * env + 1;
      ctx.beginPath();
      ctx.ellipse(cx, cy + h * 0.12 * auraNorm, outerR, outerR * 0.58, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = `rgba(220, 30, 82, ${(env * 0.64).toFixed(3)})`;
      ctx.lineWidth = 3.2 * env + 0.8;
      ctx.beginPath();
      ctx.ellipse(cx, cy + h * 0.14 * auraNorm, innerR, innerR * 0.52, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Glowing reddish-purple floating aura orbs along outer frame
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2 + progress * 0.9;
        const dist = maxR * (0.46 + 0.24 * Math.sin(i * 1.9 + progress * 4));
        const ox = cx + Math.cos(ang) * dist;
        const oy = cy + Math.sin(ang) * dist * 0.65 - progress * h * 0.18;
        const orbR = (10 + (i % 4) * 5) * (0.55 + 0.45 * env);
        const [cr, cg, cb] = ribbonPalette[(i + 1) % ribbonPalette.length];
        const og = ctx.createRadialGradient(ox, oy, 1, ox, oy, orbR);
        og.addColorStop(0, `rgba(255, 185, 225, ${(env * 0.65).toFixed(3)})`);
        og.addColorStop(0.45, `rgba(${cr}, ${cg}, ${cb}, ${(env * 0.52).toFixed(3)})`);
        og.addColorStop(1, `rgba(${cr}, ${cg}, ${cb}, 0)`);
        ctx.fillStyle = og;
        ctx.beginPath();
        ctx.arc(ox, oy, orbR, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // C. Extra-Smooth Glossy Wet Arterial Visor Blood Splatters (dissolves cleanly in 2.5 seconds!)
    for (const b of this.visorBlood) {
      const lifeRatio = Math.max(0, Math.min(1, b.life / Math.max(0.01, b.maxLife || SCREEN_BLOOD_DISSOLVE_DURATION)));
      // Smooth liquid dissolve curve: holds glossy wet sheen briefly, then dissolves smoothly away by 2.5s
      const dissolveCurve = lifeRatio > 0.62 ? 1.0 : Math.pow(lifeRatio / 0.62, 1.35);
      const alpha = Math.min(0.95, dissolveCurve * 0.96);
      if (alpha <= 0.01) continue;
      const rad = b.r * (0.72 + 0.28 * dissolveCurve);
      const px = b.x * w;
      const py = b.y * h + b.drip;
      if (b.drip > 3) {
        const trail = ctx.createLinearGradient(px, b.y * h, px, py);
        trail.addColorStop(0, 'rgba(72, 0, 8, 0)');
        trail.addColorStop(0.42, `rgba(138, 4, 14, ${alpha * 0.72})`);
        trail.addColorStop(1, `rgba(182, 8, 20, ${alpha * 0.94})`);
        ctx.strokeStyle = trail;
        ctx.lineWidth = Math.max(2.4, rad * 0.24);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(px, b.y * h);
        ctx.lineTo(px, py);
        ctx.stroke();

        // Smooth glossy wet highlight thread running down the drip streak
        ctx.strokeStyle = `rgba(255, 232, 236, ${alpha * 0.46})`;
        ctx.lineWidth = Math.max(1.1, rad * 0.07);
        ctx.beginPath();
        ctx.moveTo(px - rad * 0.06, b.y * h + b.drip * 0.22);
        ctx.lineTo(px - rad * 0.05, py - rad * 0.30);
        ctx.stroke();
      }
      // Silky translucent liquid droplet with deep crimson meniscus rim
      const grad = ctx.createRadialGradient(px - rad * 0.18, py - rad * 0.22, 1.2, px, py, rad * 1.04);
      grad.addColorStop(0, `rgba(185, 8, 22, ${alpha * 0.96})`);
      grad.addColorStop(0.45, `rgba(138, 3, 14, ${alpha * 0.95})`);
      grad.addColorStop(0.82, `rgba(74, 0, 8, ${alpha * 0.88})`);
      grad.addColorStop(1, 'rgba(38, 0, 5, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(px, py, rad * 0.80, rad * 1.14, 0, 0, Math.PI * 2);
      ctx.fill();

      // Bright shiny wet-glass specular crescent + pinpoint gleam on upper-left bulge
      if (rad >= 4.5) {
        ctx.fillStyle = `rgba(255, 240, 244, ${alpha * 0.74})`;
        ctx.beginPath();
        ctx.ellipse(px - rad * 0.24, py - rad * 0.32, rad * 0.20, rad * 0.32, -0.38, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha * 0.62})`;
        ctx.beginPath();
        ctx.arc(px - rad * 0.30, py - rad * 0.42, Math.max(1.2, rad * 0.09), 0, Math.PI * 2);
        ctx.fill();
      }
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
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, Math.min(w, h) * 0.19, -Math.PI * 0.65, -Math.PI * 0.35);
      ctx.stroke();
      ctx.restore();
    }

    // E. Tactical Crosshair + Hitmarker
    this._drawCrosshairAndHitmarker(ctx, w, h, state);

    // F. Floating Score Popups (13% smaller — scaled by 0.87)
    for (const pop of state.scorePopups) {
      const t = 1 - pop.life / pop.maxLife;
      const scale = (t < 0.14 ? 0.6 + (t / 0.14) * 0.6 : 1.0) * 0.87;
      const alpha = pop.life < 0.35 ? pop.life / 0.35 : 1.0;
      const isRight = Boolean(pop.rightSide);
      const px = isRight ? (w - 20 + pop.offsetX) : (w * 0.5 + 70 + pop.offsetX);
      const py = isRight ? (Math.min(h * 0.36, 152) - t * 30 + pop.offsetY) : (h * 0.5 - 10 - t * 50 + pop.offsetY);
      ctx.save();
      ctx.translate(px, py);
      ctx.scale(scale, scale);
      ctx.globalAlpha = alpha;
      ctx.font = '300 22px Georgia, serif';
      ctx.textAlign = isRight ? 'right' : 'left';
      ctx.strokeStyle = '#0c0518';
      ctx.lineWidth = 4.5;
      ctx.strokeText(pop.pointsText, 0, 0);
      ctx.fillStyle = pop.color || '#39ff14';
      ctx.fillText(pop.pointsText, 0, 0);

      ctx.font = '300 12.5px Georgia, serif';
      ctx.lineWidth = 3.2;
      ctx.strokeText(pop.label, isRight ? -2 : 2, 18);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(pop.label, isRight ? -2 : 2, 18);
      ctx.restore();
    }

    // G. Tactical Dark Horror Minimap (13% smaller)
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
    const spreadPx = Math.max(3.5, (state.currentSpread * 460) * (1 - state.adsBlend * 0.72));
    const len = 8.4 * (1 - state.adsBlend * 0.55);

    ctx.strokeStyle = 'rgba(230, 240, 250, 0.88)';
    ctx.lineWidth = 1.8;
    if (len > 2.6) {
      ctx.beginPath();
      ctx.moveTo(cx - spreadPx - len, cy); ctx.lineTo(cx - spreadPx, cy);
      ctx.moveTo(cx + spreadPx, cy); ctx.lineTo(cx + spreadPx + len, cy);
      ctx.moveTo(cx, cy - spreadPx - len); ctx.lineTo(cx, cy - spreadPx);
      ctx.moveTo(cx, cy + spreadPx); ctx.lineTo(cx, cy + spreadPx + len);
      ctx.stroke();
    }
    ctx.fillStyle = state.adsBlend > 0.4 ? '#ff2e4c' : '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, state.adsBlend > 0.4 ? 2.3 : 1.6, 0, Math.PI * 2);
    ctx.fill();

    if (state.reloading) {
      ctx.strokeStyle = '#ffd54f';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.arc(cx, cy, 21, -Math.PI * 0.5, -Math.PI * 0.5 + state.reloadProgress * Math.PI * 2);
      ctx.stroke();
    }

    if (state.hitmarkerTimer > 0) {
      const a = Math.min(1, state.hitmarkerTimer * 5);
      const sz = state.hitmarkerKill ? 15 : 10.5;
      const gap = 4.5;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.strokeStyle = state.hitmarkerHeadshot ? '#ffd54f' : state.hitmarkerKill ? '#ff1744' : '#ffffff';
      ctx.lineWidth = state.hitmarkerKill ? 3.1 : 2.2;
      ctx.beginPath();
      ctx.moveTo(cx - sz, cy - sz); ctx.lineTo(cx - gap, cy - gap);
      ctx.moveTo(cx + sz, cy - sz); ctx.lineTo(cx + gap, cy - gap);
      ctx.moveTo(cx - sz, cy + sz); ctx.lineTo(cx - gap, cy + gap);
      ctx.moveTo(cx + sz, cy + sz); ctx.lineTo(cx + gap, cy + gap);
      ctx.stroke();

      if (state.hitmarkerHeadshot) {
        ctx.strokeStyle = '#ff1744';
        ctx.lineWidth = 2.0;
        ctx.beginPath(); ctx.arc(cx, cy, sz + 4.5, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawMinimap(ctx, w, h, state) {
    // 13% smaller gameplay HUD minimap & enemy counter
    const size = Math.round(Math.min(138, Math.max(106, w * 0.13)) * 0.87);
    const pad = 10;
    const x0 = pad;
    const y0 = pad;
    const mapRadius = MAP_CONFIG.radius || MAP_CONFIG.halfSize;
    const scale = size / (mapRadius * 2);
    const cx = x0 + size * 0.5;
    const cy = y0 + size * 0.5;
    const rPx = size * 0.5;

    ctx.save();

    // Minimalist matte dark translucent circular backdrop (soft crimson rim without expensive blur lag)
    const redGlowPulse = 0.42 + 0.18 * Math.sin(this.time * 2.1);
    ctx.fillStyle = 'rgba(10, 12, 16, 0.80)';
    ctx.strokeStyle = `rgba(239, 68, 68, ${redGlowPulse.toFixed(2)})`;
    ctx.lineWidth = 1.6;
    if (MAP_CONFIG.circular) {
      ctx.beginPath();
      ctx.arc(cx, cy, rPx, 0, Math.PI * 2);
    } else {
      this._roundRect(ctx, x0, y0, size, size, 9);
    }
    ctx.fill();
    ctx.stroke();

    ctx.save();
    if (MAP_CONFIG.circular) {
      ctx.beginPath();
      ctx.arc(cx, cy, rPx - 0.5, 0, Math.PI * 2);
    } else {
      this._roundRect(ctx, x0, y0, size, size, 9);
    }
    ctx.clip();

    const toMapX = (wx) => x0 + (wx + mapRadius) * scale;
    const toMapY = (wz) => y0 + (wz + mapRadius) * scale;

    // Subtle concentric ring guide for circular rotunda orientation
    if (MAP_CONFIG.circular) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, rPx * 0.52, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Vance's Underground Trophy Vault & Descending Stairwell indicator in warm bronze-gold
    if (MAP_CONFIG.trophyRoom) {
      const ch = MAP_CONFIG.trophyRoom.chamber;
      const st = MAP_CONFIG.trophyRoom.stairs;
      ctx.fillStyle = 'rgba(217, 158, 46, 0.24)';
      ctx.fillRect(toMapX(ch.x0), toMapY(ch.z0), (ch.x1 - ch.x0) * scale, (ch.z1 - ch.z0) * scale);
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.58)';
      ctx.lineWidth = 1;
      ctx.strokeRect(toMapX(ch.x0), toMapY(ch.z0), (ch.x1 - ch.x0) * scale, (ch.z1 - ch.z0) * scale);
      ctx.fillStyle = 'rgba(245, 188, 66, 0.42)';
      ctx.fillRect(toMapX(st.x0), toMapY(st.z0), (st.x1 - st.x0) * scale, (st.z1 - st.z0) * scale);
    }

    // Subtle flat minimal silhouettes for map cover
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    for (const b of MAP_CONFIG.boxes) {
      if (b.y0 > 2.8) continue;
      const bx = toMapX(b.x - b.w * 0.5);
      const by = toMapY(b.z - b.d * 0.5);
      const bw = Math.max(2, b.w * scale);
      const bd = Math.max(2, b.d * scale);
      ctx.fillRect(bx, by, bw, bd);
    }

    // Wall Weapon Buys — crisp BOX icons on the minimap
    for (const ww of MAP_CONFIG.wallWeapons || []) {
      const wx = toMapX(ww.x);
      const wy = toMapY(ww.z);
      const owned = Boolean(state.unlockedWeapons && state.unlockedWeapons[ww.id]);
      const bs = 5.4;
      ctx.fillStyle = owned ? '#39ff14' : '#ffd54f';
      ctx.fillRect(wx - bs * 0.5, wy - bs * 0.5, bs, bs);
      ctx.strokeStyle = '#090b10';
      ctx.lineWidth = 1.0;
      ctx.strokeRect(wx - bs * 0.5, wy - bs * 0.5, bs, bs);
      ctx.fillStyle = '#090b10';
      ctx.fillRect(wx - bs * 0.25, wy - 0.5, bs * 0.5, 1.0);
    }

    // Enemies — solid bright RED dots (Maul the Unending draws his entire long winding serpentine chain!)
    for (const a of state.aliens) {
      if (a.hp <= 0) continue;
      const mx = toMapX(a.x);
      const my = toMapY(a.z);
      if (a.type === 'maul_unending' && a.segments && a.segments.length > 1) {
        // Draw Maul's long articulated body winding around pillars
        ctx.strokeStyle = 'rgba(220, 38, 38, 0.85)';
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let si = 0; si < a.segments.length; si++) {
          const seg = a.segments[si];
          const sx = toMapX(seg.x);
          const sy = toMapY(seg.z);
          if (si === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
        // Glowing head marker
        ctx.fillStyle = '#ff1744';
        ctx.beginPath();
        ctx.arc(mx, my, 4.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (a.type === 'hollow_celestial') {
        const dr = 5.4;
        ctx.fillStyle = '#f3c65f';
        ctx.beginPath();
        ctx.moveTo(mx, my - dr);
        ctx.lineTo(mx + dr * 0.85, my);
        ctx.lineTo(mx, my + dr);
        ctx.lineTo(mx - dr * 0.85, my);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#5c360c';
        ctx.lineWidth = 1.0;
        ctx.stroke();
      } else {
        ctx.fillStyle = '#ff2233';
        const r = a.boss ? 4.4 : 2.8;
        ctx.beginPath();
        ctx.arc(mx, my, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Remote Multiplayer Players
    for (const rp of state.remotePlayers) {
      if (!rp.alive) continue;
      ctx.fillStyle = rp.team === 'alien' ? '#ff2233' : 'rgba(255, 255, 255, 0.85)';
      ctx.beginPath();
      ctx.arc(toMapX(rp.x), toMapY(rp.z), 3.0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Dropped Boss Gold Coins
    if (state.coins && state.coins.length > 0) {
      ctx.fillStyle = '#facc15';
      for (const c of state.coins) {
        ctx.beginPath();
        ctx.arc(toMapX(c.x), toMapY(c.z), 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Dropped Boss Trophies
    if (state.trophies && state.trophies.length > 0) {
      for (const tr of state.trophies) {
        const tx = toMapX(tr.x);
        const ty = toMapY(tr.z);
        const dr = 4.0;
        ctx.fillStyle = tr.color || '#ffd54f';
        ctx.beginPath();
        ctx.moveTo(tx, ty - dr);
        ctx.lineTo(tx + dr, ty);
        ctx.lineTo(tx, ty + dr);
        ctx.lineTo(tx - dr, ty);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#090b10';
        ctx.lineWidth = 1.0;
        ctx.stroke();
      }
    }

    // Soldier Vance — solid bright YELLOW directional marker
    const px = toMapX(state.player.x);
    const py = toMapY(state.player.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-state.camera.yaw);
    ctx.fillStyle = '#ffe600';
    ctx.beginPath();
    ctx.moveTo(0, -5.8);
    ctx.lineTo(4.2, 4.2);
    ctx.lineTo(0, 1.9);
    ctx.lineTo(-4.2, 4.2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.restore(); // end interior clip

    // Enemies Remaining Counter — top-left right beside the minimap (13% smaller)
    let aliveCount = 0;
    for (const a of state.aliens || []) {
      if (a.hp > 0) aliveCount++;
    }
    const enemiesRemaining = Math.max(0, (state.waveRemaining || 0) + aliveCount);
    const cleared = enemiesRemaining === 0;
    const bx = x0 + size + 8;
    const by = y0;
    const bw = Math.max(50, Math.round(size * 0.46));
    const bh = Math.max(36, Math.round(size * 0.34));

    ctx.fillStyle = 'rgba(10, 12, 16, 0.80)';
    ctx.strokeStyle = cleared ? 'rgba(57, 255, 20, 0.55)' : 'rgba(239, 68, 68, 0.58)';
    ctx.lineWidth = 1.3;
    this._roundRect(ctx, bx, by, bw, bh, 7);
    ctx.fill();
    ctx.stroke();

    const dotY = by + bh * 0.5;
    ctx.fillStyle = cleared ? '#39ff14' : '#ff2233';
    ctx.beginPath();
    ctx.arc(bx + 10, dotY, 2.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = `300 ${Math.max(17, Math.round(bh * 0.50))}px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = cleared ? '#39ff14' : '#ff3b4e';
    ctx.fillText(String(enemiesRemaining), bx + bw * 0.60, dotY + 1);

    ctx.restore();
  }
}
