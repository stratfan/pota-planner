# POTA Planner v1 — Design Spec

**Date:** 2026-07-10
**Status:** Approved for planning

## Purpose

A single self-contained HTML tool (`pota-planner.html`) for Parks on the Air (POTA)
operators. Given a driving route, it finds every POTA park within a chosen detour
distance of the corridor, marks each as Activated / Hunted / Still Needed based on
the operator's exported CSVs from pota.app, and produces a multi-day driving plan
with per-day Google Maps route links.

This v1 rebuilds the tool designed in prior Claude chats (which produced a working
file in another session, now lost) and adds two new capabilities: **session
persistence** and **multi-day trip splitting**.

## Constraints

- **Single self-contained file.** Opens locally in any browser (`file://`), no
  server, no build step, no external JS dependencies. Google Fonts import for
  Inter is the only external resource, and the tool must degrade gracefully
  without it.
- **All data stays local.** CSV parsing, distance math, and persistence happen
  entirely in the browser. Nothing is uploaded anywhere.
- **No paid APIs.** Google Maps links must work without an API key; geocoding
  must work without network access.
- **Audience:** ham operators with little or no Claude/coding experience. Every
  step carries on-screen instructions.

## Architecture

One HTML file with a single `<script>` block, internally organized into sections
by responsibility, each delimited by a banner comment:

1. **State** — one `state` object holding route settings, parsed CSV data,
   calculated results, and day groupings. All rendering reads from it.
2. **Geocoder** — built-in lookup table of ~600 US cities (`"city st"` →
   lat/lon), flexible matching ("Birmingham, AL", "Birmingham AL",
   "Birmingham, Alabama", bare "Birmingham"), plus direct `lat, lon` entry as
   fallback. **No network geocoding** — Nominatim and similar are CORS-blocked
   from `file://` contexts (confirmed failure in the prior session).
3. **CSV parsing** — tolerant parser for `activator_parks.csv`,
   `hunter_parks.csv` (optional), and `all_parks_ext.csv`. Finds park
   references (`US-1234` pattern) in a named `reference` column or anywhere in
   the row. Progress indicator while parsing.
4. **Corridor calculation** — interpolate ~30 waypoints along the straight line
   between geocoded origin and destination; a park is "in range" if its
   haversine distance to the nearest waypoint ≤ the detour slider value.
   Bounding-box prefilter before the per-park haversine loop. Results sorted
   north to south.
5. **Persistence** — see below.
6. **Day splitting** — see below.
7. **Rendering** — park list, filters, route selector, day groups, stats.

## UI Flow (sections in order)

1. **Route & preferences** — origin/destination text fields (with format hint),
   departure date+time picker, minutes-per-activation input (default 60),
   **max hours per day input (default 8, new in v1)**, detour slider 5–50 mi
   (default 15) with live label.
2. **Activator CSV upload** — drag-and-drop + browse, with instruction: "Log
   into pota.app → click your callsign → My Stats → Export CSV → download
   activator_parks.csv". Status line shows count of parks loaded.
3. **Hunter CSV upload (optional)** — same pattern for `hunter_parks.csv`.
4. **Park database** — attempt CORS fetch of `pota.app/all_parks_ext.csv`
   (expected to fail from `file://`; harmless to try), with upload button and
   paste-textarea fallbacks and on-screen download instructions. Once loaded,
   cached in IndexedDB (see Persistence) with a visible "cached N parks,
   fetched YYYY-MM-DD" note and a **Refresh park database** button.
5. **Find Parks button** — enabled once activator CSV + park DB are loaded.
   Runs geocode + corridor calc.
6. **Park list** — cards showing: park name linked to
   `pota.app/#/park/REFERENCE`, reference, Activated/Hunted/Still Needed badge,
   distance off route (color-coded: green ≤10, yellow ≤20, gray beyond),
   activation count if present in park DB, boat-access / special-access /
   day-use-only flags inferred from name keywords, Google Maps directions link.
   Filter tabs: All / Still Needed / Activated / Hunted Not Activated.
7. **Route selector with day groups** — see Multi-Day Splitting.
8. **Build Travel Plan** — constructs a prompt (route, departure, dwell time,
   day groupings, needed-park list with references and distances) requesting a
   numbered itinerary with arrival times, paired stops, activation tips, and
   access/daylight flags. Copies to clipboard and shows in a textarea for
   pasting into claude.ai. **The prompt instructs Claude to respect the
   provided day groupings rather than re-deriving its own split.**
9. **Reset / Start Over** — clears all inputs, state, localStorage, and the
   IndexedDB park cache (with a confirm dialog).

## Persistence (new in v1)

Two tiers:

