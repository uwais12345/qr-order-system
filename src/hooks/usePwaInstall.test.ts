import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { detectIsIosSafari, resolvePwaInstallStatus } from './usePwaInstall';

test('detectIsIosSafari identifies iOS Safari and excludes Chrome/Firefox on iOS and Android/Desktop', () => {
  const iphoneSafari =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
  const iphoneChrome =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0.6312.52 Mobile/15E148 Safari/604.1';
  const androidChrome =
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Mobile Safari/537.36';
  const desktopChrome =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36';

  assert.equal(detectIsIosSafari(iphoneSafari), true);
  assert.equal(detectIsIosSafari(iphoneChrome), false);
  assert.equal(detectIsIosSafari(androidChrome), false);
  assert.equal(detectIsIosSafari(desktopChrome), false);
});

test('resolvePwaInstallStatus handles standalone, beforeinstallprompt, iOS Safari, and unsupported browsers', () => {
  assert.equal(
    resolvePwaInstallStatus({ isStandalone: true, hasDeferredPrompt: true, isIosSafari: true }),
    'installed'
  );
  assert.equal(
    resolvePwaInstallStatus({ isStandalone: false, hasDeferredPrompt: true, isIosSafari: false }),
    'prompt-ready'
  );
  assert.equal(
    resolvePwaInstallStatus({ isStandalone: false, hasDeferredPrompt: false, isIosSafari: true }),
    'ios-manual'
  );
  assert.equal(
    resolvePwaInstallStatus({ isStandalone: false, hasDeferredPrompt: false, isIosSafari: false }),
    'unsupported'
  );
});

test('Web App Manifest is valid, installable, and all referenced icons exist', () => {
  const publicDir = path.resolve(process.cwd(), 'public');
  const manifestPath = path.join(publicDir, 'manifest.webmanifest');
  assert.equal(fs.existsSync(manifestPath), true);

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.name, 'ServeQR');
  assert.equal(manifest.short_name, 'ServeQR');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.theme_color, '#087F5B');
  assert.equal(manifest.background_color, '#F7F9FC');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);

  for (const icon of manifest.icons) {
    const iconFile = path.join(publicDir, icon.src.replace(/^\//, ''));
    assert.equal(fs.existsSync(iconFile), true, `Missing icon file: ${iconFile}`);
    assert.ok(fs.statSync(iconFile).size > 100, `Icon file too small: ${iconFile}`);
  }
});

test('Service Worker enforces API/checkout/auth bypass and versioned cache cleanup', () => {
  const swPath = path.resolve(process.cwd(), 'public', 'sw.js');
  assert.equal(fs.existsSync(swPath), true);
  const swSource = fs.readFileSync(swPath, 'utf8');

  assert.ok(swSource.includes("request.method !== 'GET'"));
  assert.ok(swSource.includes("pathname.startsWith('/api/')"));
  assert.ok(swSource.includes("pathname.startsWith('/socket.io/')"));
  assert.ok(swSource.includes("pathname === '/health'"));
  assert.ok(swSource.includes('caches.delete(key)'));
  assert.ok(swSource.includes('/offline.html'));
});
