#!/usr/bin/env node

import { createServer } from 'http';
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync, readdirSync, watch } from 'fs';
import { join, resolve, extname, dirname, basename } from 'path';

const ROOT = resolve(import.meta.dirname, '..');

const MIME_TYPES = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

const command = process.argv[2];

if (command === 'dev') {
  startDevServer(process.argv[3]);
} else if (command === 'build') {
  buildPresentation();
} else if (command === 'new') {
  scaffoldPresentation();
} else if (command === 'catalog') {
  startDevServer(null, 'catalog.html');
} else if (command === 'pdf') {
  exportPdf(process.argv[3], process.argv[4]);
} else {
  console.log(`
cf-slides — CreateFuture Slide Generator

Commands:
  dev [path]   Start dev server (optionally serve a specific presentation)
  build        Bundle presentation into a single HTML file
  new <name>   Scaffold a new presentation from template
  catalog      Preview all available slide layouts
  pdf <path>   Export presentation to PDF (requires puppeteer)

Usage:
  npx cf-slides dev                          # serve root index.html
  npx cf-slides dev presentations/my-talk    # serve a specific deck
  npx cf-slides build
  npx cf-slides new my-presentation
  npx cf-slides catalog
  npx cf-slides pdf presentations/my-talk    # → presentations/my-talk/slides.pdf
  npx cf-slides pdf presentations/my-talk out.pdf
  `);
}

