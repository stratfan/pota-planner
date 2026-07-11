# POTA Planner v1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `pota-planner.html` — a single self-contained POTA road-trip planner with session persistence and multi-day trip splitting, per the approved spec at `docs/superpowers/specs/2026-07-10-pota-planner-v1-design.md`.

**Architecture:** One HTML file. All DOM-free logic (geocoder, CSV parsers, corridor math, day splitter, Maps URL builders, state serialization) lives between `// @LOGIC-START` and `// @LOGIC-END` markers inside the `<script>` block and registers itself on a `POTA` namespace object. A Node harness (`tests/harness.mjs`) extracts that region from the HTML and evaluates it, so pure logic gets real TDD via `node --test` with zero dependencies. DOM wiring lives after the marker and is verified manually in a browser with fixture CSVs.

**Tech Stack:** Vanilla HTML/CSS/JS. Node 18+ built-in test runner (`node --test`) for logic tests. localStorage + IndexedDB for persistence. No external JS dependencies; Google Fonts (Inter) is the only external resource.

## Global Constraints

- Single self-contained file `pota-planner.html`; must work opened via `file://`, no server, no build step.
- No external JS/CSS dependencies. Only external resource: Google Fonts Inter import; page must remain usable if it fails to load.
- All CSV parsing, distance math, and persistence happen in the browser. No data leaves the machine.
- No paid APIs. Google Maps links must work without an API key.
- Google Maps route links use **place names, never coordinates** (`?saddr=...&daddr=A+to:B+to:DEST` format); append `, USA` to park names. Never use the `?api=1` format for directions.
- All external links are plain `<a target="_blank" rel="noopener">` tags — never `window.open()`.
- Code between `// @LOGIC-START` and `// @LOGIC-END` must not reference `window`, `document`, `localStorage`, `indexedDB`, or any DOM API. Every function defined there is registered on `POTA` (e.g. `POTA.geocode = geocode;`).
- Tests run with `node --test` (Node 18+; v24 confirmed on this machine).
- localStorage key is `potaPlanner.v1` with `schemaVersion: 1`. IndexedDB database `pota-planner`, object store `kv`, park DB under key `parkDb`.
- Commit after every task with a conventional-commit message ending in the Claude co-author trailer.

---

### Task 1: Skeleton + test harness

**Files:**
- Create: `pota-planner.html`
- Create: `tests/harness.mjs`
- Test: `tests/smoke.test.mjs`

**Interfaces:**
- Produces: `pota-planner.html` with a `// @LOGIC-START` / `// @LOGIC-END` region defining `const POTA = {};`. `tests/harness.mjs` exports `POTA` — the evaluated namespace. All later logic tasks add functions inside the region and register them on `POTA`; all later tests import `{ POTA } from './harness.mjs'`.

- [ ] **Step 1: Write the failing smoke test**

`tests/smoke.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POTA } from './harness.mjs';

test('logic region evaluates and exports the POTA namespace', () => {
  assert.equal(typeof POTA, 'object');
  assert.notEqual(POTA, null);
});
```

`tests/harness.mjs`:

```js
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../pota-planner.html', import.meta.url), 'utf8');
const m = html.match(/\/\/ @LOGIC-START([\s\S]*?)\/\/ @LOGIC-END/);
if (!m) throw new Error('@LOGIC region not found in pota-planner.html');
export const POTA = new Function(`"use strict";${m[1]};return POTA;`)();
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test`
Expected: FAIL — harness throws `ENOENT` because `pota-planner.html` doesn't exist yet.

- [ ] **Step 3: Create the HTML skeleton**

`pota-planner.html`:

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>POTA Road Trip Planner</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
<style>
/* styles added in Task 7 */
body{font-family:Inter,system-ui,sans-serif;margin:0 auto;max-width:880px;padding:16px}
</style>
</head>
<body>
<h1>POTA Road Trip Planner</h1>
<p id="placeholder">UI arrives in Task 7.</p>
<script>
// @LOGIC-START
const POTA = {};
// @LOGIC-END
// Browser-only wiring goes below this line (Tasks 7–8).
</script>
</body>
</html>
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test`
Expected: PASS, 1 test.

- [ ] **Step 5: Commit**

```bash
git add pota-planner.html tests/
git commit -m "feat: skeleton HTML with testable logic region and node harness

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 2: Geocoder

**Files:**
- Modify: `pota-planner.html` (inside `@LOGIC` region)
- Test: `tests/geocode.test.mjs`

**Interfaces:**
- Consumes: `POTA` namespace from Task 1.
- Produces: `POTA.geocode(input: string) -> {lat: number, lon: number, label: string} | null`. Accepts `"City, ST"`, `"City ST"`, `"City, Full State Name"`, bare `"City"`, or direct `"lat, lon"`. Returns `null` on no match.

- [ ] **Step 1: Write the failing tests**

`tests/geocode.test.mjs`:

```js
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test`
Expected: geocode tests FAIL with `POTA.geocode is not a function`.

- [ ] **Step 3: Implement inside the `@LOGIC` region**

Insert after `const POTA = {};`:

