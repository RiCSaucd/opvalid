# Tasks

## 1. Flag imports

- [x] 1.1 Parse Unleash multi-environment, features-batch, and single-environment exports. Verify with `packages/core/test/pack.test.ts` flag-export cases.
- [x] 1.2 Parse LaunchDarkly `items`, SDK `flags` maps, uniform fallthrough, and targeting rules. Verify with the same test file.
- [x] 1.3 Parse `supersedes.yml` and reject unknown deployments and identical newer/older flags. Verify with the discovery and supersedes tests.

## 2. Context pack

- [x] 2.1 Scan TypeScript/JavaScript guards and `@opvalid` annotations, ignoring commented calls. Verify with the guard tests.
- [x] 2.2 Label the merchant-trust fixture for us-prod, eu-prod, and apac-prod from both providers, including rollback and mixed files. Verify with the pack tests.
- [x] 2.3 Drop lower-priority files first under a tight token budget. Verify the budget test keeps the explain-only REST file and omits an act-on file.
- [x] 2.4 Implement `opvalid pack` markdown and JSON output. Verify with `packages/cli/test/cli.test.ts`.

## 3. MCP

- [x] 3.1 Register `validate_context(deployment, paths[])` and return the pack. Verify with `packages/mcp/test/validate-context.test.ts` against the EU rollback.

## 4. Fixture and landing

- [x] 4.1 Check in `examples/merchant-trust` exports, supersedes.yml, source, and `pack-us-prod.md`. Verify by running the built CLI on that directory.
- [x] 4.2 Build the Astro landing in `site/` with install, demo pack, MCP snippet, and the live site `https://opvalid.netlify.app/`. Verify with `npm run build -w site`.
