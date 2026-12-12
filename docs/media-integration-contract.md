# CIV2 Web Media Integration Contract

Status: proposed engineering standard, documentation-only change.
Scope: Native video entry points, browser media providers, Hosted delivery, and CI acceptance.

## Why this contract exists

A decoder compiling successfully does not mean the game can play its media. A media feature is integrated only when the complete path from a real game event to the browser resource request, decoder, Native frame callback, renderer, and cleanup has been verified.

Historically, these concerns were changed and tested separately. That allowed a valid decoder and pixel test to coexist with a game path that never requested the media. This contract makes the end-to-end path the unit of integration.

## Required architecture

Every browser-delivered media family must declare and implement all of these layers:

1. **Game event and Native call site** — the real gameplay/UI event that requests the clip, including open, playback range, timing, loop, stop, and callback behavior.
2. **Resource identity and resolution** — a stable media-family identifier and clip ID. Browser-hosted media must not depend on a physical legacy AVI existing on disk. Virtual-resource resolution must be explicit and narrowly scoped.
3. **Native provider ABI** — versioned open/frame/close contract, dimensions, pixel format, frame timing, optional mask semantics, error propagation, and ownership/lifetime rules.
4. **Browser provider** — deterministic mapping from Native clip identity to a manifest entry and media package; validates package identity, size, digest, offsets, and decoder support before exposing frames.
5. **Hosted delivery** — the production-like Hosted entry point must include the provider, manifest, package, and route. Build receipts must identify exact inputs and hashes.
6. **Renderer** — explicit alpha/mask semantics shared by ordinary and HD renderers, including opaque black, transparent pixels, clipping, and destination preservation.
7. **Lifecycle** — cancellation, seek/reopen, EOF, decoder errors, and close must release decoder, frame, mask, and scratch resources.
8. **Diagnostics** — each boundary emits a stable, searchable event or failure code. Silent fallback is prohibited for required media families.

## Normative rules

- A media family is not considered integrated if any layer above is absent.
- Do not infer browser support from a successful Native build or pixel test.
- Do not infer resource delivery from a package existing in a CI artifact.
- Do not route a new family through an existing provider unless its manifest and ABI explicitly support that family.
- Native and JavaScript ABI declarations must be changed and tested together. ABI changes require an explicit version or compatibility decision.
- Legacy AVI playback remains available for platforms that require it; browser-hosted virtual media must use a deliberate provider route.
- Existing accepted media families must have regression tests before changing shared dispatch or renderer code.
- A Hosted build must fail closed when a required provider or pinned package is absent or has a mismatched digest.
- A green CI result must be tied to the exact source commit, package digest, build receipt, and test outputs.

## Required acceptance gates

| Gate | Required evidence |
|---|---|
| G1 — Native dispatch | Unit/integration test proves the real game call site resolves the intended media family and clip ID. |
| G2 — Virtual resource | Test proves browser-hosted media opens without requiring a physical AVI file; invalid IDs are rejected. |
| G3 — ABI | Compile-time and runtime test proves parameter count, types, memory bounds, pixel format, mask length, and ownership agree across Native and JS. |
| G4 — Provider | Browser test proves manifest lookup, package pin/digest validation, decoder open, frame delivery, EOF, and close. |
| G5 — Hosted packaging | Hosted artifact contains the provider and exact pinned assets; receipt and route tests verify HEAD/Range and digest behavior. |
| G6 — Renderer | Pixel tests cover transparent preservation, opaque black, opaque colour, ordinary rendering, and HD rendering. |
| G7 — End-to-end trigger | A real or deterministic simulated gameplay event causes a browser media request and at least one frame reaches Native. |
| G8 — Regression | Existing Council, Wonder, WINWIN, and other accepted paths remain unchanged and pass their targeted tests. |
| G9 — Manual acceptance | User verifies the feature in the actual Hosted game; CI cannot substitute for this gate. |

## HRLD-specific contract checklist

HRLD is a separate media family, not an implicit extension of the V3/V4 standalone provider.

- [ ] Diplomacy call site selects HRLD using a stable civilization/clip identity.
- [ ] HRLD virtual-resource resolution does not require a physical HRLD AVI file.
- [ ] HRLD provider is registered and loaded by the Hosted entry point.
- [ ] HRLD manifest/package pin is part of the Hosted build receipt.
- [ ] Native/JS frame ABI is consistent, including mask pointer and byte length.
- [ ] Mask convention is documented once and tested: 1 means transparent; 0 means opaque.
- [ ] Frame timing, playback range, loop, stop, and close preserve diplomacy behavior.
- [ ] All failure boundaries produce stable diagnostics; no silent no-op.
- [ ] Automated end-to-end test observes a HRLD media request and a Native frame.
- [ ] Existing accepted media paths pass regression tests.
- [ ] User manually confirms envoy animation and transparency in Hosted gameplay.

## Release and change-management rules

- Implement and review each media family against this contract before marking it integrated.
- Keep Native source, browser provider, Hosted packaging, and tests in traceable commits/PRs. Cross-repository changes must reference each other by commit SHA and package digest.
- Do not merge or deploy until all automated gates pass and the required reviewer/user approval is recorded.
- Preserve local Candidate worktrees and uncommitted user changes; integration branches must be isolated.
- Record rejected approaches and missing release assets in the release documentation so the next media family can reuse the same pipeline.

## Definition of done

A media family is **implemented** when G1–G8 pass, **manually accepted** when G9 also passes, and **released** only when the accepted commits and pinned assets are present in the designated release branch and Hosted artifact.

## Native HRLD/ZMSK integration status (2026-12-12)

The integration candidate now contains the Native HRLD path and paired ZMSK renderer:

- The virtual-file admission is restricted to the 21 known HRLD leader IDs and requires both `CIV2_T015_INDEPENDENT_MEDIA` and `CIV2_T027_HRLD_MEDIA`. No global file resolver rule was relaxed.
- A physical installed HRLD AVI is preferred when present. The virtual provider is used only when the physical file is absent; missing or invalid virtual media fails closed.
- The existing three-argument `host_modern_frame(frame, rgba, bytes)` ABI is unchanged. HRLD uses a separate three-argument `host_hrld_frame(frame, rgba, mask)` import.
- ZMSK is transferred as a separate one-byte-per-pixel plane (1 = transparent, 0 = opaque). Native compositing applies it in both regular and HD-smoothed rendering paths; it is not encoded into RGBA alpha.
- The browser reader validates the HRLD package pin, MP4 metadata, per-clip payload hashes, ZMSK dimensions, frame count, offsets, and decompressed mask length. The diagnostic entry is loopback-only (`?hrld=1`).

Automated validation on the Native T027 integration commit passed: web unit suite, host teardown lifecycle, T025 Native integration contracts, T027 HRLD/ZMSK contract, WASM C build, and browser module manifest.

**Still required before product acceptance:** generate/verify the real owner-local HRLD package through the loopback route, then manually confirm envoy playback, transparency against the underlying diplomacy scene, frame synchronization, natural EOF, close/dispose, and regression-free Council/Wonder playback. The diagnostic query remains opt-in until that manual acceptance is complete.
