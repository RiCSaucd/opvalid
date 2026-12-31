import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cli = path.join(root, "packages/cli/dist/main.js");
const example = path.join(root, "examples/merchant-trust");

function run(args) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd: example,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    process.stderr.write(result.stderr || result.stdout || "opvalid failed\n");
    process.exit(result.status ?? 1);
  }
  return result.stdout;
}

function mustInclude(text, needle) {
  if (!text.includes(needle)) {
    process.stderr.write(`prove: missing ${JSON.stringify(needle)}\n`);
    process.exit(1);
  }
}

const us = run([
  "pack",
  "--deploy",
  "us-prod",
  "--files",
  "src",
  "--flags",
  "unleash.json",
  "--supersedes",
  "supersedes.yml",
  "--budget",
  "1500",
]);

for (const needle of [
  "deployment: us-prod",
  "provider: unleash",
  "## explain-only",
  "src/trust/restScore.ts",
  "## act-on",
  "src/trust/graphqlScore.ts",
  "40% rollout",
  "truncated: no",
]) {
  mustInclude(us, needle);
}

const budget = /budget: (\d+)\/(\d+)/.exec(us);
if (!budget || Number(budget[1]) > Number(budget[2])) {
  process.stderr.write(`prove: budget line not within limit: ${budget?.[0] ?? "missing"}\n`);
  process.exit(1);
}

const eu = run([
  "pack",
  "--deploy",
  "eu-prod",
  "--files",
  "src/trust/restScore.ts,src/trust/graphqlScore.ts",
  "--flags",
  "launchdarkly.json",
  "--supersedes",
  "supersedes.yml",
  "--format",
  "json",
]);
const pack = JSON.parse(eu);
const labels = Object.fromEntries(
  pack.items.map((item) => [item.path, item.label]),
);
if (labels["src/trust/restScore.ts"] !== "act-on") {
  process.stderr.write("prove: EU REST path should be act-on\n");
  process.exit(1);
}
if (labels["src/trust/graphqlScore.ts"] !== "explain-only") {
  process.stderr.write("prove: EU GraphQL path should be explain-only\n");
  process.exit(1);
}

process.stdout.write(
  `prove ok — us-prod ${budget[1]}/${budget[2]} tokens, eu-prod rollback swapped the labels\n`,
);
