import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POTA } from './harness.mjs';

test('buildRouteUrl: place names with literal +to: chain, no coordinates', () => {
  const url = POTA.buildRouteUrl('Birmingham, AL', 'Mobile, AL', ['Oak Mountain State Park']);
  assert.equal(url,
    'https://maps.google.com/maps?saddr=Birmingham%2C%20AL&daddr=Oak%20Mountain%20State%20Park%2C%20USA+to:Mobile%2C%20AL');
});

test('buildRouteUrl: no stops routes straight to destination', () => {
  const url = POTA.buildRouteUrl('A', 'B', []);
  assert.equal(url, 'https://maps.google.com/maps?saddr=A&daddr=B');
});

test('buildRouteUrl: over 10 waypoints returns null', () => {
  const names = Array.from({ length: 11 }, (_, i) => `Park ${i}`);
  assert.equal(POTA.buildRouteUrl('A', 'B', names), null);
});

test('buildParkSearchUrl pins by name with USA suffix', () => {
  assert.equal(POTA.buildParkSearchUrl('Meaher State Park'),
    'https://www.google.com/maps/search/?query=Meaher%20State%20Park%2C%20USA');
});

const OPTS = {
  originGeo: { lat: 33.52, lon: -86.80 },
  destGeo: { lat: 30.69, lon: -88.04 },
  dwellMin: 60, maxHours: 5
};
const STOPS = [
  { ref: 'US-A', name: 'Stop A', lat: 33.00, lon: -87.00, distMi: 5 },
  { ref: 'US-B', name: 'Stop B', lat: 32.40, lon: -87.20, distMi: 5 },
  { ref: 'US-C', name: 'Stop C', lat: 31.80, lon: -87.40, distMi: 5 },
  { ref: 'US-D', name: 'Stop D', lat: 31.20, lon: -87.60, distMi: 5 }
];

test('splitIntoDays splits when the daily budget is exceeded', () => {
  const days = POTA.splitIntoDays(STOPS, OPTS);
  assert.equal(days.length, 2);
  assert.deepEqual(days[0].stops.map(s => s.ref), ['US-A', 'US-B']);
  assert.deepEqual(days[1].stops.map(s => s.ref), ['US-C', 'US-D']);
  assert.ok(days[0].stops.every(s => s.legHours > 0));
});

test('splitIntoDays flags a single stop that alone exceeds the budget', () => {
  const days = POTA.splitIntoDays(
    [{ ref: 'US-X', name: 'Huge Detour', lat: 32.0, lon: -87.3, distMi: 100 }],
    { ...OPTS, maxHours: 4 });
  assert.equal(days.length, 1);
  assert.equal(days[0].flags.length, 1);
  assert.equal(days[0].stops.length, 1);
});

test('splitIntoDays on empty stops returns []', () => {
  assert.deepEqual(POTA.splitIntoDays([], OPTS), []);
});

test('findPairs marks parks within 3 miles of each other', () => {
  const pairs = POTA.findPairs([
    { ref: 'US-1', lat: 30.70, lon: -87.90 },
    { ref: 'US-2', lat: 30.72, lon: -87.91 },
    { ref: 'US-3', lat: 32.00, lon: -87.00 }
  ]);
  assert.ok(pairs.has('US-1') && pairs.has('US-2') && !pairs.has('US-3'));
});

test('buildTravelPlanPrompt includes groupings and the do-not-resplit instruction', () => {
  const prompt = POTA.buildTravelPlanPrompt({
    origin: 'Birmingham, AL', destination: 'Mobile, AL',
    departure: '2026-07-12T07:00', dwellMin: 60,
    days: [{ hours: 4.5, stops: [{ ref: 'US-4946', name: 'Oak Mountain State Park', distMi: 2.1, flags: [] }], flags: ['US-4946 alone exceeds the daily budget (~9 h)'] }]
  });
  assert.ok(prompt.includes('US-4946'));
  assert.ok(prompt.includes('Day 1'));
  assert.ok(prompt.includes('60 minutes'));
  assert.ok(prompt.includes('do not re-split'));
  assert.ok(prompt.includes('WARNING: US-4946 alone exceeds the daily budget'));
});