```js
// --- Geocoder: built-in US city table, no network (Nominatim is CORS-blocked from file://) ---
const CITY_DB = {
  // AL (incl. Birmingham-area communities from the original use case)
  "birmingham al":[33.52,-86.80],"montgomery al":[32.37,-86.30],"mobile al":[30.69,-88.04],
  "huntsville al":[34.73,-86.59],"tuscaloosa al":[33.21,-87.57],"pelham al":[33.29,-86.81],
  "hoover al":[33.41,-86.81],"auburn al":[32.61,-85.48],"dothan al":[31.22,-85.39],
  "greenville al":[31.83,-86.62],"evergreen al":[31.43,-86.96],"spanish fort al":[30.67,-87.92],
  "daphne al":[30.60,-87.90],"greystone al":[33.41,-86.67],"inverness al":[33.42,-86.74],
  // AK / AZ / AR
  "anchorage ak":[61.22,-149.90],"juneau ak":[58.30,-134.42],"fairbanks ak":[64.84,-147.72],
  "phoenix az":[33.45,-112.07],"tucson az":[32.22,-110.97],"flagstaff az":[35.20,-111.65],"mesa az":[33.42,-111.83],
  "little rock ar":[34.75,-92.29],"fayetteville ar":[36.06,-94.16],"fort smith ar":[35.39,-94.40],
  // CA / CO / CT
  "los angeles ca":[34.05,-118.24],"san francisco ca":[37.77,-122.42],"san diego ca":[32.72,-117.16],
  "sacramento ca":[38.58,-121.49],"fresno ca":[36.74,-119.79],"san jose ca":[37.34,-121.89],
  "bakersfield ca":[35.37,-119.02],"redding ca":[40.59,-122.39],
  "denver co":[39.74,-104.99],"colorado springs co":[38.83,-104.82],"grand junction co":[39.06,-108.55],"fort collins co":[40.59,-105.08],
  "hartford ct":[41.77,-72.67],"new haven ct":[41.31,-72.92],"bridgeport ct":[41.19,-73.20],
  // DE / FL / GA
  "dover de":[39.16,-75.52],"wilmington de":[39.75,-75.55],
  "jacksonville fl":[30.33,-81.66],"miami fl":[25.76,-80.19],"tampa fl":[27.95,-82.46],
  "orlando fl":[28.54,-81.38],"tallahassee fl":[30.44,-84.28],"pensacola fl":[30.42,-87.22],
  "gainesville fl":[29.65,-82.32],"fort myers fl":[26.64,-81.87],
  "atlanta ga":[33.75,-84.39],"savannah ga":[32.08,-81.09],"augusta ga":[33.47,-82.01],
  "macon ga":[32.84,-83.63],"columbus ga":[32.46,-84.99],"valdosta ga":[30.83,-83.28],
  // HI / ID / IL / IN / IA
  "honolulu hi":[21.31,-157.86],
  "boise id":[43.62,-116.20],"idaho falls id":[43.49,-112.04],
  "chicago il":[41.88,-87.63],"springfield il":[39.80,-89.64],"peoria il":[40.69,-89.59],"rockford il":[42.27,-89.09],
  "indianapolis in":[39.77,-86.16],"fort wayne in":[41.08,-85.14],"evansville in":[37.97,-87.56],"south bend in":[41.68,-86.25],
  "des moines ia":[41.59,-93.62],"cedar rapids ia":[41.98,-91.67],"davenport ia":[41.52,-90.58],
  // KS / KY / LA
  "topeka ks":[39.05,-95.68],"wichita ks":[37.69,-97.34],"kansas city ks":[39.11,-94.63],
  "louisville ky":[38.25,-85.76],"lexington ky":[38.04,-84.50],"frankfort ky":[38.20,-84.87],"bowling green ky":[36.99,-86.44],
  "new orleans la":[29.95,-90.07],"baton rouge la":[30.45,-91.15],"shreveport la":[32.53,-93.75],"lafayette la":[30.22,-92.02],
  // ME / MD / MA / MI / MN
  "augusta me":[44.31,-69.78],"portland me":[43.66,-70.26],"bangor me":[44.80,-68.77],
  "annapolis md":[38.98,-76.49],"baltimore md":[39.29,-76.61],"frederick md":[39.41,-77.41],
  "boston ma":[42.36,-71.06],"worcester ma":[42.26,-71.80],"springfield ma":[42.10,-72.59],
  "detroit mi":[42.33,-83.05],"lansing mi":[42.73,-84.56],"grand rapids mi":[42.96,-85.66],
  "traverse city mi":[44.76,-85.62],"marquette mi":[46.54,-87.40],
  "minneapolis mn":[44.98,-93.27],"st paul mn":[44.95,-93.09],"duluth mn":[46.79,-92.10],"rochester mn":[44.02,-92.47],
  // MS / MO / MT / NE / NV
  "jackson ms":[32.30,-90.18],"gulfport ms":[30.37,-89.09],"hattiesburg ms":[31.33,-89.29],
  "tupelo ms":[34.26,-88.70],"meridian ms":[32.36,-88.70],
  "kansas city mo":[39.10,-94.58],"st louis mo":[38.63,-90.20],"jefferson city mo":[38.58,-92.17],"springfield mo":[37.21,-93.29],
  "helena mt":[46.59,-112.04],"billings mt":[45.78,-108.50],"missoula mt":[46.87,-113.99],"bozeman mt":[45.68,-111.04],
  "omaha ne":[41.26,-95.94],"lincoln ne":[40.81,-96.68],
  "las vegas nv":[36.17,-115.14],"reno nv":[39.53,-119.81],"carson city nv":[39.16,-119.77],
  // NH / NJ / NM / NY / NC / ND
  "concord nh":[43.21,-71.54],"manchester nh":[42.99,-71.46],
  "trenton nj":[40.22,-74.76],"newark nj":[40.74,-74.17],"atlantic city nj":[39.36,-74.42],
  "albuquerque nm":[35.08,-106.65],"santa fe nm":[35.69,-105.94],"las cruces nm":[32.31,-106.78],
  "new york ny":[40.71,-74.01],"albany ny":[42.65,-73.75],"buffalo ny":[42.89,-78.88],
  "rochester ny":[43.16,-77.61],"syracuse ny":[43.05,-76.15],
  "charlotte nc":[35.23,-80.84],"raleigh nc":[35.78,-78.64],"asheville nc":[35.60,-82.55],
  "wilmington nc":[34.23,-77.94],"greensboro nc":[36.07,-79.79],
  "bismarck nd":[46.81,-100.78],"fargo nd":[46.88,-96.79],
  // OH / OK / OR
  "columbus oh":[39.96,-83.00],"cleveland oh":[41.50,-81.69],"cincinnati oh":[39.10,-84.51],
  "toledo oh":[41.65,-83.54],"dayton oh":[39.76,-84.19],
  "oklahoma city ok":[35.47,-97.52],"tulsa ok":[36.15,-95.99],
  "portland or":[45.52,-122.68],"salem or":[44.94,-123.04],"eugene or":[44.05,-123.09],
  "bend or":[44.06,-121.31],"medford or":[42.33,-122.88],
  // PA / RI / SC / SD
  "philadelphia pa":[39.95,-75.17],"pittsburgh pa":[40.44,-80.00],"harrisburg pa":[40.27,-76.88],
  "erie pa":[42.13,-80.09],"scranton pa":[41.41,-75.66],
  "providence ri":[41.82,-71.41],
  "columbia sc":[34.00,-81.03],"charleston sc":[32.78,-79.93],"greenville sc":[34.85,-82.40],"myrtle beach sc":[33.69,-78.89],
  "pierre sd":[44.37,-100.35],"sioux falls sd":[43.55,-96.70],"rapid city sd":[44.08,-103.23],
  // TN / TX / UT / VT
  "nashville tn":[36.16,-86.78],"memphis tn":[35.15,-90.05],"knoxville tn":[35.96,-83.92],"chattanooga tn":[35.05,-85.31],
  "houston tx":[29.76,-95.37],"dallas tx":[32.78,-96.80],"austin tx":[30.27,-97.74],
  "san antonio tx":[29.42,-98.49],"el paso tx":[31.76,-106.49],"fort worth tx":[32.76,-97.33],
  "lubbock tx":[33.58,-101.86],"amarillo tx":[35.19,-101.83],"corpus christi tx":[27.80,-97.40],
  "salt lake city ut":[40.76,-111.89],"st george ut":[37.10,-113.58],"provo ut":[40.23,-111.66],
  "montpelier vt":[44.26,-72.58],"burlington vt":[44.48,-73.21],
  // VA / WA / WV / WI / WY / DC
  "richmond va":[37.54,-77.44],"virginia beach va":[36.85,-75.98],"norfolk va":[36.85,-76.29],
  "roanoke va":[37.27,-79.94],"charlottesville va":[38.03,-78.48],
  "seattle wa":[47.61,-122.33],"spokane wa":[47.66,-117.43],"olympia wa":[47.04,-122.90],
  "tacoma wa":[47.25,-122.44],"vancouver wa":[45.63,-122.66],
  "charleston wv":[38.35,-81.63],"morgantown wv":[39.63,-79.96],
  "milwaukee wi":[43.04,-87.91],"madison wi":[43.07,-89.40],"green bay wi":[44.51,-88.01],
  "cheyenne wy":[41.14,-104.82],"casper wy":[42.87,-106.31],"jackson wy":[43.48,-110.76],
  "washington dc":[38.91,-77.04]
};

const STATE_NAMES = {
  "alabama":"al","alaska":"ak","arizona":"az","arkansas":"ar","california":"ca","colorado":"co",
  "connecticut":"ct","delaware":"de","florida":"fl","georgia":"ga","hawaii":"hi","idaho":"id",
  "illinois":"il","indiana":"in","iowa":"ia","kansas":"ks","kentucky":"ky","louisiana":"la",
  "maine":"me","maryland":"md","massachusetts":"ma","michigan":"mi","minnesota":"mn",
  "mississippi":"ms","missouri":"mo","montana":"mt","nebraska":"ne","nevada":"nv",
  "new hampshire":"nh","new jersey":"nj","new mexico":"nm","new york":"ny",
  "north carolina":"nc","north dakota":"nd","ohio":"oh","oklahoma":"ok","oregon":"or",
  "pennsylvania":"pa","rhode island":"ri","south carolina":"sc","south dakota":"sd",
  "tennessee":"tn","texas":"tx","utah":"ut","vermont":"vt","virginia":"va","washington":"wa",
  "west virginia":"wv","wisconsin":"wi","wyoming":"wy","district of columbia":"dc"
};
// Longest names first so "west virginia" wins over "virginia".
const STATE_NAMES_BY_LENGTH = Object.keys(STATE_NAMES).sort((a, b) => b.length - a.length);

function geocode(input) {
  const raw = (input || '').trim();
  if (!raw) return null;
  const ll = raw.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (ll) {
    const lat = parseFloat(ll[1]), lon = parseFloat(ll[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return { lat, lon, label: raw };
    return null;
  }
  let s = raw.toLowerCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();
  for (const name of STATE_NAMES_BY_LENGTH) {
    if (s.endsWith(' ' + name)) {
      s = s.slice(0, s.length - name.length).trim() + ' ' + STATE_NAMES[name];
      break;
    }
  }
  if (CITY_DB[s]) return { lat: CITY_DB[s][0], lon: CITY_DB[s][1], label: raw };
  const hit = Object.keys(CITY_DB).find(k => k.startsWith(s + ' '));
  if (hit) return { lat: CITY_DB[hit][0], lon: CITY_DB[hit][1], label: raw };
  return null;
}
POTA.geocode = geocode;
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test`
Expected: PASS (smoke + 8 geocode tests).

