# opvalid

opvalid labels code a coding agent retrieved as **act-on**, **explain-only**, or **verify-first** for one named deployment. It reads a LaunchDarkly, Unleash, or PostHog export as-is, plus a small `supersedes.yml`. The pack stays inside a token budget.

Retrieved code can be relevant and still be the inactive branch, a rolled-back path, or a partial rollout. The pack tells the agent which of those it is holding.

Source: [https://github.com/RiCSaucd/opvalid](https://github.com/RiCSaucd/opvalid). Landing page: [https://opvalid.netlify.app/](https://opvalid.netlify.app/).

## Labels

| Label | Meaning |
| --- | --- |
| `act-on` | Uniformly on for this deployment, or unguarded TypeScript/JavaScript that supersedes.yml does not retire. Safe to implement from. |
| `explain-only` | Off, archived, or an older path whose successor is uniformly on. Cite it. Do not edit from it. |
| `verify-first` | Partial rollout, targeting rules, a missing flag, a mixed file, both generations still on, or a file this version cannot scan. |

Tokens are estimated as `ceil(chars/4)`. Files that do not fit are dropped act-on first, then verify-first, then explain-only.

## Install

This repo is the v1 CLI. It is not published to npm yet. From a checkout:

```bash
npm install
npm run build
npx opvalid pack --deploy us-prod --files <paths...>
```

`npx opvalid` runs the workspace bin. Pass `--flags` and `--supersedes` when the working directory has more than one export. The merchant-trust fixture has both:

```bash
cd examples/merchant-trust
npx opvalid pack --deploy us-prod --files src \
  --flags unleash.json \
  --supersedes supersedes.yml \
  --budget 1500
```

`--format json` prints the same pack as JSON. `--out pack.md` writes a file.

On disk, discovery looks for `flags.json`, `unleash.json`, `launchdarkly.json`, `posthog.json`, or `.opvalid/flags.json`, and for `supersedes.yml`. Two matches is an error until you pass a flag. `OPVALID_FLAGS`, `OPVALID_SUPERSEDES`, and `OPVALID_BUDGET` override discovery. `--provider` accepts `unleash`, `launchdarkly`, or `posthog`.

## Quickstart

`examples/merchant-trust` is a trust-score service with two implementations.

- **us-prod:** GraphQL is on, REST is off. `src/trust/restScore.ts` is explain-only. `src/trust/graphqlScore.ts` is act-on.
- **eu-prod:** the successor was rolled back. REST is act-on. GraphQL is explain-only.
- **apac-prod:** GraphQL is a 50% rollout, so that file is verify-first.

`examples/merchant-trust/pack-us-prod.md` is the checked-in US pack. Its `budget:` line is the token estimate.

## supersedes.yml

```yaml
version: 1
deployments:
  us-prod:
    environment: us-prod
    description: US production. GraphQL merchant trust is the live path.
  eu-prod:
    environment: eu-prod
    description: EU production. Rolled back to the REST trust score.

supersedes:
  - newer: trust-graphql
    older: trust-rest
    note: GraphQL replaced the REST score. EU rolled that successor back.
    olderPaths:
      - src/trust/restScore.ts
    newerPaths:
      - src/trust/graphqlScore.ts
```

An edge applies to every deployment unless `deployments` lists names. `olderPaths` and `newerPaths` count as guards even when the source has no call. A deployment named in the map is required; an unknown name fails the command. If the map is omitted, the deployment name is the environment key.

## Flag exports

Unleash: a `features` array, including per-environment strategies and the features-batch shape (`featureEnvironments` + `featureStrategies`). A client payload with only `enabled` and `strategies` is one environment and is applied to the deployment, with that assumption written on the pack.

LaunchDarkly: `{ items: Flag[] }`, a bare flag array, or `{ flags: { key: flag } }` from the SDK file data source. Boolean fallthrough and a 100% fallthrough weight are uniform. Rules, individual targets, prerequisites, split weights, and non-boolean variations are verify-first.

PostHog: the official `/api/projects/{project_id}/feature_flags/` body `{ results: Flag[] }`, or a bare JSON array of those flag objects. A flag is on when it is active, not deleted, not stale, not multivariate, and every release group is a 100% rollout with no property filters. Inactive, deleted, and 0% flags are off. A partial rollout, property filter, multivariate flag, or `status: "STALE"` is verify-first. A rollout percentage outside 0–100, or multivariate variant percentages that do not sum to 100, fails the command. A PostHog export is one project snapshot and is applied to the requested deployment. `examples/merchant-trust/posthog.json` is the US production snapshot.

## Flag guards

TypeScript and JavaScript (`.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`, `.mts`, `.cts`):

- `isEnabled("flag")`, `useFlag("flag")`, `useVariant("flag")`, `getFlag("flag")`, `hasFlag("flag")`, `checkFlag("flag")`, `flagEnabled("flag")`, `featureEnabled("flag")`, `featureIsOn("flag")`
- `variation("flag")`, `variationDetail("flag")`, `boolVariation("flag")`, `stringVariation("flag")`, `numberVariation("flag")`, `jsonVariation("flag")`
- `flags["flag"]`, `featureFlags["flag"]`, `toggles["flag"]`, `features["flag"]`

Any text file, including comments:

```ts
// @opvalid flag: trust-rest
```

Commented calls are ignored. A non-JS file with no annotation and no supersedes path is verify-first.

## MCP

`opvalid mcp` speaks stdio and registers `validate_context(deployment, paths[])`. The tool returns the markdown pack.

```json
{
  "mcpServers": {
    "opvalid": {
      "command": "opvalid",
      "args": ["mcp"],
      "env": {
        "OPVALID_FLAGS": "examples/merchant-trust/unleash.json",
        "OPVALID_SUPERSEDES": "examples/merchant-trust/supersedes.yml",
        "OPVALID_BUDGET": "1500"
      }
    }
  }
}
```

Run it from the directory that holds the export, or set the env vars to paths relative to that directory.

## Development

```bash
npm install
npm test          # vitest, then tsc, then the built CLI on the fixture
npm run build     # packages plus the Astro site
npm run site:dev  # landing page on http://127.0.0.1:4471
```

Packages:

- `packages/core` — parsers, guard scan, labels, budget
- `packages/cli` — `opvalid`
- `packages/mcp` — MCP server
- `site/` — landing page
- `openspec/` — spec-driven change `v1-operational-validity`

## License

MIT
