import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POTA } from './harness.mjs';

test('logic region evaluates and exports the POTA namespace', () => {
  assert.equal(typeof POTA, 'object');
  assert.notEqual(POTA, null);
});