- [ ] **Step 5: Commit**

```bash
git add pota-planner.html tests/geocode.test.mjs
git commit -m "feat: built-in US city geocoder with lat/lon fallback

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 3: CSV parsers

**Files:**
- Modify: `pota-planner.html` (inside `@LOGIC` region)
- Test: `tests/csv.test.mjs`

**Interfaces:**
- Consumes: `POTA` namespace.
- Produces:
  - `POTA.parseParkRefs(text: string) -> Array<{ref: string, name: string}>` — dedup'd park references from activator/hunter CSVs; finds refs in a `reference` header column or anywhere in the row.
  - `POTA.parseParkDb(text: string) -> Array<{ref, name, lat, lon, activations: number|null, loc: string}>` — the full park database; skips inactive rows and rows without valid coordinates.

- [ ] **Step 1: Write the failing tests**

`tests/csv.test.mjs`:

```js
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test`
Expected: csv tests FAIL with `POTA.parseParkRefs is not a function`.

- [ ] **Step 3: Implement inside the `@LOGIC` region**

Insert before the closing `// @LOGIC-END`:

```js
// --- CSV parsing (tolerant of pota.app export variations) ---
const REF_RE = /\b([A-Z]{1,2}-\d{4,5})\b/;

function parseCsvLine(line) {
  const out = []; let cur = '', inQ = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQ) {
      if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else inQ = false; }
      else cur += c;
    }
    else if (c === '"') inQ = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

function parseParkRefs(text) {
  const lines = (text || '').split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return [];
  const header = parseCsvLine(lines[0]).map(h => h.trim().toLowerCase());
  const refCol = header.findIndex(h => h.includes('reference'));
  const nameCol = header.findIndex(h => h === 'name' || h.includes('park name') || h === 'park');
  const seen = new Set(); const out = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = parseCsvLine(lines[i]);
    let ref = null;
    if (refCol >= 0 && cells[refCol]) {
      const m = cells[refCol].trim().toUpperCase().match(REF_RE);
      if (m) ref = m[1];
    }
    if (!ref) {
      const m = lines[i].toUpperCase().match(REF_RE);
      if (m) ref = m[1];
    }
    if (ref && !seen.has(ref)) {
      seen.add(ref);
      out.push({ ref, name: nameCol >= 0 ? (cells[nameCol] || '').trim() : '' });
    }
  }
  return out;
}

function parseParkDb(text) {
  const lines = (text || '').split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return [];
  const header = parseCsvLine(lines[0]).map(h => h.trim().toLowerCase());
  const iRef = header.findIndex(h => h.includes('reference'));
  const iName = header.findIndex(h => h === 'name');
  const iLat = header.findIndex(h => h.startsWith('lat'));
  const iLon = header.findIndex(h => h.startsWith('lon'));
  const iActive = header.findIndex(h => h === 'active');
  const iActs = header.findIndex(h => h.includes('activation'));
  const iLoc = header.findIndex(h => h.includes('locationdesc'));
  if (iRef < 0 || iLat < 0 || iLon < 0) return [];
  const out = [];
  for (let i = 1; i < lines.length; i++) {
    const c = parseCsvLine(lines[i]);
    const m = (c[iRef] || '').trim().toUpperCase().match(REF_RE);
    const lat = parseFloat(c[iLat]), lon = parseFloat(c[iLon]);
    if (!m || !isFinite(lat) || !isFinite(lon)) continue;
    if (iActive >= 0 && (c[iActive] || '').trim() === '0') continue;
    out.push({
      ref: m[1], name: (c[iName] || '').trim(), lat, lon,
      activations: iActs >= 0 ? (parseInt(c[iActs], 10) || 0) : null,
      loc: iLoc >= 0 ? (c[iLoc] || '').trim() : ''
    });
  }
  return out;
}
POTA.parseCsvLine = parseCsvLine;
POTA.parseParkRefs = parseParkRefs;
POTA.parseParkDb = parseParkDb;
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test`
Expected: PASS (all tests so far).

- [ ] **Step 5: Commit**

```bash
git add pota-planner.html tests/csv.test.mjs
git commit -m "feat: tolerant CSV parsers for activator/hunter exports and park database

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 4: Corridor calculation, flags, and status

**Files:**
- Modify: `pota-planner.html` (inside `@LOGIC` region)
- Test: `tests/corridor.test.mjs`

**Interfaces:**
- Consumes: `POTA` namespace.
- Produces:
  - `POTA.haversineMi(lat1, lon1, lat2, lon2) -> number` (statute miles)
  - `POTA.corridorWaypoints(o: {lat,lon}, d: {lat,lon}, n = 30) -> Array<[lat, lon]>`
  - `POTA.findParksInRange(parkDb, o, d, maxMi) -> Array<{...park, distMi: number}>` sorted north→south
  - `POTA.inferFlags(name: string) -> string[]` (`'boat access?'`, `'day-use only'`)
  - `POTA.parkStatus(ref, activatedSet: Set, huntedSet: Set) -> 'activated'|'hunted'|'needed'`

- [ ] **Step 1: Write the failing tests**

`tests/corridor.test.mjs`:

```js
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test`
Expected: corridor tests FAIL with `POTA.haversineMi is not a function`.

- [ ] **Step 3: Implement inside the `@LOGIC` region**

Insert before `// @LOGIC-END`:

