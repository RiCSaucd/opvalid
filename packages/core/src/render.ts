import { evidenceLines } from "./label.js";
import type { Label, OmittedItem, Pack, PackItem } from "./types.js";

const LABEL_ORDER: Label[] = ["explain-only", "verify-first", "act-on"];

export interface RenderOptions {
  /** Include the path list for omitted files. The header count is always present. */
  listOmitted?: boolean;
}

export function renderMarkdown(pack: Pack, options: RenderOptions = {}): string {
  const listOmitted = options.listOmitted ?? pack.omitted.length > 0;
  const lines: string[] = [
    "# opvalid pack",
    "",
    `deployment: ${pack.deployment}`,
    `environment: ${pack.environment}`,
  ];
  if (pack.description) lines.push(`description: ${pack.description}`);
  lines.push(
    `provider: ${pack.provider}`,
    `flags: ${pack.flagsFile}`,
    `supersedes: ${pack.supersedesFile}`,
    `tokenEstimate: ${pack.tokenEstimate}`,
    budgetLine(pack.budget.used, pack.budget.limit),
    `truncated: ${pack.budget.truncated ? "yes" : "no"}`,
    `considered: ${pack.considered}`,
    `omitted: ${pack.omitted.length}`,
  );
  if (pack.assumptions.length > 0) {
    lines.push("assumptions:");
    for (const assumption of pack.assumptions) lines.push(`- ${assumption}`);
  }
  lines.push(
    "",
    "counts:",
    `- explain-only: ${pack.counts["explain-only"]}`,
    `- verify-first: ${pack.counts["verify-first"]}`,
    `- act-on: ${pack.counts["act-on"]}`,
    "",
  );

  for (const label of LABEL_ORDER) {
    const group = pack.items.filter((item) => item.label === label);
    if (group.length === 0) continue;
    lines.push(`## ${label}`, "");
    for (const item of group) lines.push(...renderItem(item));
  }

  if (listOmitted && pack.omitted.length > 0) {
    lines.push("## omitted", "", "Dropped to stay inside the token budget:", "");
    for (const item of pack.omitted) lines.push(`- ${item.label} ${item.path}`);
    lines.push("");
  }

  return `${lines.join("\n").replace(/\n+$/, "")}\n`;
}

export function renderItemBlock(item: PackItem): string {
  return `${renderItem(item).join("\n")}\n`;
}

function renderItem(item: PackItem): string[] {
  const lines = [`### ${item.path}`, "", item.summary, ""];
  for (const entry of item.evidence) lines.push(`- ${evidenceLines(entry)}`);
  lines.push("");
  return lines;
}

export function budgetLine(used: number, limit: number): string {
  return `budget: ${used}/${limit}`;
}

export function omittedEntries(items: PackItem[]): OmittedItem[] {
  return items.map((item) => ({ path: item.path, label: item.label }));
}
