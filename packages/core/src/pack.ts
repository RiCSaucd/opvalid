import { labelFile, labelRank } from "./label.js";
import { renderItemBlock, renderMarkdown } from "./render.js";
import { estimateTokens } from "./tokens.js";
import type { BuildPackInput, Label, Pack, PackItem } from "./types.js";
import { PACK_VERSION } from "./types.js";

/**
 * Label every file, then keep the highest-priority sections that fit.
 * Header counts are fixed-width, so adding a file does not resize the header.
 * Token math uses per-block ceilings, which is conservative: the rendered
 * pack never exceeds the budget unless the header alone is already over it.
 */
export function buildPack(input: BuildPackInput): { pack: Pack; markdown: string } {
  const labeled = input.files
    .map((file) =>
      labelFile({
        path: file.path,
        text: file.text,
        deployment: input.deployment,
        environment: input.environment,
        catalog: input.catalog,
        supersedes: input.supersedes,
      }),
    )
    .sort(
      (a, b) =>
        labelRank(a.label) - labelRank(b.label) || a.path.localeCompare(b.path),
    );

  const shell = assemble(input, labeled.length, [], labeled, 0);
  const headerTokens = estimateTokens(renderMarkdown(shell, { listOmitted: false }));
  let remaining = input.budget - headerTokens;
  const selected: PackItem[] = [];
  const omitted: PackItem[] = [];

  if (remaining < 0) {
    omitted.push(...labeled);
  } else {
    for (const item of labeled) {
      const cost = estimateTokens(sectionCost(item, selected));
      if (cost <= remaining) {
        selected.push(item);
        remaining -= cost;
      } else {
        omitted.push(item);
      }
    }
  }

  omitted.sort(
    (a, b) => labelRank(a.label) - labelRank(b.label) || a.path.localeCompare(b.path),
  );

  const publish = (listOmitted: boolean): { pack: Pack; markdown: string } => {
    const over = omitted.length > 0;
    let pack = assemble(input, labeled.length, selected, omitted, 0);
    let markdown = renderMarkdown(pack, { listOmitted });
    let used = estimateTokens(markdown);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      pack = {
        ...pack,
        budget: {
          limit: input.budget,
          used,
          truncated: over || used > input.budget,
        },
      };
      markdown = renderMarkdown(pack, { listOmitted });
      const next = estimateTokens(markdown);
      if (next === used) break;
      used = next;
    }
    return { pack, markdown };
  };

  let listOmitted = false;
  let published = publish(false);
  if (omitted.length > 0) {
    const withList = publish(true);
    if (estimateTokens(withList.markdown) <= input.budget) {
      listOmitted = true;
      published = withList;
    }
  }

  while (
    estimateTokens(published.markdown) > input.budget &&
    selected.length > 0
  ) {
    const dropped = selected.pop();
    if (dropped) omitted.push(dropped);
    omitted.sort(
      (a, b) =>
        labelRank(a.label) - labelRank(b.label) || a.path.localeCompare(b.path),
    );
    published = publish(false);
    listOmitted = false;
    if (omitted.length > 0) {
      const withList = publish(true);
      if (estimateTokens(withList.markdown) <= input.budget) {
        published = withList;
        listOmitted = true;
      }
    }
  }

  if (!listOmitted && published.markdown.includes("\n## omitted\n")) {
    published = publish(false);
  }

  return published;
}

/**
 * Cost of adding `item`, including a new `## label` heading when this is
 * the first item of that label in the selection.
 */
function sectionCost(item: PackItem, selected: PackItem[]): string {
  const heading = selected.some((existing) => existing.label === item.label)
    ? ""
    : `## ${item.label}\n\n`;
  return heading + renderItemBlock(item);
}

function assemble(
  input: BuildPackInput,
  considered: number,
  items: PackItem[],
  omitted: PackItem[],
  used: number,
): Pack {
  const counts: Record<Label, number> = {
    "act-on": 0,
    "explain-only": 0,
    "verify-first": 0,
  };
  for (const item of items) counts[item.label] += 1;
  return {
    version: PACK_VERSION,
    deployment: input.deployment,
    environment: input.environment,
    description: input.description,
    provider: input.provider,
    flagsFile: input.flagsFile,
    supersedesFile: input.supersedesFile,
    tokenEstimate: "ceil(chars/4)",
    assumptions: input.assumptions ?? [],
    budget: {
      limit: input.budget,
      used,
      truncated: omitted.length > 0,
    },
    considered,
    counts,
    items,
    omitted: omitted.map((item) => ({ path: item.path, label: item.label })),
  };
}