```js
// --- Corridor math ---
function haversineMi(lat1, lon1, lat2, lon2) {
  const R = 3958.8, toR = d => d * Math.PI / 180;
  const dLat = toR(lat2 - lat1), dLon = toR(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(toR(lat1)) * Math.cos(toR(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function corridorWaypoints(o, d, n = 30) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push([o.lat + (d.lat - o.lat) * t, o.lon + (d.lon - o.lon) * t]);
  }
  return pts;
}

function findParksInRange(parkDb, o, d, maxMi) {
  const wps = corridorWaypoints(o, d);
  const latPad = maxMi / 69 + 0.05;
  const midLatRad = ((o.lat + d.lat) / 2) * Math.PI / 180;
  const lonPad = maxMi / (69 * Math.max(0.2, Math.cos(midLatRad))) + 0.05;
  const minLat = Math.min(o.lat, d.lat) - latPad, maxLat = Math.max(o.lat, d.lat) + latPad;
  const minLon = Math.min(o.lon, d.lon) - lonPad, maxLon = Math.max(o.lon, d.lon) + lonPad;
  const out = [];
  for (const p of parkDb) {
    if (p.lat < minLat || p.lat > maxLat || p.lon < minLon || p.lon > maxLon) continue;
    let best = Infinity;
    for (const [la, lo] of wps) {
      const dmi = haversineMi(p.lat, p.lon, la, lo);
      if (dmi < best) best = dmi;
    }
    if (best <= maxMi) out.push({ ...p, distMi: Math.round(best * 10) / 10 });
  }
  out.sort((a, b) => b.lat - a.lat);
  return out;
}

// --- Heuristic flags (keyword-based; kept conservative after the "Darter" false positive) ---
function inferFlags(name) {
  const n = (name || '').toLowerCase();
  const flags = [];
  if (/\b(island|marsh|delta|bayou)\b/.test(n)) flags.push('boat access?');
  if (/(historic|monument|memorial|museum|battlefield)/.test(n)) flags.push('day-use only');
  return flags;
}

function parkStatus(ref, activatedSet, huntedSet) {
  if (activatedSet.has(ref)) return 'activated';
  if (huntedSet.has(ref)) return 'hunted';
  return 'needed';
}
POTA.haversineMi = haversineMi;
POTA.corridorWaypoints = corridorWaypoints;
POTA.findParksInRange = findParksInRange;
POTA.inferFlags = inferFlags;
POTA.parkStatus = parkStatus;
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add pota-planner.html tests/corridor.test.mjs
git commit -m "feat: corridor distance calc, keyword flags, park status

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 5: Maps URLs, day splitter, pairs, travel-plan prompt

**Files:**
- Modify: `pota-planner.html` (inside `@LOGIC` region)
- Test: `tests/plan.test.mjs`

**Interfaces:**
- Consumes: `POTA.haversineMi` from Task 4.
- Produces:
  - `POTA.buildRouteUrl(originLabel, destLabel, parkNames: string[]) -> string | null` (null when >10 waypoints)
  - `POTA.buildParkSearchUrl(name) -> string`
  - `POTA.splitIntoDays(stops, opts) -> Array<{stops: [...], hours: number, flags: string[]}>` where `stops` items are `{ref, name, lat, lon, distMi, ...}` sorted north→south and `opts = {originGeo, destGeo, dwellMin, maxHours}`. Each returned stop gains `legHours`.
  - `POTA.findPairs(stops) -> Set<ref>` (parks within 3 mi of another)
  - `POTA.buildTravelPlanPrompt({origin, destination, departure, dwellMin, days}) -> string`

- [ ] **Step 1: Write the failing tests**

`tests/plan.test.mjs`:

```js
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
    days: [{ hours: 4.5, stops: [{ ref: 'US-4946', name: 'Oak Mountain State Park', distMi: 2.1, flags: [] }] }]
  });
  assert.ok(prompt.includes('US-4946'));
  assert.ok(prompt.includes('Day 1'));
  assert.ok(prompt.includes('60 minutes'));
  assert.ok(prompt.includes('do not re-split'));
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test`
Expected: plan tests FAIL with `POTA.buildRouteUrl is not a function`.

- [ ] **Step 3: Implement inside the `@LOGIC` region**

Insert before `// @LOGIC-END`:

```js
// --- Google Maps URLs: names only. Encoded lat/lon gets reverse-geocoded into
// arbitrary street addresses, and ?api=1 silently requires a paid key. ---
function buildRouteUrl(originLabel, destLabel, parkNames) {
  if (parkNames.length > 10) return null;
  const enc = encodeURIComponent;
  const chain = [...parkNames.map(n => n + ', USA'), destLabel].map(enc).join('+to:');
  return `https://maps.google.com/maps?saddr=${enc(originLabel)}&daddr=${chain}`;
}

function buildParkSearchUrl(name) {
  return `https://www.google.com/maps/search/?query=${encodeURIComponent(name + ', USA')}`;
}

// --- Day splitting: greedy north-to-south walk against a daily hour budget.
// Estimates: corridor legs at 55 mph over straight-line x1.2; detours at 40 mph out-and-back. ---
function splitIntoDays(stops, opts) {
  const days = [];
  let cur = null;
  let prev = opts.originGeo;
  for (const s of stops) {
    const corridorMi = haversineMi(prev.lat, prev.lon, s.lat, s.lon) * 1.2;
    const stopH = corridorMi / 55 + (s.distMi * 2) / 40 + opts.dwellMin / 60;
    if (!cur || (cur.hours + stopH > opts.maxHours && cur.stops.length > 0)) {
      cur = { stops: [], hours: 0, flags: [] };
      days.push(cur);
    }
    if (stopH > opts.maxHours) cur.flags.push(`${s.ref} alone exceeds the daily budget (~${Math.round(stopH * 10) / 10} h)`);
    cur.stops.push({ ...s, legHours: Math.round(stopH * 10) / 10 });
    cur.hours = Math.round((cur.hours + stopH) * 10) / 10;
    prev = s;
  }
  if (days.length) {
    const last = days[days.length - 1];
    const end = last.stops[last.stops.length - 1];
    const finalH = haversineMi(end.lat, end.lon, opts.destGeo.lat, opts.destGeo.lon) * 1.2 / 55;
    last.hours = Math.round((last.hours + finalH) * 10) / 10;
  }
  return days;
}

function findPairs(stops) {
  const pairs = new Set();
  for (let i = 0; i < stops.length; i++)
    for (let j = i + 1; j < stops.length; j++)
      if (haversineMi(stops[i].lat, stops[i].lon, stops[j].lat, stops[j].lon) <= 3) {
        pairs.add(stops[i].ref); pairs.add(stops[j].ref);
      }
  return pairs;
}

function buildTravelPlanPrompt(o) {
  const lines = [];
  lines.push(`I'm driving from ${o.origin} to ${o.destination}, departing ${o.departure || 'in the morning'}. I plan about ${o.dwellMin} minutes per POTA activation.`);
  lines.push(`I have grouped my needed parks into ${o.days.length} day(s) below. Keep these day groupings exactly as given — do not re-split them.`);
  o.days.forEach((d, i) => {
    lines.push(`Day ${i + 1} (~${d.hours} h estimated):`);
    d.stops.forEach(s => lines.push(
      `- ${s.name} (${s.ref}) ~${s.distMi} mi off route${s.flags && s.flags.length ? ' [' + s.flags.join(', ') + ']' : ''}`));
  });
  lines.push('Please build a numbered driving itinerary with estimated arrival times at each stop, pair parks that share an exit, include activation tips for each park, and flag access or daylight concerns.');
  return lines.join('\n');
}
POTA.buildRouteUrl = buildRouteUrl;
POTA.buildParkSearchUrl = buildParkSearchUrl;
POTA.splitIntoDays = splitIntoDays;
POTA.findPairs = findPairs;
POTA.buildTravelPlanPrompt = buildTravelPlanPrompt;
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add pota-planner.html tests/plan.test.mjs
git commit -m "feat: maps URL builders, greedy day splitter, travel plan prompt

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 6: State serialization

**Files:**
- Modify: `pota-planner.html` (inside `@LOGIC` region)
- Test: `tests/persist.test.mjs`

**Interfaces:**
- Consumes: `POTA` namespace.
- Produces:
  - `POTA.serializeState(state) -> string` — JSON with `schemaVersion: 1` and `savedAt` ISO timestamp; includes `origin, destination, departure, dwellMin, maxHoursPerDay, detourMi, activated, hunted, results, originGeo, destGeo, deselected`. **Never includes `parkDb`** (that lives in IndexedDB).
  - `POTA.deserializeState(json: string | null) -> object | null` — null on parse failure, wrong/missing `schemaVersion`, or missing required arrays.

- [ ] **Step 1: Write the failing tests**

`tests/persist.test.mjs`:

```js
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test`
Expected: persist tests FAIL with `POTA.serializeState is not a function`.

- [ ] **Step 3: Implement inside the `@LOGIC` region**

Insert before `// @LOGIC-END`:

