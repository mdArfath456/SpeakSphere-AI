import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  clampScrollTop,
  createScrollStore,
  getRouteScrollKey,
  isWorkspaceRoute,
  resolveNavigationScrollAction,
} from './scrollManager.js';

describe('Scroll Manager', () => {
  it('recognizes workspace routes and builds stable route keys', () => {
    assert.equal(isWorkspaceRoute('/student'), true);
    assert.equal(isWorkspaceRoute('/learn/listening'), true);
    assert.equal(isWorkspaceRoute('/ai/live-voice'), true);
    assert.equal(isWorkspaceRoute('/missions'), true);
    assert.equal(isWorkspaceRoute('/'), false);
    assert.equal(isWorkspaceRoute('/login'), false);
    assert.equal(getRouteScrollKey({ pathname: '/missions', search: '?tab=daily' }), '/missions?tab=daily');
  });

  it('clamps scroll values safely to non-negative finite numbers', () => {
    assert.equal(clampScrollTop(-40), 0);
    assert.equal(clampScrollTop(NaN), 0);
    assert.equal(clampScrollTop(420, 300), 300);
    assert.equal(clampScrollTop(180, 300), 180);
  });

  it('preserves scroll on PUSH/REPLACE, restores on POP, and delegates #hash anchors', () => {
    assert.deepEqual(
      resolveNavigationScrollAction({
        action: 'PUSH',
        prevKey: '/learn/listening',
        nextKey: '/learn/reading',
        currentScrollY: 360,
      }),
      { type: 'preserve', top: 360 },
    );

    assert.deepEqual(
      resolveNavigationScrollAction({
        action: 'POP',
        prevKey: '/learn/reading',
        nextKey: '/learn/listening',
        savedPositions: { '/learn/listening': 512 },
        currentScrollY: 200,
      }),
      { type: 'restore', top: 512 },
    );

    assert.deepEqual(
      resolveNavigationScrollAction({
        action: 'PUSH',
        prevKey: '/',
        nextKey: '/',
        hash: '#features',
        currentScrollY: 0,
      }),
      { type: 'hash', target: '#features', top: null },
    );

    assert.deepEqual(
      resolveNavigationScrollAction({
        action: 'PUSH',
        prevKey: '/missions',
        nextKey: '/missions',
        currentScrollY: 425,
      }),
      { type: 'preserve', top: 425 },
    );
  });

  it('persists bounded route scroll positions and sidebar scrollTop', () => {
    const store = createScrollStore({ maxEntries: 2 });
    store.saveRouteScroll('/a', 120);
    store.saveRouteScroll('/b', 240);
    store.saveRouteScroll('/c', 360);
    assert.equal(store.getRouteScroll('/a'), null);
    assert.equal(store.getRouteScroll('/b'), 240);
    assert.equal(store.getRouteScroll('/c'), 360);

    store.saveSidebarScroll(195);
    assert.equal(store.getSidebarScroll(), 195);
    store.saveSidebarScroll(-10);
    assert.equal(store.getSidebarScroll(), 0);
  });
});
