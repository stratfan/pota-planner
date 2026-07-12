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
