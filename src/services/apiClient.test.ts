import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ApiError,
  getBackendHealthUrl,
  getSocketOrigin,
  isRouteNotFoundError,
  isValidBackendHealthResponse,
  resolveBackendOrigin,
} from './apiClient.ts';

test('isRouteNotFoundError matches missing backend billing route errors cleanly', () => {
  assert.equal(
    isRouteNotFoundError(new ApiError('Route not found: GET /api/v1/restaurants/SR001/billing', 404)),
    true
  );
  assert.equal(
    isRouteNotFoundError(new ApiError('Route not found: GET /api/v1/billing/admin/overview', 404)),
    true
  );
  assert.equal(
    isRouteNotFoundError(new Error('Cannot GET /api/v1/restaurants/SR001/billing')),
    true
  );
  assert.equal(
    isRouteNotFoundError(new ApiError('The requested record could not be found.', 404)),
    true
  );
});

test('isRouteNotFoundError does not swallow entity 404s, permissions, or server errors', () => {
  assert.equal(
    isRouteNotFoundError(new ApiError('Restaurant not found for identifier: SR999', 404)),
    false
  );
  assert.equal(
    isRouteNotFoundError(new ApiError('Billing invoice INV-SR001-999 was not found.', 404)),
    false
  );
  assert.equal(
    isRouteNotFoundError(new ApiError('You do not have permission to perform this action.', 403)),
    false
  );
  assert.equal(
    isRouteNotFoundError(new ApiError('An unexpected server error occurred. Please try again shortly.', 500)),
    false
  );
  assert.equal(isRouteNotFoundError(null), false);
});

test('resolveBackendOrigin, getBackendHealthUrl, and getSocketOrigin support Cloudflare Pages + Render cross-origin', () => {
  assert.equal(resolveBackendOrigin('/api/v1'), null);
  assert.equal(resolveBackendOrigin('https://serveqr-backend.onrender.com/api/v1'), 'https://serveqr-backend.onrender.com');

  assert.equal(getBackendHealthUrl('/api/v1'), '/health');
  assert.equal(
    getBackendHealthUrl('https://serveqr-backend.onrender.com/api/v1'),
    'https://serveqr-backend.onrender.com/health'
  );

  assert.equal(
    getSocketOrigin(
      'https://ws.buffetqr.com',
      'https://serveqr-backend.onrender.com/api/v1',
      'https://buffetqr.pages.dev'
    ),
    'https://ws.buffetqr.com'
  );
  assert.equal(
    getSocketOrigin(
      '',
      'https://serveqr-backend.onrender.com/api/v1',
      'https://buffetqr.pages.dev'
    ),
    'https://serveqr-backend.onrender.com'
  );
  assert.equal(getSocketOrigin('', '/api/v1', 'http://localhost:3000'), 'http://localhost:3000');
});

test('isValidBackendHealthResponse rejects HTML 200 SPA fallbacks and accepts backend UP JSON', () => {
  const htmlFallback = new Response('<!doctype html><html></html>', {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
  assert.equal(isValidBackendHealthResponse(htmlFallback, null), false);
  assert.equal(isValidBackendHealthResponse(htmlFallback, { status: 'UP' }), false);

  const downJson = new Response(JSON.stringify({ status: 'DOWN' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json' },
  });
  assert.equal(isValidBackendHealthResponse(downJson, { status: 'DOWN' }), false);

  const okJson = new Response(JSON.stringify({ status: 'UP', database: 'CONNECTED' }), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
  assert.equal(isValidBackendHealthResponse(okJson, { status: 'UP', database: 'CONNECTED' }), true);
});
