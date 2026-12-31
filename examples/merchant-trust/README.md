# Merchant trust fixture

A small stand-in for a service whose live path depends on the deployment.

| Deployment | `trust-graphql` | `trust-rest` | `trust-signal-experiment` |
| --- | --- | --- | --- |
| `us-prod` | on | off (superseded) | 40% rollout |
| `eu-prod` | off (rolled back) | on | off |
| `apac-prod` | 50% rollout | off | off |

`unleash.json` and `launchdarkly.json` describe the same states. `posthog.json` is the official PostHog list response for the US production snapshot: GraphQL on, REST inactive, signal experiment at 40%. `supersedes.yml` says GraphQL succeeded REST, which is why EU can still act on the older file.

`pack-us-prod.md` is the CLI output for `us-prod` at a 1500-token budget.

```bash
npx opvalid pack --deploy us-prod --files src \
  --flags posthog.json --supersedes supersedes.yml --provider posthog
```

Run that from this directory after building the repo.
