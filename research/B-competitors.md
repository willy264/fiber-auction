# B. Competitors and prior art: Fiber agent auction

Research date: 13 Dec 2026. Every claim has a source URL; the list is at the end. "UNVERIFIED" marks claims that come from secondary sources or that I could not check against a primary source. Pages that would not open are listed under "Pages I could not open". I did not fill those gaps from memory.

Our project, for reference: agents keep standing bids. A uniform-price auction runs every 10–30 s and sells **queue priority per request**. Each request is paid with a **Fiber hold invoice** that settles only when the answer arrives. The market is independent of providers and covers 2–3 of them. Every round's bids are published, and receipts and reputation go to CKB L1.

---

## 1. Comparison table

| Item | What it sells / how it prices | Pay-on-delivery? | Auction / bidding? | Real vs simulated | Activity |
|---|---|---|---|---|---|
| **FiberStream Pay** (ngominhtam1998/fiber-payflow) | Pay-per-prompt and pay-per-second. Fixed table: 0.5 CKB/prompt, 0.12 CKB/s | **No**. Pay the invoice, show the preimage, then get the answer | No | Fiber node is **simulated by default** ("Deterministic Simulator"). Optional passthrough to a live `fnn`. The AI is not a real LLM call | 4 commits; last 2026-12-11 |
| **FiberTap** (Sealkeeper/fibertap-ckb-l402) | L402 micro-tools. Fixed 0.02–0.05 CKB per call | **No**. Standard L402, pay first | No | Real `fnn` docker setup is available. Falls back to a `DEMO_SANDBOX_CHANNEL` / `OFFLINE_BROWSER_SANDBOX`. The tools are deterministic, not an LLM | 2 commits; last 2026-12-07 |
| **fiber-ai-meter** (xgbtxy) | 402 gateway plus MCP. Price = estimated tokens × static list price per 1M tokens for 12 models | **No**. Pay, then verify the preimage | No | "Pudge-Sim" mode when no node is set. LLM backend is a **"Metered Stub"** | 9 commits. Last human commit 2026-12-07; 5 later commits are `github-actions[bot]` snapshot refreshes |
| **PayPerSecond** (mohzaenuri) | Content paid per second (not AI) | No code | No | **Unmodified Vite/React template**. `App.tsx` has no Fiber code. README says "Scaffold stage" | 4 commits; last 2026-11-29 |
| **FiberMeter** (xianshishiyitouzhu-blip/fiber-meter) | L402 API marketplace. Fixed price per API (e.g. 0.25 / 0.35 CKB) | **Yes**. Hold invoice: `settle_invoice` on HTTP 200, `cancel_invoice` on 5xx | No | Sandbox Fiber node by default ("DUAL MODE") | **1 commit**; 2026-12-06 |
| **Meterline** (AdminNull0) | Pay per AI answer. Fixed price per resource | No. "only then calls the AI model" | No | Claims "Mocked or simulated: nothing". Two real FNN nodes on testnet | 5 commits; last 2026-12-12 |
| **Asklane** (VladimirRadev) | Paid AMA questions. **Queue sorted by held amount** | **Yes**. Hold invoice; settles if answered, cancelled if skipped | Priority by payment (no clearing price) | Real hold invoices on two testnet nodes. Fan wallets are a custodial demo | 4 commits; 2026-12-12 |
| **Infern** (truthixify) | AI inference marketplace over Fiber. Provider listing on CKB with a **fixed price**; router picks cheapest/fastest/balanced | **No in code**. Uses a "non-HODL" invoice; refunds overpayment with credit tokens | No | Public testnet prototype | 201 commits; **dormant since 2026-06-17** |
| **Architect Inference** (formerly Liquid Inference) | Live **per-request reverse auction** across providers. Winner paid at its posted rate. Buyer standing bids last 24h | **Custodial**. Price cap held on the account balance. Failure before output costs nothing; a provider error after output gets full credit | **Yes**. Providers compete per request; buyer standing bids | **Live in production**: 7,128,148 jobs, 866B input tokens (public endpoint, read 13 Dec 2026) | Launched 7–8 Oct 2026; renamed 17 Nov 2026 |
| **Inference Auctions** paper (arXiv 2609.40070) | Sells **fractional priority** within a batch, per request. VCG payments. Budget-pacing autobidder | Not discussed | Yes (VCG, not uniform-price) | Experiment: 1×H100, SGLang, synthetic values | Sep 2026 |
| **x402** (Linux Foundation / Coinbase) | Fixed price (`exact`), metered up to a cap (`upto`), channels (`batch-settlement`), **escrow (`auth-capture`)** | **Yes, by default**. The default `authorization` flow settles only after the resource succeeds. The reference middleware skips settlement when the response is >= 400 | No auction in the protocol | Production on Base and other chains | Active (pushed 2026-12-12) |
| **L402 / Aperture** (Lightning Labs) | Pay-then-access macaroon. Aperture supports dynamic/surge pricing and metered bundles | No. Pay first; MPP sessions refund unused deposit | Surge pricing set by the seller, no auction | Production | Active (pushed 2026-12-12) |
| **Lightning Pool** | Channel-lease auction. **Sealed-bid, uniform clearing price**, clears every block | n/a | Yes | Production (beta releases) | v0.7.3-beta on 2026-11-13; commits 2026-12-02 |
| **Vast.ai interruptible** | GPU rental. Highest bid gets priority on the machine; an outbid instance is stopped | n/a | Yes (per machine, not per request) | Production | — |
| **AWS Spot** | Bidding **dropped 28 Nov 2017**. Prices now adjust gradually; a max price is optional | n/a | No longer | — | — |
| **OpenRouter** | Cross-provider routing. `service_tier` priority/flex; `max_price` cap | No (prepaid credits) | No | Production | — |
| **OpenAI** | Priority, now called "Fast mode": fixed premium per token. Flex: batch rates, and a 429 costs nothing | Flex 429s are free | No | Production | Fast-mode rename 30 Jul 2026; Flex being wound down |
| **Anthropic** | Priority Tier: a capacity commitment, **no longer sold**. Service tiers are "legacy" | No | No | — | — |
| **Fireworks / Groq / Together** | Fireworks: `service_tier=priority` at a higher price, "less likely to be load shed". Groq: Performance tier (enterprise provisioned). Together: no priority tier found | No | No | Production | — |

