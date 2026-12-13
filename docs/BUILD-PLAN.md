# Build plan: Fiber agent auction (draft for approval)

Draft 1, 13 Dec 2026. It goes with `docs/PRD.md`. **Nothing starts until the owner approves both documents.**

## Ground rules (from KICKOFF.md)

- **Commits:** one local commit per finished feature, without asking. **Never push** until the owner gives a remote.
- **Never commit** `.data/`, keys, secrets or `.env` files. `.gitignore` already covers these.
- **Currency and network:** CKB testnet. Fiber **v0.10.1** on every node, pinned by version, never mixed with v0.11.
- **Our own infrastructure only.** New nodes, new keys, new wallets. **Handoff's AWS server (51.21.54.215), its nodes and its funds are never touched.**
- **Outside repos** are cloned into `C:\Users\HP\Documents\people\hackathons\`. The Fiber source is already there (`fiber-src`, `fiber-v0.10.1`).
- **No changes** to PC power or sleep settings. Anything that must run unattended goes on the VM.

## Stack

- **TypeScript on Node 22** for the market, the SDK, the provider adapter and the monitor. SQLite for state.
- **Dashboard:** a small web app (Vite), with live updates over server-sent events.
- **CKB L1:** CCC (`@ckb-ccc/core`) for transactions. The optional type script is written in Rust with `ckb-std`.
- **Fiber:** JSON-RPC to `fnn` v0.10.1, using keep-alive clients and the `pubsub` WebSocket instead of tight polling (Fiber issue #1742).
- **Models:** llama.cpp (CPU, provider A) and vLLM (GPU, provider B), both behind an OpenAI-compatible API.

## Milestones

Each milestone ends with a local commit. The days are working days of build time. Gates are where we stop and check.

### Phase 0: prove the risky parts (after approval, before 18 Dec only if it doesn't disturb Handoff; otherwise from 19 Dec)

| # | Milestone | What "done" means | Days |
|---|---|---|---|
| **M0** | **Fiber spike** (research/C, E0–E5) | On fresh testnet nodes (agent, hub, provider):<br>• hold settle works<br>• cancel returns the balance exactly<br>• 20 concurrent holds clear<br>• 50-payment latency is measured, hub vs direct<br>• a 30-minute loop of 10 s payments runs<br>Results go in `spike/RESULTS.md` with the raw CSVs. | 2 |
| **M1** | **Congestion monitor** (research/E, track A and later B) | A script on the VM polls OpenRouter's per-provider endpoint data and the status pages every 5 minutes, into SQLite. It writes a daily hour-of-week chart. It must run for at least 7 days before the demo data is used. | 0.5 |

**Gate 1:**
- Lock latency through the hub must have p90 ≤ 5 s.
- 20 concurrent holds must not stall.

If either fails, we switch the demo to direct agent↔provider channels and update the PRD before going on.

### Phase 1: the core loop (Jan 2027, weeks 1–2)

| # | Milestone | What "done" means | Days |
|---|---|---|---|
| **M2** | **Auction engine** | A queue per model. Instant dispatch when a slot is free. A round every 10 s when congested. Clearing price = highest losing bid or the reserve. The round record is written as signed JSON. Unit tests cover:<br>• no bids<br>• all bids below the reserve<br>• fewer bids than slots<br>• ties (earliest wins)<br>• a bid raised between rounds<br>• a withdrawn bid | 2 |
| **M3** | **Payment loop** | Per winner:<br>• create K and H<br>• the provider's hold invoice<br>• the agent pays<br>• wait for `Received`<br>• dispatch<br>• settle or cancel<br><br>The deadline cancel is the market's own, because Fiber never auto-cancels. `tlc_expiry_limit` is always set. There is a full state machine:<br>• `Queued`<br>• `Won`<br>• `Invoiced`<br>• `Locked`<br>• `Serving`<br>• `Delivered`<br>• `Settled`<br>• `Cancelled`<br>• `Unpaid` (the winner didn't pay in time, so the slot goes to the next bid)<br>• `Unknown` (reconciled on restart)<br><br>K is kept out of the hub node. | 3 |
| **M4** | **Provider adapter** | A small sidecar in front of llama.cpp or vLLM. It declares N slots, receives dispatched requests, and returns answers with time to first token and token counts. It also runs the Fiber invoice side. | 1.5 |
| **M5** | **Agent SDK and autobidder** | The agent calls `chat()` with a bid and a deadline. Hard caps per request and per hour act as the human checkpoint. The SDK pays automatically within the caps and refuses above them. The autobidder paces bids to a budget, as in the paper. A CLI is included. | 2 |

**Gate 2:** three agents and two providers run end to end on testnet for an hour, with the replayed load. Every request ends `Settled` or `Cancelled`. Balances reconcile to the shannon.

### Phase 2: proof and trust (Jan week 3 to Feb week 1)

| # | Milestone | What "done" means | Days |
|---|---|---|---|
| **M6** | **Dashboard** | Shows:<br>• the clearing-price chart<br>• the queue<br>• each round's published bids<br>• the proof panel (payment status, `pending_tlcs`, invoice status, all read from the nodes themselves)<br>• provider stats<br>• the comparison with a fixed priority price | 3 |
| **M7** | **CKB anchor and reputation** | Every 10 minutes, the Merkle root of the round log goes into a cell linked to the previous one. A verify script checks the log against the chain. A provider reputation cell is updated. | 2 |
| **M7b** | *(Should)* **Append-only type script** | A Rust script enforces sequence + 1, the link to the previous root, and the market's signature. Tests run in `ckb-testtool`. | 2 |
| **M8** | *(Should)* **Biscuit-scoped control** | The market settles and cancels through a token limited to invoices on each provider node. It is checked to be refused for payments. | 1 |
| **M9** | **Load replay and chaos tests** | The agents' request rate follows the M1 curve. Scripted tests cover:<br>• a provider killed mid-answer: cancel, and a balance check<br>• an agent that doesn't pay in time<br>• a market restart mid-round, reconciled from the nodes<br>• the hub's 125-slot cap reached<br>• a short hub outage | 2 |

### Phase 3: optional extras, then finish (Feb weeks 2–4)

| # | Milestone | What "done" means | Days |
|---|---|---|---|
| **M10** | *(Could, owner decision)* **Reserved lanes** | Standing bids in CKB per hour. Each round, uniform clearing and a plain invoice paid by the winner. Losing a lane never interrupts a running answer. | 2 |
| **M11** | *(Could)* **Encrypted-answer mode (b′)** | The provider's secret encrypts the answer, and the agent decrypts with the key it learns on settle. | 2 |
| **M12** | **Judge kit** | A Docker compose file with a funded agent node, the SDK and a one-line demo. A hosted page with our demo agents clearly labelled. | 1.5 |
| **M13** | **Docs and demo** | Includes:<br>• the README, written plainly<br>• the real-vs-simulated table<br>• the honest limits<br>• a runbook (start, fund, recover a stuck channel)<br>• the architecture diagram<br>• the interview evidence (with consent)<br>• a narrated, captioned video of about 3 minutes | 3 |

**Totals:**
- Must items: about **22 working days**.
- With every should and could item: about **31 days**.
- Against a demo-ready date of **1 Mar 2027**, that leaves slack for Fiber trouble. Stuck channels have been the most common problem on this network.

## User validation (runs alongside, not after)

Plan and scripts are in `research/D-user-validation.md`.
- **Who:** 3 agent developers, 2 GPU hosts, 1–2 small providers, 1–2 x402/L402 builders.
- **When:** from 19 Dec, after the Handoff deadline, through mid-January.
- **Gate 3, by the end of January:** the A1/A2 results decide whether we continue as planned or pivot the engine (PRD section 11). Any host who says yes is invited to be provider C.

## Testnet budget and costs

| Item | Amount |
|---|---|
| Testnet CKB (faucet), for channels, reserves and slack | about 10,000 CKB (research/C §5.2) |
| Cloud VM for the market, hub and monitor | about $10–20 a month, **owner approval needed** |
| Vast.ai GPU for provider B | about $0.50/h, tests and demo only, **owner approval needed** |
| Active congestion probes (track B) | under $5 in total, with a hard $10 cap per key, **owner approval needed** |

## Top risks

| Risk | Mitigation |
|---|---|
| Channels force-close after short disconnects (#1791), or a channel's queue gets stuck (#1561) | The hub and providers run on the VM. Spare funded nodes. Channels opened a day early. A runbook for recovery. |
| No congestion during the live demo | The replay of measured data, labelled as such. Peak-hour live runs recorded in advance. |
| Interviews kill A1/A2 | Pivot to "a fast lane on any rate-limited API". The engine carries over. |
| The next hackathon has a different theme, or a "new projects only" rule | Ask the organisers early. Keep the repo private. The Spark grant is the fallback. |
| Judges see a "5th AI paywall" | The auction and the proof panel come first in the demo. Use the "must not claim" list (PRD section 6). |
| A Fiber v0.11 release mid-build | Stay on v0.10.1 until after the event. |

## First steps once approved

1. Create the VM (after the owner approves it) and start the M1 monitor at once, because it needs 7+ days of data.
2. Run the M0 spike on fresh local nodes and write up `spike/RESULTS.md`.
3. Draft the interview outreach from research/D for the owner to send.
