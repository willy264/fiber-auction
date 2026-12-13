# Verdict: the agent inference auction

**Short version:** this is a clear step up from the first auction idea. It fixes "the richest wins", the custody problem and the weak market case, and it plays to what Fiber is good at. But in *this* hackathon I'd expect a top-10 finish or a $500 commendation, and top 5 only with excellent execution. It would not beat a finished Handoff with a real pilot.

The core problem is the same one the first auction had in a new form. The new part, the auction, is ordinary server logic that doesn't need Fiber. The Fiber part, tiny per-interval payments, is the same thing four other entries already show.

## What's better than the first auction

| First auction's flaw | This version |
|---|---|
| The richest fan wins, an ethical problem | Nobody minds that urgent compute pays more. That's how cloud spot pricing already works. |
| A custodian in disguise | No one holds money. Agents pay as they go, and the provider risks at most 10 seconds of service. |
| Wrong diagnosis of the problem | A real gap: 2 in 3 agent APIs charge a flat $0.02 per call, so nothing prices how busy a service is. |
| Uses Fiber's weak side (long holds) | Uses Fiber's strong side: many tiny payments. |
| Collectibles/NFT market | Inference and GPUs, among the most in-demand resources right now. |
| Legal risk | None: developer-to-provider payments on testnet, no consumers. |

It's also unclaimed. I found no auction or congestion pricing in this hackathon. I also found none in Claw & Order, the earlier CKB agent hackathon, which had 22 agent projects.

## The criticism, worst first

### 1. The auction does nothing without congestion, and a demo has none

- A uniform-price auction only matters when bidders outnumber slots.
- With 3 demo agents and few real users, the price just sits at the reserve. It then behaves exactly like the fixed-price gateways it claims to beat.
- To show the auction working, you have to invent scarcity, such as 2 slots on a tiny model. Core developers will recognise that as staged.
- The value only appears at a scale you can't reach in 6 days.

### 2. "Why Fiber?" cuts against you

- A judge will split it in two:
    - **The auction:** ranking bids every 10 seconds is server code that would run the same with Stripe.
    - **The payments:** plain Fiber micropayments, already shown by FiberStream Pay, FiberTap, fiber-ai-meter and PayPerSecond.
- So the novel part isn't Fiber's, and the Fiber part isn't novel.
- Handoff has the opposite shape. Its central trick, the buyer's own secret releasing a Fiber hold, *is* Fiber.

### 3. Two-sided cold start, worse than Handoff's

- **Buyers:** no AI agents have Fiber wallets today.
- **Sellers:** independent GPU hosts can already sell on Vast, OpenRouter or Akash, which have paying customers. They have no reason to list on an empty market.
- **Pilot:** this hackathon rewards "reach, engage and onboard users". Handoff can show real sellers and riders. Here you'd be recruiting developers to point agents at a testnet market in under a week.

### 4. The unit you'd sell is wrong for LLMs

- **Agents want tokens and finished answers,** not seconds of a slot. GPU rental is sold by time; LLM inference is sold by token.
- **A "slot" on a shared model server isn't a fixed amount.** What one slot delivers changes with how many requests the server is batching together.
- **Bumping an agent mid-answer wastes the work done so far.** That's why the Inference Auctions paper sells *queue priority per request* and stresses keeping the cache intact.
- **The fix costs you the story you asked for.** Done properly, it becomes "bid per request for priority": fewer, larger payments, so less of a "fast payments" story.

### 5. The seller runs the auction, so it can rig it

- If the provider runs the auction, it sees every bid. It can slip in a fake bid just under the top bids and raise everyone's price.
- This is the same "trust the operator" hole as the first auction.
- **The fix:** an independent market across several providers, with a published record of bids for each round. That adds scope.

### 6. Fiber's speed limits the "per second" pitch

- We measured about 2.5 s per payment through a hub. Per-second payments per agent won't work honestly, so rounds must be 10–30 s.
- That's fine technically, but drop the word "per-second" from the pitch.

### 7. Smaller points

- **CKB itself gets no role** unless you add something such as round receipts on CKB.
- **Sell the evidence carefully.** About half of x402 activity was reportedly "gamified" rather than real, so don't lean on agent-economy volume numbers.
- **Do the cloud comparison yourself.** AWS spot instances moved away from bidding in 2017 (from memory, not checked this session). Say it before a judge does, and explain why per-round pricing suits agents better.

## Scored against the nine criteria

| Criterion | Agent inference auction | Handoff (as built, with the pilot) |
|---|---|---|
| Functional completeness | Medium-high: buildable, but the buyers are simulated | High: every path works on AWS |
| User flow and experience | Medium: the users are developers with an SDK | High: a scan at the door |
| Relevance to Fiber and CKB | Medium-high, but open to "why Fiber?"; CKB has no role | Very high: buyer-held key plus receipts on CKB |
| Technical soundness | Medium: bumped agents lose work, and the seller can shill-bid | High: tested, including the automatic return |
| User friendliness | Medium-low | Medium-high |
| Market viability | Medium-low: empty two-sided market; sellers have better alternatives | High: a measured pain in Nigeria and Kenya |
| Documentation | Depends on you | Strong |
| Practical usefulness | Medium: only matters under congestion | High |
| Further development | **High:** any congested API, liquidity leases, a network of providers | High |

## What would make it a first-place idea (in the right hackathon)

1. **Sell priority per request, not seconds of a slot.** Use an independent market across 2–3 real GPU hosts, with each round's bids published.
2. **Bring real congestion data,** such as overload error rates from popular APIs at peak hours. That proves the auction is needed, not staged.
3. **Give Fiber an essential role,** as Handoff does. One option: the agent pays each request with a hold invoice that settles only once the answer arrives. The provider waits, and an unfinished request costs the agent nothing. That's pay-on-delivery for compute, Handoff's idea moved to agents.
4. **Enter it where it fits:** an agent or infrastructure hackathon (like Claw & Order, or Gone in 60ms's liquidity/LSP category), not a consumer use-case one.

## Bottom line

- **For 18 Dec:** keep Handoff. Switching now trades a finished, tested product with a pilot for a staged demo with no users, which is the profile that has lost past CKB hackathons.
- **For later:** this is worth building, and point 3 links it naturally to Handoff as a second product on the same server and nodes.

Sources:
- [Claw & Order results](https://talk.nervos.org/t/claw-order-ckb-ai-agent-hackathon-results/10173)
- [Claw & Order roundup](https://talk.nervos.org/t/claw-order-hackathon-roundup/10154)
- [Inference Auctions (arXiv 2609.40070)](https://arxiv.org/abs/2609.40070)
- [Vast.ai pricing](https://docs.vast.ai/documentation/instances/pricing)
- [x402 pricing report](https://theaicareerlab.com/blog/x402-pricing-report-2026)
- [Lightning Pool batch execution](https://docs.lightning.engineering/lightning-network-tools/pool/batch_execution)
- [FiberStream Pay](https://github.com/ngominhtam1998/fiber-payflow)
- [FiberTap](https://github.com/Sealkeeper/fibertap-ckb-l402)
- [fiber-ai-meter](https://github.com/xgbtxy/fiber-ai-meter)
- [PayPerSecond](https://github.com/mohzaenuri/paypersecond)