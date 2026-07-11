import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POTA } from './harness.mjs';

const BHM = { lat: 33.52, lon: -86.80 };
const MOB = { lat: 30.69, lon: -88.04 };

test('haversineMi: Birmingham to Mobile is roughly 208 miles', () => {
  const d = POTA.haversineMi(BHM.lat, BHM.lon, MOB.lat, MOB.lon);
  assert.ok(d > 200 && d < 215, `got ${d}`);
});

test('corridorWaypoints spans origin to destination', () => {
  const wps = POTA.corridorWaypoints(BHM, MOB);
  assert.equal(wps.length, 31);
  assert.deepEqual(wps[0], [BHM.lat, BHM.lon]);
  assert.deepEqual(wps[30], [MOB.lat, MOB.lon]);
});

test('findParksInRange includes near parks, excludes far, sorts north to south', () => {
  const db = [
    { ref: 'US-MID', name: 'Midpoint Park', lat: 32.10, lon: -87.42 },
    { ref: 'US-NTH', name: 'North Park', lat: 33.40, lon: -86.90 },
    { ref: 'US-FAR', name: 'Far Park', lat: 35.00, lon: -90.00 }
  ];
  const found = POTA.findParksInRange(db, BHM, MOB, 15);
  assert.deepEqual(found.map(p => p.ref), ['US-NTH', 'US-MID']);
  assert.ok(found[1].distMi < 5);
});

test('inferFlags: day-use keywords', () => {
  assert.ok(POTA.inferFlags('Birmingham Civil Rights National Monument').includes('day-use only'));
  assert.ok(POTA.inferFlags('Historic Blakeley State Park Historic Site').includes('day-use only'));
  assert.deepEqual(POTA.inferFlags('Prehistoric Trackway Preserve'), []);
});

test('inferFlags: boat keywords, without the "darter" false positive', () => {
  assert.ok(POTA.inferFlags('Mobile-Tensaw Delta Wildlife Management Area').includes('boat access?'));
  assert.deepEqual(POTA.inferFlags('Watercress Darter National Wildlife Refuge'), []);
  assert.deepEqual(POTA.inferFlags('Oak Mountain State Park'), []);
});

test('parkStatus precedence: activated > hunted > needed', () => {
  const act = new Set(['US-1']), hunt = new Set(['US-1', 'US-2']);
  assert.equal(POTA.parkStatus('US-1', act, hunt), 'activated');
  assert.equal(POTA.parkStatus('US-2', act, hunt), 'hunted');
  assert.equal(POTA.parkStatus('US-3', act, hunt), 'needed');
});
