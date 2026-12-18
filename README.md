# Fiber agent auction

When AI inference is congested, agents bid for a place near the front of the queue. Each request is paid with a
**Fiber hold invoice that settles only when the answer arrives**. If the provider fails, the invoice is cancelled
and the agent's money never leaves its channel. Every round's bids are published in a signed log, and the log is
anchored on CKB.

Status: working prototype on **CKB testnet** (Fiber v0.10.1). Testnet CKB only, no real money.


**Demo video:** https://vimeo.com/1256613101

## What happens to one request

```
 agent (own Fiber node + SDK)          market (auction + hub node)            provider (Fiber node + model server)
 ───────────────────────────           ───────────────────────────            ───────────────────────────────────
 POST /v1/requests {bid, max_tokens} ─▶ queue ─ slot free? ─ yes: dispatch at base price
                                        no: clear a round every 10 s
                                        (top k bids win, all pay the highest losing bid)
                                        makes secret K, gives provider only H=sha256(K) ─▶ hold invoice for H
 checks invoice on its own node,
 pays within its caps  ──── HTLC via hub ─────────────────────────────────────────────▶ invoice "Received" (money locked)
                                        sends the request ───────────────────────────▶ model answers
                                        delivered?  yes: settle with K ──────────────▶ provider paid
 receives answer + K (receipt);  ◀──────                no: cancel_invoice ──────────▶ agent refunded in full, zero fee
 checks sha256(K) == H
                                        round record → signed, hash-chained log → Merkle root on CKB every 10 min
```

Why the **market** holds K: if the agent held it, it could take the answer and never pay. If the provider held it,
it could settle without delivering. With the market holding it, neither side can cheat the other. K never enters
the market's own Fiber node, which only forwards payments and never holds funds.

## What's real and what's simulated

| Part | Status |
|---|---|
| Fiber nodes, channels, hold invoices, settle and cancel | **Real**: 6 testnet nodes on v0.10.1 (hub, 2 providers, 3 agents) |
| The market's access to provider nodes | **Real**: Biscuit-authenticated RPC, scoped to invoices, with an expiry |
| Inference | **Real**: llama.cpp (CPU) serving Qwen2.5-0.5B-Instruct. Small model, real answers |
| Scarcity | **Real**: a provider's slots are its model server's actual parallel slots (`-np`), 1 and 2 |
| Load | **Replayed**: the 3 demo agents send requests at rates that follow a congestion curve from `src/monitor` (OpenRouter endpoint uptime + the Claude status page). The curve is labelled "measured", or "fallback" when it is built from the providers' published peak windows |
| Agents, providers | **Ours**: demo scripts on their own nodes. No outside developer or host yet |
| CKB anchors and provider stats | **Real**, testnet cells, verifiable with `scripts/verify-anchors.mjs` |
| Append-only rule for the anchors | **Real, on-chain**: a Rust type script (`contracts/anchor-type`, 8 KB) deployed on testnet. CKB itself rejects a fork, a gap, a rewrite, lowered provider stats or deletion, even when the market's own key signs the transaction |

## Measured on testnet (17 Dec 2026)

Details in [spike/RESULTS.md](spike/RESULTS.md); raw output in `spike/results/`.

- **Locking a payment through the hub**: p50 135 ms, p90 144 ms (50 in a row). With 100 at once, all were locked within 4.3 s.
- **Release after delivery** (settle → the payer sees Success with K): p90 125 ms. **Refund** (cancel → payer sees Failed): 124 ms, restored to the shannon.
- **A real paid request end to end**: Won → Locked → Serving → Delivered → Settled in 1.26 s, for 0.0205 CKB + 0.00002 CKB routing fee.
- **Chaos, live** (`scripts/chaos.mjs`): the provider crashes after the money is locked, returns an empty answer or hangs, the
  winner never pays, or the market restarts mid-answer. 5/5 pass: in every case the agent's balance on its own node
  is back to the shannon, or the slot is freed.
- **Anchor rules on-chain** (`scripts/anchor-type-check.mjs`): genesis and append accepted. Skipping a sequence number, lowering a provider's delivered count, destroying the chain and forging a second genesis were each rejected by CKB, with the script's own error codes (7, 11, 13, 15).
- **Load replay (Gate 2), one hour, 1,014 requests through calm and peak**: no request left open, no payment left held, and every agent's and provider's Fiber balance moved by exactly what the market recorded, to the shannon. At peak the average priority price was 0.0123 CKB per request against 0.0006 CKB when calm. The zero-bid background agent waited, and 30 of its requests expired at peak.

## Market and business model

The market is for autonomous agents that can trade latency against money. An urgent task can bid for a scarce model slot while a background task waits. The bid is only charged when the provider returns an answer, and a failed request releases the hold in full.

The demand signal is real but bursty. Datadog's 2026 telemetry found that 5% of LLM call spans returned an error in February, with 60% of those errors caused by rate limits. Providers already price around the same problem: OpenAI Fast mode is about 2x Standard, Gemini Priority is 75–100% more, and Anthropic fast mode has reached 6x standard pricing. DeepSeek publishes weekday peak windows at 2x its off-peak rate. These are useful reference points, while the prototype discovers a per-request priority price from live bids instead of applying a fixed premium. Sources and caveats are in [the congestion evidence](research/E-congestion-evidence.md).

The first customers are developers running agents with a mix of urgent and deferrable work. The supply side is small GPU hosts and inference operators that want demand during peaks without taking card chargebacks. The market operator runs the auction and a Fiber hub, while providers keep their own nodes and funds.

