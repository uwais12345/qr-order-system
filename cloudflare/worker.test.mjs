import assert from 'node:assert/strict';
import test from 'node:test';
import worker from './worker.mjs';

const env = {
  PREFLIGHT_HOST: 'buffetqr.example.workers.dev',
  ASSETS: { fetch: async () => new Response('asset') },
};
const request = (url, method = 'GET', config = env) => worker.fetch(new Request(url, { method }), config);

test('precache HTML is served without redirects and stays off tenant hosts', async () => {
  const assets = { fetch: async req => new Response(new URL(req.url).pathname) };
  for (const [path, assetPath] of [['/offline.html', '/offline'], ['/index.html', '/']]) {
    const response = await request('https://buffetqr.in' + path, 'GET', { ...env, ASSETS: assets });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), assetPath);
    const tenant = await request('https://xyz-hotel.buffetqr.in' + path, 'GET', { ...env, FULL_APP_ENABLED: 'true' });
    assert.equal(tenant.status, 404);
  }
  assert.equal((await request('https://buffetqr.in/offline')).status, 200);
  assert.equal((await request('https://xyz-hotel.buffetqr.in/offline', 'GET', { ...env, FULL_APP_ENABLED: 'true' })).status, 404);
});

test('product tour serves byte ranges and HEAD requests without allowing arbitrary media paths', async () => {
  let forwarded;
  const assets = { fetch: async req => {
    forwarded = req;
    return new Response(req.method === 'HEAD' ? null : 'video bytes', { status: req.headers.has('Range') ? 206 : 200, headers: { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Range': 'bytes 0-10/100' } });
  } };
  const req = new Request('https://buffetqr.in/tour.mp4?v=workflow-1', { headers: { Range: 'bytes=0-10' } });
  const response = await worker.fetch(req, { ...env, ASSETS: assets });
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('Content-Type'), 'video/mp4');
  assert.equal(response.headers.get('Content-Range'), 'bytes 0-10/100');
  assert.equal(forwarded.headers.get('Range'), 'bytes=0-10');
  assert.equal(new URL(forwarded.url).search, '?v=workflow-1');
  const head = await worker.fetch(new Request('https://buffetqr.in/tour.mp4', { method: 'HEAD' }), { ...env, ASSETS: assets });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal((await request('https://buffetqr.in/other-video.mp4')).status, 404);
  assert.equal((await request('https://buffetqr.in/tour.mp4', 'POST')).status, 405);
});

test('regional and industry guides are public and keep canonical redirects', async () => {
  for (const path of ['/qr-ordering-software-india', '/restaurant-software-tamil-nadu', '/restaurant-software-tirunelveli', '/hotel-restaurant-qr-ordering', '/cinema-food-ordering']) {
    assert.equal((await request('https://buffetqr.in' + path)).status, 200);
    const response = await request('https://www.buffetqr.in' + path + '/');
    assert.equal(response.status, 301);
    assert.equal(response.headers.get('location'), 'https://buffetqr.in' + path);
    assert.equal((await request('https://buffetqr.example.workers.dev' + path)).headers.get('X-Robots-Tag'), 'noindex, nofollow');
    assert.equal((await request('https://buffetqr.in' + path, 'POST')).status, 405);
  }
});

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


test('application routes require explicit release opt-in', async () => {
  for (const path of ['/login', '/restaurant/login', '/restaurant/dashboard', '/super-admin/dashboard', '/book-demo', '/activate-account', '/subscription']) {
    assert.equal((await request('https://buffetqr.in' + path)).status, 404, path);
    assert.equal((await request('https://buffetqr.in' + path, 'GET', { ...env, FULL_APP_ENABLED: 'true' })).status, 200, path);
    assert.equal((await request('https://buffetqr.in' + path, 'GET', { ...env, FULL_APP_ENABLED: 'true' })).headers.get('X-Robots-Tag'), 'noindex, nofollow');
  }
});
test('application opt-in does not enable other hosts, methods or arbitrary paths', async () => {
  const config = { ...env, FULL_APP_ENABLED: 'true' };
  for (const url of ['https://evil.test/login', 'https://cafe.buffetqr.in/login', 'https://buffetqr.example.workers.dev/login', 'https://buffetqr.in/api/v1/private', 'https://buffetqr.in/missing']) {
    assert.equal((await request(url, 'GET', config)).status, 404, url);
  }
  assert.equal((await request('https://buffetqr.in/login', 'POST', config)).status, 405);
});

test('XYZ Hotel pilot serves only customer routes and assets when enabled', async () => {
  const config = { ...env, FULL_APP_ENABLED: 'true' };
  for (const host of ['xyzhotel.buffetqr.in', 'xyz-hotel.buffetqr.in']) {
    assert.equal((await request(`https://${host}/menu`)).status, 404);
    for (const path of ['/', '/menu', '/table/T01?token=test', '/assets/app.js']) {
      const response = await request(`https://${host}${path}`, 'GET', config);
      assert.equal(response.status, 200, `${host}${path}`);
      assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, nofollow');
    }
    for (const path of ['/super-admin', '/restaurant/login', '/login', '/billing', '/index.html', '/sitemap.xml', '/table/T01/extra']) {
      assert.equal((await request(`https://${host}${path}`, 'GET', config)).status, 404, `${host}${path}`);
    }
    assert.equal((await request(`https://${host}/table/T01`, 'HEAD', config)).status, 200);
    assert.equal((await request(`https://${host}/table/T01`, 'POST', config)).status, 405);
  }
  assert.equal((await request('https://otherhotel.buffetqr.in/menu', 'GET', config)).status, 404);
  assert.equal((await request('https://buffetqr.in/table/T01', 'GET', config)).status, 404);
});

test('XYZ Hotel pilot loads the app shell without forwarding signed QR tokens to assets', async () => {
  const req = new Request('https://xyz-hotel.buffetqr.in/table/T01?token=signed-test-token&branch=test');
  let forwarded;
  const response = await worker.fetch(req, { ...env, FULL_APP_ENABLED: 'true', ASSETS: { fetch: async (request) => {
    forwarded = request;
    return new Response('asset');
  } } });
  assert.equal(response.status, 200);
  assert.equal(new URL(forwarded.url).pathname, '/tenant-shell');
  assert.equal(new URL(forwarded.url).search, '');
  assert.equal(new URL(req.url).search, '?token=signed-test-token&branch=test');
});
