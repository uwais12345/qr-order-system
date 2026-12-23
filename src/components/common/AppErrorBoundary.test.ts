import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppErrorBoundary, isDynamicModuleLoadError } from './AppErrorBoundary';

test('AppErrorBoundary renders children normally when no error occurred', () => {
  const html = renderToStaticMarkup(
    React.createElement(
      AppErrorBoundary,
      null,
      React.createElement('div', null, 'ServeQR Healthy Content')
    )
  );
  assert.ok(html.includes('ServeQR Healthy Content'));
  assert.ok(!html.includes('Something went wrong'));
});

test('AppErrorBoundary getDerivedStateFromError activates safe fallback UI without leaking error details', () => {
  const nextState = AppErrorBoundary.getDerivedStateFromError();
  assert.deepEqual(nextState, { hasError: true, moduleLoadError: false });

  const instance = new AppErrorBoundary({
    children: React.createElement('div', null, 'Hidden'),
  });
  instance.state = { hasError: true, moduleLoadError: false };
  const fallbackElement = instance.render();
  const html = renderToStaticMarkup(fallbackElement as React.ReactElement);

  assert.ok(html.includes('Something went wrong'));
  assert.ok(html.includes('Reload Page'));
  assert.ok(html.includes('Try Again'));
  assert.ok(!html.includes('stack'));
  assert.ok(!html.includes('Hidden'));
});

test('failed page imports offer a reload instead of retrying a cached rejection', () => {
  for (const message of [
    'Failed to fetch dynamically imported module: https://example.com/assets/page.js',
    'Importing a module script failed.',
    'error loading dynamically imported module',
    'Loading chunk 42 failed.',
  ]) {
    const error = new TypeError(message);
    assert.equal(isDynamicModuleLoadError(error), true);
    assert.deepEqual(AppErrorBoundary.getDerivedStateFromError(error), {
      hasError: true, moduleLoadError: true,
    });
  }
  assert.equal(isDynamicModuleLoadError(new Error('Unexpected render error')), false);
  const boundary = new AppErrorBoundary({ children: React.createElement('div') });
  boundary.state = { hasError: true, moduleLoadError: true };
  const html = renderToStaticMarkup(boundary.render() as React.ReactElement);
  assert.ok(html.includes('Page could not load'));
  assert.ok(html.includes('Reload Page'));
  assert.ok(!html.includes('Try Again'));
  assert.ok(!html.includes('example.com'));
});
