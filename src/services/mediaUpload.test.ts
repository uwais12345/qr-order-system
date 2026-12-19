import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getOptimizedMediaUrl,
  responsiveMedia,
  isValidInlineImageUri,
  MAX_INLINE_DATA_URI_LENGTH,
  validateImageFile,
} from './mediaUpload.ts';

test('getOptimizedMediaUrl injects Cloudinary WebP/sizing transforms cleanly and preserves other sources', () => {
  const rawCloudinary =
    'https://res.cloudinary.com/serveqr/image/upload/v1730000/serveqr/restaurants/r1/menu/biryani.jpg';

  assert.equal(
    getOptimizedMediaUrl(rawCloudinary, 'card'),
    'https://res.cloudinary.com/serveqr/image/upload/f_auto,q_auto,w_480,h_360,c_fill/v1730000/serveqr/restaurants/r1/menu/biryani.jpg'
  );
  assert.equal(
    getOptimizedMediaUrl(rawCloudinary, 'avatar'),
    'https://res.cloudinary.com/serveqr/image/upload/f_auto,q_auto,w_256,h_256,c_fill/v1730000/serveqr/restaurants/r1/menu/biryani.jpg'
  );
  assert.equal(
    getOptimizedMediaUrl(rawCloudinary, 'sheet'),
    'https://res.cloudinary.com/serveqr/image/upload/f_auto,q_auto,w_900,c_limit/v1730000/serveqr/restaurants/r1/menu/biryani.jpg'
  );

  // Idempotent if already transformed
  const alreadyOptimized = getOptimizedMediaUrl(rawCloudinary, 'card');
  assert.equal(getOptimizedMediaUrl(alreadyOptimized, 'card'), alreadyOptimized);

  // Non-Cloudinary URLs are preserved verbatim
  assert.equal(
    getOptimizedMediaUrl('/src/assets/images/food_biryani.jpg', 'card'),
    '/src/assets/images/food_biryani.jpg'
  );
  assert.equal(
    getOptimizedMediaUrl('data:image/png;base64,AAA', 'avatar'),
    'data:image/png;base64,AAA'
  );
});

test('validateImageFile enforces MIME image types and 5 MB max limit', () => {
  assert.equal(
    validateImageFile({ type: 'application/pdf', size: 1000 } as unknown as File),
    'Please upload a PNG, JPG, SVG, or WebP image file.'
  );
  assert.equal(
    validateImageFile({ type: 'image/jpeg', size: 6 * 1024 * 1024 } as unknown as File, 5),
    'Image file must be smaller than 5 MB.'
  );
  assert.equal(
    validateImageFile({ type: 'image/webp', size: 512 * 1024 } as unknown as File, 5),
    null
  );
  assert.equal(
    validateImageFile({ type: '', name: 'biryani.jpg', size: 120 * 1024 } as unknown as File, 5),
    null
  );
});

test('isValidInlineImageUri enforces safe base64 image types, sanitizes SVGs, and enforces max payload length', () => {
  assert.equal(isValidInlineImageUri('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), true);
  assert.equal(isValidInlineImageUri('data:text/html;base64,PHNjcmlwdD4='), false);

  const safeSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><circle cx="10" cy="10" r="8"/></svg>').toString('base64');
  const scriptSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64');
  const onloadSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="fetch(1)"></svg>').toString('base64');

  assert.equal(isValidInlineImageUri(`data:image/svg+xml;base64,${safeSvg}`), true);
  assert.equal(isValidInlineImageUri(`data:image/svg+xml;base64,${scriptSvg}`), false);
  assert.equal(isValidInlineImageUri(`data:image/svg+xml;base64,${onloadSvg}`), false);

  const oversized = `data:image/jpeg;base64,${'A'.repeat(MAX_INLINE_DATA_URI_LENGTH)}`;
  assert.equal(isValidInlineImageUri(oversized), false);
});

test('responsive images only transform plain public Cloudinary uploads', () => {
  const base = 'https://res.cloudinary.com/serveqr/image/upload/';
  const path = 'v123/serveqr/restaurants/r1/menu/meal.jpg';
  const image = responsiveMedia(base + path, 'card', '96px');
  assert.equal(image.sizes, '96px');
  assert.ok(image.srcSet?.includes(base + 'f_auto,q_auto,w_96,h_72,c_fill/' + path + ' 96w'));
  assert.ok(responsiveMedia(base + path, 'avatar', '32px').srcSet?.includes('w_64,h_64,c_fill/'));
  for (const src of [
    base + 's--abcd1234--/' + path, base + path + '?__cld_token__=test',
    base + 'c_crop,w_200/' + path, base + 't_custom/' + path,
    base.replace('/upload/', '/authenticated/') + path,
    base.replace('/upload/', '/private/') + path, '/photo.png', 'data:image/png;base64,AAA',
  ]) {
    assert.deepEqual(responsiveMedia(src, 'card', '96px'), { src });
    assert.equal(getOptimizedMediaUrl(src), src);
  }
});
