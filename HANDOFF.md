# HANDOFF: Fiber agent auction

**For any agent continuing this work.** Read this file first. Then read `KICKOFF.md` (the owner's rules) and `docs/PRD.md` + `docs/BUILD-PLAN.md` (the approved plan). Update this file each time you finish a feature: add the entry to the log at the bottom, and correct the status, next-step and known-issue sections.

Last updated: 17 Dec 2026

---

## 1. What this is (one paragraph)

When AI inference is congested, AI agents bid for queue priority. A uniform-price auction runs every 10 s (only when requests are queuing). Each winning request is paid with a **Fiber hold invoice** (CKB testnet) that settles only when the answer is delivered. The market holds the secret K and gives the provider only H = sha256(K), so the provider can't be paid without delivering. A provider failure means the invoice is cancelled and the agent pays nothing. Every round's bids and outcomes go into a signed, hash-chained public log, whose Merkle roots are anchored on CKB L1. The owner approved the PRD and build plan on 13 Dec 2026 ("approved, build it"). Target: demo-ready by 1 Mar 2027.

## 2. Owner's standing rules (from KICKOFF.md, do not break)

- **Commit locally, one commit per finished feature, without asking. NEVER push** (there is no remote).
- **Never commit** `.data/`, keys, secrets or `.env` files. `.gitignore` covers `.data/`.
- **Currency and network:** CKB testnet. Fiber **v0.10.1** on every node; never mix with v0.11.
- **Do not touch Handoff:** the owner's other project (`..\ckb_fiber_product_hackathon\handoff`), its AWS server 51.21.54.215, its nodes and its funds. Reading its code for patterns is fine.
- **Privacy:** never put the owner's personal info in searches or requests.
- **Clones:** outside repos go into `C:\Users\HP\Documents\people\hackathons\`.
- **No changes** to PC power or sleep settings.
- **No spending without asking.** Approval for a cloud VM (~$10–20/month), Vast.ai GPU hours (~$0.50/h) and under $5 of API credit is **still pending**. Everything so far is free (testnet faucet, public APIs, a local CPU model).
- **Defaults in effect:**
  - target date 1 Mar 2027;
  - the repo stays local and private;
  - reserved lanes (PRD §4.4) are built only after the core works.

## 3. Map of the repo

| Path | What it is | Status |
|---|---|---|
| `research/A–E` | Research behind the PRD: hackathon fit, competitors, Fiber spike plan, user validation, congestion evidence | done |
| `docs/PRD.md`, `docs/BUILD-PLAN.md` | Approved plan (milestones M0–M13) | done |
| `src/market/auction.mjs` | Pure round clearing (`clearRound`) + `basePrice` | done, tested |
| `src/market/engine.mjs` | Queues, slots, rounds, the pay-on-delivery state machine, restart reconcile | done, tested with the mock |
| `src/market/log.mjs` | ed25519-signed, hash-chained round log + `verifyLog` | done, tested |
| `src/market/server.mjs` | HTTP API (agents, public audit, SSE, admin) + static dashboard | done; integration-tested (test/sdk-server.test.mjs); running |
| `src/market/main.mjs` | Starts the market from `config/demo.json` | done; boots live (`demo.mjs start market`) |
| `src/fiber/rpc.mjs` | JSON-RPC client for fnn (hold invoices, payments, balances) | written; used by the node scripts |
| `src/fiber/mock.mjs` | In-memory hold-invoice fake, **tests only** | done |
| `src/provider/adapter.mjs`, `main.mjs` | Sidecar in front of llama.cpp: `/v1/serve` (measures TTFT), `/admin/fault` (crash, hang, empty) for chaos | done, run live (real answers in 1.6–2.8 s for 40 tokens) |
| `scripts/demo.mjs` | Start, stop and check the llama servers, adapters and market (`start` / `stop` / `status` / `logs <svc>`; pid files and logs in `.data/run/`) | working |
| `src/agent/sdk.mjs` | Agent SDK: submit + bid, checks the invoice on its own node, pays within its caps, verifies the receipt, confirms refunds. Also the budget-pacing autobidder | done; integration-tested with the fake; **live test pending** (check `parse_invoice` shape) |
| `src/agent/cli.mjs` | `node src/agent/cli.mjs agent1 ask "q" --bid 0.05`, `... balance` | written |
| `scripts/replay.mjs` | Load replay: 3 agents, Poisson arrivals scaled by the measured congestion curve | written, **not yet run** |
| `src/monitor/*` | Congestion monitor (OpenRouter endpoint uptime + Claude status page every 5 min → `.data/monitor/monitor.db`, `profile.json`) | done, tested, **running** |
| `src/anchor/*` | CKB anchors: Merkle root of log ranges in a cell chain (format FAA1), provider stats, verifier | done, tested on testnet |
| `src/anchor/service.mjs` | The market's anchoring loop (own key `.data/market/anchor-ckb.key`, own chain; self-funds from the faucet) | done; running inside the market |
| `scripts/chaos.mjs` | Live chaos tests: crash, hang, empty, unpaid, market restart; each checks the agent's balance is restored to the shannon | written, not yet run |
| `scripts/nodes.mjs` | Install, start, stop, fund and connect this project's 6 Fiber nodes | working |
| `scripts/spike.mjs` | M0 spike experiments e1–e5 (settle, cancel, concurrency, latency, 10 s loop) | written, **not yet run** (needs channels) |
| `scripts/verify-anchors.mjs`, `scripts/anchor-demo.mjs` | Verify anchors against the log; standalone anchor demo | done |
| `config/demo.json` | Topology, prices (shannons), agent profiles. Committed, no secrets | written |
| `dashboard/` | Live market dashboard served by the market at http://127.0.0.1:8400/ (price chart, providers with demo fault buttons, live requests, proof panel with invoice/TLC/balance/preimage checks, rounds, anchors, auction vs fixed price). `/?demo=1` runs on `fixture.json` (made by `scripts/gen-fixture.mjs`) | done; checked with a fake DOM and curl, **not yet looked at in a real browser** |
| `.data/` (git-ignored) | Fiber binaries and node data, keys, DBs, models, llama.cpp, logs | — |

## 4. How to run things (Windows PC, Git Bash or PowerShell, from the project root)

```bash
npm install                            # once (dependency: @ckb-ccc/core)
npm test                               # 43 unit + integration tests, no network needed
node scripts/nodes.mjs status          # are the 6 Fiber nodes up? L1 balances, channels
node scripts/nodes.mjs start           # start all nodes (after a reboot or sleep)
node scripts/nodes.mjs topology        # open any missing channels, one at a time (slow: on-chain)
node scripts/nodes.mjs channels        # balances and pending TLCs per node
node src/monitor/main.mjs run          # congestion monitor (keep it running; restart after a reboot)
node src/monitor/main.mjs report       # writes .data/monitor/profile.json + report.md
```

**Nodes and ports** (`src/common/topology.mjs`; chosen to avoid Handoff's local 8227–8238):

| Node | RPC | P2P | Role |
|---|---|---|---|
| hub | 8411 | 8412 | the market's routing hub |
| provA | 8421 | 8422 | provider A |
| provB | 8431 | 8432 | provider B |
| agent1 | 8441 | 8442 | demo agent |
| agent2 | 8451 | 8452 | demo agent |
| agent3 | 8461 | 8462 | demo agent |

**Other services:**
- market: 8400
- provider adapters: 8501 and 8502
- llama.cpp servers: 8601 and 8602

**Wallets and funding:**
- Each node was funded with 10,000 testnet CKB from the faucet API: `POST https://faucet-api.nervos.org/claim_events`, which needs no captcha; `nodes.mjs fund` uses it.
- Node keys and the password are in `.data/fiber/`.

## 5. Current live state (17 Dec)

- **Fiber nodes:** all 6 installed and funded. They must be restarted after the PC sleeps (`nodes.mjs status`, then `start`).
- **Channels:** only **hub→provA (2,000 CKB) is ChannelReady.** Still missing:
  - hub→provB;
  - agent1→hub, agent2→hub, agent3→hub (1,500 CKB each).

  The last `topology` run stopped because agent1's node was unreachable (the PC probably slept). Re-run `node scripts/nodes.mjs topology`; it skips ready channels and reopens aborted ones.
- **Model:** `.data/models/qwen2.5-0.5b-instruct-q4_k_m.gguf` is complete (491,400,032 bytes; SHA-256 `74a4da8c…a7d9db` matches the official LFS checksum).
- **Services:** `node scripts/demo.mjs start` launches llama-provA (port 8601, 1 slot), llama-provB (8602, 2 slots), both adapters and the market. They must be restarted after the PC sleeps.
- **llama.cpp:** the b13171 Windows CPU build is unzipped in `.data/dl-llama/` (`llama-server.exe`).
- **Monitor:** running since 13 Dec (gaps while the PC slept). It needs 3+ days for a "measured" profile; until then the replay uses the flagged fallback (official peak windows).
- **Anchor test chain** (from the anchor module's own test): testnet txs `0xec2ff5fc…3eea30` and `0xfde432e8…23abb11`. The market will use a separate chain.

## 6. Milestone status (build plan IDs)

| # | Milestone | Status |
|---|---|---|
| M0 | Fiber spike (e1–e5) | harness written; **blocked on channels** |
| M1 | Congestion monitor | ✅ done (committed), running |
| M2 | Auction engine | ✅ done (committed) |
| M3 | Payment loop | ✅ in the engine, tested with the mock; **live test pending** |
| M4 | Provider adapter | ✅ done (committed), real inference verified |
| M5 | Agent SDK + autobidder + CLI | ✅ done (committed), integration-tested; live run pending |
| M6 | Dashboard | ✅ done (committed 17 Dec); needs a visual check in a browser |
| M7 | CKB anchors | ✅ done (committed); the market's anchor service is running |
| M7b | Append-only type script (Rust) | ❌ not started (should). Note: deploying a script binary costs about its size in CKB |
| M8 | Biscuit-scoped market control | ❌ not started (should) |
| M9 | Load replay + chaos tests | both written (committed), not yet run live |
| M10 | Reserved lanes | ❌ (could; only after the core works) |
| M11 | Encrypted-answer mode | ❌ (could) |
| M12 | Judge kit | ❌ |
| M13 | README, docs, demo video | ❌ (no README yet) |

## 7. Next steps, in order

1. Finish the channels (`nodes.mjs topology`).
2. **Run the M0 spike** (`node scripts/spike.mjs e1`, then e2, e3, e4, e5 10) and write `spike/RESULTS.md`. **Gate 1:**
   - hub lock latency p90 ≤ 5 s;
   - 20 concurrent holds don't stall.
3. Commit the spike harness + node scripts with the spike results. agent SDK + CLI; market server + main + anchor service.
4. **Live end-to-end:** market + 2 providers + `agent/cli.mjs ask`. Check that `parse_invoice`'s output shape matches the SDK (`invoice.amount`, `invoice.data.payment_hash`). Then run `replay.mjs` for an hour. This is **Gate 2**: every request ends Settled or Cancelled, and balances reconcile.
5. M6 dashboard:
   - a price chart per round;
   - the queue and published bids;
   - a proof panel from `/v1/proof/:id`;
   - anchors with explorer links;
   - a "kill provider" button using `/v1/admin/fault`.
6. M9 chaos script, M12 judge kit, M13 README (real-vs-simulated table, honest limits from PRD §4.6, runbook).
7. The "should" items (M7b, M8), then the "could" items if there's time.

## 8. Known issues and lessons (read before debugging)

- **Use `https://testnet.ckb.dev/` for nodes, not `testnet.ckbapp.dev`.** The template default `testnet.ckbapp.dev` times out on large responses: the 2.3 MB genesis block that channel funding reads took over 60 s. As a result, every channel funding failed with "error decoding response body". `nodes.mjs install` now rewrites `ckb.rpc_url` accordingly.
- **Open channels one at a time.** `topology` waits for ChannelReady and reopens aborted fundings. `open_channel` needs the peer's Init handshake first ("feature not found" → retry after a few seconds).
- **Fiber never auto-cancels a `Received` hold.** The market must cancel at its own deadline. Always pass `tlc_expiry_limit` on `send_payment`, or funds can be locked for days (research/C §3.3).
- **Settle and cancel are allowed only on the provider's node.** 125 pending TLCs per channel direction. TLC updates on one channel are serialised.
- **Don't poll fnn RPC tighter than about 200 ms** (HTTP 429, Fiber #1742).
- **CCC 1.25:** `ClientPublicTestnet.open()` returns an owner; call `dispose()` or the process never exits (handled in `src/anchor/anchor.mjs`).
- **The PC sleeps.** Nodes and the monitor stop and must be restarted. Short disconnects can force-close channels (#1791). This is why the PRD wants a VM, whose spend is pending approval.
- **The OpenRouter keyless API returns no latency fields,** so the congestion index is uptime-only for now.
- **Git warns about LF→CRLF.** Harmless.

## 9. Decisions still waiting on the owner

- **Spending:** the VM, Vast.ai GPU hours and API credit (see §2).
- **Interviews** (research/D): does the owner send them, or does the agent draft them? Planned after 18 Dec.
- **"New projects only" rule:** ask the organisers of the next Nervos hackathon before building in public.

---

## Log (newest first)

- **17 Dec:** Committed the market server, main, agent SDK and CLI, anchor service, load replay and chaos script. Added 6 integration tests (real HTTP server + SDK + Fiber fake): 43 tests pass. The market is running on :8400. Channels hub→provA and hub→provB are ready; the agent channels are opening.
- **17 Dec:** M4 done: the provider adapter answers real questions through llama.cpp (Qwen2.5-0.5B, CPU), measures TTFT, and refuses requests without the market's token. Added `scripts/demo.mjs`. The model download was completed and checksum-verified.
- **17 Dec:** Created this HANDOFF.md at the owner's request. Found the PC had slept: nodes restarted, but the topology run had stopped with only hub→provA ready.
- **13 Dec:**
  - Found and fixed the channel-funding failure by switching the nodes' CKB RPC to testnet.ckb.dev.
  - Wrote these, all uncommitted:
    - the provider adapter;
    - the agent SDK and CLI;
    - the market server and main;
    - the anchor service;
    - the load replay;
    - `config/demo.json`, with prices lowered to 0.02–0.03 CKB base so the agent channels last about a day of replay.
  - Committed the congestion monitor (88d35a7) and CKB anchors (5a2e8c5); 37 tests pass.
  - Committed the auction engine (c3fec0b).
  - Installed and funded 6 Fiber nodes.
  - Owner approved the PRD and build plan.
- **13 Dec, before approval:** Research A–E, PRD and build plan (5481c7b); kickoff and context (118ea46).
