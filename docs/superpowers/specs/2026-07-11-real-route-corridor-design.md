# Real-Route Corridor — Design Spec

**Date:** 2026-07-11
**Status:** Approved for planning

## Purpose

Replace the straight-line corridor in POTA Planner with the actual driving
route geometry, so parks are ranked by their true distance off the drive.
Today the Birmingham→Mobile straight line cuts west of I-65's bow through
Montgomery, hiding parks (e.g. Confederate Memorial) that are minutes off the
real highway. Fetch the route from the free OSRM public server, with silent
fallback to the current straight-line behavior whenever routing is
unavailable.

## Constraints (unchanged from v1)

- Single self-contained `pota-planner.html`; no build step, no API keys, no
  new external JS dependencies.
- Pure logic stays inside the `// @LOGIC-START` / `// @LOGIC-END` region (no
  network/DOM there); network and DOM wiring stays after the marker.
- The tool must keep working with zero network (offline, `file://`,
  OSRM outage, rate limiting) — degraded to straight-line, never broken.
- Existing 35 Node tests keep passing unchanged.

## Data Flow

On Find Parks:

1. Geocode origin/destination as today.
2. Attempt ONE routing call (browser wiring, not LOGIC):
   `https://router.project-osrm.org/route/v1/driving/{lon1},{lat1};{lon2},{lat2}?overview=full&geometries=geojson`
   with a **5-second timeout** (AbortController). One call per Find click —
   respectful of the community demo server.
3. On success (`HTTP 200`, `json.code === 'Ok'`, non-empty
   `routes[0].geometry.coordinates`): downsample the GeoJSON coordinates
   (`[lon, lat]` order, often 1,000+ points) to **~150 evenly spaced
   `[lat, lon]` waypoints** and pass them to the corridor search.
   `state.corridorType = 'route'`.
4. On ANY failure (network error, timeout, non-200, `code !== 'Ok'`,
   malformed/empty geometry): fall back to the existing straight-line
   interpolation. `state.corridorType = 'straight'`. Never surface an error
   dialog — this is an expected path.
5. Status line reports which corridor was used:
   - route: `"N parks within X mi of the driving route"`
   - fallback: `"N parks within X mi of the straight-line corridor (routing service unreachable)"`

## Code Changes

**LOGIC region (pure, Node-tested):**

- New `downsampleRoute(coords, n = 150)` → `Array<[lat, lon]>`. Input is a
  GeoJSON coordinate array (`[lon, lat]` pairs); output is n evenly spaced
  `[lat, lon]` points that always include the first and last input points.
  Inputs with ≤ n points pass through (swapped to `[lat, lon]`) unchanged.
  Registered as `POTA.downsampleRoute`.
- `findParksInRange(parkDb, o, d, maxMi, waypoints)` gains an optional 5th
  parameter. When `waypoints` is provided (non-empty array), use it instead
  of the interpolated straight line, and derive the bounding-box prefilter
  from the waypoints' own min/max lat/lon (a real route can bow far outside
  the endpoint box — endpoint-derived bounds would clip exactly the parks
  this feature exists to find). When omitted, behavior is byte-for-byte
  today's: endpoint bbox + interpolated waypoints. Existing call sites and
  tests need no changes.

**Wiring (after `@LOGIC-END`):**

- `async function fetchRoute(o, d)` → `Array<[lat, lon]> | null`. Builds the
  OSRM URL, fetches with AbortController timeout (5000 ms), validates the
  response shape, returns `downsampleRoute(coordinates)` or `null` on any
  failure.
- `onFind` becomes `async`; awaits `fetchRoute` between geocoding and
  `findParksInRange`, sets `state.corridorType`, passes waypoints (or
  `undefined`) as the 5th argument, and picks the status wording. Disable
  `btnFind` while in flight (label "Finding…") and re-enable after, so a slow
  route call can't queue duplicate requests.

**State / persistence:**

- `state.corridorType: 'route' | 'straight'` added; included in
  `serializeState`. `deserializeState` treats it as optional (missing →
  `'straight'`), so existing saved sessions restore without a schema bump.
  Restore path re-renders the saved results as today; it does NOT re-fetch
  the route.

## Error Handling

- Routing failure of any kind → straight-line fallback + labeled status.
  Silent otherwise (no dialogs, no console spam beyond one `console.info`).
- Zero-parks result and geocode-miss handling unchanged.
- The Find button never dead-ends: timeout guarantees the await resolves.

## Out of Scope

- Using route data for the day-splitter's drive-time estimates (N routing
  calls per plan — rate-limit territory; estimates stay labeled estimates).
- Drawing the route or parks on a visual map.
- Multi-leg routing through selected stops.

## Testing

**Node (`node --test`), new tests:**

- `downsampleRoute`: output length ≤ n and ≥ 2; first/last input points
  preserved; `[lon, lat]` → `[lat, lon]` swap correct; short input (≤ n)
  passes through; spacing roughly even (indices monotonically increasing).
- `findParksInRange` waypoint mode: a synthetic bowed corridor (three-point
  dogleg standing in for I-65 through Montgomery) finds a park near the bow
  that the straight-line call on the same endpoints does not; omitted 5th
  argument reproduces existing results (regression).

**Browser (Playwright harness, real CSVs):**

- Online run: Find → status contains "driving route"; park count ≥ the
  straight-line count for Greystone→Mobile at 15 mi (the Montgomery-area
  parks appear).
- Blocked run (route OSRM domain to a black hole via request interception):
  Find → status contains "straight-line corridor"; results equal today's
  behavior; no console errors.
