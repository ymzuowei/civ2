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

Before editing Native playback code, preserve the distinction between opaque T015 AVC clips and the later HRLD keyed/transparency path. The historical T015 PR #25 declares a 3-argument `host_modern_frame(frame, rgba, bytes)` import and its `video.c` adapter calls a `draw_frame_rgb()` helper that exists only on the divergent T015/T025 feature base, not on Native `main`. Native `main` currently has the original Indeo/YUV `draw_frame()` path with mask-aware rendering. Therefore the historical `video.c` patch is not self-contained and must not be copied verbatim.

The next ABI change must be designed against the current Candidate mask contract before it is committed: T015 opaque frames must remain compatible, and HRLD must retain its explicit mask/transparency channel. Do not silently downgrade the frame ABI to the historical 3-argument form or conflate RGBA alpha with the separate mask until the Candidate contract has been inspected. The adapter should reuse the existing Native draw/HD path or add a narrowly tested RGBA+mask rendering helper, rather than importing the entire T025 Council bridge.

Verified missing T025-era files on this branch include `src/web/council_native_trial.js`, `src/web/council_host_bridge.js`, and their corresponding test modules. They are not currently referenced by the three focused T015 tests. Do not add them merely to satisfy the historical full `unit.mjs` from the feature branch; the general runner is now reset to Native `main` plus only the Opening, local-pair, and standalone-media tests.
