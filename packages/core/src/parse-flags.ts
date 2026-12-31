import { OpvalidError } from "./errors.js";
import type {
  FlagEvaluation,
  NormalizedCatalog,
  NormalizedFlag,
  Provider,
} from "./types.js";

interface Strategy {
  name?: string;
  parameters?: Record<string, unknown>;
  constraints?: unknown[];
  segments?: unknown[];
}

export function parseFlagExport(
  value: unknown,
  provider?: Provider,
): NormalizedCatalog {
  if (provider === "unleash") return parseUnleash(value);
  if (provider === "launchdarkly") return parseLaunchDarkly(value);
  if (provider === "posthog") return parsePostHog(value);

  const kind = detect(value);
  if (kind === "unleash") return parseUnleash(value);
  if (kind === "launchdarkly") return parseLaunchDarkly(value);
  if (kind === "posthog") return parsePostHog(value);
  if (kind === "ambiguous") {
    throw new OpvalidError(
      "Flag export matches more than one provider. Pass --provider unleash, launchdarkly, or posthog.",
    );
  }
  throw new OpvalidError(
    "Unrecognized flag export. Expected Unleash JSON (features[]), LaunchDarkly JSON (items[] or flags{}), or PostHog JSON (results[] or a flag array).",
  );
}

function detect(value: unknown): Provider | "ambiguous" | "unknown" {
  if (!isRecord(value) && !Array.isArray(value)) return "unknown";
  const matches: Provider[] = [];
  if (looksLikeUnleash(value)) matches.push("unleash");
  if (looksLikeLaunchDarkly(value)) matches.push("launchdarkly");
  if (looksLikePostHog(value)) matches.push("posthog");
  if (matches.length > 1) return "ambiguous";
  return matches[0] ?? "unknown";
}

function looksLikeUnleash(value: unknown): boolean {
  if (!isRecord(value) || !Array.isArray(value.features)) return false;
  return value.features.some(
    (feature) => isRecord(feature) && typeof feature.name === "string",
  );
}

function looksLikeLaunchDarkly(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.some(
      (flag) =>
        isRecord(flag) &&
        typeof flag.key === "string" &&
        !isPostHogFlag(flag) &&
        (isRecord(flag.environments) ||
          Array.isArray(flag.variations) ||
          flag.on !== undefined),
    );
  }
  if (!isRecord(value)) return false;
  if (Array.isArray(value.items)) {
    return value.items.some(
      (flag) => isRecord(flag) && typeof flag.key === "string",
    );
  }
  if (Array.isArray(value.flags)) {
    return value.flags.some(
      (flag) => isRecord(flag) && typeof flag.key === "string",
    );
  }
  if (isRecord(value.flags)) {
    return Object.values(value.flags).some(
      (flag) => isRecord(flag) && (flag.on !== undefined || flag.key !== undefined),
    );
  }
  return typeof value.key === "string" && isRecord(value.environments);
}

export function parseUnleash(value: unknown): NormalizedCatalog {
  if (!isRecord(value) || !Array.isArray(value.features)) {
    throw new OpvalidError(
      "Unleash export must be an object with a features array.",
    );
  }

  const featureEnvironments = arrayOfRecords(value.featureEnvironments);
  const featureStrategies = arrayOfRecords(value.featureStrategies);
  const declared = stringField(value.environment);
  const flags: Record<string, NormalizedFlag> = {};
  const envNames = new Set<string>();
  let multi = featureEnvironments.length > 0;

  for (const feature of value.features) {
    if (!isRecord(feature) || typeof feature.name !== "string" || !feature.name) {
      continue;
    }
    if (Array.isArray(feature.environments) && feature.environments.length > 0) {
      multi = true;
    }
  }

  for (const feature of value.features) {
    if (!isRecord(feature) || typeof feature.name !== "string" || !feature.name) {
      continue;
    }
    const key = feature.name;
    const description = stringField(feature.description);
    const archived = feature.archived === true;
    const byEnvironment: Record<string, FlagEvaluation> = {};

    if (multi) {
      const nested = arrayOfRecords(feature.environments);
      const named = new Map<string, Record<string, unknown>>();
      for (const env of nested) {
        const name = stringField(env.name) ?? stringField(env.environment);
        if (name) named.set(name, env);
      }
      for (const row of featureEnvironments) {
        const featureName = stringField(row.featureName) ?? stringField(row.name);
        if (featureName !== key) continue;
        const name = stringField(row.environment) ?? stringField(row.name);
        if (!name || named.has(name)) continue;
        named.set(name, row);
      }
      if (named.size === 0 && !archived) {
        continue;
      }
      for (const [name, env] of named) {
        envNames.add(name);
        byEnvironment[name] = archived
          ? {
              applicability: "off",
              evidence: "Unleash flag is archived.",
            }
          : evaluateUnleashEnvironment(key, name, env, feature, featureStrategies);
      }
    } else {
      byEnvironment["*"] = archived
        ? { applicability: "off", evidence: "Unleash flag is archived." }
        : evaluateUnleashEnvironment(
            key,
            declared ?? "this snapshot",
            feature,
            feature,
            featureStrategies,
          );
    }

    flags[key] = { key, description, byEnvironment };
  }

  return {
    provider: "unleash",
    environments: multi ? [...envNames].sort() : null,
    declaredEnvironment: declared,
    flags,
  };
}

