import { isCodeFile, scanGuards } from "./scan-guards.js";
import type {
  Applicability,
  Evidence,
  FlagEvaluation,
  GuardHit,
  Label,
  NormalizedCatalog,
  PackItem,
  SupersedesDocument,
  SupersedesEdge,
} from "./types.js";

const LABEL_RANK: Record<Label, number> = {
  "explain-only": 0,
  "verify-first": 1,
  "act-on": 2,
};

export function labelRank(label: Label): number {
  return LABEL_RANK[label];
}

interface GuardLabel {
  guard: GuardHit;
  flag: string;
  label: Label;
  state: Applicability;
  detail: string;
  lines: number[];
}

export function labelFile(input: {
  path: string;
  text: string | null;
  deployment: string;
  environment: string;
  catalog: NormalizedCatalog;
  supersedes: SupersedesDocument;
}): PackItem {
  const { path, deployment, environment, catalog, supersedes } = input;
  if (input.text === null) {
    return {
      path,
      label: "verify-first",
      summary: `Verify ${path} before acting on it for ${deployment}. The file is not UTF-8 text, so flag guards could not be read.`,
      evidence: [
        {
          state: "missing",
          detail: "File is not UTF-8 text.",
        },
      ],
    };
  }

  const guards = mergePathMappings(
    path,
    scanGuards(path, input.text),
    deployment,
    supersedes,
  );

  if (guards.length === 0) {
    if (!isCodeFile(path)) {
      return {
        path,
        label: "verify-first",
        summary: `Verify ${path} before acting on it for ${deployment}. v1 only reads flag guards in TypeScript and JavaScript, and this file has no @opvalid annotation or supersedes path.`,
        evidence: [
          {
            state: "missing",
            detail:
              "No TypeScript/JavaScript flag-guard pattern, @opvalid annotation, or supersedes.yml path applies.",
          },
        ],
      };
    }
    return {
      path,
      label: "act-on",
      summary: `Act on ${path} for ${deployment}. This TypeScript/JavaScript file has no flag guard, and supersedes.yml does not retire the path.`,
      evidence: [
        {
          state: "on",
          detail:
            "No flag guard. Unconditional code stays prescriptive when nothing in supersedes.yml maps the path to a retired flag.",
        },
      ],
    };
  }

  const cycles = cycleFlags(supersedes, deployment);
  const labeled = guards.map((guard) =>
    classifyGuard(guard, environment, catalog, supersedes, deployment, cycles),
  );
  const label = aggregate(labeled.map((item) => item.label));
  return {
    path,
    label,
    summary: summaryFor(label, path, deployment, labeled),
    evidence: labeled.map((item) => ({
      flag: item.flag,
      state: item.state,
      detail: withMapping(item.guard, item.detail),
      lines: item.lines.length > 0 ? item.lines : undefined,
    })),
  };
}

function mergePathMappings(
  filePath: string,
  guards: GuardHit[],
  deployment: string,
  doc: SupersedesDocument,
): GuardHit[] {
  const byFlag = new Map(guards.map((guard) => [guard.flag, { ...guard, lines: [...guard.lines] }]));
  const normalized = normalize(filePath);
  for (const edge of applicableEdges(doc, deployment)) {
    if (edge.olderPaths.some((item) => pathMatches(normalized, item))) {
      addMapped(byFlag, edge.older);
    }
    if (edge.newerPaths.some((item) => pathMatches(normalized, item))) {
      addMapped(byFlag, edge.newer);
    }
  }
  return [...byFlag.values()].sort((a, b) => a.flag.localeCompare(b.flag));
}

function addMapped(byFlag: Map<string, GuardHit>, flag: string): void {
  if (byFlag.has(flag)) return;
  byFlag.set(flag, { flag, lines: [], pattern: "supersedes-path" });
}

function classifyGuard(
  guard: GuardHit,
  environment: string,
  catalog: NormalizedCatalog,
  doc: SupersedesDocument,
  deployment: string,
  cycles: Set<string>,
): GuardLabel {
  const evaluation = lookup(catalog, guard.flag, environment);
  const lines = guard.lines;
  if (cycles.has(guard.flag)) {
    return {
      guard,
      flag: guard.flag,
      label: "verify-first",
      state: evaluation?.applicability ?? "missing",
      lines,
      detail: `\`${guard.flag}\` is in a supersedes cycle, so lineage is contradictory for ${deployment}.`,
    };
  }
  if (!evaluation) {
    return {
      guard,
      flag: guard.flag,
      label: "verify-first",
      state: "missing",
      lines,
      detail: `\`${guard.flag}\` is not in the ${catalog.provider} export for environment ${environment}.`,
    };
  }
  if (evaluation.applicability === "conditional") {
    return {
      guard,
      flag: guard.flag,
      label: "verify-first",
      state: "conditional",
      lines,
      detail: `\`${guard.flag}\` is conditional. ${evaluation.evidence}`,
    };
  }
  if (evaluation.applicability === "off") {
    const successor = successorNote(guard.flag, environment, catalog, doc, deployment);
    return {
      guard,
      flag: guard.flag,
      label: "explain-only",
      state: "off",
      lines,
      detail: successor
        ? `\`${guard.flag}\` is off. ${evaluation.evidence} ${successor}`
        : `\`${guard.flag}\` is off. ${evaluation.evidence}`,
    };
  }

  const lineage = lineageConflict(
    guard.flag,
    environment,
    catalog,
    doc,
    deployment,
  );
  if (lineage) {
    return {
      guard,
      flag: guard.flag,
      label: "verify-first",
      state: "on",
      lines,
      detail: `\`${guard.flag}\` is on. ${evaluation.evidence} ${lineage}`,
    };
  }

  const rollback = rollbackNote(guard.flag, environment, catalog, doc, deployment);
  return {
    guard,
    flag: guard.flag,
    label: "act-on",
    state: "on",
    lines,
    detail: rollback
      ? `\`${guard.flag}\` is on. ${evaluation.evidence} ${rollback}`
      : `\`${guard.flag}\` is on. ${evaluation.evidence}`,
  };
}