---

## 2. Fiber hackathon AI gateways (the four named repos)

I cloned all four and read the code, not only the READMEs. Clones are in the scratchpad, not in the project.

### 2.1 FiberStream Pay (github.com/ngominhtam1998/fiber-payflow)
- **What it does:** an "HTTP-402 pay-as-you-go AI API and metered research gateway". It has per-prompt and per-second endpoints (`/api/meter/prompt`, `/api/meter/stream-tick`).
- **Pricing:** fixed constants in `src/paywall.mjs`. `prompt`: 0.0020 USDI / 0.5 CKB / 20 sats cWBTC. `stream_tick`: 0.0005 USDI/s or 0.12 CKB/s. Nothing dynamic.
- **Payment model:** a 402 challenge and an invoice. The client pays (`send_payment`), gets `payment_preimage`, and retries with `Authorization: Fiber <hash>:<preimage>`. It is **pay-first**. No `settle_invoice`, `cancel_invoice`, "hold" or "refund" appears anywhere in the code (grep).
- **Real vs simulated:** the README "Live vs. Simulated Transparency Matrix" lists CKB L1 telemetry, the HTTP-402 handshake, preimage checks and a Bech32m codec as real. The "Fiber Node (`fnn v0.11.0-rc2`) Channel Mesh, Hosted LSP & CCH Quotes" is "Dual Mode (Simulated Default / Optional Live `fnn`…)". The "AI" answers are canned research chunks, with no LLM call in `src/`.
- **Commits / activity:** 4 commits, created 2026-12-04, last 2026-12-11. There is also a Spark grant thread (talk.nervos.org/t/11430).
- **Missing compared with us:** auctions, priority, pay-on-delivery, multiple providers, real inference.

### 2.2 FiberTap (github.com/Sealkeeper/fibertap-ckb-l402)
- **What it does:** a pay-per-call "micro-tool and creator paywall studio" using L402 macaroons over Fiber.
- **Pricing:** fixed per tool in `server/src/tools.mjs`: `invoice_csv_auditor` 0.02 CKB, `sea_biz_translator` 0.02, `creator_prompt_guard` 0.03, `api_paywall_proxy` 0.05.
- **Payment model:** standard L402 (`Authorization: L402 <macaroon>:<preimage>`), so pay-first. There is no hold invoice.
- **Real vs simulated:** the README table says the `fnn v0.10.1` RPC client, HMAC macaroons and replay table are real. A docker-compose runs two real nodes. Without `fnn` it labels itself `DEMO_SANDBOX_CHANNEL` or `OFFLINE_BROWSER_SANDBOX`. The tools are deterministic; I found no LLM API call.
- **Commits / activity:** 2 commits, both on 2026-12-07.
- **Missing compared with us:** everything except the 402 framing.

### 2.3 fiber-ai-meter (github.com/xgbtxy/fiber-ai-meter)
- **What it does:** a "Pay-as-you-go AI API gateway & MCP server" with a 4-tool MCP server (`fiber_quote_llm_call`, `fiber_verify_receipt`, …).
- **Pricing:** a quote is input/output tokens × a **static** per-1M-token catalogue for 12 models (`src/models.mjs`, e.g. claude-sonnet-4 $3/$15), converted at a fixed `DEFAULT_CKB_USD_PRICE = 0.0065`. It is a lookup table, not a market. It also has per-call and per-session USD budget guardrails (403 `BUDGET_*_EXCEEDED`).
- **Payment model:** a 402 challenge, then pay, then verify `SHA-256(preimage)`, then release. Pay-first; no hold invoice.
- **Real vs simulated:** the README says "LLM Inference Backend | **Metered Stub**". The Fiber adapter is "Live + Pudge-Sim"; Pudge-Sim runs when `FIBER_RPC_URL` is unset.
- **Commits / activity:** 9 commits. Code was last touched 2026-12-07. The 2026-12-08 to 12-12 commits are by `github-actions[bot]` ("refresh CKB Pudge testnet snapshot").
- **Missing compared with us:** auctions, dynamic price, pay-on-delivery, real inference.

### 2.4 PayPerSecond (github.com/mohzaenuri/paypersecond)
- **What it does:** the README pitches "Content paid per second via Fiber Network micropayments". This is content, not AI.
- **State:** `src/App.tsx` is the stock Vite "Count is {count}" template, with zero mentions of Fiber. The README says "Scaffold stage (29 Nov 2026)". `@nervosnetwork/fiber-js` 0.10.1 is listed as a dependency only.
- **Commits / activity:** 4 commits, all on 2026-11-29.
- **Not a competitor** in its current state.

---

## 3. Wider Fiber hackathon field and the Claw & Order hackathon

