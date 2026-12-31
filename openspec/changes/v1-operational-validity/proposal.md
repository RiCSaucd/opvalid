# Proposal

## Why

Coding agents treat retrieved code as something they can implement from. In a flagged codebase that code is often the inactive branch, a rolled-back path, or a partial rollout. Relevance does not say which. opvalid v1 answers that for one deployment using the flag export a team already has.

## What Changes

- `opvalid pack --deploy <name> --files <paths>` writes a markdown or JSON pack that labels each file `act-on`, `explain-only`, or `verify-first`.
- The pack reads Unleash or LaunchDarkly export JSON and `supersedes.yml`, and stays inside a token budget.
- TypeScript and JavaScript flag guards are the first patterns scanned. `@opvalid flag:` annotations work in any text file.
- An MCP server exposes `validate_context(deployment, paths[])` and returns the same pack.
- A static landing page documents the command. The domain in that copy is a placeholder.

## Capabilities

### New Capabilities

- `flag-imports`: Parse Unleash and LaunchDarkly exports, and the supersedes graph that maps deployments to those environments.
- `context-pack`: Label retrieved files for one deployment and render a budgeted pack from the CLI.
- `validate-context`: MCP tool that returns that pack for a deployment and a set of paths.

### Modified Capabilities

## Impact

- New packages: `@opvalid/core`, `@opvalid/cli`, `@opvalid/mcp`, and `site/`.
- Inputs are local JSON and YAML. v1 does not call LaunchDarkly, Unleash, or a hosted sync API.
- Agents gain a stdio MCP tool and a CLI. No account, database, or purchased domain.
