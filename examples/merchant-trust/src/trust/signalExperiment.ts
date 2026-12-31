/** Adds an experimental graph signal when the partial rollout is on. */
export function withSignal(score: number, flags: Record<string, boolean>): number {
  if (flags["trust-signal-experiment"]) {
    return score + 1;
  }
  return score;
}