### 3.1 How I searched
- I read the hackathon announcement (talk.nervos.org/t/11371). Dates are 4–18 Dec 2026, the pool is $20k, entries go through CKBoost, and mocked parts must be disclosed. The page links to no submission list.
- I ran GitHub repository searches (API, created after 2026-10-15/11-01) for: fiber + {AI, agent, LLM, inference, GPU, compute, auction, bid, surge, congestion, priority queue, hold invoice, escrow, 402, hackathon}.
- I searched talk.nervos.org with its search API for: "hold invoice", "inference", "auction fiber", "Show Me the Use Case", "AI agent fiber".
- I did not see the CKBoost submissions themselves, so the field may include private repos I could not find.

### 3.2 Findings
**No entry in the current Fiber hackathon runs an auction, bidding, or congestion/dynamic pricing for AI requests.** The repo searches for auction, bid, surge and congestion returned no Fiber entries for AI. Every AI gateway found uses a fixed price.

Hold-invoice pay-on-delivery **is** already common in the field:

| Entry | What it does | Relevance |
|---|---|---|
| **FiberMeter** (xianshishiyitouzhu-blip/fiber-meter) | "Pay-Per-Call & Pay-Per-Second L402 + **Hold-Invoice** API marketplace". `settle_invoice` on 200, `cancel_invoice` with "100% Shannon refund" on 5xx. Its audience includes "Autonomous AI Agent Frameworks" | **Closest prior art for pay-on-delivery for agent API calls on Fiber.** Sandbox node by default; 1 commit (2026-12-06); fixed prices |
| **Asklane** (VladimirRadev/asklane) | Paid AMA questions. "The payment is **held** in a Fiber channel with a hold invoice." "On the host page the queue is sorted by amount." Skipped questions are cancelled: "the fan's CKB never leaves the fan's channel" | **Prior art for a hold-invoice-backed, pay-for-priority queue on Fiber.** Pay-as-bid ordering for human Q&A, not AI, and no clearing price. Real testnet hold invoices |
| **AskVault** (ZhangHaozhi001) | Paid questions escrowed on hold invoices; refund at the deadline. Admits "the AskVault server holds the payment preimage" (platform escrow) | Hold-invoice escrow, human answers |
| **PagePay** (Rendevor-ling; Spark proposal talk.nervos.org/t/11403) | A hold invoice per printed page; "Jams, misprints and cancelled pages are never charged" | Per-unit pay-on-delivery pattern. The committee flagged that device status "cannot cryptographically prove that a page was actually delivered", the same trust issue we face with "answer delivered" |
| Others with hold invoices (not AI) | pa-mine (live-selling COD), patungan-fiber-demo (group pools), handoff (escrow for in-person trades) | The pattern is commoditised in this hackathon |
| **Meterline** (AdminNull0) | Real pay-per-AI-answer, fixed price, pay-first | Real Fiber AI gateway, no market |
| **Blitz** (Ritik200238) | AI pays humans for tasks over Fiber; "answer unlocks only when the payment lands" | Agent-pays-for-work; 100+ commits; pay-first |

### 3.3 Earlier Fiber/CKB prior art (outside this hackathon)
- **Infern** (talk.nervos.org/t/10408, github.com/truthixify/infern, Jun 2026) is the closest CKB prior art for a **multi-provider AI inference market on Fiber with CKB L1 state**:
  - Its stated design: "CKB holds the shared, trusted state (who serves what, at what price, with what reputation and stake). Fiber moves the money."
  - It has a router, liveness/honesty probes, slashing and an F402 (HTTP 402 over Fiber) scheme.
  - The post says that in "Atomic multi hop" the provider "is paid only on delivery". **The code does not do that.** `TODO.md` says `F402Server.mintChallenge` "mints a **non-HODL** Fiber invoice", and it "Replaces the prior L402-style 'consumer presents preimage' design — Fiber's payment RPCs do not expose the preimage to either party". Overpayment is returned as an HMAC "Credit token", not a cancelled HTLC.
  - Prices are fixed per listing (`maxPriceShannon` filter; selection by cheapest/fastest/balanced score). There is no auction and no priority.
  - 201 commits, last on 2026-06-17 (dormant).
- **AgentPay** (github.com/alefnt/AgentPay, Mar 2026) is an agent payment SDK on Fiber with an MCP tool set including `create_hold_invoice`, `settle_hold` and `cancel_hold`, and an "x402-facilitator" package with Fiber settlement. Example price: "1 CKB per request". 37 commits; last push 2026-03-21.
- **Fiber opportunity map** (talk.nervos.org/t/10665, Aug 2026, CKB community authors) puts "generic usage metering" and "receipt-based paid access" in **"Reuse now"**, meaning commodity. It says: "Ordinary one-way USDC API payments already have mature external options." It also says of hold invoices: "It does not solve who judges delivery."
- **Claw & Order: CKB AI Agent Hackathon** (Mar 11–25, 2026; 22 submissions; roundup talk.nervos.org/t/10154, results /t/10173):
  - **1-Tok** (3rd) is an RFQ → Bid → Award → Order marketplace for agent runtimes. Buyers post budgeted requests and providers submit proposals. It is a procurement auction for jobs, not per-request inference priority.
  - **NERVE** (2nd) is an agent marketplace with on-chain reputation; Fiber pays on job completion.
  - **PactAgent** (1st) does milestone escrow and refunds.
  - **Fiber402** is HTTP 402 over Fiber.
  - **CKB Alpha Agent** sells oracle analytics paid over Fiber.
  - None runs a recurring uniform-price auction for inference priority.

---

## 4. x402 and L402

### 4.1 x402 (x402-foundation/x402; docs.x402.org)
- **Flow:** the server answers `402` with `PAYMENT-REQUIRED`. The client retries with `PAYMENT-SIGNATURE`, and the server returns `PAYMENT-RESPONSE` (docs.x402.org/core-concepts/http-402).
- **Pay-on-success is the default.** Spec v2 §6.1 defines three flows:
  - `authorization` (default): "verify → resource → settle → respond … funds move only after it completes successfully."
  - `upfront`: settle → resource.
  - `escrow`: settle → resource → settle.
  - The reference Express middleware has tests named "skips settlement when handler returns >= 400" and "does not settle when the handler sets an error status only through writeHead".
