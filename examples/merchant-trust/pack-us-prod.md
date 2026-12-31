# opvalid pack

deployment: us-prod
environment: us-prod
description: US production. GraphQL merchant trust is the live path.
provider: unleash
flags: unleash.json
supersedes: supersedes.yml
tokenEstimate: ceil(chars/4)
budget: 649/1500
truncated: no
considered: 7
omitted: 0

counts:
- explain-only: 1
- verify-first: 3
- act-on: 3

## explain-only

### src/trust/restScore.ts

Explain src/trust/restScore.ts if it helps, but do not implement from it for us-prod. `trust-rest` is inactive here.

- `trust-rest` is off. Unleash environment us-prod has the flag disabled. Superseded by `trust-graphql`, which is uniformly on. GraphQL replaced the REST merchant-trust score. EU rolled that successor back. (lines 5)

## verify-first

### src/billing/legacyInvoice.ts

Verify src/billing/legacyInvoice.ts before acting on it for us-prod. Evidence is not uniform (`billing-v2` missing).

- `billing-v2` is not in the unleash export for environment us-prod. (lines 3)

### src/trust/mixedGuards.ts

Verify src/trust/mixedGuards.ts before acting on it for us-prod. Evidence is not uniform (`trust-graphql` on; `trust-rest` off).

- `trust-graphql` is on. Unleash environment us-prod enables the flag for every context (default). (lines 5)
- `trust-rest` is off. Unleash environment us-prod has the flag disabled. Superseded by `trust-graphql`, which is uniformly on. GraphQL replaced the REST merchant-trust score. EU rolled that successor back. (lines 8)

### src/trust/signalExperiment.ts

Verify src/trust/signalExperiment.ts before acting on it for us-prod. Evidence is not uniform (`trust-signal-experiment` conditional).

- `trust-signal-experiment` is conditional. Unleash environment us-prod is enabled with a 40% rollout. (lines 3)

## act-on

### src/trust/flags.ts

Act on src/trust/flags.ts for us-prod. This TypeScript/JavaScript file has no flag guard, and supersedes.yml does not retire the path.

- No flag guard. Unconditional code stays prescriptive when nothing in supersedes.yml maps the path to a retired flag.

### src/trust/formatScore.ts

Act on src/trust/formatScore.ts for us-prod. This TypeScript/JavaScript file has no flag guard, and supersedes.yml does not retire the path.

- No flag guard. Unconditional code stays prescriptive when nothing in supersedes.yml maps the path to a retired flag.

### src/trust/graphqlScore.ts

Act on src/trust/graphqlScore.ts for us-prod. Every flag guard is uniformly on, and supersedes.yml does not leave the path in conflict.

- `trust-graphql` is on. Unleash environment us-prod enables the flag for every context (default). (lines 7)