async function startDevServer(presentationPath, entryFile) {
  const port = parseInt(process.env.PORT || '8080', 10);

  // Resolve the entry HTML file
  let defaultEntry = '/index.html';
  if (entryFile) {
    defaultEntry = '/' + entryFile;
  } else if (presentationPath) {
    defaultEntry = '/' + presentationPath.replace(/\/$/, '') + '/index.html';
  }

  const server = createServer((req, res) => {
    let filePath = req.url === '/' ? defaultEntry : req.url;

    if (filePath.includes('?')) {
      filePath = filePath.split('?')[0];
    }

    const fullPath = join(ROOT, filePath);

    if (!existsSync(fullPath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }

    const ext = extname(fullPath);
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    try {
      let content = readFileSync(fullPath);

      if (ext === '.html') {
        const livereloadScript = `
<script>
  (function() {
    const ws = new WebSocket('ws://localhost:${port + 1}');
    ws.onmessage = function(e) {
      if (e.data === 'reload') window.location.reload();
    };
    ws.onclose = function() {
      setTimeout(function() { window.location.reload(); }, 1000);
    };
  })();
</script>`;
        content = content.toString().replace('</body>', livereloadScript + '\n</body>');
      }

      res.writeHead(200, { 'Content-Type': contentType });
      res.end(content);
    } catch {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Internal server error');
    }
  });

  server.listen(port, () => {
    console.log(`\n  cf-slides dev server`);
    console.log(`  Local: http://localhost:${port}\n`);
  });

  let wsClients = [];
  try {
    const { WebSocketServer } = await import('ws');
    const wss = new WebSocketServer({ port: port + 1 });
    wss.on('connection', (ws) => {
      wsClients.push(ws);
      ws.on('close', () => {
        wsClients = wsClients.filter((c) => c !== ws);
      });
    });

    const watchDirs = ['src', 'examples', 'assets', 'presentations', 'snippets'];
    for (const dir of watchDirs) {
      const watchPath = join(ROOT, dir);
      if (existsSync(watchPath)) {
        watch(watchPath, { recursive: true }, () => {
          for (const client of wsClients) {
            try { client.send('reload'); } catch {}
          }
        });
      }
    }

    for (const htmlFile of ['index.html', 'catalog.html']) {
      const htmlPath = join(ROOT, htmlFile);
      if (existsSync(htmlPath)) {
        watch(htmlPath, () => {
          for (const client of wsClients) {
            try { client.send('reload'); } catch {}
          }
        });
      }
    }

    console.log(`  Live reload: enabled`);
    console.log(`  Serving: ${defaultEntry}\n`);
  } catch {
    console.log('  Live reload: disabled (install ws for live reload)\n');
  }
}

function buildPresentation() {
  const entry = process.argv[3] || 'index.html';
  const outDir = process.argv[4] || 'dist';

  if (!existsSync(join(ROOT, entry))) {
    console.error(`Error: ${entry} not found`);
    process.exit(1);
  }

  const entryDir = dirname(join(ROOT, entry));
  let html = readFileSync(join(ROOT, entry), 'utf-8');

  // --- 1. Inline all CSS ---
  const cssFiles = [
    'src/themes/tokens.css',
    'src/themes/light.css',
    'src/themes/base.css',
    'src/layouts/layouts.css',
    'src/elements/elements.css',
    'src/animations/animations.css',
  ];

  let bundledCss = '';
  for (const file of cssFiles) {
    const filePath = join(ROOT, file);
    if (existsSync(filePath)) {
      let content = readFileSync(filePath, 'utf-8');
      // Strip local @import (./file) but keep @import url('https://...') for Google Fonts
      content = content.replace(/@import\s+(?!url\s*\()[^;]+;/g, '');
      bundledCss += `/* ${file} */\n${content}\n`;
    }
  }

  // Inline reveal.css
  const revealCssPatterns = [
    /node_modules\/reveal\.js\/dist\/reveal\.css/,
    /node_modules\/reveal\.js\/plugin\/highlight\/monokai\.css/,
  ];
  for (const pattern of revealCssPatterns) {
    const linkRegex = new RegExp(`<link[^>]*href="[^"]*${pattern.source}"[^>]*/?>`, 'g');
    html = html.replace(linkRegex, (match) => {
      const hrefMatch = match.match(/href="([^"]+)"/);
      if (!hrefMatch) return match;
      const cssPath = resolve(entryDir, hrefMatch[1]);
      if (existsSync(cssPath)) {
        return `<style>\n/* ${basename(cssPath)} */\n${readFileSync(cssPath, 'utf-8')}\n</style>`;
      }
      return match;
    });
  }

  // Extract @import url('https://...') from bundled CSS → <link> tags in <head>
  // CSS @import MUST be at the top of a stylesheet; buried inside <style> blocks they're ignored
  const fontImports = [];
  bundledCss = bundledCss.replace(/@import\s+url\(\s*['"]?(https?:\/\/[^'")]+)['"]?\s*\)\s*;?/g, (match, url) => {
    fontImports.push(url);
    return '';
  });

  // Inline our design system CSS
  const cfCssRegex = /<link[^>]*href="[^"]*\/src\/index\.css"[^>]*\/?>/;
  const fontLinks = fontImports.map(url => `<link rel="stylesheet" href="${url}">`).join('\n  ');
  html = html.replace(cfCssRegex, `${fontLinks}\n  <style>\n${bundledCss}</style>`);

  // --- 2. Inline all JS ---
  const scriptRegex = /<script\s+src="([^"]+)">\s*<\/script>/g;
  html = html.replace(scriptRegex, (match, src) => {
    // Skip the config file — inline its content directly
    if (src.includes('cf-slides.config.js')) {
      const configPath = resolve(entryDir, src);
      if (existsSync(configPath)) {
        return `<script>\n${readFileSync(configPath, 'utf-8')}\n</script>`;
      }
      return match;
    }

    const jsPath = resolve(entryDir, src);
    if (existsSync(jsPath)) {
      return `<script>\n/* ${basename(jsPath)} */\n${readFileSync(jsPath, 'utf-8')}\n</script>`;
    }
    return match;
  });

  // --- 3. Copy images to output assets/ ---
  const outDirAbs = join(ROOT, outDir);
  const outAssetsDir = join(outDirAbs, 'assets');
  mkdirSync(outAssetsDir, { recursive: true });

  const copiedImages = new Map();

  const imgRegex = /(src|data-background-image)="([^"]+\.(png|jpg|jpeg|gif|svg|webp))"/gi;
  html = html.replace(imgRegex, (match, attr, imgSrc, ext) => {
    const imgPath = resolve(entryDir, imgSrc);
    if (!existsSync(imgPath)) return match;

    const imgName = basename(imgPath);
    let destName = imgName;

    // Handle name collisions
    if (copiedImages.has(imgName) && copiedImages.get(imgName) !== imgPath) {
      const stem = imgName.replace(/\.[^.]+$/, '');
      destName = `${stem}-${copiedImages.size}.${ext}`;
    }

    if (!copiedImages.has(destName)) {
      copyFileSync(imgPath, join(outAssetsDir, destName));
      copiedImages.set(destName, imgPath);
      copiedImages.set(imgName, imgPath);
    }

    return `${attr}="./assets/${destName}"`;
  });

  writeFileSync(join(outDirAbs, 'index.html'), html, 'utf-8');

  const imageCount = [...new Set(copiedImages.values())].length;
  console.log(`\n  Built: ${outDirAbs}/`);
  console.log(`  ├── index.html  (all CSS + JS inlined)`);
  console.log(`  └── assets/     (${imageCount} images)\n`);
  console.log(`  Move the entire ${outDir}/ folder anywhere — it's self-contained.`);
}

