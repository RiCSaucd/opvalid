import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  OpvalidError,
  loadAndBuild,
  parseFlagExport,
  parseSupersedes,
  buildPack,
  scanGuards,
} from "@opvalid/core";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
const example = path.join(root, "examples/merchant-trust");

const expected = {
  "us-prod": {
    "src/billing/legacyInvoice.ts": "verify-first",
    "src/trust/flags.ts": "act-on",
    "src/trust/formatScore.ts": "act-on",
    "src/trust/graphqlScore.ts": "act-on",
    "src/trust/mixedGuards.ts": "verify-first",
    "src/trust/restScore.ts": "explain-only",
    "src/trust/signalExperiment.ts": "verify-first",
  },
  "eu-prod": {
    "src/billing/legacyInvoice.ts": "verify-first",
    "src/trust/flags.ts": "act-on",
    "src/trust/formatScore.ts": "act-on",
    "src/trust/graphqlScore.ts": "explain-only",
    "src/trust/mixedGuards.ts": "verify-first",
    "src/trust/restScore.ts": "act-on",
    "src/trust/signalExperiment.ts": "explain-only",
  },
  "apac-prod": {
    "src/billing/legacyInvoice.ts": "verify-first",
    "src/trust/flags.ts": "act-on",
    "src/trust/formatScore.ts": "act-on",
    "src/trust/graphqlScore.ts": "verify-first",
    "src/trust/mixedGuards.ts": "verify-first",
    "src/trust/restScore.ts": "explain-only",
    "src/trust/signalExperiment.ts": "explain-only",
  },
} as const;

describe("merchant-trust pack", () => {
  for (const provider of ["unleash", "launchdarkly"] as const) {
    const flags = provider === "unleash" ? "unleash.json" : "launchdarkly.json";
    for (const deployment of ["us-prod", "eu-prod", "apac-prod"] as const) {
      it(`${provider} labels ${deployment}`, () => {
        const { pack, markdown } = loadAndBuild({
          cwd: example,
          deployment,
          files: ["src"],
          flagsPath: flags,
          supersedesPath: "supersedes.yml",
          budget: 8000,
        });
        expect(pack.provider).toBe(provider);
        expect(pack.budget.truncated).toBe(false);
        expect(pack.budget.used).toBeLessThanOrEqual(4000);
        expect(estimateMatches(markdown, pack.budget.used)).toBe(true);
        const labels = Object.fromEntries(
          pack.items.map((item) => [item.path, item.label]),
        );
        expect(labels).toEqual(expected[deployment]);
        expect(markdown).toContain(`## explain-only`);
        expect(markdown).toContain(`deployment: ${deployment}`);
      });
    }
  }

  it("explains the retired US REST path and keeps the GraphQL path actionable", () => {
    const { pack } = loadAndBuild({
      cwd: example,
      deployment: "us-prod",
      files: ["src/trust/restScore.ts", "src/trust/graphqlScore.ts"],
      flagsPath: "unleash.json",
      supersedesPath: "supersedes.yml",
    });
    const rest = pack.items.find((item) => item.path.endsWith("restScore.ts"));
    const graphql = pack.items.find((item) => item.path.endsWith("graphqlScore.ts"));
    expect(rest?.label).toBe("explain-only");
    expect(rest?.evidence.some((entry) => entry.detail.includes("Superseded by `trust-graphql`"))).toBe(true);
    expect(graphql?.label).toBe("act-on");
  });

  it("treats the EU rollback as the live REST path", () => {
    const { pack } = loadAndBuild({
      cwd: example,
      deployment: "eu-prod",
      files: ["src/trust/restScore.ts"],
      flagsPath: "launchdarkly.json",
      supersedesPath: "supersedes.yml",
    });
    const rest = pack.items[0];
    expect(rest?.label).toBe("act-on");
    expect(rest?.evidence[0]?.detail).toContain("Successor `trust-graphql` is off");
  });

  it("drops lower-priority files first when the budget shrinks", () => {
    const full = loadAndBuild({
      cwd: example,
      deployment: "us-prod",
      files: ["src"],
      flagsPath: "unleash.json",
      supersedesPath: "supersedes.yml",
      budget: 100_000,
    });
    const tight = loadAndBuild({
      cwd: example,
      deployment: "us-prod",
      files: ["src"],
      flagsPath: "unleash.json",
      supersedesPath: "supersedes.yml",
      budget: full.pack.budget.used - 1,
    });
    expect(tight.pack.budget.truncated).toBe(true);
    expect(tight.pack.budget.used).toBeLessThanOrEqual(tight.pack.budget.limit);
    expect(tight.pack.items.some((item) => item.path === "src/trust/restScore.ts")).toBe(true);
    expect(tight.pack.omitted.some((item) => item.label === "act-on")).toBe(true);
    expect(tight.pack.omitted.some((item) => item.label === "explain-only")).toBe(false);
  });

  it("rejects an unknown deployment", () => {
    expect(() =>
      loadAndBuild({
        cwd: example,
        deployment: "moon-prod",
        files: ["src/trust/flags.ts"],
        flagsPath: "unleash.json",
        supersedesPath: "supersedes.yml",
      }),
    ).toThrow(OpvalidError);
  });
});

