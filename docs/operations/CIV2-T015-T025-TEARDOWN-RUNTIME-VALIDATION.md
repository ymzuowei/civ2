# T015/T025 terminal teardown runtime validation

Date: 2026-12-11  
Integration branch: `integration/CIV2-T015-T025-native-ready`  
PR: [#46](https://github.com/ymzuowei/civ2/pull/46) (Draft; not merged)

## Purpose

Record dynamic Node runtime evidence for the terminal `runGame()` cleanup boundary introduced in the T025 exceptional-teardown hardening. This supplements source-contract assertions; it does not replace browser UAT.

## Runtime change under test

In `src/web/host.js`, WASM acquisition/instantiation, Asyncify setup, and the game run loop are guarded by a terminal `try/finally`. The finally block stops host music, calls `councilTrial.dispose()`, and refreshes the Council stats snapshot.

Clip-scoped close remains intentionally separate: `host_quit` / `host_council_close` close the active clip without disposing the lazy provider, so another clip can be opened. Provider disposal occurs at terminal `runGame()` teardown.

## Dynamic test

Test file: `src/web/test/host_teardown.mjs`

The test invokes the real `runGame()` implementation and injects controlled WASM behavior. It covers:

| Scenario | Injected condition | Expected outcome |
|---|---|---|
| Startup rejection | WASM Promise rejects before instantiation | Original error propagates; terminal finally runs |
| `_start()` exception | Fake WASM `_start()` throws a regular Error | Original error propagates; terminal finally runs |
| Asyncify wait rejection | `_start()` invokes blocking `host_restart(1)`; its Promise rejects during the Asyncify wait | Rejection propagates; terminal finally runs |
| WASI exit | `_start()` throws `ExitStatus(7)` | `runGame()` returns exit code 7; terminal finally runs |

Every scenario asserts:
- lazy provider `dispose()` is called exactly once;
- `stats.councilShadow.sharedClipBytes` is zero after teardown.

The harness substitutes a no-op `MessageChannel` to avoid Node event-loop handles and restores patched globals in its outer finally block. The test uses a fake WASM instance for the `_start()` and Asyncify cases; it does not compile or exercise the production WASM binary.

## CI evidence

- Commit: `4d5838467049bb4da746ab29ec5694d6436993d4`
- Run [#72 / 48753739350](https://github.com/ymzuowei/civ2/actions/runs/48753739350): completed successfully.
- `web-unit`: PASS.
- `host exceptional-teardown runtime test`: PASS; log output confirms all four scenarios.
- `wasm-c`: PASS, including focused T025 Native contracts, shared WASM C build, site assembly, shipped T015/T025 runtime-module gate, and artifact retention.
- The private civ2-web overlay checkout/application/idempotency steps were skipped on this ordinary push run by design. This run is not a new overlay-applied candidate qualification.

## Regression impact and limits

- No production runtime code changed in the four-scenario test commit; it changed only `src/web/test/host_teardown.mjs`.
- The earlier runtime hardening changed `src/web/host.js` terminal cleanup structure while preserving clip-scoped close semantics and both published T015/T025 bridge ABIs.
- The dynamic harness establishes cleanup behavior for the four injected control-flow paths in Node. It does not establish browser lifecycle behavior, real decoder/resource release in a browser, normal interactive game completion with the production WASM binary, or protected local-runner acceptance.
- Browser UAT remains required for Council 0/1/2, extended sparse media, render/state-only modes, and default-startup regression.
- HRLD envoy transparency / Native ZMSK integration remains a separate T027 manual acceptance gate. No HRLD acceptance is claimed here.

## Merge status

PR #46 remains Draft and unmerged. Native `main`, the protected civ2-web runner, source lock, release pins, and deployment were not changed by this validation record. Do not merge until the outstanding browser/manual acceptance gates are recorded and the Owner explicitly approves.
