# CKBoost submission: draft answers

Draft for the "Share your project details" quest. **Edit before submitting.** The organisers say unedited AI text scores badly, and some facts only you know. Anything in `[square brackets]` is yours to fill in or delete. Figures are sourced (links in each answer) or come from our own test logs in `spike/RESULTS.md`.

---

## 1. Team update

We are a team of two.

- **U-Iriamuzu** ([your Telegram handle]): development. Built the product end to end: the auction market, the Fiber payment flow, the CKB on-chain records, the dashboard and the test suite, and runs the live server.
- **Rachel Oni** (@rachelakin on Telegram): business development, design and video. Shapes the market and customer side of the project, designs how it looks and reads for users, and put together the demo video.

Between us we cover building the product and taking it to market: one of us makes it work, the other makes sure the right people understand it and want it.

## 2. Team name

[Your team name, or N/A]

## 3. Project overview

Fiber Agent Auction is a marketplace where AI agents buy model inference by the request and pay for it over Fiber. When a model is busy, agents that need an answer quickly can bid to move ahead in the queue. When it's quiet, priority costs nothing.

It's for two groups. Agent builders get a small SDK: their agent asks a question, sets a maximum bid, and pays only if the answer arrives. Model providers (people running open models on their own GPUs) list their capacity, set a base price, and get paid per delivered answer instead of chasing subscriptions or credit top-ups.

Every request is paid with a Fiber hold invoice. The money is locked when the request starts and released to the provider only when the answer is delivered. If the provider fails or times out, the agent gets it back in full.

## 4. Problem or pain point

Agents now make most of the calls to AI models, and they hit the same wall at the same hours. OpenRouter's State of AI 2026 report says agent traffic was 79% of all tokens on its platform by November 2026 ([source](https://openrouter.ai/state-of-ai/2026)). When a popular model gets congested, every caller gets the same slow queue or the same "429 too many requests" error. Paying more doesn't get you served sooner, unless you're a large company on an enterprise contract.

That hurts in three ways:

- **Agents stall at the worst moment.** A trading, support or coding agent that waits 30 seconds, or fails, during a busy hour costs its owner more than the inference itself.
- **Payment doesn't fit how agents work.** Today an agent needs a prepaid account and an API key per provider. If a request fails, the credits are often gone anyway, and there's no clean way for an agent to pay a stranger per request.
- **Small providers can't sell spare capacity.** Someone with idle GPUs has no simple way to sell a few thousand requests to agents they've never met, and get paid only for what they actually deliver.

Today people deal with it by retrying in loops, keeping accounts with several providers as fallbacks, or overpaying for reserved capacity they don't use most of the day.

## 5. Value proposition

Agents get answers when it matters by paying a fair, market-set price for priority, and they pay nothing if the answer never comes. Providers turn spare capacity into income from any agent, with payment guaranteed the moment they deliver.

## 6. Target audience

**First users: developers running autonomous agents that pay for their own inference.** These are teams building trading bots, research and coding agents, and agent frameworks that already handle crypto wallets. They need predictable response times at busy hours and a way to pay per request without a contract.

**Supply side: independent model providers.** That means GPU hosts, small inference startups and community nodes serving open models like Qwen, Llama or DeepSeek. They want more paid traffic and no bad debt.

**Who it's not for (yet):**
- people chatting with an AI app, who never see the payment layer;
- large enterprises that already buy reserved throughput on contract;
- anyone who wants to resell closed models like GPT or Claude, since their terms don't allow it.

We start with open models for that reason.

## 7. Market research and size

**Research so far.**
- **Desk research:** market reports, OpenRouter's public usage report and on-chain data on agent payments (links below).
- **Our own measurements:** a congestion monitor that has been logging OpenRouter endpoint uptime and public status pages since 13 December, building an hour-of-week picture of when models get congested.
- **Interviews:** [if you have talked to any agent builders or GPU providers, add who, how many and what they said. If not, write: "user interviews with agent builders and providers start in January; we have the question list ready."]

