## The auction idea: a short recap

**What you pitched (6 Dec): Fiber Auction.** A sealed-bid auction for scarce, affordable things. Every bid is a Fiber hold invoice: the winner's payment is completed and every losing bid is released without ever being charged. Your headline was "every bid is backed by real money and nobody ever holds anyone else's."

**My verdict.** The idea was real and nobody else in the field had it. As written, though, I expected a commendation at best. The main reasons:
1. **"Nobody holds the money" wasn't true.** Your server ran the bidders' nodes. Real users would also need to open a channel on-chain before their first bid, so "losers pay nothing on-chain" was false too.
2. **The diagnosis was wrong.** Sellers of scarce things underprice on purpose, for fairness and goodwill. Fees aren't the reason. Card "authorise then capture" already does "committed but never charged".
3. **It contradicted its own story.** You said the person who wants it most should get it, but an auction gives it to whoever pays most. Clinic slots were bad optics.
4. **Claims a technical judge would knock down:**
   - "private by construction", when the operator sees every bid;
   - the comparison with the academic auction papers;
   - "Lightning can't do stablecoins";
   - auto-expiry as a safety net.
5. **Design bugs.** One secret per listing instead of one per bid. The seller needs incoming capacity equal to the sum of all bids, not just the winning one. There's a cap of 125 held payments per channel.
6. **The market case was weakest** exactly where three of the nine criteria are business tests and VCs are advising.

I first suggested reworking it into "Fair Drop" (a ballot plus an auction for CKB collectible drops). You decided a patched idea wasn't worth it, and we switched to Handoff.

**Projects in the same lane.** No one was building an auction itself. These were the nearest:

| Project | How it relates to the auction | How it differs |
|---|---|---|
| **ZeroBreak** (closest) | Event tickets using hold invoices, with anti-scalping on its roadmap. Same audience (scarce tickets) and the same mechanism. | It's a ticket sale, not price discovery by bidding. |
| **BeatMe, Serio, Nyebrang, PagePay, FiberMeter** | Same core trick: hold the money, then either complete or cancel the payment. Judges would see "money held, then released" several times before reaching yours. | Different uses: Serio is escrow plus a credential recorded on CKB, with the platform holding the release key. Nyebrang is for Indonesian sellers. PagePay and FiberMeter charge per use. None allocates scarce items. |
| **Fiber LSP Kit, plus quake's Fiber Escrow and Fiber Game demos** (earlier) | Hold invoices shown off by the core team themselves. | Demos and infrastructure, not a consumer product. |
| **Lightning hold-invoice auctions** (BTCPay discussion #1919, 2020), plus card authorise-then-capture | The exact "commit funds, release the losers" idea, already discussed and used elsewhere. | Not on Fiber or CKB. This is why "only possible on a payment channel network" wouldn't survive a VC's questions. |

**Why that mattered.** Your unique angle was allocation (deciding who gets a scarce thing). The mechanism underneath it was already common, so the mechanism couldn't be the headline.

---

Back to the build. **The automatic return (item 5) works now:**
- **Fiber had already done its part.** At 06:49 UTC, right on schedule, the seller's node failed order 6's payment back to the hub.
- **The bug was ours.** The app kept counting the already-removed payment as held, so the order stayed "Locked".
- **The fix, committed as 529dc15 and deployed:** after the server restart, order 6 moved to **Expired** ("held payment returned to the buyer"), and its delivery-fee hold was cancelled too.
- **One wrinkle remains.** The hub is still holding the buyer's side because the buyer's browser node has been offline. It passes the money back as soon as that browser reconnects, which is normal Fiber behaviour.

Next I'm re-running the full test against the server, to re-check the offline-queue step that failed when the PC slept.

---

## The auction idea, explained

**What it was.** "Fiber Auction" was a sealed-bid auction for scarce, affordable things: concert seats, 50 prints, 12 workshop places. The line was: *"every bid is backed by real money and nobody ever holds anyone else's."*

**The problem it targeted.**
- Scarce things sell first-come-first-served, so bots grab them and resell at a markup.
- An auction would be fairer, but a bid only counts if money backs it.
- Backing 50 bids normally means someone holds 50 deposits and refunds 49 of them. On-chain, those fees cost more than a $40 ticket.
- Your argument: that is why cheap things never get auctioned. Auctions have a "price floor".

**How it worked on Fiber.**
1. The seller lists an item with a reserve price and a closing time.
2. Each bid is a hold invoice. The bidder's money is locked in their channel but not sent, so it is "committed but still theirs".
3. Bids are sealed: everyone sees how many bids there are, never the amounts.
4. At close, the highest bid is completed (`settle_invoice`) and the seller is paid. Every losing bid is cancelled (`cancel_invoice`). The losers were never charged, so there is nothing to refund.
5. The winner receives the item as a CKB Cell, so they actually own it.
6. Optionally, bids are in RUSD so a multi-day auction isn't skewed by CKB's price moving.

**The demo moment.** The losing bidders' balances never change.

**Why we dropped it** (the short version of my verdict):
- **Custody.** The server ran the bidders' wallets, so "nobody holds the money" wasn't true. Real users would also need an on-chain channel before their first bid.
- **The diagnosis.** Fees aren't why cheap things aren't auctioned. Sellers underprice on purpose, for fairness. Card "authorise then capture" already does "committed but not charged".
- **The story.** An auction gives the item to whoever pays most, not to the biggest fan. That reads like Ticketmaster's dynamic pricing.
- **Overclaims.** "Private by construction", the comparison with the academic papers, "Lightning can't do stablecoins", and auto-expiry as a safety net. Plus the secret-per-listing bug.
- **Market case.** Concert-goers and clinics hold no CKB, and market fit is what three of the nine criteria score.
- **What survived:** no one else was building an auction or allocation product, and hold invoices are a perfect technical fit. The closest neighbour was ZeroBreak (tickets plus hold invoices). Hold-then-release itself was already common (BeatMe, Serio, Nyebrang, PagePay, FiberMeter).
- **Where it led.** Handoff keeps the auction's best part, money committed but never taken, and puts it where the pain is real and measured: pay on delivery.

---

Back to the build. Next is re-testing the automatic return with the new code. The order lives on the server, so the test still counts even if this PC sleeps. If the local run dies, I'll check the order's status over SSH later.