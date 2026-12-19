import assert from 'node:assert/strict';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {join} from 'node:path';
const paths = ['/', '/features', '/how-it-works', '/pricing', '/about', '/contact', '/privacy'];
const sitemap = readFileSync('dist/sitemap.xml','utf8');
const robots = readFileSync('dist/robots.txt','utf8');
assert.match(robots,/Sitemap: https:\/\/buffetqr\.in\/sitemap\.xml/);
for (const path of paths) {
  const html = readFileSync(join('dist', path.slice(1), 'index.html'),'utf8');
  assert.ok(html.includes('rel="canonical" href="https://buffetqr.in' + path + '"'), path);
  assert.equal((html.match(/<h1(?:\s|>)/g) || []).length, 1, path);
  assert.match(html, /property="og:image"/);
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