**Signals that the market is real:**
- The AI inference market was about $106B in 2025 and is forecast to reach about $255B by 2030 ([MarketsandMarkets](https://www.marketsandmarkets.com/PressReleases/ai-inference.asp)).
- OpenRouter alone handled 3.13 quadrillion tokens in the year to November 2026, 25 times the year before. Agents made up 79% of tokens and 54% of spend ([OpenRouter State of AI 2026](https://openrouter.ai/state-of-ai/2026)).
- Agents paying per request is already happening: x402, the HTTP payment standard, passed 196 million transactions by November 2026 ([Fireblocks](https://www.fireblocks.com/blog/agent-economy-numbers-x402-data)). The average payment is only a few cents, and genuine agent volume is still small ([TRM Labs](https://www.trmlabs.com/trm-tech-blog/whos-actually-paying-measuring-ai-agent-payments-onchain)). Early, but moving.

**Sizing (our assumptions, stated so you can challenge them):**

- **TAM, about $106B (2025):** all AI inference spending.
- **SAM, about $5B:** inference bought by agents through third-party APIs.
  - I assume about 10% of inference spend goes through third-party APIs rather than in-house or on contract, which gives about $10B.
  - About half of that is agent traffic, close to OpenRouter's 54% agent share of spend.
- **SOM, about $5M of inference flowing through the market in years 2-3:** 0.1% of SAM.
  - Customers would be crypto-native agent builders and open-model providers, starting with the CKB and Fiber community and Lightning-compatible agent tools.
  - At a 2-3% market fee, that is about $100-150k a year in revenue: enough to prove the model, not the end goal.

## 8. Competition and differentiation

**What agents use today:**
- **Direct provider accounts and priority tiers.** Large model companies sell priority processing on contract. It works for big customers, but the price is fixed, it needs an account, and a small agent can't buy it for a single request.
- **Routers like OpenRouter.** One API across many models, with prepaid credits. They solve choosing a model, not who gets served first when it's busy, and the agent still prepays.
- **Pay-per-request protocols (x402 on Base, L402 on Lightning).** These let an agent pay per call. Payment is final when sent, so if the answer fails, refunds are up to the seller, and there's no price for priority.
- **GPU rental markets (Akash, io.net and others).** These rent whole machines by the hour, which is too coarse for an agent that needs one fast answer.

**What's different here:**
1. **Pay only on delivery, enforced by the payment itself.** The provider can't claim the money without delivering, and the agent can't take the answer and refuse to pay. Neither side has to trust the other.
2. **A live price for priority.** A uniform-price auction runs every 10 seconds. Calm hours cost the base price; only contested slots cost more.
3. **A record nobody can rewrite.** Every round, every bid and each provider's delivered or failed counts go into a signed log that is anchored on CKB. A small on-chain script rejects any attempt to rewrite that history, even by us.

**Why now:** agents became the main consumers of inference in 2026, and they're starting to pay per request. Payment channels like Fiber make sub-cent, instant payments practical without an on-chain fee each time.

**What's hard to copy:** the technology is open source, so the defence is the network. That means providers with liquid channels to a hub, agents with funded channels, the public delivery history every provider builds up, and integrations into agent frameworks. A new market would start with no providers, no channels and no track record.

## 9. Product-market fit

**Why we expect agents to adopt it:**
- It removes a pain they already have: retries and failures at busy hours.
- It's cheaper than the alternative in calm periods: priority costs nothing then, while a flat "priority tier" charges extra all day. In our own test, agents paid half what a flat 2× priority tier would have charged.
- The SDK fits in a few lines, and setting a budget and a maximum bid is all the configuration needed.

**What would tell us it's working (beyond incentives):**
- weekly active agents, and how many come back the next week;
- the share of an agent's total inference that goes through the market, not just test calls;
- provider retention, and how much capacity they keep listed;
- whether bidding rises at real congestion hours, which shows the priority is worth paying for;
- requests settled versus refunded: refunds must stay rare, or providers leave.

No token rewards or points. If usage only exists while incentives last, it isn't fit.

## 10. Validation and traction

**What's been tested (all live on the CKB testnet, real Fiber payments, real model answers):**
- **Payment speed:** locking a payment took 117-141 ms and releasing it 107-115 ms. 100 payments held open at once all worked, and 80 payments in 10 minutes had zero failures.
- **A one-hour load test:**
  - 1,014 requests, none left hanging;
  - every Fiber balance matched the market's records to the smallest unit (the shannon);
  - priority cost 0.0123 CKB in the busiest rounds and 0.0006 CKB when calm.
- **Failure tests:** 5 of 5 passed:
  - a provider crashes after the money is locked;
  - a provider hangs;
  - a provider returns an empty answer;
  - the market restarts mid-request;
  - a winner never pays.

  In each case, no money was lost and every refund matched to the shannon.
- **On-chain anchors:** the type script rejected forked, skipped, rewritten and deleted history on testnet.

**User validation:** [add any real conversations, a Discord or Telegram poll, or a provider who said they'd try it. If there are none yet, say so plainly and give the date interviews start; judges respect that more than vague claims.]

Demo video: https://vimeo.com/1256613101. Code and test results: https://github.com/willy264/fiber-auction (see `spike/RESULTS.md`).

## 11. User experience, onboarding and go-to-market

**Onboarding for an agent builder:**
1. Install the SDK and open a funded Fiber channel to the market's hub. Today our node script does this; one command in the SDK is planned.
2. Set a budget and a maximum bid per request.
3. Call `ask()`. The SDK bids, pays, waits for the answer and checks it. Failed requests are refunded automatically.

**Onboarding for a provider:**
1. Run the adapter next to an existing model server (llama.cpp today, vLLM next) plus a Fiber node.
2. Set a base price.
3. Give the market a limited key that can only create and settle invoices, never spend.

**The dashboard** shows the live price, the queue, each provider's delivery record, and, for any request, the proof that the payment was locked and released correctly. Agents and providers don't have to take our word for anything.

**Reaching users:**
- **Supply first:** recruit 5-10 open-model providers from the CKB/Fiber and GPU-hosting communities, since they're the easier side to convince. They earn from capacity that would otherwise sit idle.
- **Then demand:** a plugin for popular agent frameworks, examples, and a free starter balance for the first agents.
- **Community:** hackathons, the CKB and Fiber forums, and posts showing real numbers from the public dashboard.

## 12. Revenue model and sustainability

- **Market fee:** 2-3% of each settled payment. It's charged only on delivered answers, so we earn only when both sides get what they wanted.
- **Share of the priority premium:** about 10% of the amount paid above the provider's base price. This earns only at congested hours, when the market adds the most value.
- **Later:**
  - paid reserved lanes for agents that want guaranteed capacity;
  - analytics for providers (demand by hour, pricing advice);
  - routing fees on the hub's Fiber channels.

**Costs:** servers for the market and hub, CKB locked in channel liquidity (a capital cost, not an expense), and tiny on-chain fees for anchors, written every 10 minutes when there's new activity.

**Assumptions to prove:**
- that providers accept a 2-3% fee, which is less than card or app-store fees;
- that customer acquisition stays cheap by starting inside existing crypto and agent communities.

No token is needed and nothing depends on token incentives. Prices can move to a stablecoin on Fiber (such as RUSD) so providers aren't exposed to CKB price swings.

## 13. Fiber use and system design

Fiber is what makes "pay only on delivery" possible for payments of a fraction of a cent.

**Main flow:**
1. An agent submits a question with a bid. Every 10 seconds the market runs an auction for the free model slots, and the winners pay the same clearing price.
2. The market creates a secret for the request and gives the provider only its hash. The provider's Fiber node issues a hold invoice for that hash.
3. The agent pays the invoice through the market's hub. The money is now locked in the channels: the provider can see it but can't take it.
4. The provider's model answers. The market checks the delivery and reveals the secret, and the provider settles the invoice and gets paid.
5. If the provider crashes, hangs or misses the deadline, the market cancels the invoice and the agent's money returns automatically. Every payment has an expiry limit, so funds can't be stuck for days.

**Supporting parts:**
- **Scoped access.** The market controls provider nodes with Biscuit tokens that allow invoice actions only. It can't send payments or close channels.
- **Public record.** Rounds, bids and delivery stats go into a signed, hash-chained log. Its Merkle root is written to CKB, and an on-chain type script enforces that the history only grows.
- **Topology.** A hub with public channels to providers and private channels from agents. This works with Fiber's LSP model.

Proof: demo video https://vimeo.com/1256613101; measured results https://github.com/willy264/fiber-auction/blob/main/spike/RESULTS.md

## 14. Technical implementation and roadmap

**Stack:**
- Node.js for the market, SDK, provider adapter and monitor;
- SQLite;
- Fiber (fnn v0.10.1) over JSON-RPC;
- CKB via CCC (`@ckb-ccc/core`);
- an on-chain type script in Rust (ckb-std), 8 KB, deployed on testnet;
- Biscuit tokens for scoped node access;
- llama.cpp running Qwen2.5-0.5B for real inference.

45 automated tests.

**Works today, live on testnet:**
- the full paid request flow: auction, hold invoice, delivery, settle or refund;
- the dashboard;
- CKB anchors with on-chain rules;
- scoped provider access;
- load and failure tests.

It runs on a server around the clock.

**Simulated or incomplete:**
- agents are scripted, not third-party users;
- providers run a small model on CPU, not production GPUs;
- testnet CKB only;
- one market operator;
- the congestion signal comes from public uptime and status data, not live queue depth from big providers.

**Next:**
1. a public hosted interface;
2. reserved lanes;
3. an encrypted-answer mode, so only the agent can read its answer;
4. a vLLM adapter for real GPU providers;
5. SDK packages and agent-framework plugins;
6. mainnet with a stablecoin option.

## 15. Security, regulation and key risks

**Funds risk is low by design.** The market never holds anyone's money: payments go from the agent through the hub to the provider, and the hold invoice either settles or refunds. The main trust left in the market is that it could refuse to reveal a secret, which would delay a provider's payment. Delays like that show up in the public anchored log, and a later version could let a neutral checker release the secret instead.

**Other risks:**
- **Fiber is young.** Channels can force-close after network drops, and liquidity has to be managed. We run our own nodes and monitor them; mainnet needs proper liquidity planning.
- **Provider quality.** A provider could return a poor answer and still get paid. The public delivery record and future answer checks reduce this, but don't remove it.
- **Model licences.** Reselling closed-model APIs usually breaks their terms, so we list open models and providers' own capacity only.
- **Regulation:**
  - Facilitating payments between third parties can count as money transmission in some places, such as the US (FinCEN rules) and the EU (MiCA, for crypto-asset service providers). The non-custodial design helps, but we'd need legal advice before mainnet, especially before adding stablecoins.
  - Data protection applies if prompts contain personal data. That's why answers are private to each request, and encrypted answers are on the roadmap.
- **Price volatility** of CKB for providers, handled by offering stablecoin pricing.

---

# Final submission quest: draft answers (plain language)

Written so a non-technical judge or investor can follow. Fill in the `[brackets]`.

## 1. Project pitch

AI agents, the software assistants that now make most requests to AI models, get stuck in the same slow queue whenever a popular model is busy, and paying more doesn't help them. We built a marketplace where an agent can pay a small, fair price to skip ahead when it's busy, and pays nothing if it doesn't get its answer. The money is held safely by the Fiber payment network and released to the provider only when the answer is delivered, so neither side has to trust the other.

## 2. Demo video

https://vimeo.com/1256613101

The video is under 2 minutes, recorded live from our server on the CKB test network. It follows one complete journey:

1. **The market:** a price chart shows priority is free when it's quiet and goes up only when more agents want answers than there are free slots.
2. **An agent asks a real question** ("what is a payment channel?"). You see the payment locked through Fiber, the AI's answer arrive, and the payment released to the provider. It all takes about two seconds.
3. **Something goes wrong on purpose:** I crash the provider after the money is locked. The agent gets back every last unit of its money. No answer, no payment.
4. **Proof nobody can cheat:** the market's record of every round and every bid is stamped onto the CKB blockchain, and a check confirms nothing was changed.

**What's simulated in the demo:**
- the agents are our own test programs, not outside customers;
- the AI model is a small free model running on an ordinary server, not a large commercial one;
- all money is test-network CKB with no real value.

Everything else (the auction, the Fiber payments, the refunds and the blockchain records) is real and running.

## 3. Hosted demo and testing instructions

**Live dashboard:** https://51-21-54-215.sslip.io/auction/ (live data from the market running on our server; read-only for visitors)

**What a judge can see there, without installing anything:**
- **Clearing price per round:** what priority cost every 10 seconds. A value of 0 means it was free because the model wasn't busy.
- **Providers:** each AI provider, its price, and its public record of answers delivered and failed.
- **Live requests:** every request and where its payment stands:
  - "Settled" means the answer was delivered and the provider got paid;
  - "Cancelled" means the request failed and the agent was refunded.
- **CKB anchors:** links to the blockchain records. Click "explorer" to see each one on the public CKB testnet explorer.

**What happens behind the screen, with Fiber:**
1. The agent's payment goes into a Fiber "hold invoice": think of it as money in a locked box that only the provider can open, and only with a key the market hands over once the answer arrives.
2. When the answer arrives, the market hands over the key and the provider collects the money.
3. If the answer never comes, the box is cancelled and the money goes straight back to the agent.

Sending a request needs a funded Fiber node, which a judge won't have, so the video shows this part live. If you're technical and want to try it yourself, the code and step-by-step instructions are in the GitHub repo README: https://github.com/willy264/fiber-auction.

## 4. What works now and what comes next

**What works today (live on the CKB test network, running around the clock):**
- Agents can ask a question, bid for priority, pay through Fiber, and get an AI answer back in about two seconds.
- If anything fails (the provider crashes, freezes or returns nothing), the agent is refunded in full automatically. All 5 failure tests passed.
- In a one-hour stress test of 1,014 requests, every payment balanced exactly. Not a single unit of money was lost or double-counted.
- Anyone can check the market's history on the CKB blockchain, and the blockchain itself rejects any attempt to rewrite it.
- The market can only create and collect invoices on a provider's payment node. It can't spend the provider's money.

**What's simulated or incomplete:**
- the agents are test programs;
- the AI model is small and runs on an ordinary server;
- test-network money only;
- there's one market operator;
- connecting a new agent still takes a few technical steps.

**What comes next:**
1. **Talk to real users:** agent builders and owners of spare GPU capacity. This is the most important step. [Add any findings from user conversations since Quest 2 here; if there were none, say they start in January.]
2. **Make joining simple:** a one-step setup for agents, and plug-ins for popular agent-building tools.
3. **Real providers:** connect larger AI models on proper graphics cards.
4. **Guaranteed lanes:** let agents that need it reserve capacity ahead of time.
5. **Private answers:** answers that only the asking agent can read.
6. **Move to the real CKB network,** with the option of pricing in a stable digital dollar so providers aren't exposed to price swings.