- **localStorage** (small state): route inputs, preferences, parsed
  activator/hunter park lists (references + names only, not raw CSV text),
  calculated corridor results, route-selector toggles, and day groupings.
  Auto-saved on every state change, debounced ~500 ms. Stored under a single
  key `potaPlanner.v1` with a `schemaVersion` field; on load, an unknown
  version is discarded rather than partially restored.
- **IndexedDB** (large data): the full parsed park database (~60k+ rows
  nationwide — too large for localStorage's ~5 MB cap). Database
  `pota-planner`, object store `parkDb`, single record holding the parsed
  array plus a fetch timestamp.

**Restore flow:** on page load, if saved state exists, show a banner —
"Restore previous session? (route Birmingham → Mobile, 17 parks found,
saved 2026-07-10)" — with **Restore** and **Start Fresh** buttons. Restore
repopulates all inputs and re-renders results without re-uploading anything.
Start Fresh clears localStorage but keeps the IndexedDB park cache (it's not
personal data and is slow to reload).

**Note:** `file://` origins get localStorage/IndexedDB keyed to the file path
in most browsers; moving or renaming the file orphans saved state. Acceptable
for v1; document it in the in-page help text.

## Multi-Day Trip Splitting (new in v1)

Deterministic greedy grouping, entirely client-side:

- Walk the selected (toggled-on) stops north to south.
- Per-stop time cost = corridor leg drive time + detour drive time + dwell.
  Drive-time estimate: corridor legs at **55 mph** over straight-line distance
  ×1.2 (road-winding factor); detour legs at **40 mph** over off-route
  distance ×2 (out and back). These are estimates and labeled as such in the UI.
- Accumulate against the max-hours-per-day budget; when the next stop would
  exceed it, start a new day. A single stop that alone exceeds the budget
  still gets its own day (never dropped silently — flagged instead).
- Route selector renders stop cards under **Day 1 / Day 2 / …** headers, each
  with a subtotal (stops, estimated hours) and its own Google Maps route link.
  Day 1 originates at the start location; each later day originates at the
  previous day's last stop; the final day ends at the destination.
- The 10-waypoint Google Maps limit applies **per day**, which largely
  dissolves the limit problem from the prior session.
- Toggling a stop, changing dwell time, or changing max-hours re-runs the
  split immediately.
- Existing per-card features carry over: keep/remove recommendation badges,
  pair badges for parks within ~3 mi of each other, day-use/boat/detour flags,
  "Apply recommended removals" and "Reset to all stops" buttons, live stats.

## Google Maps Links (carried-forward fixes)

Both bugs below were diagnosed and fixed in the prior session; bake the fixes
in from the start:

- **Route links** use the classic path/param format with **place names, not
  coordinates**: `?saddr=Origin&daddr=Park+Name,+USA+to:Next+Park,+USA+to:Destination`.
  Raw lat/lon gets reverse-geocoded by Google into arbitrary street addresses
  (and percent-encoded commas break coordinate parsing entirely). Append
  `, USA` to park names to avoid same-name matches abroad. Do **not** use the
  `?api=1` format — it silently requires a paid API key.
- **Per-park directions** use `maps/search/?query=Park+Name,+USA` (drops a pin).
- All external links are plain `<a>` tags — never `window.open()`.

## Error Handling

- Geocode miss → inline message naming the accepted formats, including direct
  `lat, lon` entry.
- CSV parse failure / zero references found → status line explains what was
  expected and where to get the file.
- CORS fetch failure of park DB → silent fallback to upload/paste (expected path).
- localStorage/IndexedDB quota or availability errors (e.g., some browsers in
  private mode) → tool works normally without persistence; a small notice says
  saving is unavailable.
- Corridor calc with zero parks in range → message suggesting widening the slider.

## Testing

Manual browser testing (static file, no test runner):

1. Open `pota-planner.html` locally; upload a real `activator_parks.csv` and
   `all_parks_ext.csv`; verify counts and badges.
2. Reload the page → restore banner appears → Restore repopulates everything
   without re-upload.
3. Set max-hours low (e.g., 4) against a long synthetic stop list → verify day
   groups, per-day subtotals, per-day Maps links, and chained day origins.
4. Click each Maps link → verify Google Maps routes correctly (no
   reverse-geocoded garbage addresses).
5. Reset / Start Over → confirm both stores cleared.
6. Test in Safari and Chrome on macOS at minimum (IndexedDB behavior differs).

## Backlog (explicitly out of scope for v1)

- PWA/offline install (manifest + service worker)
- Embedded map preview of route and pins
- Award progress tracking, rarity-based prioritization, park-type filters
- Manual stop reordering; save/load multiple named trips
- Sunset/daylight-aware scheduling
