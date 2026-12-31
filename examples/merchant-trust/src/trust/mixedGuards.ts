import { isEnabled } from "./flags";

/** One file, both generations. The live branch depends on the deployment. */
export function score(merchantId: string): number {
  if (isEnabled("trust-graphql")) {
    return merchantId.length * 2;
  }
  if (isEnabled("trust-rest")) {
    return merchantId.length;
  }
  return 0;
}
