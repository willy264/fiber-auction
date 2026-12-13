# C — Fiber spike: hold-invoice pay-on-delivery for an agent inference market

Research date: 13 Dec 2026. Research and planning only: no node was started, no funds were spent, and no existing server or node was contacted.

**Target version: Fiber `v0.10.1`.** It is the latest stable release (tagged 13 Nov 2026, commit `d9b6bbd`). Docker tag `nervos/fiber:0.10.1`, npm `@nervosnetwork/fiber-js@0.10.1`.
- `v0.11.0-rc2` (2 Dec 2026) is a pre-release. It removes V1 channels and moves the DB epoch, and its notes say "Expect breaking changes before the final release". A `chore/bump-version-0.11.0-rc3` branch already exists. Don't use it for the demo.
- Run every node in the demo on the same version.

Source clone used for all references below:
- `C:\Users\HP\Documents\people\hackathons\fiber-src` (`develop` @ `b417b1d`, 10 Dec 2026)
- a worktree at the release tag: `C:\Users\HP\Documents\people\hackathons\fiber-v0.10.1`

Unless noted, every `file:line` below refers to the v0.10.1 tree. GitHub links use the tag `v0.10.1`, e.g. https://github.com/nervosnetwork/fiber/blob/v0.10.1/crates/fiber-lib/src/rpc/invoice.rs

---

## 0. TL;DR