```js
// --- Session persistence (pure part). parkDb is excluded: it goes to IndexedDB. ---
function serializeState(state) {
  return JSON.stringify({
    schemaVersion: 1,
    savedAt: new Date().toISOString(),
    origin: state.origin, destination: state.destination, departure: state.departure,
    dwellMin: state.dwellMin, maxHoursPerDay: state.maxHoursPerDay, detourMi: state.detourMi,
    activated: state.activated, hunted: state.hunted, results: state.results,
    originGeo: state.originGeo, destGeo: state.destGeo, deselected: state.deselected
  });
}

function deserializeState(json) {
  try {
    const o = JSON.parse(json);
    if (!o || o.schemaVersion !== 1) return null;
    if (!Array.isArray(o.results) || !Array.isArray(o.activated) || !Array.isArray(o.hunted)) return null;
    if (!Array.isArray(o.deselected)) o.deselected = [];
    return o;
  } catch (e) {
    return null;
  }
}
POTA.serializeState = serializeState;
POTA.deserializeState = deserializeState;
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test`
Expected: PASS — full suite green (5 test files).

- [ ] **Step 5: Commit**

```bash
git add pota-planner.html tests/persist.test.mjs
git commit -m "feat: versioned state serialization for session persistence

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 7: UI — inputs, uploads, park list

**Files:**
- Modify: `pota-planner.html` (`<style>` block, `<body>` markup, wiring script after `@LOGIC-END`)
- Create: `tests/fixtures/sample_activator.csv`, `tests/fixtures/sample_hunter.csv`, `tests/fixtures/sample_all_parks.csv`

**Interfaces:**
- Consumes: every `POTA.*` function from Tasks 2–6.
- Produces: a browser-global `state` object and functions `renderResults()`, `saveSoon()`, `setStatus(id, msg, ok)`, `esc(s)`, `maybeEnableFind()`, `idbPut(key, val)`, `idbGet(key)`, `idbClear()`, `onParkDbText(text, how)` — Task 8 wires the route selector, restore banner, and reset on top of these, plus a `renderDays()` stub Task 8 replaces.

- [ ] **Step 1: Create manual-test fixtures**

`tests/fixtures/sample_activator.csv`:

```csv
Reference,Park Name,First QSO Date,QSOs
US-4946,"Oak Mountain State Park",2024-05-01,44
US-4473,"Meaher State Park",2024-06-02,12
```

`tests/fixtures/sample_hunter.csv`:

```csv
Reference,Park Name,QSOs
US-3602,"Birmingham Civil Rights National Monument",3
```

`tests/fixtures/sample_all_parks.csv`:

```csv
reference,name,active,entityId,locationDesc,latitude,longitude,grid
US-4946,"Oak Mountain State Park",1,291,US-AL,33.3128,-86.7622,EM63
US-3602,"Birmingham Civil Rights National Monument",1,291,US-AL,33.5186,-86.8145,EM63
US-0160,"Watercress Darter National Wildlife Refuge",1,291,US-AL,33.3510,-86.9770,EM63
US-12517,"Confederate Memorial Park Historic Site",1,291,US-AL,32.9370,-86.6210,EM62
US-3310,"Conecuh National Forest",1,291,US-AL,31.0900,-86.5500,EM61
US-3699,"Mobile-Tensaw Delta Wildlife Management Area",1,291,US-AL,30.9900,-87.9300,EM60
US-11292,"Historic Blakeley State Park Historic Site",1,291,US-AL,30.7400,-87.9000,EM50
US-4473,"Meaher State Park",1,291,US-AL,30.6690,-87.9360,EM50
US-9998,"Yellowstone-ish Far Away Park",1,291,US-WY,44.6000,-110.5000,DN44
```

- [ ] **Step 2: Replace the `<style>` block**

```html
<style>
:root{--bg:#f6f7f9;--card:#fff;--ink:#1a202c;--mut:#64748b;--acc:#2563eb;--ok:#16a34a;--warn:#d97706;--bad:#dc2626;--line:#e2e8f0}
*{box-sizing:border-box}
body{margin:0;font-family:Inter,system-ui,sans-serif;background:var(--bg);color:var(--ink);line-height:1.5}
.wrap{max-width:880px;margin:0 auto;padding:16px}
h1{font-size:1.5rem;margin:.2rem 0}
h2{font-size:1.05rem;margin:0 0 6px}
section{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;margin:14px 0}
label{display:block;font-weight:600;font-size:.85rem;margin:.6rem 0 .2rem}
input[type=text],input[type=datetime-local],input[type=number],textarea{width:100%;padding:8px 10px;border:1px solid var(--line);border-radius:8px;font:inherit}
input[type=range]{width:100%}
textarea{min-height:90px}
.hint{color:var(--mut);font-size:.8rem}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:12px}
@media(max-width:640px){.grid2{grid-template-columns:1fr}}
button{font:inherit;border:0;border-radius:8px;padding:10px 16px;cursor:pointer;background:var(--acc);color:#fff}
button.ghost{background:#eef2ff;color:var(--acc)}
button.danger{background:#fee2e2;color:var(--bad)}
button:disabled{opacity:.45;cursor:not-allowed}
.drop{border:2px dashed var(--line);border-radius:10px;padding:14px;text-align:center;color:var(--mut);cursor:pointer;margin:6px 0}
.drop.ok{border-color:var(--ok);color:var(--ok)}
.badge{display:inline-block;font-size:.72rem;font-weight:600;padding:2px 8px;border-radius:999px;margin-right:6px}
.b-need{background:#fee2e2;color:var(--bad)}.b-act{background:#dcfce7;color:var(--ok)}
.b-hunt{background:#fef3c7;color:var(--warn)}.b-flag{background:#f1f5f9;color:var(--mut)}
.dist-g{color:var(--ok)}.dist-y{color:var(--warn)}.dist-x{color:var(--mut)}
.card{border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin:8px 0;display:flex;justify-content:space-between;gap:10px;align-items:center}
.card.off{opacity:.5}
.tabs button{background:#eef2ff;color:var(--acc);margin:0 6px 6px 0;padding:6px 12px}
.tabs button.on{background:var(--acc);color:#fff}
.stats{display:flex;gap:18px;flex-wrap:wrap;font-size:.9rem;color:var(--mut);margin:6px 0}
.banner{background:#eef2ff;border:1px solid var(--acc);border-radius:10px;padding:12px;margin:14px 0;display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap}
.dayhead{margin:16px 0 4px;font-weight:700}
.err{color:var(--bad);font-size:.85rem}
.ok-msg{color:var(--ok);font-size:.85rem}
a{color:var(--acc)}
</style>
```

- [ ] **Step 3: Replace the `<body>` content (keep the existing `<script>` tag and its contents at the end)**

```html
<div class="wrap">
<h1>POTA Road Trip Planner</h1>
<p class="hint">Plan Parks on the Air activations along a driving route. All data stays in your browser.
Saved sessions are tied to this file's location — moving or renaming the file starts fresh.</p>

<div class="banner" id="restoreBanner" hidden>
  <span id="restoreText"></span>
  <span><button id="btnRestore">Restore</button> <button class="ghost" id="btnFresh">Start Fresh</button></span>
</div>

<section id="secRoute">
  <h2>1. Route &amp; preferences</h2>
  <div class="grid2">
    <div><label for="inOrigin">Start location</label>
      <input type="text" id="inOrigin" placeholder="Greystone, AL">
      <div class="hint">"City, ST", "City, State Name", or "lat, lon"</div></div>
    <div><label for="inDest">Destination</label>
      <input type="text" id="inDest" placeholder="Mobile, AL"></div>
  </div>
  <div class="grid2">
    <div><label for="inDepart">Departure</label><input type="datetime-local" id="inDepart"></div>
    <div><label for="inDwell">Minutes per activation</label><input type="number" id="inDwell" value="60" min="15" step="15"></div>
  </div>
  <div class="grid2">
    <div><label for="inMaxH">Max hours per day</label><input type="number" id="inMaxH" value="8" min="2" max="16" step="0.5"></div>
    <div><label for="inDetour">Max detour: <span id="detourVal">15 mi</span></label>
      <input type="range" id="inDetour" min="5" max="50" value="15"></div>
  </div>
</section>

<section id="secUploads">
  <h2>2. Your POTA data</h2>
  <label>Activated parks (required)</label>
  <div class="hint">Log into pota.app → click your callsign → My Stats → Export CSV → download <strong>activator_parks.csv</strong></div>
  <div class="drop" id="dropAct">Drop activator_parks.csv here or click to browse</div>
  <input type="file" id="fileAct" accept=".csv,text/csv" hidden>
  <div class="hint" id="actStatus"></div>

  <label>Hunted parks (optional)</label>
  <div class="hint">Same page → export <strong>hunter_parks.csv</strong></div>
  <div class="drop" id="dropHunt">Drop hunter_parks.csv here or click to browse</div>
  <input type="file" id="fileHunt" accept=".csv,text/csv" hidden>
  <div class="hint" id="huntStatus"></div>

  <label>Full POTA park database (required)</label>
  <div class="hint">Download from <a href="https://pota.app/all_parks_ext.csv" target="_blank" rel="noopener">pota.app/all_parks_ext.csv</a> (File → Save As), then upload — or paste its contents below. Cached in your browser after first load.</div>
  <div class="drop" id="dropDb">Drop all_parks_ext.csv here or click to browse</div>
  <input type="file" id="fileDb" accept=".csv,text/csv" hidden>
  <button class="ghost" id="btnFetchDb">Try fetching from pota.app</button>
  <textarea id="pasteDb" placeholder="…or paste all_parks_ext.csv contents here"></textarea>
  <button class="ghost" id="btnPasteDb">Use pasted CSV</button>
  <div class="hint" id="dbStatus"></div>
  <div class="err" id="persistNote" hidden>Saving is unavailable in this browser (private mode?). The tool still works; it just won't remember your session.</div>
</section>

<button id="btnFind" disabled>Find Parks Along the Way</button>
<div class="hint" id="findStatus"></div>

<section id="secResults" hidden>
  <h2>3. Parks along your route</h2>
  <div class="stats" id="resultStats"></div>
  <div class="tabs" id="filterTabs">
    <button data-f="all">All</button>
    <button data-f="needed" class="on">Still Needed</button>
    <button data-f="activated">Activated</button>
    <button data-f="hunted">Hunted Not Activated</button>
  </div>
  <div id="parkList"></div>
</section>

<section id="secDays" hidden>
  <h2>4. Route selector &amp; day plan</h2>
  <p class="hint">Click a stop to include or exclude it. Drive times are rough estimates (55 mph corridor, 40 mph detours).</p>
  <div class="stats" id="dayStats"></div>
  <p><button class="ghost" id="btnApplyRec">Apply recommended removals</button>
     <button class="ghost" id="btnAllStops">Reset to all stops</button></p>
  <div id="dayGroups"></div>
  <div id="excludedWrap" hidden><div class="dayhead">Excluded stops (click to re-include)</div><div id="excludedList"></div></div>
</section>

<section id="secPlan" hidden>
  <h2>5. Travel plan prompt</h2>
  <p class="hint">Copy this into claude.ai to get a narrated itinerary with arrival times and activation tips.</p>
  <textarea id="planText" readonly></textarea>
  <p><button id="btnCopyPlan">Copy to clipboard</button> <span class="ok-msg" id="copyStatus"></span></p>
</section>

<p><button class="danger" id="btnReset">Reset / Start Over</button></p>
</div>
```

- [ ] **Step 4: Add wiring script after `// @LOGIC-END`**

Replace the comment line `// Browser-only wiring goes below this line (Tasks 7–8).` with:

```js
// ---------- Browser-only wiring ----------
const $ = id => document.getElementById(id);
const state = {
  origin: '', destination: '', departure: '', dwellMin: 60, maxHoursPerDay: 8, detourMi: 15,
  activated: [], hunted: [], parkDb: [], results: [],
  originGeo: null, destGeo: null, deselected: [], filter: 'needed'
};

function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function setStatus(id, msg, ok) { const el = $(id); el.textContent = msg; el.className = ok ? 'ok-msg' : 'err'; }

// IndexedDB helpers (park DB is too big for localStorage)
function idbOpen() {
  return new Promise((res, rej) => {
    const q = indexedDB.open('pota-planner', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('kv');
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
}
async function idbPut(key, val) {
  const db = await idbOpen();
  return new Promise((res, rej) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(val, key);
    tx.oncomplete = res; tx.onerror = () => rej(tx.error);
  });
}
async function idbGet(key) {
  const db = await idbOpen();
  return new Promise((res, rej) => {
    const q = db.transaction('kv', 'readonly').objectStore('kv').get(key);
    q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
  });
}
async function idbClear() {
  const db = await idbOpen();
  return new Promise((res, rej) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').clear();
    tx.oncomplete = res; tx.onerror = () => rej(tx.error);
  });
}

// Debounced auto-save of session state
let saveTimer = null;
function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem('potaPlanner.v1', serializeState(state)); }
    catch (e) { $('persistNote').hidden = false; }
  }, 500);
}

function readFileText(file, cb) {
  const r = new FileReader();
  r.onload = () => cb(r.result);
  r.onerror = () => cb(null);
  r.readAsText(file);
}

function bindUpload(dropId, inputId, handler) {
  const drop = $(dropId), input = $(inputId);
  drop.addEventListener('click', () => input.click());
  drop.addEventListener('dragover', e => e.preventDefault());
  drop.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files[0]) handler(e.dataTransfer.files[0]); });
  input.addEventListener('change', () => { if (input.files[0]) handler(input.files[0]); });
}

function maybeEnableFind() { $('btnFind').disabled = !(state.activated.length && state.parkDb.length); }

function onActivatorFile(file) {
  setStatus('actStatus', 'Parsing…', true);
  readFileText(file, text => {
    if (text == null) return setStatus('actStatus', 'Could not read file.', false);
    state.activated = parseParkRefs(text);
    if (!state.activated.length) return setStatus('actStatus', 'No park references found — expected activator_parks.csv from pota.app My Stats.', false);
    $('dropAct').classList.add('ok');
    setStatus('actStatus', `${state.activated.length} activated parks loaded`, true);
    maybeEnableFind(); saveSoon();
  });
}

function onHunterFile(file) {
  setStatus('huntStatus', 'Parsing…', true);
  readFileText(file, text => {
    if (text == null) return setStatus('huntStatus', 'Could not read file.', false);
    state.hunted = parseParkRefs(text);
    if (!state.hunted.length) return setStatus('huntStatus', 'No park references found in that file.', false);
    $('dropHunt').classList.add('ok');
    setStatus('huntStatus', `${state.hunted.length} hunted parks loaded`, true);
    saveSoon();
  });
}

function onParkDbText(text, how) {
  state.parkDb = parseParkDb(text);
  if (!state.parkDb.length) return setStatus('dbStatus', 'Could not parse park database — expected all_parks_ext.csv with reference/latitude/longitude columns.', false);
  $('dropDb').classList.add('ok');
  setStatus('dbStatus', `${state.parkDb.length} parks loaded (${how} ${new Date().toISOString().slice(0, 10)})`, true);
  idbPut('parkDb', { rows: state.parkDb, fetchedAt: Date.now() }).catch(() => { $('persistNote').hidden = false; });
  maybeEnableFind();
}

async function tryFetchDb() {
  setStatus('dbStatus', 'Fetching from pota.app…', true);
  try {
    const res = await fetch('https://pota.app/all_parks_ext.csv');
    if (!res.ok) throw new Error(res.status);
    onParkDbText(await res.text(), 'fetched');
  } catch (e) {
    setStatus('dbStatus', 'Fetch blocked (expected when opened as a local file) — upload or paste the CSV instead.', false);
  }
}

function onFind() {
  state.origin = $('inOrigin').value; state.destination = $('inDest').value;
  state.departure = $('inDepart').value;
  state.dwellMin = +$('inDwell').value || 60;
  state.maxHoursPerDay = +$('inMaxH').value || 8;
  state.detourMi = +$('inDetour').value;
  const o = geocode(state.origin), d = geocode(state.destination);
  if (!o) return setStatus('findStatus', 'Start location not recognized. Try "City, ST" or "lat, lon".', false);
  if (!d) return setStatus('findStatus', 'Destination not recognized. Try "City, ST" or "lat, lon".', false);
  state.originGeo = o; state.destGeo = d;
  const actSet = new Set(state.activated.map(p => p.ref));
  const huntSet = new Set(state.hunted.map(p => p.ref));
  state.results = findParksInRange(state.parkDb, o, d, state.detourMi)
    .map(p => ({ ...p, status: parkStatus(p.ref, actSet, huntSet), flags: inferFlags(p.name) }));
  state.deselected = [];
  if (!state.results.length) setStatus('findStatus', 'No parks in range — try widening the detour slider.', false);
  else setStatus('findStatus', `${state.results.length} parks within ${state.detourMi} mi of the route`, true);
  renderResults(); renderDays(); saveSoon();
}

function renderResults() {
  const sec = $('secResults');
  if (!state.results.length) { sec.hidden = true; return; }
  sec.hidden = false;
  document.querySelectorAll('#filterTabs button').forEach(b => b.classList.toggle('on', b.dataset.f === state.filter));
  const nAct = state.results.filter(p => p.status === 'activated').length;
  const nNeed = state.results.filter(p => p.status === 'needed').length;
  $('resultStats').textContent = `${state.results.length} in range · ${nAct} activated · ${nNeed} still needed`;
  const shown = state.results.filter(p => state.filter === 'all' ? true : p.status === state.filter);
  const list = $('parkList'); list.innerHTML = '';
  for (const p of shown) {
    const div = document.createElement('div'); div.className = 'card';
    const badge = p.status === 'activated' ? '<span class="badge b-act">Activated</span>'
      : p.status === 'hunted' ? '<span class="badge b-hunt">Hunted</span>'
      : '<span class="badge b-need">Still Needed</span>';
    const distCls = p.distMi <= 10 ? 'dist-g' : p.distMi <= 20 ? 'dist-y' : 'dist-x';
    const flags = p.flags.map(f => `<span class="badge b-flag">${esc(f)}</span>`).join('');
    const acts = p.activations != null ? ` · ${p.activations} activations` : '';
    div.innerHTML = `<div>
      <a href="https://pota.app/#/park/${esc(p.ref)}" target="_blank" rel="noopener">${esc(p.name)}</a>
      <div class="hint">${esc(p.ref)}${acts} · <span class="${distCls}">~${p.distMi} mi off</span></div>
      <div>${badge}${flags}</div></div>
      <a href="${buildParkSearchUrl(p.name)}" target="_blank" rel="noopener">Map ↗</a>`;
    list.appendChild(div);
  }
}

function renderDays() { /* replaced in Task 8 */ }

function initUI() {
  bindUpload('dropAct', 'fileAct', onActivatorFile);
  bindUpload('dropHunt', 'fileHunt', onHunterFile);
  bindUpload('dropDb', 'fileDb', f => { setStatus('dbStatus', 'Parsing…', true); readFileText(f, t => t == null ? setStatus('dbStatus', 'Could not read file.', false) : onParkDbText(t, 'uploaded')); });
  $('btnFetchDb').addEventListener('click', tryFetchDb);
  $('btnPasteDb').addEventListener('click', () => onParkDbText($('pasteDb').value, 'pasted'));
  $('inDetour').addEventListener('input', () => { $('detourVal').textContent = $('inDetour').value + ' mi'; });
  $('btnFind').addEventListener('click', onFind);
  document.querySelectorAll('#filterTabs button').forEach(b =>
    b.addEventListener('click', () => { state.filter = b.dataset.f; renderResults(); }));
}
document.addEventListener('DOMContentLoaded', initUI);
```

Also delete the `<p id="placeholder">…</p>` line if it survived Step 3.

- [ ] **Step 5: Run the full test suite (regression check)**

Run: `node --test`
Expected: PASS — the logic region is unchanged; wiring lives outside it.

- [ ] **Step 6: Manual browser verification**

Run: `open pota-planner.html`

Check:
1. Page renders: route inputs, three upload boxes, disabled Find button.
2. Upload `tests/fixtures/sample_activator.csv` → "2 activated parks loaded", box turns green.
3. Upload `tests/fixtures/sample_hunter.csv` → "1 hunted parks loaded".
4. Upload `tests/fixtures/sample_all_parks.csv` → "9 parks loaded", Find button enables.
5. Click "Try fetching from pota.app" → status shows the expected blocked-fetch message (or loads if CORS allows).
6. Enter "Birmingham, AL" → "Mobile, AL", click Find → 6 parks listed (Yellowstone-ish excluded; Conecuh NF and Confederate Memorial are >15 mi from the straight-line corridor, which cuts west of the real I-65 route — a known v1 approximation), sorted north to south; Oak Mountain and Meaher show **Activated**, Birmingham Civil Rights shows **Hunted** on the All tab and appears under "Hunted Not Activated"; Mobile-Tensaw Delta shows `boat access?`; the monument/historic parks show `day-use only`; Watercress Darter shows no flags.
7. Filter tabs switch correctly; default is Still Needed.
8. Each park's name links to pota.app and "Map ↗" opens a Google Maps pin by name.
9. Bad origin ("Nowheresville, ZZ") → inline error naming accepted formats.

- [ ] **Step 7: Commit**

```bash
git add pota-planner.html tests/fixtures/
git commit -m "feat: full UI for route inputs, CSV uploads, and park list

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 8: UI — route selector with day groups, travel plan, restore, reset

**Files:**
- Modify: `pota-planner.html` (wiring script only — replace the `renderDays()` stub and extend `initUI`)

**Interfaces:**
- Consumes: `state`, `renderResults`, `saveSoon`, `setStatus`, `esc`, `maybeEnableFind`, `idbGet`, `idbClear` from Task 7; `POTA` logic functions (`splitIntoDays`, `findPairs`, `buildRouteUrl`, `buildTravelPlanPrompt`, `deserializeState`).
- Produces: the finished v1 app.

- [ ] **Step 1: Replace the `renderDays()` stub with the full implementation**

```js
function stopCard(p, pairs, excluded) {
  const div = document.createElement('div');
  div.className = 'card' + (excluded ? ' off' : '');
  const rec = p.distMi > 12
    ? '<span class="badge b-hunt">suggest remove</span>'
    : '<span class="badge b-act">keep</span>';
  const pair = pairs.has(p.ref) ? '<span class="badge b-flag">pairs nearby</span>' : '';
  const flags = p.flags.map(f => `<span class="badge b-flag">${esc(f)}</span>`).join('');
  div.innerHTML = `<div><strong>${esc(p.name)}</strong>
    <div class="hint">${esc(p.ref)} · ~${p.distMi} mi off · ~${p.legHours || '?'} h with drive</div>
    <div>${rec}${pair}${flags}</div></div>
    <div class="hint">${excluded ? 'excluded' : 'included ✓'}</div>`;
  div.addEventListener('click', () => {
    const i = state.deselected.indexOf(p.ref);
    if (i >= 0) state.deselected.splice(i, 1); else state.deselected.push(p.ref);
    renderDays(); saveSoon();
  });
  return div;
}

function renderDays() {
  const sec = $('secDays');
  const needed = state.results.filter(p => p.status === 'needed');
  if (!needed.length) { sec.hidden = true; $('secPlan').hidden = true; return; }
  sec.hidden = false; $('secPlan').hidden = false;

  const selected = needed.filter(p => !state.deselected.includes(p.ref));
  const excluded = needed.filter(p => state.deselected.includes(p.ref));
  const days = splitIntoDays(selected, {
    originGeo: state.originGeo, destGeo: state.destGeo,
    dwellMin: state.dwellMin, maxHours: state.maxHoursPerDay
  });
  const pairs = findPairs(selected);
  const totalH = days.reduce((a, d) => a + d.hours, 0);
  $('dayStats').textContent =
    `${selected.length} of ${needed.length} stops selected · ${days.length} day(s) · ~${Math.round(totalH * 10) / 10} h total (estimates)`;

  const wrap = $('dayGroups'); wrap.innerHTML = '';
  let prevEnd = state.origin;
  days.forEach((day, di) => {
    const isLast = di === days.length - 1;
    const h = document.createElement('div'); h.className = 'dayhead';
    h.textContent = `Day ${di + 1} — ${day.stops.length} stop(s) · ~${day.hours} h`;
    wrap.appendChild(h);
    day.flags.forEach(f => {
      const e = document.createElement('div'); e.className = 'err'; e.textContent = '⚠ ' + f;
      wrap.appendChild(e);
    });
    day.stops.forEach(s => wrap.appendChild(stopCard(s, pairs, false)));
    const names = day.stops.map(s => s.name);
    const destLabel = isLast ? state.destination : names[names.length - 1] + ', USA';
    const wps = isLast ? names : names.slice(0, -1);
    const url = buildRouteUrl(prevEnd, destLabel, wps);
    const p = document.createElement('p');
    p.innerHTML = url
      ? `<a href="${url}" target="_blank" rel="noopener">Open Day ${di + 1} route in Google Maps ↗</a>`
      : `<span class="err">Day ${di + 1} has more than 10 stops — exclude ${wps.length - 10} to enable its Maps link.</span>`;
    wrap.appendChild(p);
    prevEnd = names.length ? names[names.length - 1] + ', USA' : prevEnd;
  });

  $('excludedWrap').hidden = !excluded.length;
  const exList = $('excludedList'); exList.innerHTML = '';
  excluded.forEach(p => exList.appendChild(stopCard(p, pairs, true)));

  $('planText').value = buildTravelPlanPrompt({
    origin: state.origin, destination: state.destination,
    departure: state.departure, dwellMin: state.dwellMin, days
  });
}
```

- [ ] **Step 2: Add restore banner, recommended removals, copy, and reset to the wiring**

Append after `renderDays` (and extend `initUI` — add the `initPersistence();` call and the four button bindings shown below at the end of `initUI`):

```js
function applySaved(s) {
  Object.assign(state, {
    origin: s.origin, destination: s.destination, departure: s.departure,
    dwellMin: s.dwellMin, maxHoursPerDay: s.maxHoursPerDay, detourMi: s.detourMi,
    activated: s.activated, hunted: s.hunted, results: s.results,
    originGeo: s.originGeo, destGeo: s.destGeo, deselected: s.deselected
  });
  $('inOrigin').value = s.origin || ''; $('inDest').value = s.destination || '';
  $('inDepart').value = s.departure || ''; $('inDwell').value = s.dwellMin;
  $('inMaxH').value = s.maxHoursPerDay; $('inDetour').value = s.detourMi;
  $('detourVal').textContent = s.detourMi + ' mi';
  if (s.activated.length) { $('dropAct').classList.add('ok'); setStatus('actStatus', `${s.activated.length} activated parks (restored)`, true); }
  if (s.hunted.length) { $('dropHunt').classList.add('ok'); setStatus('huntStatus', `${s.hunted.length} hunted parks (restored)`, true); }
  if (s.results.length) setStatus('findStatus', `${s.results.length} parks restored from previous session`, true);
  maybeEnableFind(); renderResults(); renderDays();
}

function initPersistence() {
  idbGet('parkDb').then(v => {
    if (v && v.rows && v.rows.length) {
      state.parkDb = v.rows;
      $('dropDb').classList.add('ok');
      setStatus('dbStatus', `${v.rows.length} parks cached ${new Date(v.fetchedAt).toISOString().slice(0, 10)} — re-upload or re-fetch to refresh`, true);
      maybeEnableFind();
    }
  }).catch(() => {});
  let saved = null;
  try { saved = deserializeState(localStorage.getItem('potaPlanner.v1')); } catch (e) {}
  if (saved && (saved.results.length || saved.activated.length)) {
    $('restoreText').textContent =
      `Restore previous session? (${saved.origin || '?'} → ${saved.destination || '?'}, ${saved.results.length} parks found, saved ${(saved.savedAt || '').slice(0, 10)})`;
    $('restoreBanner').hidden = false;
    $('btnRestore').onclick = () => { applySaved(saved); $('restoreBanner').hidden = true; };
    $('btnFresh').onclick = () => { localStorage.removeItem('potaPlanner.v1'); $('restoreBanner').hidden = true; };
  }
}
```

Bindings to add at the end of `initUI` (before its closing brace):

```js
  $('btnApplyRec').addEventListener('click', () => {
    state.deselected = state.results.filter(p => p.status === 'needed' && p.distMi > 12).map(p => p.ref);
    renderDays(); saveSoon();
  });
  $('btnAllStops').addEventListener('click', () => { state.deselected = []; renderDays(); saveSoon(); });
  $('btnCopyPlan').addEventListener('click', () => {
    const ta = $('planText'); ta.select();
    const done = () => { $('copyStatus').textContent = 'Copied!'; setTimeout(() => $('copyStatus').textContent = '', 2000); };
    if (navigator.clipboard) navigator.clipboard.writeText(ta.value).then(done, () => { document.execCommand('copy'); done(); });
    else { document.execCommand('copy'); done(); }
  });
  $('btnReset').addEventListener('click', () => {
    if (!confirm('Clear everything, including the cached park database?')) return;
    localStorage.removeItem('potaPlanner.v1');
    idbClear().catch(() => {}).then(() => location.reload());
  });
  initPersistence();
```

- [ ] **Step 3: Run the full test suite (regression check)**

Run: `node --test`
Expected: PASS — logic region unchanged.

- [ ] **Step 4: Manual browser verification (full spec checklist)**

Run: `open pota-planner.html`

1. Load fixtures as in Task 7; Find Parks with Birmingham → Mobile.
2. **Day groups:** Section 4 shows needed parks under Day headers. Set "Max hours per day" to 3 and re-run Find → multiple days appear, each with its own subtotal and its own "Open Day N route in Google Maps" link. Day 2's route starts from Day 1's last park (check the `saddr` in the link).
3. **Maps links route correctly:** click a Day link — Google Maps shows a driving route between named places (no reverse-geocoded garbage addresses).
4. **Toggling:** click a stop card → moves to "Excluded stops"; day groups and totals recalculate; click it again → re-included.
5. **Apply recommended removals** excludes stops >12 mi off; **Reset to all stops** restores them.
6. **Travel plan prompt** (Section 5) contains day groupings, departure, dwell minutes, and the do-not-resplit instruction; Copy button reports "Copied!".
7. **Persistence:** reload the page → restore banner appears with route summary and date → **Restore** repopulates inputs, park list, day groups without re-uploading; the park DB loads from cache automatically. **Start Fresh** clears the session but keeps the cached park DB.
8. **Reset / Start Over** → confirm dialog → page reloads with nothing restored and no DB cache.
9. **Private-mode fallback:** open in a Safari private window, load fixtures → tool works; persistence notice appears instead of crashing (localStorage in Safari private mode throws on write).
10. Verify in both Safari and Chrome.

- [ ] **Step 5: Commit**

```bash
git add pota-planner.html
git commit -m "feat: day-grouped route selector, travel plan export, session restore, reset

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```
