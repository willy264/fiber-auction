# Verdict on the first auction idea (6 Dec), for reference

# Verdict on Fiber Auction

**Short version:** the idea is real and nobody else has it, but the PRD as written would most likely place 5th or win a $500 commendation, not 1st. The core trick works. Your pitch rests on claims these judges are well placed to knock down. Your target user can't use the product. And the business case is weakest exactly where this hackathon puts most of its weight.

It can be fixed in 12 days, but not by building what's written.

## What this hackathon actually rewards

From the [official announcement](https://talk.nervos.org/t/show-me-the-use-case-fiber-network-product-hackathon-announcement/11371):

- **Prizes:** $6.5k / $4k / $3k / $2k / $1k, plus five $500 commendations and $1k for Best Team.
- **No tracks:** everything is judged together.
- **Judging criteria (9):** functional completeness, user flow and experience, relevance to Fiber and CKB, technical soundness, user friendliness, **market viability**, documentation, **practical usefulness**, **potential for further development**. Three of the nine are business tests.
- **The brief:** "solve a real problem for a **clearly defined audience**… make a case for user demand and product-market fit, and show how you will **reach, engage and onboard users**."
- **Advisors:** venture capitalists from BRI Venture and MDI Ventures. Both are Indonesian corporate VCs.
- **Who judges:** none are named this time. The last two CKB hackathons were judged by Fiber and CKB core developers (chenyukang, Hanssen, RetricSu, quake and others). Expect people who know hold invoices, how long a held payment can last, and Lightning better than you do.

## What past winners did

**[Gone in 60ms](https://talk.nervos.org/t/gone-in-60ms-fiber-network-infrastructure-hackathon-results/10671)**, the last Fiber hackathon (66 entries):
- **CLASP won overall** for completeness: a "closed loop" judges called "complete, demonstrable, and verifiable."
- **fiber-forge** won its category: "judges converged on completeness and execution."
- **FiberNuts** won its category and was praised for runbooks and for testing pending, failed and unknown payment states.
- **Fiber LSP Kit** was praised for clearly separating mocked from live.
- **The only stated negative:** entries that "leaned too heavily on AI, without that layer of human judgment."

**[Claw & Order](https://talk.nervos.org/t/claw-order-ckb-ai-agent-hackathon-results/10173)**, the AI-agent hackathon before that:
- **PactAgent** won with escrow for milestone-based work: a simple, relatable money problem.
- **CKB Lottery** placed for its "intuitive UI for average users."

The pattern: **winners pick one narrow problem and close the loop completely, with proof.** Clever mechanisms don't win on their own. None of the winners leaned on an academic argument.

**What those winners would likely build here:**
- CLASP's author: a polished consumer wallet or checkout that hides Fiber completely.
- KeyWay's author: email login with a Fiber node running in the browser, which solves onboarding.
- FiberNuts' team: a consumer ecash wallet with real deployment docs.

They'd all attack **onboarding** and **completeness**. Your PRD treats both as afterthoughts.

## The field right now (day 2)

- **Nobody is building an auction or fair-allocation product.** That's your real asset.
- **Hold invoices are already common.** BeatMe, Serio, Nyebrang, ZeroBreak, PagePay and FiberMeter all use hold-then-settle-or-cancel. Before that there was Fiber LSP Kit, plus quake's own Fiber Escrow and Fiber Game demos. Judges will not find "money is held, then released" novel by the time they reach you.
- **ZeroBreak overlaps directly:** event tickets plus hold invoices, with anti-scalping on its roadmap.
- **The bar is already high.** [BeatMe](https://github.com/daodudestiny56-netizen/beatme) has 148 commits, real testnet receipts and anti-abuse rules. [Nyebrang](https://github.com/bayusd/nyebrang) has a live demo, a video and business docs, aimed at Indonesian sellers (note the Indonesian VCs). [Serio](https://github.com/solutiono1/serio) and [LessonFare](https://github.com/GeiserX/lessonfare) have live apps and tables of what's real versus simulated.

## The criticism, worst first

### 1. "Nobody holds anyone's money" isn't true for the people you say you serve

- **Your demo:** the service runs the bidder node. So your three demo bidders are three wallets on your own server. A judge will say that's a custodian with extra steps, and they'll be right.
- **Your real users:** concert-goers and print buyers don't run Fiber nodes. Today a browser user has two options. One is fiber-js running in Chrome, which needs an on-chain channel opened with about 99 CKB reserved. The other is the hosted LSP, which is only in the v0.11 pre-release, with no public operator.
- **So the honest path is custodial**, which is the exact thing your pitch says you've removed.
- **"No on-chain transaction for anyone who loses" is false for any first-time bidder.** They must open a channel on-chain before they can bid at all. On Fiber today, almost every bidder is a first-time bidder.

This is the main hole. The PRD files it under "cold start… roadmap", but it isn't a roadmap item: it decides whether your headline claim is true.

### 2. Your diagnosis of why cheap things aren't auctioned is wrong

**Fees aren't the reason.**
- eBay auctions $1 items every day.
- Sellers of scarce, affordable things underprice **on purpose**: fairness, fan goodwill, and backlash. Oasis's 2024 dynamic pricing turned into a national scandal in the UK.
- Artists and small venues don't want the richest fan to win. They want the *real* fan to win.

**The "committed but never charged" idea already exists in fiat.**
- Card authorise-then-capture does exactly this. Stripe's manual capture holds funds for about 7 days, and releasing the hold costs the buyer nothing.
- Hotels and some auction sites already use it. Hold-invoice auctions have also been discussed on Lightning since 2020 ([BTCPay #1919](https://www.github.com/btcpayserver/btcpayserver/discussions/1919)).
- So "only expressible on a payment channel network" will be punctured by any VC on the panel.

**The defensible differences** are:
- no card or bank account needed;
- it works globally, including where cards are scarce;
- the winner can't reverse the payment (no chargebacks);
- the seller needs no merchant account.

Pitch those instead.

### 3. The product contradicts its own story

- **The problem statement:** "the person who wanted the thing most usually does not get it."
- **What a first-price auction does:** gives it to whoever *pays* most.
- For your chosen examples (concert tickets, workshop places, and especially clinic slots), that reads as "we built Ticketmaster dynamic pricing with crypto."
- **Drop clinic appointments now.** Auctioning medical appointments is ethically awful optics in front of judges.

### 4. Claims a technical judge will knock down

| PRD claim | Reality |
|---|---|
| "Private by construction" | The operator sees every bid. That's trust-the-operator privacy, the same as eBay. The operator holds every preimage and could also insert shill bids. |
| The NDSS-paper comparison ("the literature has been building elaborate machinery…") | That research exists to remove the *trusted auctioneer*. You *are* a trusted auctioneer. This line reads as arrogant and wrong to anyone who knows the field. **Cut it.** |
| "Lightning cannot natively denominate a bid in a stablecoin" | False. Taproot Assets channels have been on Lightning mainnet since 2024, and USDT on Lightning was announced in January 2025. |
| A losing bid costs "one routing fee" | It's actually **zero**: Fiber charges no fee when a payment fails. That's good news; use it. |
| Auto-expiry is "the safety net if our service dies" | The automatic release only fires shortly before the held payment's deadline. That's about 4 hours at best. The payer's node also adds random padding, so it can stretch to **about 14 days**. That's a bidder's money frozen for days, not a safety net. |
| The item and payment exchange "on the same stack" | Not atomic: you mint the Cell *after* settling. Say "delivered on CKB", not anything that implies a trustless swap. |

### 5. Mechanism bugs in the PRD

- **The preimage is contradictory.** Step 1 says "one random preimage per listing"; step 2 says "per-bid hash." With one preimage per listing, settling the winner reveals the secret for every bid. Per-bid is the only correct design, so fix the text.
- **The seller needs inbound liquidity equal to the sum of all bids, not the winning bid.** 50 bids of $40 means $2,000 of inbound capacity to sell one $40 item. The PRD never states this, and it's the real scaling wall.
- **There's a hard cap of 125 held payments per channel.** That's 125 concurrent bids per incoming channel, and the cap applies at every hop. State it.

### 6. The RUSD volatility argument contradicts your own design

- You're running 2–3 minute auctions; CKB doesn't move 15% in three minutes.
- The good news: Fiber holds can last hours, so the hold timeout doesn't cap your auction at minutes; only liquidity does.
- Either run real hour-long auctions and keep the stablecoin argument, or drop the argument. As written it undermines itself.

### 7. The market section is your biggest scoring risk, and it's the weakest part

- Concert-goers, artists and clinics have no CKB. The plan is two-sided crypto onboarding into a niche, aimed at people who never asked for it.
- The Kenya mentions (Kisumu, Machakos) are community *events*, not a user-acquisition channel.
- The PRD admits that three of the required deliverables "need work." With VCs advising, those documents carry real weight.

### 8. The demo plan undersells the one moment that matters

- **"No voiceover, no captions" is a mistake.** The killer frame, a balance that *didn't change*, is invisible unless someone explains it. To a judge, an unchanged number on screen looks like a database.
- **Show proof, not just a number:**
  - the bidder's payment status moving from `Inflight` to `Failed`;
  - the held amount (`offered_tlc_balance`) rising and then dropping back;
  - the `pending_tlcs` list (in `list_channels`) appearing and disappearing.
- **Judges must be able to bid themselves** on the hosted product. Right now they'd be clicking pre-funded server wallets. That has to be openly labelled as simulated.

### 9. Scope versus a solo builder

The plan covers:
- 3 Fiber nodes;
- a backend;
- a web app;
- minting the won item as a Cell;
- RUSD;
- three market documents.

All of that in 12 days, on a network whose issue tracker is dominated by stuck channels, against competitors already at 100+ commits. RUSD should be cut by default, not "if time runs short."

### 10. Smaller points

- **The spike is mostly already answered.** The test is `test_cancel_hold_invoice_fails_pending_tlcs` (Fiber v0.7.1+). It confirms that cancelling a held payment fails it back to the payer. Run your spike anyway; it should take about an hour, not an evening.
- **The Fair Exit Desk section is overweighted.** Keep one honest paragraph in the README.

## Scored against the nine criteria, as written

| Criterion | As written | Why |
|---|---|---|
| Functional completeness | Medium | Doable, but the bidders are simulated |
| User flow and experience | Medium | Clean flow, but bidder onboarding is unsolved |
| Relevance to Fiber and CKB | **High** | Best part: hold invoices plus the item as a Cell |
| Technical soundness | Medium | Overclaims and the preimage bug will cost points |
| User friendliness | Low | Real users can't bid |
| Market viability | **Low** | The core diagnosis and target user are wrong |
| Documentation | Medium-high | The honesty table is a strength |
| Practical usefulness | Low-medium | — |
| Further development | Medium | — |

## What I'd change to compete for 1st

1. **Reframe the product as fair drops for things that sell out.** Offer two modes on the same mechanism: a fixed-price **ballot**, where every entry is backed by held funds, a random draw picks the winners, and losers are never charged; and a sealed **auction** as the second mode. The ballot fixes "the richest wins" and still reduces bots, since every entry ties up real money. Be honest that one person can still enter many times, which identity checks would have to solve.
2. **Pick a crypto-native first market.** CKB creators doing Spore/DOB collectible drops that get botted on first-come-first-served, plus limited tickets for CKB community events. The item is already a Cell, the buyers already hold CKB, and "relevance to CKB" goes to maximum. Mention Southeast Asia and Africa as the next step.
3. **Solve onboarding visibly.** At least one bidder should be a real browser node (fiber-js plus JoyID; the Scryve Reads demo showed it's possible). The rest can be labelled as hosted demo wallets. That one real browser node is what keeps "never leaves the bidder" true.
4. **Cut every overclaim listed in section 4.** Lead with the absences instead: no refunds, no chargebacks, no card required, losers pay zero.
5. **Make the demo prove itself.** Narrate or caption it, show the proof panel from section 8, and let judges bid on the hosted app.
6. **Talk to 5–10 real sellers this week** (CKB creators, event organisers). Real quotes beat TAM and SAM numbers in front of VCs, and almost no competitor will have them.
7. **Freeze the scope:** CKB only, no RUSD. Go deep on edge cases: a no-bid-above-reserve run, a service restart mid-auction, a stuck payment.

Done this way, the idea is a credible top-3 contender because it's the only allocation product in the field. Built as written, expect a commendation at best.

I can turn this into a shareable page if that would help.

Sources:
- [Show Me the Use Case announcement](https://talk.nervos.org/t/show-me-the-use-case-fiber-network-product-hackathon-announcement/11371)
- [Gone in 60ms results](https://talk.nervos.org/t/gone-in-60ms-fiber-network-infrastructure-hackathon-results/10671)
- [CLASP winner post](https://talk.nervos.org/t/clasp-secure-permissioned-payments-for-fiber-overall-winner-of-fiber-network-infrastructure-hackathon/10676)
- [Claw & Order results](https://talk.nervos.org/t/claw-order-ckb-ai-agent-hackathon-results/10173)
- [FiberNuts post-hackathon](https://talk.nervos.org/t/fibernuts-after-the-hackathon-what-could-cashu-fiber-enable-on-ckb/10688)
- [Scryve: I read all 64 Fiber entries](https://scryvehq.com/article/fiber-hackathon-who-wins-my-pick-mtel)
- [Fiber issue #1723](https://github.com/nervosnetwork/fiber/issues/1723)
- [Scryve Reads Fiber + JoyID demo](https://talk.nervos.org/t/scryve-reads-a-demo-on-pay-as-you-read-with-fiber/10304)
- [Fiber-js in a browser extension](https://talk.nervos.org/t/using-fiber-js-in-a-browser-extension/10323)
- [BTCPay auction discussion #1919](https://www.github.com/btcpayserver/btcpayserver/discussions/1919)
- [Hold invoices (Bitcoin Optech)](https://bitcoinops.org/en/topics/hold-invoices/)
- [Tether on Lightning](https://lightning.engineering/posts/2025-01-30-Tether-on-Lightning/)
- [Taproot Assets on Lightning](https://lightning.engineering/posts/2024-07-23-taproot-assets-LN/)
- [ZeroBreak](https://github.com/nghiadang391/ZeroBreak), [BeatMe](https://github.com/daodudestiny56-netizen/beatme), [Nyebrang](https://github.com/bayusd/nyebrang), [Serio](https://github.com/solutiono1/serio), [LessonFare](https://github.com/GeiserX/lessonfare)