- **`upto`:** "The buyer signs once for the maximum, and the server chooses a final amount that is less than or equal to that maximum." "Setting the amount to '0' means no charge for that request." The Fiber opportunity map notes that upto's examples include "LLM tokens, bandwidth, compute time, and dynamic queries".
- **`batch-settlement`:** a deposit into on-chain escrow plus "signed off-chain cumulative vouchers for each request". The route "price is still a per-request maximum". Idle channels can be refunded.
- **`auth-capture`** (spec in repo, `specs/schemes/auth-capture`) is a full hold lifecycle: `authorize`, `capture`, `void`, `refund`, `reclaim`. The listed use cases include "Metered work priced only once it completes: hold the ceiling, capture the actual cost". **Card-style hold-then-capture already exists in x402.**
- **`clearing`:** off-chain netting by an operator (Base runs the deployments), upfront flow.
- **Lightning binding:** `exact` on `lnbtc` is **upfront only**: "'upfront' is the only supported payment flow because a Lightning payment settles before its preimage is available." So x402 over Lightning **does not** use hold invoices.
- **Dynamic pricing:** the seller sets the price on each 402. There is no auction or market in the protocol.
- **What x402 misses compared with us:**
  - No market or auction.
  - Escrow on EVM needs on-chain transactions. Architect's docs note that an x402 per-call payment "costs at least $0.001, and it waits for the chain".
  - The Lightning binding is pay-first.

### 4.2 L402 / Aperture (Lightning Labs)
- **L402:** the server returns a token plus an invoice. The client pays, gets the preimage, and presents token + preimage. "The mere cryptographic validity of the Macaroon guarantees that the payer has obtained the preimage." Pay-first. The docs mention no refunds or hold invoices.
- **Dynamic pricing:** Aperture supports "pricing for API endpoints on the fly, including automatic tier upgrades, per-request pricing or **surge pricing**". Price comes from a gRPC price server (`pricesrpc`).
- **Metered LLM mode** (Aperture README): "a fixed price per request is the wrong unit for LLM inference … The payment happens once, up front, for a bundle … The accounting happens per request, after the fact." It also supports MPP sessions that hold "a deposit that many requests draw against, refunding whatever is left".
- **What L402 misses compared with us:** pay-on-delivery per request (it is prepaid), and any auction. Surge pricing is set by the seller, not discovered from bids.

---

## 5. Inference Auctions paper (arXiv 2609.40070)
Harris, Prasad, Trockman, Haghtalab, Jordan; submitted 30 Sep 2026. No code repo is linked from the abstract page.

- **Problem** (abstract): "When inference demand exceeds available compute capacity, model providers must decide which requests should be served first." And: "current priority pricing schemes compress these differences into coarse fixed-price service tiers."
- **Unit sold:** priority within a scheduling batch, per request. "a request scheduled ahead of an α-fraction of the batch receives priority α." "Each bid represents the user's reported value for moving a request from the back of the scheduling queue to the front."
- **Mechanism:**
  - **VCG** payments over a DFS (prefix-cache-preserving) schedule: "We instantiate the VCG mechanism with average-bid DFS schedules". Children are visited "in decreasing order of their average sub-tree bid".
  - Claimed properties: efficiency, IC, IR, no positive transfers.
  - Batches are exogenous: "We treat the formation of these batches as exogenous." "In practice, batches would be formed only during times of high traffic when requests start to queue."
  - Implemented "as a scheduling layer in front of an unmodified SGLang server", against an FCFS baseline.
- **Autobidder:** the user sets a budget B = Tγ. The bid is value × pacing factor 1/(1+μ), with μ updated by projected gradient ("The pacing factor decreases when spending exceeds the per-batch target"). Regret is O(√T) under i.i.d. values.
- **Results:**
  - 1× H100 80GB, 32B model, Q = 1024, synthetic values 1+Pareto(1.5).
  - Welfare "improves overall welfare by 12–18.6% under i.i.d. request valuations" and "up to 100% when valuations are non-i.i.d.". The metric is measured above a ½Σb baseline.
  - Sorting purely by bid hurts the cache: "bid-sort's TTFT is 2.4× dfs-bid's on chains and 12× on long trees".
  - The DFS restriction costs welfare: "within 19–22%" of bid-sort.
  - Autobidding loses about 10% welfare. "Every number reported is a mean of three trials."
- **Payment assumptions:** **none.** The paper does not discuss when payment is collected, currency, failed or cancelled requests, refunds, trust in the provider/scheduler, or shill bidding. It says only that "these payments maximize the model provider's revenue among all IC and IR mechanisms". It rejects an eviction scheme because it "would incur outward payments made by the system to the users".
- **Future work** (quoted): "joint orchestration of auctions, request routing, and cache management across multiple inference workers", "richer latency preferences", and "collusion-proof inference auction design".
- **What it misses compared with us:** a payment rail, settlement on delivery, multiple providers, auditability against the operator, and on-chain receipts.
- **What it does better than us:**
  - It uses VCG and is truthful. **A uniform-price multi-unit auction is not truthful when agents want several units.** Plan for this; see the claims list.
  - It handles KV-cache locality. A naive priority order can wreck prefix caching (TTFT up to 12× worse).

---

## 6. Liquid Inference, now Architect Inference (the closest competitor)

