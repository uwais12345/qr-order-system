import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getInitialLoginCredentials } from './AuthLoginView';

test('getInitialLoginCredentials always returns empty credentials without hardcoded defaults', () => {
  assert.deepEqual(getInitialLoginCredentials('super-admin', true), {
    email: '',
    password: '',
  });
  assert.deepEqual(getInitialLoginCredentials('restaurant-owner', true), {
    email: '',
    password: '',
  });
  assert.deepEqual(getInitialLoginCredentials('super-admin', false), {
    email: '',
    password: '',
  });
  assert.deepEqual(getInitialLoginCredentials('restaurant-owner', false), {
    email: '',
    password: '',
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
