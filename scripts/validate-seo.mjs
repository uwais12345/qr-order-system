import assert from 'node:assert/strict';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {join} from 'node:path';
const paths = ['/', '/features', '/how-it-works', '/pricing', '/about', '/contact', '/privacy', '/qr-ordering-software-india', '/restaurant-software-tamil-nadu', '/restaurant-software-tirunelveli', '/hotel-restaurant-qr-ordering', '/cinema-food-ordering'];
const sitemap = readFileSync('dist/sitemap.xml','utf8');
const robots = readFileSync('dist/robots.txt','utf8');
const tour = readFileSync('dist/tour.mp4');
assert.ok(tour.length > 12 && tour.subarray(4, 8).toString() === 'ftyp', 'Product tour MP4 is included in the build');
const titles = new Set();
const descriptions = new Set();
assert.match(robots,/Sitemap: https:\/\/buffetqr\.in\/sitemap\.xml/);
// Google applies robots rules by path prefix, with $ matching the end of a URL.
const rules = [...robots.matchAll(/^(Allow|Disallow):\s*(\S+)\s*$/gm)].map(([, action, pattern]) => {
  const anchored = pattern.endsWith('$');
  const prefix = anchored ? pattern.slice(0, -1) : pattern;
  return {action, prefix, anchored};
});
function isCrawlAllowed(path) {
  const matches = rules.filter(({prefix, anchored}) => anchored ? path === prefix : path.startsWith(prefix));
  matches.sort((a, b) => b.prefix.length - a.prefix.length || (a.action === 'Allow' ? -1 : 1));
  return matches.length === 0 || matches[0].action === 'Allow';
}
for (const path of paths) assert.ok(isCrawlAllowed(path), 'Public page blocked in robots.txt: ' + path);
for (const path of ['/restaurant', '/restaurant/login', '/restaurant/dashboard']) {
  assert.equal(isCrawlAllowed(path), false, 'Restaurant workspace should remain disallowed: ' + path);
}
for (const path of paths) {
  const html = readFileSync(join('dist', path.slice(1), 'index.html'),'utf8');
  assert.ok(html.includes('rel="canonical" href="https://buffetqr.in' + path + '"'), path);
  assert.equal((html.match(/<h1(?:\s|>)/g) || []).length, 1, path);
  assert.match(html, /property="og:image"/);
  const title = html.match(/<title>(.*?)<\/title>/)?.[1];
  const description = html.match(/<meta name="description" content="([^"]+)"/)?.[1];
  assert.ok(title && !titles.has(title), 'Unique title for ' + path);
  assert.ok(description && !descriptions.has(description), 'Unique description for ' + path);
  titles.add(title); descriptions.add(description);
  assert.doesNotMatch(html, /<meta name="robots" content="noindex/);
  assert.doesNotMatch(html, /\/src\/views\/marketing\/images\//, 'Unbundled dev image path leaked into ' + path);
  assert.doesNotMatch(html, /\?no-inline\b/, 'Vite ?no-inline query leaked into ' + path);
  if (paths.indexOf(path) >= 7) {
    assert.match(html, /BreadcrumbList/);
    assert.ok(html.includes('href="/pricing"'), 'Useful internal links for ' + path);
    assert.ok(html.includes('<h2>'), 'Rendered page content for ' + path);
  }
  assert.ok(sitemap.includes('<loc>https://buffetqr.in' + path + '</loc>'));
}
assert.equal((sitemap.match(/<loc>/g) || []).length, paths.length);
function walk(dir) { return readdirSync(dir).flatMap(n => { const p=join(dir,n); return statSync(p).isDirectory() ? walk(p) : [p]; }); }
const patterns = [/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g, /\bAKIA[0-9A-Z]{16}\b/g, /\bsk_live_[A-Za-z0-9]{16,}\b/g, /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g];
const findings = [];
for (const file of walk('dist').filter(p => /\.(?:html|js|css|json|xml|txt|svg|map)$/.test(p))) {
 const content=readFileSync(file,'utf8');
 if(patterns.some(p => { p.lastIndex=0; return p.test(content); })) findings.push(file);
}
console.log('Validated', paths.length, 'public pages; secret-pattern matching files:', findings.length);
assert.deepEqual(findings, []);
