import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POTA } from './harness.mjs';

test('matches "City, ST"', () => {
  const g = POTA.geocode('Birmingham, AL');
  assert.ok(Math.abs(g.lat - 33.52) < 0.1);
  assert.ok(Math.abs(g.lon - -86.80) < 0.1);
  assert.equal(g.label, 'Birmingham, AL');
});

test('matches "City ST" without comma', () => {
  assert.ok(POTA.geocode('Mobile AL'));
});

test('expands full state names, longest first', () => {
  const g = POTA.geocode('Charleston, West Virginia');
  assert.ok(Math.abs(g.lat - 38.35) < 0.1); // WV, not SC or the "west va" mangling
});

test('bare city matches first entry by prefix', () => {
  assert.ok(POTA.geocode('Birmingham'));
});

test('small AL communities from the original use case resolve', () => {
  assert.ok(POTA.geocode('Greystone, AL'));
  assert.ok(POTA.geocode('Inverness, AL'));
});

test('direct lat, lon entry', () => {
  const g = POTA.geocode('33.5186, -86.8104');
  assert.equal(g.lat, 33.5186);
  assert.equal(g.lon, -86.8104);
});

test('out-of-range coordinates rejected', () => {
  assert.equal(POTA.geocode('999, 999'), null);
});

test('unknown place returns null', () => {
  assert.equal(POTA.geocode('Nowheresville, ZZ'), null);
  assert.equal(POTA.geocode(''), null);
});
