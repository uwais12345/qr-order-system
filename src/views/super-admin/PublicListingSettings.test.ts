import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PublicListingSettings, type CataloguePlan } from './PublicListingSettings';

const plan: CataloguePlan = {
  code: 'PROFESSIONAL', name: 'Professional', price: '999.00', annualPrice: '9999.00',
  billingPeriod: 'MONTHLY', status: 'ACTIVE', featureConfig: { maxTables: 30 },
  publicListing: { visible: true, description: 'For full-service restaurants', features: ['Priority support'] },
  publicPreview: {
    code: 'PROFESSIONAL', name: 'Professional', monthlyPriceInr: 999, annualPriceInr: 9999,
    description: 'For full-service restaurants', features: ['Priority support'],
    displayFeatures: ['Up to 30 tables with QR codes', 'Priority support'], featureConfig: { maxTables: 30 },
  },
};

test('the admin card shows the same public preview and selected billing period', () => {
  const html = renderToStaticMarkup(createElement(PublicListingSettings, {
    plans: [plan], cycle: 'Annual', reload: async () => {},
  }));
  for (const text of ['Professional', '9,999', 'For full-service restaurants', 'Up to 30 tables with QR codes', 'Priority support', 'Edit plan']) {
    assert.ok(html.includes(text), text);
  }
  assert.ok(!html.includes('₹999<'));
});

test('an older backend cannot silently accept unsupported catalogue edits', () => {
  const html = renderToStaticMarkup(createElement(PublicListingSettings, {
    plans: [{ ...plan, publicPreview: undefined }], cycle: 'Monthly', reload: async () => {},
  }));
  assert.ok(html.includes('999'));
  assert.ok(!html.includes('Edit plan'));
});
