import type { GuardHit } from "./types.js";

const CODE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".mts",
  ".cts",
]);

const CALL_RE =
  /\b(?:isEnabled|useFlag|useVariant|getFlag|hasFlag|checkFlag|flagEnabled|featureEnabled|featureIsOn|boolVariation|stringVariation|numberVariation|jsonVariation|variationDetail|variation)\s*\(\s*(['"`])([^'"`\n]+)\1/g;

const BRACKET_RE =
  /\b(?:flags|featureFlags|toggles|features)\s*\[\s*(['"`])([^'"`\n]+)\1\s*\]/g;

const NOTE_RE = /@opvalid\s+flag:\s*([A-Za-z0-9._:/-]+)/g;

const FLAG_KEY = /^[A-Za-z0-9._:/-]+$/;

export function isCodeFile(filePath: string): boolean {
  const dot = filePath.lastIndexOf(".");
  if (dot < 0) return false;
  return CODE_EXTENSIONS.has(filePath.slice(dot).toLowerCase());
}

/**
 * Mask comments with spaces while keeping newlines and `@opvalid` annotations.
 * String and template literals are left intact so call arguments still match.
 * The result is the same length as `source`, so match indexes stay aligned.
 */
export function maskComments(source: string): string {
  const chars = [...source];
  let i = 0;
  while (i < chars.length) {
    const c = chars[i];
    if (c === '"' || c === "'" || c === "`") {
      i = consumeString(chars, i);
      continue;
    }
    if (c === "/" && chars[i + 1] === "/") {
      i = maskLineComment(chars, i);
      continue;
    }
    if (c === "/" && chars[i + 1] === "*") {
      i = maskBlockComment(chars, i);
      continue;
    }
    i += 1;
  }
  return chars.join("");
}

function consumeString(chars: string[], start: number): number {
  const quote = chars[start];
  if (quote === undefined) return start;
  let i = start + 1;
  while (i < chars.length) {
    if (chars[i] === "\\") {
      i += 2;
      continue;
    }
    if (chars[i] === quote) return i + 1;
    if (quote === "`" && chars[i] === "$" && chars[i + 1] === "{") {
      i += 2;
      let depth = 1;
      while (i < chars.length && depth > 0) {
        if (chars[i] === "{") depth += 1;
        else if (chars[i] === "}") depth -= 1;
        i += 1;
      }
      continue;
    }
    if (chars[i] === "\n" && quote !== "`") return i;
    i += 1;
  }
  return i;
}

function maskLineComment(chars: string[], start: number): number {
  let end = start;
  while (end < chars.length && chars[end] !== "\n") end += 1;
  const line = chars.slice(start, end).join("");
  const match = /@opvalid\s+flag:\s*[A-Za-z0-9._:/-]+/.exec(line);
  for (let k = start; k < end; k += 1) {
    const local = k - start;
    const keep =
      match !== null &&
      local >= match.index &&
      local < match.index + match[0].length;
    if (!keep) chars[k] = " ";
  }
  return end;
}

function maskBlockComment(chars: string[], start: number): number {
  let end = start + 2;
  while (
    end < chars.length &&
    !(chars[end] === "*" && chars[end + 1] === "/")
  ) {
    end += 1;
  }
  end = Math.min(chars.length, end + 2);
  const block = chars.slice(start, end).join("");
  const keep = new Array<boolean>(end - start).fill(false);
  const re = /@opvalid\s+flag:\s*[A-Za-z0-9._:/-]+/g;
  for (const match of block.matchAll(re)) {
    const from = match.index ?? 0;
    for (let k = from; k < from + match[0].length; k += 1) keep[k] = true;
  }
  for (let k = 0; k < end - start; k += 1) {
    const ch = chars[start + k];
    if (!keep[k] && ch !== "\n") chars[start + k] = " ";
  }
  return end;
}

export function scanGuards(filePath: string, text: string): GuardHit[] {
  const masked = maskComments(text);
  const hits = new Map<string, GuardHit>();

  const add = (
    flag: string,
    index: number,
    pattern: GuardHit["pattern"],
  ): void => {
    const key = flag.trim();
    if (!FLAG_KEY.test(key)) return;
    const line = lineOf(masked, index);
    const existing = hits.get(key);
    if (existing) {
      if (!existing.lines.includes(line)) existing.lines.push(line);
      return;
    }
    hits.set(key, { flag: key, lines: [line], pattern });
  };

  if (isCodeFile(filePath)) {
    for (const match of masked.matchAll(CALL_RE)) {
      const flag = match[2];
      if (flag) add(flag, match.index ?? 0, "call");
    }
    for (const match of masked.matchAll(BRACKET_RE)) {
      const flag = match[2];
      if (flag) add(flag, match.index ?? 0, "bracket");
    }
  }

  for (const match of masked.matchAll(NOTE_RE)) {
    const flag = match[1];
    if (flag) add(flag, match.index ?? 0, "annotation");
  }

  return [...hits.values()].sort((a, b) => a.flag.localeCompare(b.flag));
}

function lineOf(source: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < source.length; i += 1) {
    if (source.charCodeAt(i) === 10) line += 1;
  }
  return line;
}
