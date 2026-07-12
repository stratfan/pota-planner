import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POTA } from './harness.mjs';

const STATE = {
  origin: 'Birmingham, AL', destination: 'Mobile, AL', departure: '2026-07-12T07:00',
  dwellMin: 60, maxHoursPerDay: 8, detourMi: 15,
  activated: [{ ref: 'US-4946', name: 'Oak Mountain State Park' }],
  hunted: [],
  results: [{ ref: 'US-3602', name: 'BCRNM', lat: 33.52, lon: -86.81, distMi: 9, status: 'needed', flags: ['day-use only'] }],
  originGeo: { lat: 33.52, lon: -86.80, label: 'Birmingham, AL' },
  destGeo: { lat: 30.69, lon: -88.04, label: 'Mobile, AL' },
  deselected: ['US-3602'],
  parkDb: [{ ref: 'US-BIG', name: 'should not be serialized', lat: 0, lon: 0 }]
};

test('round-trip preserves session fields, excludes parkDb', () => {
  const json = POTA.serializeState(STATE);
  const o = POTA.deserializeState(json);
  assert.equal(o.origin, 'Birmingham, AL');
  assert.equal(o.schemaVersion, 1);
  assert.ok(o.savedAt);
  assert.deepEqual(o.deselected, ['US-3602']);
  assert.equal(o.results[0].ref, 'US-3602');
  assert.equal(o.parkDb, undefined);
});

test('wrong schema version returns null', () => {
  assert.equal(POTA.deserializeState('{"schemaVersion":2,"results":[],"activated":[],"hunted":[]}'), null);
});

test('corrupt or missing input returns null', () => {
  assert.equal(POTA.deserializeState('not json'), null);
  assert.equal(POTA.deserializeState(null), null);
  assert.equal(POTA.deserializeState('{"schemaVersion":1}'), null);
});

test('non-empty results without geo returns null', () => {
  assert.equal(POTA.deserializeState('{"schemaVersion":1,"results":[{"ref":"US-1"}],"activated":[],"hunted":[],"originGeo":null,"destGeo":null}'), null);
});

test('corridorType round-trips and defaults to straight on legacy saves', () => {
  const json = POTA.serializeState({ ...STATE, corridorType: 'route' });
  assert.equal(POTA.deserializeState(json).corridorType, 'route');
  const legacy = POTA.deserializeState('{"schemaVersion":1,"results":[],"activated":[],"hunted":[]}');
  assert.equal(legacy.corridorType, 'straight');
});
