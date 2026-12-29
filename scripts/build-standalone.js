// Bundles the modular XENOBREAK FPS client + shared protocol into:
// 1) dist/xenobreak-standalone.html (zero-dependency single-file HTML)
// 2) docs/ (GitHub Pages iPhone Home Screen PWA deployment with manifest, SW, and PNG icons)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function stripModuleSyntax(code) {
  return code
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^\s*export\s+(?=(const|let|var|function|class)\b)/gm, '');
}

export function buildStandaloneHtml() {
  const html = fs.readFileSync(path.join(ROOT, 'client/index.html'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'client/styles.css'), 'utf8');

  const jsFiles = [
    'shared/protocol.js',
    'client/audio.js',
    'client/textures.js',
    'client/engine.js',
    'client/lore.js',
    'client/network.js',
    'client/main.js',
  ];

  const combinedJs = jsFiles
    .map((rel) => {
      const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      return `// ===== ${rel} =====\n` + stripModuleSyntax(raw);
    })
    .join('\n\n');

  let out = html
    .replace('<link rel="stylesheet" href="./styles.css" />', () => `<style>\n${css}\n</style>`)
    .replace(
      '<script type="module" src="./main.js"></script>',
      () => `<script>\n(function(){\n'use strict';\n${combinedJs}\n})();\n</script>`
    );

  // Ensure default WebSocket URL in standalone / GitHub Pages points cleanly to localhost:8080 if on github.io/file
  out = out.replace(
    'return `${proto}//${window.location.host}`;',
    "if (!window.location.host || window.location.protocol === 'file:' || window.location.host.endsWith('github.io')) return 'ws://localhost:8080';\n    return `${proto}//${window.location.host}`;"
  );

  // 1) Write single-file standalone bundle to dist/
  const distDir = path.join(ROOT, 'dist');
  fs.mkdirSync(distDir, { recursive: true });
  const outPath = path.join(distDir, 'xenobreak-standalone.html');
  fs.writeFileSync(outPath, out, 'utf8');

  // 2) Write GitHub Pages PWA bundle to docs/ with auto-hashed Service Worker cache version
  const docsDir = path.join(ROOT, 'docs');
  const docsIconsDir = path.join(docsDir, 'icons');
  fs.mkdirSync(docsIconsDir, { recursive: true });
  fs.writeFileSync(path.join(docsDir, 'index.html'), out, 'utf8');
  fs.writeFileSync(path.join(docsDir, '.nojekyll'), '', 'utf8');
  fs.copyFileSync(path.join(ROOT, 'client/manifest.json'), path.join(docsDir, 'manifest.json'));

  const buildHash = crypto.createHash('sha256').update(out).digest('hex').slice(0, 10);
  const swRaw = fs.readFileSync(path.join(ROOT, 'client/sw.js'), 'utf8');
  const swStamped = swRaw.replace(
    /const CACHE_NAME = ['"][^'"]+['"];/,
    `const CACHE_NAME = 'stolen-world-pwa-${buildHash}';`
  );
  fs.writeFileSync(path.join(docsDir, 'sw.js'), swStamped, 'utf8');

  for (const sz of [180, 192, 512]) {
    const src = path.join(ROOT, `client/icons/icon-${sz}.png`);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(docsIconsDir, `icon-${sz}.png`));
    }
  }

  // Copy 6-part storyline artworks and enemy/boss log portraits to docs/art/ and dist/art/
  const srcArtDir = path.join(ROOT, 'client/art');
  if (fs.existsSync(srcArtDir)) {
    const docsArtDir = path.join(docsDir, 'art');
    const distArtDir = path.join(distDir, 'art');
    fs.mkdirSync(docsArtDir, { recursive: true });
    fs.mkdirSync(distArtDir, { recursive: true });
    for (const file of fs.readdirSync(srcArtDir)) {
      if (/\.(jpg|jpeg|png|webp)$/i.test(file)) {
        fs.copyFileSync(path.join(srcArtDir, file), path.join(docsArtDir, file));
        fs.copyFileSync(path.join(srcArtDir, file), path.join(distArtDir, file));
      }
    }
  }

  return { outPath, docsDir, html: out, buildHash };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const { outPath, docsDir, html } = buildStandaloneHtml();
  console.log(`Built standalone bundle: ${outPath} (${(html.length / 1024).toFixed(1)} KB)`);
  console.log(`Built GitHub Pages PWA:  ${docsDir}/index.html + manifest.json + sw.js + PNG icons`);
}
