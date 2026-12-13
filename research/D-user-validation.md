# D. User-validation plan: Fiber agent auction

Prepared 13 Dec 2026. This is a plan only: nobody has been contacted and nothing has been posted.

**Goal for the week (14–20 Dec):** 5–10 interviews of about 20 minutes each, at least 3 on each side of the market. The aim is to test the two weak spots the critic named before building much:

1. **Cold start.** Agents have no Fiber wallets, and GPU hosts can already sell on Vast.ai, OpenRouter or Akash.
2. **Congestion.** Is it real and frequent enough that anyone would pay for priority?

Section 7 holds the desk-research quotes. They are **public posts, not interviews**, and must be labelled that way in the PRD and the pitch.

---

## 1. The assumptions under test

Each interview question below maps to one of these IDs. "Kill" means the evidence says to drop or reshape that part of the idea.

| ID | Riskiest assumption | Confirmed if... | Killed if... |
|---|---|---|---|
| **A1** | Agent developers hit 429, 529 or overloaded errors often enough to hurt, at predictable peak times. | At least 3 of 5 developers can name a recent incident (in the last 30 days), say what it cost them (lost runs, hours, users), and changed their code because of it. | Most say "rarely", or "retries fix it". Or the pain is only on free tiers, which they'd fix by paying the normal price, not a priority premium. |
| **A2** | Some requests are urgent enough that developers already pay, or have tried to pay, for priority or higher limits. | Developers have upgraded a tier, bought provisioned throughput, used OpenAI Fast mode (formerly priority processing) or paid for a router mainly to get capacity, and can say what it cost. | Nobody has ever spent money to fix it. Fallback to another model is free and good enough. |
| **A3** | Paying nothing for a failed or unfinished request matters to buyers. | Developers can recall being billed for failed, truncated or timed-out calls, or for tokens burned by retry storms, and they minded. | "Never noticed", or the amounts are trivial to them. |
| **A4** | Small GPU hosts and inference providers have idle or under-sold capacity at some hours, and would take per-request work for it. | Hosts give real utilisation numbers below about 70%, have idle days, and have tried something to fill them (cut prices, joined another market, ran their own jobs). | Hosts are mostly fully rented, or they rent whole machines and won't run a per-request inference endpoint. |
| **A5** | Hosts would accept pay-on-delivery: they serve first and get paid when the answer arrives, through a hold invoice. | Hosts already carry delivery risk (unpaid usage, disputes, chargebacks) and see settlement within seconds as better than their current payout schedule. | Hosts won't serve anything without prepayment, or the delays and fees of today's payouts don't bother them. |
| **A6** | Buyers can tolerate setting up a Fiber wallet or node for their agent. | Developers already give agents payment means (x402 wallets, L402, prepaid keys, stablecoins), or would run a Docker sidecar. | "I'd never run a node." Crypto is a blocker. Their company forbids it. |
| **A7** | Hosts would list on a new, empty market alongside the existing ones. | Hosts already list on more than one market, and the cost of adding one is low for them. | Exclusivity, KYC and onboarding cost, or "no buyers, no point". |

A1, A2 and A4 decide whether the idea stands. A3, A5, A6 and A7 decide the design and the go-to-market.

---

## 2. Segments, in priority order

| # | Segment | Why they matter | Riskiest assumption they test | Target |
|---|---|---|---|---|
| 1 | **Agent developers running production or always-on agents** (coding agents, multi-agent frameworks such as CrewAI, LangGraph and AutoGen, browser agents, n8n and Make builders) | They are the buyers. Without real congestion pain, the auction has no reason to exist. | A1, A2, A3 | **3** |
| 2 | **Independent GPU hosts** (Vast.ai hosts, existing RunPod community hosts, home-lab hosts serving llama.cpp, vLLM or Ollama to others) | They are the supply. They show whether idle capacity exists and whether per-request work fits how they operate. | A4, A5, A7 | **2** |
| 3 | **Small inference providers and resellers** (smaller providers listed on OpenRouter, Hugging Face inference providers, API resellers) | They already sell per token. They know peak queues, how they decide who goes first, and the cost of failed requests. | A4, A5, A7, and A1 from the supply side | **1–2** |
| 4 | **Crypto-agent and x402/L402 builders** | They are the most likely early adopters of agent wallets. They test whether agents paying over a payment channel is plausible. | A6, plus A2 | **1–2** |
| 5 | **CKB and Fiber developers** | This is the judges' community. They test whether a Fiber node or wallet per agent is practical, and show who in the ecosystem might run a provider node for the demo. | A6. Possible pilot providers (A7). | **1** (optional) |

