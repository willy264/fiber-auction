# HANDOFF: Fiber agent auction

**For any agent continuing this work.** Read this file first. Then read `KICKOFF.md` (the owner's rules) and `docs/PRD.md` + `docs/BUILD-PLAN.md` (the approved plan). Update this file each time you finish a feature: add the entry to the log at the bottom, and correct the status, next-step and known-issue sections.

Last updated: 18 Dec 2026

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

- **No Claude attribution (owner, 17 Dec, top priority):** never add a `Co-Authored-By: Claude` trailer, a "Generated with Claude Code" line, or Claude as a collaborator. It distracts the judges. Commit only under the owner's own git identity. Done 18 Dec: all old trailers were stripped (code unchanged, 45 tests pass). The old history is in the branch `backup/before-removing-coauthor-lines`: **never push it; push only `main`**. Commit IDs quoted in this file before 18 Dec are the old ones; find a commit by its message.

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
| `src/fiber/rpc.mjs` | JSON-RPC client for fnn (hold invoices, payments, balances) | done; used live by the market, SDK, spike and chaos |
| `src/fiber/mock.mjs` | In-memory hold-invoice fake, **tests only** | done |
| `src/provider/adapter.mjs`, `main.mjs` | Sidecar in front of llama.cpp: `/v1/serve` (measures TTFT), `/admin/fault` (crash, hang, empty) for chaos | done, run live (real answers in 1.6–2.8 s for 40 tokens) |
| `scripts/demo.mjs` | Start, stop and check the llama servers, adapters and market (`start` / `stop` / `status` / `logs <svc>`; pid files and logs in `.data/run/`) | working |
| `src/agent/sdk.mjs` | Agent SDK: submit + bid, checks the invoice on its own node, pays within its caps, verifies the receipt, confirms refunds. Also the budget-pacing autobidder | done; integration-tested; **works live** (17 Dec: real ask settled in 1.26 s, receipt verified; `parse_invoice` shape confirmed) |
| `src/agent/cli.mjs` | `node src/agent/cli.mjs agent1 ask "q" --bid 0.05`, `... balance` | works live |
| `scripts/replay.mjs` | Load replay: 3 agents, Poisson arrivals scaled by the measured congestion curve | written, **not yet run** |
| `src/monitor/*` | Congestion monitor (OpenRouter endpoint uptime + Claude status page every 5 min → `.data/monitor/monitor.db`, `profile.json`) | done, tested, **running** |
| `src/anchor/*` | CKB anchors: Merkle root of log ranges in a cell chain (format FAA1), provider stats, verifier | done, tested on testnet |
| `src/anchor/service.mjs` | The market's anchoring loop (own key `.data/market/anchor-ckb.key`, own chain; self-funds from the faucet) | done; running inside the market |
| `scripts/chaos.mjs` | Live chaos tests: crash, hang, empty, unpaid, market restart; each checks the agent's balance is restored to the shannon | **5/5 pass live** (17 Dec) |
| `scripts/nodes.mjs` | Install, start, stop, fund, open channels (`topology`) and **reconnect peers (`connect`)** for this project's 6 Fiber nodes | working |
| `scripts/spike.mjs` | M0 spike experiments e1–e5 (settle, cancel, concurrency, latency, 10 s loop) | done; **all pass, Gate 1 passed** — see `spike/RESULTS.md` |
| `scripts/verify-anchors.mjs`, `scripts/anchor-demo.mjs` | Verify anchors against the log (and report whether the type script enforces the chain); standalone anchor demo | done |
| `contracts/anchor-type/` | Rust CKB type script: anchors form one append-only chain (Type ID; seq+1, contiguous records, linked roots, same log key, provider stats never decrease, no deletion). `cargo test --lib`; build: `cargo build --release --target riscv64imac-unknown-none-elf --bin faa-anchor-type`; committed binary in `build/` (8,072 bytes) | done, deployed |
| `config/anchor-type.json`, `scripts/deploy-anchor-type.mjs`, `scripts/anchor-type-check.mjs` | Deployment record (code hash, cell dep tx `0x3b33a284…d2f8`); deploy script (own key `.data/deploy/ckb.key`); live attack test on a throwaway chain | done |
| `config/demo.json` | Topology, prices (shannons), agent profiles. Committed, no secrets | written |
| `dashboard/` | Live market dashboard served by the market at http://127.0.0.1:8400/ (price chart, providers with demo fault buttons, live requests, proof panel with invoice/TLC/balance/preimage checks, rounds, anchors, auction vs fixed price). `/?demo=1` runs on `fixture.json` (made by `scripts/gen-fixture.mjs`) | done; `?demo=1` checked visually (headless Edge screenshot, 17 Dec); live view still to check during a replay |
| `.data/` (git-ignored) | Fiber binaries and node data, keys, DBs, models, llama.cpp, logs | — |

## 3a. WHERE IT RUNS NOW: the AWS server 51.21.54.215 (moved 17 Dec, owner-approved)

The live stack (6 Fiber nodes, llama servers, adapters, market, monitor, anchor service) runs on the **Handoff server** (`ssh -i ~/.ssh/handoff_oracle ubuntu@51.21.54.215`), in its own folder `~/fiber-agent-auction`, with its own nodes, wallets and keys. The owner approved this on 17 Dec on these terms:
- don't touch Handoff's files, nodes (ports 8247–8268), funds, Caddy (80/443) or port 8080/2019;
- nothing is public: every port binds 127.0.0.1;
- making a page public means changing Caddy or the AWS firewall, and that needs a **separate ask**.

**Never start the PC copy.** The old node/market/monitor data on the PC is in `.data/moved-to-aws/`, which has a warning README. Two copies of a Fiber node with the same key would break its channels.

```bash
ssh -i ~/.ssh/handoff_oracle ubuntu@51.21.54.215
cd ~/fiber-agent-auction
node scripts/nodes.mjs status                  # then: start, connect (same commands as section 4)
FAA_LLAMA_THREADS=1 node scripts/demo.mjs start  # ALWAYS 1 thread: 2 vCPUs are shared with Handoff
setsid nohup node src/monitor/main.mjs run >> .data/monitor/run.log 2>&1 &   # monitor
# dashboard from the PC:  ssh -i ~/.ssh/handoff_oracle -N -L 8400:127.0.0.1:8400 ubuntu@51.21.54.215
#                         then open http://127.0.0.1:8400/
```

- **Updating the code there:** the server has no git remote. On the PC, run `git bundle create faa.bundle main`, then `scp` it to `/tmp/`. On the server, run `git pull --ff-only /tmp/faa.bundle main`, then restart what changed.
- **Server facts:**
  - Ubuntu 24.04, 2 vCPUs, 3.8 GB RAM, no swap, Node 22;
  - fnn v0.10.1 (Linux) in `.data/fiber/dl`;
  - llama b13171 in `.data/dl-llama/llama-b13171`, with `libgomp.so.1` copied in from the Ubuntu package (no system install);
  - our stack uses about 1.7 GB, leaving about 2.1 GB available.
- **After a server reboot nothing restarts by itself:** run the block above. Making it automatic (crontab `@reboot` or systemd user units) changes the shared server's config, so ask the owner first.

## 4. How to run things (Windows PC, Git Bash or PowerShell, from the project root)

> Since 17 Dec the live stack runs on the server (section 3a). The commands below work the same there; on the PC, use them only for a fresh test stack, never with the moved data.

```bash
npm install                            # once (dependency: @ckb-ccc/core)
npm test                               # 45 unit + integration tests, no network needed
node scripts/nodes.mjs status          # are the 6 Fiber nodes up? L1 balances, channels
node scripts/nodes.mjs start           # start all nodes (after a reboot or sleep)
node scripts/nodes.mjs connect         # ALWAYS after a sleep: reconnect every node to the hub (else "no path found")
node scripts/demo.mjs start            # llama servers, adapters, market (dashboard: http://127.0.0.1:8400/)
node src/agent/cli.mjs agent1 ask "hi" --bid 0.05 --tokens 48   # one real paid request
node scripts/chaos.mjs                 # live refund tests (pauses provB while running)
node scripts/spike.mjs e1              # Fiber spike experiments e1–e5 (spike/RESULTS.md)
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

## 5. Current live state (17 Dec, on the server: section 3a)

- **Checks run on the server after the move (17 Dec):**

  | Check | Result |
  |---|---|
  | CLI ask | Settled; TTFT 384 ms, wall 2.1 s, verified |
  | `chaos.mjs crash` | PASS; refund to the shannon |
  | spike e1 on provB | lock 117 ms, release 107 ms |
  | Typed anchor #3 | tx `0xbfb244ed…ef7e23`, records 1339–1340 |
  | `verify-anchors.mjs` | all 3 PASS, "ENFORCED" |
  | Dashboard via tunnel (`dash-check.mjs`) | "live", no JS errors |
- **Fiber nodes:** all 6 installed and funded; same keys and channels as on the PC.
- **Channels:** all 5 are ChannelReady (17 Dec): hub→provA and hub→provB (2,000 CKB, public), agent1/2/3→hub (1,500 CKB, private).
- **Model:** `.data/models/qwen2.5-0.5b-instruct-q4_k_m.gguf` is complete (491,400,032 bytes; SHA-256 `74a4da8c…a7d9db` matches the official LFS checksum).
- **Services:** `node scripts/demo.mjs start` launches llama-provA (port 8601, 1 slot), llama-provB (8602, 2 slots), both adapters and the market. On the server, always start them with `FAA_LLAMA_THREADS=1`.
- **llama.cpp:** the b13171 Windows CPU build is unzipped in `.data/dl-llama/` (`llama-server.exe`).
- **Monitor:** running since 13 Dec (gaps while the PC slept). It needs 3+ days for a "measured" profile; until then the replay uses the flagged fallback (official peak windows).
- **Anchor test chain** (from the anchor module's own test): testnet txs `0xec2ff5fc…3eea30` and `0xfde432e8…23abb11`. The market will use a separate chain.

## 6. Milestone status (build plan IDs)

| # | Milestone | Status |
|---|---|---|
| M0 | Fiber spike (e1–e5) | ✅ **Gate 1 passed** 17 Dec (lock p90 144 ms; 100 concurrent holds OK) — `spike/RESULTS.md` |
| M1 | Congestion monitor | ✅ done (committed), running |
| M2 | Auction engine | ✅ done (committed) |
| M3 | Payment loop | ✅ works live on testnet (17 Dec) |
| M4 | Provider adapter | ✅ done (committed), real inference verified |
| M5 | Agent SDK + autobidder + CLI | ✅ done, works live |
| M6 | Dashboard | ✅ done (committed 17 Dec); fixture mode checked in headless Edge 18 Dec with no JS errors; public route is live under `/auction/` |
| M7 | CKB anchors | ✅ done (committed); the market's anchor service is running |
| M7b | Append-only type script (Rust) | ✅ done 17 Dec (50a077e): deployed on testnet, 4 attacks rejected by CKB. The market's anchor service starts a new **typed** chain (from record 1) at its next restart |
| M8 | Biscuit-scoped market control | ✅ done 17 Dec, applied live to provA/provB (market token: invoices only, expires 2027-03-17; re-mint with `nodes.mjs biscuit`) |
| M9 | Load replay + chaos tests | ✅ chaos 5/5 live; **Gate 2 passed** (1-hour replay, 1,014 requests, balances reconcile to the shannon) |
| M10 | Reserved lanes | ❌ (could; only after the core works) |
| M11 | Encrypted-answer mode | ❌ (could) |
| M12 | Judge kit | ❌ |
| M13 | README, docs, demo video | ✅ README and market/business-model section done; narrated demo video made 18 Dec (`.data/video/demo.mp4`, scripts in `scripts/video/`); interviews still open |

## 7. Next steps, in order (updated 18 Dec)

> **Hackathon rules (organisers' FAQ, 18 Dec):**
> - **Judging criteria:** product value, market potential, functional completeness, user experience.
> - **Required:** a **publicly hosted product interface** plus a video (under 10 min) showing the Fiber functionality.
> - **Top-scoring projects:** judges ask for repo access at the technical round.
> - **Submitting:** on CKBoost (JoyID or Metamask, testnet CKB from faucet.nervos.org); fallback email: lotus@nervos.community, before the deadline.
> - **AI allowance:** keep the invoice.
> - **Winners:** about end of Jan or early Feb.
>
> **Top priorities now:**
> - (a) **Done 18 Dec:** public read-only dashboard via additive Caddy route at `https://51-21-54-215.sslip.io/auction/` and `http://51.21.54.215/auction/`; Fiber/RPC/admin ports remain private.
> - (b) **Done 18 Dec:** market and business-model section in the README and dashboard, with sourced figures and the prototype's measured routing fee.
> - (c) A longer video (4-6 min) with a contested auction, the proof panel, the Biscuit refusal and the market story.
> - (d) A private GitHub repo for the judges.
>
> Deadline: unknown, asked the owner.


1. **M12 Docker kit (`docker/`, never built or run).** It needs 3-4 GB of free RAM: the owner must close Chrome, Spotify and Steam and start Docker Desktop (VS Code cannot be closed: the agent runs in it). Then run `FAA_PORT=8410 docker compose -f docker/compose.yml up --build`. The first run downloads the model, makes 6 faucet claims and spends about 15 min opening channels. Fix whatever breaks, then commit.
2. **Demo video:** done (`.data/video/demo.mp4`). Optional: re-record during a short `replay.mjs` run so the price moves live on camera.
3. **The owner gives a private GitHub remote:** push `main` only, never the `backup/...` branch. Check there are no Claude trailers first (section 2).
4. **Ask the owner:** a public dashboard (Caddy or AWS firewall change), and auto-start after a server reboot.
5. Interviews (research/D); the organisers' "new projects only" rule.
6. Could: M10 reserved lanes, M11 encrypted-answer mode.

## 8. Known issues and lessons (read before debugging)

- **"PathFind error: no path found" while every channel is ChannelReady = a peer is offline.** After the PC slept, provA had lost all its peers and fnn never reconnected. Run `node scripts/nodes.mjs connect`. Diagnose with `list_peers` on the hub (8411) and `send_payment {target_pubkey, amount, keysend:true, dry_run:true}` from the hub to each provider.
- **provA and provB require Biscuit tokens on every RPC** (since 17 Dec). Scripts get the owner token automatically through `src/fiber/clients.mjs` (`nodeClient`). A raw `curl` to ports 8421/8431 needs `-H "authorization: Bearer $(cat .data/fiber/provA/owner.token)"`. The market's token is in `.data/market/tokens/`. If the market token expires, the market cannot settle or cancel: re-run `nodes.mjs biscuit` and restart the market (the node keys stay, so no node restart is needed).
- **Use `https://testnet.ckb.dev/` for nodes, not `testnet.ckbapp.dev`.** The template default `testnet.ckbapp.dev` times out on large responses: the 2.3 MB genesis block that channel funding reads took over 60 s. As a result, every channel funding failed with "error decoding response body". `nodes.mjs install` now rewrites `ckb.rpc_url` accordingly.
- **Open channels one at a time.** `topology` waits for ChannelReady and reopens aborted fundings. `open_channel` needs the peer's Init handshake first ("feature not found" → retry after a few seconds).
- **Fiber never auto-cancels a `Received` hold.** The market must cancel at its own deadline. Always pass `tlc_expiry_limit` on `send_payment`, or funds can be locked for days (research/C §3.3).
- **Settle and cancel are allowed only on the provider's node.** 125 pending TLCs per channel direction. TLC updates on one channel are serialised.
- **Don't poll fnn RPC tighter than about 200 ms** (HTTP 429, Fiber #1742).
- **CCC 1.25:** `ClientPublicTestnet.open()` returns an owner; call `dispose()` or the process never exits (handled in `src/anchor/anchor.mjs`).
- **The PC sleeps** (the reason for the move to the server, section 3a). Short disconnects can force-close channels (#1791). The server does not sleep, but after a reboot everything must be restarted by hand.
- **Monitor coverage is thin:** on 17 Dec, 3.6 days of data cover only 21 of 168 hour-of-week bins, because the PC slept. The profile says "measured", but each bin is a single observation. The replays so far used the fallback profile (the official peak windows).
- **Headless screenshots of the live dashboard can show "reconnecting":** the SSE stream keeps the page loading. Use `node scripts/dash-check.mjs`, which reported "live" with no JS errors.
- **The OpenRouter keyless API returns no latency fields,** so the congestion index is uptime-only for now.
- **Git warns about LF→CRLF.** Harmless.

## 9. Decisions still waiting on the owner

- **A git remote:** none has been given yet; never push until there is one.
- **On the shared server:** the public dashboard is live through Caddy; auto-start after a reboot still needs a separate approval.

- **Spending:** the VM, Vast.ai GPU hours and API credit (see §2).
- **Interviews** (research/D): does the owner send them, or does the agent draft them? Planned after 18 Dec.
- **"New projects only" rule:** ask the organisers of the next Nervos hackathon before building in public.

---

## Log (newest first)

- **18 Dec (public dashboard):** Live and read-only at **https://51-21-54-215.sslip.io/auction/** (also http://51.21.54.215/auction/). Set up by another session in the server's Caddy (backups: `/etc/caddy/Caddyfile.before-faa-*`): `/auction/v1/admin*` returns 404, writes to `/auction/v1/requests` return 405, and Handoff's sites are unchanged. `dash-check` shows "live" with no JS errors. Link added to `docs/submission-answers.md`.

- **18 Dec:** Demo video uploaded by the owner: https://vimeo.com/1256613101. Linked in README and in `docs/submission-answers.md`, whose video and GitHub links are now filled in; the untested Docker kit line was removed.

- **18 Dec (pushed):** `main` pushed to **https://github.com/willy264/fiber-auction** (PUBLIC, the owner's choice, made knowing the server address is in the docs). Push only `main`; never the `backup/before-removing-coauthor-lines` branch. No Claude trailers.

- **18 Dec:** Team of two. U-Iriamuzu (owner): development. Rachel Oni (@rachelakin on Telegram): business development, design, video compiling. Team answer updated in `docs/submission-answers.md`; the owner's Telegram handle is still to be filled in.

- **18 Dec (submission answers):** Drafted all 15 CKBoost "Share your project details" answers in `docs/submission-answers.md`. They are market- and customer-focused, with sourced figures (MarketsandMarkets, OpenRouter State of AI 2026, Fireblocks and TRM Labs on x402) and stated TAM/SAM/SOM assumptions. `[brackets]` mark what only the owner can fill: team, team name, real user conversations, links. No user interviews have been done yet; don't claim any. The final-quest answers (pitch, video, hosted demo, what works) are at the end of the same file, in plain language. The owner must edit before submitting (the organisers penalise unedited AI text).

- **18 Dec (public read-only hardening):** The Caddy route now returns 404 for `/auction/v1/admin/*` and 405 for public request writes, bid raises, and withdrawals. Public GETs for the dashboard, audit data, proof, anchors, and SSE remain available.

- **18 Dec (public dashboard):** With explicit owner approval, added an additive Caddy route on the shared server. `https://51-21-54-215.sslip.io/auction/` serves the live dashboard over HTTPS, and `http://51.21.54.215/auction/` serves the approved IP route over HTTP. The existing Mlango/Handoff site and hub WebSocket host remain in place. Public live and fixture checks passed with no JavaScript errors.

- **18 Dec (public path prep):** Dashboard API and SSE URLs now retain a Caddy path prefix, so the live interface works under `/auction/` as well as `/`. This is ready for the approved additive route on the shared server.

- **18 Dec (dashboard UX):** Added a visible fixture-demo link with a live-market return link, keyboard-accessible request rows, focus styling, mobile-safe wrappers for rounds and anchors, an explicit admin-token label, table accessibility labels, retrying recent-request loading after a transient failure, and proof polling that stops at final states. Headless Edge fixture check passed with 28 requests, 10 rounds, 3 anchors, and no JS errors. `npm test` remains 45/45.

- **18 Dec (market story):** Added a market and business-model section to `README.md` and a public dashboard panel explaining bursty demand, fixed provider priority premiums, pay-on-delivery, and the prototype's Fiber routing-fee revenue. The figures link back to the checked-in congestion research. `npm test` remains 45/45; the local Docker daemon and browser automation were unavailable, so the Docker kit and a live visual check remain untested.

- **18 Dec (demo video):** ElevenLabs set up (`npx @elevenlabs/cli onboard init`; key in `.env`, git-ignored; SDK is a devDependency). `video/script.json` holds 7 narrated scenes. `scripts/video/narrate.mjs` voices them with ElevenLabs (George, eleven_v4; 1,425 characters). `scripts/video/record.mjs` records the live server: the dashboard through a tunnel, plus real commands (a paid ask, chaos crash, verify-anchors) shown in a terminal panel. It builds `.data/video/demo.mp4` (1:53, 1080p). Re-record one scene with `record.mjs <sceneId>`; the final cut is re-joined automatically. The Docker kit is still untested: only 1.7 GB of RAM was free and Docker Desktop was not running.

- **18 Dec:** With the owner's approval, rewrote the commit messages to drop every Claude trailer. The code tree is byte-identical, 45 tests pass, and the server's copy was replaced with the clean history; the stack kept running.

- **18 Dec:** The owner set a new rule: no Claude attribution in commits (section 2). Listed what remains (sections 7 and 9). Fixed the stale M13 row.

- **17 Dec (moved to AWS):** with the owner's approval, the whole live stack moved from the PC to the Handoff server 51.21.54.215. The move:
  1. Stopped everything on the PC.
  2. Copied the node, market, monitor, anchor and deploy state to `~/fiber-agent-auction/.data` on the server (`chmod 600` on the keys).
  3. On the PC, renamed the old copies to `.data/moved-to-aws/`.
  4. Installed the Linux fnn and llama there.
  5. Started the stack with `FAA_LLAMA_THREADS=1` (58e23af).

  Same node keys, channels and typed anchor chain. All checks passed (section 5). Handoff's own files, nodes and Caddy were not touched.

- **17 Dec (typed anchors live):** The market's anchor chain is now typed (Type ID `0xa057bbacc7a801d1…`, genesis tx `0x7054ce9b…5cea`). Anchors #1 (records 1–1337) and #2 pass `verify-anchors.mjs`, which reports "on-chain rules: ENFORCED". **Bug found and fixed:** provider stats were in memory only and reset when the market restarted. Under the type script, the next anchor would then have lowered the counts and CKB would have rejected it, so anchoring would have stopped for good. The engine now rebuilds the stats from the requests table at startup (test added; 45 pass). The old untyped chain (#1–#6, written during the replay) is retired.
- **17 Dec (M8):** Biscuit RPC auth on provA/provB. The market's token works for invoices only; on the live nodes it is refused for node_info, list_channels, list_peers, send_payment and shutdown_channel. A real ask settled through it, chaos crash and hang passed (refunds through it), and spike e1 on provB passed through the owner token. `nodes.mjs` also gained `fund --if-low --wait` (for Docker).
- **17 Dec (Gate 2):** 1-hour load replay passed: 1,014 requests, 0 left open, every Fiber balance reconciled to the shannon; peak priority price 0.0123 CKB vs 0.0006 calm. `replay.mjs` now does the Gate 2 reconciliation itself. Details in `spike/RESULTS.md`.
- **17 Dec (M7b, 50a077e):** Anchor type script written in Rust, 8 KB, deployed to testnet. Live test: genesis + append accepted; skip-a-seq, lowered stats, destroy and fork all rejected by CKB with the script's own codes (7, 11, 13, 15) although the market's key signed them. **Work in progress, uncommitted:** (a) M8 Biscuit: `src/fiber/clients.mjs` (`nodeClient`), every script switched to it, `nodes.mjs biscuit`; the scoping was verified on a throwaway fnn (scoped token: invoices only; expired token refused), but it is **not yet applied to provA/provB** (needs `nodes.mjs biscuit`, then restart those two nodes, after the replay); (b) M12 Docker kit: `docker/Dockerfile`, `docker/run.sh`, `docker/compose.yml`, `.dockerignore`, `nodes.mjs fund --if-low --wait`, `FAA_HOST`/`FAA_LLAMA` env; **not yet built or run** (Docker Desktop was not running).
- **17 Dec (privacy fix, 1a8b484):** The public SSE feed and `/v1/market` were broadcasting every agent's answer and open invoice, and anyone with a request id could withdraw it or raise its bid. Now submit returns a per-request `key`; the full view, raise and withdraw need header `x-request-key` (or the admin token). Added `GET /v1/requests?recent=N` (public view) for the dashboard backlog and `scripts/dash-check.mjs` (headless Edge via DevTools: connection pill, rows, JS errors). 44 tests pass. **The running market was started before this commit: restart it (`demo.mjs stop market`, `start market`) after the Gate 2 replay finishes.**
- **17 Dec (later):** Fixed "no path found" (provA had lost its peers after sleep; added `nodes.mjs connect`). **M0 spike: Gate 1 passed** (e1–e5, plus e3 with 100 holds; E5: 80 payments in 10 min, 0 failures). First live end-to-end paid request through the market. Chaos 5/5 pass live. Committed the M6 dashboard (1286fbb) plus API fixes (round times, provider fault mode, anchor funding note).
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
