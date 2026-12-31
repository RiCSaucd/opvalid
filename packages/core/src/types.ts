export const PACK_VERSION = 1 as const;
export const DEFAULT_BUDGET = 1500;

export type Provider = "unleash" | "launchdarkly" | "posthog";
export type Label = "act-on" | "explain-only" | "verify-first";
export type Applicability = "on" | "off" | "conditional" | "missing";

export interface FlagEvaluation {
  applicability: Exclude<Applicability, "missing">;
  evidence: string;
}

export interface NormalizedFlag {
  key: string;
  description?: string;
  /** `*` means the export is a single unnamed environment. */
  byEnvironment: Record<string, FlagEvaluation>;
}

export interface NormalizedCatalog {
  provider: Provider;
  /** Environment names present in the export. `null` for a single-environment snapshot. */
  environments: string[] | null;
  /** Set when a single-environment export names its environment. */
  declaredEnvironment?: string;
  flags: Record<string, NormalizedFlag>;
}

export interface SupersedesEdge {
  newer: string;
  older: string;
  note?: string;
  /** Deployment names this edge applies to. Empty means every deployment. */
  deployments: string[];
  olderPaths: string[];
  newerPaths: string[];
}

export interface DeploymentMapping {
  environment: string;
  description?: string;
}

export interface SupersedesDocument {
  version: number;
  deployments: Record<string, DeploymentMapping>;
  supersedes: SupersedesEdge[];
}

export interface GuardHit {
  flag: string;
  lines: number[];
  pattern: "call" | "bracket" | "annotation" | "supersedes-path";
}

export interface Evidence {
  flag?: string;
  state: Applicability | "lineage";
  detail: string;
  lines?: number[];
}

export interface PackItem {
  path: string;
  label: Label;
  summary: string;
  evidence: Evidence[];
}

export interface OmittedItem {
  path: string;
  label: Label;
}

export interface Pack {
  version: typeof PACK_VERSION;
  deployment: string;
  environment: string;
  description?: string;
  provider: Provider;
  flagsFile: string;
  supersedesFile: string;
  tokenEstimate: "ceil(chars/4)";
  assumptions: string[];
  budget: {
    limit: number;
    used: number;
    truncated: boolean;
  };
  considered: number;
  counts: Record<Label, number>;
  items: PackItem[];
  omitted: OmittedItem[];
}

export interface BuildPackInput {
  deployment: string;
  environment: string;
  description?: string;
  provider: Provider;
  catalog: NormalizedCatalog;
  supersedes: SupersedesDocument;
  files: Array<{ path: string; text: string | null }>;
  budget: number;
  flagsFile: string;
  supersedesFile: string;
  assumptions?: string[];
}
