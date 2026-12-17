// The market engine: per-model queues, provider slots, auction rounds, and the pay-on-delivery state machine.
//
// A request moves through these states (PRD §4.2):
//   Queued -> Won -> Invoiced -> Locked -> Serving -> Delivered -> Settled          (the happy path)
//   Queued -> Expired | Withdrawn                                                   (never won)
//   Invoiced -> Unpaid       the winner did not lock payment in time; invoice cancelled, slot freed
//   Locked/Serving/Delivered -> Cancelled   provider failed, timed out, or the answer was malformed; invoice
//                            cancelled, so the agent's locked money returns in full (zero fee)
//   any -> Unknown            only while reconciling after a restart; resolved from the provider's invoice status
//
// Design (c) from research/C: the market makes the secret K and gives providers only H = sha256(K). The provider
// node's hold invoice can be settled only with K, and the market reveals K only once it holds a valid answer.
// K is stored in the market DB, never passed to the market's own Fiber (hub) node.
import { EventEmitter } from "node:events";
import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { clearRound, basePrice } from "./auction.mjs";

export const FINAL = new Set(["Settled", "Cancelled", "Unpaid", "Expired", "Withdrawn", "Rejected"]);
const OCCUPYING = new Set(["Won", "Invoiced", "Locked", "Serving", "Delivered"]);

const sha256 = (buf) => "0x" + createHash("sha256").update(buf).digest("hex");
const toJson = (v) => JSON.stringify(v, (k, x) => (typeof x === "bigint" ? { $big: x.toString() } : x));
const fromJson = (s) => JSON.parse(s, (k, x) => (x && typeof x === "object" && "$big" in x ? BigInt(x.$big) : x));

const DEFAULTS = {
  roundMs: 10_000,
  reserve: 0n,
  payWindowMs: 20_000, // a winner must lock payment within this, or the slot goes to the next round
  serveTimeoutMs: 90_000,
  pollMs: 400, // invoice status polling; keep >= 200 ms (Fiber #1742)
  maxDeadlineMs: 600_000,
  invoiceExpirySec: 180,
};

/**
 * @param {object} o
 * @param {import('node:sqlite').DatabaseSync} o.db
 * @param {ReturnType<import('./log.mjs').makeLog>} o.log
 * @param {Array<{id:string, model:string, slots:number, pricePerRequest:bigint, pricePer1kTokens:bigint, fiber:object}>} o.providers
 * @param {(provider:object, req:object) => Promise<{content:string, usage?:{completion_tokens?:number}, ttft_ms?:number}>} o.dispatch
 * @param {object} [o.config]
 */
