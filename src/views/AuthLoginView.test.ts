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

test('AuthLoginView renders inline forgot/reset password flow without a modal dialog', () => {
  const source = fs.readFileSync(
    path.resolve(process.cwd(), 'src', 'views', 'AuthLoginView.tsx'),
    'utf8'
  );

  // No separate modal/dialog overlay
  assert.equal(source.includes('role="dialog"'), false);
  assert.equal(source.includes('showForgotModal'), false);

  // Inline 4-state machine inside the login card
  assert.ok(source.includes("'login' | 'forgot-email' | 'forgot-otp' | 'forgot-success'"));
  assert.ok(source.includes('auth-view-login'));
  assert.ok(source.includes('auth-view-forgot-success'));

  // Preserves login email, provides Back to Login, numeric 6-digit OTP, and resend cooldown
  assert.ok(source.includes('setResetEmail(email)'));
  assert.ok(source.includes('Back to Login'));
  assert.ok(source.includes('Back to Sign In'));
  assert.ok(source.includes("replace(/\\D/g, '').slice(0, 6)"));
  assert.ok(source.includes('Resend OTP (${resetResendCooldown}s)'));

  // Preserves existing backend OTP reset API contracts
  assert.ok(source.includes('serveqrApi.auth.requestPasswordReset'));
  assert.ok(source.includes('serveqrApi.auth.confirmPasswordReset'));
});
