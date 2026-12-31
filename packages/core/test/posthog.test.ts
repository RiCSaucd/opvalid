import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  OpvalidError,
  buildPack,
  loadAndBuild,
  parseFlagExport,
  parseSupersedes,
} from "@opvalid/core";

const example = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../examples/merchant-trust",
);

function posthogFlag(
  key: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 11,
    key,
    name: key,
    active: true,
    deleted: false,
    filters: {
      groups: [{ properties: [], rollout_percentage: 100 }],
      multivariate: null,
      payloads: {},
    },
    rollout_percentage: 100,
    ensure_experience_continuity: false,
    ...overrides,
  };
}

describe("PostHog flag exports", () => {
  it("detects the official results wrapper and treats a 100% flag as on", () => {
    const catalog = parseFlagExport({
      count: 1,
      next: null,
      previous: null,
      results: [posthogFlag("trust-graphql")],
    });
    expect(catalog.provider).toBe("posthog");
    expect(catalog.environments).toBeNull();
    expect(catalog.flags["trust-graphql"]?.byEnvironment["*"]?.applicability).toBe("on");
  });

  it("detects a bare array of PostHog flag objects", () => {
    const catalog = parseFlagExport([posthogFlag("trust-graphql")]);
    expect(catalog.provider).toBe("posthog");
    expect(catalog.flags["trust-graphql"]?.byEnvironment["*"]?.applicability).toBe("on");
  });

  it("treats inactive and deleted flags as off", () => {
    const catalog = parseFlagExport({
      results: [
        posthogFlag("paused", { active: false }),
        posthogFlag("removed", { deleted: true }),
      ],
    });
    expect(catalog.flags.paused?.byEnvironment["*"]?.applicability).toBe("off");
    expect(catalog.flags.removed?.byEnvironment["*"]?.applicability).toBe("off");
    expect(catalog.flags.removed?.byEnvironment["*"]?.evidence).toMatch(/deleted/i);
  });

  it("treats a stale flag as conditional", () => {
    const catalog = parseFlagExport({
      results: [posthogFlag("old-checkout", { status: "STALE" })],
    });
    expect(catalog.flags["old-checkout"]?.byEnvironment["*"]?.applicability).toBe(
      "conditional",
    );
    expect(catalog.flags["old-checkout"]?.byEnvironment["*"]?.evidence).toMatch(/stale/i);
  });

  it("treats a partial rollout and a property filter as conditional", () => {
    const catalog = parseFlagExport({
      results: [
        posthogFlag("signal", {
          filters: {
            groups: [{ properties: [], rollout_percentage: 40 }],
            multivariate: null,
            payloads: {},
          },
          rollout_percentage: 40,
        }),
        posthogFlag("beta-users", {
          filters: {
            groups: [
              {
                properties: [
                  { key: "email", value: "ops@example.com", operator: "exact", type: "person" },
                ],
                rollout_percentage: 100,
              },
            ],
            multivariate: null,
            payloads: {},
          },
        }),
      ],
    });
    expect(catalog.flags.signal?.byEnvironment["*"]?.applicability).toBe("conditional");
    expect(catalog.flags["beta-users"]?.byEnvironment["*"]?.applicability).toBe(
      "conditional",
    );
  });

  it("rejects a rollout percentage outside 0 through 100", () => {
    expect(() =>
      parseFlagExport({
        results: [
          posthogFlag("broken", {
            filters: {
              groups: [{ properties: [], rollout_percentage: 140 }],
              multivariate: null,
              payloads: {},
            },
          }),
        ],
      }),
    ).toThrow(OpvalidError);
    expect(() =>
      parseFlagExport({
        results: [
          posthogFlag("broken", {
            filters: {
              groups: [{ properties: [], rollout_percentage: 140 }],
              multivariate: null,
              payloads: {},
            },
          }),
        ],
      }),
    ).toThrow(/rollout/i);
  });

  it("rejects multivariate variants whose rollout percentages do not sum to 100", () => {
    expect(() =>
      parseFlagExport({
        results: [
          posthogFlag("checkout-variant", {
            filters: {
              groups: [{ properties: [], rollout_percentage: 100 }],
              multivariate: {
                variants: [
                  { key: "control", rollout_percentage: 50 },
                  { key: "treatment", rollout_percentage: 40 },
                ],
              },
              payloads: {},
            },
          }),
        ],
      }),
    ).toThrow(/100/);
  });

  it("treats a valid multivariate flag as conditional", () => {
    const catalog = parseFlagExport({
      results: [
        posthogFlag("checkout-variant", {
          filters: {
            groups: [{ properties: [], rollout_percentage: 100 }],
            multivariate: {
              variants: [
                { key: "control", rollout_percentage: 60 },
                { key: "treatment", rollout_percentage: 40 },
              ],
            },
            payloads: { control: "a", treatment: "b" },
          },
        }),
      ],
    });
    expect(catalog.flags["checkout-variant"]?.byEnvironment["*"]?.applicability).toBe(
      "conditional",
    );
  });

  it("labels a code reference to a flag missing from the PostHog export as verify-first", () => {
    const catalog = parseFlagExport({ results: [posthogFlag("trust-graphql")] });
    const supersedes = parseSupersedes("version: 1\nsupersedes: []\n");
    const { pack } = buildPack({
      deployment: "us-prod",
      environment: "us-prod",
      provider: "posthog",
      catalog,
      supersedes,
      files: [
        {
          path: "src/billing/legacyInvoice.ts",
          text: 'export const layout = isEnabled("billing-v2");\n',
        },
      ],
      budget: 2000,
      flagsFile: "posthog.json",
      supersedesFile: "supersedes.yml",
    });
    expect(pack.items[0]?.label).toBe("verify-first");
    expect(pack.items[0]?.evidence[0]?.detail).toContain("billing-v2");
  });

  it("labels the merchant-trust US snapshot from the PostHog fixture", () => {
    const { pack } = loadAndBuild({
      cwd: example,
      deployment: "us-prod",
      files: [
        "src/trust/graphqlScore.ts",
        "src/trust/restScore.ts",
        "src/trust/signalExperiment.ts",
      ],
      flagsPath: "posthog.json",
      supersedesPath: "supersedes.yml",
      budget: 4000,
    });
    expect(pack.provider).toBe("posthog");
    const labels = Object.fromEntries(pack.items.map((item) => [item.path, item.label]));
    expect(labels["src/trust/graphqlScore.ts"]).toBe("act-on");
    expect(labels["src/trust/restScore.ts"]).toBe("explain-only");
    expect(labels["src/trust/signalExperiment.ts"]).toBe("verify-first");
  });
});
