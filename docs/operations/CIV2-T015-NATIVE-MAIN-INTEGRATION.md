# CIV2-T015 Native main integration record

Status: IN PROGRESS
Target: `main`
Integration branch: `integration/CIV2-T015-native-current`
Base commit: `bb7a737a7b81f20883b00e838c37da6654bfadfc`

## Decision

Integrate the reusable Native T015 independent-media capability into Native `main` through a narrowly scoped pull request. Do not merge the accumulated T015 feature branch or PR #38 wholesale.

## Why this is required

The Native T015 work was merged into feature branches, not Native `main`:
- PR #25 merged into `feature/CIV2-T015-production-hd` (merge commit `a928c194ca87eac677e8d890681f52f0fd761b70`).
- PR #26 merged into `feature/CIV2-T015-independent-opening` (merge commit `cf82c44996dae802562c142b0b5139360ed8feeb`).
- PR #27 remains open on `test/CIV2-T015-replay-independent-media` (head `93822d49369f7ec40e67d404b435a5fe89e62755`); its scope includes unrelated features and must not be merged wholesale.
- PR #43 remains open and adds sparse Native frame-clock preservation (head `5c71152d5ce0969cf45d679a105921879c21234c`).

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

- Audit record committed at `3c5d7d6`.
- Runtime slice committed at `1afb41d` on `integration/CIV2-T015-native-runtime`.
- The runtime slice adds the sparse frame provider, range provider, opening verifier/lifecycle, local/hosted pack range provider, standalone media reader, and focused unit fixtures.
- These modules are not yet wired into the Native game event path. This is a staged prerequisite commit, not a completed T015 integration.
- Push-triggered workflow lookup returned no runs for the runtime commit. CI validation is therefore still outstanding.
- Native `host.h` and `video.c` remain unintegrated. Their historical T015 patches depend on the earlier T025 Native Council bridge, which is absent from `main`; direct patch replay fails at those contexts.
- Safe T015 hunks for `city_view.cpp`, `game.cpp`, and `spaceship.cpp` were tested in memory against main and match, but were not committed because the media ABI is not yet present.
- Native `main` remains unchanged. No PR has been opened or merged.

## Acceptance checklist

- [x] Dependency closure reviewed; missing T025 Council bridge prerequisite identified.
- [ ] Native host/media ABI integrated.
- [ ] Independent playback runtime integrated.
- [ ] Sparse Native frame clock preserved and tested.
- [ ] Focused JS tests pass.
- [ ] Native/WASM build passes.
- [ ] Hosted media integration tests pass.
- [ ] HRLD mask/transparency regression passes.
- [ ] PR to Native main reviewed and merged.
- [ ] T027 baseline refreshed to the resulting Native main SHA.
