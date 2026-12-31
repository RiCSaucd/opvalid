import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { OpvalidError } from "./errors.js";
import { buildPack } from "./pack.js";
import { parseFlagExport } from "./parse-flags.js";
import { parseSupersedes, resolveDeployment } from "./parse-supersedes.js";
import { isCodeFile } from "./scan-guards.js";
import type { Pack, Provider } from "./types.js";
import { DEFAULT_BUDGET } from "./types.js";

const FLAG_CANDIDATES = [
  "flags.json",
  "unleash.json",
  "launchdarkly.json",
  "posthog.json",
  path.join(".opvalid", "flags.json"),
];

const SUPERSEDES_CANDIDATES = [
  "supersedes.yml",
  "supersedes.yaml",
  path.join(".opvalid", "supersedes.yml"),
];

const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  ".git",
  "coverage",
  ".astro",
]);

export interface LoadOptions {
  cwd: string;
  deployment: string;
  files: string[];
  flagsPath?: string;
  supersedesPath?: string;
  budget?: number;
  provider?: Provider;
  env?: {
    OPVALID_FLAGS?: string;
    OPVALID_SUPERSEDES?: string;
  };
}

export function loadAndBuild(options: LoadOptions): { pack: Pack; markdown: string } {
  if (!options.deployment) {
    throw new OpvalidError("A deployment name is required (--deploy).");
  }
  if (options.files.length === 0) {
    throw new OpvalidError("At least one file or directory is required (--files).");
  }
  const budget = options.budget ?? DEFAULT_BUDGET;
  if (!Number.isInteger(budget) || budget < 1) {
    throw new OpvalidError("--budget must be a positive integer.");
  }

  const flagsFile = resolveCandidate(
    options.cwd,
    options.flagsPath,
    options.env?.OPVALID_FLAGS,
    FLAG_CANDIDATES,
    "flag export",
    "--flags",
  );
  const supersedesFile = resolveCandidate(
    options.cwd,
    options.supersedesPath,
    options.env?.OPVALID_SUPERSEDES,
    SUPERSEDES_CANDIDATES,
    "supersedes.yml",
    "--supersedes",
  );

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(flagsFile, "utf8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new OpvalidError(
      `Could not read flag export ${display(options.cwd, flagsFile)}: ${message}`,
    );
  }

  const catalog = parseFlagExport(parsed, options.provider);
  const supersedes = parseSupersedes(
    readFileSync(supersedesFile, "utf8"),
    display(options.cwd, supersedesFile),
  );
  const deployment = resolveDeployment(supersedes, options.deployment);
  const assumptions: string[] = [];

  if (catalog.environments) {
    if (!catalog.environments.includes(deployment.environment)) {
      const found =
        catalog.environments.length > 0
          ? catalog.environments.join(", ")
          : "(none)";
      throw new OpvalidError(
        `Environment "${deployment.environment}" is not in the flag export. Found: ${found}.`,
      );
    }
  } else if (
    catalog.declaredEnvironment &&
    catalog.declaredEnvironment !== deployment.environment
  ) {
    throw new OpvalidError(
      `Flag export is for environment "${catalog.declaredEnvironment}", but ${options.deployment} maps to "${deployment.environment}".`,
    );
  } else if (!catalog.declaredEnvironment) {
    assumptions.push(
      `Export has no environment split. It was applied to "${deployment.environment}" as a single-environment snapshot.`,
    );
  }

  if (deployment.assumed) {
    assumptions.push(
      `Deployment ${options.deployment} is not listed in supersedes.yml. The environment key defaults to "${deployment.environment}".`,
    );
  }

  const files = expandFiles(options.cwd, options.files).map((abs) => ({
    path: display(options.cwd, abs),
    text: readSource(abs),
  }));

  return buildPack({
    deployment: options.deployment,
    environment: deployment.environment,
    description: deployment.description,
    provider: catalog.provider,
    catalog,
    supersedes,
    files,
    budget,
    flagsFile: display(options.cwd, flagsFile),
    supersedesFile: display(options.cwd, supersedesFile),
    assumptions,
  });
}

export function resolveCandidate(
  cwd: string,
  explicit: string | undefined,
  fromEnv: string | undefined,
  candidates: string[],
  noun: string,
  flag: string,
): string {
  if (explicit) return existingFile(cwd, explicit, noun);
  if (fromEnv) return existingFile(cwd, fromEnv, noun);
  const found = candidates
    .map((candidate) => path.resolve(cwd, candidate))
    .filter((candidate) => existsSync(candidate) && statSync(candidate).isFile());
  if (found.length === 1) return found[0] as string;
  if (found.length === 0) {
    throw new OpvalidError(
      `No ${noun} found. Pass ${flag}, or add one of: ${candidates.join(", ")}.`,
    );
  }
  throw new OpvalidError(
    `Several ${noun} files found (${found.map((file) => display(cwd, file)).join(", ")}). Pass ${flag} to choose one.`,
  );
}

function existingFile(cwd: string, filePath: string, noun: string): string {
  const abs = path.resolve(cwd, filePath);
  if (!existsSync(abs) || !statSync(abs).isFile()) {
    throw new OpvalidError(`No such ${noun}: ${filePath}`);
  }
  return abs;
}

export function expandFiles(cwd: string, inputs: string[]): string[] {
  const out: string[] = [];
  for (const input of inputs) {
    const pieces = input.split(",").map((piece) => piece.trim()).filter(Boolean);
    for (const piece of pieces) {
      const abs = path.resolve(cwd, piece);
      if (!existsSync(abs)) throw new OpvalidError(`No such file: ${piece}`);
      const stat = statSync(abs);
      if (stat.isDirectory()) walk(abs, out);
      else if (stat.isFile()) out.push(abs);
      else throw new OpvalidError(`Not a file or directory: ${piece}`);
    }
  }
  return [...new Set(out)].sort();
}

function walk(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    if (SKIP_DIRS.has(entry.name)) continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(abs, out);
    else if (entry.isFile() && isCodeFile(entry.name)) out.push(abs);
  }
}

function readSource(filePath: string): string | null {
  const buffer = readFileSync(filePath);
  if (buffer.includes(0)) return null;
  return buffer.toString("utf8").replace(/^\uFEFF/, "");
}

function display(cwd: string, abs: string): string {
  const rel = path.relative(cwd, abs);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return abs.split(path.sep).join("/");
  return rel.split(path.sep).join("/");
}
