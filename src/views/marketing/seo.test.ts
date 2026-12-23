import test from 'node:test';
import assert from 'node:assert/strict';
import { MARKETING_PAGE_PATHS, resolveAppRoute } from '../../domain/portalRoutes';
import { MARKET_PAGES } from './marketPages';
import { SEO_PAGES, SITE_URL, marketStructuredData, renderHead } from './seo';

test('every indexable page resolves to its matching marketing route and canonical URL', () => {
  assert.deepEqual(Object.keys(SEO_PAGES).sort(), Object.keys(MARKETING_PAGE_PATHS).sort());
  for (const [page, meta] of Object.entries(SEO_PAGES)) {
    assert.equal(meta.path, MARKETING_PAGE_PATHS[page as keyof typeof MARKETING_PAGE_PATHS]);
    assert.deepEqual(resolveAppRoute(meta.path), { kind: 'marketing', page });
    assert.match(renderHead(meta), new RegExp('href="' + SITE_URL + meta.path + '"'));
  }
  assert.equal(new Set(Object.values(SEO_PAGES).map(p => p.title)).size, Object.keys(SEO_PAGES).length);
});

test('market pages have page-specific breadcrumbs that agree with visible headings and routes', () => {
  for (const key of Object.keys(MARKET_PAGES) as (keyof typeof MARKET_PAGES)[]) {
    const data = marketStructuredData(key);
    assert.deepEqual(data['@graph'][1], {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL + '/' },
        { '@type': 'ListItem', position: 2, name: MARKET_PAGES[key].label, item: SITE_URL + MARKET_PAGES[key].path },
      ],
    });
    const head = renderHead(MARKET_PAGES[key]);
    assert.ok(head.includes('application/ld+json'));
    assert.equal(head.includes('aggregateRating'), false);
  }
});
