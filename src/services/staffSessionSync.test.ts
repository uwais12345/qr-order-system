import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_AUTH_SESSION,
  deriveAuthSessionFromUser,
  verifyStaffSessionWithBackend,
} from './staffSessionSync';

describe('staffSessionSync (F-03 Fail-Closed Session Validation)', () => {
  it('fails closed immediately without calling /auth/me when no tokens exist', async () => {
    let fetchedMe = false;
    let cleared = false;

    const result = await verifyStaffSessionWithBackend({
      getAccessToken: () => null,
      getRefreshToken: () => null,
      refreshSessionTokens: async () => false,
      fetchCurrentUser: async () => {
        fetchedMe = true;
        throw new Error('should not fetch');
      },
      clearTokens: () => {
        cleared = true;
      },
    });

    assert.equal(result.ok, false);
    assert.deepEqual(result.auth, DEFAULT_AUTH_SESSION);
    assert.equal(fetchedMe, false);
    assert.equal(cleared, true);
  });

  it('restores SUPER_ADMIN session solely from verified /auth/me user response', async () => {
    const result = await verifyStaffSessionWithBackend({
      getAccessToken: () => 'valid.jwt.token',
      getRefreshToken: () => 'valid.refresh.token',
      refreshSessionTokens: async () => false,
      fetchCurrentUser: async () => ({
        id: 'u-admin',
        email: 'admin@serveqr.io',
        platformRole: 'SUPER_ADMIN',
        status: 'ACTIVE',
        memberships: [],
      }),
      clearTokens: () => {},
    });

    assert.equal(result.ok, true);
    assert.equal(result.auth.superAdminLoggedIn, true);
    assert.equal(result.auth.superAdminEmail, 'admin@serveqr.io');
    assert.equal(result.auth.restaurantOwnerLoggedIn, false);
    assert.equal(result.auth.restaurantId, null);
  });

  it('refreshes missing access token via refresh token before fetching /auth/me for restaurant staff', async () => {
    let refreshCalled = 0;
    const result = await verifyStaffSessionWithBackend({
      getAccessToken: () => null,
      getRefreshToken: () => 'refresh-tok',
      refreshSessionTokens: async () => {
        refreshCalled += 1;
        return true;
      },
      fetchCurrentUser: async () => ({
        id: 'u-kitchen',
        email: 'kitchen@abc.in',
        platformRole: null,
        status: 'ACTIVE',
        memberships: [{ restaurantId: 'rst-abc', role: 'KITCHEN', status: 'ACTIVE' }],
      }),
      clearTokens: () => {},
    });

    assert.equal(refreshCalled, 1);
    assert.equal(result.ok, true);
    assert.equal(result.auth.restaurantOwnerLoggedIn, true);
    assert.equal(result.auth.restaurantId, 'rst-abc');
    assert.equal(result.auth.ownerEmail, 'kitchen@abc.in');
    assert.equal(result.auth.staffRole, 'KITCHEN');
    assert.equal(result.auth.superAdminLoggedIn, false);
  });

  it('clears tokens and disconnects socket when /auth/me fails or account is revoked/inactive', async () => {
    let cleared = 0;
    let disconnected = 0;

    const failedNetwork = await verifyStaffSessionWithBackend({
      getAccessToken: () => 'revoked.jwt',
      getRefreshToken: () => 'revoked.refresh',
      refreshSessionTokens: async () => false,
      fetchCurrentUser: async () => {
        throw new Error('401 Unauthorized');
      },
      clearTokens: () => {
        cleared += 1;
      },
      disconnectSocket: () => {
        disconnected += 1;
      },
    });

    assert.equal(failedNetwork.ok, false);
    assert.equal(failedNetwork.auth.superAdminLoggedIn, false);
    assert.equal(failedNetwork.auth.restaurantOwnerLoggedIn, false);
    assert.equal(cleared, 1);
    assert.equal(disconnected, 1);

    const inactiveDerived = deriveAuthSessionFromUser({
      id: 'u-2',
      email: 'owner@abc.in',
      platformRole: null,
      status: 'DISABLED',
      memberships: [{ restaurantId: 'rst-1', role: 'OWNER', status: 'ACTIVE' }],
    });
    assert.equal(inactiveDerived.ok, false);
    assert.equal(inactiveDerived.auth.restaurantOwnerLoggedIn, false);
  });

  it('preserves canonical UUID restaurantId and extracts restaurantPublicId from /auth/me and /auth/login shapes', () => {
    const uuidA = '11111111-1111-4111-8111-111111111111';
    const fromMe = deriveAuthSessionFromUser({
      id: 'u-owner',
      email: 'owner@abc.in',
      platformRole: 'RESTAURANT_USER',
      status: 'ACTIVE',
      memberships: [
        {
          restaurantId: uuidA,
          role: 'OWNER',
          status: 'ACTIVE',
          restaurant: { id: uuidA, publicId: 'SR001' },
        },
      ],
    });
    assert.equal(fromMe.ok, true);
    assert.equal(fromMe.auth.restaurantId, uuidA);
    assert.equal(fromMe.auth.restaurantPublicId, 'SR001');

    const fromLogin = deriveAuthSessionFromUser({
      id: 'u-owner',
      email: 'owner@abc.in',
      platformRole: 'RESTAURANT_USER',
      status: 'ACTIVE',
      memberships: [
        {
          restaurantId: uuidA,
          restaurantPublicId: 'SR001',
          role: 'OWNER',
          status: 'ACTIVE',
        },
      ],
    });
    assert.equal(fromLogin.ok, true);
    assert.equal(fromLogin.auth.restaurantId, uuidA);
    assert.equal(fromLogin.auth.restaurantPublicId, 'SR001');
  });
});