Revenue in this prototype comes from the hub's normal Fiber routing fee. A settled request pays the provider its base price plus the clearing price, and the hub earns the routing fee for forwarding the hold payment. There is no custodial balance and no extra platform fee in the demo. The live end-to-end measurement was 0.00002 CKB of routing fee on a 0.0205 CKB request. A production deployment could add a published market fee after validating that the auction still saves buyers money during peaks.

The model has clear limits. It needs enough independent providers for a real supply market, demand that is actually sensitive to delay, and agents that keep a hard spending cap. The prototype does not promise answer quality, and priority applies only to the slots a provider exposes to the market. See [the honest limits](#honest-limits) before treating the demo as a service-level guarantee.

## Honest limits

- **The market is trusted to judge "delivered".** It cannot steal: K never touches its node and it holds no funds.
  But it could wrongly cancel, which hurts the provider, or wrongly settle, which hurts the agent. The mitigations
  are the public signed log, the CKB anchors, and receipts the agent checks itself. A mode where K also encrypts the
  answer, which would take the market out of the delivery path, is not built.
- **"Delivered" means non-empty and on time, not correct.** Quality disputes are out of scope.
- **Priority is enforced only on the slots a provider gives the market.** We can't see a provider's other traffic.
  The market measures time to first token per request and publishes it.
- **The uniform price is truthful only when each agent wants one request at a time.** An agent with many queued
  requests can gain by shading its bids. Published bids make that visible but don't prevent it.
- **Rounds are 10 s.** Payments lock in ~0.15 s, but a round also needs the pay window and dispatch, so this is not a
  per-second market.
- **At most 125 pending payments per channel direction** (Fiber's cap). The market keeps far fewer in flight: one per
  busy slot plus those in the pay window.
- **The market controls provider invoices through the provider node's RPC**, using a Biscuit token the provider
  mints (`node scripts/nodes.mjs biscuit`). It allows exactly create, read, settle and cancel invoices, and it expires.
  On the live provider nodes it is refused for payments, channels, peers and node info. So the market can decide an
  invoice's fate but cannot move the provider's money. The token expires (90 days by default) and must be re-minted
  before then.
- **All on one PC.** If the PC sleeps, nodes lose their peers (fix: `node scripts/nodes.mjs connect`).

## Run it

Needs Node ≥ 22.13 (developed on Node 25, Windows 11). Everything lives in `.data/` (git-ignored).

```bash
npm install
npm test                                  # 45 unit + integration tests, no network

# Fiber nodes (testnet): download, configure, fund from the faucet, open channels
node scripts/nodes.mjs install
node scripts/nodes.mjs start
node scripts/nodes.mjs fund               # 10,000 test CKB per node from the Nervos faucet
node scripts/nodes.mjs topology           # hub <-> providers (public), agents -> hub (private); slow, on-chain
node scripts/nodes.mjs status

# model servers, provider adapters and the market (needs llama.cpp + the GGUF model in .data/, see HANDOFF.md)
node scripts/demo.mjs start
open http://127.0.0.1:8400/               # dashboard; http://127.0.0.1:8400/?demo=1 shows sample data, no nodes needed

# use it
node src/agent/cli.mjs agent1 ask "What is a payment channel?" --bid 0.05 --tokens 48
node scripts/replay.mjs --minutes 20 --start "Tue 10:00"   # load replay through a peak
node scripts/chaos.mjs                    # refund tests
node scripts/verify-anchors.mjs           # check the log against the CKB anchors
```

**On a small shared server** (the live demo runs on one: 2 vCPUs, no public ports): start the model servers with `FAA_LLAMA_THREADS=1 node scripts/demo.mjs start`, and reach the dashboard through an SSH tunnel: `ssh -N -L 8400:127.0.0.1:8400 <user>@<server>`, then open http://127.0.0.1:8400/.

**Recovering:**
- After a sleep or reboot: `nodes.mjs start`, `nodes.mjs connect`, `demo.mjs start`.
- "PathFind error: no path found" while every channel is ChannelReady means a peer is offline. Run `nodes.mjs connect`.
- A request stuck after a market crash: the market reconciles every open request against the provider's invoice when it starts.

## Repo map

| Path | What |
|---|---|
| `src/market/` | Auction (`auction.mjs`), the request state machine (`engine.mjs`), signed log (`log.mjs`), HTTP API + SSE (`server.mjs`) |
| `src/agent/` | Agent SDK (own-node invoice check, caps, receipt check, budget-pacing autobidder) and CLI |
| `src/provider/` | Adapter in front of llama.cpp: measures TTFT, fault switch for chaos tests |
| `src/fiber/` | fnn JSON-RPC client; an in-memory fake for tests |
| `src/anchor/` | Merkle anchors on CKB (cell chain, format FAA1) and the verifier |
| `contracts/anchor-type/` | The type script that makes the anchor chain append-only on-chain (Rust; `cargo test --lib` for the rules) |
| `src/monitor/` | Congestion monitor → hour-of-week profile |
| `dashboard/` | Live dashboard: price chart, providers, requests, a proof panel read from the Fiber nodes, rounds, anchors |
| `scripts/` | Node management, spike, demo services, replay, chaos, anchor tools |
| `docs/`, `research/` | PRD, build plan, research behind them |
| `HANDOFF.md` | Current state and next steps, for whoever picks this up |
