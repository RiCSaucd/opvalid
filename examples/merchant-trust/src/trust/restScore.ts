import { isEnabled } from "./flags";

/** Legacy REST merchant-trust score. Retired in US production, live again in EU. */
export function restTrustScore(merchantId: string): number {
  if (!isEnabled("trust-rest")) {
    throw new Error("REST trust score is disabled");
  }
  return merchantId.length;
}
