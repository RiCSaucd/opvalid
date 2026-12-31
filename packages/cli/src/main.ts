#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { OpvalidError, loadAndBuild } from "@opvalid/core";
import type { Provider } from "@opvalid/core";

interface Io {
  cwd: string;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  env: NodeJS.ProcessEnv;
}

const HELP = `opvalid — label retrieved code for one deployment

Usage:
  opvalid pack --deploy <name> --files <path...> [options]
  opvalid mcp

pack reads an Unleash, LaunchDarkly, or PostHog export plus supersedes.yml
and writes a context pack. Each file is act-on, explain-only, or verify-first.

Options:
  -d, --deploy <name>       Deployment name (required)
  -f, --files <path>        File or directory. Repeat, or comma-separate.
      --flags <file>        Flag export JSON. Discovered from the working
                            directory when omitted.
      --supersedes <file>   supersedes.yml. Discovered when omitted.
      --budget <tokens>     Token budget. Default 1500. Estimate is ceil(chars/4).
      --format <md|json>    Default md.
      --provider <name>     unleash, launchdarkly, or posthog. Default: detect.
      --out <file>          Write the pack to a file instead of stdout.
  -h, --help                Show this help.

mcp starts a stdio MCP server with the tool validate_context(deployment, paths[]).
It reads OPVALID_FLAGS, OPVALID_SUPERSEDES, and OPVALID_BUDGET when set.
`;

export async function main(argv: string[], io: Io = realIo()): Promise<number> {
  const [command, ...rest] = argv;
  if (!command || command === "--help" || command === "-h" || command === "help") {
    io.stdout(HELP);
    return 0;
  }
  if (command === "mcp") return runMcp(rest, io);
  if (command === "pack") return runPack(rest, io);
  io.stderr(`Unknown command "${command}".\n\n${HELP}`);
  return 1;
}

async function runPack(argv: string[], io: Io): Promise<number> {
  let values: ReturnType<typeof parsePack>["values"];
  try {
    values = parsePack(argv).values;
  } catch (error) {
    io.stderr(error instanceof Error ? error.message : String(error));
    return 1;
  }
  if (values.help) {
    io.stdout(HELP);
    return 0;
  }

  const files = (values.files ?? []).flatMap((entry) =>
    entry.split(",").map((part) => part.trim()).filter(Boolean),
  );
  const provider = readProvider(values.provider);
  if (values.provider && !provider) {
    io.stderr("--provider must be unleash, launchdarkly, or posthog.");
    return 1;
  }
  const budget = values.budget === undefined ? undefined : Number(values.budget);
  if (values.budget !== undefined && !Number.isInteger(budget)) {
    io.stderr("--budget must be a positive integer.");
    return 1;
  }
  const format = values.format ?? "md";
  if (format !== "md" && format !== "json") {
    io.stderr("--format must be md or json.");
    return 1;
  }

  try {
    const { pack, markdown } = loadAndBuild({
      cwd: io.cwd,
      deployment: values.deploy ?? "",
      files,
      flagsPath: values.flags,
      supersedesPath: values.supersedes,
      budget,
      provider,
      env: {
        OPVALID_FLAGS: io.env.OPVALID_FLAGS,
        OPVALID_SUPERSEDES: io.env.OPVALID_SUPERSEDES,
      },
    });
    const body = format === "json" ? `${JSON.stringify(pack, null, 2)}\n` : markdown;
    if (values.out) {
      const destination = path.resolve(io.cwd, values.out);
      writeFileSync(destination, body);
      io.stderr(`Wrote ${values.out}\n`);
    } else {
      io.stdout(body);
    }
    return 0;
  } catch (error) {
    if (error instanceof OpvalidError) {
      io.stderr(`${error.message}\n`);
      return 1;
    }
    throw error;
  }
}

async function runMcp(argv: string[], io: Io): Promise<number> {
  if (argv.includes("--help") || argv.includes("-h")) {
    io.stdout(HELP);
    return 0;
  }
  const { startMcpServer } = await import("@opvalid/mcp");
  await startMcpServer({
    cwd: io.cwd,
    env: io.env,
  });
  return 0;
}

function parsePack(argv: string[]) {
  return parseArgs({
    args: argv,
    allowPositionals: false,
    options: {
      deploy: { type: "string", short: "d" },
      files: { type: "string", short: "f", multiple: true },
      flags: { type: "string" },
      supersedes: { type: "string" },
      budget: { type: "string" },
      format: { type: "string" },
      provider: { type: "string" },
      out: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
  });
}

function readProvider(value: string | undefined): Provider | undefined {
  if (value === "unleash" || value === "launchdarkly" || value === "posthog") {
    return value;
  }
  return undefined;
}

function realIo(): Io {
  return {
    cwd: process.cwd(),
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
    env: process.env,
  };
}

const invokedDirectly = process.argv[1]?.endsWith(`${path.sep}main.js`) ||
  process.argv[1]?.endsWith(`${path.sep}main.ts`);

if (invokedDirectly) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error: unknown) => {
      const message = error instanceof Error ? error.stack ?? error.message : String(error);
      process.stderr.write(`${message}\n`);
      process.exit(1);
    },
  );
}
