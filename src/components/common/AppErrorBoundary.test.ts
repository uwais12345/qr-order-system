import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppErrorBoundary } from './AppErrorBoundary';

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
  assert.deepEqual(nextState, { hasError: true });

  const instance = new AppErrorBoundary({
    children: React.createElement('div', null, 'Hidden'),
  });
  instance.state = { hasError: true };
  const fallbackElement = instance.render();
  const html = renderToStaticMarkup(fallbackElement as React.ReactElement);

  assert.ok(html.includes('Something went wrong'));
  assert.ok(html.includes('Reload Page'));
  assert.ok(html.includes('Try Again'));
  assert.ok(!html.includes('stack'));
  assert.ok(!html.includes('Hidden'));
});
