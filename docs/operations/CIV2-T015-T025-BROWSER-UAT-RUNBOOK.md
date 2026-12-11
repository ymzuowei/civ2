# CIV2-T015/T025 browser UAT runbook

Status: PREPARED; no browser acceptance is claimed.
Candidate branch: integration/CIV2-T015-T025-native-ready
Runbook preparation commit: 5222289da697395554c851c253c6c47b4a91e04e
Use the current reviewed PR #46 head when performing the build; do not pin this historical documentation commit as the runtime candidate.

## Safety and preservation rules

- Keep PR #46 Draft and unmerged until all required gates are recorded and the Owner explicitly approves.
- Do not change the protected civ2-web local runner or its source lock to admit an unmerged Native SHA.
- Do not overwrite or drop T015/T025 feature changes during UAT preparation.
- Use a separate disposable browser profile and a localhost origin. Do not use the public demo or production data.
- The Council local trial is opt-in. Without the explicit query gates below, the original Native DIB playback remains authoritative.
- The selected .civ2media pack is read locally for the session; the dialog states it is not uploaded or persisted.

## Build and serve

1. In Git Bash, checkout the reviewed PR #46 branch. Keep the worktree clean and preserve all T015/T025 changes:
   git switch integration/CIV2-T015-T025-native-ready
   git pull --ff-only
2. Build the shared WASM module and assemble the site using the same two-stage sequence as CI:
   sh tools/fetch-toolchain.sh
   python3 tools/build_port.py module c
   python3 tools/build_web.py --no-module
3. Checkout the exact private civ2-web overlay revision used by the qualified CI run into a separate directory (not inside the Native repository):
   git clone https://github.com/ymzuowei/civ2-web.git /d/civ2-t015-overlay
   git -C /d/civ2-t015-overlay checkout --detach c7d209c0950fc262a6fa8a18f213f5f6d4187a4d
   The clone requires the user's own authorized read access. Do not put a token in the command line, shell history, or logs.
4. Apply the four patchers to the assembled output only; do not patch Native source files:
   for script in patch_t015_sparse_clock.py patch_t015_sparse_shadow_consumer.py patch_t015_sparse_pair_validator.py patch_t015_dual_clock_schema.py; do
     python3 -B "/d/civ2-t015-overlay/scripts/$script" build/web || exit 1
   done
5. Run the same four patchers a second time. Every one must report ALREADY_APPLIED; any APPLIED, STOP, or nonzero exit means stop and investigate rather than serving a partial candidate:
   for script in patch_t015_sparse_clock.py patch_t015_sparse_shadow_consumer.py patch_t015_sparse_pair_validator.py patch_t015_dual_clock_schema.py; do
     output="$(python3 -B "/d/civ2-t015-overlay/scripts/$script" build/web)" || exit 1
     printf '%s\\n' "$output"
     case "$output" in *ALREADY_APPLIED*) ;; *) exit 1 ;; esac
   done
6. Verify all eight shipped runtime modules exist and are non-empty:
   for f in council_local_pair.js council_frame_provider.js opening_native.js opening_trial.js standalone_media.js council_host_bridge.js council_native_trial.js council_range_provider.js; do
     test -s "build/web/$f" || exit 1
   done
7. Serve only the generated build/web directory on loopback:
   python3 -m http.server 8000 --bind 127.0.0.1 --directory build/web
8. Open http://127.0.0.1:8000/?setup=1, import the local Civ2 game folder/ZIP through the normal setup UI, then start the game.
9. Keep the game installation's original Video/COUNCIL0.AVI, COUNCIL1.AVI, COUNCIL2.AVI, and OPENING.AVI available. The runtime selects Council source AVIs by basename from the imported game files. No source AVI should be edited or replaced.

The four patchers and their pinned revision are the same ones qualified in Run #66. They modify only build/web output. This local candidate sequence does not invoke or bypass the protected civ2-web runner or its source-lock policy. Do not upload the assembled site or private overlay checkout as a public artifact.

## Query gates

Use a fresh page load for each mode; do not combine results from different modes.

