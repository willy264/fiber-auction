// Round clearing: a uniform-price auction for k units of priority (k = slots that are free when the round closes).
//
// Rules (PRD §4.2, unit-tested in test/auction.test.mjs):
//  - Eligible bids are those >= reserve. They are ranked by bid (highest first), ties broken by who queued first.
//  - The top k eligible bids win. Every winner pays the same clearing price:
//      the highest losing eligible bid, if more eligible bids than slots;  otherwise the reserve.
//    The price never exceeds any winner's bid.
//  - "Standby fill": slots left over after every eligible bid has won go to bids below the reserve, first come first
//    served, at a priority price of 0. Capacity is never left idle while requests wait.
//  - Everyone else stays queued for the next round.
//
// Truthfulness (stated in the README, not hidden): bidding your true value is a dominant strategy only if each
// agent has one request in the round. An agent with several queued requests can gain by shading some bids
// (demand reduction); publishing every bid makes that visible but does not prevent it.

/**
 * @param {{ k: number, reserve: bigint, bids: { id: string, bid: bigint, queuedAt: number }[] }} input
 * @returns {{ price: bigint, winners: string[], standby: string[], losers: string[], contested: boolean }}
 */
export function clearRound({ k, reserve = 0n, bids }) {
  if (!Number.isInteger(k) || k < 0) throw new Error(`bad k: ${k}`);
  const byRank = (a, b) => (a.bid === b.bid ? a.queuedAt - b.queuedAt : a.bid > b.bid ? -1 : 1);
  const eligible = bids.filter((b) => b.bid >= reserve).sort(byRank);
  const below = bids.filter((b) => b.bid < reserve).sort((a, b) => a.queuedAt - b.queuedAt);

  const winners = eligible.slice(0, k);
  const contested = eligible.length > k;
  let price = contested ? eligible[k].bid : reserve;
  if (price < reserve) price = reserve;

  const spare = k - winners.length;
  const standby = spare > 0 ? below.slice(0, spare) : [];
  const won = new Set([...winners, ...standby].map((b) => b.id));
  return {
    price: winners.length ? price : 0n,
    winners: winners.map((b) => b.id),
    standby: standby.map((b) => b.id),
    losers: bids.filter((b) => !won.has(b.id)).map((b) => b.id),
    contested,
  };
}

/**
 * Price of one request on one provider: the provider's base price (charged on max_tokens, because a hold invoice's
 * amount is fixed before the answer exists) plus the round's priority price.
 */
export function basePrice(provider, maxTokens) {
  return BigInt(provider.pricePerRequest) + (BigInt(provider.pricePer1kTokens) * BigInt(maxTokens)) / 1000n;
}