**Total: 8–10.** Minimum to say anything: 3 buyers + 2 providers.

How to adapt if recruiting is slow:
- If buyers are hard to reach, substitute builders of crypto agents (segment 4), who overlap with segment 1.
- If hosts are hard to reach, substitute 1 small provider (segment 3).
- Don't count CKB developers as buyers. They are friendly, but they are not the market.

---

## 3. Where to find them

General rules for every channel:
- Read the pinned rules first.
- Post one honest research request per community. Don't cross-post the same text inside one forum.
- Say plainly that you're a hackathon builder.
- **Never DM someone unprompted in servers that ban it.** Crypto communities in particular treat unsolicited DMs as scams; the Nervos community warns about this itself ([CKB community notes](https://docs.nervos.org/docs/ecosystem/contribute)). Ask publicly and invite people to reply or DM you.

### Agent developers (segment 1)

| Channel | URL | Notes and rules |
|---|---|---|
| r/LocalLLaMA | https://www.reddit.com/r/LocalLLaMA/ | Rule 4, "Limit Self Promotion": keep it under about 10% of your posts, disclose affiliation, no engagement farming. Karma minimums apply: about 10 karma to comment and 5 subreddit karma to post ([wiki mirror](https://r.datuan.dev/r/LocalLLaMA/wiki/index), [rule change report](https://tokenfeed.pages.dev/rlocalllama-deploys-automod-to-fight-the-slop-it-helped-create)). Check the live sidebar before posting. A research question with no link is the safest form. |
| OpenRouter Discord | https://openrouter.ai/discord (server listing: https://discord.com/servers/openrouter-1091220969173028894) | About 55k members, including developers, inference providers and model makers. Read #rules; use a general or community channel, not support. |
| GitHub issue threads about 429/529 errors | e.g. https://github.com/anthropics/claude-code/issues/44481, https://github.com/anthropics/claude-code/issues/35549, https://github.com/danny-avila/LibreChat/discussions/11480, plus searches such as https://github.com/search?q=429+overloaded+agent&type=issues | **Don't post recruitment comments in issues:** they're off-topic and annoy maintainers. Use the threads as evidence (section 7) and to find people. Contact a reporter only through a contact they list publicly on their profile (website, X, email). |
| Google AI developer forum (Gemini 429 threads) | https://discuss.ai.google.dev/t/tier-2-user-getting-tired-of-the-constant-429-interruptions/183614 | Same approach: read it, find people, don't solicit in the thread. |
| NVIDIA developer forum (NIM rate limits) | https://forums.developer.nvidia.com/t/request-for-nim-api-rate-limit-increase-40-200-rpm-forparallel-multi-agent-workflow/372003 | Evidence source only. |
| n8n and Make community forums (agent workflow builders who hit quotas) | https://community.n8n.io/t/llm-quota-errors-and-fallback-not-working-in-my-n8n-workflow/308453 | Use these for evidence and to find people. Check each forum's promotion rules before posting. |
| Hacker News | e.g. https://hn.svelte.dev/item/48624168 ("Ask HN: Are you being 529 Overloaded by Anthropic too?") | Don't post recruitment requests. Read the threads for evidence and for commenters with public contact details. |

### GPU hosts and small providers (segments 2–3)

| Channel | URL | Notes and rules |
|---|---|---|
| Vast.ai Discord | https://discord.gg/vast (listed in [Vast's getting-started docs](https://docs.vast.ai/guides/get-started.md)) | **Host-only channels need a linked host account** ([host docs](https://docs.vast.ai/host/hosting-overview)), so as a non-host you can only use the public channels. Ask a moderator whether a short research request is allowed before posting. |
| RunPod Discord | https://discord.com/servers/runpod-912829806415085598 | RunPod **no longer accepts new Community Cloud hosts** ([docs](https://docs.runpod.io/hosting)), so the existing hosts there are an established, smaller group. Read the rules before posting. |
| OpenRouter provider list | https://openrouter.ai/providers (and the provider tabs on each model page) | Pick 5–10 *small* providers and use the contact or sales address on their own sites. Be aware that OpenRouter providers invoice OpenRouter monthly and go through an NDA and security onboarding ([provider docs](https://openrouter.ai/docs/guides/community/for-providers), [apply page](https://openrouter.ai/providers/apply)). That is useful context for A5 and A7. |
| Hugging Face inference providers | https://huggingface.co/docs/inference-providers/register-as-a-provider | Small providers are listed here too. Use public contact routes only. |
| r/LocalLLaMA (home-lab hosts) | as above | Home-lab users who serve models to friends or colleagues count as micro-providers. |
| DEV Community authors who wrote about renting out GPUs | e.g. https://dev.to/samhartley_dev | Comment on the post, or use a contact listed on the profile. These authors are already public about their numbers. |
| Akash provider community | https://akash.network/ (Discord linked from the site; not checked this session) | Decentralised providers who already accept crypto payment. Good for A5 and A7. |

### x402, L402, Lightning and CKB (segments 4–5)

| Channel | URL | Notes and rules |
|---|---|---|
| Coinbase CDP Discord (x402) | https://docs.cdp.coinbase.com/x402/support/community | The docs invite you to "share what you're building". |
| x402 Foundation Discord and x402 Builders Telegram | listed in https://raw.githubusercontent.com/xpaysh/awesome-x402/main/README.md | **Unverified third-party listing.** Confirm the invites through the official x402 site before joining. |
| Lightning Labs community (L402 / Aperture) | https://docs.lightning.engineering/ (community links there; not checked this session) | Verify before use. |
| Stacker News | https://stacker.news/ | A Lightning-native forum; payments to post act as spam control. Not checked this session. |
| Nervos Talk | https://talk.nervos.org/ | The [FAQ](https://talk.nervos.org/faq) has no explicit rule against promotion, but asks for no spam, no cross-posting and posts in the right category. A research request fits a dev or ecosystem category. Linking it to the CKBuilders thread (https://talk.nervos.org/t/build-on-ckb-ckbuilders-and-new-frontiers/10329) gives context. |
| CKB developer Discord | English: https://discord.gg/DEpUEWNaQH · Chinese: https://discord.gg/eprqVfCT (from the [CKB README](https://github.com/nervosnetwork/ckb)) | Ask in a dev channel. |
| Fiber GitHub | https://github.com/nervosnetwork/fiber | Use Discussions if enabled. Don't use issues for this. |
| Claw & Order participants (the earlier CKB agent hackathon, 22 agent projects) | https://talk.nervos.org/t/claw-order-hackathon-roundup/10154 | Each team is already an "agent developer on CKB". Contact them through their project repo or the forum. |

---

## 4. Interview scripts (Mom Test)

### Ground rules for both scripts

- **Ask about the past, in specifics.** Use "Tell me about the last time…", never "Would you…".
- **Ask for numbers they can look up,** such as a dashboard, logs or an invoice. "Can you check?" is fine.
- **Don't mention the auction, Fiber or crypto until the last 3 minutes.**
- **Treat compliments and "sounds cool" as noise.** Only commitments count: time, an intro, a trial, or a quote approved for use.
- **Ask for consent to record and to quote at the start** (see section 6).
- **Timing:** 2 minutes of context, 15 minutes of questions, 3 minutes for the pitch and the ask.

Opening line:

> "I'm building a hackathon project around inference capacity and payments, and I'm at the stage of learning how people actually deal with this today, not selling anything. Is it OK if I take notes, and maybe quote you anonymously later, only with your OK?"

### 4a. Providers (GPU hosts, small inference providers, resellers)

| # | Question | Follow-ups | Tests | Kill signal / Confirm signal |
|---|---|---|---|---|
| 1 | Walk me through what you run today: what hardware, and where you sell it. | Which markets (Vast, RunPod, OpenRouter, Akash, direct)? Since when? Whole machines, or an API per request? | context, A7 | |
| 2 | Last month, roughly what share of hours was your hardware earning? Where does that number come from? | Can you check the dashboard? Which hours or days are worst? | A4 | **Kill:** above about 85% and steady. **Confirm:** below about 70%, with a clear pattern of idle hours. |
| 3 | Tell me about the last time a machine sat idle for a day or more. What did you do? | Cut the price? Lower the interruptible floor? Ran your own jobs? Listed somewhere else? | A4 | **Confirm:** they acted, and it cost them time or money. **Kill:** "I just wait; it's fine." |
| 4 | How do you set prices, and when did you last change them? Why? | Do you watch other hosts? Do you use the market's suggested price? | A4, pricing | Signals whether they are used to dynamic pricing. |
| 5 | How and when do you get paid? | Payout schedule, fees, minimum payout, currency. How long from serving to cash? | A5 | **Confirm:** a payout delay or fees annoy them. **Kill:** they're indifferent. |
| 6 | Have you ever served work you weren't paid for? Tell me about the last time. | Unpaid usage, disputes, chargebacks, a renter disappearing, a prepaid balance running out mid-job? | A5 | **Confirm:** a concrete loss they can describe. **Kill:** "never happened". |
| 7 | If you serve per request or per token: when a request fails or gets cut off midway, who pays for it today? | How often does it happen? Do you refund or credit? Have you had complaints? | A3, A5 | Shows the cost of pay-on-delivery to the provider: do they already absorb failed requests? |
| 8 | Are there times when demand exceeds what you can serve? Tell me about the last one. | How do you decide who goes first? Queue, first come first served, bigger customers first? Do you turn people away? | A1 (supply side), auction fit | **Confirm:** real queues, and an ad-hoc way of choosing who goes first. **Kill:** never saturated. |
| 9 | Which markets have you tried and left? Why? | What was the deciding factor: buyers, fees, payout, support? | A7 | Shows what a new market must offer. |
| 10 | What did it take to get listed on your current market? | Time, KYC, NDA, tests, minimum hardware? | A7 | **Confirm:** onboarding was painful, so a lighter one is valued. |
| 11 | Have you ever accepted crypto or Lightning-style payments for compute? What happened? | Which chain? Did you convert to fiat right away? Tax or accounting pain? | A5, A6 | **Kill:** "never touch crypto". **Confirm:** already done it. |
| 12 | What's the most annoying part of running this that you've already spent time or money trying to fix? | What did you try? Did it work? | open | Reveals pains we didn't think of. |

**The pitch (last 3 minutes, 2 sentences):**

> "The idea is a market where agents bid per request for priority on your capacity, and pay through a payment channel that settles only when your answer is delivered, so you get paid within seconds per answer. Where does that break for you?"

**Commitment asks, from strongest to weakest:**
1. List a small model on our testnet market for a 1-hour demo window.
2. Introduce us to another host.
3. Let us quote them by first name or role.

### 4b. Agent developers

| # | Question | Follow-ups | Tests | Kill signal / Confirm signal |
|---|---|---|---|---|
| 1 | What does your agent do, which models and providers does it call, and roughly how many calls a day? | Always-on, or triggered? Is a user waiting on the answer? | context | |
| 2 | Tell me about the last time you hit a 429, 529 or "overloaded" error. | When was it (date and time)? What was running? What did the user or the system see? | A1 | **Confirm:** within the last 30 days, with specifics. **Kill:** can't recall one. |
| 3 | How often did it happen last month? Do you log it? | Can you check? Any time-of-day pattern? Which providers? | A1 | **Confirm:** a measurable rate or peaks. **Kill:** under about 1% and random. |
| 4 | What did that last incident cost you? | Failed runs, time spent re-running, lost users, a missed deadline, wasted tokens? | A1 | **Confirm:** a cost in money or hours. **Kill:** "a retry fixed it". |
| 5 | What did you change because of it? | Retries and backoff, a fallback model, OpenRouter or another router, a local model, a higher tier? How long did it take, and what does it cost monthly? | A1, A2 | **Confirm:** they built or bought a workaround. |
| 6 | Have you ever paid more mainly to get capacity or priority? | Tier upgrade, provisioned throughput, OpenAI Fast mode / priority, an enterprise plan, a paid router? How much? How did you decide? | **A2** | **Confirm:** paid a premium for priority. **Kill:** "never paid for that; we switch to a cheaper model". |
| 7 | Which calls in your agent are truly urgent, and which could wait minutes? | Do you separate them today, e.g. batch API or flex tiers? | A2, auction fit | **Confirm:** a mixed urgency profile, which is exactly what bidding for priority serves. |
| 8 | Have you been billed for a call that failed, timed out or came back truncated? Tell me about it. | Did you notice? Ask for a refund? How much did retry storms cost? | **A3** | **Confirm:** they noticed and minded. **Kill:** "never looked". |
| 9 | How does your agent pay for things today? | One API key per agent? Prepaid credits? Does any agent hold its own wallet or budget? x402, L402, stablecoins? | **A6** | **Confirm:** agents already hold payment means. **Kill:** "only my company card on one key". |
| 10 | Who approves inference spend, and what's the monthly budget? | Was spend ever capped or cut? | A2, sizing | Shows who the buyer is and how much room there is to pay more. |
| 11 | Tell me about the last time you added a new inference provider. | What triggered it? How long did integration take? What nearly stopped you? | A6, A7 (buyer side) | Shows switching cost. An OpenAI-compatible endpoint is likely a must. |
| 12 | Is there anything you went looking for to fix this and didn't find? | What did you search for? | open | Hearing their own words for the problem is gold for the pitch. |

**The pitch (last 3 minutes):**

> "We're testing a market where your agent bids per request for priority on several independent GPU providers, and pays through a payment channel. The payment settles only when the answer arrives, so a failed request costs nothing. Where does that break for you?"

**Commitment asks:**
1. Point one agent at the testnet market for 30 minutes (we supply the node or wallet).
2. Share anonymised 429 logs.
3. Introduce us to another developer.
4. Approve a quote.

### 4c. Short add-on for x402/L402 builders and CKB devs (5 minutes, appended to 4b)

1. How do the agents you've built get funded? Who tops them up, and how often?
2. The last time you set up a payment channel or node for an agent, what went wrong, and how long did it take?
3. What do your users pay per call today, and what share of paid calls are real rather than tests? (This checks the warning about "gamified" x402 volume.)
4. CKB devs only: have you run Fiber in Docker or with fiber-js? What broke?
5. Who else would run a provider node for a demo?

---

## 5. Outreach messages

Keep every message short, honest and free of links to the product. Replace [NAME]. Don't add credentials or details that aren't true.

### 5a. Provider: DM or email to a host or small provider (only through a public contact route)

> Hi, I'm [NAME], building a hackathon project around inference capacity and payments for AI agents. I'm not selling anything. I'm trying to learn how independent hosts actually run things today: utilisation, pricing, getting paid. Would you have 20 minutes this week for a call or a text chat? I'll share my notes back with you, and I won't quote you without your OK. Thanks either way.

### 5b. Provider: forum or Discord post (only where the rules allow; ask a moderator first on Vast)

> **Hackathon builder looking to learn from GPU hosts (20 min, no pitch)**
> I'm building a hackathon project on how AI agents could pay for inference capacity. Before I build, I want to understand the host side properly: how busy your machines really are, how you set prices, and how payouts and unpaid usage work for you. If you rent out GPUs (Vast, RunPod, Akash, home lab) or run a small inference API, I'd value 20 minutes, by call or chat. No pitch, notes shared back, nothing quoted without permission. Reply here or DM me if you're OK with that.

### 5c. Agent developer: DM (only where the person lists a contact publicly)

> Hi, I'm [NAME]. I saw your public post about [429 / overloaded errors in X] and I'm researching how agent developers deal with rate limits and overloads, for a hackathon project. Could I ask you about 20 minutes of questions on what actually happened and what you changed? There's no product to sell you. I'll share a summary of what I hear from everyone, and I won't quote you without your OK.

### 5d. Agent developer: forum post (r/LocalLLaMA, OpenRouter Discord)

> **How often do 429s or "overloaded" errors actually break your agents? (research, not a product post)**
> I'm a hackathon builder looking at agent reliability. I'd like to hear real numbers from people running agents in production or 24/7: how often you hit 429/529/overloaded, what it cost you, and what you changed (fallbacks, routers, paying for a higher tier). Happy to read replies here. If you'd do a 20-minute chat, comment or DM me. I'll post an anonymised summary of what I learn back to this thread.

Posting the summary back gives the community something in return, and it's the honest way to ask on Reddit.

### 5e. CKB, Fiber and x402 builders: Nervos Talk, CKB Discord or CDP Discord

> Hi all, I'm [NAME], building a hackathon project where AI agents pay for inference per request over Fiber, with hold invoices that settle only on delivery. Before building, I'd like 20 minutes with anyone who has (a) built an agent that pays for things (x402, L402, Fiber), or (b) run a Fiber node in Docker or with fiber-js. I'd ask what broke and what you'd avoid. I'll share notes back. Thanks!

---

## 6. Evidence log and ethical use of quotes

### 6a. Evidence log template

Keep it as `research/evidence-log.csv` or a sheet. Use one row per finding, not one row per interview. Keep it **out of git** if it contains identifying details; put an anonymised copy in the repo.

| Column | Example |
|---|---|
| `id` | I-03-2 (interview 3, finding 2) or P-07 (public post 7) |
| `date` | 2026-12-16 |
| `source_type` | interview / public post / log data / async chat |
| `segment` | agent-dev / gpu-host / small-provider / x402 / ckb-dev |
| `participant_code` | AD-03 (the key mapping codes to names is stored separately and privately) |
| `role_descriptor` | "solo dev, 24/7 coding agent, ~5k calls/day" |
| `assumption` | A1 … A7 |
| `signal` | confirm / weak-confirm / neutral / kill |
| `past_behaviour_or_number` | "~40 x 529 on 3 Dec between 14:00 and 16:00 UTC; added an OpenRouter fallback" |
| `verbatim_quote` | exact words, in quotation marks |
| `commitment` | none / intro / trial / logs shared / quote approved |
| `consent_level` | none / internal-only / anonymous quote OK / named quote OK |
| `url` | for public posts only |
| `notes_followup` | |

**Counting rule:** only past behaviour, numbers and commitments count as evidence. Opinions ("I'd totally use that") go in `notes_followup` with the signal set to neutral.

**Decision on 20 Dec:**
- If A1 and A2 have at least 3 confirm rows each, from at least 3 different people, and A4 has 2 or more confirms, proceed.
- If A1 is mostly kill, reframe. "Pay on delivery for compute" (A3, A5) may stand alone without the auction.

### 6b. Consent and quoting

1. **Ask at the start of the call, then confirm in writing afterwards.** Something like: "May I quote you anonymously as 'an independent GPU host' in a hackathon pitch?" Record the answer in `consent_level`.
2. **The default is anonymous:** use a role plus segment, such as "a solo developer running a 24/7 coding agent". Use a name or handle only with explicit written OK.
3. **Send the exact quote and context back before using it.** Let them edit or withdraw it, and honour a withdrawal at any time.
4. **Don't stitch, trim or reword quotes** in a way that changes their meaning. Mark cuts with "…" and add context in [brackets].
5. **Keep interviews and public posts apart.** In the PRD and the pitch:
   - label interviews as "Interview, Dec 2026, n=8";
   - label public posts as "Public post (GitHub / forum), date, link".
   - Never present a public post as something said to us.
6. **Public posts:** quote briefly, always link the source, and don't add the poster's handle to slides unless it's a well-known public figure speaking publicly. Public doesn't mean they agreed to be in your pitch.
7. **Report the counter-evidence too.** Judges trust "4 of 6 developers hit 529s weekly; 2 said retries were enough" more than a cherry-picked line.
8. **Store recordings and the private key locally, outside the repo.** Delete them after the hackathon unless the participant agreed to longer use. Never commit them (this matches the owner's rule against committing secrets or `.data/`).

---

## 7. Desk research: public evidence (public posts, not interviews)

All the quotes below are **public posts or vendor statements found on 13 Dec 2026**. They were quoted as returned by a page-reading tool, so check each one against the page before putting it on a slide. They show that the pain is discussed in public. They don't show how often it happens or that anyone will pay; that's what the interviews are for.

### Agent-developer pain: rate limits and overload

| # | Source (type, date) | Quote | Assumption |
|---|---|---|---|
| P-01 | GitHub issue anthropics/claude-code #35549, opened 17 Mar 2026 — https://github.com/anthropics/claude-code/issues/35549 | "Full working day lost — unable to complete planned development work" … "Persistent 529 overloaded errors throughout 2026-03-17 made Claude Code effectively unusable for extended periods." | A1 |
| P-02 | GitHub issue anthropics/claude-code #44481, opened 7 Apr 2026 — https://github.com/anthropics/claude-code/issues/44481 | "When using Agent Teams with 5 concurrent teammates, teammates frequently hit 429 (rate limit) and 529 (overloaded) API errors during heavy parallel work sessions." … "Tasks that should complete in seconds take minutes. Multiple teammates retrying simultaneously may worsen congestion." | A1. Retry storms also support A3. |
| P-03 | Same issue, comment by a paying user | "my usage is about 80% percent left as my Max plan(200$) plus 250$ extra credit." | A2. They had paid and still got throttled: money didn't buy capacity. |
| P-04 | Google AI developer forum, 18 Sep 2026 — https://discuss.ai.google.dev/t/tier-2-user-getting-tired-of-the-constant-429-interruptions/183614 | "It happens fairly regularly nowadays, and when it does happen it can last for hours." … "my cache rate drops from 95% to 60% during these periods" (the poster is a "paid Tier 2 user") | A1, A2 |
| P-05 | NVIDIA developer forum, 2 Jun 2026 — https://forums.developer.nvidia.com/t/request-for-nim-api-rate-limit-increase-40-200-rpm-forparallel-multi-agent-workflow/372003 | "At the 40 RPM free-tier limit this regularly returns HTTP 429" … "which interrupts long-horizon runs and makes the system unreliable to test." | A1. This is a free tier, so it's weaker for A2. |
| P-06 | LibreChat GitHub discussion #11480, 22 Jan 2026 — https://github.com/danny-avila/LibreChat/discussions/11480 | Log: "openai/gpt-oss-120b:free is temporarily rate-limited upstream. Please retry shortly" … User: "it's clearly not the case here, since this was the first attempt within 24 hours." | A1: congestion at the upstream provider, not the user's own quota. Free tier. |
| P-07 | Hacker News, "Ask HN: Are you being '529 Overloaded' by Anthropic too?" (about 5 months ago, so roughly mid-2026) — https://hn.svelte.dev/item/48624168 (HN mirror; original item id assumed to match) | "since last week something changed and I seem to have been getting lots and lots of those 529 errors." … "I also started getting them around that time, and it seems unrelated to my usage" | A1: overload is driven by the provider, not by the user's own volume. |
| P-08 | OpenRouter blog (vendor test), 11 Nov 2026 — https://openrouter.ai/blog/tutorials/llm-api-rate-limits/ | "Pinned to one provider with failover off, up to 32 of 150 requests failed per run." (4 runs: 0, 3, 32 and 14 429s) | A1: a measured failure rate. Vendor data, and a router is the competing fix. |

### Supply side: idle capacity

| # | Source (type, date) | Quote | Assumption |
|---|---|---|---|
| P-09 | DEV Community, hobby Vast-style host, RTX 3060 (posted 27 Jun; year not shown on page) — https://dev.to/samhartley_dev/i-rented-out-my-gpu-for-passive-income-heres-what-happened-after-my-first-week-1mbh | "Day 3 was $0." … "Week 1 total: ~$11.56" … "A more realistic steady-state: $50–130/month depending on demand." | A4 |
| P-10 | Same author, 6-card fleet (posted 9 May; year not shown) — https://dev.to/samhartley_dev/i-expanded-my-gpu-rental-fleet-to-6-cards-heres-what-happened-to-my-earnings-38oj | "Sometimes 4 of my 6 cards are rented simultaneously. Sometimes 1." … "I'm tracking per-card utilization now, and the idle hours were the surprise." | A4 |
| P-11 | Vast.ai host optimisation guide (vendor docs) — https://docs.vast.ai/host/optimization-guide.md | "When your machines are idle, you earn nothing." … "If no one bids, consider running your own background jobs on the otherwise-idle hardware." | A4: the marketplace itself admits idle time is common. |
| P-12 | Crypto Daily citing Messari, "State of Akash Q1 2026", 3 Jun 2026 — https://cryptodaily.co.uk/2026/06/akt-after-ai-rally-decentralized-compute-utilization | "placing GPU utilization near 33.7% for Q1 2026" | A4. A later Q3 snapshot is more positive ([Coinpaprika](https://coinpaprika.com/education/akash-network/)), so cite both. |
| P-13 | VentureBeat on FriendliAI InferenceSense, 12 Mar 2026 — https://venturebeat.com/infrastructure/the-team-behind-continuous-batching-says-your-idle-gpus-should-be-running | "Every GPU cluster has dead time." | A4. Also a **competitor**: it fills idle GPUs with paid inference. |
| P-14 | Hacker News comment (about 9 days ago, so early Dec 2026) — https://news.ycombinator.com/item?id=50765820 | "Inference doesn't happen equally across the day." … "It's almost like that excess compute capacity will be a market." | A1, A4: daily peaks and troughs. This is an opinion, not data. |

### Counter-evidence and competition (include these in the PRD)

- **People already pay for priority, but from the big labs.** OpenAI sells "Fast mode" (formerly priority processing) at a per-token premium over Standard, and its rate limits are shared with the other tiers ([OpenAI docs](https://developers.openai.com/api/docs/guides/priority-processing)). This supports A2, and it is also the incumbent alternative. A pitch must explain why a small-provider market beats "just pay OpenAI for Fast mode".
- **The common fix today is a free fallback, not paying for priority.** OpenRouter's own test shows that with failover on, all 150 requests succeeded ([OpenRouter blog](https://openrouter.ai/blog/tutorials/llm-api-rate-limits/)), and developers describe "waterfall" fallback chains ([DEV post](https://dev.to/hypernexus/the-llm-waterfall-pattern-never-let-a-rate-limit-kill-your-workflow-408o)). This is the biggest threat to A2. Interviews must find out whether fallback is good enough.
- **Many visible 429s are on free tiers** (P-05, P-06). Free-tier users may not be paying buyers.
- **Paying customers still get throttled** (P-03, P-04). This supports the case that money alone doesn't buy capacity at the big providers today, which is a gap.
- **Hosts face buyers who pick trusted machines.** Consumer cards often sit idle because buyers prefer datacenter-grade reliability scores ([GMI Cloud](https://www.gmicloud.ai/en/blog/vast-ai-rent-my-gpu-explained)). A reputation record on CKB L1 speaks to this directly; probe it in provider question 9.
- **RunPod has closed Community Cloud to new hosts** ([docs](https://docs.runpod.io/hosting)). Some independent hosts have fewer outlets, which is mildly positive for A7.

### Gaps the desk research could not fill

- **No first-hand posts from small OpenRouter providers about how much traffic they get.** Interview at least one.
- **No Reddit threads were retrievable.** Reddit blocked the fetch tool, so search r/LocalLLaMA, r/vastai and r/LocalLLM by hand.
- **No public data on how often developers are billed for failed requests (A3).** This relies on the interviews.

---

## 8. One-week schedule

| Day | Work |
|---|---|
| Sun 13 Dec | Check community rules and confirm the unverified invites (x402, Lightning, Akash). Set up the evidence log and the private key file. |
| Mon 14 Dec | Post 5d (r/LocalLLaMA or OpenRouter Discord) and 5e (Nervos Talk and the CKB Discord). Send 8–10 provider emails or DMs (5a) to small OpenRouter and Hugging Face providers and DEV authors. Ask the Vast mods about posting 5b. |
| Tue 15 – Thu 17 Dec | Run the interviews: 2 a day. Fill in the log within an hour of each call. Send quotes back for approval the same day. |
| Fri 18 Dec | Catch-up slots. **This is also the Handoff deadline, so don't book interviews that day if Handoff needs the owner.** |
| Sat 19 – Sun 20 Dec | Synthesise: tally confirm and kill per assumption, then the go / reshape decision. Copy approved quotes into the PRD with their labels. Post the anonymised summary back to the communities that helped. |

Expected response rates: cold email to providers about 10–20%, and a forum research post 2–5 replies. If you have fewer than 5 booked by Wednesday, widen to segment 4 and to DEV authors.