Sources: Architect press release; inference.ai.exchange; liquidinference.ai docs (`llms-full.txt`, `x402.md`, `receipts.md`, `fees.md`); public market endpoints. The marktechpost article returned **HTTP 403** and FOW is paywalled, so I used the primary sources instead.

- **Identity:** Architect Financial Technologies launched it 7–8 Oct 2026. "Liquid Inference changed its name to Architect Inference on 17 November 2026." The API is `router.inference.ai.exchange`. Architect also runs an "AI Exchange" with compute forwards, swaps and options (secondary sources). Architect "classifies the service as neither a financial, investment nor digital-asset product" (search summary of press coverage, UNVERIFIED wording).
- **Mechanism:**
  - Providers post standing offers: "Providers post a price per token for every model they serve."
  - Per request, the exchange filters offers by the buyer's rules (cap, TTFT, throughput, region, zero-retention, allow-lists). It then ranks by **cost = estimated charge + predicted wait × wait value**, with a default wait value of 200 nano-USD/ms ("$0.72 for each hour").
  - "A job pays the rates of the offer that won it". This is pay-as-ask from the winning provider, not a clearing price.
  - The auction is per request and continuous, not a periodic batch.
- **Buyer bids:**
  - "Standing bids: for work that can wait. Name your price and wait for a provider to fill it. Bid below the best ask, and the job runs when a provider accepts your price … Bids stand for 24h."
  - **Agents can already leave standing bids for inference.**
  - The bids are for a **lower price on deferrable work**, not for priority in a congested queue.
- **Priority:** no queue-position or priority product. Reservations ("Requests use the spend first, then the market") are the only precedence.
- **Pay-on-delivery** (custodial, but real):
  - "Before the first token, the exchange holds the price cap. After the job, it charges the real cost and returns the rest."
  - Receipt outcomes: `failed_before_output` → "None. The hold is released". `provider_error_after_output` → "A full credit. The provider earns nothing". `cancelled_after_output` → "None". `partial_output` → "The input and relayed tokens, as a lower bound".
  - But a missed deadline still pays: "If the provider misses a deadline, the receipt shows `missed`. You still pay for the job."
- **Payment rails:**
  - Card ($5–$5,000) and USDC on Base ($5–$500) top-ups to a custodial balance.
  - **x402 per call** (USDC on Base, scheme `exact`, x402 v2) and MPP. "The payment settles before the call runs. What the call does not use stays as credit in the workspace of paid calls of your wallet." This includes the cases where "the provider fails before the answer is complete".
  - So x402 failures become **custodial credit, not a refund to the wallet**. No streaming over x402; max 8,192 output tokens.
- **Fees:** "5% of the provider's charge" (the glossary contradicts this with a per-token floor). Monthly plans discount the fee.
- **Transparency:**
  - Public, keyless endpoints list anonymised offers, per-model price ranges, depth, a reference price (hourly median across independent suppliers) and lifetime totals.
  - The live feed naming providers needs an API key.
  - Providers "see your own offers, awards and settlements, never competitors' bids". Auction breakdowns are withheld when there are fewer than 20 auctions.
  - Receipts are immutable after settlement but held by the exchange. They are not described as signed, on-chain or public.
- **Who it serves:** buyers using OpenAI/Anthropic-compatible clients (Claude Code, Cursor, Codex and about 40 integrations in the docs), plus agents via the `arc` CLI, MCP and x402. Providers apply, register deployments and are measured before listing. "reID" checks that a deployment serves the model it names.
- **Traction** (public endpoints, read 13 Dec 2026):
  - `/v1/exchange/lifetime` = `{"jobs":7128148,"tokens_in":865760087556,"tokens_out":6071235698}`.
  - `/v1/exchange/markets`: 903 markets, of which only **13 are flagged `liquid`**, 33 have ≥2 independent providers, and the top one has 12.
- **What it misses compared with us:**
  1. It **does not sell queue priority** inside a congested provider. It picks *which* provider, by price plus wait.
  2. Settlement is **custodial**: you trust Architect's ledger, and failed x402 calls become credit, not money returned. There is no cryptographic tie between payment and delivery.
  3. **Buyer bids are not public** and receipts are not independently verifiable. You trust the exchange's matching.
  4. It has no uniform clearing price per round.
  5. It is not on CKB or Fiber, and USDC on Base x402 pays at least $0.001 per call and waits for the chain.
- **What it does that we must not claim as new:** a live inference auction, standing buyer bids, multi-provider coverage, price caps, "fail before output = free", public price history and order book, and agent-native x402 payment.

---

## 7. Compute markets and paid priority tiers

### 7.1 Vast.ai interruptible
"You set a bid price." Interruptible is "Low Priority"; on-demand and reserved are "High Priority". An instance "Can be stopped by higher bids … (killing running processes)" and "may wait long to resume". The unit is a machine rental, not a request. Other docs pages say paused rather than stopped, so the docs disagree (search summary).

### 7.2 AWS Spot
**Verified: bidding was dropped on 28 Nov 2017.** "You now have the option to request Spot instances without a bid price." Prices are "low, predictable prices that adjust gradually based on long-term trends in supply and demand". Existing bid-submitting applications keep working, and a max price is still optional. Academic and trade coverage calls the result "dynamically changing retail pricing" (DCD; search summary).

### 7.3 Lightning Pool
"non-custodial auction for liquidity where bids are kept private and trades clear periodically". It is "Sealed-bid", has a "Uniform clearing price — All participants in a batch clear at the same price", and clears every block. It is still maintained: v0.7.3-beta was released 2026-11-13, with commits on 2026-12-02. The lightning.engineering page still says "mainnet alpha". I found no current volume figures (UNVERIFIED activity level).
- **Relevance:** it is the canonical uniform-price batch auction over channel infrastructure. Pool chose **sealed** bids; we propose **published** bids, which is a deliberate design difference we should defend.