function evaluateUnleashEnvironment(
  featureName: string,
  envName: string,
  env: Record<string, unknown>,
  feature: Record<string, unknown>,
  featureStrategies: Record<string, unknown>[],
): FlagEvaluation {
  const enabled = readEnabled(env.enabled);
  if (enabled === undefined) {
    return {
      applicability: "conditional",
      evidence: `Unleash environment ${envName} does not say whether the flag is enabled.`,
    };
  }
  let strategies = arrayOfRecords(env.strategies);
  if (strategies.length === 0) {
    strategies = featureStrategies.filter((strategy) => {
      const owner = stringField(strategy.featureName);
      if (owner && owner !== featureName) return false;
      const environment = stringField(strategy.environment);
      if (environment && envName !== "this snapshot" && environment !== envName) {
        return false;
      }
      return true;
    });
  }
  if (strategies.length === 0) strategies = arrayOfRecords(feature.strategies);
  return combineStrategies(enabled, strategies, "Unleash", envName);
}

export function parseLaunchDarkly(value: unknown): NormalizedCatalog {
  const flags = extractLaunchDarklyFlags(value);
  if (!flags) {
    throw new OpvalidError(
      "LaunchDarkly export must be { items: Flag[] }, { flags: { key: Flag } }, or a flag array.",
    );
  }

  const declared = isRecord(value) ? stringField(value.environment) : undefined;
  const normalized: Record<string, NormalizedFlag> = {};
  const envNames = new Set<string>();
  let multi = false;

  for (const [mapKey, raw] of flags) {
    if (!isRecord(raw)) continue;
    const key = stringField(raw.key) ?? mapKey;
    if (!key) continue;
    const description = stringField(raw.description) ?? stringField(raw.name);
    const archived = raw.archived === true;
    const byEnvironment: Record<string, FlagEvaluation> = {};

    if (isRecord(raw.environments)) {
      multi = true;
      for (const [envName, env] of Object.entries(raw.environments)) {
        if (!isRecord(env)) continue;
        envNames.add(envName);
        byEnvironment[envName] = archived
          ? { applicability: "off", evidence: "LaunchDarkly flag is archived." }
          : evaluateLaunchDarklyEnvironment(raw, env, envName);
      }
    } else {
      const label = declared ?? "this snapshot";
      byEnvironment["*"] = archived
        ? { applicability: "off", evidence: "LaunchDarkly flag is archived." }
        : evaluateLaunchDarklyEnvironment(raw, raw, label);
    }

    normalized[key] = { key, description, byEnvironment };
  }

  return {
    provider: "launchdarkly",
    environments: multi ? [...envNames].sort() : null,
    declaredEnvironment: declared,
    flags: normalized,
  };
}

