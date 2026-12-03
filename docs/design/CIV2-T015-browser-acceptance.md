# CIV2-T015 real-browser independent media acceptance

This harness is an owner-local diagnostic. It is not a production feature and does not contact R2. Never publish private V3/V4 packs, source media, replay output, or media payloads. The invoking Web workflow may retain only the bounded `t015-playback-evidence.json` and screenshot as a short-retention (7-day) diagnostic artifact; no replay logs or media files are included.

## Preconditions

- Build the Native source from the T015 integration branch with the exact source pin already approved for this candidate.
- Use the AVI-free Game Core directory at `D:\DevCache\CIV2Web\HostedReview\core-candidate-v1\files`.
- Use the immutable local V3 and V4 packs. The local CDP server streams them only through bounded HTTP byte ranges and verifies each complete file SHA-256 before listening.
- The Game Core directory must contain no `.avi`, `.bin`, or `.cue` files. This is a separate preflight requirement for the invoking workflow; this harness does not copy source disc images.

## Run

From the Native repository root on the dedicated CIV2-Web D: runner, after a real `make web` build:

```powershell
$env:CIV2_T015_MEDIA_TEST = '1'
$env:CIV2_T015_V3_PATH = 'D:\DevCache\CIV2Web\MediaCache\Packs\T025-V3-Sparse-CRF20-v1\candidate.civ2media'
$env:CIV2_T015_V4_PATH = 'D:\DevCache\CIV2Web\MediaCache\Packs\T015-Independent-8a58d17e96e9f17ed634ded785959a99464f60a06a562bc8204f9be3862fda0\candidate.civ2audio'
tools\toolchain\node\bin\node src\web\test\smoke.mjs --replay t015-independent-media 'D:\DevCache\CIV2Web\HostedReview\core-candidate-v1\files'
```

The V3/V4 SHA and size pins are fixed in `smoke.mjs`; path environment variables only select the local files and cannot change the pins. The T015 replay URL explicitly selects classic graphics (`hd=0`) so a fresh headless profile does not block on the one-time interactive graphics-choice dialog. It also enables `councilTrace=1` and `intro=diagnose`, retaining bounded Council callback, logical clip ID, and independent host-open status/result trace lines in failure evidence; these flags only enable diagnostics and do not change playback selection. The standalone opening also requires a browser-activated WebAudio context: the harness waits for the dedicated `intro-start` gate and dispatches a CDP pointer click on that button (never the game canvas), matching the player's real activation path. This is test orchestration, not a production autoplay bypass or graphics default.

The replay must exercise both media paths deliberately:

- The standalone Opening MP4 is started by the replay's explicit browser activation gesture.
- Calling `council_show` only opens the Council dialog; it does not request an advisor movie. The replay must click the Military advisor (the canonical `m-council` harness action at `52,172`, the Military button center) and allow the clip to play. This is the event that should open a logical `COUNCILn` clip through V3 and request its PCM through V4. The dialog-open screenshot alone is not media playback evidence.

## Pass criteria

The replay emits a start marker, explicitly satisfies the intro audio-activation gate using CDP input, then emits a progress heartbeat every 15 seconds containing elapsed wall time, game status, timing markers, gate visibility, virtual busy time/resume count, independent Opening/media states and counters, and local Range request/byte counters. The hard replay limit is 10 minutes; if the full observable progress signature remains unchanged for 180 seconds, the harness aborts early to release the dedicated runner. On failure, the harness captures the final game/media state, bounded tails of replay hook/call/rand logs, and a screenshot into the D-drive job output directory. The bounded JSON summary also records a diagnostic-only `modernMediaFailure` reason when a logical clip fails during open (for example, payload verification or decoder configuration); this is not emitted in ordinary sessions. These diagnostics are private job scratch; only the bounded JSON summary and screenshot may be retained by the invoking Web workflow as a 7-day artifact. Heartbeats and diagnostics are observational only and do not weaken any playback assertion.

The replay must finish without a stopped game and report all of the following:

- Native modern media open count is non-zero.
- Native decoded video frame callback count is non-zero.
- Native PCM callback count and copied PCM bytes are non-zero.
- The loopback server served non-zero bytes using HTTP 206 ranges.
- The server refuses un-ranged GET requests and ranges larger than 8 MiB.
- The browser verifies the V3/V4 pack schemas and SHA pins before playback.

A successful replay is necessary evidence for independent playback, but does not by itself prove public Worker/R2 behavior or cold-start production transfer characteristics.

## Isolation

The additional replay opt-in is accepted only when both the explicit test flag and localhost/127.0.0.1 are present. It does not relax hosted pin validation, enable query-string media selection on public hosts, or change ordinary replay behavior. The test server exposes only the two fixed local pack routes and rejects full-pack GETs.

All build caches and temporary test files must remain on D:. The invoking CI job must clean its job-specific scratch/profile/output directories at completion; do not clean the trusted candidate or immutable media-pack directories.


## V4 background audio prefetch (T015)

- The V4 companion contains PCM/clock entries for converted in-game clips; it has no OPENING entry. Opening playback remains on the existing V3 opening path and must not wait for V4.
- After the authenticated V3/V4 directory is verified, start a sequential background prefetch of the V4 PCM payloads. Do not fetch V3 clip payloads as part of this task and do not alter the Public Demo's existing first-install resource strategy.
- The player and prefetch share one in-flight/cache entry per logical clip. If gameplay requests a clip during prefetch, it joins that request; a verified PCM payload is retained for the current page session and must not be fetched twice.
- Report actual streamed V4 bytes, total V4 pack bytes, and elapsed time in the compact upper-right controls area. Hide the indicator only after every PCM entry has passed its digest check. On any failed entry, retain an incomplete status rather than claiming completion.
- Acceptance: opening playback starts independently of V4 completion; game initialization and controls remain responsive during prefetch; already-prefetched clips open without a second V4 request; a clip opened while its V4 range is downloading does not cause a duplicate range request; completion hides the indicator; V3 requests and all non-media gameplay behavior remain unchanged.
