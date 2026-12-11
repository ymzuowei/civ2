# CIV2-T015 Native main integration record

Status: IN PROGRESS
Target: `main`
Integration branch: `integration/CIV2-T015-T025-native-ready` (current combined PR branch)
Base commit: `bb7a737a7b81f20883b00e838c37da6654bfadfc`

## Current authoritative status (2026-12-11)

This section supersedes earlier dated status snapshots below. Those snapshots are retained as history and are not current instructions or current branch state.

- Current combined branch: `integration/CIV2-T015-T025-native-ready`, proposed through Draft PR #46 (use the PR page for the live head SHA; documentation-only audit updates may advance it independently of runtime code).
- Draft PR #46: https://github.com/ymzuowei/civ2/pull/46. It targets Native `main` at base SHA `bb7a737a7b81f20883b00e838c37da6654bfadfc`; PR is open, Draft, and not merged.
- PR scope currently contains the T015 independent-media path and the selected T025 Council Shadow/sparse-media dependency closure. The long T025 feature branch was not merged wholesale; unrelated throne-batch/HD work remains excluded.
- T015's published three-argument `host_modern_frame(frame, rgba, bytes)` ABI is preserved. T025 uses its separate `host_council_*` bridge. HRLD/ZMSK mask-aware ABI work remains excluded and separately gated.
- Teardown hardening at head `5a9cf4d` changed only `src/web/host.js`, `src/web/test/unit.mjs`, and this document relative to pre-hardening head `d0937047eef944447930bfb0aaeb1a81b3bdabf8`; all other T015/T025 source files were unchanged by that hardening.
- CI run #35 (`48644101237`) passed Web unit tests, focused T025 contracts, shared WASM build, full site assembly, shipped runtime-module checks, and artifact upload.
- CI run #38 (`48645510533`) passed the same complete gate at the documentation-only head `215ef89c8a821725dea7a35f2b70189cad41e356`.
- CI run #48 (`48653436946`) passed Web unit tests, focused T025 contracts, shared WASM build, full site assembly, shipped runtime-module checks, and artifact upload after the runner/overlay compatibility findings were documented.
- CI run #50 (`48654966353`) passed the same complete Native validation gate at the documentation head that records the `civ2-web` overlay follow-up.
- The cross-repository dual-clock overlay correction is isolated in [civ2-web PR #275](https://github.com/ymzuowei/civ2-web/pull/275), Draft and unmerged. Its corrected head passed browser-source run `48654257169` and static-safety run `48654256754`. A branch-scoped in-memory application simulation confirmed all four T015 overlays apply to the combined Native source and satisfy their source postconditions; this is not browser UAT or a protected-runner preflight.
- Run #38 artifact `t015-game-c`, ID `16455701421`, size 2,103,639 bytes, SHA-256 `c4f2e0d7b5ee976f196fe5974e7805cad22832e84f374d81f74190b0724c72b9`; it contains the generated Native C/WASM module source bundle (18 files), not a browser-deployable site ZIP. Expiry `2026-12-11T20:56:36Z`.
- Remaining before merge: run the protected local-runner preflight against the exact generated build inputs/artifact; run browser UAT for Council 0/1/2, extended sparse media, render/state-only modes and default startup; exercise exceptional teardown dynamically; complete separate HRLD envoy transparency manual acceptance.
- CI/source contracts are not browser UAT or proof of runtime resource release. PR #46 must remain Draft until all manual gates are recorded and the Owner explicitly approves merging.
- Protected local-runner limitation: `serve_hosted_local.py` sets `NATIVE_PIN` from `SOURCE_LOCK["native"]["commit"]` and rejects an environment override that differs. Therefore the unchanged official runner cannot validate this unmerged PR SHA before the Web source lock is deliberately advanced. Do not edit the protected runner or source lock to bypass this. Pre-merge validation needs a separate branch-scoped, non-protected contract/preflight path plus browser UAT; official runner acceptance follows only when the exact Native SHA is admitted through the normal source-lock process.
- Cross-repository overlay audit against the exact combined Native source: `patch_t015_sparse_clock.py`, `patch_t015_sparse_shadow_consumer.py`, and `patch_t015_sparse_pair_validator.py` have matching source anchors. However, `patch_t015_dual_clock_schema.py` would reject the current `standalone_media.js` after its schema-header replacement: its postcondition still requires the older `table.samples[i].ptsUs-i*tick` / `table.samples[i].durationUs-tick` validator strings, while the combined Native source already contains the newer sparse-aware `pictureStarts` / `expectedPts` / `expectedDuration` validation. The predicted stop is `T015_DUAL_CLOCK_DENSE_VALIDATOR_REQUIRED`. This is a `civ2-web` overlay compatibility gap, not evidence that the Native sparse-clock implementation should be reverted. Preserve the newer Native logic; update and test the overlay's accepted validator contract in a separate reviewed `civ2-web` change before claiming end-to-end runner compatibility.

## Decision

Integrate the reusable Native T015 independent-media capability into Native `main` through a narrowly scoped pull request. Do not merge the accumulated T015 feature branch or PR #38 wholesale.

## Why this is required

The Native T015 work was merged into feature branches, not Native `main`:
- PR #25 merged into `feature/CIV2-T015-production-hd` (merge commit `a928c194ca87eac677e8d890681f52f0fd761b70`).
- PR #26 merged into `feature/CIV2-T015-independent-opening` (merge commit `cf82c44996dae802562c142b0b5139360ed8feeb`).
- PR #27 remains open on `test/CIV2-T015-replay-independent-media` (head `93822d49369f7ec40e67d404b435a5fe89e62755`); its scope includes unrelated features and must not be merged wholesale.
- PR #43 remains open on its original feature base; its sparse Native frame-clock correction has been ported into this integration branch's `standalone_media.js` and fixture. This is a source-level port, not a merge of PR #43.

## Baseline audit

Native `main` is `bb7a737a7b81f20883b00e838c37da6654bfadfc`.
The T015 PR #25 base `fef342872589408a07bfc7b4b454ba313d9fc83d` is 334 commits ahead and 1 behind main, with 116 changed paths in the comparison. It contains unrelated rendering, input, localization, file-dialog and HD work. It is not a safe merge base for a wholesale merge.

Several prerequisites exist on that feature base but are absent from Native main, including:
- `src/web/council_frame_provider.js`
- `src/web/council_range_provider.js`
- `src/web/council_local_pair.js`
- `src/web/council_host_bridge.js`
- `src/web/council_native_trial.js`
- `src/web/opening_native.js`

Therefore the integration must explicitly establish a minimal dependency closure rather than copying PR #25/#26 final trees or merging the accumulated branch.

## Integration rules

1. Keep the target branch based on Native main.
2. Port only code required by T015 and its direct tests/dependencies.
3. Preserve unrelated Native main behavior; resolve ABI changes explicitly.
4. Include sparse-slot frame-clock semantics from PR #43, or document a justified alternative.
5. Run focused JS tests, Native/WASM build, and hosted independent-media integration checks.
6. Run HRLD mask/transparency regression tests before declaring compatibility.
7. Record exact source SHA, integration SHA, CI run IDs, artifact hashes and manual acceptance separately.
8. Do not merge to `main` until the PR is reviewed and all required checks pass.

## Initial staged state (historical snapshot before Native-main implementation)

- Audit record is present in this branch; canonical branch is `integration/CIV2-T015-native-ready`, based directly on Native `main` at `bb7a737a7b81f20883b00e838c37da6654bfadfc`.
- Runtime slice is present on the canonical branch: frame/range providers, local/hosted pack reader, Opening verifier/lifecycle, standalone media reader, and focused fixtures.
- These modules are not yet wired into the Native game event path. This is a staged prerequisite commit, not a completed T015 integration.
- Sparse-slot clock semantics from PR #43 are present in `standalone_media.js`; the fixture covers `[0, null, 1]` and rejects dense one-tick timing. CI validation is still outstanding.
- Native `host.h` and `video.c` remain unintegrated; `host.js` and `main.js` also do not yet bind `host_modern_open/frame/audio/close` or select the independent-media player. The historical Native patch also includes T025 Council bridge calls; those modules/ABI are absent from this branch and must be either added as a minimal dependency closure or cleanly separated from the T015 media ABI.
- The general `src/web/test/unit.mjs` runner was restored to Native `main`'s 376-line baseline plus only three T015 test imports. This removes 542 lines of unrelated feature tests that imported modules absent from the integration branch. The runner change is committed; tests have not yet been executed.
- At this earlier staging snapshot, Native `main` was unchanged and no PR had yet been opened; this was superseded by the combined Draft PR #46 recorded above.

## Initial acceptance checklist (historical snapshot; superseded by current authoritative status above)

- [x] Dependency closure reviewed; missing T025 Council bridge prerequisite identified.
- [ ] Native host/media ABI integrated.
- [ ] Independent playback runtime integrated.
- [x] Sparse Native frame clock semantics ported with a negative regression fixture.
- [ ] Sparse Native frame clock test executed in CI.
- [ ] Focused JS tests pass (runner scope corrected; execution pending).
- [ ] Native/WASM build passes.
- [ ] Hosted media integration tests pass.
- [ ] HRLD mask/transparency regression passes.
- [ ] PR to Native main reviewed and merged.
- [ ] T027 baseline refreshed to the resulting Native main SHA.

## Earlier branch hygiene snapshot (superseded by current authoritative status above)

- Use only `integration/CIV2-T015-native-ready` as the canonical integration work branch. Earlier experimental branches (`integration/CIV2-T015-native`, `-audited`, `-current`, `-runtime`) are historical workspaces and must not be merged.
- Latest recorded integration commit: `a3b9c0ee89acf98a6116586a3ec6b3ca99f4b81f` (Native ABI and HRLD compatibility gate documented).
- At this earlier branch snapshot, no PR was open and no build/UAT pass was claimed. Later implementation and CI evidence are recorded in the sections below and in the current authoritative status above.

## ABI integration design gate

Separate the two delivery layers deliberately:

- **T015 Native-main baseline:** the established Native T015 ABI is the 3-argument `host_modern_frame(frame, rgba, bytes)` import. It supplies decoded opaque RGBA frames for independent-media playback. This ABI is present in the published T015-era Native feature commit `93822d49369f7ec40e67d404b435a5fe89e62755` and in the later `feature/CIV2-T027-spaceship-utf8-typewriter` branch. It is the correct baseline to port into Native `main`; do not block the T015 mainline integration on the uncommitted local Candidate extension.
- **T027/HRLD extension:** the Candidate worktree has a later, local mask-aware extension to this ABI. It is not part of the published 3-argument Native T015 contract and must remain a separate follow-up change. After T015 is integrated and tagged by SHA, rebase/reapply the HRLD mask extension and prove that transparent masks still preserve the destination pixels.

The historical `video.c` patch is still not self-contained on Native `main`: it calls `draw_frame_rgb()`, which is absent from main, although its lower-level HD helpers (`frame_run`, `frame_plane_row`, `Smooth`) already exist there. Port the RGB drawing helper as an isolated Native renderer addition, then wire the 3-argument opaque T015 callback through the existing AVI/ICDecompress adapter. Keep the original Indeo/YUV `draw_frame()` path unchanged. Do not import T025 Council bridge calls or its `trial_extra_name` allow-list just to enable T015 modern clips; define a minimal T015 clip allow-list and tests independently.

Verified missing T025-era files on this branch include `src/web/council_native_trial.js`, `src/web/council_host_bridge.js`, and their corresponding test modules. They are not currently referenced by the three focused T015 tests. Do not add them merely to satisfy the historical full `unit.mjs` from the feature branch; the general runner is now reset to Native `main` plus only the Opening, local-pair, and standalone-media tests.

## Delivery layering decision (2026-12-11)

- The canonical T015 baseline is the published 3-argument Native `host_modern_frame(frame, rgba, bytes)` ABI, confirmed in Native commit `93822d49369f7ec40e67d404b435a5fe89e62755` and `feature/CIV2-T027-spaceship-utf8-typewriter`.
- The five-argument/mask-aware Candidate work is a later uncommitted T027/HRLD extension. It must not be folded into the T015-to-main PR; preserve it separately and reapply after the T015 mainline SHA is established.
- Native `main` already contains the HD run/plane primitives used by the historical RGB renderer (`frame_run`, `frame_plane_row`); the missing piece is the `draw_frame_rgb` adapter itself, not the entire HD subsystem.
- This split avoids turning the T015 foundational integration into an accidental HRLD ABI redesign while retaining an explicit compatibility gate for the follow-up.


## Source-level port findings (2026-12-11)

The following was checked directly against Native main and the published T015 source at 93822d49369f7ec40e67d404b435a5fe89e62755:

### Native video adapter

- Native main's src/platform/video.c is 867 lines and has the existing Indeo/YUV draw_frame() implementation. It does not contain modern_name, modern_open, MODERN_FCC, draw_frame_rgb, or any host_modern_* call.
- The published T015 video.c adds a modern logical AVI adapter guarded by __wasm__: a bounded AVI basename gate, metadata validation, synthetic video/audio stream metadata, and a C2M4 decompressor path. The game continues to use its existing AVI stream/decompressor lifecycle.
- Its modern frame path calls the established three-argument host_modern_frame(frame, rgba, bytes), checks status 1/2, then draws the opaque RGBA through draw_frame_rgb().
- The historical draw_frame_rgb() is a refactor of the current main renderer, not a replacement for HD primitives. It accepts optional RGBA: modern frames read RGB bytes, while original Indeo frames keep the existing YUV/mask/key conversion. The safe port is to add the RGBA input branch while preserving the existing legacy branch byte-for-byte where practical.
- The T015 historical file also contains T025-only Council trial state, host_council_* calls, and trial_extra_name(). Those are not required for independent modern playback and must be excluded. The T015 allow-list should be explicit and limited to required Opening/Council/Wonder/Anarchy/Launch/WINWIN IDs; verify exact IDs against the media manifest and tests before committing.
- The T015 codec adapter also owns a frame buffer and modern-codec flag in Codec; those resources must be freed on ICClose, and the modern owner must be released exactly once by AVIFileRelease.

### Web host and page wiring

- Native main's src/web/host.js has no modern-media import handlers. The published T015 host receives opts.independentMedia, exposes synchronous close/audio callbacks, and uses async blocking imports for open/frame. The frame handler copies exact RGBA bytes into WASM memory and distinguishes an empty sparse slot from an error.
- Published T015 src/web/main.js opens the pinned video/audio range packs, calls readIndependentDirectory(), creates the player with createIndependentPlayer(), and passes independentMedia into runGame(). The T015 code also has separate opening-only setup and media-mode diagnostics; avoid copying unrelated T025 Council experiment branches.
- The canonical integration branch currently contains the reader/provider modules and focused tests, but its main.js and host.js remain Native-main versions; the browser player is not yet instantiated or passed through. This confirms that the Web runtime files are currently staged prerequisites only.

### ABI and regression boundaries

- Add only the four established imports: host_modern_open, host_modern_close, host_modern_audio, and the 3-argument host_modern_frame. Do not add Council ABI declarations to the T015 PR.
- Keep the later Candidate mask-aware frame extension out of this port. T015 modern frames are opaque RGBA; HRLD mask/transparency behavior remains in the separate T027 follow-up.
- Before accepting the port, tests must cover malformed metadata rejection, allow-list rejection, exact byte-length checks, empty sparse slots, audio reads, owner cleanup, and unchanged Indeo/HRLD behavior.
- Current branch comparison remains 9 commits ahead / 0 behind Native main, with 11 changed paths. No ABI code or browser wiring has been committed; no build or test pass is claimed.


## CI reuse assessment (2026-12-11)

- Native main currently has one Actions workflow, .github/workflows/release.yml. It runs on pushes to main or manual dispatch; it does not run on pull_request or pushes to feature branches. Opening a PR alone will therefore not execute its build or unit-test jobs.
- The existing workflow already provides the useful build steps: tools/fetch-toolchain.sh, python3 tools/build_port.py module c, and the Linux 32-bit unit-test runner. It also uploads the intermediate game-c artifact with one-day retention and reuses it for Windows/Linux/macOS packaging within that workflow.
- Do not trigger the full release workflow on Native main merely to validate this feature: it publishes the latest release and is not a safe PR validation target. Before the first code PR, add a narrowly scoped non-publishing validation workflow that reuses the existing build/test commands and avoids rebuilding the shared WASM C artifact more than once. Keep the normal release workflow unchanged.
- JavaScript module tests also need an explicit invocation in that validation workflow. First inspect the repository's existing test/runtime conventions and available browser tooling; do not introduce a Node server dependency just to run browser-independent fixtures.
- Latest canonical branch comparison after this documentation commit: 10 commits ahead, 0 behind Native main; 11 changed paths. No source ABI port has been committed.


## Focused validation workflow added (2026-12-11)

- Added .github/workflows/t015-native-validation.yml on the canonical integration branch (commit abd49f7b360f0de29bbdc6f7e3ce731e2e41d5c9).
- It runs the existing browser-independent Web unit runner, which includes the three staged T015-focused modules, on Node 22; and separately installs the existing WASI toolchain and builds the shared WebAssembly C module once.
- It is limited to pull requests targeting main, pushes to this integration branch, and manual dispatch. It has read-only contents permission and only retains the compiled intermediate artifact for one day. It does not publish releases, update latest, or change the existing release workflow.
- The workflow file was fetched back and checked after creation. GitHub did not yet report a workflow run for the commit at the time of this record; therefore no test or build pass is claimed. If push-trigger execution is not available on the feature branch, manual dispatch or the first PR will be used to invoke it.
- Canonical branch is now 12 commits ahead / 0 behind Native main, with 12 changed paths. Native ABI, video renderer and browser runtime wiring remain unimplemented; this workflow currently validates the staged modules and existing WASM C build only.


## Detailed Native and browser lifecycle map (2026-12-11)

The published T015 implementation was re-read at `93822d49369f7ec40e67d404b435a5fe89e62755`, alongside the canonical integration branch. This narrows the port to the following lifecycle; it is not permission to copy the historical files wholesale.

| Area | Published T015 behavior | Required mainline treatment |
|---|---|---|
| `src/host/host.h` | Four WASM imports: `host_modern_open`, `host_modern_close`, `host_modern_audio`, and the 3-argument `host_modern_frame(frame, rgba, bytes)`. | Add only these four declarations under `__wasm__`. Exclude all `host_council_*` imports. |
| `AviFile` / `AVIFileOpenA` | A synthetic AVI object represents one verified independent clip; metadata is range-checked before streams are exposed. | Add a modern-owner state and strict independent clip allow-list. Do not copy the historical `trial_extra_name` helper or its Council trial coupling. |
| `AVIStreamRead` | Video samples return their native frame index; audio reads exact PCM byte ranges through `host_modern_audio`. | Port the modern-only branch while leaving original AVI sample reads unchanged. Preserve bounds and exact byte counts. |
| `AVIFileRelease` | Releases the modern browser owner exactly once. | Keep one owner and one close path, including partial-open failures. Exclude Council shadow-owner cleanup. |
| `Codec` / `ICLocate` / `ICSendMessage` | Modern codec tag selects a synthetic decoder; frame callbacks return opaque RGBA and sparse empty slots are status 2. | Add a modern flag and bounded RGBA scratch buffer. Preserve the legacy IV41 decoder and no-picture semantics. |
| `draw_frame_rgb` | Shared renderer accepts optional RGBA; null retains original YUV/mask/key handling. | Extract the RGBA branch without changing the existing Indeo/YUV path. Keep the 3-argument T015 ABI opaque-only; no HRLD mask semantics. |
| `ICClose` | Releases the Indeo decoder and modern RGBA scratch allocation. | Free each resource exactly once; do not carry over Council counters or render-elision state. |
| `src/web/host.js` | `runGame(opts)` maps four imports to `opts.independentMedia`; open/frame are async blocking imports, close/audio are synchronous. | Port only the modern callback wiring and memory-copy checks. The historical file imports `council_native_trial.js` and contains T025 Council state; do not copy that dependency. |
| `src/web/main.js` | Opens pinned video/audio ranges, verifies the directory, creates the independent player, passes it to `runGame`, then disposes it. | Port the smallest startup/cleanup slice. Avoid historical T025 Council modes, opening experiments, diagnostics, and unrelated startup changes. |

The historical modern AVI adapter also relies on a single active modern owner. Its allow-list must be authored independently from the exact published T015 manifest; the historical `trial_extra_name` currently bundles Anarchy, Wonder, Launch and WINWIN names with Council-trial logic. Do not infer the final list from that helper alone. Confirm it against the current V4 directory and add allow-list tests before wiring.

### Current CI result and fixture correction

- The focused workflow ran on commit `ba0bdf7433045e7364abd76996d72330b0f692ce`, run `48616507076`.
- `wasm-c` completed successfully: existing WASI toolchain installation, `python3 tools/build_port.py module c`, and one-day artifact upload all passed.
- `web-unit` failed in `src/web/test/standalone_media.mjs`: the negative dense-clock fixture shortened the first sample duration but left the next PTS unchanged. The earlier `planCouncilSeek` validation therefore correctly raised `SAMPLE_ORDER` before the intended `MODERN_DENSE_CLOCK` assertion.
- Corrected the fixture in commit `c6e594046a92721cd108f6ca7101ea2ba130ee55`: the second sample PTS/duration now move together, preserving a valid contiguous sample table while still violating the sparse native-slot clock. This is a fixture correction, not a validator relaxation.
- The corrected commit has not yet been rerun by CI at the time of this record. No Web test pass is claimed.

### Intermediate branch status before scoped implementation (historical snapshot)

- Canonical integration branch comparison: 13 commits ahead / 0 behind Native main; 12 changed paths before the fixture correction.
- The branch still contains staged Web modules and the validation workflow only. Native ABI, `video.c` renderer/codec changes, and `host.js`/`main.js` runtime wiring are not implemented.
- At this intermediate snapshot no PR had yet been opened. This was superseded by the combined Draft PR #46; Native `main` remains unmerged. The HRLD mask-aware Candidate ABI remains a separate T027 follow-up.


## Native-main scoped implementation update (2026-12-11)

The first end-to-end T015 media path is now ported on the integration branch, without importing the historical T025 Council implementation.

### Native C/ABI

- Added the four published T015 imports under `__wasm__` in `src/host/host.h`: `host_modern_open`, `host_modern_close`, `host_modern_audio`, and the opaque three-argument `host_modern_frame(frame, rgba, bytes)`.
- `src/platform/video.c` now includes the host declarations only for WASM and carries a single modern AVI owner.
- The allow-list is explicit: Council0–2, Anarchy0–2, Wonder00–27, Launch, and WINWIN. It is not delegated to the historical `trial_extra_name` helper and has no T025 Council trial coupling.
- Modern metadata is range-checked before synthetic video/audio streams are exposed. A known, explicitly classified non-converted clip may fall back to the original AVI parser; an invalid/missing converted clip fails closed.
- Modern video sample reads return the native frame index; audio sample reads request exact bounded PCM ranges. `AVIStreamFindSample` clamps against the modern stream length without dereferencing legacy AVI sample arrays.
- The codec allocates a bounded RGBA scratch buffer and requests frames through the three-argument ABI. Empty sparse native slots return without touching the destination.
- The existing renderer now accepts an optional opaque RGBA source. The original Indeo/YUV and transparency-mask path remains the null-RGBA branch; no HRLD mask-aware ABI or alpha interpretation was introduced.
- `AVIFileRelease` closes the browser owner once; `ICClose` frees the codec scratch allocation. The browser host's quit/close calls are idempotent.

### Browser runtime

- `src/web/host.js` now implements the four modern imports. Frame/open callbacks use Asyncify's promise-return convention; audio is synchronous. Metadata and byte spans are checked against the current WASM memory before copying.
- `src/web/main.js` creates the player only when both immutable hosted media/audio pins exist, or on the explicit owner-only localhost replay path (`civ2TestStandaloneMedia`, `mediaStandalone=1`, and a pinned audio-pack query value). The default game session does not fetch or open media packs.
- The WASI environment flag `CIV2_T015_INDEPENDENT_MEDIA=1` is set only when the verified player exists. The player is passed to `runGame` and disposed after the game exits.
- T025 optional opening-video/trial behavior, Council shadow/trial imports, diagnostics, and HRLD mask support remain excluded from this port.

### Validation

- Workflow run `48622512579` (run #13) passed both jobs after the initial Native codec bridge: Web unit tests and the WASM C module build/artifact upload.
- Workflow run `48622792587` (run #14) passed both jobs after adding source-contract assertions for all four imports and the page-to-host-to-Native bridge.
- The tests establish source wiring and successful WASM compilation. They do **not** establish browser playback, original game AVI call-order compatibility, audio synchronization, or user manual acceptance. Those remain explicit next validation gates.
- At this earlier implementation snapshot the branch comparison was 25 commits ahead / 0 behind Native main, with 16 changed paths. Later T025 integration and PR #46 are recorded below.


## Follow-up hardening and manual acceptance gate (2026-12-11)

- Added cleanup if the pre-run test hook throws: the independent player is disposed before the error propagates.
- Extended source-contract tests to verify that the legacy renderer still receives a null-RGBA call and that T025 bridge symbols (`media_trial_owner`, `trial_extra_name`, `host_council_*`) do not leak into the Native T015 port.
- Workflow run `48623458128` (run #17) correctly built the WASM C module but failed the Web test because its first T025-exclusion assertion rejected ordinary `COUNCIL*.AVI` allow-list literals and a comment. The assertion was narrowed to implementation symbols; no product code or validation behavior was weakened.
- Workflow run `48623604133` (run #18) passed both Web unit tests and the WASM C build/artifact upload with the corrected guard.
- At the time of this earlier hardening update, the branch was 29 commits ahead / 0 behind Native main with 16 changed paths. The combined Draft PR #46 was opened later; no merge has occurred.

### Required manual/browser acceptance before proposing a PR

1. **Default-off check:** load the normal Native main page without hosted media meta pins and without the localhost replay flag. Confirm no independent media HEAD/range requests occur and the environment flag is absent.
2. **Local pinned path:** on localhost only, set the owner test flag and `mediaStandalone=1`, with a valid `mediaAudio=<sha256>:<bytes>` pin. Confirm both packs pass their immutable pin and schema checks before the player is passed to WASM.
3. **Clip coverage:** exercise Council0–2, Anarchy0–2, Wonder IDs present in the directory, Launch and WINWIN. Confirm PCM audio is copied exactly and verified-silent entries remain silent.
4. **Legacy exceptions:** verify only Wonder03, Wonder12 and Wonder26 may return the explicit legacy-fallback status. A missing/invalid converted entry for any other allow-listed clip must fail closed rather than silently opening an original AVI.
5. **Frame clock:** test forward seek, backward seek, repeated frame requests, sparse empty native slots, and natural EOF. Empty slots must leave the existing destination untouched; repeated frame requests must not corrupt decoder state.
6. **Ownership/cleanup:** close a clip, open another, exit the game, and force a pre-run test-hook failure. Confirm no stale modern owner, decoder, PCM buffer, or pack range remains.
7. **Legacy regression:** exercise a legacy Indeo AVI and the HRLD envoy path independently. T015 remains opaque-only; HRLD transparency/mask acceptance belongs to the separate T027 follow-up.

A green source-unit/WASM compile run is necessary but not sufficient for PR readiness. Do not mark the independent playback path manually accepted until this matrix has been exercised in a browser with the pinned media artifacts.


## Owner-local runner compatibility audit (read-only, 2026-12-11; historical finding)

The protected `ymzuowei/civ2-web/scripts/serve_hosted_local.py` was inspected read-only; it was not edited.

- Its printed localhost URL supplies `mediaStandalone=1` and the exact `mediaAudio=<sha>:<bytes>` pin, and it injects `window.civ2TestStandaloneMedia=true`. It patches only the V3 local pack pin in `council_local_pair.js` and serves the paired V4 audio route. The Native page names the owner-only gate `localStandalone` to match this runner's source preflight.
- At the time of this audit, the T015-only branch lacked `council_native_trial.js`, which the runner's `validate_native_build` requires. We correctly did not add a dummy file or pull T025 code into that T015-only branch just to satisfy the runner.
- This finding is superseded by the current combined PR #46: the selected T025 dependency closure, including `council_native_trial.js`, is now part of the combined branch and the CI site assembly verifies shipped T015/T025 runtime modules. This makes the prior missing-file blocker obsolete; it does **not** prove the protected runner's full preflight passes.
- Workflow runs `48624069773` (run #20) and `48624274626` (run #21) are retained as historical validation of the earlier `localStandalone` marker alignment.
- The protected runner remains unmodified. Current preflight must be run against a site assembled from the exact combined PR head and its matching pinned local media inputs. If the preflight exposes another incompatibility, record it first; do not weaken the runner or add unrelated compatibility code without approval.

The next acceptance step is to assemble the combined branch's site from its exact build inputs, run the protected runner's `validate_native_build` preflight, and then execute the browser matrix above.
## T025 Council Shadow integration tranche (2026-12-11)

The T025 Native feature branch is not merged wholesale. Its 325-commit divergence contains unrelated work (including throne-batch/HD rendering changes); this integration extracts only the Council Shadow, sparse media mapping, decoder state-only, and required build/test paths.

### Combined branch

- Branch: `integration/CIV2-T015-T025-native-ready`
- Base: the validated T015 integration branch `integration/CIV2-T015-native-ready` at `386f7eef6d0f089f9348d08a138314aec39fcbec`.
- At the time this tranche entry was first recorded, no PR had yet been opened. The current combined branch is now proposed through Draft PR #46; it remains unmerged.
- T015's published three-argument `host_modern_frame(frame, rgba, bytes)` ABI remains intact. T025 adds a separate `host_council_*` ABI; neither bridge replaces the other.

### T025 behavior included

- Explicit localhost-only `councilShadow=1` selection. Ordinary startup and browser test sessions do not enable the trial.
- Council source bytes are selected from the local game files and verified against the chosen local media pair before Native opens the Shadow owner.
- Native legacy DIB decode remains first and authoritative. The browser scheduler is called only after a successful visible opaque legacy decode; it is non-blocking.
- The Council Shadow scheduler uses the verified Native slot map and dense picture table, bounded latest-frame scheduling, bounded GOP decoding, and explicit disposal.
- `mediaPack=3` enables the extended local pair (Wonder/Anarchy/Launch/Winwin) only when explicitly selected; those selected source clips are routed away from the T015 modern adapter so the T025 source identity can be checked.
- Optional `councilRender=1` can replace only an exact opaque frame. Frames carrying the original Indeo transparency mask remain on the Native DIB path. `councilStateOnly=1` is separately gated and only elides output after successful reference-state decoding and strict opaque/inter-frame checks.
- The Web build page list now includes the T015 and T025 runtime modules; source-only presence is not treated as sufficient.

### Deliberately excluded

- The unrelated throne-batch/HD graphics changes and other feature-branch work.
- Any HRLD/ZMSK alpha or transparency ABI change. T025's opaque-only render guard does not complete the separate HRLD acceptance work.
- Any change to frozen media payloads, V3/V4 identities, Worker/R2 configuration, release pins, or deployment behavior.
- Any change to the protected Web local runner.

### Validation recorded

- Native validation run `48637897277` (run 23): Web unit and WASM C build passed.
- Native validation run `48638332014` (run 24): Web unit and WASM C build passed.
- Focused Python contract tests cover callback ordering, both ABIs, local-only startup, sparse scheduling/resource bounds, opacity preservation, state-only decode ordering, and build module inclusion.
- These checks establish source/build integration only. They do not replace browser UAT with the exact local source AVI and selected `.civ2media` pack.

### Remaining acceptance

1. Build the combined Native site and confirm the protected local runner preflight sees `council_native_trial.js` and all imported modules.
2. With the full local game source available, verify Council 0/1/2 Shadow scheduling and clean close; verify default startup without query flags remains unchanged.
3. For `mediaPack=3`, verify the extended sparse pack against its source AVIs, including null-slot behavior and Wonder/Anarchy/Launch/Winwin lifecycle.
4. Separately exercise opaque render and state-only modes; confirm transparent HRLD frames continue to use Native rendering.
5. Record browser evidence before proposing the combined branch for review against Native `main`.


## T025 exceptional teardown hardening (2026-12-11)

### Change record

- Scope: `src/web/host.js` only for runtime behavior. The WASM module acquisition/instantiation, Asyncify setup, and game run loop are now inside one `try/finally` boundary.
- On every exit from that boundary (normal game return, `ExitStatus`, rejected WASM promise/instantiation, or an unexpected `_start()`/resume error), the `finally` block stops host music, calls `councilTrial.dispose()`, and refreshes the Council stats snapshot.
- `host_quit` and `host_council_close` remain clip-scoped and continue to call `closeCouncil()`. This intentionally preserves lazy provider reuse between clips; provider destruction occurs only at terminal `runGame` teardown.
- The normal return value and the published T015 `host_modern_*` ABI, T025 `host_council_*` ABI, Native decoder/renderer, source selection, sparse frame mapping, media payloads, and HRLD/ZMSK behavior are unchanged.
- `src/web/test/unit.mjs` adds source-contract assertions that the WASM/run region is guarded by `finally`, terminal disposal is present there, and clip close remains distinct from provider disposal. Existing `council_native_trial.mjs` tests continue to exercise lazy provider reuse, close/reopen across clips, in-flight load cancellation, and exactly-once provider disposal.

### Regression impact matrix

| Path | Expected behavior | Regression check |
|---|---|---|
| Normal game return / `ExitStatus` | Music stops; provider disposed once | Existing unit suite; browser normal-exit smoke |
| WASM promise rejection / instantiate failure | Provider disposed despite startup failure | New teardown source contract; add runtime harness if host DOM setup is later isolated |
| Unexpected `_start()` or Asyncify resume error | Error still propagates to `main.js` catch; provider disposed in finally | New teardown source contract; injected browser failure smoke |
| `host_quit` / individual clip close | Active clip closes, provider remains available for next clip | Existing lazy-provider multi-clip tests |
| Async lazy load in flight during close | Stale completion is ignored; terminal dispose releases provider | Existing in-flight cancellation/dispose tests |
| Options restart via page navigation | Flush and navigation semantics unchanged; old page environment is reclaimed | Browser restart smoke; verify saved-game flush |
| T015 independent media | Its existing explicit disposal path remains unchanged | Existing standalone-media tests plus browser T015 playback smoke |
| Legacy Indeo and HRLD transparency | Native DIB/mask path remains authoritative | Existing Native source contracts plus separate HRLD manual test; no HRLD acceptance claimed |

### Explicitly out of scope

No changes to `src/platform/video.c`, `src/auto/sound.cpp`, Native headers/ABI, `council_native_trial.js`, `council_host_bridge.js`, `council_range_provider.js`, `council_local_pair.js`, `council_frame_provider.js`, `standalone_media.js`, `main.js`, build workflows, release pins, or protected local runner. No changes to T015/T025 media behavior or HRLD/ZMSK integration.

Validation status: the teardown source-contract assertions passed in CI run #35 (`48644101237`), together with Web unit tests, focused T025 contracts, WASM build, site assembly and shipped-module checks. This is source/compile/build evidence only; it does not constitute browser UAT, dynamic exceptional-cleanup proof, or HRLD manual acceptance.

## Latest integration evidence (2026-12-11)

- Native validation run `48655183417` (run 52), at head `53a911f2c259d670b58e9d9d5c5b9f8b3e63ffe8`, completed successfully:
  - browser-independent Web unit tests;
  - focused T025 Native integration contracts;
  - shared WASM C module build;
  - full Web site assembly from the already-built module;
  - shipped T015/T025 runtime-module presence gate;
  - compiled module artifact retention.
- The retained `t015-game-c` artifact is artifact `16460065774`, SHA-256 `ac9522aabf98c91ef2484fdd00871bd64f544bed27082534498f5fe8d5a7c6a7`. It is the compiled module, not a retained assembled-site bundle.
- The separate civ2-web overlay compatibility PR #275 is still Draft and unmerged. Its latest head `c7d209c0950fc262a6fa8a18f213f5f6d4187a4d` passed pinned-source tests (run `48656402848`), public scaffold/static-safety checks (run `48656402680`), and PR issue traceability (run `48656402678`).
- A branch-scoped source simulation applied all four overlay patchers to the exact Native PR source and passed their postconditions. This remains source-level simulation only.
- The official civ2-web local runner continues to require the Native SHA recorded in its source lock. Therefore the unmerged Native PR cannot be substituted into that protected runner by environment override. No runner, source lock, or release pin was changed to bypass this guard.

### Remaining validation boundary

The successful Native CI site assembly does not itself run the civ2-web private overlay pipeline, and run 52 retained only the compiled WASM module. The combined overlay-applied candidate site has not yet been built and browser-tested under the protected runner. Browser UAT with the full local media source remains required; no HRLD/ZMSK manual acceptance is claimed.


## Overlay-applied candidate build qualification (2026-12-11)

- Manual workflow-dispatch run [#66 / 48679857769](https://github.com/ymzuowei/civ2/actions/runs/48679857769) completed successfully on combined Native head `9bed26065927445d96f96ef2ebbf168eafc02c0f`.
- Both jobs passed: `web-unit` and `wasm-c`. The latter completed focused T025 Native contracts, the shared WASM C build, full Web site assembly, overlay checkout/application, idempotency verification, shipped T015/T025 runtime-module gate, and artifact retention.
- The private `ymzuowei/civ2-web` checkout succeeded at the exact reviewed overlay commit `c7d209c0950fc262a6fa8a18f213f5f6d4187a4d`. The checkout used `CIV2_WEB_READ_TOKEN` and `persist-credentials: false`; logs mask the credential.
- All four patchers applied to the assembled `build/web` site:
  - `patch_t015_sparse_clock.py` → `CIV2_T015_SPARSE_CLOCK_RUNTIME_OVERLAY=APPLIED`
  - `patch_t015_sparse_shadow_consumer.py` → `CIV2_T015_SPARSE_SHADOW_CONSUMER=APPLIED`
  - `patch_t015_sparse_pair_validator.py` → `CIV2_T015_SPARSE_PAIR_VALIDATOR=APPLIED`
  - `patch_t015_dual_clock_schema.py` → `CIV2_T015_DUAL_CLOCK_SCHEMA_OVERLAY=APPLIED`
- The second pass ran all four patchers again and each returned `ALREADY_APPLIED`; the workflow explicitly required that marker for every script.
- The shipped-module gate verified all eight required T015/T025 runtime modules in `build/web`.
- Artifact `t015-game-c`, ID `16471847491`, size 2,103,639 bytes, SHA-256 `2e86cf51059211332d78713168db5137ed52e64f8d1cc11580c9816f55d88e8a`, one-day retention. The upload path was only `build/wasm/c`; neither the private overlay checkout nor assembled `build/web` was uploaded.
- This closes the CI overlay-application/idempotency gap. It does **not** establish protected-runner acceptance or browser UAT, and does not qualify HRLD/ZMSK transparency. PR #46 remains Draft; Native `main`, source lock, protected runner, release pins, and deployment were not changed by this run.
