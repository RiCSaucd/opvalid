import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { main } from "../src/main.js";

const example = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../examples/merchant-trust",
);

describe("opvalid pack", () => {
  it("prints a markdown pack for the fixture", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];
    const code = await main(
      [
        "pack",
        "--deploy",
        "us-prod",
        "--files",
        "src/trust/graphqlScore.ts,src/trust/restScore.ts",
        "--flags",
        "unleash.json",
        "--supersedes",
        "supersedes.yml",
        "--budget",
        "1500",
      ],
      {
        cwd: example,
        stdout: (text) => stdout.push(text),
        stderr: (text) => stderr.push(text),
        env: {},
      },
    );
    const body = stdout.join("");
    expect(code).toBe(0);
    expect(stderr.join("")).toBe("");
    expect(body).toContain("deployment: us-prod");
    expect(body).toContain("## explain-only");
    expect(body).toContain("src/trust/restScore.ts");
    expect(body).toContain("## act-on");
    expect(body).toContain("src/trust/graphqlScore.ts");
    expect(body).toContain("provider: unleash");
  });

  it("writes json and fails on an unknown deployment", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "opvalid-out-"));
    const out = path.join(dir, "pack.json");
    const stdout: string[] = [];
    const stderr: string[] = [];
    const code = await main(
      [
        "pack",
        "-d",
        "eu-prod",
        "-f",
        "src/trust/restScore.ts",
        "--flags",
        "launchdarkly.json",
        "--supersedes",
        "supersedes.yml",
        "--format",
        "json",
        "--out",
        out,
      ],
      {
        cwd: example,
        stdout: (text) => stdout.push(text),
        stderr: (text) => stderr.push(text),
        env: {},
      },
    );
    expect(code).toBe(0);
    const pack = JSON.parse(readFileSync(out, "utf8")) as {
      items: Array<{ label: string }>;
      provider: string;
    };
    expect(pack.provider).toBe("launchdarkly");
    expect(pack.items[0]?.label).toBe("act-on");
    expect(stdout.join("")).toBe("");

    const failed = await main(
      ["pack", "--deploy", "nope", "--files", "src/trust/flags.ts", "--flags", "unleash.json", "--supersedes", "supersedes.yml"],
      {
        cwd: example,
        stdout: () => undefined,
        stderr: (text) => stderr.push(text),
        env: {},
      },
    );
    expect(failed).toBe(1);
    expect(stderr.join("")).toContain("Unknown deployment");
  });

  it("exits 1 when a file is missing", async () => {
    const stderr: string[] = [];
    const code = await main(
      [
        "pack",
        "--deploy",
        "us-prod",
        "--files",
        "src/trust/missing.ts",
        "--flags",
        "unleash.json",
        "--supersedes",
        "supersedes.yml",
      ],
      {
        cwd: example,
        stdout: () => undefined,
        stderr: (text) => stderr.push(text),
        env: {},
      },
    );
    expect(code).toBe(1);
    expect(stderr.join("")).toContain("src/trust/missing.ts");
  });

  it("packs the PostHog fixture and rejects an unknown provider", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];
    const code = await main(
      [
        "pack",
        "--deploy",
        "us-prod",
        "--files",
        "src/trust/graphqlScore.ts,src/trust/restScore.ts",
        "--flags",
        "posthog.json",
        "--supersedes",
        "supersedes.yml",
        "--provider",
        "posthog",
      ],
      {
        cwd: example,
        stdout: (text) => stdout.push(text),
        stderr: (text) => stderr.push(text),
        env: {},
      },
    );
    const body = stdout.join("");
    expect(code).toBe(0);
    expect(body).toContain("provider: posthog");
    expect(body).toContain("src/trust/restScore.ts");
    expect(body).toContain("## explain-only");
    expect(body).toContain("## act-on");

    const rejected = await main(
      ["pack", "--deploy", "us-prod", "--files", "src/trust/flags.ts", "--provider", "split"],
      {
        cwd: example,
        stdout: () => undefined,
        stderr: (text) => stderr.push(text),
        env: {},
      },
    );
    expect(rejected).toBe(1);
    expect(stderr.join("")).toContain("posthog");
  });
});
