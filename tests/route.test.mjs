import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POTA } from './harness.mjs';

test('downsampleRoute swaps lon/lat, caps length, preserves endpoints', () => {
  const coords = Array.from({ length: 500 }, (_, i) => [-87 - i * 0.001, 33 + i * 0.002]);
  const wps = POTA.downsampleRoute(coords, 150);
  assert.equal(wps.length, 150);
  assert.deepEqual(wps[0], [33, -87]);
  assert.deepEqual(wps[149], [33 + 499 * 0.002, -87 - 499 * 0.001]);
});

test('downsampleRoute output progresses monotonically along the input', () => {
  const coords = Array.from({ length: 500 }, (_, i) => [-87, 33 + i * 0.002]);
  const wps = POTA.downsampleRoute(coords, 150);
  for (let i = 1; i < wps.length; i++) assert.ok(wps[i][0] > wps[i - 1][0]);
});

test('downsampleRoute passes short inputs through swapped', () => {
  const coords = [[-87, 33], [-87.5, 32.5], [-88, 32]];
  assert.deepEqual(POTA.downsampleRoute(coords, 150), [[33, -87], [32.5, -87.5], [32, -88]]);
});

test('downsampleRoute degenerate inputs return []', () => {
  assert.deepEqual(POTA.downsampleRoute([], 150), []);
  assert.deepEqual(POTA.downsampleRoute([[-87, 33]], 150), []);
  assert.deepEqual(POTA.downsampleRoute(null, 150), []);
});

test('waypoint corridor finds parks the straight line misses (Montgomery-bow case)', () => {
  const O = { lat: 34.0, lon: -87.0 }, D = { lat: 32.0, lon: -87.0 };
  const db = [{ ref: 'US-BOW', name: 'Bow Park', lat: 33.0, lon: -86.05 }];
  const straight = POTA.findParksInRange(db, O, D, 15);
  assert.equal(straight.length, 0);
  const wps = [[34, -87], [33.5, -86.5], [33, -86], [32.5, -86.5], [32, -87]];
  const routed = POTA.findParksInRange(db, O, D, 15, wps);
  assert.equal(routed.length, 1);
  assert.equal(routed[0].ref, 'US-BOW');
  assert.ok(routed[0].distMi < 5);
});

test('empty waypoints array falls back to straight-line behavior', () => {
  const O = { lat: 34.0, lon: -87.0 }, D = { lat: 32.0, lon: -87.0 };
  const db = [{ ref: 'US-ON', name: 'On Line', lat: 33.0, lon: -87.0 }];
  assert.equal(POTA.findParksInRange(db, O, D, 15, []).length, 1);
});