describe("flag exports", () => {
  it("reads an Unleash features-batch export", () => {
    const catalog = parseFlagExport({
      features: [{ name: "checkout-v2", type: "release", description: "Checkout" }],
      featureEnvironments: [
        { featureName: "checkout-v2", environment: "production", enabled: true },
      ],
      featureStrategies: [
        {
          name: "default",
          featureName: "checkout-v2",
          environment: "production",
          parameters: {},
          constraints: [],
        },
      ],
    });
    expect(catalog.provider).toBe("unleash");
    expect(catalog.flags["checkout-v2"]?.byEnvironment.production?.applicability).toBe("on");
  });

  it("treats a client payload as one environment", () => {
    const catalog = parseFlagExport(
      {
        version: 2,
        features: [
          {
            name: "checkout-v2",
            enabled: true,
            strategies: [{ name: "default", parameters: {} }],
          },
        ],
      },
      "unleash",
    );
    expect(catalog.environments).toBeNull();
    expect(catalog.flags["checkout-v2"]?.byEnvironment["*"]?.applicability).toBe("on");
  });

  it("marks LaunchDarkly rules and partial rollouts conditional", () => {
    const catalog = parseFlagExport({
      items: [
        {
          key: "rule-flag",
          variations: [{ value: true }, { value: false }],
          environments: {
            production: {
              on: true,
              rules: [{ variation: 0, clauses: [] }],
              fallthrough: { variation: 0 },
              offVariation: 1,
            },
          },
        },
        {
          key: "full-rollout",
          variations: [{ value: true }, { value: false }],
          environments: {
            production: {
              on: true,
              rules: [],
              fallthrough: {
                rollout: {
                  variations: [
                    { variation: 0, weight: 100000 },
                    { variation: 1, weight: 0 },
                  ],
                },
              },
              offVariation: 1,
            },
          },
        },
      ],
    });
    expect(catalog.provider).toBe("launchdarkly");
    expect(catalog.flags["rule-flag"]?.byEnvironment.production?.applicability).toBe("conditional");
    expect(catalog.flags["full-rollout"]?.byEnvironment.production?.applicability).toBe("on");
  });

  it("reads a single-environment LaunchDarkly SDK payload", () => {
    const catalog = parseFlagExport({
      environment: "production",
      flags: {
        "checkout-v2": {
          key: "checkout-v2",
          on: true,
          variations: [true, false],
          fallthrough: { variation: 0 },
          offVariation: 1,
        },
      },
    });
    expect(catalog.declaredEnvironment).toBe("production");
    expect(catalog.flags["checkout-v2"]?.byEnvironment["*"]?.applicability).toBe("on");
  });

  it("rejects an unrecognized export", () => {
    expect(() => parseFlagExport({ hello: "world" })).toThrow(/Unrecognized flag export/);
  });
});