function scaffoldPresentation() {
  const name = process.argv[3] || 'my-presentation';
  const dir = join(ROOT, 'presentations', name);

  if (existsSync(dir)) {
    console.error(`Error: ${dir} already exists`);
    process.exit(1);
  }

  mkdirSync(dir, { recursive: true });
  mkdirSync(join(dir, 'assets'), { recursive: true });

  const title = name.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const date = new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  const template = readFileSync(join(ROOT, 'templates', 'default.html'), 'utf-8');
  const populated = template
    .replace('{{title}}', title)
    .replace(
      '{{slides}}',
      `
      <!-- Cover Slide (see snippets/cover.html for options) -->
      <section data-acid-bar
               data-background-image="../../assets/images/image11.png"
               data-background-size="cover"
               data-background-position="center">
        <div class="layout-cover">
          <p class="eyebrow">${date}</p>
          <h1>${title}</h1>
          <p class="author">Your Name</p>
          <img class="logo" src="../../assets/images/image3.png" alt="CreateFuture">
        </div>
      </section>

      <!-- Section Divider (see snippets/section-divider.html) -->
      <section data-background-image="../../assets/images/image7.png"
               data-background-size="cover"
               data-background-position="center">
        <div class="layout-section">
          <h2>Section Title</h2>
          <p>Add your section description</p>
        </div>
      </section>

      <!-- Content Slide (see snippets/ for all layout options) -->
      <section data-background-color="#0A0019">
        <h2>Your Content</h2>
        <p>Start adding slides. Browse snippets/ for all available layouts:</p>
        <ul>
          <li>two-col, three-col — column grids</li>
          <li>numbered-cols — numbered column cards</li>
          <li>split-image — text + image split</li>
          <li>image-cards — card grid with images</li>
          <li>quote, comparison, table — specialty layouts</li>
        </ul>
        <div class="slide-footer">
          <img src="../../assets/images/image3.png" alt="CreateFuture">
        </div>
      </section>

      <!-- End Slide (see snippets/end.html) -->
      <section data-acid-bar
               data-background-image="../../assets/images/image7.png"
               data-background-size="cover"
               data-background-position="center">
        <div class="layout-end">
          <h2>Thank you</h2>
          <img class="logo" src="../../assets/images/image18.png" alt="CreateFuture">
        </div>
      </section>
    `
    )
    .replace(/\.\/node_modules/g, '../../node_modules')
    .replace(/\.\/src/g, '../../src')
    .replace(/\.\/cf-slides\.config\.js/g, '../../cf-slides.config.js');

  writeFileSync(join(dir, 'index.html'), populated, 'utf-8');
  console.log(`\n  Created: presentations/${name}/`);
  console.log(`  ├── index.html`);
  console.log(`  └── assets/          (put your images here)\n`);
  console.log(`  To preview:`);
  console.log(`    npx cf-slides dev presentations/${name}\n`);
  console.log(`  Browse snippets/ for all available slide layouts.`);
}

async function exportPdf(presentationPath, outFile) {
  if (!presentationPath) {
    console.error('Error: presentation path required\n  npx cf-slides pdf presentations/my-talk');
    process.exit(1);
  }

  const cleanPath = presentationPath.replace(/\/$/, '');
  const entryAbs = join(ROOT, cleanPath, 'index.html');
  if (!existsSync(entryAbs)) {
    console.error(`Error: ${cleanPath}/index.html not found`);
    process.exit(1);
  }

  let puppeteer;
  try {
    puppeteer = (await import('puppeteer')).default;
  } catch {
    console.error(`
Error: puppeteer is not installed.

Install it as a dev dependency:
  npm install --save-dev puppeteer
`);
    process.exit(1);
  }

  const outPath = resolve(ROOT, outFile || join(cleanPath, 'slides.pdf'));
  mkdirSync(dirname(outPath), { recursive: true });

  const port = parseInt(process.env.PORT || '8090', 10);
  const server = createServer((req, res) => {
    let filePath = req.url === '/' ? `/${cleanPath}/index.html` : req.url;
    if (filePath.includes('?')) filePath = filePath.split('?')[0];
    const fullPath = join(ROOT, filePath);
    if (!existsSync(fullPath)) {
      res.writeHead(404); res.end('Not found'); return;
    }
    const ext = extname(fullPath);
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(readFileSync(fullPath));
  });
  await new Promise((r) => server.listen(port, r));

  console.log(`\n  Exporting ${cleanPath} → ${outPath}`);

  const browser = await puppeteer.launch({ headless: 'new' });
  try {
    const page = await browser.newPage();
    const url = `http://localhost:${port}/${cleanPath}/index.html?print-pdf`;
    await page.goto(url, { waitUntil: 'networkidle0' });
    // Reveal needs a tick to lay out print-pdf mode
    await new Promise((r) => setTimeout(r, 1500));
    await page.pdf({
      path: outPath,
      width: '1920px',
      height: '1080px',
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: 0, right: 0, bottom: 0, left: 0 },
    });
    console.log(`  Done: ${outPath}\n`);
  } finally {
    await browser.close();
    server.close();
  }
}
