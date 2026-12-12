# Feature delivery policy

## Required lifecycle

Develop on a feature branch based on current main. An integration branch is optional when dependencies require it. Run automated checks and obtain actual acceptance for the product behavior. Immediately after acceptance, merge the accepted scope into main through the repository's authorized PR process. Acceptance without main integration is not completed delivery. Start subsequent work from updated main.

## Scope and regression

Preserve previously accepted features and bug fixes. Use historical acceptance evidence and exact source revisions; CI success alone is not manual acceptance. Validate the normal product entry path and consolidated regressions before merging a recovery candidate. Unfinished independent work must not block accepted delivery. It may remain in the candidate only when isolation would cause unnecessary rework or regression risk, and its incomplete behavior is disabled or unreachable by default. Do not count it as accepted.

## Current recovery

PR #61 is the preferred accepted-feature convergence candidate. HRLD H.264 and ZMSK are independent unfinished improvements, not acceptance gates for this delivery. PR #57 preserves the broader development candidate. Keep main unchanged until consolidated owner acceptance and authorized merge. Preserve immutable resource pins and existing accepted media behavior.

Record the accepted revision, acceptance evidence, PR, merge revision, and any remaining independent work. Do not leave accepted changes indefinitely on feature or integration branches.
