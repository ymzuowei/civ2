# CIV2-T015 Native main integration record

Status: IN PROGRESS
Target: `main`
Integration branch: `integration/CIV2-T015-native-ready` (canonical working branch)
Base commit: `bb7a737a7b81f20883b00e838c37da6654bfadfc`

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

## Current state (2026-12-11)

- Audit record is present in this branch; canonical branch is `integration/CIV2-T015-native-ready`, based directly on Native `main` at `bb7a737a7b81f20883b00e838c37da6654bfadfc`.
- Runtime slice is present on the canonical branch: frame/range providers, local/hosted pack reader, Opening verifier/lifecycle, standalone media reader, and focused fixtures.
- These modules are not yet wired into the Native game event path. This is a staged prerequisite commit, not a completed T015 integration.
- Sparse-slot clock semantics from PR #43 are present in `standalone_media.js`; the fixture covers `[0, null, 1]` and rejects dense one-tick timing. CI validation is still outstanding.
- Native `host.h` and `video.c` remain unintegrated; `host.js` and `main.js` also do not yet bind `host_modern_open/frame/audio/close` or select the independent-media player. The historical Native patch also includes T025 Council bridge calls; those modules/ABI are absent from this branch and must be either added as a minimal dependency closure or cleanly separated from the T015 media ABI.
- The general `src/web/test/unit.mjs` runner was restored to Native `main`'s 376-line baseline plus only three T015 test imports. This removes 542 lines of unrelated feature tests that imported modules absent from the integration branch. The runner change is committed; tests have not yet been executed.
- Native `main` remains unchanged. No PR has been opened or merged.

## Acceptance checklist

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

## Branch hygiene and current head

- Use only `integration/CIV2-T015-native-ready` as the canonical integration work branch. Earlier experimental branches (`integration/CIV2-T015-native`, `-audited`, `-current`, `-runtime`) are historical workspaces and must not be merged.
- Latest recorded integration commit: `a3b9c0ee89acf98a6116586a3ec6b3ca99f4b81f` (Native ABI and HRLD compatibility gate documented).
- The branch has not been merged to `main`; no PR is open; no Native build, WASM build, browser playback test, or HRLD regression is claimed as passing.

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
