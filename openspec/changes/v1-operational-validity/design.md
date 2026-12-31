# Design

## Context

See proposal.md for why this exists. v1 is a local TypeScript monorepo. The labeling rules are deterministic so the same export, supersedes file, and paths always produce the same pack.

## Goals / Non-Goals

**Goals:**

- Label each retrieved file `act-on`, `explain-only`, or `verify-first` for one named deployment.
- Read Unleash and LaunchDarkly JSON without a new flag format.
- Let `supersedes.yml` express successor relationships that can disagree across deployments, including a rollback.
- Keep the markdown pack inside a caller-supplied token budget.
- Expose the same result through `opvalid pack` and the MCP tool `validate_context`.

**Non-Goals:**

- PostHog exports, hosted flag sync, accounts, and payments.
- Flag-guard parsers for languages other than TypeScript and JavaScript.
- Evaluating LaunchDarkly or Unleash rules against a user context. A rule, target, prerequisite, or partial rollout is conditional.
- Proving that an agent writes a better patch. v1 proves the pack, not downstream edits.

## Decisions

### Three labels, file scope

`act-on` is prescriptive. `explain-only` is historical and must not guide the edit. `verify-first` is unresolved. A file with mixed guards is `verify-first` even when one branch is live, and the evidence lists each flag. Splitting a file into spans would be more precise and is deferred.

Alternatives considered: a single valid/invalid bit (drops the unknown case the agent must not treat as actionable), and per-line labels (more accurate, larger pack, harder budget rules).

### Deployment maps to an export environment

`supersedes.yml` maps a deployment name to an environment key inside the export. US and EU can therefore see opposite flag states in one file. If `deployments` is omitted, the deployment name is the environment key. A non-empty map that does not contain the name is an error, so a typo does not silently label everything unknown.

### Supersedes is deployment-conditioned

An edge `newer` / `older` means the newer flag is the successor, not that the older path is dead everywhere.

- Older off and newer uniformly on → older code is `explain-only`.
- Older uniformly on and newer off → rollback, older code is `act-on`.
- Both on, or the successor is only conditional → `verify-first`.
- A two-cycle is contradictory lineage → `verify-first`.

### Uniform versus conditional

Unleash: enabled with a `default` strategy or a 100% unconstrained rollout is on. Enabled false, archived, or 0% is off. Anything constrained, segmented, partial, or unrecognized is conditional.

LaunchDarkly: environment off is off. Environment on with no rules, targets, or prerequisites, and a boolean fallthrough (or a 100% fallthrough weight) is on or off from that boolean. Split weights, rules, targets, prerequisites, and non-boolean variations are conditional.

A single-environment export (no per-environment map) applies to the requested environment. The pack records that assumption. If the export names a different environment, the command fails.

### Guards

The scanner masks comments, then records string arguments to `isEnabled`, `variation`, `boolVariation`, `useFlag`, `getFlag`, and the other wrappers listed in the README, plus `flags["key"]`. `@opvalid flag:` is read in any text file, including inside comments. Paths listed on a supersedes edge are guards even when the source has no call.

### Budget

Tokens are `ceil(chars/4)`. Files are considered explain-only, then verify-first, then act-on, and within a label by path. Items that do not fit are omitted. The header is always emitted. If the header alone exceeds the budget, `truncated` is yes and `used` may exceed `limit`.

### CLI and MCP share core

`loadAndBuild` is the only I/O entry. The CLI prints markdown or JSON. The MCP tool returns the markdown. Both discover `flags.json`, `unleash.json`, `launchdarkly.json`, and `supersedes.yml`, and both honor `OPVALID_FLAGS`, `OPVALID_SUPERSEDES`, and `OPVALID_BUDGET`.

## Risks / Trade-offs

- [Regex guards miss a wrapper or match a string that only looks like a call] → v1 documents the patterns and the `@opvalid` annotation. Unknown files stay `verify-first` rather than `act-on` when they are not TS/JS.
- [Conditional flags are common, so many files become verify-first] → that is the point of the unknown label. A later version can evaluate a supplied context.
- [Token estimate is not model-tokenizer accurate] → the budget is a ceiling the caller can lower. The pack prints the estimate name.
- [Both generations left on] → the pack refuses to pick a winner and asks the agent to verify.

## Migration Plan

Greenfield. No data to migrate. Install from a checkout, build, and point the CLI or MCP server at an export plus `supersedes.yml`.

## Open Questions

None for v1. PostHog parsing and per-span labels wait for a later change.