describe("supersedes and guards", () => {
  it("ignores comments and still reads @opvalid annotations", () => {
    const source = `
      // isEnabled("from-comment")
      /*
        variation("from-block")
        @opvalid flag: from-annotation
      */
      const on = isEnabled("from-call");
      const also = flags["from-bracket"];
    `;
    expect(scanGuards("src/app.ts", source).map((hit) => hit.flag)).toEqual([
      "from-annotation",
      "from-bracket",
      "from-call",
    ]);
  });

  it("does not scan non-JS call syntax, but keeps annotations", () => {
    const hits = scanGuards("docs/adr.md", 'isEnabled("nope")\n@opvalid flag: trust-rest\n');
    expect(hits.map((hit) => hit.flag)).toEqual(["trust-rest"]);
  });

  it("verify-first when both generations are uniformly on", () => {
    const catalog = parseFlagExport({
      features: [
        {
          name: "trust-graphql",
          environments: [
            { name: "us-prod", enabled: true, strategies: [{ name: "default" }] },
          ],
        },
        {
          name: "trust-rest",
          environments: [
            { name: "us-prod", enabled: true, strategies: [{ name: "default" }] },
          ],
        },
      ],
    });
    const supersedes = parseSupersedes(`
version: 1
deployments:
  us-prod:
    environment: us-prod
supersedes:
  - newer: trust-graphql
    older: trust-rest
`);
    const { pack } = buildPack({
      deployment: "us-prod",
      environment: "us-prod",
      provider: "unleash",
      catalog,
      supersedes,
      files: [{ path: "src/trust/restScore.ts", text: 'isEnabled("trust-rest");' }],
      budget: 2000,
      flagsFile: "flags.json",
      supersedesFile: "supersedes.yml",
    });
    expect(pack.items[0]?.label).toBe("verify-first");
  });

  it("verify-first when supersedes.yml has a cycle", () => {
    const catalog = parseFlagExport({
      features: [
        {
          name: "a",
          environments: [{ name: "us-prod", enabled: false, strategies: [] }],
        },
      ],
    });
    const supersedes = parseSupersedes(`
supersedes:
  - newer: a
    older: b
  - newer: b
    older: a
deployments:
  us-prod:
    environment: us-prod
`);
    const { pack } = buildPack({
      deployment: "us-prod",
      environment: "us-prod",
      provider: "unleash",
      catalog,
      supersedes,
      files: [{ path: "src/a.ts", text: 'isEnabled("a");' }],
      budget: 2000,
      flagsFile: "flags.json",
      supersedesFile: "supersedes.yml",
    });
    expect(pack.items[0]?.label).toBe("verify-first");
    expect(pack.items[0]?.evidence[0]?.detail).toContain("cycle");
  });
});

describe("discovery", () => {
  it("uses the only flags file in the working directory", () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "opvalid-"));
    writeFileSync(path.join(cwd, "flags.json"), JSON.stringify({
      features: [{ name: "plain", enabled: true, strategies: [{ name: "default" }] }],
    }));
    writeFileSync(path.join(cwd, "supersedes.yml"), "version: 1\nsupersedes: []\n");
    writeFileSync(path.join(cwd, "app.ts"), "export const ready = true;\n");
    const { pack } = loadAndBuild({
      cwd,
      deployment: "us-prod",
      files: ["app.ts"],
    });
    expect(pack.provider).toBe("unleash");
    expect(pack.assumptions.some((item) => item.includes("single-environment"))).toBe(true);
    expect(pack.items[0]?.label).toBe("act-on");
  });

  it("asks for --flags when two exports are present", () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "opvalid-"));
    writeFileSync(path.join(cwd, "unleash.json"), "{}\n");
    writeFileSync(path.join(cwd, "launchdarkly.json"), "{}\n");
    writeFileSync(path.join(cwd, "supersedes.yml"), "version: 1\nsupersedes: []\n");
    mkdirSync(path.join(cwd, "src"));
    expect(() =>
      loadAndBuild({ cwd, deployment: "us-prod", files: ["src"] }),
    ).toThrow(/Several flag export files/);
  });
});

function estimateMatches(markdown: string, used: number): boolean {
  return Math.ceil(markdown.length / 4) === used;
}
