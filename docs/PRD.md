# PRD: Fiber agent auction (draft for approval)

Draft 1, 13 Dec 2026. Status: **waiting for the owner's approval. Nothing is built yet.**
Working name: "Fiber agent auction". The name is open.

Research behind this draft (all in `research/`):
- A: which hackathon to enter
- B: competitors and prior art
- C: Fiber technical facts and the spike plan
- D: user-validation plan
- E: congestion evidence

---

## 1. One line

When AI inference is congested, agents bid for a place near the front of the queue. Each request is paid through a Fiber hold invoice that settles only when the answer arrives. Unfinished work never leaves the agent's channel. Every round's bids are published, and the round records are anchored on CKB.

## 2. The problem

**Inference congests in bursts, at predictable times.** (Sources are in research/E.)
- About 5% of production LLM calls failed in Feb 2026, and about 60% of those failures were rate limits (Datadog, telemetry from thousands of organisations).
- Providers admit there are peak hours:
  - DeepSeek charges 2x on weekdays 01:00–04:00 and 06:00–10:00 UTC.
  - Anthropic burns subscriber limits faster on weekdays 05:00–11:00 PT "to manage growing demand".
  - Google says a Gemini 429 means "temporary high contention for a shared resource", and that lower-tier traffic is throttled first.
- **The honest counterpoint:** in a calm month the median provider sees only 0.07% 5xx and 0.22% 429 errors (Requesty, Nov 2026). Congestion is not constant. It comes at peaks, in launch weeks and during incidents, which happen most weeks.

**Priority is already bought, but only at fixed prices from one provider.**
- OpenAI Fast mode costs 2x. Gemini Priority costs 75–100% more. Claude fast mode launched at 6x. Fireworks and OpenRouter sell priority tiers.
- None of these prices moves with real load. You pay the premium at 3 a.m. too, and you can't take priority across providers.

**Agents pay for failures, or trust a ledger not to charge them.**
- Pay-first gateways (L402, x402 over Lightning, every Fiber AI gateway in this hackathon) charge before the answer exists.
- Architect Inference waives failed requests, but only as a credit inside its own custodial balance.

**Independent capacity can't sell into the peak.**
- Enterprise GPUs average about 5% utilisation (Cast AI, 23,000 clusters).
- RTX 4090s rent for about $0.50/h on Vast.ai.
- A small host has no way to sell to anonymous agents per request at peak prices, and no protection against non-payment.

## 3. Who it's for

| Side | Who | What they get | Riskiest assumption (research/D) |
|---|---|---|---|
| **Buyers** | Developers running autonomous agents that mix urgent work (a user is waiting) with background work (batch jobs, crawls, evals). Crypto-native agent builders first, because they already give agents wallets. | Priority only when it's needed, at a price set by real demand. Pay only for delivered answers. A hard budget cap per agent. | A1: they hit congestion often enough to hurt. A2: they would pay to skip it. |
| **Sellers** | Independent GPU hosts and small inference providers running open models (vLLM, llama.cpp). | Peak-price demand they can't reach today. Money locked before they start work. Payment within seconds of delivery. No accounts, cards or chargebacks. | A4: they have idle capacity at peak. A5: they accept settle-on-delivery. |
| **Market operator** (us first, others later) | Runs the auction and the Fiber hub. | Routing fees on the hub, a native Fiber business model. | — |

We do **not** target consumers, the big labs (they sell their own priority), or anyone who needs guaranteed capacity contracts.

## 4. How it works

### 4.1 Pieces