### 7.4 OpenRouter
- Default routing scores providers on "effective price, throughput, time to first token, rate limits, reliability, and tool-call quality", weighted at random among the leaders. `sort` can be price, throughput or latency.
- `max_price` "will prevent your request from running if the price is not available".
- **Service tiers across providers:** `flex` ("lower price and lower processing priority"), `priority`/`fast` ("Priority processing; higher price") and `ultrafast`. It "falls back to default endpoints if no priority endpoint succeeds". It notes Anthropic deprecated its priority tier.
- **Limits:** no platform cap on paid models. There is an "in-flight spending budget" based on balance, and "Making additional accounts or API keys will not affect your rate limits".
- **Takeaway:** cross-provider paid priority already exists, as a fixed-price tier passthrough.

### 7.5 OpenAI
- Priority processing was renamed **Fast mode** on 30 Jul 2026. It is billed at "a premium relative to Standard processing rates" and chosen per request with `service_tier`.
- Under fast ramps, "some requests may be downgraded to Standard processing", meaning priority is not guaranteed.
- **Flex:** Batch-API rates. A 429 means no capacity, and "You will not be charged when this occurs". Flex is being wound down.

### 7.6 Anthropic
"Service tiers are legacy." "Priority Tier capacity commitments are no longer available for purchase." It was a commitment in tokens per minute over 1–12 months.

### 7.7 Fireworks
`service_tier: "priority"` is "prioritized above Standard traffic and is less likely to be load shed (503 server overloaded)", at a higher price. Third-party figures put the premium at about 25–58% depending on the model (UNVERIFIED).

### 7.8 Groq
The Performance tier gives "prioritized capacity for low, consistent latency" with SLAs. It is enterprise-only provisioned throughput ("Reach out to inquire about pricing"). `flex` gives 10× rate limits at the on-demand price, best effort (search summary).

### 7.9 Together
`docs.together.ai/docs/priority-tier` returned 404, and search found no priority tier. It offers dynamic rate limits, batch at up to 50% off, and provisioned throughput via sales (search summary, UNVERIFIED).

