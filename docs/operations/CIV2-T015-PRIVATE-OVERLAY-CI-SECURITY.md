# CIV2 T015 private overlay CI credential boundary

Date: 2026-12-11

## Scope

Native Draft PR #46 needs to apply the private `ymzuowei/civ2-web` T015 overlays to a branch-scoped candidate site. The overlay source is pinned to commit `c7d209c0950fc262a6fa8a18f213f5f6d4187a4d`.

## Workflow boundary

The Native workflow at `.github/workflows/t015-native-validation.yml` permits the cross-repository checkout, overlay application, and idempotency check only when both conditions are true:

- Event is `workflow_dispatch`.
- Ref is exactly `refs/heads/integration/CIV2-T015-T025-native-ready`.

Pull-request and push-triggered runs still perform their ordinary Native validation, but skip the private checkout and all overlay steps. The private token is not passed to shell steps.

The checkout action receives `CIV2_WEB_READ_TOKEN` directly as its `token` input and sets `persist-credentials: false`.

## Credential requirements

If configured, `CIV2_WEB_READ_TOKEN` must be a fine-grained token with:

- Resource owner: `ymzuowei`.
- Repository access: only `civ2-web`.
- Repository permission: `Contents: Read-only` (plus GitHub's required read-only Metadata permission).
- A short expiration appropriate to this qualification run.

Never put the token in source, command-line arguments, logs, artifacts, chat, or workflow output. Do not upload it as an artifact.

## Artifact boundary

The workflow retains only `build/wasm/c` as `t015-game-c` with one-day retention. It does not upload the private overlay checkout or the assembled `build/web` directory. The private source is used during the runner's lifetime to patch the local candidate site and is not included in the retained artifact.

## Residual trust

This is risk reduction, not a claim of zero risk. A person able to change and manually dispatch workflows on the trusted integration branch is inside the trust boundary. Keep that branch restricted to trusted maintainers and review workflow changes. Revoke the fine-grained token and remove the repository secret after overlay qualification is complete.

## Validation status

- Workflow update committed as `7c6598d0658f13a3693a460f72aaa0595acf0aa3`.
- The committed workflow was fetched again and its conditions, checkout token handling, and artifact path were verified.
- No manual overlay workflow run has yet been performed. It still requires the repository secret and a manual dispatch on the trusted branch.
- PR #46 remains Draft; Native `main` has not been changed or merged.
