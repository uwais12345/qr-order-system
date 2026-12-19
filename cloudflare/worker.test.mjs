import assert from 'node:assert/strict';
import test from 'node:test';
import worker from './worker.mjs';

const env = {
  PREFLIGHT_HOST: 'buffetqr-frontend.example.workers.dev',
  ASSETS: { fetch: async () => new Response('asset') },
};
const request = (url, method = 'GET') => worker.fetch(new Request(url, { method }), env);

test('preflight permits only the configured workers.dev hostname', async () => {
  assert.equal((await request('https://buffetqr-frontend.example.workers.dev/')).status, 200);
  assert.equal((await request('https://other.example.workers.dev/')).status, 404);
  assert.equal((await request('https://buffetqr-frontend.example.workers.dev.evil.test/')).status, 404);
});

test('tenant and reserved hosts remain restricted', async () => {
  assert.equal((await request('https://cafe.buffetqr.in/table/T01')).status, 200);
  assert.equal((await request('https://cafe.buffetqr.in/super-admin')).status, 404);
  assert.equal((await request('https://api.buffetqr.in/')).status, 404);
  assert.equal((await request('https://a.b.buffetqr.in/')).status, 404);
  assert.equal((await request('https://buffetqr.in/', 'POST')).status, 405);
});