**Common pattern (the paper's point):** every provider sells priority at a **fixed premium or commitment**. None discovers a price from bids. This is the clearest opening, but it is also direct competition: an agent that wants priority can just pay OpenAI Fast or Fireworks priority today.

---

## 8. Decentralised inference markets (brief)

- **Akash:** a reverse auction. The tenant posts an order, providers bid, and "a winning bid for the order is chosen, and a lease is created". Leases are priced per block and paid from escrow, with unused escrow returned. The unit is a compute lease, not a request. The official docs page returned 404 to my fetch, so this comes from a search summary of akash.network docs (UNVERIFIED wording).
- **Morpheus:** providers post bids (price, capacity, session length). A consumer picks one and opens a session by committing MOR. Settlement is on-chain at session end (search summary of secondary sources, UNVERIFIED). Bids are per session, not per request priority.
- **Bittensor (Chutes SN64, Targon SN4):** Chutes bills per token at per-model rates or per GPU-second for private deployments (secondary sources, UNVERIFIED). Miner incentives are set by subnet validators, not per-request buyer bidding. I found nothing on Targon pricing.
- **Hyperbolic:** suppliers set their own GPU prices under caps, with a 10% platform fee. Its blog says an order book is planned, not live (search summary, UNVERIFIED).
- **io.net:** fixed published GPU-hour rates per a Nov 2026 comparison (UNVERIFIED). No bidding found.
- **Nosana:** "flexible"/custom pricing; I found no queue or bid detail (UNVERIFIED).
- **Ritual:** the **Resonance** fee mechanism (arXiv 2411.11789). Brokers propose matchings of transactions to heterogeneous nodes, and the highest-surplus budget-balanced proposal wins. It is an auction-like mechanism for on-chain compute inclusion, not off-chain LLM priority.

None of these sells per-request priority with pay-on-delivery.

---

## 9. What everyone misses

The gap is **narrower than "nobody auctions inference"**. Architect runs live inference auctions with standing bids and custodial no-charge-on-failure. The Inference Auctions paper already auctions per-request priority. The Fiber hackathon already has hold-invoice pay-on-delivery (FiberMeter) and a hold-invoice priority queue (Asklane). What is not combined anywhere I could find:

1. **A price for priority discovered from bids, across providers, when capacity is congested.**
   - Commercial priority is a fixed premium or commitment (OpenAI Fast, Fireworks, Groq, OpenRouter tiers).
   - Architect auctions *which provider* serves you, at the provider's posted ask. It does not auction *queue position* when everyone is busy.
   - The paper auctions queue position inside **one** SGLang worker run by the provider, and leaves multi-worker routing to future work.
2. **Settlement tied cryptographically to delivery, without custody, and with no per-call chain cost.**
   - Architect's "no charge on failure" is a ledger promise inside a custodial balance. Its x402 path turns failures into credit, not returned funds.
   - x402 `authorization` and `auth-capture` give pay-on-success, but on EVM with chain transactions and a facilitator.
   - x402 over Lightning and L402 are pay-first.
   - Infern, the one Fiber inference market, abandoned hold invoices for non-HODL invoices plus credit tokens.
   - A Fiber hold invoice per request gives "unfinished = never left your channel" (Asklane's wording) at channel speed.
3. **An auction the provider cannot rig, because bids are public.**
   - Lightning Pool is sealed-bid.
   - Architect hides bids from providers and does not publish buyer bids.
   - The paper assumes a trusted provider-run mechanism and defers collusion.
   - Publishing every round's bids and clearing computation, with L1 receipts, is the distinctive trust story.
4. **Payment-aware auction design.** The paper is silent on payment. We tie the auction outcome to an HTLC that only settles on delivery.

**Weak spots that make the gap smaller than it looks:**
- **Who enforces the priority?** A market "independent of providers" sells queue position, but the provider's scheduler serves it. Without provider integration, or a measurable SLA such as TTFT tied to settlement, a provider can take the priority payment and serve in FIFO order. Hold invoices prove *delivery*, not *priority*. The PagePay review made the same point: device status "cannot cryptographically prove" delivery.
- **"Delivered" is judged by someone.** The hold-invoice preimage holder decides settle or cancel. If the market or the agent holds it, the provider bears the risk of the agent cancelling after receiving the answer. Asklane and AskVault have the same trust split; AskVault says plainly that the platform holds the preimage.
- **Uniform-price is not truthful** for agents with multi-unit demand (demand reduction). The paper chose VCG for this reason. Publishing bids also makes collusion and signalling easier.
- **Cache effects:** reordering by bid can raise TTFT up to 12× (paper). The priority market may destroy the latency it sells unless it respects prefix-cache locality.
- **Liquidity and scale:** 2–3 providers on Fiber testnet compare with Architect's 7.1M jobs. Even Architect has only 13 "liquid" markets out of 903. Fiber liquidity is the bottleneck that the Fiber opportunity map calls out ("no shared public LSP"; USDI being withdrawn).
- **Do agents need an auction?** Fixed-premium priority from OpenAI, Fireworks and OpenRouter is one parameter away. Our value has to be cheaper-on-average priority under congestion, provider-neutral settlement, or verifiability. It is not "priority exists".

---

## 10. Claims we must NOT make

| Do not claim | Because |
|---|---|
| "First auction / real-time market for LLM inference" | Architect (Liquid) Inference has been live since Oct 2026; the Inference Auctions paper is from Sep 2026 |
| "First market where AI agents can place standing bids for inference" | Architect: "Standing bids … Bids stand for 24h"; agent-native via x402, MCP and `arc` |
| "First to auction per-request queue priority" | The Inference Auctions paper sells exactly per-request fractional priority, with an autobidder |
| "Failed or unfinished requests cost nothing, unlike everyone else" | Architect (`failed_before_output` free; `provider_error_after_output` full credit), OpenAI Flex 429s, and the x402 default flow / middleware (no settlement on >= 400) all do this. We may say "non-custodially, enforced by the HTLC" |
| "First pay-on-delivery / hold-invoice gateway for AI or API calls on Fiber" | FiberMeter (settle on 200, cancel on 5xx), AgentPay (`create_hold_invoice` / `settle_hold`, Mar 2026) |
| "First hold-invoice priority queue on Fiber" | Asklane: hold invoices plus "queue is sorted by amount" (human Q&A, but the same primitive) |
| "First AI inference marketplace on Fiber with CKB registry / reputation" | Infern (Jun 2026): CKB listing/stake/reputation cells, router, F402 |
| "First multi-provider / cross-provider routing for inference" | OpenRouter, Architect |
| "Paid priority doesn't exist / providers only offer FIFO" | OpenAI Fast mode, Fireworks priority, Groq Performance, OpenRouter `service_tier`; Anthropic had Priority Tier |
| "Price caps / never pay more than your bid are new" | Architect price cap, x402 `upto`, OpenRouter `max_price` |
| "Transparent order book is new" | Architect publishes anonymised offers, price history and reference prices without a key. Our narrower claim: *buyer bids and clearing computation published per round and verifiable* |
| "Uniform-price clearing makes truthful bidding optimal" | False with multi-unit demand. The paper uses VCG precisely for IC |
| "First uniform-price batch auction over payment channels" | Lightning Pool (sealed-bid, uniform clearing price, still released Nov 2026) |
| "Like AWS spot bidding" (as a current example) | AWS dropped bid-based Spot pricing on 28 Nov 2017; Vast.ai interruptible is the live bid-for-GPU example |
| "Fiber hackathon AI gateways are real inference" (when comparing) | FiberStream Pay, FiberTap and fiber-ai-meter use a simulator, sandbox or stub by default. Say "fixed-price, pay-first, mostly simulated" and cite their own matrices |
| "Hold invoices prove the answer was good / correct" | They prove only that someone holding the preimage chose to settle. Delivery judgment is an application problem (opportunity map; PagePay review) |

Claims that appear safe given what I found (re-check before the deadline, since the hackathon is still open):
- "No entry in the Show Me the Use Case Fiber hackathon (as of 13 Dec 2026, public GitHub plus Nervos Talk) runs an auction or dynamic pricing for AI requests."
- "As far as we found, no market combines bid-discovered priority pricing, non-custodial per-request settlement on delivery, and published bids."

---

## 11. Pages I could not open
- marktechpost.com/2026/10/08/architect-launches-liquid-inference-… returned **HTTP 403**. I used Architect's own press release and docs instead.
- fow.com Liquid Inference article: **paywalled teaser only**.
- docs.vast.ai/instances/choosing/rental-types: **404**. I used docs.vast.ai/guides/reference/faq/rental-types.md instead.
- docs.together.ai/docs/priority-tier: **404**.
- akash.network/docs/getting-started/intro-to-akash/bids-and-leases/ (with trailing slash): **404**. The Akash details come from a search summary.
- AWS Compute Blog "new-amazon-ec2-spot-pricing": the body did not render. I used the AWS What's New post instead.
- arxiv.org/html/2609.40070: the first 100k of 135k characters were read. The final 35k (appendix) were not read.
- CKBoost submission list: not publicly browsable from what I found, so the hackathon field may include private repos.

---

## 12. Sources

**Fiber hackathon repos (cloned and read)**
- https://github.com/ngominhtam1998/fiber-payflow (README; `src/paywall.mjs`; `ckboost_submit_copy.md`)
- https://github.com/Sealkeeper/fibertap-ckb-l402 (README; `server/src/tools.mjs`, `l402.mjs`)
- https://github.com/xgbtxy/fiber-ai-meter (README; `src/models.mjs`, `meter-gateway.mjs`, `fiber-rpc.mjs`)
- https://github.com/mohzaenuri/paypersecond (README; `src/App.tsx`)
- https://github.com/xianshishiyitouzhu-blip/fiber-meter (README; `src/fiber/client.mjs`, `src/marketplace/gateway.mjs`, `catalog.mjs`)
- https://github.com/AdminNull0/meterline
- https://github.com/VladimirRadev/asklane
- https://github.com/ZhangHaozhi001/askvault-fiber
- https://github.com/Ritik200238/blitz
- https://github.com/truthixify/infern (`TODO.md`, `packages/core/src/fiber/client.ts`)
- https://github.com/alefnt/AgentPay
- https://github.com/Keith-CY/1-tok
- https://github.com/LusoCryptoLabs/cellula-checkout

**Nervos Talk**
- https://talk.nervos.org/t/show-me-the-use-case-fiber-network-product-hackathon-announcement/11371
- https://talk.nervos.org/t/introducing-infern-serve-an-ai-model-from-your-own-machine-and-get-paid-per-request-over-fiber/10408
- https://talk.nervos.org/t/10665 (AI, machine payments, and Fiber in 2026: an opportunity map)
- https://talk.nervos.org/t/11403 (PagePay Spark proposal and committee review)
- https://talk.nervos.org/t/11430 (FiberStream Pay Spark thread, title only)
- https://talk.nervos.org/t/claw-order-hackathon-roundup/10154
- https://talk.nervos.org/t/claw-order-ckb-ai-agent-hackathon-results/10173
- https://github.com/truthixify/vellum/issues/84 (CKBoost campaign reference)

**Inference Auctions**
- https://arxiv.org/abs/2609.40070
- https://arxiv.org/html/2609.40070

**Architect / Liquid Inference**
- https://architect.co/insights/press/architect-launches-liquid-inference/
- https://inference.ai.exchange
- https://liquidinference.ai/llms-full.txt (sections: Liquid Inference is now Architect Inference; Price and wait; Market data; Billing and funds; Glossary; Provider docs)
- https://liquidinference.ai/docs/x402.md
- https://liquidinference.ai/docs/receipts.md
- https://liquidinference.ai/docs/fees.md
- https://router.inference.ai.exchange/v1/exchange/lifetime and https://router.inference.ai.exchange/v1/exchange/markets (read 13 Dec 2026)
- https://www.fow.com/insights/architect-launches-live-auction-platform-for-llm-inference-trading (paywalled)
- https://www.marktechpost.com/2026/10/08/architect-launches-liquid-inference-a-real-time-auction-for-llm-inference/ (403)

**x402 / L402**
- https://github.com/x402-foundation/x402 (`specs/x402-specification-v2.md` §6.1; `specs/schemes/auth-capture`, `clearing`, `exact/scheme_exact_lnbtc.md`; `typescript/packages/http/express/src/index.test.ts`)
- https://docs.x402.org/schemes/upto
- https://docs.x402.org/schemes/batch-settlement
- https://docs.x402.org/core-concepts/http-402
- https://docs.lightning.engineering/the-lightning-network/l402
- https://github.com/lightninglabs/aperture (README: MPP sessions, metered pricing)

**Compute markets and priority tiers**
- https://docs.vast.ai/guides/reference/faq/rental-types.md
- https://aws.amazon.com/about-aws/whats-new/2017/11/amazon-ec2-spot-introduces-new-pricing-model-and-the-ability-to-launch-new-spot-instances-via-runinstances-api
- https://www.datacenterdynamics.com/en/analysis/amazons-spotty-pricing/ (via search summary)
- https://github.com/lightninglabs/pool (README; releases)
- https://lightning.engineering/pool/
- https://openrouter.ai/docs/features/provider-routing
- https://openrouter.ai/docs/guides/features/service-tiers
- https://openrouter.ai/docs/api-reference/limits
- https://openai.com/api-priority-processing/
- https://developers.openai.com/api/docs/guides/flex-processing
- https://platform.claude.com/docs/en/api/service-tiers
- https://docs.fireworks.ai/serverless/priority-and-fast.md
- https://docs.fireworks.ai/serverless/pricing.md (via search summary)
- https://console.groq.com/docs/performance-tier
- https://console.groq.com/docs/flex-processing (via search summary)
- https://docs.together.ai/docs/priority-tier (404)

**Decentralised markets (mostly search summaries, UNVERIFIED)**
- https://akash.network/docs/getting-started/intro-to-akash/bids-and-leases
- https://ownyourmind.pages.dev/use/morpheus-lumerin-node-setup/ and https://raw.githubusercontent.com/MorpheusAIs/MRC/main/MRC64.md
- https://apis.io/plans/chutes/chutes-plans-pricing/
- https://docs.hyperbolic.xyz/docs/gpu-marketplace-pricing and https://www.hyperbolic.xyz/blog/gpu-marketplace-landscape
- https://hackernoon.com/comparing-gpu-marketplaces-by-price-availability-and-hidden-costs (io.net figures)
- https://arxiv.org/abs/2411.11789 and https://ritual.net/blog/resonance-pt1 (Ritual Resonance)
