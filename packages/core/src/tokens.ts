/** Approximate token count used to keep a pack inside an agent context budget. */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}