function extractLaunchDarklyFlags(
  value: unknown,
): Array<[string, unknown]> | null {
  if (Array.isArray(value)) {
    return value.map((flag, index) => [
      isRecord(flag) && typeof flag.key === "string" ? flag.key : String(index),
      flag,
    ]);
  }
  if (!isRecord(value)) return null;
  if (Array.isArray(value.items)) {
    return value.items.map((flag, index) => [
      isRecord(flag) && typeof flag.key === "string" ? flag.key : String(index),
      flag,
    ]);
  }
  if (Array.isArray(value.flags)) {
    return value.flags.map((flag, index) => [
      isRecord(flag) && typeof flag.key === "string" ? flag.key : String(index),
      flag,
    ]);
  }
  if (isRecord(value.flags)) {
    return Object.entries(value.flags);
  }
  if (typeof value.key === "string") return [[value.key, value]];
  return null;
}

function evaluateLaunchDarklyEnvironment(
  flag: Record<string, unknown>,
  env: Record<string, unknown>,
  envName: string,
): FlagEvaluation {
  if (env.archived === true) {
    return {
      applicability: "off",
      evidence: `LaunchDarkly environment ${envName} is archived.`,
    };
  }
  if (env.on === false) {
    return {
      applicability: "off",
      evidence: `LaunchDarkly environment ${envName} is off.`,
    };
  }
  if (env.on !== true) {
    return {
      applicability: "conditional",
      evidence: `LaunchDarkly environment ${envName} has no boolean on/off state.`,
    };
  }

  const rules = Array.isArray(env.rules) ? env.rules.length : 0;
  const prerequisites = Array.isArray(env.prerequisites)
    ? env.prerequisites.length
    : 0;
  if (rules > 0 || prerequisites > 0 || hasTargets(env)) {
    return {
      applicability: "conditional",
      evidence: `LaunchDarkly environment ${envName} is on with targeting rules, prerequisites, or individual targets.`,
    };
  }

  const fallthrough = isRecord(env.fallthrough) ? env.fallthrough : {};
  if (isRecord(fallthrough.rollout)) {
    return rolloutResult(flag, fallthrough.rollout, envName);
  }
  if (typeof fallthrough.variation === "number") {
    return booleanVariation(
      flag,
      fallthrough.variation,
      envName,
      "fallthrough",
    );
  }
  return {
    applicability: "conditional",
    evidence: `LaunchDarkly environment ${envName} is on without a uniform fallthrough variation.`,
  };
}

function rolloutResult(
  flag: Record<string, unknown>,
  rollout: Record<string, unknown>,
  envName: string,
): FlagEvaluation {
  const variations = arrayOfRecords(rollout.variations).filter(
    (entry) => Number(entry.weight) > 0 && typeof entry.variation === "number",
  );
  if (variations.length !== 1) {
    return {
      applicability: "conditional",
      evidence: `LaunchDarkly environment ${envName} is on with a split fallthrough rollout.`,
    };
  }
  const index = variations[0]?.variation;
  if (typeof index !== "number") {
    return {
      applicability: "conditional",
      evidence: `LaunchDarkly environment ${envName} rollout does not name a variation.`,
    };
  }
  return booleanVariation(flag, index, envName, "100% fallthrough rollout");
}

function booleanVariation(
  flag: Record<string, unknown>,
  index: number,
  envName: string,
  how: string,
): FlagEvaluation {
  const value = variationValue(flag, index);
  if (value === true) {
    return {
      applicability: "on",
      evidence: `LaunchDarkly environment ${envName} serves true to every context (${how}).`,
    };
  }
  if (value === false) {
    return {
      applicability: "off",
      evidence: `LaunchDarkly environment ${envName} serves false to every context (${how}).`,
    };
  }
  return {
    applicability: "conditional",
    evidence: `LaunchDarkly environment ${envName} serves a non-boolean variation (${how}).`,
  };
}

function variationValue(flag: Record<string, unknown>, index: number): unknown {
  if (!Array.isArray(flag.variations)) return undefined;
  const variation = flag.variations[index];
  if (isRecord(variation) && "value" in variation) return variation.value;
  return variation;
}

function hasTargets(env: Record<string, unknown>): boolean {
  for (const key of ["targets", "contextTargets"] as const) {
    if (!Array.isArray(env[key])) continue;
    for (const target of env[key]) {
      if (isRecord(target) && Array.isArray(target.values) && target.values.length > 0) {
        return true;
      }
    }
  }
  return false;
}

