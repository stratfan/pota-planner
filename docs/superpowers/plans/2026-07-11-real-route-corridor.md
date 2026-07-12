# Real-Route Corridor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the straight-line corridor with real driving-route geometry from the free OSRM public server, falling back silently to straight-line whenever routing is unavailable.

**Architecture:** Two small pure additions to the `@LOGIC` region of `pota-planner.html` (`downsampleRoute`, an optional `waypoints` parameter on `findParksInRange`, and a `corridorType` field in state serialization), plus browser wiring (`fetchRoute` with a 5 s AbortController timeout, `onFind` made async, status wording per corridor type). One OSRM call per Find click.

**Tech Stack:** Vanilla JS in the existing single file; Node built-in test runner (`node --test`, bare — never `node --test tests/`, which fails on this Node v24); Playwright (cached Chromium) for browser verification.

## Global Constraints

- Single self-contained `pota-planner.html`; no build step, no API keys, no new external JS dependencies.
- Pure logic stays inside `// @LOGIC-START` / `// @LOGIC-END` (no network/DOM there); network and DOM wiring stays after the marker.
- Zero-network operation must keep working (offline, `file://`, OSRM outage, rate limit) — degraded to straight-line, never broken. No error dialogs on routing failure; at most one `console.info`.
- All existing tests keep passing unchanged (35 at time of writing).
- OSRM URL format: `https://router.project-osrm.org/route/v1/driving/{lon1},{lat1};{lon2},{lat2}?overview=full&geometries=geojson` — note **lon,lat order**. Success requires HTTP 200, `json.code === 'Ok'`, non-empty `routes[0].geometry.coordinates`.
- Status wording — route: `N parks within X mi of the driving route`; fallback: `N parks within X mi of the straight-line corridor (routing service unreachable)`.
- `state.corridorType` is `'route' | 'straight'`; missing/invalid on restore → `'straight'`. No schema version bump.
- Commit after every task; messages end with the Claude co-author trailer.

---

### Task 1: `downsampleRoute`

**Files:**
- Modify: `pota-planner.html` (inside the `@LOGIC` region, insert before `// @LOGIC-END`)
- Test: `tests/route.test.mjs` (new)

**Interfaces:**
- Consumes: nothing new.
- Produces: `POTA.downsampleRoute(coords, n = 150) -> Array<[lat, lon]>`. Input is a GeoJSON coordinate array (`[lon, lat]` pairs). Output: at most `n` evenly spaced `[lat, lon]` points, always including the first and last input points; inputs with ≤ n points pass through (swapped) unchanged; fewer than 2 input points → `[]`.

- [ ] **Step 1: Write the failing tests**

`tests/route.test.mjs`:

```js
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test`
Expected: route tests FAIL with `POTA.downsampleRoute is not a function`; all pre-existing tests still pass.

- [ ] **Step 3: Implement inside the `@LOGIC` region**

Insert before `// @LOGIC-END` (after the persistence functions):

```js
// --- Route downsampling: GeoJSON [lon, lat] pairs -> n evenly spaced [lat, lon] waypoints ---
function downsampleRoute(coords, n = 150) {
  if (!coords || coords.length < 2) return [];
  if (coords.length <= n) return coords.map(c => [c[1], c[0]]);
  const out = [];
  for (let i = 0; i < n; i++) {
    const idx = Math.round(i * (coords.length - 1) / (n - 1));
    out.push([coords[idx][1], coords[idx][0]]);
  }
  return out;
}
POTA.downsampleRoute = downsampleRoute;
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test`
Expected: PASS (39 tests).

- [ ] **Step 5: Commit**

```bash
git add pota-planner.html tests/route.test.mjs
git commit -m "feat: downsampleRoute for OSRM geometry to corridor waypoints

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 2: Waypoint mode for `findParksInRange`

**Files:**
- Modify: `pota-planner.html` — the `findParksInRange` function inside the `@LOGIC` region
- Test: `tests/route.test.mjs` (append)

**Interfaces:**
- Consumes: existing `findParksInRange(parkDb, o, d, maxMi)` and `corridorWaypoints`.
- Produces: `POTA.findParksInRange(parkDb, o, d, maxMi, waypoints)` — optional 5th parameter. Non-empty `waypoints` (`Array<[lat, lon]>`) replaces the interpolated straight line, and the bounding-box prefilter derives from the waypoints' own min/max (a real route can bow outside the endpoint box). Omitted/empty → identical to today's behavior.

- [ ] **Step 1: Write the failing tests**

Append to `tests/route.test.mjs`:

```js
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
```

(The existing `tests/corridor.test.mjs` cases cover the omitted-argument regression.)

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test`
Expected: the Montgomery-bow test FAILS (routed.length is 0 — the 5th argument is currently ignored and the endpoint bbox excludes the park). The empty-array test passes already.

- [ ] **Step 3: Modify `findParksInRange`**

