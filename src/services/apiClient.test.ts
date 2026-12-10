import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError, isRouteNotFoundError } from './apiClient.ts';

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
