import { createServer } from 'vite';
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import React from 'react';
import { renderToString } from 'react-dom/server';

// Map Vite dev SSR image paths (e.g. /src/views/marketing/images/foo-480.webp?no-inline)
// to the real hashed production assets emitted in dist/assets/.
async function buildAssetUrlMap() {
  const files = await readdir('dist/assets');
  const map = new Map();
  for (const file of files) {
    const match = /^(.+)-[A-Za-z0-9_-]{8}(\.[a-z0-9]+)$/i.exec(file);
    if (match) {
      map.set(`${match[1]}${match[2]}`, `/assets/${file}`);
    }
  }
  return map;
}

function rewriteDevImagePaths(html, assetMap) {
  return html.replace(/\/src\/views\/marketing\/images\/([A-Za-z0-9._-]+)(?:\?[^"'\s,]*)?/g, (full, fileName) => {
    return assetMap.get(fileName) ?? full;
  });
}

const server = await createServer({ mode: process.argv[2] || 'production', server: { middlewareMode: true }, appType: 'custom' });
try {
  const { MarketingSite } = await server.ssrLoadModule('/src/views/marketing/MarketingSite.tsx');
  const { SEO_PAGES, renderHead, SITE_URL } = await server.ssrLoadModule('/src/views/marketing/seo.ts');
  const { MotionConfig } = await server.ssrLoadModule('motion/react');
  const template = await readFile('dist/index.html', 'utf8');
  const assetMap = await buildAssetUrlMap();
  // Tenant pages need the application shell without the marketing prerender.
  await writeFile('dist/tenant-shell.html', template);
  for (const [page, meta] of Object.entries(SEO_PAGES)) {
    const rawMarkup = renderToString(React.createElement(MotionConfig, { reducedMotion: 'always' },
      React.createElement(MarketingSite, { page, pathname: meta.path, onNavigate() {} })));
    const markup = rewriteDevImagePaths(rawMarkup, assetMap);
    const html = template.replace(/<title>[\s\S]*?<\/title>/, '').replace(
      /<meta\s+(?:name="description"|property="og:[^"]+"|name="twitter:[^"]+")[^>]*>/g, '')
      .replace('</head>', renderHead(meta) + '</head>')
      .replace('<div id="root"></div>', '<div id="root">' + markup + '</div>');
    const dir = join('dist', meta.path === '/' ? '' : meta.path.slice(1));
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'index.html'), html);
  }
  const lastmod = new Date().toISOString().slice(0, 10);
  const priorityFor = (path) => {
    if (path === '/') return '1.0';
    if (path === '/restaurant-software-tamil-nadu' || path === '/qr-ordering-software-india' || path === '/pricing' || path === '/features') return '0.9';
    if (path === '/privacy') return '0.4';
    return '0.8';
  };
  await writeFile('dist/sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    Object.values(SEO_PAGES).map(p =>
      '  <url><loc>' + SITE_URL + (p.path === '/' ? '/' : p.path) + '</loc><lastmod>' + lastmod + '</lastmod><priority>' + priorityFor(p.path) + '</priority></url>'
    ).join('\n') + '\n</urlset>\n');
} finally { await server.close(); }