- **Providers** each run a model server and a Fiber node. A provider declares **N concurrent slots** for the market. The market dispatches at most N requests to it at a time. The market's queue *is* the priority queue, so priority is enforced without trusting the provider's scheduler (see 4.6).
- **The market** is an OpenAI-compatible gateway plus the auction engine plus the Fiber hub. Agents connect to the hub; the hub connects to providers.
- **Agents** each run their own Fiber node (native `fnn` or Docker; fiber-js doesn't run headless) and our small SDK. The SDK includes an autobidder with a hard budget.

### 4.2 One request, end to end

1. **Submit.** The agent sends an OpenAI-style request with:
   - `max_tokens`;
   - a **priority bid** (the most it will pay to jump the queue, in CKB);
   - a deadline.
2. **Free capacity: no auction.** If a slot is free, the request is dispatched at once at the provider's **base price**. The auction only runs when requests are queuing, as in the Inference Auctions paper.
3. **Congestion: rounds.** While a queue exists, the market clears a round every **10 s** (configurable to 30 s).
   - Let k be the number of slots that will free up. The top k bids win.
   - Every winner pays the same **clearing price**: the highest losing bid, or the reserve if there are fewer bids than slots.
   - Losing bids stay in the queue for the next round, and the agent may raise them.
4. **Lock.** For each winner, the market generates a secret **K** and gives the provider only its hash **H**. The provider's node creates a **hold invoice** for H, priced at base price + clearing price. The agent's node pays it through the hub. The SDK pays automatically if the price is within the agent's caps. The money is now locked in the agent's channel: committed, but not yet moved.
5. **Serve.** When the provider's invoice shows `Received`, the market sends it the request. The provider returns the answer to the market.
6. **Settle or cancel.**
   - **Delivered:** a non-empty, well-formed answer, inside the deadline and the token cap. The market forwards the answer to the agent and releases K. The provider's invoice is settled, and the agent's node learns K as its receipt.
   - **Not delivered:** the provider failed, timed out or crashed. The market calls `cancel_invoice`, and the agent's locked money returns in full. A cancelled Fiber payment has a fee of zero.
7. **Publish.** The round record goes into the public log: every bid (by pseudonymous agent ID), the k, the clearing price, the winners, and the outcome of each request. A hash of the log is anchored on CKB periodically (section 4.5).

### 4.3 Why the market holds the secret (design "c" in research/C)

| Who holds K | What goes wrong |
|---|---|
| The agent | It gets the answer, then refuses to reveal K: free inference. |
| The provider | It can settle without delivering anything: the same as paying up front. |
| **The market** | Neither side can cheat the other. The provider can't claim the money without K. The agent can't take the answer without paying, because the answer reaches it only when K is released. |

Two hardenings:
- **The market drives settle and cancel itself**, using a scoped Biscuit token on each provider node. This means a crashed provider can't leave an agent's money stuck for hours.
- **K never enters the market's own Fiber node.** The market can pay the provider or refund the agent. It can never keep the money: it holds no funds and only forwards.

**What we must say plainly:** the market is trusted to judge "delivered". Mitigations:
- the public round log;
- signed receipts;
- the on-chain anchor;
- a stretch-goal mode where K also encrypts the answer (research/C, option b′), which takes the market out of the delivery path.

### 4.4 Optional: reserved lanes, paid every round (the "fast small payments" stream)

**Owner decision needed (see section 10).**
- An agent keeps a **standing bid in CKB per hour** for a reserved slot on a provider.
- Each round (10–30 s), lanes clear at a uniform price and the winner pays a small **plain invoice** for that round. The most the provider can lose is one round.
- **Losing a lane never interrupts an answer.** Requests already running finish. Only new requests go back to the general queue. This fixes the "bumped mid-answer" flaw in the first proposal.
- This is the per-minute, cents-per-hour stream the revamp asked for, sitting on top of the per-request core. It adds scope (about 2 days), and it is the part most like the four existing pay-per-second gateways.

### 4.5 The role of CKB L1

1. **Round-log anchor.** Every 10 minutes the market writes a cell holding the Merkle root of every round record since the last anchor. Each anchor carries a sequence number and points to the previous one. Anyone can download the log and check it against the chain.
2. **Provider reputation cell.** Per provider: requests delivered, requests cancelled, median time to first token. It is updated at each anchor.
3. **Should-have: a small type script** that enforces append-only anchors (sequence + 1, previous root linked, signed by the market key). That is real on-chain logic, which judges rewarded in NERVE (2nd place, Claw & Order).

We do **not** put each request or payment on chain. That stays on Fiber.

### 4.6 Honest limits (stated in the README, before a judge says them)

- **Priority is enforced only for slots the provider gives the market.** If a provider also serves other customers on the same GPU, we can't control its internal queue. We measure time to first token per request and publish it in the reputation cell.
- **The uniform price is truthful only when each agent wants one request.** An agent with many queued requests can gain by shading its bids. The paper uses VCG for this reason. Publishing bids makes such shading visible, but it doesn't prevent it.
- **Fiber sets the round speed.** Locking a payment takes about 1–2.5 s through the hub, so rounds are 10–30 s. Never "per second".
- **Each provider can have at most 125 requests pending** at once through one hub channel (Fiber's hard cap per channel direction). Updates on a channel are processed one at a time.
- **"Delivered" means well-formed and on time, not correct.** Quality disputes are out of scope.
- **Reordering can hurt the provider's prompt cache** (the paper shows up to 12x worse time to first token with naive bid ordering). With few slots per provider, the effect is small; we measure it.

## 5. Why Fiber (the answer to "this could run on Stripe")

| Need | Fiber | Alternatives |
|---|---|---|
| Lock the money before work starts and release it only on delivery, **without a custodian** | A hold invoice: the money stays in the agent's channel until K is released | Architect: a custodial balance. x402 `auth-capture`: on-chain escrow transactions for each call. L402 and x402 over Lightning: pay first. |
| A failed request costs exactly zero | A cancelled TLC returns everything, including the fee | Card holds cost fees. Credit is not cash. |
| Sub-cent amounts many times a minute | Off-chain, no per-payment fee beyond about 0.1% routing | x402 on Base: at least about $0.001 and a chain wait per call (Architect's own docs) |
| The market can't keep the money | The hub only forwards. It never holds funds. | Any gateway with a balance |
| A business model for the operator | Routing fees on the hub | Platform fee on a custodial balance |

## 6. What we must not claim (from research/B)

- "First inference auction" or "first standing bids for agents": Architect Inference has run both since Oct 2026.
- "First to sell per-request priority": the Inference Auctions paper (Sep 2026).
- "Failed requests are free, unlike everyone else": Architect, OpenAI Flex and the x402 default flow all do this. We may say "non-custodially, enforced by the HTLC".
- "First hold-invoice AI gateway on Fiber" (FiberMeter, AgentPay). "First hold-invoice priority queue on Fiber" (Asklane). "First AI market on Fiber with CKB reputation" (Infern).
- "Truthful bidding is optimal": see 4.6.
- "Like AWS spot bidding": AWS dropped bidding in Nov 2017. Use Vast.ai interruptible as the live example.

**What we can claim** (re-check before submitting): as far as we found, no market combines a priority price discovered from bids across providers, non-custodial per-request settlement on delivery, and published, verifiable bids.

## 7. The demo

**Setup** (testnet, CKB):
- 3 agents on separate Fiber nodes, with different budgets: one urgent ("a user is waiting"), one background crawler, one autobidder following a budget.
- 2–3 providers with real, naturally scarce capacity:
  - Provider A: a CPU VM running a small model with llama.cpp, 2 slots.
  - Provider B: a rented RTX 4090 on Vast.ai running vLLM, 4 slots.
  - Provider C (if recruited through the interviews): an independent host.
- The market and hub run on a cloud VM, because short disconnects can force-close channels (Fiber issue #1791).
- **Load is replayed from our own measurement** (build plan M1): the agents' request rate follows the hour-of-week congestion curve we record from public data. The congestion in the demo is real data, not invented.

**What the screen shows:**
1. A live clearing-price chart per round. It sits at the reserve when calm and jumps when the replayed peak arrives.
2. The queue and the published bids of each round.
3. A **proof panel** read from the Fiber nodes themselves:
   - the agent's payment going `Inflight` → `Success`, or `Inflight` → `Failed`;
   - the `pending_tlcs` entry appearing and disappearing;
   - the provider's invoice moving `Received` → `Paid` or `Cancelled`.
4. **The killer moment:** we kill a provider mid-answer. The request is cancelled, and the agent's balance returns to the shannon, with zero fee. We show the balance before and after.
5. The CKB explorer link for the latest round-log anchor, and a script that verifies the log against it.
6. A side-by-side with fixed-price priority: what each agent paid in calm hours and at peak, against a flat premium.

**Judges can join:** a "judge kit" with a Docker compose file holding one funded agent node, the SDK and a one-line command. On the hosted page, the demo agents are labelled as ours.

The demo will be **narrated and captioned**. An unchanged balance means nothing without someone explaining it.

## 8. What's real and what's simulated (target for the submission)

| Part | Status |
|---|---|
| Fiber nodes, channels, hold invoices, settle and cancel | **Real**, testnet, v0.10.1 |
| Inference | **Real** models on real (small) hardware |
| Scarcity | **Real**: the slots are the hardware's actual concurrency |
| Load pattern | **Replayed** from real measured congestion data, clearly labelled |
| Agents | **Our scripts** on their own nodes. At least one outside developer's agent if recruited. |
| Providers | Ours (A, B). One outside host if recruited. |
| CKB anchor and reputation | **Real**, testnet |
| Money | Testnet CKB only |

## 9. Scope

**Must:**
- per-request auction and clearing;
- the hold-invoice pay-on-delivery loop, with deadline cancel;
- 2 providers and 3 agents;
- the published round log;
- the CKB anchor;
- the dashboard with the proof panel;
- the congestion measurement and its replay;
- the judge kit;
- the README with the real-vs-simulated table and the honest limits.

**Should:**
- the reputation cell;
- the append-only type script;
- the Biscuit-scoped market control;
- a third provider;
- a chaos test suite (provider dies, hub restarts, agent offline).

**Could:**
- reserved lanes (4.4), if the owner wants them;
- the encrypted-answer mode (b′);
- a browser agent wallet with fiber-js.

**Won't (this round):**
- mainnet;
- stablecoins (CKB only);
- quality disputes;
- consumers;
- more than one market operator;
- mixing Fiber versions.

## 10. Decisions for the owner

1. **Target and dates.** No CKB hackathon is announced after 18 Dec (research/A). Proposal:
   - build in Jan–Feb 2027 and be demo-ready by **1 Mar 2027** for the next Nervos event;
   - a Spark micro-grant (up to $2,000) is the fallback, open now.
2. **"New projects only".** The current hackathon bars pre-existing projects. Proposal:
   - keep the repo local and private (we aren't pushing anyway);
   - ask the organisers whether a project built before the announcement may enter;
   - decide on Spark after their answer, since Spark could count as "pre-existing".
3. **Reserved lanes (4.4).** In or out? I lean **in as a "could"**, built only after the core works. It keeps the fast-payments story you asked for, without the mid-answer bumping flaw.
4. **Infrastructure spend.** These need your approval before I create anything:
   - one new cloud VM for the market and hub (about $10–20 a month);
   - Vast.ai GPU hours for provider B (about $0.50/h, during tests and the demo only);
   - about $5 of API credit for the active congestion probes.

   Handoff's AWS server is **not** used.
5. **Interviews.** Research D has a script and channels for 8–10 interviews. Who reaches out: you, or me drafting messages for you to send? When: after 18 Dec?

## 11. Kill or pivot criteria

- **Interviews:** if fewer than 2 of 5 agent developers can name a congestion incident from the last 30 days that cost them something (A1), or nobody has ever paid for priority (A2):
  - pivot the same engine to "a fast lane on any rate-limited API" (RPC nodes, data feeds);
  - or pivot to Fiber liquidity leases.

  The payment and auction code carries over to either.
- **Spike:** if hold-invoice lock latency through the hub has a p90 over 5 s, or 20 concurrent holds stall (research/C, E3/E4), switch to direct agent↔provider channels for the demo before building further.
