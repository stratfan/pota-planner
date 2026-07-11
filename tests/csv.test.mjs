import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POTA } from './harness.mjs';

const ACTIVATOR = `Reference,Park Name,First QSO Date,QSOs
US-4946,"Oak Mountain State Park",2024-05-01,44
US-4473,Meaher State Park,2024-06-02,12
US-4946,"Oak Mountain State Park",2024-07-04,20
`;

test('parseParkRefs reads reference column and dedups', () => {
  const parks = POTA.parseParkRefs(ACTIVATOR);
  assert.equal(parks.length, 2);
  assert.deepEqual(parks[0], { ref: 'US-4946', name: 'Oak Mountain State Park' });
  assert.equal(parks[1].ref, 'US-4473');
});

test('parseParkRefs falls back to scanning rows without a reference header', () => {
  const csv = `Callsign,Park,Date\nKJ4M,US-3310,2024-01-01\n`;
  const parks = POTA.parseParkRefs(csv);
  assert.equal(parks.length, 1);
  assert.equal(parks[0].ref, 'US-3310');
});

test('parseParkRefs does not mistake dates for references', () => {
  const csv = `Reference,Date\nUS-0160,2024-05-01\n`;
  const parks = POTA.parseParkRefs(csv);
  assert.equal(parks.length, 1);
  assert.equal(parks[0].ref, 'US-0160');
});

test('parseParkRefs on empty/garbage input returns []', () => {
  assert.deepEqual(POTA.parseParkRefs(''), []);
  assert.deepEqual(POTA.parseParkRefs('hello world'), []);
});

const PARK_DB = `reference,name,active,entityId,locationDesc,latitude,longitude,grid
US-4946,"Oak Mountain State Park",1,291,US-AL,33.3128,-86.7622,EM63
US-9999,"Closed Park",0,291,US-AL,33.0,-86.0,EM63
US-8888,"No Coords Park",1,291,US-AL,,,EM63
US-3602,"Birmingham Civil Rights National Monument",1,291,US-AL,33.5186,-86.8145,EM63
`;

test('parseParkDb parses rows, skips inactive and coordless', () => {
  const db = POTA.parseParkDb(PARK_DB);
  assert.equal(db.length, 2);
  assert.equal(db[0].ref, 'US-4946');
  assert.equal(db[0].name, 'Oak Mountain State Park');
  assert.ok(Math.abs(db[0].lat - 33.3128) < 1e-9);
  assert.equal(db[0].loc, 'US-AL');
  assert.equal(db[1].ref, 'US-3602');
});

test('parseParkDb handles quoted names with commas', () => {
  const csv = `reference,name,active,latitude,longitude\nUS-0001,"Park, With Comma",1,30.0,-88.0\n`;
  const db = POTA.parseParkDb(csv);
  assert.equal(db[0].name, 'Park, With Comma');
});

test('parseParkDb on missing required columns returns []', () => {
  assert.deepEqual(POTA.parseParkDb('a,b,c\n1,2,3\n'), []);
});
