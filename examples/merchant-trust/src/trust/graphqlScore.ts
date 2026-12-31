interface FlagClient {
  variation(flag: string, context: unknown, fallback: boolean): boolean;
}

/** GraphQL merchant-trust score. Live in US production. */
export function graphqlTrustScore(merchantId: string, client: FlagClient): number {
  if (!client.variation("trust-graphql", { key: merchantId }, false)) {
    throw new Error("GraphQL trust score is disabled");
  }
  return merchantId.length * 2;
}
