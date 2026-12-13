# Kickoff: Fiber agent auction (the revamped auction)

Read this whole file, then the five files in `context/` (in order), before doing anything.

## What this is

The owner's first idea, a sealed-bid auction for scarce items on CKB's Fiber Network, was judged too weak and set aside (context/01, 02). The owner then asked for a revamp: keep the auction at the centre, but aim it at **fast, small, frequent payments** (cents per hour, paid per minute or per second) for a **resource that AI agents would compete for** (context/03).

The result was the **agent inference auction** (context/04): agents keep a standing bid in cents per hour for priority on scarce AI inference capacity, a uniform-price auction runs every few seconds, and winners pay in tiny Fiber payments. The verdict (context/05) says what has to change to make it a winner. **Build the improved version, not the first proposal.** In short:

1. **Sell priority per request** (queue position), not seconds of a GPU slot. Bumping an agent mid-answer wastes work.
2. **Give Fiber an essential role:** each request is paid with a **hold invoice that settles only when the answer arrives** ("pay on delivery for compute"). An unfinished request costs the agent nothing. The micropayment stream (per-interval bids) sits on top.
3. **An independent market across 2–3 providers**, with every round's bids published, so a provider can't shill-bid.
4. **Real congestion evidence** (overload / 429 rates of popular inference APIs at peak), so the auction is needed, not staged.
5. **A role for CKB L1:** round receipts or a provider reputation record on chain.
6. Pitch rounds as 10–30 s, not "per second" (Fiber payments take ~2.5 s through a hub).
7. **User validation early:** talk to independent GPU hosts / small inference providers and agent developers. Real quotes matter to the judges.

## First tasks for the new chat

Use parallel agents (the owner asked for many agents with clear, separate tasks). Suggested split:

- **Research agent A:** which hackathon(s) this fits (an agent or infrastructure hackathon; check what CKB/Nervos, Fiber and agent-payment hackathons are open or upcoming, with dates and judging criteria). Report deadlines.
- **Research agent B:** competitors and prior art. Fiber pay-per-call AI gateways (FiberStream Pay, FiberTap, fiber-ai-meter, PayPerSecond), x402/L402, Inference Auctions paper (arXiv 2609.40070), Liquid Inference, Vast.ai interruptible bidding, Lightning Pool, OpenRouter. What each misses.
- **Research agent C:** Fiber technical spike plan. Hold invoices for per-request pay-on-delivery, payment speed, max pending TLCs per channel, how agents run a Fiber node (fiber-js, Docker node), costs.
- **Research agent D:** user-validation plan. Who to interview (GPU hosts, inference resellers, agent developers), a Mom-Test style script, where to find them.

Then write a PRD (problem, users, mechanism, demo, what's real vs simulated, scope for the deadline) and a build plan, and check both with the owner before building.

## Standing rules from the owner

- **Commit locally, one commit per finished feature, without asking.** Never push until the owner gives a remote.
- **Never commit** `.data/`, keys, secrets or `.env` files.
- **Currency:** CKB (testnet) unless the owner says otherwise.
- Treat the owner's personal information as private: never put it in searches or requests to outside services.
- Clone any outside repos into `C:\Users\HP\Documents\people\hackathons\`, not the home folder.
- Do not change PC power or sleep settings.

## Do not touch Handoff

The owner's current hackathon project is **Handoff** (pay-on-delivery for social-commerce sellers, in `..\ckb_fiber_product_hackathon\handoff`), deadline 18 Dec 2026, with a live pilot running on its AWS server (51.21.54.215) and its Fiber nodes. **Do not use, restart or reconfigure that server, its nodes, or its funds** for this project without asking the owner first. This project needs its own nodes and wallets.
