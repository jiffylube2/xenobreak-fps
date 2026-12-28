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

    // Vibrant cyber-neon arena lighting: cool electric sky + warm magenta/cyan rim bounce
    float overhead = max(dot(n, normalize(vec3(0.3, 0.9, 0.3))), 0.0);
    float rimFill = max(dot(n, normalize(vec3(-0.6, 0.35, -0.7))), 0.0);
    float sideFill = max(dot(n, normalize(vec3(0.75, 0.2, -0.5))), 0.0);
    float neonPulse = 0.5 + 0.5 * sin(uTime * 3.0);
    vec3 light = vec3(0.46, 0.50, 0.66)
               + vec3(0.54, 0.64, 0.78) * overhead
               + vec3(0.28, 0.14, 0.36) * rimFill
               + vec3(0.12, 0.28, 0.34) * sideFill
               + vec3(0.06, 0.02, 0.10) * neonPulse;

    // Pulsing Central Neon Reactor Core ambient point light at (0, 2.8, 1.5)
    vec3 toCore = vec3(0.0, 2.8, 1.5) - vWorldPos;
    float coreDist = length(toCore);
    float coreAtt = 1.65 / (1.0 + coreDist * coreDist * 0.022);
    vec3 coreCol = mix(vec3(0.05, 0.9, 1.0), vec3(1.0, 0.18, 0.78), neonPulse);
    light += coreCol * coreAtt * (0.45 + 0.55 * max(dot(n, toCore / max(coreDist, 0.001)), 0.0));

    // Crisp wide tactical weapon flashlight + glossy wet-metal specular highlight
    vec3 fromCam = -V;
    float cosAng = dot(fromCam, normalize(uCamDir));
    float spot = smoothstep(0.52, 0.94, cosAng);
    float spotAtt = 1.0 / (1.0 + dist * dist * 0.0075);
    float ndotl = max(dot(n, V), 0.3);
    float spec = pow(max(dot(n, V), 0.0), 16.0) * 0.48;
    light += vec3(1.05, 1.12, 1.18) * spot * spotAtt * (ndotl + spec);

    // Dynamic gunfire muzzle flash / explosion / orbital point light
    if (uFlashIntensity > 0.01) {
      vec3 toL = uFlashPos - vWorldPos;
      float d = length(toL);
      float att = uFlashIntensity / (1.0 + d * d * 0.042);
      vec3 L = toL / max(d, 0.001);
      vec3 H = normalize(L + V);
      float fSpec = pow(max(dot(n, H), 0.0), 16.0) * 0.42;
      light += uFlashColor * att * (0.9 + fSpec);
    }

    // Subtle colored quadrant tint + blazing self-illuminated neon trim strips!
    float lum = dot(tex.rgb, vec3(0.3, 0.59, 0.11));
    float neonMask = smoothstep(0.62, 0.90, lum);
    vec3 tintedBase = tex.rgb * mix(vec3(1.0), vColor, 0.24);
    vec3 col = tintedBase * light;
    vec3 neonGlow = mix(vColor, vec3(1.0), 0.16) * (1.35 + 0.12 * neonPulse);
    col = mix(col, neonGlow, neonMask * 0.92);

    // Overdrive hot-magenta neon surge
    if (uOverdrive > 0.01) {
      col = mix(col, col * vec3(1.32, 0.86, 1.24), uOverdrive * 0.42);
    }

    // Electric twilight-indigo depth haze pushed back for vivid arena clarity
    float fog = clamp((dist - 22.0) / 56.0, 0.0, 0.48);
    vec3 fogCol = vec3(0.075, 0.055, 0.19);
    col = mix(col, fogCol, fog);

    gl_FragColor = vec4(col, tex.a);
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
    float spot = smoothstep(0.52, 0.94, cosAng) / (1.0 + dist * dist * 0.009);

    // Vivid high-contrast alien & bug pop with luminous bioluminescent highlights
    float texLum = max(tex.r, max(tex.g, tex.b));
    float shade = mix(0.84 + spot * 0.56, 1.28, smoothstep(0.60, 0.90, texLum) * 0.72);

    vec3 col = tex.rgb * vColor.rgb * min(1.42, shade);
    col = mix(col, vec3(1.0, 0.92, 0.42), uFlashWhite * 0.85);
    col = mix(col, uOverrideColor, uOverrideMix);

    float fog = clamp((dist - 24.0) / 58.0, 0.0, 0.46) * uFogStrength;
    col = mix(col, vec3(0.075, 0.055, 0.19), fog);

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
    this.bloodDecals = [];
    this.particles = [];
    this.tracers = [];
    this.orbitalBeams = [];
    this.visorBlood = [];
    this.shellCasings = [];

    this.dynamicLight = { x: 0, y: 2, z: 0, color: [1, 0.55, 0.2], intensity: 0 };
    this.time = 0;

    this._initGL();
    this._uploadTextures();
    this._buildStaticArena();
    this.resize();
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
    return p;
  }

  _initGL() {
    const gl = this.gl;
    this.worldProg = this._createProgram(WORLD_VS, WORLD_FS);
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

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.glCanvas.clientWidth || window.innerWidth;
    const h = this.glCanvas.clientHeight || window.innerHeight;
    this.glCanvas.width = Math.floor(w * dpr);
    this.glCanvas.height = Math.floor(h * dpr);
    this.hudCanvas.width = Math.floor(w * dpr);
    this.hudCanvas.height = Math.floor(h * dpr);
    this.dpr = dpr;
    this.width = w;
    this.height = h;
    this.gl.viewport(0, 0, this.glCanvas.width, this.glCanvas.height);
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
    gl.enableVertexAttribArray(this.sLoc.aPos);
    gl.vertexAttribPointer(this.sLoc.aPos, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(this.sLoc.aUV);
    gl.vertexAttribPointer(this.sLoc.aUV, 2, gl.FLOAT, false, stride, 3 * 4);
    gl.enableVertexAttribArray(this.sLoc.aColor);
    gl.vertexAttribPointer(this.sLoc.aColor, 4, gl.FLOAT, false, stride, 5 * 4);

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
    const cam = state.camera;
    const aspect = this.glCanvas.width / Math.max(1, this.glCanvas.height);
    const proj = mat4Perspective(cam.fov, aspect, 0.1, 140);
    const viewData = mat4View(cam.x, cam.y, cam.z, cam.yaw, cam.pitch, cam.roll);
    const mvp = mat4Multiply(proj, viewData.mat);
    const camPos = [cam.x, cam.y, cam.z];
    const camDir = viewData.forward;

    // Vibrant electric twilight-indigo cyber sky backdrop
    const od = state.overdriveActive ? 1.0 : 0.0;
    gl.clearColor(0.068 + od * 0.14, 0.048, 0.165 + od * 0.05, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 1. Draw Static Vibrant Neon-9 Arena World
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
    for (const [texKey, batch] of Object.entries(this.staticBatches)) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.textures[texKey]);
      gl.uniform1i(this.wLoc.uTex, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, batch.vbo);
      gl.enableVertexAttribArray(this.wLoc.aPos);
      gl.vertexAttribPointer(this.wLoc.aPos, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(this.wLoc.aNorm);
      gl.vertexAttribPointer(this.wLoc.aNorm, 3, gl.FLOAT, false, stride, 3 * 4);
      gl.enableVertexAttribArray(this.wLoc.aUV);
      gl.vertexAttribPointer(this.wLoc.aUV, 2, gl.FLOAT, false, stride, 6 * 4);
      gl.enableVertexAttribArray(this.wLoc.aColor);
      gl.vertexAttribPointer(this.wLoc.aColor, 3, gl.FLOAT, false, stride, 8 * 4);
      gl.drawArrays(gl.TRIANGLES, 0, batch.count);
    }

    // 2. Draw Persistent Floor & Wall Arterial Blood/Ichor Decals (2 HD Variants!)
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

    // 3. Draw Pulsing Electric Neon Breach Portals + Central Reactor Hologram Core
    const flatRight = [Math.cos(cam.yaw), 0, -Math.sin(cam.yaw)];
    const worldUp = [0, 1, 0];
    const portalVerts = [];
    for (let i = 0; i < MAP_CONFIG.spawnPortals.length; i++) {
      const sp = MAP_CONFIG.spawnPortals[i];
      const pulse = 2.9 + Math.sin(this.time * 4.2 + i) * 0.28;
      this._pushBillboard(portalVerts, sp.x, sp.y + 0.15, sp.z, pulse, pulse, flatRight, worldUp, [1, 1, 1, 0.94]);
    }
    this._drawSpriteQuads(this.textures.portal, mvp, camPos, camDir, portalVerts, { fog: 0.42 });

    // Glowing Central Reactor Plasma Core Pillar & Hovering Orb at (0, 1.05, 1.5)
    const coreVerts = [];
    const coreWave = 0.5 + 0.5 * Math.sin(this.time * 3.0);
    const coreR = 0.1 + coreWave * 0.9;
    const coreG = 0.92 - coreWave * 0.7;
    const coreB = 1.0 - coreWave * 0.15;
    this._pushBillboard(coreVerts, 0, 1.05, 1.5, 1.35 + coreWave * 0.25, 5.4, flatRight, worldUp, [coreR, coreG, coreB, 0.34]);
    this._pushBillboard(coreVerts, 0, 2.35 + Math.sin(this.time * 2.4) * 0.22, 1.5, 1.45, 1.45, flatRight, worldUp, [1.0, 0.95, 1.0, 0.72]);
    // Soft glowing floor shadow/rings beneath flying Plasma Wasps so players read their 3D altitude instantly
    for (const a of state.aliens) {
      if (a.hp > 0 && a.flying) {
        const s = 0.55;
        const fy = 0.04;
        const push = (p, u, v) => coreVerts.push(p[0], p[1], p[2], u, v, 0.0, 0.95, 1.0, 0.42);
        push([a.x - s, fy, a.z - s], 0, 1); push([a.x + s, fy, a.z - s], 1, 1); push([a.x + s, fy, a.z + s], 1, 0);
        push([a.x - s, fy, a.z - s], 0, 1); push([a.x + s, fy, a.z + s], 1, 0); push([a.x - s, fy, a.z + s], 0, 0);
      }
    }
    this._drawSpriteQuads(this.textures.particle, mvp, camPos, camDir, coreVerts, { fog: 0.22 });
    gl.depthMask(true);

    // 4. Draw Aliens, Flying/Crawling Bugs + Remote Multiplayer Players (sorted back-to-front)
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
        const frames = this.textures['alien_' + a.type] || this.textures.alien_skitter;
        const animSpeed = a.flying ? 22 : a.crawler ? 14 : 7;
        const frameIdx = a.attackAnim > 0 ? 2 : Math.floor((this.time * animSpeed + a.animOffset) % 2);
        const tex = frames[frameIdx];
        const w = a.height * (a.widthRatio || 0.86);
        const h = a.height;
        const verts = [];
        this._pushBillboard(verts, a.x, a.y, a.z, w, h, flatRight, worldUp, [1, 1, 1, 1]);

        // If UAV Radar Sweep is active, draw a glowing thermal silhouette through walls first!
        if (state.uavActive) {
          gl.disable(gl.DEPTH_TEST);
          gl.depthMask(false);
          const uavCol = a.boss ? [1.0, 0.85, 0.1] : a.flying ? [0.0, 0.96, 1.0] : a.crawler ? [0.45, 1.0, 0.12] : [1.0, 0.2, 0.45];
          this._drawSpriteQuads(tex, mvp, camPos, camDir, verts, {
            fog: 0,
            overrideColor: uavCol,
            overrideMix: 0.85,
          });
          gl.enable(gl.DEPTH_TEST);
          gl.depthMask(true);
        }

        this._drawSpriteQuads(tex, mvp, camPos, camDir, verts, {
          flashWhite: Math.min(1, a.hitFlash || 0),
        });

        // Project boss or damaged alien health bar to screen space
        if (a.boss || a.hp < a.maxHp) {
          const sp = this._projectToScreen(a.x, a.y + h + 0.25, a.z, mvp);
          if (sp) screenTags.push({ ...sp, hp: a.hp, maxHp: a.maxHp, label: a.boss ? a.name : '', isBoss: a.boss });
        }
      } else {
        const rp = ent.data;
        const isAlienTeam = rp.team === 'alien';
        const frames = isAlienTeam ? this.textures.alien_skitter : this.textures.human_marine;
        const tex = frames[Math.floor((this.time * 6) % frames.length)];
        const verts = [];
        this._pushBillboard(verts, rp.x, rp.y, rp.z, 1.35, 1.85, flatRight, worldUp, [1, 1, 1, 1]);
        this._drawSpriteQuads(tex, mvp, camPos, camDir, verts);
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
      for (const pk of state.pickups) {
        const bob = Math.sin(this.time * 4.5 + pk.phase) * 0.22;
        const pulse = 1.45 + Math.sin(this.time * 6 + pk.phase) * 0.14;
        // Blink rapidly in final 5 seconds before despawn (classic CoD Zombies!)
        const blink = pk.life < 5.0 && Math.floor(this.time * 10) % 2 === 0 ? 0.35 : 1.0;
        this._pushBillboard(ammoVerts, pk.x, pk.y + 0.35 + bob, pk.z, pulse, pulse, flatRight, worldUp, [1, 1, 1, blink]);
        const sp = this._projectToScreen(pk.x, pk.y + 1.9 + bob, pk.z, mvp);
        if (sp && sp.dist < 36) {
          screenTags.push({ ...sp, hp: 1, maxHp: 1, label: '✦ MAX AMMO', isPickup: true });
        }
      }
      this._drawSpriteQuads(this.textures.maxAmmo, mvp, camPos, camDir, ammoVerts, { fog: 0.18 });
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

    // Subtle electric-indigo visor edge vignette (keeps center bright and vibrant)
    const horVig = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.34, w * 0.5, h * 0.5, Math.max(w, h) * 0.76);
    horVig.addColorStop(0, 'rgba(0,0,0,0)');
    horVig.addColorStop(0.78, 'rgba(10, 6, 26, 0.14)');
    horVig.addColorStop(1, 'rgba(8, 4, 24, 0.36)');
    ctx.fillStyle = horVig;
    ctx.fillRect(0, 0, w, h);

    // A. Floating World-Space Health Bars, Teammate Nametags & MAX AMMO Labels
    for (const tag of screenTags) {
      if (tag.isPickup) {
        ctx.font = '900 12px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#090b10';
        ctx.fillText(tag.label, tag.sx + 1, tag.sy + 1);
        ctx.fillStyle = '#ffd54f';
        ctx.fillText(tag.label, tag.sx, tag.sy);
        continue;
      }
      const bw = tag.isBoss ? 124 : 52;
      const bh = tag.isBoss ? 7 : 4;
      const pct = Math.max(0, Math.min(1, tag.hp / tag.maxHp));
      ctx.fillStyle = 'rgba(8, 10, 14, 0.85)';
      ctx.fillRect(tag.sx - bw * 0.5 - 1, tag.sy - bh - 1, bw + 2, bh + 2);
      ctx.fillStyle = tag.isTeammate ? '#4dd0e1' : tag.isBoss ? '#ffb300' : '#c62828';
      ctx.fillRect(tag.sx - bw * 0.5, tag.sy - bh, bw * pct, bh);
      if (tag.label) {
        ctx.font = '800 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = tag.isTeammate ? '#80deea' : '#ffab00';
        ctx.fillText(tag.label, tag.sx, tag.sy - bh - 5);
      }
    }

    // Golden screen-edge flash on MAX AMMO! pickup
    if (state.maxAmmoFlash > 0) {
      const a = Math.min(0.45, state.maxAmmoFlash * 0.55);
      const mg = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.25, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      mg.addColorStop(0, 'rgba(255, 213, 79, 0)');
      mg.addColorStop(1, `rgba(255, 193, 7, ${a})`);
      ctx.fillStyle = mg;
      ctx.fillRect(0, 0, w, h);
    }

    // B. Animated First-Person Gritty Tactical Weapon Viewmodel + Muzzle Flash + Brass Shells
    this._drawWeaponViewmodel(ctx, w, h, state);

    // C. Heavy Glossy Arterial Visor Blood Splatters & Oozing Drip Streaks!
    for (const b of this.visorBlood) {
      const alpha = Math.min(0.86, (b.life / b.maxLife) * 1.25);
      const px = b.x * w;
      const py = b.y * h + b.drip;
      // Vertical oozing drip trail behind each droplet
      if (b.drip > 3) {
        const trail = ctx.createLinearGradient(px, b.y * h, px, py);
        trail.addColorStop(0, `rgba(110, 0, 8, 0)`);
        trail.addColorStop(1, `rgba(140, 2, 12, ${alpha * 0.72})`);
        ctx.strokeStyle = trail;
        ctx.lineWidth = Math.max(2, b.r * 0.24);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(px, b.y * h);
        ctx.lineTo(px, py);
        ctx.stroke();
      }
      const grad = ctx.createRadialGradient(px, py, 2, px, py, b.r);
      grad.addColorStop(0, `rgba(115, 0, 10, ${alpha})`);
      grad.addColorStop(0.55, `rgba(175, 4, 18, ${alpha * 0.85})`);
      grad.addColorStop(1, 'rgba(70, 0, 6, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(px, py, b.r * 0.78, b.r * 1.15, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // D. Low Health Arterial Red Vignette + Directional Damage Indicator
    const hpRatio = state.player.hp / state.player.maxHp;
    if (hpRatio < 0.55 || state.damageFlash > 0) {
      const pulse = hpRatio < 0.35 ? 0.16 * Math.sin(this.time * 8.5) : 0;
      const alpha = Math.min(0.78, (1 - hpRatio) * 0.58 + state.damageFlash * 0.6 + pulse);
      const vg = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.22, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      vg.addColorStop(0, 'rgba(180,0,15,0)');
      vg.addColorStop(1, `rgba(165, 0, 16, ${alpha})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, w, h);
    }

    // Directional CoD Damage Arc pointing toward attacker
    if (state.damageDirTimer > 0 && state.damageAngle !== null) {
      const rel = state.damageAngle - state.camera.yaw;
      ctx.save();
      ctx.translate(w * 0.5, h * 0.5);
      ctx.rotate(-rel);
      ctx.strokeStyle = `rgba(255, 25, 55, ${Math.min(1, state.damageDirTimer * 1.4)})`;
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, Math.min(w, h) * 0.2, -Math.PI * 0.65, -Math.PI * 0.35);
      ctx.stroke();
      ctx.restore();
    }

    // Overdrive neon border pulse
    if (state.overdriveActive) {
      ctx.strokeStyle = `rgba(255, 42, 157, ${0.35 + Math.sin(this.time * 12) * 0.18})`;
      ctx.lineWidth = 8;
      ctx.strokeRect(4, 4, w - 8, h - 8);
    }

    // E. CoD Dynamic Crosshair + ADS Red-Dot Optic + Hitmarker!
    this._drawCrosshairAndHitmarker(ctx, w, h, state);

    // F. Floating CoD Score Popups (+100 KILL, +150 HEADSHOT!, +250 DOUBLE KILL!)
    for (const pop of state.scorePopups) {
      const t = 1 - pop.life / pop.maxLife;
      const scale = t < 0.14 ? 0.6 + (t / 0.14) * 0.55 : 1.0;
      const alpha = pop.life < 0.35 ? pop.life / 0.35 : 1.0;
      const px = w * 0.5 + 78 + pop.offsetX;
      const py = h * 0.5 - 12 - t * 52 + pop.offsetY;
      ctx.save();
      ctx.translate(px, py);
      ctx.scale(scale, scale);
      ctx.globalAlpha = alpha;
      ctx.font = '900 20px "Orbitron", system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#090b14';
      ctx.fillText(pop.pointsText, 2, 2);
      ctx.fillStyle = pop.color || '#ffe600';
      ctx.fillText(pop.pointsText, 0, 0);

      ctx.font = '700 12px system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(pop.label, 2, 16);
      ctx.restore();
    }

    // G. Tactical CoD Minimap Radar (Top-Left)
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
    const reloadDrop = state.reloading ? Math.sin(state.reloadProgress * Math.PI) * 145 : 0;
    const meleeSwing = state.meleeAnim > 0 ? Math.sin(state.meleeAnim * Math.PI) : 0;
    const ocTier = state.weaponOverclock[state.weaponId] || 0;

    // Ejected brass/neon shells
    for (const s of this.shellCasings) {
      ctx.save();
      ctx.translate(s.x * w, s.y * h);
      ctx.rotate(s.rot);
      ctx.fillStyle = s.color;
      ctx.fillRect(-6, -2.5, 12, 5);
      ctx.restore();
    }

    // Melee combat knife slash overlay
    if (meleeSwing > 0.01) {
      ctx.save();
      ctx.translate(w * (0.2 + meleeSwing * 0.65), h * (0.75 - meleeSwing * 0.3));
      ctx.rotate(-0.8 + meleeSwing * 1.9);
      ctx.fillStyle = '#d9f7ff';
      ctx.beginPath();
      ctx.moveTo(-140, 12); ctx.lineTo(130, -28); ctx.lineTo(160, 0); ctx.lineTo(-120, 32);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#00f0ff';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();
      return;
    }

    const baseX = w * (0.71 - ads * 0.21) + bobX + state.swayX * 20;
    const baseY = h * (0.91 - ads * 0.1) + bobY + recoil * 52 + reloadDrop + state.swayY * 15;
    const scale = Math.min(w, h) / 720;

    ctx.save();
    ctx.translate(baseX, baseY);
    ctx.scale(scale, scale);
    // True Call of Duty hipfire diagonal tilt that straightens dead-center on ADS!
    const hipAngle = -0.22 * (1 - ads);
    ctx.rotate(hipAngle + sprintTilt - recoil * 0.14);

    // Vibrant weapon-matched plasma & muzzle flash bloom!
    if (state.muzzleFlash > 0.01) {
      const fx = 0;
      const fy = -245;
      const r = 92 + state.muzzleFlash * 72;
      const g = ctx.createRadialGradient(fx, fy, 4, fx, fy, r);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.28, ocTier > 0 ? '#ff2a9d' : wep.color);
      g.addColorStop(0.62, ocTier > 0 ? 'rgba(255, 230, 0, 0.55)' : 'rgba(0, 240, 255, 0.48)');
      g.addColorStop(1, 'rgba(120, 40, 255, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(fx, fy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Vibrant weapon-matched neon accent (upgrades to blazing solar-gold / hot-magenta on Overclock!)
    const accent = ocTier >= 3 ? '#ff2a9d' : ocTier === 2 ? '#ffe600' : ocTier === 1 ? '#ff7b00' : wep.color;

    // Sleek cyber-tactical left support glove (visible under hipfire)
    if (ads < 0.7) {
      ctx.save();
      ctx.globalAlpha = 1 - ads * 0.8;
      ctx.fillStyle = '#182238';
      ctx.beginPath();
      ctx.ellipse(-52, -32, 34, 46, 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#36527d';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.fillStyle = accent;
      ctx.fillRect(-66, -42, 18, 6);
      ctx.restore();
    }

    // Subtle 3D drop shadow under receiver
    ctx.fillStyle = 'rgba(4, 6, 18, 0.52)';
    ctx.beginPath();
    ctx.ellipse(10, 40, 62, 120, 0, 0, Math.PI * 2);
    ctx.fill();

    // Rail-mounted neon tactical flashlight module
    ctx.fillStyle = '#1e2c48';
    ctx.fillRect(36, -182, 14, 44);
    ctx.fillStyle = '#e0ffff';
    ctx.fillRect(38, -186, 10, 5);

    // Draw vibrant anodized cyber-titanium CoD weapons with glowing energy rails!
    if (state.weaponId === 'shotgun') {
      // M880 Combat Breacher: cobalt-steel twin-tube shotgun + glowing solar-orange plasma pump
      ctx.fillStyle = '#182236';
      ctx.beginPath();
      ctx.moveTo(-48, 120); ctx.lineTo(-40, -175); ctx.lineTo(40, -175); ctx.lineTo(56, 120);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#334666';
      ctx.fillRect(-30, -242, 24, 150);
      ctx.fillRect(6, -242, 24, 150);
      ctx.fillStyle = '#7ea6d9';
      ctx.fillRect(-26, -242, 5, 145);
      ctx.fillRect(10, -242, 5, 145);
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.roundRect(-38, -135, 76, 48, 6);
      ctx.fill();
      ctx.fillStyle = '#14192b';
      for (let y = -126; y <= -98; y += 12) ctx.fillRect(-32, y, 64, 6);
      ctx.strokeStyle = '#90c8f8';
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(0, -178, 18, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#ffe600';
      ctx.beginPath(); ctx.arc(0, -178, 4.2, 0, Math.PI * 2); ctx.fill();
    } else if (state.weaponId === 'smg') {
      // KR-9 Neon Vector: dark indigo chassis + hot-magenta energy rails + cyan reflex optic
      ctx.fillStyle = '#192138';
      ctx.beginPath();
      ctx.moveTo(-44, 115); ctx.lineTo(-36, -175); ctx.lineTo(36, -175); ctx.lineTo(50, 115);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#324366';
      ctx.fillRect(-22, -220, 44, 180);
      ctx.fillStyle = accent;
      ctx.fillRect(-35, -162, 9, 148);
      ctx.fillRect(26, -162, 9, 148);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-32, -158, 3, 140);
      ctx.fillRect(29, -158, 3, 140);
      ctx.strokeStyle = '#00f5ff';
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.roundRect(-26, -196, 52, 34, 6);
      ctx.stroke();
      ctx.fillStyle = 'rgba(0, 245, 255, 0.14)';
      ctx.fillRect(-22, -192, 44, 26);
      ctx.fillStyle = '#ff2a9d';
      ctx.beginPath(); ctx.arc(0, -179, 4.0, 0, Math.PI * 2); ctx.fill();
    } else if (state.weaponId === 'railgun') {
      // X-99 Plasma Marksman Rail: electric titanium accelerator rails + blazing gold-white plasma core
      ctx.fillStyle = '#161e34';
      ctx.beginPath();
      ctx.moveTo(-54, 120); ctx.lineTo(-42, -160); ctx.lineTo(42, -160); ctx.lineTo(58, 120);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#3a4f78';
      ctx.fillRect(-38, -268, 22, 180);
      ctx.fillRect(16, -268, 22, 180);
      ctx.fillStyle = accent;
      ctx.fillRect(-11, -262, 22, 174);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-4, -262, 8, 170);
      ctx.fillStyle = '#0c1428';
      ctx.beginPath(); ctx.arc(0, -168, 34, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#ffe600';
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.fillStyle = '#00f5ff';
      ctx.beginPath(); ctx.arc(0, -168, 4.2, 0, Math.PI * 2); ctx.fill();
    } else {
      // VX-47 Neon Pulse Carbine: anodized indigo-steel receiver + blazing cyan plasma coils + holo sight
      const bodyGrad = ctx.createLinearGradient(-48, -160, 52, 90);
      bodyGrad.addColorStop(0, '#3a5078');
      bodyGrad.addColorStop(0.5, '#202d4a');
      bodyGrad.addColorStop(1, '#10182b');
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.moveTo(-52, 125);
      ctx.lineTo(-40, -180);
      ctx.lineTo(-16, -238);
      ctx.lineTo(16, -238);
      ctx.lineTo(40, -180);
      ctx.lineTo(58, 125);
      ctx.closePath();
      ctx.fill();

      // Brushed titanium upper receiver spine & glowing plasma cooling vents
      ctx.fillStyle = '#48628f';
      ctx.fillRect(-18, -225, 36, 175);
      for (let y = -158; y <= -48; y += 22) {
        ctx.fillStyle = '#0d1528';
        ctx.fillRect(-13, y, 26, 10);
        ctx.fillStyle = accent;
        ctx.fillRect(-9, y + 3, 18, 4);
      }

      // Luminous side neon energy rails!
      ctx.fillStyle = accent;
      ctx.fillRect(-35, -170, 9, 150);
      ctx.fillRect(26, -170, 9, 150);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-32, -165, 3, 140);
      ctx.fillRect(29, -165, 3, 140);

      // Luminous Holographic Sight
      ctx.fillStyle = '#182238';
      ctx.beginPath();
      ctx.roundRect(-30, -214, 60, 42, 6);
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 4.5;
      ctx.stroke();
      ctx.fillStyle = 'rgba(0, 245, 255, 0.16)';
      ctx.fillRect(-23, -207, 46, 28);
      ctx.strokeStyle = 'rgba(0, 245, 255, 0.9)';
      ctx.lineWidth = 2.0;
      ctx.beginPath(); ctx.arc(0, -193, 9, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#ff2a9d';
      ctx.beginPath(); ctx.arc(0, -193, 3.4, 0, Math.PI * 2); ctx.fill();
    }

    // Overclock pulsing electric plasma aura on upgraded weapons
    if (ocTier > 0) {
      ctx.strokeStyle = accent;
      ctx.lineWidth = 3 + ocTier;
      ctx.globalAlpha = 0.5 + Math.sin(this.time * 10) * 0.28;
      ctx.strokeRect(-40, -175, 80, 165);
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }

  _drawCrosshairAndHitmarker(ctx, w, h, state) {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const spreadPx = Math.max(4, (state.currentSpread * 520) * (1 - state.adsBlend * 0.72));

    // Crisp luminous neon crosshair
    ctx.strokeStyle = state.overdriveActive ? '#ff2a9d' : 'rgba(130, 248, 255, 0.92)';
    ctx.lineWidth = 2.0;
    const len = 9.5 * (1 - state.adsBlend * 0.55);
    if (len > 3) {
      ctx.beginPath();
      ctx.moveTo(cx - spreadPx - len, cy); ctx.lineTo(cx - spreadPx, cy);
      ctx.moveTo(cx + spreadPx, cy); ctx.lineTo(cx + spreadPx + len, cy);
      ctx.moveTo(cx, cy - spreadPx - len); ctx.lineTo(cx, cy - spreadPx);
      ctx.moveTo(cx, cy + spreadPx); ctx.lineTo(cx, cy + spreadPx + len);
      ctx.stroke();
    }
    ctx.fillStyle = state.adsBlend > 0.4 ? '#ff2a9d' : '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, state.adsBlend > 0.4 ? 2.6 : 1.8, 0, Math.PI * 2);
    ctx.fill();

    // Reload progress arc around crosshair
    if (state.reloading) {
      ctx.strokeStyle = '#ffe600';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 24, -Math.PI * 0.5, -Math.PI * 0.5 + state.reloadProgress * Math.PI * 2);
      ctx.stroke();
    }

    // Iconic CoD Hitmarker (White on hit, Red on kill, Gold Double-X on Headshot!)
    if (state.hitmarkerTimer > 0) {
      const a = Math.min(1, state.hitmarkerTimer * 5);
      const sz = state.hitmarkerKill ? 17 : 12;
      const gap = 5;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.strokeStyle = state.hitmarkerHeadshot ? '#ffe600' : state.hitmarkerKill ? '#ff1744' : '#ffffff';
      ctx.lineWidth = state.hitmarkerKill ? 3.5 : 2.5;
      ctx.beginPath();
      ctx.moveTo(cx - sz, cy - sz); ctx.lineTo(cx - gap, cy - gap);
      ctx.moveTo(cx + sz, cy - sz); ctx.lineTo(cx + gap, cy - gap);
      ctx.moveTo(cx - sz, cy + sz); ctx.lineTo(cx - gap, cy + gap);
      ctx.moveTo(cx + sz, cy + sz); ctx.lineTo(cx + gap, cy + gap);
      ctx.stroke();

      if (state.hitmarkerHeadshot) {
        ctx.strokeStyle = '#ff1744';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, sz + 5, 0, Math.PI * 2);
        ctx.stroke();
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
    ctx.fillStyle = 'rgba(8, 11, 16, 0.72)';
    ctx.strokeStyle = state.uavActive ? 'rgba(0, 229, 255, 0.85)' : 'rgba(130, 165, 190, 0.32)';
    ctx.lineWidth = state.uavActive ? 2 : 1.2;
    ctx.beginPath();
    ctx.roundRect(x0, y0, size, size, 6);
    ctx.fill();
    ctx.stroke();

    const toMapX = (wx) => x0 + (wx + MAP_CONFIG.halfSize) * scale;
    const toMapY = (wz) => y0 + (wz + MAP_CONFIG.halfSize) * scale;

    // Draw arena walls & ramps
    ctx.fillStyle = 'rgba(100, 150, 220, 0.32)';
    for (const b of MAP_CONFIG.boxes) {
      if (b.y0 > 2.5) continue; // skip overhead arches
      ctx.fillRect(
        toMapX(b.x - b.w * 0.5),
        toMapY(b.z - b.d * 0.5),
        Math.max(2, b.w * scale),
        Math.max(2, b.d * scale)
      );
    }
    ctx.fillStyle = 'rgba(0, 240, 200, 0.38)';
    for (const r of MAP_CONFIG.ramps) {
      ctx.fillRect(toMapX(r.x0), toMapY(r.z0), (r.x1 - r.x0) * scale, (r.z1 - r.z0) * scale);
    }

    // Armory Kiosk gold marker
    const ak = MAP_CONFIG.armoryKiosk;
    ctx.fillStyle = '#ffb300';
    ctx.beginPath();
    ctx.arc(toMapX(ak.x), toMapY(ak.z), 4.0, 0, Math.PI * 2);
    ctx.fill();

    // Glowing MAX AMMO drops on radar
    if (state.pickups) {
      for (const pk of state.pickups) {
        const mx = toMapX(pk.x);
        const my = toMapY(pk.z);
        const pr = 4.2 + Math.sin(this.time * 8) * 1.1;
        ctx.fillStyle = '#ffe082';
        ctx.beginPath();
        ctx.moveTo(mx, my - pr);
        ctx.lineTo(mx + pr, my);
        ctx.lineTo(mx, my + pr);
        ctx.lineTo(mx - pr, my);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Aliens & small bugs on radar (always visible nearby or everywhere during UAV!)
    for (const a of state.aliens) {
      if (a.hp <= 0) continue;
      const dist = Math.hypot(a.x - state.player.x, a.z - state.player.z);
      if (!state.uavActive && dist > 24 && !a.boss) continue;
      const mx = toMapX(a.x);
      const my = toMapY(a.z);
      if (a.flying) {
        // Electric cyan diamond blip for airborne Plasma Wasps!
        ctx.fillStyle = '#00f5ff';
        ctx.beginPath();
        ctx.moveTo(mx, my - 3.6);
        ctx.lineTo(mx + 3.6, my);
        ctx.lineTo(mx, my + 3.6);
        ctx.lineTo(mx - 3.6, my);
        ctx.closePath();
        ctx.fill();
      } else if (a.crawler) {
        // Vivid acid-lime blip for ground crawling Xeno-Mites!
        ctx.fillStyle = '#76ff03';
        ctx.beginPath();
        ctx.arc(mx, my, 2.3, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = a.boss ? '#ffe600' : '#ff2a6d';
        ctx.beginPath();
        ctx.arc(mx, my, a.boss ? 4.8 : 3.0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Teammates / remote players
    for (const rp of state.remotePlayers) {
      if (!rp.alive) continue;
      ctx.fillStyle = rp.team === 'alien' ? '#ff2a9d' : '#00f5ff';
      ctx.beginPath();
      ctx.arc(toMapX(rp.x), toMapY(rp.z), 3.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Local player arrow & vision cone
    const px = toMapX(state.player.x);
    const py = toMapY(state.player.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-state.camera.yaw);
    ctx.fillStyle = 'rgba(0, 245, 255, 0.22)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-14, -22);
    ctx.lineTo(14, -22);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4.5, 5);
    ctx.lineTo(-4.5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // UAV sweep scanline animation
    if (state.uavActive) {
      const scanY = y0 + ((this.time * 75) % size);
      ctx.strokeStyle = 'rgba(0, 245, 255, 0.65)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x0, scanY); ctx.lineTo(x0 + size, scanY);
      ctx.stroke();
    }

    ctx.restore();
  }
}
