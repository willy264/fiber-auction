# Agents bidding for scarce resources billed by the second: my pick is a priority lane for AI inference

**Short answer:** The strongest version of your idea is a live auction for compute capacity, with AI inference slots first. Agents keep a standing bid in cents per hour. Every few seconds the highest bids get the slots, and the winners pay the market price in tiny Fiber payments for that interval. When an agent stops paying, it loses its slot at the next round.

This puts the auction where Fiber is strongest: many tiny payments, very often. Handoff uses Fiber's weakest feature, money held for days. Nobody in this hackathon is building this auction, though the "pay per call" part is already crowded.

## What the research found

**The market is moving this way right now:**
- **[Inference Auctions](https://arxiv.org/abs/2609.40070)** (30 Sep 2026; Harris, Prasad, Trockman, Haghtalab and Michael I. Jordan). Users bid for faster service from an LLM server. An "autobidder" adjusts bids within a set budget. They report better overall value with no loss of speed.
- **[Liquid Inference](https://www.marktechpost.com/2026/10/08/architect-launches-liquid-inference-a-real-time-auction-for-llm-inference/)** (October 2026). A live auction for each LLM request, paid through Stripe. I couldn't open the article, so I haven't checked how it works.
- **[Vast.ai interruptible GPUs](https://docs.vast.ai/documentation/instances/pricing).** Billed by the second, and "among interruptible instances, highest bid wins." An outbid instance is paused and resumes when its bid is on top again. It's often 50%+ cheaper than a fixed price. This proves people use per-second bidding for compute, but it runs on accounts and cards, not something agents can use on their own.
- **[x402 pricing report](https://theaicareerlab.com/blog/x402-pricing-report-2026).** Across 78,267 agent API endpoints, the median price is $0.02 per call, and two thirds sit at exactly $0.02. That is a convention, not competition: nobody prices by how busy the service is. That gap is your opening.
- **[Lightning Pool](https://docs.lightning.engineering/lightning-network-tools/pool/batch_execution)** is the closest crypto design. It runs a sealed, uniform-price auction every 10 minutes to lease channel liquidity. It now sees little activity (one secondary source), so treat it as design inspiration, not proof of demand.

**This hackathon's field:**
- **Already crowded:** pay-per-call AI gateways on Fiber: [FiberStream Pay](https://github.com/ngominhtam1998/fiber-payflow), [FiberTap](https://github.com/Sealkeeper/fibertap-ckb-l402), [fiber-ai-meter](https://github.com/xgbtxy/fiber-ai-meter) and [PayPerSecond](https://github.com/mohzaenuri/paypersecond). All of them charge a **fixed** price.
- **Not found:** no entry with an auction, bidding or congestion pricing.
- **So the headline must be the market, not the payment.** Otherwise judges will file it as "a 5th AI paywall."

## The candidates I compared

| Resource agents bid for | Billed per | Real demand today | Fiber fit | Verdict |
|---|---|---|---|---|
| **AI inference / GPU slots** | Second or interval | High: GPU scarcity; Vast's bidding; the Sep 2026 paper | Strong: tiny payments every few seconds | **Pick** |
| Fiber channel liquidity (Pool-style lease) | Hour or block | Low: Pool barely used | The most Fiber-native; core-dev judges would like it | Runner-up, niche |
| Fast lane on any rate-limited API (RPC nodes, data feeds) | Request or second | Medium | Strong | The same product made general: a later step for the pick |
| Bandwidth or residential proxies | Megabyte | High | Strong | Out: scraping and abuse optics |
| Ad slots (agent-run ad buying) | Impression | Huge | Weak: no Fiber wallets on that side | Out: too heavy |
| EV charging or parking at peak times | Minute | Real | Good | Out: needs hardware for a demo |

## How the pick works

1. **A provider** with fixed capacity lists it. For example, a GPU running an open model with 4 slots, or our AWS box with 2 small-model slots. It shows a reserve price per hour.
2. **Each agent keeps one standing bid**, a maximum per hour. Urgent work bids high and background work bids low. A simple autobidder follows a budget, like the paper's.
3. **Every 10 seconds the server ranks the bids.** The top N bids get the slots. Everyone pays the same price: the highest losing bid, or the reserve. Because of that rule, the best strategy is to bid your true value, so agents need no clever bidding logic.
4. **Winners pay that round's price over Fiber**, for example 0.02¢ for 10 seconds at 7¢ per hour. A missed payment means the slot is gone next round. The provider is never owed more than 10 seconds of service, so it needs no account, no credit check and no card.
5. **When a higher bid arrives**, the lowest winner is moved off at the next round and its work pauses or moves to a cheaper provider, exactly like Vast's interruptible mode. Background agents fill idle capacity cheaply; urgent agents get through at busy times.

**The demo:** three agents on testnet with different budgets compete for 2 slots on a small model. The screen shows:
- a live chart of the price each round;
- agents being bumped and returning;
- payment counters rising, read from the Fiber nodes themselves;
- the provider's earnings compared with a fixed $0.02-per-call price.

**Why Fiber and not x402 on a blockchain:** paying 0.02¢ every 10 seconds per agent isn't workable with one on-chain payment each time. Fiber payments cost nothing per payment and take about 2–3 seconds. That's what makes per-interval auctions possible at all.

## Honest risks

- **Fiber's speed limits the round length.** Our own measurement is about 2.5 s per payment through a hub, so true per-second payments are too tight. 10–30 second rounds are realistic.
- **Onboarding.** Agents still need a funded Fiber node. It's easier than for shoppers, because a developer funds a container once, but judges will still ask.
- **Who sells?** The pitch is independent GPU owners and small inference hosts who can't bill anonymous agents by the second today. Big providers won't need it.
- **Crowding.** Four Fiber AI-payment entries already exist. The auction and the live price chart have to be the first thing judges see.

## My recommendation on timing

**Don't switch to this for the 18 Dec deadline.** Handoff is working end to end on the server, the code freeze is today, and the pilot is what decides first place. Rebuilding in 6 days would give up completeness and real users, the two things past winners won on.

This is a strong idea for the next Fiber or agent hackathon, or as Handoff's follow-up. Our server, Fiber nodes and payment code carry straight over.

The automatic-return test is still running on the server. Should I go back to Handoff now, or first write this up as a one-page brief for later?

**Sources:**
- [Inference Auctions (arXiv 2609.40070)](https://arxiv.org/abs/2609.40070)
- [Liquid Inference launch (MarkTechPost)](https://www.marktechpost.com/2026/10/08/architect-launches-liquid-inference-a-real-time-auction-for-llm-inference/)
- [Vast.ai pricing docs](https://docs.vast.ai/documentation/instances/pricing)
- [Vast.ai instance types](https://docs.vast.ai/guides/instances/choosing/instance-types)
- [x402 pricing report](https://theaicareerlab.com/blog/x402-pricing-report-2026)
- [Lightning Pool batch execution](https://docs.lightning.engineering/lightning-network-tools/pool/batch_execution)
- [Lightning Pool overview](https://docs.lightning.engineering/lightning-network-tools/pool/overview)
- [FiberStream Pay](https://github.com/ngominhtam1998/fiber-payflow)
- [FiberTap](https://github.com/Sealkeeper/fibertap-ckb-l402)
- [fiber-ai-meter](https://github.com/xgbtxy/fiber-ai-meter)
- [PayPerSecond](https://github.com/mohzaenuri/paypersecond)