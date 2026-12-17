# M0 Fiber spike: results (17 Dec 2026)

Run on this project's own six Fiber **v0.10.1** nodes on CKB **testnet** (one PC, nodes on 127.0.0.1, CKB RPC
`https://testnet.ckb.dev/`). Topology: each agent has a private 1500 CKB channel to the hub, and the hub has a
public 2000 CKB channel to each provider. So every payment is two hops: agent → hub → provider, the same path the
market uses. The raw output of every run is in `spike/results/*.json`. To rerun: `node scripts/spike.mjs e1` … `e5 10`.

## Gate 1: PASSED

| Gate 1 criterion (BUILD-PLAN M0) | Result |
|---|---|
| A hold invoice locks, settles with K, and the payer's receipt equals K | ✅ E1 |
| Cancel refunds the payer to the shannon | ✅ E2 (balance before = after = 140,000,000,000 shannons) |
| Lock time p90 ≤ 5 s through the hub | ✅ **144 ms** p90 sequential (E4); 751 ms p90 with 20 at once; 3.99 s p90 with 100 at once |
| 20 concurrent holds do not stall | ✅ 20/20 locked within 876 ms; **100/100** within 4.3 s (200 TLCs pending on the hub) |
| 10 min loop: a payment every 10 s plus a hold every 30 s, no failures | ✅ E5: 60/60 payments and 20/20 holds, 0 failures |

## Experiments

**E1: settle** (agent1 → provA, 1 CKB). While the hold was locked, the payer's payment showed `Inflight` with 1 pending TLC (1.001 CKB held, including the
hub's fee). A wrong preimage was refused by the provider node (`settle_invoice: Hash mismatch`). Settling with K took
115 ms to reach `Success` on the payer, whose `payment_preimage` equals K. The fee was 0.001 CKB (the hub's 0.1%). The
provider gained exactly 1 CKB.

**E2: cancel** (agent2 → provB). `cancel_invoice` → the payer's payment shows `Failed` / `InvoiceCancelled` 124 ms later. The
balance was restored to the shannon. Settling after the cancel is refused (`Invoice is already cancelled`). Fiber charges no fee on failure.

**E3: concurrency.** All n holds are opened at once, then the evens are settled and the odds cancelled.

| n | all locked after | lock p50 | lock p90 | hub pending TLCs at peak | balances reconcile |
|---|---|---|---|---|---|
| 20 (agent1 → provA) | 876 ms | 724 ms | 751 ms | 40 | yes |
| 100 (agent1 → provB) | 4,309 ms | 3,874 ms | 3,992 ms | 200 | yes |

Locks are serialised per channel, so with many at once the time grows roughly linearly (~40 ms per extra hold). The protocol limit is 125 pending TLCs per
channel direction. The market keeps far fewer in flight: one per busy slot plus those inside the pay window.

**E4: sequential latency** (50 holds, agent3 → provB): lock p50 135 ms, p90 144 ms, p99 214 ms; release p50 120 ms,
p90 125 ms; 0 failures.

**E5: soak** (agent2 → provA, 10 min): a plain payment every 10 s (60, 0 failures; p50 138 ms, p90 257 ms, max
276 ms) plus a hold invoice every 30 s (20, 0 failures; lock p50 134 ms, p90 138 ms). The script's drift figure compares the first and last
10 minutes, so on a 10-minute run it says nothing. A longer soak (`e5 60`) is still worth doing on the VM.

## Also verified live on 17 Dec (not part of M0, recorded here for the record)

- **Market end-to-end:** `node src/agent/cli.mjs agent1 ask "…" --bid 0.05 --tokens 48`. The request went
  Won → Invoiced → Paid → Locked → Serving → Delivered → Settled in 1.26 s (TTFT 236 ms on llama.cpp CPU). It cost
  0.02048 CKB plus a 0.00002 CKB fee, and the receipt was verified on the agent's own node.
- **Chaos** (`scripts/chaos.mjs`, results `spike/results/chaos-*.json`): 5/5 pass.
  - crash after lock, empty answer and hang (market timeout): the invoice was cancelled and the agent restored to the shannon;
  - winner never pays: the invoice was cancelled and the slot freed after 20.4 s (the pay window);
  - market restarted mid-serve: reconciled on boot and the agent restored to the shannon.

## What went wrong on the way (so nobody repeats it)

1. **`testnet.ckbapp.dev` is too slow for channel funding.** Serving the 2.3 MB genesis block took over 60 s, so every funding was aborted
   with "error decoding response body". Use `https://testnet.ckb.dev/` (3–10 s). `nodes.mjs install` writes that.
2. **Open channels one at a time.** Opening six at once overloaded the RPC. `nodes.mjs topology` is sequential.
3. **"no path found" with every channel ChannelReady** means a peer is offline. After the PC slept, provA had
   lost all its peers and never reconnected. The pathfinder skips channels whose peer is offline, so the error is
   misleading. Fix: `node scripts/nodes.mjs connect`. Diagnose with `send_payment {keysend, dry_run}` from the
   hub to each provider, and with `list_peers` on the hub.

## Gate 2: load replay, PASSED (17 Dec 2026)

`node scripts/replay.mjs --minutes 60 --start "Tue 04:00"`: one real hour at ×60, sweeping 60 profile hours
(Tue 04:00 → Thu 16:00 UTC) through calm and peak windows. The congestion profile was the **fallback** (the
providers' published peak windows), because the monitor's own data covers only 21 of 168 hours (the PC slept). Three
agents on their own Fiber nodes, two providers (llama.cpp on CPU, 1 + 2 slots), market rounds every 10 s.
Result: `spike/results/replay-2026-12-17T12-55-01-945Z.json`.

| Agent (bidding) | Sent | Settled | Expired in queue | Cancelled (refunded) | Paid incl. fees | Median request time |
|---|---|---|---|---|---|---|
| agent1 (urgent, bids 0.05 CKB) | 354 | 354 | 0 | 0 | 14.0757 CKB | 5.9 s |
| agent2 (autobidder, budget-paced) | 321 | 321 | 0 | 0 | 11.6300 CKB | 8.1 s |
| agent3 (background, bids 0) | 339 | 306 | 30 | 3 | 8.1205 CKB | 4.1 s* |

\* agent3's median covers only the requests that got through. At peak its zero bids waited and 30 expired, which is the
priority working as intended. The 3 cancellations were provider timeouts on the overloaded CPU, refunded in full.

**Gate 2 checks, all passed:**
- **No request left open** in the market at the end (0).
- **No TLC left held** on any agent's node.
- **Every Fiber balance moved by exactly what the market recorded, to the shannon:**
  - each agent's channel went down by its settled amounts + routing fees;
  - each provider's channel went up by the amounts settled to it (provA 11.9796 CKB, provB 21.8128 CKB).

**The price follows congestion:** at peak the average priority price paid was 0.0123 CKB per request against 0.0006 CKB
when calm, and 536 of 672 peak requests cleared in an auction round, against 76 of 309 calm ones.

A 3-minute smoke run before it (`replay-2026-12-17T11-54-26-639Z.json`) also passed.
