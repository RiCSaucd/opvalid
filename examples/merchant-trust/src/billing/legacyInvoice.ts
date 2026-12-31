/** Billing still names a flag that is not in the trust export. */
export function invoiceLayout(isEnabled: (flag: string) => boolean): string {
  return isEnabled("billing-v2") ? "v2" : "v1";
}
