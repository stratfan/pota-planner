# UI Verification Report — POTA Road Trip Planner

- **Date:** 2026-07-11
- **Mode:** `--flow` "full flow with real POTA CSV exports"
- **App under test:** `file:///Users/eighmy/repos/pota-planner/pota-planner.html` (opened directly as a local file, headless Chromium 1223 via Playwright; playwright-mcp was not registered in this session so an equivalent scripted Playwright driver was used — same signals: accessibility snapshots, DOM state, console errors, screenshots)
- **Test data (user's real exports):**
  - `~/Downloads/activator_parks.csv` — 27 refs parsed
  - `~/Downloads/hunter_parks.csv` — 1000 refs parsed
  - `~/Downloads/all_parks_ext.csv` — 93,029 lines → 88,849 active parks with coordinates
- **Ground truth:** expected counts pre-computed by executing the page's own `@LOGIC-START` block in Node against the same CSVs (same method as `tests/harness.mjs`), then compared with what the live UI displayed.
- **Result: 50 / 55 checks PASS.** All 5 failures trace to a single CSS defect (see Findings F1).

## Verdict summary

| # | Flow | Verdict |
|---|------|---------|
| 1 | Initial load, empty state, controls disabled | **WARN** (F1: restore banner visible on first visit) |
| 2 | Route & preferences inputs, detour slider live label | **PASS** |
| 3 | Upload all three real CSVs, status messages, gating of Find button | **PASS** |
| 4 | Geocode error path (unknown city) | **PASS** |
| 5 | Find Parks: corridor search Greystone, AL → Mobile, AL @ 15 mi | **PASS** |
| 6 | Result filter tabs (All / Still Needed / Activated / Hunted) | **PASS** |
| 7 | Day plan: split, include/exclude stops, recommended removals, Maps links | **PASS** |
| 8 | Travel plan prompt content, live re-render on dwell change, copy to clipboard | **PASS** |
| 9 | Persistence: reload → restore banner → Restore | **WARN** (logic correct; banner cannot hide — F1) |
| 10 | Start Fresh (decline restore) | **WARN** (localStorage cleared correctly; banner remains — F1) |
| 11 | Reset / Start Over (confirm dialog, IndexedDB wipe) | **WARN** (wipe correct; banner remains — F1) |
| 12 | Console/page errors across entire flow | **PASS** (zero) |

## What was observed, flow by flow

### 1. Initial load
Title `POTA Road Trip Planner`; sections 3/4/5 hidden; "Find Parks Along the Way" disabled. **However**, the restore banner (`#restoreBanner`) was visible on a virgin profile — an empty blue bar with "Restore" and "Start Fresh" buttons that do nothing (their `onclick` handlers are only attached when a saved session exists). See Finding F1.

### 2–3. Inputs and real CSV uploads
- Detour slider label tracked the thumb ("25 mi" → "15 mi").
- `activator_parks.csv` → "27 activated parks loaded", dropzone turned green; Find stayed disabled until park DB present (correct gating).
- `hunter_parks.csv` → "1000 hunted parks loaded".
- `all_parks_ext.csv` (10 MB, 93k rows) → "88849 parks loaded (uploaded 2026-07-11)" — exactly matches ground truth (inactive parks and rows without coordinates filtered). Parse completed in well under a second of UI wait; no jank-level delay observed. Find button enabled; no persistence warning.

### 4. Geocode error path
Origin "Nowhereville, ZZ" → `Start location not recognized. Try "City, ST" or "lat, lon".` Correct, no state corruption.

### 5–6. Corridor search and filters (Greystone, AL → Mobile, AL, 15 mi detour)
- Status: "24 parks within 15 mi of the route"; stats "24 in range · 6 activated · 17 still needed" — all three numbers match ground truth exactly.
- Tabs: All=24, Still Needed=17 (default), Activated=6, Hunted=1 card counts all correct.
- Spot check: Ruffner Mountain Preserve (US-3703, activated 2025 per the real export) correctly appears under Activated.
- Park names link to `https://pota.app/#/park/<ref>`; "Map ↗" links to Google Maps search by name. Heuristic flags rendered ("day-use only" on Birmingham Civil Rights NM, "boat access?" on Mobile-Tensaw Delta WMA).

### 7. Day plan
- "17 of 17 stops selected · 5 day(s) · ~30.5 h total" with days of 4/5/3/4/1 stops, each ≤ ~8 h budget.
- Each day has a working "Open Day N route in Google Maps ↗" link (`maps.google.com/maps?saddr=…&daddr=…+to:…`).
- Clicking a stop card excluded it (16 of 17, hours dropped to ~28.8, stop moved to "Excluded stops" list with matching name); clicking it there re-included it.
- "Apply recommended removals" excluded exactly the 4 needed parks with distMi > 12 (13 of 17, 4 days, ~22.6 h) — matches ground truth of 4. "Reset to all stops" restored 17 of 17.

### 8. Travel plan prompt
Contains origin, destination, departure `2026-07-18T08:00`, "60 minutes per POTA activation", `Day N (~x h estimated):` headings, and exactly 17 `- Park (ref) ~x mi off route` lines. Changing dwell to 90 re-rendered the prompt live ("90 minutes"). "Copy to clipboard" showed "Copied!" (works on file:// origin).

### 9–11. Persistence
- After reload: banner text "Restore previous session? (Greystone, AL → Mobile, AL, 24 parks found, saved 2026-07-11)"; park DB restored from IndexedDB ("88849 parks cached 2026-07-11 — re-upload or re-fetch to refresh").
- Restore: inputs, 24 results, "27 activated parks (restored)", day plan 17 of 17, and Find re-enabled — all correct. Banner did **not** disappear (F1).
- Start Fresh: localStorage cleared (verified: no saved-session text on next load) and park-DB cache correctly survived. Banner still rendered, now empty (F1).
- Reset / Start Over: confirm dialog fired, page reloaded, `dbStatus` empty (IndexedDB wiped), Find disabled. Empty banner still rendered (F1).

### 12. Console
Zero console errors and zero page errors across the entire flow (Google Fonts CDN noise excluded).

## Findings

### F1 (BUG, medium): restore banner ignores the `hidden` attribute — visible on first visit and can never be dismissed
- **Where:** `pota-planner.html` line 38 (`.banner{…display:flex…}`) vs. line 51 (`<div class="banner" id="restoreBanner" hidden>`).
- **Root cause:** the author rule `.banner { display:flex }` overrides the UA stylesheet's `[hidden] { display:none }`, so toggling the `hidden` property has no visual effect. Probe on a virgin profile: `hidden=true`, computed `display:flex`, bounding height 70 px, `#restoreText` empty, `localStorage` null.
- **Impact:**
  1. First-time users see an empty banner with "Restore" / "Start Fresh" buttons that silently do nothing (no handlers attached when there is no saved session).
  2. After clicking Restore or Start Fresh, the banner never goes away.
  3. All persistence *logic* behind the banner works correctly — this is purely a visibility defect.
- **Suggested fix (one line):** `.banner[hidden]{display:none}` added to the stylesheet.

No other functional, rendering, or console issues were found. Every numeric output the UI displayed (park counts, status breakdown, filter counts, removal counts, plan stop counts) matched independently computed ground truth from the user's real CSVs.

## Evidence (screenshots, session scratchpad — temporary)

`/private/tmp/claude-504/-Users-eighmy-repos-pota-planner/d1344cf8-1e84-44da-b18a-e9f5d175cd22/scratchpad/`
`01-initial.png` (shows F1), `02-uploads.png`, `03-results.png`, `04-dayplan-removals.png`, `05-plan.png`, `06-restore-banner.png`, `07-restored.png`, `08-after-reset.png`. Driver script: `verify.mjs` in the same directory.