function readEnabled(value: unknown): boolean | undefined {
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  return undefined;
}

function combineStrategies(
  enabled: boolean,
  strategies: Record<string, unknown>[],
  source: string,
  envName: string,
): FlagEvaluation {
  if (!enabled) {
    return {
      applicability: "off",
      evidence: `${source} environment ${envName} has the flag disabled.`,
    };
  }
  if (strategies.length === 0) {
    return {
      applicability: "off",
      evidence: `${source} environment ${envName} enables the flag but has no activation strategy, so no context receives it.`,
    };
  }
  const effects = strategies.map(strategyEffect);
  const names = strategies.map((strategy) => stringField(strategy.name) ?? "default");
  if (effects.every((effect) => effect === "on")) {
    return {
      applicability: "on",
      evidence: `${source} environment ${envName} enables the flag for every context (${names.join(", ")}).`,
    };
  }
  if (effects.every((effect) => effect === "off")) {
    return {
      applicability: "off",
      evidence: `${source} environment ${envName} rollout is 0%.`,
    };
  }
  const constrained = strategies.some((strategy) => hasConstraint(strategy));
  const rollout = strategies
    .map((strategy) => rolloutPercent(strategy))
    .find((value) => value !== undefined && value > 0 && value < 100);
  let because = "the activation strategy is not uniform";
  if (constrained && rollout !== undefined) {
    because = `a ${rollout}% rollout and a targeting constraint`;
  } else if (constrained) {
    because = "a targeting constraint";
  } else if (rollout !== undefined) {
    because = `a ${rollout}% rollout`;
  }
  return {
    applicability: "conditional",
    evidence: `${source} environment ${envName} is enabled with ${because}.`,
  };
}

function hasConstraint(strategy: Record<string, unknown>): boolean {
  const constraints = Array.isArray(strategy.constraints) ? strategy.constraints.length : 0;
  const segments = Array.isArray(strategy.segments) ? strategy.segments.length : 0;
  return constraints > 0 || segments > 0;
}

function strategyEffect(strategy: Record<string, unknown>): "on" | "off" | "conditional" {
  const constraints = Array.isArray(strategy.constraints)
    ? strategy.constraints.length
    : 0;
  const segments = Array.isArray(strategy.segments) ? strategy.segments.length : 0;
  if (constraints > 0 || segments > 0) return "conditional";
  const name = stringField(strategy.name) ?? "default";
  if (name === "default") return "on";
  const percent = rolloutPercent(strategy);
  if (
    name === "flexibleRollout" ||
    name === "gradualRollout" ||
    name === "gradualRolloutUserId" ||
    name === "gradualRolloutSessionId" ||
    name === "gradualRolloutRandom"
  ) {
    if (percent === undefined) return "conditional";
    if (percent >= 100) return "on";
    if (percent <= 0) return "off";
    return "conditional";
  }
  return "conditional";
}

function rolloutPercent(strategy: Record<string, unknown>): number | undefined {
  const params = isRecord(strategy.parameters) ? strategy.parameters : {};
  const raw = params.rollout ?? params.percentage;
  if (raw === undefined) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

function arrayOfRecords(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord);
}