Replace the function's signature and bounding-box block; the per-park loop and sort are unchanged. The complete new function:

```js
function findParksInRange(parkDb, o, d, maxMi, waypoints) {
  const wps = (waypoints && waypoints.length) ? waypoints : corridorWaypoints(o, d);
  const latPad = maxMi / 69 + 0.05;
  const midLatRad = ((o.lat + d.lat) / 2) * Math.PI / 180;
  const lonPad = maxMi / (69 * Math.max(0.2, Math.cos(midLatRad))) + 0.05;
  let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
  for (const [la, lo] of wps) {
    if (la < minLat) minLat = la; if (la > maxLat) maxLat = la;
    if (lo < minLon) minLon = lo; if (lo > maxLon) maxLon = lo;
  }
  minLat -= latPad; maxLat += latPad; minLon -= lonPad; maxLon += lonPad;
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
```

(Deriving the bbox from the waypoints is behavior-identical in straight-line mode — the interpolation's extremes are the endpoints — so no legacy test changes.)

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test`
Expected: PASS (41 tests) — including all pre-existing corridor tests, unchanged.

- [ ] **Step 5: Commit**

```bash
git add pota-planner.html tests/route.test.mjs
git commit -m "feat: findParksInRange accepts real-route waypoints with waypoint-derived bounds

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 3: `corridorType` persistence

**Files:**
- Modify: `pota-planner.html` — `serializeState` and `deserializeState` inside the `@LOGIC` region
- Test: `tests/persist.test.mjs` (append)

**Interfaces:**
- Consumes: existing `serializeState` / `deserializeState`.
- Produces: serialized state includes `corridorType`; `deserializeState` output always has `corridorType` normalized to `'route'` or `'straight'` (missing/invalid → `'straight'`). Task 4 reads and writes `state.corridorType`.

- [ ] **Step 1: Write the failing test**

Append to `tests/persist.test.mjs`:

```js
test('corridorType round-trips and defaults to straight on legacy saves', () => {
  const json = POTA.serializeState({ ...STATE, corridorType: 'route' });
  assert.equal(POTA.deserializeState(json).corridorType, 'route');
  const legacy = POTA.deserializeState('{"schemaVersion":1,"results":[],"activated":[],"hunted":[]}');
  assert.equal(legacy.corridorType, 'straight');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test`
Expected: FAIL — round-trip `corridorType` comes back `undefined`.

- [ ] **Step 3: Modify the two functions**

In `serializeState`, add `corridorType` to the serialized object — change the line

```js
    originGeo: state.originGeo, destGeo: state.destGeo, deselected: state.deselected
```

to

```js
    originGeo: state.originGeo, destGeo: state.destGeo, deselected: state.deselected,
    corridorType: state.corridorType
```

In `deserializeState`, after the `if (!Array.isArray(o.deselected)) o.deselected = [];` line, add:

```js
    if (o.corridorType !== 'route' && o.corridorType !== 'straight') o.corridorType = 'straight';
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test`
Expected: PASS (42 tests).

- [ ] **Step 5: Commit**

```bash
git add pota-planner.html tests/persist.test.mjs
git commit -m "feat: persist corridorType with straight-line default for legacy saves

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 4: Wiring — `fetchRoute`, async `onFind`, status wording

**Files:**
- Modify: `pota-planner.html` — wiring section after `// @LOGIC-END` only (`state` literal, `onFind`, new `fetchRoute`, `applySaved`)

**Interfaces:**
- Consumes: `downsampleRoute` (Task 1), `findParksInRange` 5th parameter (Task 2), `corridorType` normalization (Task 3); existing wiring (`state`, `setStatus`, `renderResults`, `renderDays`, `saveSoon`, `$`).
- Produces: the finished feature.

- [ ] **Step 1: Add `corridorType` to the state literal**

In the `const state = {` literal, change

```js
  originGeo: null, destGeo: null, deselected: [], filter: 'needed'
```

to

```js
  originGeo: null, destGeo: null, deselected: [], filter: 'needed', corridorType: 'straight'
```

- [ ] **Step 2: Add `fetchRoute` immediately above `onFind`**

```js
// One OSRM public-server call per Find; any failure -> null (straight-line fallback).
async function fetchRoute(o, d) {
  const url = `https://router.project-osrm.org/route/v1/driving/${o.lon},${o.lat};${d.lon},${d.lat}?overview=full&geometries=geojson`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    const json = await res.json();
    if (!json || json.code !== 'Ok' || !json.routes || !json.routes[0] ||
        !json.routes[0].geometry || !json.routes[0].geometry.coordinates) return null;
    const wps = downsampleRoute(json.routes[0].geometry.coordinates, 150);
    return wps.length >= 2 ? wps : null;
  } catch (e) {
    console.info('Routing unavailable, using straight-line corridor:', e.message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
```

- [ ] **Step 3: Make `onFind` async and route-aware**

Replace `onFind` with (only the marked lines differ from the current body):

```js
async function onFind() {
  state.origin = $('inOrigin').value; state.destination = $('inDest').value;
  state.departure = $('inDepart').value;
  state.dwellMin = +$('inDwell').value || 60;
  state.maxHoursPerDay = +$('inMaxH').value || 8;
  state.detourMi = +$('inDetour').value;
  const o = geocode(state.origin), d = geocode(state.destination);
  if (!o) return setStatus('findStatus', 'Start location not recognized. Try "City, ST" or "lat, lon".', false);
  if (!d) return setStatus('findStatus', 'Destination not recognized. Try "City, ST" or "lat, lon".', false);
  state.originGeo = o; state.destGeo = d;
  const btn = $('btnFind');                                   // new
  btn.disabled = true; btn.textContent = 'Finding…';          // new
  let waypoints = null;                                       // new
  try { waypoints = await fetchRoute(o, d); }                 // new
  finally { btn.textContent = 'Find Parks Along the Way'; btn.disabled = false; } // new
  state.corridorType = waypoints ? 'route' : 'straight';      // new
  const actSet = new Set(state.activated.map(p => p.ref));
  const huntSet = new Set(state.hunted.map(p => p.ref));
  state.results = findParksInRange(state.parkDb, o, d, state.detourMi, waypoints || undefined) // changed
    .map(p => ({ ...p, status: parkStatus(p.ref, actSet, huntSet), flags: inferFlags(p.name) }));
  state.deselected = state.deselected.filter(ref => state.results.some(p => p.ref === ref));
  const where = state.corridorType === 'route'                // new
    ? 'of the driving route'                                  // new
    : 'of the straight-line corridor (routing service unreachable)'; // new
  if (!state.results.length) setStatus('findStatus', 'No parks in range — try widening the detour slider.', false);
  else setStatus('findStatus', `${state.results.length} parks within ${state.detourMi} mi ${where}`, true); // changed
  renderResults(); renderDays(); saveSoon();
}
```

- [ ] **Step 4: Carry `corridorType` through restore**

In `applySaved`, add `corridorType: s.corridorType` to the `Object.assign(state, {...})` field list (after `deselected: s.deselected`).

- [ ] **Step 5: Node regression check**

Run: `node --test`
Expected: PASS (42 tests) — wiring changes don't touch the LOGIC region beyond Tasks 1–3's already-committed edits.

- [ ] **Step 6: Browser verification (Playwright, both corridor modes)**

Write this throwaway probe (do not commit) to the session scratchpad as `probe-route.mjs`, then run it with `node`:

```js
import { createRequire } from 'node:module';
const require = createRequire('/Users/eighmy/.npm/_npx/9833c18b2d85bc59/node_modules/');
const { chromium } = require('playwright-core');
const EXE = '/Users/eighmy/Library/Caches/ms-playwright/chromium-1223/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const APP = 'file:///Users/eighmy/repos/pota-planner/pota-planner.html';
const FIX = '/Users/eighmy/repos/pota-planner/tests/fixtures';

async function run(blockOsrm) {
  const browser = await chromium.launch({ executablePath: EXE, headless: true });
  const ctx = await browser.newContext();
  if (blockOsrm) await ctx.route('**router.project-osrm.org**', r => r.abort());
  const page = await ctx.newPage();
  await page.goto(APP);
  await page.setInputFiles('#fileAct', `${FIX}/sample_activator.csv`);
  await page.setInputFiles('#fileDb', `${FIX}/sample_all_parks.csv`);
  await page.fill('#inOrigin', 'Birmingham, AL');
  await page.fill('#inDest', 'Mobile, AL');
  await page.click('#btnFind');
  await page.waitForFunction(() => /parks within/.test(document.getElementById('findStatus').textContent), { timeout: 15000 });
  const status = await page.textContent('#findStatus');
  const refs = await page.evaluate(() => [...document.querySelectorAll('#parkList .hint')].map(e => e.textContent));
  await browser.close();
  return { status, hasConfederate: refs.some(t => t.includes('US-12517')) };
}

const online = await run(false);
console.log('ONLINE :', online.status);
console.log(online.status.includes('driving route') && online.hasConfederate
  ? 'PASS: route corridor active, Montgomery-area park found (US-12517)'
  : 'CHECK: expected driving-route status + US-12517 (if OSRM is down right now, rerun later)');
const blocked = await run(true);
console.log('BLOCKED:', blocked.status);
console.log(blocked.status.includes('straight-line corridor') && !blocked.hasConfederate
  ? 'PASS: clean fallback to straight-line'
  : 'FAIL: fallback did not behave');
```

Expected output: both PASS lines. The online run depends on the live OSRM demo server; if it is temporarily unreachable, the online check prints CHECK — rerun rather than treating as failure (the blocked run must always PASS).

- [ ] **Step 7: Commit**

```bash
git add pota-planner.html
git commit -m "feat: real-route corridor via OSRM with straight-line fallback

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```
