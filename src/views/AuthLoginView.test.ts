import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getInitialLoginCredentials } from './AuthLoginView';

test('getInitialLoginCredentials omits demo credentials when backendMode is true and preserves them offline', () => {
  assert.deepEqual(getInitialLoginCredentials('super-admin', true), {
    email: '',
    password: '',
  });
  assert.deepEqual(getInitialLoginCredentials('restaurant-owner', true), {
    email: '',
    password: '',
  });

  assert.deepEqual(getInitialLoginCredentials('super-admin', false), {
    email: 'admin@serveqr.io',
    password: 'serveqr2026',
  });
  assert.deepEqual(getInitialLoginCredentials('restaurant-owner', false), {
    email: 'testing@mydeen.com',
    password: 'mydeen123',
  });
});

test('AuthLoginView gates quick-fill workspace buttons behind !backendMode', () => {
  const source = fs.readFileSync(
    path.resolve(process.cwd(), 'src', 'views', 'AuthLoginView.tsx'),
    'utf8'
  );
  assert.ok(source.includes('{!isSuperAdmin && !backendMode && ('));
  assert.equal(source.includes('kitchen@abcrestaurant.in'), false);
});