| Question | Answer |
|---|---|
| Hold invoice RPCs | `new_invoice{payment_hash}` (no preimage), `settle_invoice{payment_hash,payment_preimage}`, `cancel_invoice{payment_hash}`, `get_invoice`, `send_payment`, `get_payment`. Available since v0.6.0. Cancelling a `Received` hold invoice correctly fails the pending TLC only since **v0.7.1** (#1135). Use v0.10.1. |
| Who can settle / cancel | Only the **payee's node** (the provider) can settle or cancel, via its own RPC. The payer can never cancel a committed TLC: the `timeout` on `send_payment` does not pull it back. |
| How long a hold can stay pending | After the invoice reaches `Received`, there is **no hold timeout**. The TLC sits until it is close to its absolute expiry. With defaults, that means **at least ~4 h** for a direct channel and **~8 h** through one hub, and up to days if `tlc_expiry_limit` is left at its 14-day default. |
| TLC limit | `MAX_TLC_NUMBER_IN_FLIGHT = 125` per channel **per direction**. This is a hard cap: you can configure it lower (`max_tlc_number_in_flight` at open/accept) but never higher. |
| Channel reserve | Each side locks **100 CKB on V2 channels**: 99 CKB occupied capacity for the 58-byte commitment-lock args, plus 1 CKB shutdown fee. The docs say 99 CKB, which is the old V1 figure. |
| Minimum amount and fees | Minimum TLC amount is 1 shannon (`tlc_min_value` default 0, and the amount must be > 0). Forwarding fee is proportional only: default 1000 ppm (0.1%), rounded up, with **no base fee**. A failed or cancelled payment costs the payer **nothing**. |
| Recommended preimage design | **(c) The market holds the preimage.** The answer is delivered through the market. Optionally, the provider grants the market a Biscuit token so the market can call settle/cancel on the provider node itself. Option (b′), "encryption key = preimage", is the stretch goal for a trust-minimised mode. Option (a), agent holds the preimage, is **rejected**: the agent gets a free answer whenever it refuses to reveal. |
| How agents run nodes | Native `fnn` binary (a Windows x86_64 build is published) or Docker `nervos/fiber:0.10.1`, one per agent, driven over JSON-RPC on `127.0.0.1:8227`. fiber-js is **browser-only in practice**: it needs Web Workers, IndexedDB, `SharedArrayBuffer` and WSS. It does not fit headless Node.js. |
| Topology | Agents ↔ **market hub** ↔ providers. The market is the routing hub and owns the outbound liquidity to providers. The provider-side TLC limit is shared by all agents. |

---

## 1. Hold-invoice API (verified against source)

### 1.1 RPC methods

All methods are JSON-RPC 2.0 POSTs to the node's RPC address (default `127.0.0.1:8227`). Integers are hex strings: amounts are `u128` shannons (1 CKB = `0x5f5e100`), times are `u64`. The full RPC reference is `crates/fiber-lib/src/rpc/README.md`: Invoice module lines 673–781, Payment module lines 783–1011.

| Method | Params | Returns | Source |
|---|---|---|---|
| `new_invoice` | `amount`, `currency` (`Fibt` = testnet), `payment_hash` **or** `payment_preimage` (passing both is invalid; passing neither creates a random preimage, i.e. a normal invoice), `description?`, `expiry?` (seconds), `final_expiry_delta?` (ms), `hash_algorithm?` (`ckb_hash` default \| `sha256`), `allow_mpp?`, `udt_type_script?`, `allow_trampoline_routing?`, `fallback_address?` | `{invoice_address, invoice}` | `rpc/invoice.rs:169-300`; hash-vs-preimage logic `:191-203`; expiry-delta bounds `:242-253` |
| `get_invoice` | `{payment_hash}` | `{invoice_address, invoice, status}` (`Open` is reported as `Expired` after `expiry`) | `rpc/invoice.rs:302-326` |
| `cancel_invoice` | `{payment_hash}` | same as `get_invoice` | `rpc/invoice.rs:328-365` → `fiber/network.rs:4919-4955` |
| `settle_invoice` | `{payment_hash, payment_preimage}` | `{}` | `rpc/invoice.rs:367-387` → `fiber/network.rs:4866-4917` |
| `send_payment` | `invoice` (or `target_pubkey`+`amount`+`keysend`), `final_tlc_expiry_delta?`, `tlc_expiry_limit?`, `timeout?` (s), `max_fee_amount?`, `max_fee_rate?` (‰, default 5), `custom_records?` (≤ 2048 B), `hop_hints?`, `dry_run?`, `max_parts?` | `{payment_hash, status, payment_preimage?, fee, routers, failed_error?, created_at, last_updated_at}` | README `:788-869` |
| `get_payment` | `{payment_hash}` | as above. `payment_preimage` is filled once the payment succeeds, so the **payer learns the preimage on settle**. | README `:871-899` |
| `list_payments` | `{status?, limit?, after?}` | paged list | README `:993-1011` |
| `subscribe_store_changes` (WebSocket) | — | stream of `PutCkbInvoiceStatus`, `PutPreimage`, `PutPaymentSession{payment_preimage}`, `PutAttempt` | `rpc/pubsub.rs:67`, `store/store_impl/mod.rs:567-586`. Only registered when the `pubsub` module is enabled (`rpc/mod.rs:401`). It is **not** in `DEFAULT_ENABLED_MODULES` (`rpc/config.rs:4`). |

Biscuit permissions (`rpc/biscuit.rs:128-137`):
- `new_invoice`, `cancel_invoice` and `settle_invoice` all require `write("invoices")`.
- `get_invoice` requires `read("invoices")`.
- `send_payment` requires `write("payments")`; `get_payment` requires `read("payments")`.

Settle and cancel therefore cannot be split by permission. An open upstream question (#1255, comment of 13 Dec 2026) asks exactly this.

### 1.2 Status values

**`CkbInvoiceStatus`** (README `:1424-1436`): `Open`, `Received`, `Paid`, `Cancelled`, `Expired`.
- `Open` → `Received` happens when a hold TLC set covers the full amount: `settle_tlc_set_command.rs:352-358`, called from `run()`.
- `Received` → `Paid` after `settle_invoice`.
- `Open`/`Received` → `Cancelled` after `cancel_invoice`.

**`PaymentStatus`** (README `:1632-1646`): `Created` → `Inflight` → `Success` \| `Failed`. While the hold is pending, the payer sees `Inflight`.

**TLC status** in `list_channels.pending_tlcs`:
- `OutboundTlcStatus`: `LocalAnnounced`, `Committed`, `RemoteRemoved`, `RemoveWaitPrevAck`, `RemoveWaitAck`, `RemoveAckConfirmed`.
- `InboundTlcStatus`: `RemoteAnnounced`, `AnnounceWaitPrevAck`, `AnnounceWaitAck`, `Committed`, `LocalRemoved`, `RemoveAckConfirmed`.

### 1.3 Semantics that matter (from code)

**Settle** (`network.rs:4866-4917`):
1. Hashes the preimage with the **invoice's** `hash_algorithm`. If it does not match, returns `HashMismatch`. Use `hash_algorithm: "sha256"` so that off-node code can compute `H = sha256(K)` with standard libraries. The default is `ckb_hash` (blake2b).
2. Only allowed in `Received`. Otherwise it returns `InvoiceStillOpen`, `InvoiceAlreadyCancelled`, `InvoiceAlreadyExpired`, `InvoiceAlreadyPaid` or `InvoiceNotFound`. **You cannot pre-load the preimage before the TLC arrives**, so the provider must wait for `Received`.
3. Stores the preimage, notifies the watchtower (`PreimageCreated`), then sends `SettleReceivedHoldTlcSet`.

**Cancel** (`network.rs:4919-4955`):
- Allowed in `Open`, `Expired`, and `Received` *without* a stored preimage.
- Rejected for `Paid`, `Cancelled`, or `Received` with a preimage (`PaymentPreimageAlreadyExists`).
- It marks the invoice `Cancelled`, then asynchronously fails the held TLCs with `InvoiceCancelled`. The README text "only `Open` can be canceled" is wrong in v0.10.1 (issue **#1723**, fixed in the `develop` docs). A successful response does **not** mean the TLC has already been removed. Poll the payer's `get_payment` until it reports `Failed`.

**Hold timeout** (`channel.rs:1739-1758`, `network.rs:4403-4503`):
- For a hold invoice, `hold_expire_at = min(invoice.timestamp + invoice.expiry, tlc.expiry)`.
- Once the invoice is `Received`, `timeout_hold_tlc` returns early (`network.rs:4458-4463`). The TLC is only removed when it gets close to its absolute expiry.
- `DEFAULT_HOLD_TLC_TIMEOUT = 120 s` (`config.rs:75`) applies only to MPP sets that are not yet complete.
- **Consequence: Fiber will not auto-cancel a single-part hold that has been `Received`. Our provider or market process must enforce its own inference deadline and call `cancel_invoice`.**

**Payer `timeout`**: the comment at `payment.rs:1873` reads "A timeout would not cancel an Add already queued at the channel". It limits retries; it does not refund the agent.

### 1.4 Tests that pin this behaviour

`crates/fiber-lib/src/fiber/tests/invoice_settlement.rs`:
- `:596` `test_send_payment_with_hold_invoice_workflow`. Payee creates an invoice with `payment_hash` only; payer `send_payment`; wait for `Received`; payee `settle_invoice` → payer `Success`.
- `:659` **`test_cancel_hold_invoice_fails_pending_tlcs`**. Same setup; assert `Received` and no stored preimage; `cancel_invoice` returns `Cancelled`; payer `wait_until_failed`. Added by PR #1135 (commit `2665e7ed`, first in v0.7.1).
- `:734` `test_send_mpp_to_hold_invoice` (MPP into a hold invoice).
- `:284` `test_forwarded_preimage_does_not_turn_hold_invoice_into_regular_invoice`.

Elsewhere:
- `tests/payment.rs:11290` `test_delayed_final_hold_invoice_cancel_failure_is_decodable_by_payer`
- `tests/payment.rs:7573`, `:7699` cover hold invoices settled after a force close with an on-chain preimage.
- `tests/settle_tlc_set_command_tests.rs:794`, `:817`, `:1518`
- `tests/trampoline.rs:5313` `test_trampoline_forward_ignores_open_local_hold_invoice`

**Minimum version:**
- Hold invoices exist since v0.6.0 (commit `1f1c7330`, Nov 2025).
- Cancel works correctly since v0.7.1.
- v0.8.0 renamed `peer_id` to `pubkey`, so older guides break.
- v0.10.0 added V2 channels and several hold fixes: #1709 "let hold-set settlement replay a queued fulfill", #1672 "scope invoice settlement to local payments", #1737 "unify received TLC expiry".
- **Use v0.10.1.**

---

## 2. Preimage design: who holds K? (the key design question)

These constraints come from the code, not from Lightning folklore:
1. Only the node that owns the invoice can call `settle_invoice` or `cancel_invoice`, and only with the RPC credential for that node.
2. Settling reveals the preimage to the payer: `get_payment.payment_preimage` is set on success.
3. The payer cannot unilaterally cancel a committed TLC.
4. A `Received` hold has no automatic timeout, so cancel liveness depends on whoever controls the provider node.

| Option | Flow on Fiber | Agent cheats? | Provider cheats? | Liveness / other | Verdict |
|---|---|---|---|---|---|
| **(a) Agent holds K** | Agent sends `H` to provider → provider `new_invoice{payment_hash:H}` → agent pays → provider answers in plaintext → agent sends K → provider `settle_invoice` | **Yes, trivially.** It gets the plaintext answer and withholds K. The provider can only cancel: free inference. | No, the provider cannot claim the payment without K. | If the provider just sits on it, the agent's funds are locked for hours (§3). | **Reject**, unless the answer is also encrypted. But then the provider must release the decryption key after being paid, which moves the risk back to the agent. Circular. |
| **(b) Provider holds K** (plain) | Provider makes `H=sha256(K)` → hold invoice → agent pays → inference → provider settles whenever it likes | No | **Yes.** It can settle without delivering anything. | Same liveness problem as (a). | **Reject** as plain. Equivalent to "pay up-front". |
| **(b′) Provider holds K, K encrypts the answer** (the "Hash-Locked Data Exchange" in upstream design #1255 §8.3) | Provider picks K, `H=sha256(K)`, creates the hold invoice; agent pays (funds committed); inference; provider sends `E=Enc_K(answer)` plus `hash(answer)` (via market or direct); provider `settle_invoice` → agent reads K from `get_payment.payment_preimage` → decrypts | **No.** Without paying, it never learns K. | Partly. It can settle *before or without* delivering E, or send garbage E. The agent cannot check E before paying. | The provider gets paid only by revealing K, so the exchange is atomic for "key vs money" but not for "answer vs money". | **Stretch goal**: trust-minimised mode. Mitigate with signed `(H, hash(E), hash(answer))` receipts and reputation. |
| **(c) Market holds K** (escrowed preimage / arbitrator, #1255 §8.5) | Market makes K and gives `H` to the provider (not K) → provider `new_invoice{payment_hash:H, hash_algorithm:sha256}` → agent pays (route agent→market→provider) → provider sees `Received`, runs inference, uploads the answer **to the market** → market checks delivery (schema, non-empty, within deadline) → market forwards the answer to the agent **and** gives K to the provider → provider `settle_invoice(H,K)`. On failure or deadline the market tells the provider to `cancel_invoice`. | **No.** The agent never controls release. | **No.** Without K the provider cannot claim the payment, and K is released only after the market holds the answer. | Trusts the market (already the auction operator). The market never takes custody of funds. The answer passes through the market, which costs latency and privacy. | **Recommended for the demo.** |

### 2.1 Recommended design: (c) plus two hardenings

**1. The market drives settle and cancel directly.** Each provider node enables Biscuit auth (`rpc.biscuit_public_key`) and issues the market a token with `write("invoices")` and `read("invoices")` on that node. The market then calls `settle_invoice` and `cancel_invoice` itself.
- This removes the provider's liveness from the refund path.
- It cannot be used to steal: the market can only pay the provider (settle) or refund the agent (cancel).
- The provider must expose its RPC to the market, preferably over a private network or tunnel.
- Without this, the provider has to cancel. A crashed or malicious provider then locks the agent's funds until expiry (§3.3).

**2. The market keeps K out of its own Fiber node.**
- Store K in the market application DB only. Never pass it to `new_invoice` or `settle_invoice` on the hub node.
- Reason: an intermediate hop that knows K could fulfil the agent→hub TLC and fail the hub→provider TLC. Fiber guards against auto-fulfilling forwarded TLCs (`channel.rs:3840` `can_auto_fulfill_received_tlc`), but don't depend on that.
- This is also the trust boundary to state in the pitch: "the market can refund or pay, never pocket."

**Why not (b′) as the default?** It needs a ciphertext channel and an agent-side decrypt step. It also leaves "provider settles without delivering" detectable but not preventable. It is a good bonus demo: "trustless mode — provider never sees money unless agent gets the key."

**Per-round micropayments (every 10–30 s).** Don't use hold invoices for these. Use plain invoices with a provider-held preimage, pay-after-round. The maximum loss is one round.
- Keysend is simpler for the payer.
- The v0.10.1 RPC does not expose received `custom_records` or keysend attribution on the payee side; I found no field on the payee side for it. Keysend payments are therefore hard to attribute to a round.
- So the provider (or market) should pre-create a batch of invoices (e.g. 10 at a time) and hand them to the agent.

---

## 3. Timing

### 3.1 Latency expectations

No official latency figures exist for v0.10.x. These are the numbers that do exist:

| Source | Number | Notes |
|---|---|---|
| Issue **#1814** (develop, after LSP PR #1623) | A→B→C local relay, 80 JMeter threads: keysend **164.7 TPS**, invoice **157.7 TPS**. Before the regression: 185 / 186 TPS. | Throughput, not latency; LAN. |
| Issue **#1742** | 110 workers, A→B→C, 10 channels per hop: payer HTTP header latency p95 **7 ms → 116–122 ms** after V2 PR #1677. **74–82% HTTP 429** "Too many connections". | RPC saturation under polling. |
| Third-party "Agent Pay" post (talk.nervos.org/t/agent-pay-btc-first-agent-pay/10086) | "~20 ms" Fiber payment | Unverified marketing number. |
| Our earlier measurement | ~2.5 s through a hub, on testnet over the internet | Probably dominated by RPC polling interval, path-finding and V2 commitment round trips. |

What the protocol implies:
- Each `AddTlc` and `RemoveTlc` needs a commitment-signed / revoke-and-ack exchange in each direction, so about 1.5–2 RTT per update per hop.
- **Only one TLC update can be in flight per channel.** When the channel is `is_waiting_tlc_ack`, the add or remove is queued (`channel.rs:9299` → `WaitingTlcAck`) and retried every 100 ms (`RETRYABLE_TLC_OPS_INTERVAL`, `channel.rs:139`).
- Expected end-to-end times:
  - direct channel: ~4 × RTT (add + fulfil) + RPC overhead
  - one hub hop: ~8 × RTT + hub processing
- On transcontinental links (RTT 150–250 ms), 1–2.5 s through a hub is consistent with the protocol. On a LAN or within one region, expect a few hundred ms.
- Bursts on the same channel serialise.

**Hold-invoice timeline we must measure (E2/E4):**
- `t0` `send_payment` returns (`Created`/`Inflight`)
- `t1` the payee invoice is `Received` (TLC committed at the provider) — this is "funds locked"
- `t2` `settle_invoice` returns
- `t3` the payer sees `Success` plus the preimage

`t1−t0` and `t3−t2` are the Fiber overhead. `t2−t1` is the inference time.

### 3.2 Expiry parameters (`fiber/config.rs`, `fiber-types/src/invoice.rs`)

| Constant | Value | Where |
|---|---|---|
| `MILLI_SECONDS_PER_EPOCH` (release build) | 4 h | `config.rs:44-46` |
| `MIN_TLC_EXPIRY_DELTA` = 1 epoch × 2/3 | **160 min (9,600,000 ms, `0x927c00`)** | `config.rs:54-55` |
| `MAX_PAYMENT_TLC_EXPIRY_LIMIT` | 14 days | `config.rs:58` |
| `DEFAULT_TLC_EXPIRY_DELTA` (per-hop forwarding delta) | 4 h | `config.rs:42` |
| `new_invoice.final_expiry_delta` default | `MIN_TLC_EXPIRY_DELTA` = 160 min. The README says "Minimal value is 16 hours", but that text is stale; the code enforces 160 min. | `rpc/invoice.rs:242` |
| `DEFAULT_FINAL_TLC_EXPIRY_DELTA` (keysend / no invoice) | 24 h | `fiber-types/src/invoice.rs:157` |
| `tlc_expiry_limit` default for `send_payment` | 14 days | `payment.rs:481-483` |
| Random privacy padding | `random_range(1..n) × 4 h`, **at least 4 h**, up to `(tlc_expiry_limit − base)/4h` × 4 h | `graph.rs:2150-2164`, reserve `:2138` |
| TLC acceptance check | `expiry > now + 160 min` and `≥ now + 2/3·commitment_delay`, and `< now + 14 d` | `channel.rs:9115-9150` |
| `DEFAULT_HOLD_TLC_TIMEOUT` | 120 s (MPP only; ignored once `Received`) | `config.rs:75` |

### 3.3 How long can a hold stay pending?

The payee fails a received TLC once `tlc.expiry < now + 2/3·commitment_delay (160 min) + CHECK_CHANNELS_INTERVAL (60 s)` (`channel.rs:3941-4000`). If the payee is offline, the **payer force-closes** once `offered tlc.expiry < now + 160 min` (`channel.rs:3897-3935`). That costs an on-chain close plus the 100 CKB reserve round-trip, and the channel is gone.

Worst-case lock when nobody settles or cancels:

| Route | Minimum TLC expiry at the agent's first hop | Agent funds locked until auto-fail |
|---|---|---|
| Direct agent→provider | 160 min final + 4 h random = **6 h 40 m** | ≈ **4 h** |
| agent→hub→provider | + 4 h hub forwarding delta = **10 h 40 m** | ≈ **8 h** at the agent's hop |
| Default `tlc_expiry_limit` (14 d) | random padding can be up to ~13 days | days |

**Action:** always pass `tlc_expiry_limit` on `send_payment` so the random padding is pinned to exactly 4 h:
- direct: `0x16e3600` (24,000,000 ms = 160 min + 4 h)
- via hub: `0x249f000` (38,400,000 ms = 160 min + 8 h)

Never rely on expiry for refunds. Cancel explicitly at the application deadline. Verify these limits in E2 by reading `pending_tlcs[].expiry`. Don't raise a channel's `tlc_expiry_delta` above 4 h: issue **#1841** says auto-routing then skips that channel.

---

## 4. Limits

| Limit | Value | Configurable? | Source |
|---|---|---|---|
| Pending TLCs per channel | **125 per direction.** Offered TLCs are counted against the peer's advertised max; received TLCs against ours. | Can only be **lowered**: `max_tlc_number_in_flight` on `open_channel`/`accept_channel`, fixed after open. A value > 125 is rejected ("greater than the system maximal value"). | `channel.rs:353`, `:9323-9395`; `fee.rs:339-344` |
| Value in flight | `max_tlc_value_in_flight` default `u128::MAX` | set at open/accept | `channel.rs:351` |
| Min TLC amount | > 0 (`TlcAmountIsTooLow` if 0); `tlc_min_value` default 0 | `update_channel.tlc_minimum_value` | `channel.rs:9324-9326`, `config.rs:61` |
| Forwarding fee | `ceil(amount × ppm / 1e6)`, default 1000 ppm, **no base fee**. A 1-shannon payment through a hub pays a 1-shannon fee. | `update_channel.tlc_fee_proportional_millionths` | `fee.rs:160-192`, `config.rs:65` |
| Payer fee cap | `max_fee_rate` default 5 ‰ | per payment | `payment.rs:49` |
| Fee on failure / cancel | **0.** The TLC (amount + fee) is removed with `RemoveTlcFail`, so the balance returns. Only a force close costs on-chain fees. | — | — |
| Channel reserve | Per side: occupied capacity of a commitment-lock cell + 1 CKB shutdown fee. V2 lock args are 58 B, so 8+32+1+58 = 99 CKB + 1 = **100 CKB**. Legacy: 57 B → 99 CKB. | No | `channel.rs:6627-6700`, `fiber-types/src/channel.rs:1776-1782`, `config.rs:23-29` |
| Auto-accept | The acceptor auto-funds `DEFAULT_AUTO_ACCEPT_CHANNEL_CKB_FUNDING_AMOUNT` = 99+1 CKB if the opener funds ≥ `open_channel_auto_accept_min_ckb_funding_amount` (default 100 CKB). Public testnet nodes require ≥ 400 CKB (docs/public-nodes.md) and give **151 CKB** inbound for a 499 CKB open. | config | `config.rs:32-36` |
| MPP | default 12 parts, max 24 | per payment | `fiber-types/src/payment.rs:906`, `config.rs:113` |
| custom_records | ≤ 2048 B total | — | README `:952` |
| RPC concurrency | jsonrpsee HTTP limit → **HTTP 429 "Too many connections"** under ~110 concurrent clients (#1742) | — | issue #1742 |

**Inbound liquidity for providers.**
- A provider can only receive up to the *remote* balance of its channel(s), minus pending TLCs.
- With the hub topology, the market hub must open hub→provider channels and fund the hub side (e.g. 1,000–2,000 CKB). The provider side gets an auto-accepted 100 CKB reserve.
- Each agent opens agent→hub and funds its own side (e.g. 500 CKB → 400 CKB spendable).
- Liquidity moves hub→provider as payments settle. Plan a rebalance (`send_payment` with `allow_self_payment`) or a channel reopen if the demo runs long.

---

## 5. Running a node per agent

| Option | Status | Verdict |
|---|---|---|
| **Native `fnn` binary** | Release assets for v0.10.1: `x86_64-windows`, `x86_64-linux(-portable)`, `aarch64-linux-portable`, `x86_64/aarch64-darwin-portable` | **Recommended** for providers, hub and agents on one dev box. Give each node its own data dir and ports (P2P `fiber.listening_addr`, RPC `rpc.listening_addr`). |
| **Docker** `nervos/fiber:0.10.1` (also `ghcr.io/nervosnetwork/fiber:0.10.1`) | Official image (docker/README.md). Tag has **no `v`**. Includes `fnn-cli`. On first start it copies the bundled testnet config to `/fiber/config.yml`. | **Recommended** for server-side nodes (hub, providers). RPC binds `127.0.0.1` inside the container. Edit `rpc.listening_addr`, and add Biscuit auth, before exposing it. |
| **fiber-js** `@nervosnetwork/fiber-js@0.10.1` (WASM) | Uses browser `Worker`s (inline-worker esbuild plugin), `SharedArrayBuffer` (50 MB ×2), and IndexedDB for storage (`fiber-js/src/index.ts:20-39`). Can only dial **WSS** peers: the README example points bootnodes at `wss://thrall.fiber.channel` / `onyxia.fiber.channel`. Missing `list_payments`, CCH and Biscuit (per #1255 §4.3). | **Not recommended for headless agents.** Node.js lacks Web Workers and IndexedDB, and there is no official Node support. It would need polyfills (`web-worker`, `fake-indexeddb`) and a WSS-capable hub. Good only for an in-browser "agent wallet" demo, and then the hub must expose WSS (docs/fiber-node-wss.md). |

### 5.1 Testnet setup (from docs/public-nodes.md and config/testnet/config.yml)

1. **Key.** Put a CKB secp256k1 private key (hex, no `0x`) in `<datadir>/ckb/key`. The docs use `ckb-cli account new` + `account export`. Start with `FIBER_SECRET_KEY_PASSWORD=<pw> RUST_LOG=info fnn -c <datadir>/config.yml -d <datadir>`. The key file is encrypted with that password on first start.
2. **Config.** Copy `config/testnet/config.yml`.
   - `ckb.rpc_url` is `https://testnet.ckbapp.dev/`.
   - Bootnodes are `54.179.226.154:8228` and `16.163.7.105:8228`.
   - Change `fiber.listening_addr` and `rpc.listening_addr` per node.
   - For push notifications, add `rpc.enabled_modules: [channel, graph, payment, info, invoice, peer, pubsub]`.
3. **Fund.** Use https://faucet.nervos.org for testnet CKB. The per-claim amount was not visible to the fetch: check the page. Opening a channel needs the funding amount + 61 CKB change cell + a tiny fee (e.g. 499 + 61 + 1 ≈ 561 CKB).
4. **Public testnet hubs** (pubkeys, docs/public-nodes.md):
   - node1 `02b6d4e3ab86a2ca2fad6fae0ecb2e1e559e0b911939872a90abdda6d20302be71`
   - node2 `0291a6576bd5a94bd74b27080a48340875338fff9f6d6361fe6b8db8d0d1912fcc`
   - Both have auto-accept min **400 CKB**.
   - We don't need them: the market runs its own hub. Avoid them for hold payments, because every extra hop adds 4 h of expiry and a third-party liveness dependency.
   - Version compatibility: v0.10.x nodes can't open new channels with < v0.10 peers. v0.11 nodes refuse V1-only peers.

### 5.2 Budget for the demo (testnet CKB)

| Item | Count | Each | Total |
|---|---|---|---|
| Hub → provider channels (hub funds) | 3 | 1,000 + 61 change | ~3,200 |
| Provider auto-accept reserve | 3 | 100 (+61 change cell on the provider's L1 balance) | ~500 |
| Agent → hub channels (agent funds) | 5 | 500 + 61 | ~2,800 |
| Hub auto-accept reserve for agent channels | 5 | 100 | 500 |
| Slack (fees, reopen after a force close, spike nodes) | | | ~2,000 |
| **Total** | | | **≈ 9,000–10,000 testnet CKB** |

On-chain fees are negligible (< 0.01 CKB per transaction). What matters is the 100 CKB reserve per side per channel, which you get back when the channel is closed cooperatively.

---

## 6. Topology

**Recommended: star with the market as hub.** Each agent has one channel to the market hub. The market hub has one channel to each provider. Route: agent → market hub → provider.

Pros:
- One channel per agent.
- The market controls provider inbound liquidity.
- The market earns a routing fee (e.g. set to 0–1000 ppm).
- Matches the "market" narrative.
- The market sees every forwarded hold, which is useful for audit.

Cons:
- **A multi-hop hold locks a TLC on every hop**: agent→hub (outbound at the agent, inbound at the hub) and hub→provider. Each counts toward its channel's 125-per-direction cap.
- The hub→provider channel carries *all agents'* pending holds for that provider. 125 is the cap on concurrent pending requests per provider. Fine for 20, tight for hundreds.
- Every TLC add/remove on the hub→provider channel is **serialised** (WaitingTlcAck). 20 simultaneous requests to one provider will commit one by one, roughly 100 ms+ apart (E3 measures this).
- The hub's forwarding delta adds 4 h to the agent's worst-case lock (§3.3).
- The hub is a single point of failure. If it goes offline for more than ~14–30 s during a TLC update, the channel can be force-closed (#1791).

**Alternative: direct agent↔provider channels.**
- Lowest latency, no forwarding fee, and the shortest worst-case lock.
- Costs N_agents × N_providers channels (5 × 3 = 15; each needs ≥ 100 CKB per side plus provider-side funding for change).
- Discovery becomes harder.
- Use it only if the hub latency in E4 is unacceptable.

**Routing practicalities:**
- Make hub↔provider channels `public: true` so agents can route via gossip.
- Agent↔hub channels can be private (the source knows its own channels).
- After `ChannelReady`, wait for gossip before the first `send_payment` ("Failed to build route" otherwise; docs/public-nodes.md). Or bypass gossip with `build_router` + `send_payment_with_router`.

---

## 7. Known issues relevant to us (GitHub tracker, as of 13 Dec 2026)

| Issue | State | Impact on us |
|---|---|---|
| **#1255** Agent / Fiber Integration Solutions Design | open, active today | Upstream design for exactly our use case. §8 lists Hash-Locked Data Exchange (= our b′) and Third-Party Arbitration (= our c). Today's comment asks whether a verifier can be limited to settle-only. Answer: not with Biscuit today, because both need `write("invoices")`. https://github.com/nervosnetwork/fiber/issues/1255 |
| **#1723** `cancel_invoice` docs wrongly say Open-only | closed 3 Dec | Docs bug only. Cancel works on `Received`; cleanup is asynchronous. |
| **#1135** cancel_invoice did not fail hold TLCs | closed (fixed v0.7.1) | Pins the minimum version. |
| **#931** CCH cancel left pending TLC stuck | closed 10 Dec | CCH path; shows that cancel and TLC cleanup are separate steps. Always confirm the payer sees `Failed`. |
| **#1791** 14–30 s disconnect force-closes a channel (ack deadline 30 s, reconnects at +2/+6/+14/+30 s) | **open**, v0.10.1 | **High risk on venue Wi-Fi.** A force close mid-demo kills the agent↔hub channel. Run the hub and providers on cloud VMs; keep agent nodes on wired or stable links. |
| **#1561** reconnect can leave a channel's TLC queue blocked (`WaitingTlcAck` forever) | **open** | Holds could stall after reconnects. Detect in E3 (`pending_tlcs` not draining). Remedy: restart, or close and reopen. |
| **#1742** HTTP 429 under ~110 concurrent clients (V2, PR #1677) | **open** | Don't hammer `get_payment`. Use one keep-alive client per node and ≥ 200 ms polling, or the `pubsub` WebSocket. |
| **#1814** −11–15% TPS after LSP PR #1623 | open (develop / rc only) | Not in v0.10.1. Another reason to stay on v0.10.1. |
| **#1834** signing slows as channel history grows (hosted LSP, external signer) | open (rc2 LSP only) | Not applicable with local keys. Watch latency drift in E5 anyway (long-lived channel, many micropayments). |
| **#1796** V2 channel force-closes after one peer upgrades to v0.11-rc | open | **Don't mix versions.** Don't upgrade mid-hackathon. |
| **#1841** auto-routing skips channels with `tlc_expiry_delta` > 4 h | open (rc2) | Keep the default 4 h delta. |
| **#1722** payer TLC timeout replayed after on-chain settlement | open | Only after force closes. |
| **#1560**, **#1220** channel stuck in `AwaitingChannelReady` / `NegotiatingFunding` | open | Open channels early (Day 0) and keep spare funded nodes. |
| **#1308** public nodes give only 250 CKB inbound | open | Confirms we should run our own hub with our own liquidity. |
| v0.11.0-rc2 known issue: "v0.10.1 side keeps counters one ahead … fails reestablishment", nonce counter mismatch | in rc notes | A v0.10.1 bug triggered in mixed-version setups. Another reason for a single version everywhere. |

---

## 8. SPIKE PLAN

Ground rules:
- Use fresh data dirs under a new folder, e.g. `fiber-agent-auction/spike/nodes/{agent1,agent2,hub,prov1}`, and fresh testnet keys.
- **Never reuse or point at any existing node or server, or the Handoff project's nodes.**
- One version (v0.10.1) everywhere.
- Every step below is plain JSON-RPC and fully scriptable with `curl` + `jq` (or a ~100-line Python/Node harness for the timing runs).

Helper used below:

```bash
rpc(){ curl -s -H 'Content-Type: application/json' "$1" -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"$2\",\"params\":[$3]}"; }
A=http://127.0.0.1:8227   # agent1
H=http://127.0.0.1:8237   # market hub
P=http://127.0.0.1:8247   # provider1
```

### E0 — Bring-up and channels (½ day, mostly waiting for confirmations)

**Goal:** 3 nodes (agent1, hub, prov1) on testnet, channels agent1→hub (500 CKB) and hub→prov1 (1,000 CKB), both `ChannelReady`. Add agent2 for E3/E5 if time allows.

**Steps:**
1. Download `fnn_v0.10.1-x86_64-windows.tar.gz` (or `docker pull nervos/fiber:0.10.1`).
2. Create keys; copy the testnet config; set ports 8228/8238/8248 (P2P) and 8227/8237/8247 (RPC); enable `pubsub`.
3. Faucet-fund: agent1 ≥ 600, hub ≥ 1,300, prov1 ≥ 200 CKB.
4. Start the nodes. Run `rpc $H node_info ''` and record each `pubkey`.
5. Connect the peers:
   - `rpc $A connect_peer '{"pubkey":"<HUB>","address":"/ip4/127.0.0.1/tcp/8238"}'`
   - same for hub→prov1.
6. Open the channels:
   - agent1→hub: `rpc $A open_channel '{"pubkey":"<HUB>","funding_amount":"0xba43b7400","public":false}'` (500 CKB)
   - hub→prov1: `rpc $H open_channel '{"pubkey":"<PROV>","funding_amount":"0x174876e800","public":true}'` (1,000 CKB)
7. Poll `list_channels` until both are `ChannelReady`.
8. Run `send_payment … "dry_run":true` from A to prov1 until the route builds.

**Pass:**
- Both channels are ready.
- agent1 `local_balance` ≈ 400 CKB, hub-side ≈ 900 CKB. This confirms the **100 CKB V2 reserve** (record the exact numbers).
- The dry run returns a route via the hub with a fee of ~0.1%.

**Fail:** a channel stays in `NegotiatingFunding` / `AwaitingChannelReady` for more than 30 min (#1220, #1560). Abandon it and reopen with fresh cells.

### E1 — Hold-invoice pay-on-delivery, one request, design (c) (1–2 h)

**Goal:** prove that the provider cannot claim without K, that the agent sees `Inflight` while the hold is pending, and that the agent learns K on settle.

1. Market (script) creates K and H:
   ```bash
   K=0x$(openssl rand -hex 32)
   H=0x$(echo -n ${K#0x} | xxd -r -p | sha256sum | cut -c1-64)
   ```
2. Provider creates the invoice:
   ```bash
   rpc $P new_invoice '{"amount":"0x5f5e100","currency":"Fibt","payment_hash":"'$H'","hash_algorithm":"sha256","expiry":"0x258","description":"req-1"}'
   ```
   This is 1 CKB with a 600 s invoice expiry. Record `invoice_address`.
3. Agent pays:
   ```bash
   rpc $A send_payment '{"invoice":"<addr>","tlc_expiry_limit":"0x249f000","max_fee_rate":"0x5"}'
   ```
4. Poll `rpc $P get_invoice '{"payment_hash":"'$H'"}'` until `Received`. Record `t1`.
5. Run these while held:
   - `rpc $A get_payment` → `Inflight`
   - `list_channels` on A and on the hub → one `pending_tlcs` entry each. Record the `expiry` values: expect ≈ now + 10 h 40 m at A.
   - Negative test: `rpc $P settle_invoice '{"payment_hash":"'$H'","payment_preimage":"0x00…01"}'` → error `HashMismatch`.
6. Simulate delivery (a sleep of 5 s), then run `rpc $P settle_invoice '{"payment_hash":"'$H'","payment_preimage":"'$K'"}'`. Record `t2`.
7. Poll `rpc $A get_payment` until `Success`. Record `t3`. Check that `payment_preimage == K`. Check `get_invoice` → `Paid` on P.

**Pass:**
- All the statuses above are observed.
- Balances: A −(1 CKB + fee), P +1 CKB.
- Hub fee = `ceil(1e8 × ppm / 1e6)`.
- The agent's `payment_preimage` equals K.

**Script:** fully curl-scriptable. With pubsub, `wscat`/`websocat` on `subscribe_store_changes` gives `t1` and `t3` without polling.

### E1b — Design (c) with a market-held Biscuit token (1 h, optional)

**Goal:** the market settles and cancels on the provider node without the provider process being involved.

**Steps:**
1. Configure `rpc.biscuit_public_key` on prov1.
2. Mint a token with `write("invoices")` and `read("invoices")` (docs/biscuit-auth.md).
3. Call `settle_invoice` / `cancel_invoice` with `Authorization: Bearer <token>` from the market script.
4. Check that `send_payment` with that token is denied.

**Pass:**
- Settle and cancel work.
- Payment RPCs are denied.

### E2 — Cancel on failure (1 h)

**Goal:** the agent loses nothing when inference fails, and cancel actually releases the TLC.

**Steps:**
1. Run E1 steps 1–4.
2. Instead of settling, call `rpc $P cancel_invoice '{"payment_hash":"'$H'"}'`. It returns `status: Cancelled`.
3. Poll `rpc $A get_payment` until `Failed`. Record the latency and the `failed_error`; expect `InvoiceCancelled`.
4. Check that agent1's `local_balance` equals its pre-payment value exactly (fee = 0).
5. Check that `pending_tlcs` is empty on A, the hub and P.
6. Negative tests:
   - `settle_invoice` after cancel → `InvoiceAlreadyCancelled`
   - `cancel_invoice` after settle (on an E1 invoice) → `InvoiceAlreadyPaid`
7. Expiry check: create a hold invoice with the default `final_expiry_delta`, pay it **without** `tlc_expiry_limit`, and record the `pending_tlcs[].expiry`. This shows the random padding can be days. Then cancel it.

**Pass:**
- Balance is restored to the shannon.
- No TLC is left anywhere within 10 s of cancel.
- The padding difference is documented.

### E3 — 20 concurrent pending holds (2 h)

**Goal:** 20 holds pending at once from 1–2 agents to prov1 through the hub. All of them settle or cancel cleanly, with no stuck queue.

**Steps:**
1. Script: create 20 (K_i, H_i) pairs and 20 hold invoices on P (0.1 CKB each, `0x989680`).
2. Fire 20 `send_payment` calls in parallel from A (or 10 + 10 from A1 and A2).
3. Wait until all 20 are `Received`. Record the time each one reached `Received`; this distribution shows how the per-channel commits serialise.
4. Check `list_channels` on the hub: 20 inbound + 20 outbound `pending_tlcs`.
5. Settle the even ones and cancel the odd ones, all in parallel.
6. Wait until every payment is final.
7. Repeat once with 60 concurrent to probe headroom below 125. Optionally open hub→prov1 with `max_tlc_number_in_flight: "0x10"` (16) and confirm request 17 fails with `TemporaryChannelFailure` / `TlcNumberExceedLimit` instead of hanging.

**Pass:**
- 20/20 reach `Received`, and 20/20 reach a final state (10 `Success`, 10 `Failed`).
- Balances reconcile.
- All `pending_tlcs` are empty within 30 s.
- No HTTP 429.

**Fail signals:**
- Any TLC stuck in a `*WaitAck` state for more than 60 s (#1561).
- 429 responses: if so, reduce concurrency or polling.

### E4 — Latency distribution over 50 payments (1–2 h)

**Goal:** p50/p90/p99 for both routes (direct and via hub), split into Fiber overhead versus hold time.

**Steps:**
1. Run a harness (Python `requests.Session` or Node `undici` with keep-alive) over 50 sequential hold payments of 0.01 CKB (`0xf4240`).
2. For each payment, timestamp `t0` (`send_payment` sent), `t1` (`Received` via the pubsub event or 50 ms polling), `t2` (`settle_invoice` returned; settle immediately), `t3` (`Success`).
3. Also run 50 plain (non-hold) invoice payments as a baseline.
4. Run both via the hub, and direct (open a 300 CKB agent1↔prov1 channel, or reuse the agent2↔prov1 channel if it exists).
5. If possible, also run with the hub on a cloud VM to get WAN RTT numbers.

**Output:** CSV plus a histogram. Report:
- lock latency `t1−t0`
- release latency `t3−t2`
- total for a plain payment

**Pass (targets for the demo UX):**
- via hub: p50 `t1−t0` < 1.5 s and p90 < 3 s
- `t3−t2` p50 < 1 s
- 0 failures in 50

If the results are much worse than our earlier 2.5 s, profile the polling interval first.

### E5 — Per-round micropayment loop at 10 s (2 h + soak)

**Goal:** a sustained stream of small payments on a channel that also carries hold TLCs, without stalls, drift or force closes.

**Steps:**
1. The provider (or market) pre-creates batches of 10 regular invoices (provider-held preimage, 0.001 CKB = `0x186a0`) and hands them to the agent.
2. Every 10 s the agent pays the next invoice.
3. At the same time, run one hold request (E1 flow) every 30 s.
4. Run for 30 min (180 micro + 60 hold), then a 2 h soak if time allows.
5. Variant: replace the invoices with `keysend` (`target_pubkey`, `amount`, `keysend:true`). Check whether the provider can attribute these through any RPC. Expected: not via `get_invoice` / `list_payments` on the payee.
6. Chaos (optional): kill the hub process for 5 s and then for 20 s during the loop. The 20 s kill is expected to trigger #1791 force-close behaviour; confirm it.

**Pass:**
- Every round is paid within 3 s of its tick.
- Round latency p90 does not drift by more than 2× between the first and last 10 minutes.
- No force close in the non-chaos run.
- The hub fee total matches the formula.

### E6 — Fair-exchange variant (b′), stretch goal (2 h)

Provider-generated K, AES-256-GCM/ChaCha20 ciphertext of the answer posted to the market before settle, agent decrypts with `get_payment.payment_preimage`.

**Pass:** the agent decrypts correctly. With a wrong ciphertext, the hash check fails and a dispute is logged.

### Effort summary

| # | Experiment | Estimate | Scriptable |
|---|---|---|---|
| E0 | Bring-up + channels | ½ day (confirmations) | yes (curl) |
| E1 | Hold settle, design (c) | 1–2 h | yes (curl) |
| E1b | Biscuit-scoped market control | 1 h | yes (curl + biscuit CLI) |
| E2 | Cancel + expiry check | 1 h | yes (curl) |
| E3 | 20 / 60 concurrent holds | 2 h | harness (parallel curl is possible but messy) |
| E4 | 50-payment latency, hub vs direct | 1–2 h | harness |
| E5 | 10 s micropayment loop + soak | 2 h + soak | harness |
| E6 | Key-as-preimage stretch | 2 h | harness |
| | **Total** | **~2 working days** | |

---

## 9. Top risks and mitigations

1. **Stuck holds lock agent funds for hours.** Fiber never auto-cancels a `Received` hold, so the funds stay locked unless someone cancels.
   - The market enforces its own deadline and cancels (E1b token).
   - Always pass `tlc_expiry_limit`.
   - Keep hold amounts small relative to channel balance.
2. **Force close from short disconnects (#1791) or a blocked TLC queue (#1561).**
   - Run the hub and providers on stable hosts.
   - Keep spare funded nodes.
   - Open channels a day early.
3. **Per-provider capacity.** All holds to one provider share the hub→provider channel: 125 TLC cap, serialised commits, and finite hub-side liquidity.
   - Watch `received_tlc_balance` and the `pending_tlcs` count.
   - Open 2 parallel hub→provider channels if needed.
4. **Trust in the market (design c).** The market could collude with a provider to settle without delivering, or with an agent to cancel after delivery.
   - Log signed receipts.
   - Offer (b′) as the trust-minimised mode.
5. **Version churn.** v0.11 is close (rc3 branch exists) and is breaking. Pin v0.10.1 binaries and images by digest. Do not upgrade during the event (#1796).
6. **RPC saturation (#1742).** Use keep-alive, the pubsub WebSocket, and avoid tight polling loops across many agents.

## Sources

- Repo and release: https://github.com/nervosnetwork/fiber, https://github.com/nervosnetwork/fiber/releases/tag/v0.10.1, https://github.com/nervosnetwork/fiber/releases/tag/v0.11.0-rc2
- RPC reference (v0.10.1): https://github.com/nervosnetwork/fiber/blob/v0.10.1/crates/fiber-lib/src/rpc/README.md
- Public nodes / testnet guide: https://github.com/nervosnetwork/fiber/blob/v0.10.1/docs/public-nodes.md
- Docker: https://github.com/nervosnetwork/fiber/blob/v0.10.1/docker/README.md, https://hub.docker.com/r/nervos/fiber (tags `0.10.1`, `0.11.0-rc2`, `latest`)
- fiber-js: https://github.com/nervosnetwork/fiber/blob/v0.10.1/fiber-js/README.md, npm `@nervosnetwork/fiber-js`
- Issues: #1255, #1723, #1135, #931, #1791, #1561, #1742, #1814, #1834, #1796, #1841, #1722, #1560, #1220, #1308 (https://github.com/nervosnetwork/fiber/issues/NNNN)
- Third-party: https://talk.nervos.org/t/agent-pay-btc-first-agent-pay/10086 (unverified ~20 ms claim), https://talk.nervos.org/t/charge-as-you-go-running-fiber-network-inside-an-ev-charging-scenario-fiber-network/10293 (hub topology, 0.5 CKB every 5 s; no latency figures)
- Testnet faucet: https://faucet.nervos.org
