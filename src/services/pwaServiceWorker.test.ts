import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isServeQRServiceWorkerRegistration,
  registerServeQRServiceWorker,
  unregisterServeQRServiceWorkers,
  type PwaServiceWorker,
  type PwaServiceWorkerRegistration,
} from './pwaServiceWorker';

function registration(
  scriptURL: string,
  scope = 'https://serveqr.test/'
): PwaServiceWorkerRegistration {
  const worker: PwaServiceWorker = {
    scriptURL,
    state: 'activated',
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    postMessage: () => undefined,
  };
  return {
    scope,
    active: worker,
    waiting: null,
    installing: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    update: async () => undefined,
    unregister: async () => true,
  };
}

test('ServeQR registration is limited to the root-scoped /sw.js worker', () => {
  assert.equal(
    isServeQRServiceWorkerRegistration(
      registration('https://serveqr.test/sw.js'),
      'https://serveqr.test'
    ),
    true
  );
  assert.equal(
    isServeQRServiceWorkerRegistration(
      registration('https://serveqr.test/other-worker.js'),
      'https://serveqr.test'
    ),
    false
  );
  assert.equal(
    isServeQRServiceWorkerRegistration(
      registration('https://other.test/sw.js'),
      'https://serveqr.test'
    ),
    false
  );
  assert.equal(
    isServeQRServiceWorkerRegistration(
      registration('https://serveqr.test/sw.js', 'https://serveqr.test/customer/'),
      'https://serveqr.test'
    ),
    false
  );
});

test('registration helper registers the single root-scoped ServeQR worker', async () => {
  let scriptURL = '';
  let scope = '';
  const expected = registration('https://serveqr.test/sw.js');
  const actual = await registerServeQRServiceWorker({
    register: async (script, options) => {
      scriptURL = script;
      scope = options?.scope ?? '';
      return expected;
    },
  });

  assert.equal(scriptURL, '/sw.js');
  assert.equal(scope, '/');
  assert.equal(actual, expected);
});

test('development cleanup leaves unrelated service workers registered', async () => {
  const removed: string[] = [];
  const serveQr = registration('https://serveqr.test/sw.js');
  serveQr.unregister = async () => {
    removed.push('serveqr');
    return true;
  };
  const unrelated = registration('https://serveqr.test/other-worker.js');
  unrelated.unregister = async () => {
    removed.push('other');
    return true;
  };

  await unregisterServeQRServiceWorkers(
    { getRegistrations: async () => [serveQr, unrelated] },
    'https://serveqr.test'
  );
  assert.deepEqual(removed, ['serveqr']);
});