| Purpose | Query string |
|---|---|
| Council era 0 shadow-only | ?councilShadow=1&councilEra=0&mediaPack=1 |
| Council era 1 shadow-only | ?councilShadow=1&councilEra=1&mediaPack=1 |
| Council era 2 shadow-only | ?councilShadow=1&councilEra=2&mediaPack=1 |
| Lazy all-era Council pack | ?councilShadow=1&councilEra=auto&mediaPack=2 |
| Extended sparse-media pack | ?councilShadow=1&councilEra=auto&mediaPack=3 |
| Exact-frame render trial | Add &councilRender=1 to one selected Council case |
| State-only render trial | Add &councilRender=1&councilStateOnly=1 to a separate selected case |
| Default-startup control | No councilShadow, mediaPack, councilRender, or councilStateOnly parameter |

The Council gate also requires a localhost hostname and is disabled when window.civ2Test is active. The mediaPack=1 path asks for one era's paired pack; mediaPack=2 asks for the lazy three-era pack; mediaPack=3 asks for the extended lazy pack containing the approved extra clips.

## Acceptance matrix

| Case | Action | Evidence to record |
|---|---|---|
| Default startup | Load without Council query flags; reach main menu and play a normal turn | No Council picker, no console error, original startup/playback unchanged |
| Council 0 | Use era-0 query; select matching .civ2media; play the era-0 envoy scene | Original DIB remains visible; shadow opens/prepares; no black frame or hang |
| Council 1 | Repeat with era-1 source and matching pack | Same as above; era identity is 1 |
| Council 2 | Repeat with era-2 source and matching pack | Same as above; era identity is 2 |
| Lazy all-era | Use councilEra=auto&mediaPack=2; trigger all three eras in one session | Correct source-hash selection; no overlapping lazy load; provider reused and released at terminal exit |
| Extended sparse | Use mediaPack=3; exercise selected Wonder/Anarchy/Launch/WINWIN clips present in the pack | Sparse holes remain holes; frame identity/timing remains correct; no stale frame reuse |
| Render mode | Add councilRender=1 for one controlled case | Only exact matching opaque frames may replace legacy drawing; misses fall back; alpha/mask remains Native-owned |
| State-only | Add councilRender=1&councilStateOnly=1 separately | Decoder/state progression works without changing visible legacy output |
| Exit/restart | Exit normally and restart once after each representative mode | No stale clip/provider state; game returns to setup or restarts cleanly |

## Runtime evidence

Capture the following after each scenario where available:

- window.civ2Status
- window.civ2Stats.councilShadow (especially opens, closes, frames, failures, lastFailure, lazyLoads, lazyFallbacks, sharedClipBytes, readyBytes, renderHits, renderMisses, renderRejected)
- Browser console errors/warnings, exact URL/query, selected pack filename and SHA-256, source AVI basename and SHA-256.
- Short screen recording or screenshots of the relevant scene and its fallback/exit behavior.

A successful page load or a populated stats object is not acceptance by itself. Each scene must be observed manually and evidence recorded against its exact case.

## Separate T015 and HRLD gates

- T015 independent media (mediaStandalone=1) uses the explicit owner-local media route and pinned video/audio inputs. It is not enabled by the Council query flags above and needs its own route/input qualification.
- HRLD envoy transparency and Native ZMSK integration remain a separate T027 manual acceptance gate. Do not infer HRLD acceptance from Council shadow, opaque render, state-only, source contracts, or this runbook.
- The Node teardown test covers startup rejection, _start() exception, Asyncify wait rejection, and ExitStatus(7); it is not a browser resource-release test.

## Current qualification boundary

- Run #66 (48679857769) passed the manually dispatched overlay-applied candidate build and second-pass idempotency checks.
- Run #72 (48753739350) passed the four-path Node teardown runtime test and Native CI gates.
- Run #73 (48754511603) passed ordinary CI; private overlay steps were skipped by design.
- Run #74 (48772659493) passed both jobs, including the four-path teardown test, WASM build, site assembly, and runtime module gate. Private overlay steps were skipped by design on this push event.
- Run #66 (48679857769) remains the evidence that the four overlays were actually applied and then passed second-pass idempotency on an assembled candidate site.
- None of those runs is local browser UAT, protected-runner acceptance, or HRLD/ZMSK transparency acceptance.
- PR #46 remains Draft and unmerged.