export function makeEngine({ db, log, providers, dispatch, config = {} }) {
  const cfg = { ...DEFAULTS, ...config };
  const ev = new EventEmitter();
  ev.setMaxListeners(100);
  db.exec(`CREATE TABLE IF NOT EXISTS requests (id TEXT PRIMARY KEY, state TEXT NOT NULL, json TEXT NOT NULL)`);
  db.exec(`CREATE TABLE IF NOT EXISTS rounds (n INTEGER PRIMARY KEY, model TEXT, at INTEGER, json TEXT NOT NULL)`);
  const upsert = db.prepare("INSERT INTO requests (id, state, json) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET state = excluded.state, json = excluded.json");
  const insertRound = db.prepare("INSERT INTO rounds (n, model, at, json) VALUES (?, ?, ?, ?)");

  /** @type {Map<string, any>} */
  const reqs = new Map();
  for (const row of db.prepare("SELECT json FROM requests WHERE state NOT IN ('Settled','Cancelled','Unpaid','Expired','Withdrawn','Rejected')").all()) {
    const r = fromJson(row.json);
    reqs.set(r.id, r);
  }
  let roundNo = db.prepare("SELECT COALESCE(MAX(n), 0) AS n FROM rounds").get().n;
  const providerById = new Map(providers.map((p) => [p.id, p]));
  const stats = new Map(providers.map((p) => [p.id, { delivered: 0, cancelled: 0, unpaid: 0, ttfts: [] }]));
  let timer = null;
  let stopped = false;

  function save(r, event) {
    r.version = (r.version ?? 0) + 1;
    r.updated_at = Date.now();
    upsert.run(r.id, r.state, toJson(r));
    if (FINAL.has(r.state)) reqs.delete(r.id);
    ev.emit("request", publicView(view(r)), event); // public feed: no answer, no invoice
    ev.emit(`req:${r.id}`, view(r));
  }

  function setState(r, state, extra = {}, event = state) {
    Object.assign(r, extra, { state });
    (r.history ??= []).push({ state, at: Date.now() });
    save(r, event);
    if (FINAL.has(state)) logOutcome(r);
  }

  function countOutcome(r) {
    const s = stats.get(r.provider);
    if (!s) return;
    if (r.state === "Settled") {
      s.delivered++;
      if (r.ttft_ms != null) s.ttfts.push(r.ttft_ms);
      if (s.ttfts.length > 500) s.ttfts.shift();
    } else if (r.state === "Cancelled") s.cancelled++;
    else if (r.state === "Unpaid") s.unpaid++;
  }
  // Provider stats are cumulative over the market's whole history, not since the last restart: they go into the CKB
  // anchors, whose type script rejects any anchor where a provider's counts go down.
  for (const row of db.prepare("SELECT json FROM requests WHERE state IN ('Settled', 'Cancelled', 'Unpaid') ORDER BY rowid").all()) {
    countOutcome(fromJson(row.json));
  }

  function logOutcome(r) {
    countOutcome(r);
    log.append("outcome", {
      req: r.id,
      agent: r.agent,
      model: r.model,
      provider: r.provider ?? null,
      round: r.round ?? null,
      mode: r.mode ?? null,
      bid: r.bid,
      priority_price: r.priority_price ?? null,
      amount: r.amount ?? null,
      payment_hash: r.payment_hash ?? null,
      // After settlement K is public anyway (the payer learns it); publishing it lets anyone check sha256(K) = H.
      preimage: r.state === "Settled" ? r.K : null,
      state: r.state,
      reason: r.reason ?? null,
      ttft_ms: r.ttft_ms ?? null,
      completion_tokens: r.completion_tokens ?? null,
    });
  }

  /** The public view of a request: never K before settlement, never the answer before settlement. */
  function view(r) {
    const settled = r.state === "Settled";
    return {
      id: r.id,
      agent: r.agent,
      model: r.model,
      state: r.state,
      version: r.version,
      bid: r.bid.toString(),
      max_total: r.max_total.toString(),
      max_tokens: r.max_tokens,
      provider: r.provider ?? null,
      round: r.round ?? null,
      mode: r.mode ?? null,
      priority_price: r.priority_price?.toString() ?? null,
      base_price: r.base_price?.toString() ?? null,
      amount: r.amount?.toString() ?? null,
      payment_hash: r.payment_hash ?? null,
      invoice: r.state === "Invoiced" || r.state === "Locked" ? r.invoice : undefined,
      pay_by: r.pay_by ?? null,
      answer: settled ? r.answer : undefined,
      preimage: settled ? r.K : undefined,
      reason: r.reason ?? null,
      ttft_ms: r.ttft_ms ?? null,
      completion_tokens: r.completion_tokens ?? null,
      submitted_at: r.submitted_at,
      deadline_at: r.deadline_at,
      history: r.history,
    };
  }

  const modelProviders = (model) => providers.filter((p) => p.model === model && !p.paused);
  const occupied = (p) => [...reqs.values()].filter((r) => r.provider === p.id && OCCUPYING.has(r.state)).length;
  const freeSlots = (p) => Math.max(0, p.slots - occupied(p));
  const queueOf = (model) => [...reqs.values()].filter((r) => r.model === model && r.state === "Queued");

  /** Choose a provider with a free slot that fits the request's total cap; cheapest base price first. */
  function pickProvider(r, priorityPrice, taken) {
    const options = modelProviders(r.model)
      .filter((p) => freeSlots(p) - (taken.get(p.id) ?? 0) > 0)
      .map((p) => ({ p, base: basePrice(p, r.max_tokens) }))
      .filter((o) => o.base + priorityPrice <= r.max_total)
      .sort((a, b) => (a.base === b.base ? 0 : a.base < b.base ? -1 : 1));
    return options[0] ?? null;
  }

  function submit({ agent, model, messages, max_tokens = 128, bid = 0n, max_total, deadline_ms = 120_000 }) {
    if (!agent || typeof agent !== "string" || agent.length > 64) throw httpError(400, "agent id required (<= 64 chars)");
    if (!modelProviders(model).length) throw httpError(404, `no provider serves model ${model}`);
    if (!Array.isArray(messages) || !messages.length) throw httpError(400, "messages required");
    if (!Number.isInteger(max_tokens) || max_tokens < 1 || max_tokens > 4096) throw httpError(400, "max_tokens must be 1..4096");
    bid = BigInt(bid);
    if (bid < 0n) throw httpError(400, "bid must be >= 0");
    max_total = BigInt(max_total ?? 0);
    if (max_total <= 0n) throw httpError(400, "max_total (most you will pay in total, in shannons) required");
    deadline_ms = Math.min(Number(deadline_ms) || 120_000, cfg.maxDeadlineMs);
    const now = Date.now();
    const r = {
      id: "r_" + randomBytes(8).toString("hex"),
      key: randomBytes(16).toString("hex"), // the agent's secret for this request: full view, raise, withdraw
      agent, model, messages, max_tokens, bid, max_total,
      submitted_at: now, deadline_at: now + deadline_ms,
      state: "Queued", history: [{ state: "Queued", at: now }],
    };
    reqs.set(r.id, r);
    // No congestion: if nobody is waiting for this model and a slot is free, dispatch at once at the base price.
    const pick = queueOf(model).length === 1 ? pickProvider(r, 0n, new Map()) : null;
    if (pick) {
      win(r, pick, 0n, null, "instant");
    } else {
      save(r, "Queued");
    }
    return { ...view(r), key: r.key };
  }

  /** Does `key` belong to request `id`? (constant-time compare) */
  function owns(id, key) {
    const r = reqs.get(id) ?? (() => { const row = db.prepare("SELECT json FROM requests WHERE id = ?").get(id); return row ? fromJson(row.json) : null; })();
    if (!r?.key || typeof key !== "string" || key.length !== r.key.length) return false;
    return timingSafeEqual(Buffer.from(key), Buffer.from(r.key));
  }

  function raise(id, bid) {
    const r = reqs.get(id);
    if (!r) throw httpError(404, "no such open request");
    if (r.state !== "Queued") throw httpError(409, `can only raise a queued bid (state ${r.state})`);
    bid = BigInt(bid);
    if (bid < r.bid) throw httpError(400, "a bid can only go up");
    r.bid = bid;
    save(r, "BidRaised");
    return view(r);
  }

  function withdraw(id) {
    const r = reqs.get(id);
    if (!r) throw httpError(404, "no such open request");
    if (r.state !== "Queued") throw httpError(409, `can only withdraw a queued request (state ${r.state})`);
    setState(r, "Withdrawn", { reason: "withdrawn by agent" });
    return view(r);
  }

  function win(r, pick, priorityPrice, round, mode) {
    const K = "0x" + randomBytes(32).toString("hex");
    const H = sha256(Buffer.from(K.slice(2), "hex"));
    setState(r, "Won", {
      provider: pick.p.id, base_price: pick.base, priority_price: priorityPrice, amount: pick.base + priorityPrice,
      round, mode, K, payment_hash: H, won_at: Date.now(),
    });
    runPayment(r).catch((e) => console.error(`request ${r.id}:`, e.message));
  }

  /** Close a round for one model. Exposed for tests; the timer calls it every roundMs. */
  function closeRound(model) {
    const queued = queueOf(model);
    // Requests whose deadline passed while queued are expired, not auctioned.
    const now = Date.now();
    for (const r of queued) if (r.deadline_at <= now) setState(r, "Expired", { reason: "deadline passed while queued" });
    const live = queueOf(model);
    if (!live.length) return null;
    const ps = modelProviders(model);
    const k = ps.reduce((s, p) => s + freeSlots(p), 0);
    const bids = live.map((r) => ({ id: r.id, bid: r.bid, queuedAt: r.submitted_at }));
    const res = clearRound({ k, reserve: cfg.reserve, bids });
    roundNo++;
    const taken = new Map();
    const allocated = [], capped = [];
    for (const [ids, price, mode] of [[res.winners, res.price, "auction"], [res.standby, 0n, "standby"]]) {
      for (const id of ids) {
        const r = reqs.get(id);
        const pick = pickProvider(r, price, taken);
        if (!pick) { capped.push(id); continue; }
        taken.set(pick.p.id, (taken.get(pick.p.id) ?? 0) + 1);
        allocated.push({ r, pick, price, mode });
      }
    }
    const record = {
      round: roundNo,
      model,
      k,
      reserve: cfg.reserve,
      contested: res.contested,
      price: res.price,
      bids: live.map((r) => ({ req: r.id, agent: r.agent, bid: r.bid })),
      winners: allocated.filter((a) => a.mode === "auction").map((a) => ({ req: a.r.id, provider: a.pick.p.id })),
      standby: allocated.filter((a) => a.mode === "standby").map((a) => ({ req: a.r.id, provider: a.pick.p.id })),
      over_cap: capped,
    };
    const entry = log.append("round", record);
    insertRound.run(roundNo, model, entry.record.at, toJson(record));
    for (const a of allocated) win(a.r, a.pick, a.price, roundNo, a.mode);
    ev.emit("round", { ...record, at: entry.record.at, log_seq: entry.record.seq });
    return record;
  }

  async function pollInvoice(p, H) {
    return (await p.fiber.getInvoice(H)).status;
  }

  async function cancelHold(r, p, state, reason) {
    try {
      await p.fiber.cancelInvoice(r.payment_hash);
    } catch (e) {
      // Already cancelled or expired is fine; anything else is recorded for reconciliation.
      if (!/cancel|expired/i.test(e.message)) r.cancel_error = e.message;
    }
    setState(r, state, { reason });
  }

  async function runPayment(r) {
    const p = providerById.get(r.provider);
    // 1. Hold invoice on the provider's node, locked to H (the provider can't settle it without K).
    try {
      const inv = await p.fiber.newHoldInvoice({
        amount: r.amount,
        paymentHash: r.payment_hash,
        description: `fiber-agent-auction ${r.id}`,
        expirySec: cfg.invoiceExpirySec,
      });
      setState(r, "Invoiced", { invoice: inv.invoice_address, pay_by: Date.now() + cfg.payWindowMs });
    } catch (e) {
      setState(r, "Cancelled", { reason: `provider invoice failed: ${e.message}` });
      return;
    }
    // 2. Wait for the agent's payment to arrive and be held (invoice status Received).
    for (;;) {
      if (stopped) return;
      await sleep(cfg.pollMs);
      let status;
      try {
        status = await pollInvoice(p, r.payment_hash);
      } catch {
        status = null; // transient RPC error: keep polling until the pay window ends
      }
      if (status === "Received") break;
      if (Date.now() > r.pay_by || status === "Expired" || status === "Cancelled") {
        return cancelHold(r, p, "Unpaid", "agent did not lock payment in time");
      }
    }
    setState(r, "Locked", { locked_at: Date.now() });
    // 3. Serve. The money is held; the provider is now safe to start work.
    setState(r, "Serving", { served_at: Date.now() });
    let answer;
    try {
      const remaining = Math.max(1000, Math.min(cfg.serveTimeoutMs, r.deadline_at - Date.now()));
      answer = await withTimeout(dispatch(p, r), remaining, "provider timed out");
    } catch (e) {
      return cancelHold(r, p, "Cancelled", `not delivered: ${e.message}`);
    }
    // 4. Check delivery: well-formed, within the token cap and the deadline. (Not "correct": PRD §4.6.)
    const tokens = answer?.usage?.completion_tokens;
    const problem =
      typeof answer?.content !== "string" || !answer.content.trim() ? "empty answer"
      : tokens != null && tokens > r.max_tokens ? `answer over max_tokens (${tokens} > ${r.max_tokens})`
      : Date.now() > r.deadline_at ? "answer after deadline"
      : null;
    if (problem) return cancelHold(r, p, "Cancelled", `not delivered: ${problem}`);
    setState(r, "Delivered", { answer: answer.content, ttft_ms: answer.ttft_ms ?? null, completion_tokens: tokens ?? null, delivered_at: Date.now() });
    // 5. Release K: the provider's invoice settles, and the agent's node learns K as its receipt.
    for (let attempt = 1; ; attempt++) {
      try {
        await p.fiber.settleInvoice(r.payment_hash, r.K);
        break;
      } catch (e) {
        if (attempt >= 5) {
          // Leave it Delivered; reconcile() will settle it later from the stored K.
          r.settle_error = e.message;
          save(r, "SettleRetryLater");
          return;
        }
        await sleep(500 * attempt);
      }
    }
    setState(r, "Settled", { settled_at: Date.now() });
  }

  /** After a restart: resolve every open request from the provider's invoice status. */
  async function reconcile() {
    for (const r of [...reqs.values()]) {
      if (r.state === "Queued") continue;
      const p = providerById.get(r.provider);
      if (!p || !r.payment_hash) { setState(r, "Cancelled", { reason: "reconcile: no provider or invoice" }); continue; }
      let status = null;
      try {
        status = await pollInvoice(p, r.payment_hash);
      } catch (e) {
        r.reason = `reconcile: ${e.message}`;
        continue; // try again next start
      }
      if (status === "Paid") setState(r, "Settled", { reason: r.answer ? null : "settled before restart" });
      else if (r.state === "Delivered" && status === "Received") {
        try {
          await p.fiber.settleInvoice(r.payment_hash, r.K);
          setState(r, "Settled", { settled_at: Date.now() });
        } catch (e) {
          r.reason = `reconcile settle: ${e.message}`;
        }
      } else if (status === "Received") await cancelHold(r, p, "Cancelled", "market restarted before delivery");
      else if (status === "Open") await cancelHold(r, p, "Unpaid", "market restarted before payment");
      else setState(r, status === "Cancelled" ? "Cancelled" : "Unpaid", { reason: `reconcile: invoice ${status}` });
    }
  }

  function start() {
    stopped = false;
    timer = setInterval(() => {
      for (const model of new Set(providers.map((p) => p.model))) {
        try {
          closeRound(model);
        } catch (e) {
          console.error("round error:", e.message);
        }
      }
    }, cfg.roundMs);
  }

  function stop() {
    stopped = true;
    clearInterval(timer);
  }

  function get(id) {
    const r = reqs.get(id);
    if (r) return view(r);
    const row = db.prepare("SELECT json FROM requests WHERE id = ?").get(id);
    return row ? view(fromJson(row.json)) : null;
  }

  /** Resolve when the request's version moves past `since`, or after waitMs. */
  function waitChange(id, since, waitMs) {
    const cur = get(id);
    if (!cur || cur.version > since || FINAL.has(cur.state)) return Promise.resolve(cur);
    return new Promise((resolve) => {
      const done = (v) => {
        clearTimeout(t);
        ev.off(`req:${id}`, done);
        resolve(v);
      };
      const t = setTimeout(() => done(get(id)), waitMs);
      ev.on(`req:${id}`, done);
    });
  }

  function providerStats() {
    return providers.map((p) => {
      const s = stats.get(p.id);
      const sorted = [...s.ttfts].sort((a, b) => a - b);
      return {
        id: p.id, model: p.model, slots: p.slots, busy: occupied(p), paused: !!p.paused, fault: p.fault ?? "none",
        price_per_request: p.pricePerRequest.toString(), price_per_1k_tokens: p.pricePer1kTokens.toString(),
        delivered: s.delivered, cancelled: s.cancelled, unpaid: s.unpaid,
        median_ttft_ms: sorted.length ? sorted[Math.floor(sorted.length / 2)] : null,
      };
    });
  }

  function recentRounds(limit = 50) {
    return db.prepare("SELECT json, at FROM rounds ORDER BY n DESC LIMIT ?").all(limit).map((r) => ({ at: r.at, ...fromJson(r.json) }));
  }

  function snapshot() {
    const models = [...new Set(providers.map((p) => p.model))];
    return {
      config: { roundMs: cfg.roundMs, reserve: cfg.reserve.toString(), payWindowMs: cfg.payWindowMs, serveTimeoutMs: cfg.serveTimeoutMs },
      models: models.map((m) => ({ model: m, queued: queueOf(m).length, free_slots: modelProviders(m).reduce((s, p) => s + freeSlots(p), 0) })),
      providers: providerStats(),
      open: [...reqs.values()].map((r) => publicView(view(r))),
      round: roundNo,
    };
  }

  /** The newest requests, public view (the dashboard's backlog). */
  function recent(limit = 40) {
    return db.prepare("SELECT json FROM requests ORDER BY rowid DESC LIMIT ?").all(limit).map((row) => publicView(view(fromJson(row.json))));
  }

  return { submit, owns, recent, raise, withdraw, get, waitChange, closeRound, reconcile, start, stop, snapshot, recentRounds, providerStats, events: ev, providers };
}

/** What anyone may see: the answer and the invoice belong to the agent alone. The preimage stays: it is published
 * in the round log once the request settles. */
export function publicView(v) {
  if (!v) return v;
  const { answer, invoice, ...rest } = v;
  return rest;
}

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function withTimeout(promise, ms, msg) {
  let t;
  return Promise.race([promise, new Promise((_, rej) => (t = setTimeout(() => rej(new Error(msg)), ms)))]).finally(() => clearTimeout(t));
}
