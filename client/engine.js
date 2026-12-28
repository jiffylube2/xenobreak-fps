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

    // Realistic industrial military facility lighting: cool overhead fluorescent + warm tungsten fill
    float overhead = max(dot(n, normalize(vec3(0.25, 0.94, 0.22))), 0.0);
    float rim = max(dot(n, normalize(vec3(-0.6, 0.3, -0.7))), 0.0);
    vec3 light = vec3(0.28, 0.31, 0.35)
               + vec3(0.56, 0.59, 0.62) * overhead
               + vec3(0.14, 0.12, 0.10) * rim;

    // Subtle overhead warm sodium work-light at center arena
    vec3 toCenter = vec3(0.0, 5.2, 1.5) - vWorldPos;
    float cDist = length(toCenter);
    float cAtt = 1.45 / (1.0 + cDist * cDist * 0.016);
    light += vec3(0.95, 0.84, 0.68) * cAtt * (0.4 + 0.6 * max(dot(n, toCenter / max(cDist, 0.001)), 0.0));

    // Realistic high-lumen weapon tactical flashlight + wet concrete/metal Blinn-Phong specular
    float cosAng = dot(-V, normalize(uCamDir));
    float spot = smoothstep(0.54, 0.95, cosAng) / (1.0 + dist * dist * 0.0068);
    float ndotl = max(dot(n, V), 0.28);
    float spec = pow(max(dot(n, V), 0.0), 22.0) * 0.52;
    light += vec3(1.12, 1.09, 1.02) * spot * (ndotl + spec);

    // Dynamic gunfire muzzle flash / explosion / nuke point light
    if (uFlashIntensity > 0.01) {
      vec3 toL = uFlashPos - vWorldPos;
      float d = length(toL);
      float att = uFlashIntensity / (1.0 + d * d * 0.038);
      vec3 L = toL / max(d, 0.001);
      vec3 H = normalize(L + V);
      float fSpec = pow(max(dot(n, H), 0.0), 20.0) * 0.45;
      light += uFlashColor * att * (0.95 + fSpec);
    }

    vec3 col = tex.rgb * vColor * light;

    if (uOverdrive > 0.01) {
      col = mix(col, col * vec3(1.22, 0.94, 0.92), uOverdrive * 0.35);
    }

    // Moody realistic industrial atmosphere haze
    float fog = clamp((dist - 16.0) / 52.0, 0.0, 0.62);
    vec3 fogCol = vec3(0.055, 0.068, 0.082);
    col = mix(col, fogCol, fog);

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

    // Real-time articulated 3D limb stride, slashing attack, wing flap & uncanny spasms!
    if (aPart > 0.5 && aPart < 1.5) {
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
  varying vec3 vWorldPos;
  varying vec3 vNorm;
  varying vec3 vColor;
  varying float vPart;
  void main() {
    vec3 n = normalize(vNorm);
    vec3 viewVec = uCamPos - vWorldPos;
    float dist = length(viewVec);
    vec3 V = viewVec / max(dist, 0.001);

    // Piercing self-illuminated predatory eyes, pulsing venom sacs & furnace maws (aPart == 4.0)
    // Almost immune to fog so glowing eyes stare out at you from the dark!
    if (vPart > 3.5) {
      float throb = 1.45 + 0.35 * sin(uTime * 7.5 + vWorldPos.x * 2.0);
      vec3 em = vColor * throb;
      em = mix(em, vec3(1.0, 0.96, 0.85), uFlashWhite * 0.85);
      em = mix(em, uOverrideColor, uOverrideMix);
      float fogE = clamp((dist - 34.0) / 72.0, 0.0, 0.22);
      em = mix(em, vec3(0.055, 0.068, 0.082), fogE);
      gl_FragColor = vec4(em, 1.0);
      return;
    }

    // Wet-gore & slimy chitin horror lighting: deep shadows + sharp slimy specular + sinister crimson rim!
    vec3 keyDir = normalize(vec3(0.35, 0.85, 0.42));
    float keyDiff = max(dot(n, keyDir), 0.0);
    vec3 keyH = normalize(keyDir + V);
    float keySpec = pow(max(dot(n, keyH), 0.0), 42.0) * 0.95;
    float fresnel = pow(1.0 - max(dot(n, V), 0.0), 2.6);

    // Darker, creepier base shadow + eerie bloody/cold rim silhouette
    vec3 light = vec3(0.16, 0.17, 0.20)
               + vec3(0.62, 0.62, 0.65) * keyDiff
               + vec3(0.55, 0.14, 0.18) * fresnel * 0.55
               + vec3(0.24, 0.34, 0.42) * fresnel * 0.32;

    // Weapon tactical flashlight illuminating the monster with wet, glistening slime specular!
    float cosAng = dot(-V, normalize(uCamDir));
    float spot = smoothstep(0.48, 0.95, cosAng) / (1.0 + dist * dist * 0.0058);
    float spotDiff = max(dot(n, V), 0.22);
    float spotSpec = pow(max(dot(n, V), 0.0), 46.0) * 1.25;
    light += vec3(1.32, 1.26, 1.18) * spot * (spotDiff + spotSpec);

    if (uFlashIntensity > 0.01) {
      vec3 toL = uFlashPos - vWorldPos;
      float d = length(toL);
      float att = uFlashIntensity / (1.0 + d * d * 0.04);
      light += uFlashColor * att * 0.95;
    }

    vec3 col = vColor * light + vec3(keySpec * 0.42);
    col = mix(col, vec3(1.0, 0.92, 0.72), uFlashWhite * 0.85);
    col = mix(col, uOverrideColor, uOverrideMix);

    float fog = clamp((dist - 16.0) / 50.0, 0.0, 0.64);
    col = mix(col, vec3(0.042, 0.048, 0.062), fog);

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
  varying vec2 vUV;
  varying vec4 vColor;
  varying vec3 vWorldPos;
  void main() {
    vec4 tex = texture2D(uTex, vUV);
    if (tex.a < 0.08) discard;

    vec3 fromCam = vWorldPos - uCamPos;
    float dist = length(fromCam);
    float cosAng = dot(fromCam / max(dist, 0.001), normalize(uCamDir));
    float spot = smoothstep(0.50, 0.94, cosAng) / (1.0 + dist * dist * 0.009);

    float shade = 0.72 + spot * 0.52;
    vec3 col = tex.rgb * vColor.rgb * min(1.38, shade);
    col = mix(col, vec3(1.0, 0.92, 0.72), uFlashWhite * 0.85);
    col = mix(col, uOverrideColor, uOverrideMix);

    float fog = clamp((dist - 20.0) / 54.0, 0.0, 0.55) * uFogStrength;
    col = mix(col, vec3(0.055, 0.068, 0.082), fog);

    gl_FragColor = vec4(col, tex.a * vColor.a);
  }
`;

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
    this.bloodDecals = [];
    this.particles = [];
    this.tracers = [];
    this.orbitalBeams = [];
    this.visorBlood = [];
    this.shellCasings = [];

    this.dynamicLight = { x: 0, y: 2, z: 0, color: [1, 0.72, 0.35], intensity: 0 };
    this.time = 0;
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
      this._initGL();
      this._uploadTextures();
      this._buildStaticArena();
      this._buildEntityModels();
      this.resize(true);
    }, false);

    this._initGL();
    this._uploadTextures();
    this._buildStaticArena();
    this._buildEntityModels();
    this.resize(true);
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

    // Main Arena Floor (48x48)
    const hs = MAP_CONFIG.halfSize;
    pushQuad(
      'floor',
      [-hs, 0, -hs], [hs, 0, -hs], [hs, 0, hs], [-hs, 0, hs],
      [0, 1, 0],
      [0, 0], [16, 0], [16, 16], [0, 16],
      [0.85, 0.95, 1.0]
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

    // Walkable Sloped Ramps
    for (const r of MAP_CONFIG.ramps) {
      const yL = r.dir > 0 ? r.yLow : r.yHigh;
      const yR = r.dir > 0 ? r.yHigh : r.yLow;
      const c = r.tint || [0, 1, 0.9];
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

    // 7. HUMAN TACTICAL MARINE (multiplayer teammate)
    {
      const v = [];
      const armor = [0.24, 0.29, 0.34];
      const dark = [0.14, 0.16, 0.19];
      addBox(v, 0, 0.58, 0, 0.34, 0.36, 0.22, armor, 0);
      addEllipsoid(v, 0, 0.88, 0, 0.13, 0.14, 0.14, armor, 3);
      addBox(v, 0, 0.89, 0.11, 0.18, 0.07, 0.06, [0.15, 0.88, 1.0], 4);
      addLimb(v, -0.10, 0.40, 0, -0.11, 0.0, 0, 0.075, 0.065, dark, 1);
      addLimb(v, 0.10, 0.40, 0, 0.11, 0.0, 0, 0.075, 0.065, dark, 2);
      addLimb(v, -0.22, 0.68, 0, -0.20, 0.50, 0.20, 0.055, 0.045, armor, 1);
      addLimb(v, 0.22, 0.68, 0, 0.20, 0.50, 0.20, 0.055, 0.045, armor, 2);
      addBox(v, 0.04, 0.52, 0.28, 0.08, 0.10, 0.42, dark, 0);
      this.entityMeshes.human_marine = upload(v);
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
      size: size * (0.9 + Math.random() * 0.35),
      rot: Math.random() * Math.PI * 2,
      variant: Math.random() < 0.5 ? 0 : 1,
      isIchor,
      age: 0,
    });
    if (this.bloodDecals.length > 360) {
      this.bloodDecals.shift();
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
    const mult = isHeadshot ? 2.15 : 1.35;
    const total = Math.min(130, Math.floor(count * mult));
    for (let i = 0; i < total; i++) {
      const ang = Math.random() * Math.PI * 2;
      const isChunk = i % 4 === 0;
      const isMist = i % 3 === 1;
      const spd = (isMist ? 1.0 + Math.random() * 3.8 : 2.4 + Math.random() * 8.2) * (isHeadshot ? 1.3 : 1.0);
      const isIchor = ichorHex && Math.random() < 0.38;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 0.45,
        y: y + (Math.random() - 0.5) * 0.45,
        z: z + (Math.random() - 0.5) * 0.45,
        vx: Math.cos(ang) * spd,
        vy: (isMist ? 0.5 : 1.8) + Math.random() * (isHeadshot ? 7.6 : 5.2),
        vz: Math.sin(ang) * spd,
        size: isMist ? (0.34 + Math.random() * 0.4) : isChunk ? (0.16 + Math.random() * 0.24) : (0.09 + Math.random() * 0.17),
        life: isMist ? (0.32 + Math.random() * 0.4) : (0.65 + Math.random() * 0.95),
        maxLife: 1.55,
        gravity: isMist ? 3.5 : 15.8,
        r: isIchor ? ir : (isChunk ? 0.62 : 0.92) + Math.random() * 0.08,
        g: isIchor ? ig : 0.03 + Math.random() * 0.04,
        b: isIchor ? ib : 0.08 + Math.random() * 0.08,
        isBlood: true,
        leavesStain: isChunk && Math.random() < 0.28,
      });
    }
    if (this.particles.length > 520) {
      this.particles.splice(0, this.particles.length - 520);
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

  addOrbitalBeam(x, z) {
    this.orbitalBeams.push({ x, z, life: 1.6, maxLife: 1.6 });
    this.setDynamicLight(x, 4.0, z, [1.0, 0.52, 0.12], 14.0);
  }

  addVisorBloodSplatter(intensity = 1.0) {
    const drops = Math.floor(10 + intensity * 12);
    for (let i = 0; i < drops; i++) {
      const edge = Math.random() < 0.62;
      const x = edge ? (Math.random() < 0.5 ? Math.random() * 0.28 : 0.72 + Math.random() * 0.28) : (0.15 + Math.random() * 0.7);
      const y = edge ? Math.random() : (Math.random() < 0.5 ? Math.random() * 0.26 : 0.74 + Math.random() * 0.26);
      this.visorBlood.push({
        x, y,
        r: 10 + Math.random() * 44,
        life: 2.6 + Math.random() * 2.2,
        maxLife: 4.8,
        drip: 0,
        dripSpeed: 10 + Math.random() * 26,
      });
    }
    if (this.visorBlood.length > 64) this.visorBlood.splice(0, this.visorBlood.length - 64);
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
        if (p.leavesStain) {
          p.leavesStain = false;
          this.addBloodDecal(p.x, 0.012, p.z, [0, 1, 0], 0.75 + Math.random() * 0.65, false);
        }
        p.vy *= -0.22;
        p.vx *= 0.55;
        p.vz *= 0.55;
      }
    }

    for (let i = this.tracers.length - 1; i >= 0; i--) {
      this.tracers[i].life -= dt;
      if (this.tracers[i].life <= 0) this.tracers.splice(i, 1);
    }

    for (let i = this.orbitalBeams.length - 1; i >= 0; i--) {
      this.orbitalBeams[i].life -= dt;
      if (this.orbitalBeams[i].life <= 0) this.orbitalBeams.splice(i, 1);
    }

    for (let i = this.visorBlood.length - 1; i >= 0; i--) {
      const b = this.visorBlood[i];
      b.life -= dt;
      b.drip += dt * (b.dripSpeed || 18);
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

  render(state) {
    const gl = this.gl;
    if (this.contextLost || gl.isContextLost()) return;
    const cam = state.camera;
    const aspect = this.glCanvas.width / Math.max(1, this.glCanvas.height);
    const proj = mat4Perspective(cam.fov, aspect, 0.1, 140);
    const viewData = mat4View(cam.x, cam.y, cam.z, cam.yaw, cam.pitch, cam.roll);
    const mvp = mat4Multiply(proj, viewData.mat);
    const camPos = [cam.x, cam.y, cam.z];
    const camDir = viewData.forward;

    // Realistic moody industrial night-sky backdrop
    const od = state.overdriveActive ? 1.0 : 0.0;
    gl.clearColor(0.048 + od * 0.08, 0.058, 0.072, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 1. Draw Static Sector 09 Realistic Industrial Arena World
    gl.useProgram(this.worldProg);
    gl.uniformMatrix4fv(this.wLoc.uMVP, false, mvp);
    gl.uniform3f(this.wLoc.uCamPos, cam.x, cam.y, cam.z);
    gl.uniform3f(this.wLoc.uCamDir, camDir[0], camDir[1], camDir[2]);
    gl.uniform3f(this.wLoc.uFlashPos, this.dynamicLight.x, this.dynamicLight.y, this.dynamicLight.z);
    gl.uniform3f(this.wLoc.uFlashColor, this.dynamicLight.color[0], this.dynamicLight.color[1], this.dynamicLight.color[2]);
    gl.uniform1f(this.wLoc.uFlashIntensity, this.dynamicLight.intensity);
    gl.uniform1f(this.wLoc.uOverdrive, od);
    gl.uniform1f(this.wLoc.uTime, this.time);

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

    // 3. Draw Containment Breach Portals + Subtle Industrial Work-Light Core & Flying Shadows
    const flatRight = [Math.cos(cam.yaw), 0, -Math.sin(cam.yaw)];
    const worldUp = [0, 1, 0];
    const portalVerts = [];
    for (let i = 0; i < MAP_CONFIG.spawnPortals.length; i++) {
      const sp = MAP_CONFIG.spawnPortals[i];
      const pulse = 2.8 + Math.sin(this.time * 3.8 + i) * 0.22;
      this._pushBillboard(portalVerts, sp.x, sp.y + 0.15, sp.z, pulse, pulse, flatRight, worldUp, [1, 1, 1, 0.9]);
    }
    this._drawSpriteQuads(this.textures.portal, mvp, camPos, camDir, portalVerts, { fog: 0.45 });

    const coreVerts = [];
    const coreWave = 0.5 + 0.5 * Math.sin(this.time * 2.5);
    this._pushBillboard(coreVerts, 0, 1.05, 1.5, 1.15 + coreWave * 0.15, 4.8, flatRight, worldUp, [0.95, 0.72, 0.40, 0.16]);
    for (const a of state.aliens) {
      if (a.hp > 0 && a.flying) {
        const s = 0.52;
        const fy = 0.04;
        const push = (p, u, v) => coreVerts.push(p[0], p[1], p[2], u, v, 0.02, 0.02, 0.03, 0.55);
        push([a.x - s, fy, a.z - s], 0, 1); push([a.x + s, fy, a.z - s], 1, 1); push([a.x + s, fy, a.z + s], 1, 0);
        push([a.x - s, fy, a.z - s], 0, 1); push([a.x + s, fy, a.z + s], 1, 0); push([a.x - s, fy, a.z + s], 0, 0);
      }
    }
    this._drawSpriteQuads(this.textures.particle, mvp, camPos, camDir, coreVerts, { fog: 0.35 });
    gl.depthMask(true);

    // 4. Draw TRUE 3D Articulated Enemy Models + 3D Multiplayer Teammates!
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

    const screenTags = [];
    for (const ent of entities) {
      if (ent.kind === 'alien') {
        const a = ent.data;
        const mesh = this.entityMeshes[a.type] || this.entityMeshes.skitter;
        const yawToCam = Math.atan2(cam.x - a.x, cam.z - a.z);
        const dist = Math.sqrt(ent.distSq);
        const animSpeed = a.flying ? 28 : a.crawler ? 18 : a.type === 'skitter' ? 11.5 : 8.5;
        const animPhase = this.time * animSpeed + (a.animOffset || 0) * 6.28;
        const lungeBoost = a.lungeTimer > 0 ? 0.55 : 0;
        const attackAmt = Math.min(1.25, (a.attackAnim > 0 ? Math.min(1, a.attackAnim * 3.2) : 0) + lungeBoost);
        const baseTwitch = a.type === 'skitter' ? 1.15 : a.crawler ? 1.25 : a.type === 'spitter' ? 0.95 : a.boss ? 0.65 : 0.75;
        const proxBoost = dist < 8.5 ? (1.0 - dist / 8.5) * 0.9 : 0;
        const twitch = baseTwitch + proxBoost + attackAmt * 0.8;
        const scaleY = a.height;
        const scaleXZ = a.crawler || a.flying ? a.height * 1.15 : a.height;
        const modelMat = mat4Model(a.x, a.y, a.z, yawToCam, scaleY, scaleXZ, attackAmt * 0.38);

        // UAV thermal X-ray silhouette through walls
        if (state.uavActive) {
          gl.disable(gl.DEPTH_TEST);
          gl.depthMask(false);
          const uavCol = a.boss ? [1.0, 0.78, 0.15] : a.flying ? [0.15, 0.9, 1.0] : a.crawler ? [0.45, 0.95, 0.2] : [1.0, 0.22, 0.28];
          this._draw3DEntity(mesh, mvp, modelMat, camPos, camDir, {
            animPhase,
            attack: attackAmt,
            isFlying: !!a.flying,
            twitch,
            overrideColor: uavCol,
            overrideMix: 0.82,
          });
          gl.enable(gl.DEPTH_TEST);
          gl.depthMask(true);
        }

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

    // 5. Projectiles (Acid Orbs & Frag Grenades) + Glowing 3D MAX AMMO Pickups!
    gl.depthMask(false);
    const acidVerts = [];
    const grenVerts = [];
    for (const pr of state.projectiles) {
      if (pr.kind === 'acid') {
        this._pushBillboard(acidVerts, pr.x, pr.y - 0.3, pr.z, 0.65, 0.65, viewData.right, viewData.up, [1, 1, 1, 1]);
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
        if (sp && sp.dist < 40) {
          const label = pk.kind === 'max_health' ? '♥ MAX HEALTH' : pk.kind === 'nuke' ? '☢ NUKE BOMB!' : '✦ MAX AMMO';
          const color = pk.kind === 'max_health' ? '#39ff88' : pk.kind === 'nuke' ? '#ff6d00' : '#ffd54f';
          screenTags.push({ ...sp, hp: 1, maxHp: 1, label, pickupColor: color, isPickup: true });
        }
      }
      this._drawSpriteQuads(this.textures.maxAmmo, mvp, camPos, camDir, ammoVerts, { fog: 0.14 });
      this._drawSpriteQuads(this.textures.maxHealth, mvp, camPos, camDir, healthVerts, { fog: 0.14 });
      this._drawSpriteQuads(this.textures.nukeBomb, mvp, camPos, camDir, nukeVerts, { fog: 0.14 });
    }

    // 6. Orbital Strike Sky Beams
    if (this.orbitalBeams.length > 0) {
      const beamVerts = [];
      for (const b of this.orbitalBeams) {
        const a = Math.max(0, b.life / b.maxLife);
        const w = 1.6 + (1 - a) * 3.8;
        this._pushBillboard(beamVerts, b.x, 0, b.z, w, 28, flatRight, worldUp, [1.0, 0.55, 0.14, a * 0.9]);
        this._pushBillboard(beamVerts, b.x, 0, b.z, w * 0.45, 28, flatRight, worldUp, [1.0, 0.95, 0.85, a]);
      }
      this._drawSpriteQuads(this.textures.particle, mvp, camPos, camDir, beamVerts, { fog: 0 });
    }

    // 7. Bullet Tracers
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

    // 8. 3D Arterial Blood Fountain, Mist & Chunky Gore Particles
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

    // 9. Draw Crisp 2D Tactical Weapon Viewmodel + Horror HUD Overlay!
    this._renderHUDCanvas(state, screenTags);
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

    // Subtle luminous twilight-amethyst edge vignette
    const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.34, w * 0.5, h * 0.5, Math.max(w, h) * 0.76);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(0.76, 'rgba(20, 6, 42, 0.16)');
    vig.addColorStop(1, 'rgba(12, 4, 28, 0.42)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    // A. Floating World-Space Health Bars, Teammate Nametags & 3 Power-Up Labels
    for (const tag of screenTags) {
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
      ctx.fillStyle = 'rgba(14, 6, 30, 0.88)';
      ctx.strokeStyle = '#ffd54f';
      ctx.lineWidth = 1.5;
      ctx.fillRect(tag.sx - bw * 0.5 - 1, tag.sy - bh - 1, bw + 2, bh + 2);
      ctx.strokeRect(tag.sx - bw * 0.5 - 1, tag.sy - bh - 1, bw + 2, bh + 2);
      ctx.fillStyle = tag.isTeammate ? '#00f5ff' : tag.isBoss ? '#ffd700' : '#ff1744';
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

    // B. BIGGER, MASSIVE FLASHY ALIEN WEAPON VIEWMODELS!
    this._drawWeaponViewmodel(ctx, w, h, state);

    // C. Visceral Glossy Arterial Visor Blood Splatters & Oozing Crimson Drip Trails!
    for (const b of this.visorBlood) {
      const alpha = Math.min(0.88, (b.life / b.maxLife) * 1.3);
      const px = b.x * w;
      const py = b.y * h + b.drip;
      if (b.drip > 3) {
        const trail = ctx.createLinearGradient(px, b.y * h, px, py);
        trail.addColorStop(0, 'rgba(130, 0, 12, 0)');
        trail.addColorStop(1, `rgba(190, 4, 22, ${alpha * 0.8})`);
        ctx.strokeStyle = trail;
        ctx.lineWidth = Math.max(2.5, b.r * 0.26);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(px, b.y * h);
        ctx.lineTo(px, py);
        ctx.stroke();
      }
      const grad = ctx.createRadialGradient(px, py, 2, px, py, b.r);
      grad.addColorStop(0, `rgba(125, 0, 14, ${alpha})`);
      grad.addColorStop(0.55, `rgba(215, 6, 26, ${alpha * 0.9})`);
      grad.addColorStop(1, 'rgba(80, 0, 10, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(px, py, b.r * 0.8, b.r * 1.15, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // D. Proximity Stalker Terror Vignette + Visceral Claw-Slash Gouges + Low Health Red Vignette
    const terror = state.terrorLevel || 0;
    if (terror > 0.04) {
      const flicker = 0.85 + 0.15 * Math.sin(this.time * 29.0) * Math.cos(this.time * 13.0);
      const tAlpha = Math.min(0.68, terror * 0.56 * flicker);
      const tv = ctx.createRadialGradient(w * 0.5, h * 0.5, h * (0.38 - terror * 0.14), w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      tv.addColorStop(0, 'rgba(0, 0, 0, 0)');
      tv.addColorStop(0.65, `rgba(28, 2, 8, ${tAlpha * 0.55})`);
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
        // Outer dark blood halo
        ctx.strokeStyle = `rgba(120, 0, 12, ${ca * 0.72})`;
        ctx.lineWidth = 22 - Math.abs(i) * 4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(cx, cy, x1, y1);
        ctx.stroke();
        // Bright arterial crimson slash core
        ctx.strokeStyle = `rgba(245, 16, 36, ${ca * 0.92})`;
        ctx.lineWidth = 9 - Math.abs(i) * 2;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(cx, cy, x1, y1);
        ctx.stroke();
        // Razor white-hot tear center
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

    if (state.overdriveActive) {
      ctx.strokeStyle = `rgba(255, 42, 185, ${0.42 + Math.sin(this.time * 12) * 0.22})`;
      ctx.lineWidth = 9;
      ctx.strokeRect(4, 4, w - 8, h - 8);
    }

    // E. Flashy Arcane Crosshair + Hitmarker
    this._drawCrosshairAndHitmarker(ctx, w, h, state);

    // F. Floating Flashy Score Popups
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
      ctx.fillStyle = pop.color || '#ffd700';
      ctx.fillText(pop.pointsText, 0, 0);

      ctx.font = '800 12.5px Georgia, serif';
      ctx.lineWidth = 3.5;
      ctx.strokeText(pop.label, 2, 18);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(pop.label, 2, 18);
      ctx.restore();
    }

    // G. Gilded Arcane Citadel Minimap
    this._drawMinimap(ctx, w, h, state);

    ctx.restore();
  }

  _drawWeaponViewmodel(ctx, w, h, state) {
    const wep = WEAPONS[state.weaponId] || WEAPONS.pulse_rifle;
    const ads = state.adsBlend;
    const recoil = state.recoilKick;
    const bobX = Math.sin(state.walkCycle) * 14 * state.moveAmt * (1 - ads * 0.8);
    const bobY = Math.abs(Math.cos(state.walkCycle)) * 12 * state.moveAmt * (1 - ads * 0.8);
    const sprintTilt = state.sprinting && ads < 0.1 ? 0.24 : 0;
    const reloadDrop = state.reloading ? Math.sin(state.reloadProgress * Math.PI) * 155 : 0;
    const meleeSwing = state.meleeAnim > 0 ? Math.sin(state.meleeAnim * Math.PI) : 0;
    const ocTier = state.weaponOverclock[state.weaponId] || 0;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 5.5);

    // Ejected brass casings
    for (const s of this.shellCasings) {
      ctx.save();
      ctx.translate(s.x * w, s.y * h);
      ctx.rotate(s.rot);
      ctx.fillStyle = '#c9a24b';
      ctx.fillRect(-6, -2.5, 12, 5);
      ctx.fillStyle = '#f2dc9b';
      ctx.fillRect(-4, -1.5, 7, 2);
      ctx.restore();
    }

    // Tactical combat blade slash melee
    if (meleeSwing > 0.01) {
      ctx.save();
      ctx.translate(w * (0.18 + meleeSwing * 0.68), h * (0.76 - meleeSwing * 0.32));
      ctx.rotate(-0.85 + meleeSwing * 1.95);
      const bladeG = ctx.createLinearGradient(-160, 0, 190, 0);
      bladeG.addColorStop(0, '#2b333d');
      bladeG.addColorStop(0.55, '#aeb9c7');
      bladeG.addColorStop(1, '#ffffff');
      ctx.fillStyle = bladeG;
      ctx.beginPath();
      ctx.moveTo(-165, 16); ctx.lineTo(155, -36); ctx.lineTo(195, 0); ctx.lineTo(-140, 38);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#5c6b7c';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();
      return;
    }

    const baseX = w * (0.70 - ads * 0.20) + bobX + state.swayX * 20;
    const baseY = h * (0.93 - ads * 0.1) + bobY + recoil * 58 + reloadDrop + state.swayY * 15;
    const scale = Math.min(w, h) / 565;

    ctx.save();
    ctx.translate(baseX, baseY);
    ctx.scale(scale, scale);
    const hipAngle = -0.20 * (1 - ads);
    ctx.rotate(hipAngle + sprintTilt - recoil * 0.14);

    const accent = ocTier >= 3 ? '#ff3d00' : ocTier === 2 ? '#ffb300' : ocTier === 1 ? '#ff7b00' : wep.color;

    // Realistic hot gunfire & plasma muzzle flash
    if (state.muzzleFlash > 0.01) {
      const fx = 0;
      const fy = -265;
      const r = 105 + state.muzzleFlash * 78;
      const g = ctx.createRadialGradient(fx, fy, 6, fx, fy, r);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.28, '#ffd27d');
      g.addColorStop(0.62, 'rgba(255, 115, 30, 0.45)');
      g.addColorStop(1, 'rgba(255, 60, 10, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(fx, fy, r, 0, Math.PI * 2); ctx.fill();
    }

    // Matte black tactical Kevlar support glove
    if (ads < 0.72) {
      ctx.save();
      ctx.globalAlpha = 1 - ads * 0.8;
      ctx.fillStyle = '#1a1e24';
      ctx.strokeStyle = '#38414d';
      ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.ellipse(-62, -24, 36, 50, 0.35, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
    }

    if (state.weaponId === 'shotgun') {
      // M880 HEAVY ALIEN-TECH BREACHER (brushed gunmetal steel + triple-bore shroud)
      const cg = ctx.createLinearGradient(-72, -220, 72, 120);
      cg.addColorStop(0, '#464f5c');
      cg.addColorStop(0.5, '#262c34');
      cg.addColorStop(1, '#12151a');
      ctx.fillStyle = cg;
      ctx.strokeStyle = '#6c798a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-64, 130); ctx.lineTo(-72, -140); ctx.lineTo(-46, -248);
      ctx.lineTo(-16, -210); ctx.lineTo(16, -210); ctx.lineTo(46, -248);
      ctx.lineTo(72, -140); ctx.lineTo(64, 130);
      ctx.closePath();
      ctx.fill(); ctx.stroke();

      ctx.fillStyle = '#181c22';
      ctx.fillRect(-50, -264, 24, 155);
      ctx.fillRect(-12, -278, 24, 168);
      ctx.fillRect(26, -264, 24, 155);
      ctx.fillStyle = accent;
      ctx.fillRect(-43, -254, 8, 120);
      ctx.fillRect(-4, -268, 8, 132);
      ctx.fillRect(34, -254, 8, 120);

      const orbG = ctx.createRadialGradient(0, -110, 4, 0, -110, 36);
      orbG.addColorStop(0, '#fff3d6');
      orbG.addColorStop(0.45, accent);
      orbG.addColorStop(1, 'rgba(255, 80, 0, 0)');
      ctx.fillStyle = orbG;
      ctx.beginPath(); ctx.arc(0, -110, 28 + pulse * 5, 0, Math.PI * 2); ctx.fill();
    } else if (state.weaponId === 'smg') {
      // KR-9 XENO-NEEDLER SMG (matte carbon-steel chassis + crystalline alloy needles)
      const sg = ctx.createLinearGradient(-56, -200, 56, 120);
      sg.addColorStop(0, '#3e4754');
      sg.addColorStop(0.5, '#222730');
      sg.addColorStop(1, '#111419');
      ctx.fillStyle = sg;
      ctx.strokeStyle = '#687687';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-54, 125); ctx.lineTo(-58, -172); ctx.lineTo(-22, -246);
      ctx.lineTo(22, -246); ctx.lineTo(58, -172); ctx.lineTo(54, 125);
      ctx.closePath();
      ctx.fill(); ctx.stroke();

      for (let i = -3; i <= 3; i++) {
        const nx = i * 15;
        const ny = -195 + Math.abs(i) * 14;
        ctx.fillStyle = i % 2 === 0 ? accent : '#90a4ae';
        ctx.beginPath();
        ctx.moveTo(nx - 5, ny + 22);
        ctx.lineTo(nx + i * 2.5, ny - 38 - pulse * 6);
        ctx.lineTo(nx + 5, ny + 22);
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = '#90a4ae';
      ctx.lineWidth = 4;
      ctx.strokeRect(-24, -222, 48, 30);
      ctx.fillStyle = '#ff3d00';
      ctx.beginPath(); ctx.arc(0, -207, 3.6, 0, Math.PI * 2); ctx.fill();
    } else if (state.weaponId === 'railgun') {
      // X-99 HEAVY RAIL CANNON (heavy titanium accelerator forks + plasma core)
      const rg = ctx.createLinearGradient(-68, -220, 68, 120);
      rg.addColorStop(0, '#4c5664');
      rg.addColorStop(0.5, '#252b34');
      rg.addColorStop(1, '#12161c');
      ctx.fillStyle = rg;
      ctx.strokeStyle = '#7c8a9c';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(-66, 130); ctx.lineTo(-62, -148); ctx.lineTo(62, -148); ctx.lineTo(66, 130);
      ctx.closePath();
      ctx.fill(); ctx.stroke();

      ctx.fillStyle = '#36404d';
      ctx.beginPath();
      ctx.moveTo(-56, -138); ctx.lineTo(-64, -286); ctx.lineTo(-24, -286); ctx.lineTo(-22, -138); ctx.closePath();
      ctx.moveTo(56, -138); ctx.lineTo(64, -286); ctx.lineTo(24, -286); ctx.lineTo(22, -138); ctx.closePath();
      ctx.fill(); ctx.stroke();

      ctx.fillStyle = accent;
      ctx.fillRect(-12, -280, 24, 180);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-4, -280, 8, 180);

      ctx.strokeStyle = '#8fa0b5';
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(0, -184, 34, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#ff3d00';
      ctx.beginPath(); ctx.arc(0, -184, 4.5, 0, Math.PI * 2); ctx.fill();
    } else {
      // VX-47 HEAVY ALIEN PULSE RIFLE (realistic dark gunmetal titanium + glowing plasma cooling vents)
      const bodyG = ctx.createLinearGradient(-68, -210, 68, 120);
      bodyG.addColorStop(0, '#485260');
      bodyG.addColorStop(0.45, '#262d36');
      bodyG.addColorStop(1, '#12161c');
      ctx.fillStyle = bodyG;
      ctx.strokeStyle = '#768496';
      ctx.lineWidth = 3;

      ctx.beginPath();
      ctx.moveTo(-62, 130);
      ctx.lineTo(-68, -125);
      ctx.lineTo(-48, -250);
      ctx.lineTo(-20, -264);
      ctx.lineTo(-14, -210);
      ctx.lineTo(14, -210);
      ctx.lineTo(20, -264);
      ctx.lineTo(48, -250);
      ctx.lineTo(68, -125);
      ctx.lineTo(62, 130);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Brushed metal center receiver rib
      ctx.fillStyle = '#333c47';
      ctx.fillRect(-18, -210, 36, 260);

      // Glowing cooling vents along both sides
      for (let y = -205; y <= -55; y += 30) {
        ctx.fillStyle = '#11151a';
        ctx.fillRect(-52, y - 2, 24, 14);
        ctx.fillRect(28, y - 2, 24, 14);
        ctx.fillStyle = accent;
        ctx.fillRect(-48, y + 2, 16, 6);
        ctx.fillRect(32, y + 2, 16, 6);
      }

      // Recessed plasma containment chamber
      const coreG = ctx.createRadialGradient(0, -125, 3, 0, -125, 28);
      coreG.addColorStop(0, '#ffffff');
      coreG.addColorStop(0.45, accent);
      coreG.addColorStop(1, 'rgba(0, 210, 255, 0)');
      ctx.fillStyle = coreG;
      ctx.beginPath(); ctx.arc(0, -125, 22 + pulse * 4, 0, Math.PI * 2); ctx.fill();

      // Realistic tactical reflex optic housing
      ctx.fillStyle = '#181d24';
      ctx.strokeStyle = '#6c7a8c';
      ctx.lineWidth = 4;
      this._roundRect(ctx, -28, -230, 56, 36, 5); ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(0, 220, 255, 0.12)';
      ctx.fillRect(-22, -224, 44, 24);
      ctx.fillStyle = '#ff2e4c';
      ctx.beginPath(); ctx.arc(0, -212, 3.4, 0, Math.PI * 2); ctx.fill();
    }

    if (ocTier > 0) {
      ctx.strokeStyle = accent;
      ctx.lineWidth = 3 + ocTier;
      ctx.globalAlpha = 0.45 + Math.sin(this.time * 10) * 0.25;
      ctx.strokeRect(-58, -215, 116, 230);
      ctx.globalAlpha = 1;
    }

    ctx.restore();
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

    ctx.strokeStyle = state.overdriveActive ? '#ff4444' : 'rgba(230, 240, 250, 0.88)';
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
    const size = Math.min(104, Math.max(82, w * 0.1));
    const pad = 12;
    const x0 = pad;
    const y0 = pad;
    const scale = size / (MAP_CONFIG.halfSize * 2);

    ctx.save();
    ctx.fillStyle = 'rgba(10, 14, 18, 0.80)';
    ctx.strokeStyle = state.uavActive ? '#4dd0e1' : 'rgba(180, 195, 210, 0.35)';
    ctx.lineWidth = 1.6;
    this._roundRect(ctx, x0, y0, size, size, 6);
    ctx.fill();
    ctx.stroke();

    const toMapX = (wx) => x0 + (wx + MAP_CONFIG.halfSize) * scale;
    const toMapY = (wz) => y0 + (wz + MAP_CONFIG.halfSize) * scale;

    ctx.fillStyle = 'rgba(140, 155, 175, 0.34)';
    for (const b of MAP_CONFIG.boxes) {
      if (b.y0 > 2.5) continue;
      ctx.fillRect(toMapX(b.x - b.w * 0.5), toMapY(b.z - b.d * 0.5), Math.max(2, b.w * scale), Math.max(2, b.d * scale));
    }
    ctx.fillStyle = 'rgba(120, 190, 210, 0.38)';
    for (const r of MAP_CONFIG.ramps) {
      ctx.fillRect(toMapX(r.x0), toMapY(r.z0), (r.x1 - r.x0) * scale, (r.z1 - r.z0) * scale);
    }

    const ak = MAP_CONFIG.armoryKiosk;
    ctx.fillStyle = '#ffd54f';
    ctx.beginPath(); ctx.arc(toMapX(ak.x), toMapY(ak.z), 3.8, 0, Math.PI * 2); ctx.fill();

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
      if (!state.uavActive && dist > 24 && !a.boss) continue;
      const mx = toMapX(a.x);
      const my = toMapY(a.z);
      ctx.fillStyle = a.boss ? '#ffb300' : a.flying ? '#4dd0e1' : a.crawler ? '#8bc34a' : '#ef5350';
      ctx.beginPath();
      ctx.arc(mx, my, a.boss ? 4.6 : 2.9, 0, Math.PI * 2);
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

    if (state.uavActive) {
      const scanY = y0 + ((this.time * 75) % size);
      ctx.strokeStyle = 'rgba(77, 208, 225, 0.65)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x0, scanY); ctx.lineTo(x0 + size, scanY); ctx.stroke();
    }

    ctx.restore();
  }
}