function stringField(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function looksLikePostHog(value: unknown): boolean {
  const flags = posthogFlagList(value);
  return flags !== null && flags.some(isPostHogFlag);
}

function isPostHogFlag(flag: unknown): boolean {
  if (!isRecord(flag) || typeof flag.key !== "string") return false;
  return (
    isRecord(flag.filters) ||
    typeof flag.active === "boolean" ||
    typeof flag.deleted === "boolean"
  );
}

function posthogFlagList(value: unknown): unknown[] | null {
  if (Array.isArray(value)) return value;
  if (isRecord(value) && Array.isArray(value.results)) return value.results;
  return null;
}

export function parsePostHog(value: unknown): NormalizedCatalog {
  const list = posthogFlagList(value);
  if (!list || !list.some(isPostHogFlag)) {
    throw new OpvalidError(
      "PostHog export must be { results: Flag[] } or a JSON array of feature flags.",
    );
  }

  const declared = isRecord(value) ? stringField(value.environment) : undefined;
  const flags: Record<string, NormalizedFlag> = {};
  for (const raw of list) {
    if (!isPostHogFlag(raw) || !isRecord(raw) || typeof raw.key !== "string") continue;
    flags[raw.key] = {
      key: raw.key,
      description: stringField(raw.name),
      byEnvironment: { "*": evaluatePostHogFlag(raw) },
    };
  }

  return {
    provider: "posthog",
    environments: null,
    declaredEnvironment: declared,
    flags,
  };
}

function evaluatePostHogFlag(flag: Record<string, unknown>): FlagEvaluation {
  const key = String(flag.key);
  const filters = isRecord(flag.filters) ? flag.filters : {};
  const groups = arrayOfRecords(filters.groups);
  const multivariate = isRecord(filters.multivariate) ? filters.multivariate : null;
  const variants = multivariate ? arrayOfRecords(multivariate.variants) : [];

  for (const group of groups) {
    assertRollout(group.rollout_percentage, key, "group");
  }
  if (flag.rollout_percentage !== undefined && flag.rollout_percentage !== null) {
    assertRollout(flag.rollout_percentage, key, "flag");
  }
  if (variants.length > 0) {
    let sum = 0;
    for (const variant of variants) {
      const percent = assertRollout(variant.rollout_percentage, key, "variant");
      sum += percent;
    }
    if (Math.abs(sum - 100) > 1e-6) {
      throw new OpvalidError(
        `PostHog flag "${key}" multivariate variants sum to ${sum}%, not 100%.`,
      );
    }
  }

  if (flag.deleted === true || flag.status === "DELETED") {
    return {
      applicability: "off",
      evidence: `PostHog flag "${key}" is deleted.`,
    };
  }
  if (flag.active === false) {
    return {
      applicability: "off",
      evidence: `PostHog flag "${key}" is inactive.`,
    };
  }
  if (flag.status === "STALE") {
    return {
      applicability: "conditional",
      evidence: `PostHog flag "${key}" is marked stale.`,
    };
  }
  if (variants.length > 0) {
    return {
      applicability: "conditional",
      evidence: `PostHog flag "${key}" is multivariate, so the served variant is not uniform.`,
    };
  }

  const effects = groups.length > 0
    ? groups.map((group) => groupEffect(group))
    : [rolloutEffect(readRollout(flag.rollout_percentage))];

  if (effects.every((effect) => effect === "on")) {
    return {
      applicability: "on",
      evidence: `PostHog flag "${key}" is active at 100% with no property filters.`,
    };
  }
  if (effects.every((effect) => effect === "off")) {
    return {
      applicability: "off",
      evidence: `PostHog flag "${key}" is active but rolled out to 0%.`,
    };
  }
  const partial = groups
    .map((group) => readRollout(group.rollout_percentage))
    .find((percent) => percent > 0 && percent < 100);
  const filtered = groups.some(
    (group) => Array.isArray(group.properties) && group.properties.length > 0,
  );
  const because = filtered && partial !== undefined
    ? `a ${partial}% rollout and property filters`
    : filtered
      ? "property filters"
      : partial !== undefined
        ? `a ${partial}% rollout`
        : "release conditions that are not uniform";
  return {
    applicability: "conditional",
    evidence: `PostHog flag "${key}" is active with ${because}.`,
  };
}

function groupEffect(group: Record<string, unknown>): "on" | "off" | "conditional" {
  if (Array.isArray(group.properties) && group.properties.length > 0) return "conditional";
  return rolloutEffect(readRollout(group.rollout_percentage));
}

function rolloutEffect(percent: number): "on" | "off" | "conditional" {
  if (percent >= 100) return "on";
  if (percent <= 0) return "off";
  return "conditional";
}

function readRollout(value: unknown): number {
  if (value === undefined || value === null) return 100;
  return Number(value);
}

function assertRollout(value: unknown, key: string, where: string): number {
  if (value === undefined || value === null) return 100;
  const percent = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
    throw new OpvalidError(
      `PostHog flag "${key}" has an invalid ${where} rollout percentage.`,
    );
  }
  return percent;
}
