/** Local stand-in for an Unleash or LaunchDarkly client. Not a flag guard. */
export function isEnabled(flag: string): boolean {
  return flag.length > 0;
}