function withMapping(guard: GuardHit, detail: string): string {
  if (guard.pattern === "supersedes-path" && guard.lines.length === 0) {
    return `${detail} supersedes.yml maps this path to \`${guard.flag}\`.`;
  }
  return detail;
}

function successorNote(
  flag: string,
  environment: string,
  catalog: NormalizedCatalog,
  doc: SupersedesDocument,
  deployment: string,
): string | undefined {
  const edge = applicableEdges(doc, deployment).find((item) => item.older === flag);
  if (!edge) return undefined;
  const newer = lookup(catalog, edge.newer, environment);
  if (newer?.applicability === "on") {
    return `Superseded by \`${edge.newer}\`, which is uniformly on.${edge.note ? ` ${edge.note}` : ""}`;
  }
  return undefined;
}

function rollbackNote(
  flag: string,
  environment: string,
  catalog: NormalizedCatalog,
  doc: SupersedesDocument,
  deployment: string,
): string | undefined {
  const edge = applicableEdges(doc, deployment).find((item) => item.older === flag);
  if (!edge) return undefined;
  const newer = lookup(catalog, edge.newer, environment);
  if (newer?.applicability === "off") {
    return `Successor \`${edge.newer}\` is off, so this older path is the live one.${edge.note ? ` ${edge.note}` : ""}`;
  }
  return undefined;
}

function lineageConflict(
  flag: string,
  environment: string,
  catalog: NormalizedCatalog,
  doc: SupersedesDocument,
  deployment: string,
): string | undefined {
  for (const edge of applicableEdges(doc, deployment)) {
    if (edge.older === flag) {
      const newer = lookup(catalog, edge.newer, environment);
      if (!newer) {
        return `supersedes.yml names \`${edge.newer}\` as the successor, but that flag is missing from the export.`;
      }
      if (newer.applicability === "on" || newer.applicability === "conditional") {
        return `supersedes.yml says \`${edge.newer}\` replaces this flag, and the successor is ${newer.applicability}. Both cannot be prescriptive.`;
      }
    }
    if (edge.newer === flag) {
      const older = lookup(catalog, edge.older, environment);
      if (older && (older.applicability === "on" || older.applicability === "conditional")) {
        return `supersedes.yml says this flag replaces \`${edge.older}\`, and the older flag is ${older.applicability}. Both cannot be prescriptive.`;
      }
    }
  }
  return undefined;
}

function lookup(
  catalog: NormalizedCatalog,
  flag: string,
  environment: string,
): FlagEvaluation | undefined {
  const found = catalog.flags[flag];
  if (!found) return undefined;
  if (found.byEnvironment["*"]) return found.byEnvironment["*"];
  return found.byEnvironment[environment];
}

function aggregate(labels: Label[]): Label {
  if (labels.every((label) => label === "act-on")) return "act-on";
  if (labels.every((label) => label === "explain-only")) return "explain-only";
  return "verify-first";
}

function summaryFor(
  label: Label,
  path: string,
  deployment: string,
  guards: GuardLabel[],
): string {
  if (label === "act-on") {
    return `Act on ${path} for ${deployment}. Every flag guard is uniformly on, and supersedes.yml does not leave the path in conflict.`;
  }
  if (label === "explain-only") {
    const flags = guards.map((guard) => `\`${guard.flag}\``).join(", ");
    return `Explain ${path} if it helps, but do not implement from it for ${deployment}. ${flags} ${guards.length === 1 ? "is" : "are"} inactive here.`;
  }
  const bits = guards.map((guard) => `\`${guard.flag}\` ${guard.state}`);
  return `Verify ${path} before acting on it for ${deployment}. Evidence is not uniform (${bits.join("; ")}).`;
}

function applicableEdges(doc: SupersedesDocument, deployment: string): SupersedesEdge[] {
  return doc.supersedes.filter(
    (edge) => edge.deployments.length === 0 || edge.deployments.includes(deployment),
  );
}

function cycleFlags(doc: SupersedesDocument, deployment: string): Set<string> {
  const edges = applicableEdges(doc, deployment);
  const flagged = new Set<string>();
  for (const edge of edges) {
    const reversed = edges.some(
      (other) => other.newer === edge.older && other.older === edge.newer,
    );
    if (reversed) {
      flagged.add(edge.newer);
      flagged.add(edge.older);
    }
  }
  return flagged;
}

function pathMatches(filePath: string, mapped: string): boolean {
  return filePath === mapped || filePath.endsWith(`/${mapped}`);
}

function normalize(filePath: string): string {
  return filePath.split("\\").join("/").replace(/^\.\//, "");
}

export function evidenceLines(evidence: Evidence): string {
  const at =
    evidence.lines && evidence.lines.length > 0
      ? ` (lines ${evidence.lines.join(", ")})`
      : "";
  return `${evidence.detail}${at}`;
}
