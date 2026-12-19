import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeNotificationMessage } from './NotificationProvider';

test('normalizeNotificationMessage maps technical and browser errors to clean user-facing messages', () => {
  assert.match(
    normalizeNotificationMessage('Microphone permission denied.'),
    /browser settings/i
  );
  assert.match(
    normalizeNotificationMessage('not-allowed'),
    /browser settings/i
  );
  assert.match(
    normalizeNotificationMessage('audio-capture'),
    /microphone unavailable/i
  );
  assert.match(
    normalizeNotificationMessage('Failed to fetch'),
    /network connection lost/i
  );
  assert.match(
    normalizeNotificationMessage('Request timed out'),
    /timed out/i
  );
  assert.match(
    normalizeNotificationMessage('HTTP 502 Bad Gateway'),
    /temporarily unavailable/i
  );
  assert.match(
    normalizeNotificationMessage('401 Unauthorized'),
    /session has expired/i
  );
  assert.equal(
    normalizeNotificationMessage('PrismaClientKnownRequestError: ECONNREFUSED'),
    'Something went wrong. Please try again.'
  );
  assert.equal(
    normalizeNotificationMessage('Order 1 moved to Preparing.'),
    'Order 1 moved to Preparing.'
  );
});
