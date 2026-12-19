import assert from 'node:assert/strict';
import test from 'node:test';
import worker from './worker.mjs';

const env = {
  PREFLIGHT_HOST: 'buffetqr.example.workers.dev',
  ASSETS: { fetch: async () => new Response('asset') },
};
const request = (url, method = 'GET', config = env) => worker.fetch(new Request(url, { method }), config);

test('only approved marketing and exact configured preflight hosts are served', async () => {
  for (const host of ['buffetqr.in', 'buffetqr.example.workers.dev']) {
    assert.equal((await request('https://' + host + '/')).status, 200, host);
  }
  for (const host of ['app.buffetqr.in', 'api.buffetqr.in', 'cafe.buffetqr.in',
    'a.b.buffetqr.in', 'other.example.workers.dev', 'buffetqr.other.workers.dev',
    'buffetqr.example.workers.dev.evil.test', 'evil.test']) {
    assert.equal((await request('https://' + host + '/')).status, 404, host);
  }
});

test('canonical redirects and preview indexing', async () => {
  const redirect = await request('https://www.buffetqr.in/features/');
  assert.equal(redirect.status, 301);
  assert.equal(redirect.headers.get('location'), 'https://buffetqr.in/features');
  assert.equal((await request('https://buffetqr.example.workers.dev/')).headers.get('X-Robots-Tag'), 'noindex, nofollow');
  assert.equal((await request('https://buffetqr.in/missing')).status, 404);
});

test('missing or malformed preflight configuration fails closed', async () => {
  for (const host of ['', 'other.example.workers.dev', 'https://buffetqr.example.workers.dev', 'buffetqr.example.workers.dev.evil.test']) {
    assert.equal((await request('https://buffetqr.example.workers.dev/', 'GET', { ...env, PREFLIGHT_HOST: host })).status, 404);
  }
});

test('marketing deployment rejects application routes and write methods', async () => {
  for (const path of ['/api/v1', '/restaurant/login', '/super-admin', '/login', '/activate-account',
    '/subscription', '/menu/cafe', '/table/T01', '/billing']) {
    assert.equal((await request('https://buffetqr.in' + path)).status, 404, path);
  }
  assert.equal((await request('https://buffetqr.in/contact?type=demo')).status, 200);
  assert.equal((await request('https://buffetqr.in/assets/test.js', 'HEAD')).status, 200);
  assert.equal((await request('https://buffetqr.in/', 'POST')).status, 405);
});
