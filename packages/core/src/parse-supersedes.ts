import { parse } from "yaml";
import { OpvalidError } from "./errors.js";
import type { SupersedesDocument, SupersedesEdge } from "./types.js";

export function parseSupersedes(text: string, source = "supersedes.yml"): SupersedesDocument {
  let value: unknown;
  try {
    value = parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new OpvalidError(`Could not parse ${source}: ${message}`);
  }
  if (!isRecord(value)) {
    throw new OpvalidError(`${source} must be a YAML mapping.`);
  }
  if (value.version !== undefined && value.version !== 1) {
    throw new OpvalidError(`${source} version must be 1.`);
  }

  const deployments: SupersedesDocument["deployments"] = {};
  if (value.deployments !== undefined) {
    if (!isRecord(value.deployments)) {
      throw new OpvalidError(`${source} deployments must be a mapping.`);
    }
    for (const [name, raw] of Object.entries(value.deployments)) {
      if (!isRecord(raw)) {
        throw new OpvalidError(`${source} deployment ${name} must be a mapping.`);
      }
      const environment =
        typeof raw.environment === "string" && raw.environment.length > 0
          ? raw.environment
          : name;
      const description =
        typeof raw.description === "string" ? raw.description : undefined;
      deployments[name] = { environment, description };
    }
  }

  const edges: SupersedesEdge[] = [];
  const rawEdges = value.supersedes ?? [];
  if (!Array.isArray(rawEdges)) {
    throw new OpvalidError(`${source} supersedes must be a list.`);
  }
  for (const [index, raw] of rawEdges.entries()) {
    if (!isRecord(raw)) {
      throw new OpvalidError(`${source} supersedes[${index}] must be a mapping.`);
    }
    const newer = requiredString(raw.newer, source, index, "newer");
    const older = requiredString(raw.older, source, index, "older");
    if (newer === older) {
      throw new OpvalidError(
        `${source} supersedes[${index}] newer and older must differ.`,
      );
    }
    edges.push({
      newer,
      older,
      note: typeof raw.note === "string" ? raw.note : undefined,
      deployments: stringList(raw.deployments),
      olderPaths: normalizePaths(stringList(raw.olderPaths)),
      newerPaths: normalizePaths(stringList(raw.newerPaths)),
    });
  }

  return { version: 1, deployments, supersedes: edges };
}

export function resolveDeployment(
  doc: SupersedesDocument,
  deployment: string,
): { environment: string; description?: string; assumed: boolean } {
  const known = Object.keys(doc.deployments);
  if (known.length > 0 && !(deployment in doc.deployments)) {
    throw new OpvalidError(
      `Unknown deployment "${deployment}". Known deployments: ${known.sort().join(", ")}.`,
    );
  }
  const mapped = doc.deployments[deployment];
  if (!mapped) {
    return { environment: deployment, description: undefined, assumed: true };
  }
  return {
    environment: mapped.environment,
    description: mapped.description,
    assumed: false,
  };
}

function requiredString(
  value: unknown,
  source: string,
  index: number,
  field: string,
): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new OpvalidError(
      `${source} supersedes[${index}] needs a ${field} string.`,
    );
  }
  return value;
}

function stringList(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (typeof value === "string") return [value];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.length > 0);
}

function normalizePaths(paths: string[]): string[] {
  return paths.map((item) => item.split("\\").join("/").replace(/^\.\//, ""));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
