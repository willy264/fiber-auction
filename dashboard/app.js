// Live dashboard for the Fiber agent auction (build plan M6). Plain ES module: no build step, no dependencies.
//
// Data: GET /v1/market (polled), /v1/rounds, /v1/anchors, /v1/requests/:id + /v1/proof/:id (proof panel), and the
// SSE stream /v1/events (hello, request, round, anchor). Amounts arrive in shannons (decimal strings, numbers or
// 0x-hex from Fiber); 1 CKB = 100000000 shannons. ?demo=1 renders dashboard/fixture.json instead (clearly bannered);
// normal mode never shows invented data.

const DEMO = new URLSearchParams(location.search).get("demo") === "1";
// When Caddy serves the dashboard below a path such as /auction/, keep API and SSE requests on that path.
const DASH_PREFIX = (() => {
  const p = location.pathname;
  if (!p || p === "/") return "";
  const slash = p.indexOf("/", 1);
  return slash < 0 ? p : p.slice(0, slash);
})();
const dashboardPath = (path) => `${DASH_PREFIX}${path}`;
const SH = 100_000_000n;
const TOKEN_KEY = "faa-admin-token";
const FINAL = new Set(["Settled", "Cancelled", "Unpaid", "Expired", "Withdrawn", "Rejected"]);

const S = {
  market: null,
  reqs: new Map(),      // id -> request view (newest version wins)
  rounds: new Map(),    // round number -> round record
  settled: new Map(),   // settled requests seen this session (fixed-price comparison)
  anchors: null,
  openRounds: new Set(),
  faults: {},           // provider -> last fault mode set from this page (the API doesn't report it)
  follow: null,         // provider id: auto-open the next request it serves (after pressing a fault button)
  fixture: null,
};
const P = { id: null, timer: null, first: null, sawTlc: false, frame: 0, hashes: new Map() };

// ---------- small helpers ----------
const $ = (sel) => document.querySelector(sel);
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : String(c));
  return e;
}
function svg(tag, attrs = {}, text) {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
}
/** Any amount (bigint, number, decimal string, 0x-hex string) -> BigInt shannons, or null. */
function big(v) {
  if (v == null || v === "") return null;
  try {
    if (typeof v === "bigint") return v;
    if (typeof v === "number") return BigInt(Math.round(v));
    return BigInt(String(v).trim());
  } catch { return null; }
}
/** Shannons -> CKB string with up to 4 decimals. */
function ckb(v) {
  const b = big(v);
  if (b == null) return "–";
  const neg = b < 0n, a = neg ? -b : b;
  const n = (a * 10000n + SH / 2n) / SH;
  if (n === 0n && a > 0n) return (neg ? "−" : "") + "<0.0001";
  const f = (n % 10000n).toString().padStart(4, "0").replace(/0+$/, "");
  return (neg ? "−" : "") + (n / 10000n).toLocaleString("en-US") + (f ? "." + f : "");
}
const short = (id) => (id ? String(id).replace(/^r_/, "").slice(0, 8) : "–");
const shortHash = (x) => (x ? `${String(x).slice(0, 10)}…${String(x).slice(-6)}` : "–");
const clock = (ms) => (ms ? new Date(ms).toLocaleTimeString([], { hour12: false }) : "");
const fmtStatus = (s) => (s == null ? "–" : typeof s === "string" ? s : JSON.stringify(s).replace(/[{}"]/g, "").replace(/:/g, ": "));
let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 4500);
}
// Coalesce re-renders into one per animation frame.
const dirty = new Set();
function schedule(...what) {
  if (!dirty.size) requestAnimationFrame(() => { for (const w of [...dirty]) RENDER[w](); dirty.clear(); });
  what.forEach((w) => dirty.add(w));
}

// ---------- data access (live API, or the fixture in demo mode) ----------
async function api(path, opts) {
  if (DEMO) return demoApi(path);
  // With the admin token saved, the market also returns each request's answer (otherwise it is the agent's alone).
  const token = localStorage.getItem(TOKEN_KEY);
  if (token && !opts) opts = { headers: { authorization: `Bearer ${token}` } };
  const res = await fetch(dashboardPath(path), opts);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error ?? `HTTP ${res.status}`), { status: res.status });
  return body;
}

async function loadMarket() {
  try {
    const m = await api("/v1/market");
    S.market = m;
    if (!S.backlog) { // once per page load: the newest requests, so a page opened mid-run is not empty
      try {
        for (const v of (await api("/v1/requests?recent=40")).requests ?? []) upsertReq(v, false);
        S.backlog = true;
      } catch {}
    }
    for (const v of m.open ?? []) upsertReq(v, false);
    if (!DEMO) setConn(sse.ok, sse.ok ? "live" : "live updates reconnecting…");
  } catch {
    S.market = null;
    setConn(false, "market unreachable");
  }
  schedule("header", "providers", "requests");
}
async function loadRounds() {
  try {
    const { rounds } = await api("/v1/rounds?limit=60");
    for (const r of rounds) S.rounds.set(r.round, { ...S.rounds.get(r.round), ...r });
    schedule("chart", "rounds");
  } catch {}
}
async function loadAnchors() {
  try { S.anchors = await api("/v1/anchors"); } catch (e) { S.anchors = { anchors: [], last_error: `could not load anchors: ${e.message}` }; }
  schedule("anchors");
}

function upsertReq(v, live = true) {
  const old = S.reqs.get(v.id);
  if (old && (old.version ?? 0) > (v.version ?? 0)) return;
  const { event, messages, ...view } = v;
  S.reqs.set(v.id, { ...view, _flash: live && Date.now() });
  if (view.state === "Settled") { S.settled.set(view.id, view); schedule("compare"); }
  // Keep memory bounded: drop the oldest finished requests.
  if (S.reqs.size > 300) {
    const oldest = [...S.reqs.values()].filter((r) => FINAL.has(r.state)).sort((a, b) => a.submitted_at - b.submitted_at);
    for (const r of oldest.slice(0, S.reqs.size - 300)) S.reqs.delete(r.id);
  }
  // After a fault button: open the next request that provider starts serving (the "killer moment").
  if (S.follow && view.provider === S.follow && (view.state === "Locked" || view.state === "Serving")) {
    S.follow = null;
    select(view.id);
  }
  schedule("requests");
}

// ---------- SSE with reconnect backoff ----------
const sse = { es: null, backoff: 1000, ok: false };
function setConn(on, text) {
  const c = $("#conn");
  if (DEMO) { c.className = "conn demo"; c.textContent = "demo data"; return; }
  c.className = "conn " + (on ? "on" : "off");
  c.textContent = text ?? (on ? "live" : "disconnected");
}
function connect() {
  const es = (sse.es = new EventSource(dashboardPath("/v1/events")));
  es.addEventListener("hello", () => {
    sse.ok = true;
    sse.backoff = 1000;
    setConn(true);
    loadMarket(); loadRounds(); loadAnchors(); // catch up on anything missed while disconnected
  });
  es.addEventListener("request", (e) => upsertReq(JSON.parse(e.data)));
  es.addEventListener("round", (e) => {
    const r = JSON.parse(e.data);
    S.rounds.set(r.round, r);
    if (S.market) S.market.round = Math.max(S.market.round ?? 0, r.round);
    if (S.market?.log_tip && r.log_seq > S.market.log_tip.seq) S.market.log_tip.seq = r.log_seq;
    schedule("chart", "rounds", "header");
  });
  es.addEventListener("anchor", () => loadAnchors());
  es.onerror = () => {
    sse.ok = false;
    setConn(false);
    es.close();
    setTimeout(connect, sse.backoff);
    sse.backoff = Math.min(sse.backoff * 2, 30_000);
  };
}

// ---------- renderers ----------
const RENDER = { header: renderHeader, chart: renderChart, providers: renderProviders, requests: renderRequests, rounds: renderRounds, anchors: renderAnchors, compare: renderCompare };

function renderHeader() {
  const m = S.market;
  const sum = (k) => (m?.models ?? []).reduce((s, x) => s + (x[k] ?? 0), 0);
  $("#h-round").textContent = m ? m.round : "–";
  $("#h-queue").textContent = m ? sum("queued") : "–";
  $("#h-free").textContent = m ? sum("free_slots") : "–";
  $("#h-log").textContent = m?.log_tip ? `#${m.log_tip.seq}` : "–";
}

// Clearing price (line) over rounds, with the number of bids per round as bars in a separate strip below
// (two plots sharing the x axis, never two y-scales on one plot). Contested rounds are shaded.
function renderChart() {
  const box = $("#chart");
  box.textContent = "";
  const rs = [...S.rounds.values()].sort((a, b) => a.round - b.round).slice(-60);
  if (!rs.length) {
    box.append(h("p", { class: "empty" }, "No rounds yet. A round runs only while requests are queuing, so a calm market shows nothing here."));
    return;
  }
  const W = 1000, L = 74, R = 14, T = 12, PH = 190, GAP = 30, BH = 64, H = T + PH + GAP + BH + 26;
  const prices = rs.map((r) => Number(big(r.price) ?? 0n) / 1e8);
  const maxP = niceMax(Math.max(...prices));
  const maxB = Math.max(1, ...rs.map((r) => r.bids?.length ?? 0));
  const step = (W - L - R) / rs.length;
  const x = (i) => L + step * (i + 0.5);
  const y = (p) => T + PH - (p / maxP) * PH;
  const yb = T + PH + GAP + BH; // bar baseline
  const g = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Clearing price per round, and bids per round" });

  rs.forEach((r, i) => r.contested && g.append(svg("rect", { class: "band", x: L + step * i, y: T, width: step, height: PH + GAP + BH })));
  for (const f of [0, 0.5, 1]) {
    g.append(svg("line", { class: f ? "grid-line" : "axis", x1: L, x2: W - R, y1: y(maxP * f), y2: y(maxP * f) }));
    g.append(svg("text", { x: L - 8, y: y(maxP * f) + 4, "text-anchor": "end" }, +(maxP * f).toFixed(4)));
  }
  g.append(svg("text", { x: 12, y: T + PH / 2, transform: `rotate(-90 12 ${T + PH / 2})`, "text-anchor": "middle" }, "CKB"));
  // Bid-count strip.
  g.append(svg("line", { class: "axis", x1: L, x2: W - R, y1: yb, y2: yb }));
  g.append(svg("text", { x: L - 8, y: yb - BH + 10, "text-anchor": "end" }, maxB));
  g.append(svg("text", { x: L - 8, y: yb, "text-anchor": "end" }, "bids"));
  const bw = Math.max(2, Math.min(step * 0.6, 22));
  rs.forEach((r, i) => {
    const n = r.bids?.length ?? 0, bh = (n / maxB) * BH;
    if (n) g.append(svg("path", { class: "bar", d: barPath(x(i) - bw / 2, yb, bw, bh) }));
  });
  // Price line + dots on contested rounds.
  g.append(svg("path", { class: "price", d: rs.map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(prices[i]).toFixed(1)}`).join("") }));
  rs.forEach((r, i) => (r.contested || rs.length === 1) && g.append(svg("circle", { class: "dot", cx: x(i), cy: y(prices[i]), r: 5 })));
  // Round numbers on the x axis (a few).
  const every = Math.ceil(rs.length / 8);
  rs.forEach((r, i) => (i % every === 0 || i === rs.length - 1) && g.append(svg("text", { x: x(i), y: H - 6, "text-anchor": "middle" }, r.round)));
  // Hover: one hit column per round, with a hairline and a tooltip.
  const hair = svg("line", { class: "hair", y1: T, y2: yb, visibility: "hidden" });
  g.append(hair);
  const tip = $("#chart-tip");
  rs.forEach((r, i) => {
    const hit = svg("rect", { class: "hit", x: L + step * i, y: T, width: step, height: H - T });
    hit.addEventListener("pointermove", (e) => {
      hair.setAttribute("x1", x(i)); hair.setAttribute("x2", x(i)); hair.setAttribute("visibility", "visible");
      tip.replaceChildren(h("b", {}, `${ckb(r.price)} CKB`), h("br"), `round ${r.round} · ${r.bids?.length ?? 0} bids for ${r.k} free slot${r.k === 1 ? "" : "s"}`, h("br"), r.contested ? "contested: more bids than slots" : "calm: price at the reserve");
      tip.style.left = e.clientX + 14 + "px";
      tip.style.top = e.clientY + 14 + "px";
      tip.hidden = false;
    });
    hit.addEventListener("pointerleave", () => { tip.hidden = true; hair.setAttribute("visibility", "hidden"); });
    g.append(hit);
  });
  box.append(g, h("div", { class: "legend" },
    h("span", {}, h("i", { style: "background:var(--accent);height:3px;vertical-align:4px" }), "clearing price (CKB)"),
    h("span", {}, h("i", { style: "background:#9aa3b0" }), "bids in the round"),
    h("span", {}, h("i", { style: "background:var(--accent-soft);border:1px solid #c5d8f2" }), "contested round (more bids than free slots)")));
}
function niceMax(m) {
  if (!(m > 0)) return 0.01;
  const p = 10 ** Math.floor(Math.log10(m));
  for (const f of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (f * p >= m * 1.05) return f * p;
  return 10 * p;
}
/** A bar anchored to the baseline with 4px rounded top corners. */
function barPath(x0, base, w, hgt) {
  const r = Math.min(4, w / 2, hgt);
  return `M${x0},${base}V${base - hgt + r}Q${x0},${base - hgt} ${x0 + r},${base - hgt}H${x0 + w - r}Q${x0 + w},${base - hgt} ${x0 + w},${base - hgt + r}V${base}Z`;
}

function renderProviders() {
  const box = $("#providers");
  box.textContent = "";
  const token = localStorage.getItem(TOKEN_KEY);
  const ps = S.market?.providers ?? [];
  if (!ps.length) box.append(h("p", { class: "empty" }, S.market ? "No providers." : "Waiting for the market…"));
  for (const p of ps) {
    const dots = h("div", { class: "dots", title: `${p.busy} of ${p.slots} slots busy` }, Array.from({ length: p.slots }, (_, i) => h("span", { class: "d" + (i < p.busy ? " busy" : "") })), h("span", { class: "cap", style: "margin:0 0 0 .4em" }, `${p.busy}/${p.slots} slots busy`));
    const card = h("div", { class: "card" },
      h("h3", {}, p.id, p.paused ? h("span", { class: "pill grey" }, "paused") : null, (p.fault ?? S.faults[p.id]) && (p.fault ?? S.faults[p.id]) !== "none" ? h("span", { class: "pill bad" }, `fault: ${p.fault ?? S.faults[p.id]}`) : null),
      dots,
      h("dl", { class: "kv" },
        h("dt", {}, "model"), h("dd", {}, p.model),
        h("dt", {}, "base price"), h("dd", {}, `${ckb(p.price_per_request)} CKB + ${ckb(p.price_per_1k_tokens)} per 1k tokens`),
        h("dt", {}, "delivered"), h("dd", {}, h("b", {}, p.delivered)),
        h("dt", {}, "cancelled / unpaid"), h("dd", {}, `${p.cancelled} / ${p.unpaid}`),
        h("dt", {}, "median TTFT"), h("dd", {}, p.median_ttft_ms == null ? "–" : `${(p.median_ttft_ms / 1000).toFixed(2)} s`)));
    if (token) {
      card.append(h("div", { class: "controls" },
        h("span", { class: "lbl" }, "demo controls"),
        h("button", { class: "danger", onclick: () => fault(p.id, "crash"), title: "The provider's next answers fail; the market cancels the hold invoice and the agent is refunded" }, "Crash next answers"),
        h("button", { class: "danger", onclick: () => fault(p.id, "hang"), title: "The provider never answers; the market's timeout cancels the invoice" }, "Hang"),
        h("button", { onclick: () => fault(p.id, "none") }, "Restore"),
        h("button", { onclick: () => admin("/v1/admin/pause", { provider: p.id, paused: !p.paused }, `${p.id} ${p.paused ? "resumed" : "paused"}`) }, p.paused ? "Resume" : "Pause")));
    }
    box.append(card);
  }
}
async function admin(path, body, okMsg) {
  if (DEMO) return toast("Demo mode: nothing was sent.");
  try {
    await api(path, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${localStorage.getItem(TOKEN_KEY)}` }, body: JSON.stringify(body) });
    toast(okMsg);
    loadMarket();
    return true;
  } catch (e) {
    toast(e.status === 401 ? "Admin token rejected." : `Failed: ${e.message}`);
    return false;
  }
}
async function fault(provider, mode) {
  const msg = mode === "none" ? `${provider} restored` : `${provider}: ${mode} switched on. The next request it serves opens in the proof panel.`;
  if (await admin("/v1/admin/fault", { provider, mode }, msg)) {
    S.faults[provider] = mode;
    S.follow = mode === "none" ? null : provider;
    schedule("providers");
  }
}

const PILL = { Queued: "", Won: "prog", Invoiced: "prog", Locked: "prog", Serving: "prog", Delivered: "prog", Settled: "good", Cancelled: "bad", Unpaid: "bad", Expired: "grey", Withdrawn: "grey", Rejected: "grey", Unknown: "grey",
  Open: "prog", Received: "prog", Paid: "good", Created: "prog", Inflight: "prog", Success: "good", Failed: "bad" };
const pill = (state, extra = "") => h("span", { class: `pill ${PILL[state] ?? "grey"} ${extra}` }, state ?? "–");

function renderRequests() {
  const tb = $("#reqs");
  const rows = [...S.reqs.values()].sort((a, b) => (b.submitted_at ?? 0) - (a.submitted_at ?? 0)).slice(0, 40);
  tb.textContent = "";
  if (!rows.length) tb.append(h("tr", {}, h("td", { colspan: 8, class: "empty" }, S.market ? "No requests yet. They appear here as agents submit them." : "Waiting for the market…")));
  for (const r of rows) {
    const tr = h("tr", { class: "row" + (r.id === P.id ? " sel" : "") + (r._flash && Date.now() - r._flash < 1200 ? " flash" : ""), role: "button", tabindex: "0", "aria-label": `${r.agent} ${r.state} request ${short(r.id)}`, onclick: () => select(r.id), onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(r.id); } }, title: r.reason ?? "" },
      h("td", { class: "mono" }, short(r.id)),
      h("td", {}, r.agent),
      h("td", { class: "num" }, ckb(r.bid)),
      h("td", {}, pill(r.state)),
      h("td", {}, r.provider ?? "–"),
      h("td", { class: "num" }, r.priority_price == null ? "–" : ckb(r.priority_price)),
      h("td", { class: "num" }, r.amount == null ? "–" : ckb(r.amount)),
      h("td", {}, r.mode ?? "–"));
    tb.append(tr);
  }
}

// ---------- proof panel ----------
function select(id) {
  clearInterval(P.timer);
  Object.assign(P, { id, first: null, sawTlc: false, frame: 0 });
  $("#p-proof").hidden = false;
  $("#proof-id").textContent = id;
  $("#proof").replaceChildren(h("p", { class: "empty" }, "Reading the Fiber nodes…"));
  $("#p-proof").scrollIntoView({ behavior: "smooth", block: "nearest" });
  pollProof();
  P.timer = setInterval(pollProof, 1500);
  schedule("requests");
}
function closeProof() {
  clearInterval(P.timer);
  P.id = null;
  P.timer = null;
  $("#p-proof").hidden = true;
  schedule("requests");
}
async function pollProof() {
  const id = P.id;
  let view, proof, err = null;
  try {
    if (DEMO) ({ view, proof } = demoProof(id));
    else [view, proof] = await Promise.all([api(`/v1/requests/${id}`), api(`/v1/proof/${id}`).catch((e) => ({ _error: e.message }))]);
  } catch (e) { err = e.message; }
  if (P.id !== id) return;
  if (err) return $("#proof").replaceChildren(h("p", { class: "err" }, `Could not read this request: ${err}`));
  if (view) upsertReq(view, false);
  const b = proof?.agent_balance;
  const w = proof?.agent_balance_at_win; // recorded by the market when the request won: a true "before"
  if (w && !P.first?.atWin) P.first = { local: big(w.local), held: big(w.held), finalAtStart: false, atWin: true };
  else if (b && !P.first) P.first = { local: big(b.local), held: big(b.held), finalAtStart: FINAL.has(view.state) };
  if (proof?.agent_pending_tlcs?.length) P.sawTlc = true;
  renderProof(view, proof);
  if (view && FINAL.has(view.state)) {
    clearInterval(P.timer);
    P.timer = null;
  }
}

function track(steps, cur) {
  // steps: array of names or [a, b] alternatives for the last step.
  const out = h("div", { class: "track" });
  steps.forEach((s, i) => {
    if (i) out.append(h("span", { class: "arrow" }, "→"));
    const alts = Array.isArray(s) ? s : [s];
    alts.forEach((a, j) => {
      if (j) out.append(h("span", { class: "arrow" }, "|"));
      out.append(pill(a, a === cur ? "now" : ""));
    });
  });
  if (cur && !steps.flat().includes(cur)) out.append(h("span", { class: "arrow" }, "·"), pill(cur, "now"));
  return out;
}

function renderProof(v, pr) {
  const box = $("#proof");
  const agent = v.agent, amount = big(v.amount);
  const head = h("p", {}, h("b", {}, agent), " → ", h("b", {}, v.provider ?? "(no provider yet)"), " · ", pill(v.state, "now"),
    amount != null ? ` · ${ckb(amount)} CKB (base ${ckb(v.base_price)} + priority ${ckb(v.priority_price)})` : "",
    v.reason ? h("span", { class: "note" }, ` · ${v.reason}`) : "");
  const parts = [head];
  if (pr?._error) parts.push(h("p", { class: "err" }, `Proof view unavailable: ${pr._error}`));
  if (!v.payment_hash) {
    parts.push(h("p", { class: "empty" }, "No invoice yet: the request has not won a slot, so nothing is locked and nothing is paid."));
  } else if (pr && !pr._error) {
    const pay = pr.agent_payment;
    const tlcs = pr.agent_pending_tlcs ?? [];
    const left = h("div", {},
      h("h3", {}, `Provider invoice (${v.provider}'s node)`),
      String(pr.provider_invoice ?? "").startsWith("error") ? h("p", { class: "err" }, pr.provider_invoice) : track(["Open", "Received", ["Paid", "Cancelled"]], pr.provider_invoice),
      h("h3", {}, `Agent payment (${agent}'s node)`),
      pr.agent_payment === undefined ? h("p", { class: "note" }, "This agent's node isn't reachable from the market; only the agent can show its side.")
        : track(["Inflight", ["Success", "Failed"]], pay?.status ?? null),
      pay?.failed_error ? h("p", { class: "note" }, `Fiber says: ${pay.failed_error}`) : null,
      pay?.fee != null ? h("p", { class: "note" }, `Routing fee: ${ckb(pay.fee)} CKB`) : null,
      h("h3", {}, "Agent's pending TLCs for this payment hash"),
      tlcs.length ? h("table", { "aria-label": "Pending payment channel entries" }, h("thead", {}, h("tr", {}, h("th", {}, "Channel"), h("th", {}, "Amount"), h("th", {}, "Status"), h("th", {}, "State"))), h("tbody", {}, tlcs.map((t) => h("tr", {},
        h("td", { class: "mono" }, shortHash(t.channel)), h("td", { class: "num" }, `${ckb(t.amount)} CKB`), h("td", {}, fmtStatus(t.status)),
        h("td", {}, t.held ? pill("holding money", "") : pill("being removed", ""))))))
        : h("p", { class: "note" }, P.sawTlc ? "Gone: the TLC was removed, so the money is no longer in flight." : "None: no money is in flight for this request."));
    const right = h("div", {}, h("h3", {}, `${agent}'s channel balance`), balanceBlock(v, pr), h("h3", {}, "Receipt"), receiptBlock(v, pr));
    parts.push(h("div", { class: "proof-grid" }, left, right));
  }
  const t0 = v.history?.[0]?.at;
  parts.push(h("h3", {}, "State history"), h("ol", { class: "timeline" }, (v.history ?? []).map((x, i) =>
    h("li", {}, i ? h("span", { class: "arrow" }, "→ ") : null, pill(x.state), h("span", { class: "t" }, i ? `+${((x.at - t0) / 1000).toFixed(1)} s` : clock(x.at))))));
  if (v.answer) parts.push(h("h3", {}, "Delivered answer"), h("p", { class: "note" }, v.answer.length > 220 ? v.answer.slice(0, 220) + "…" : v.answer));
  else if (v.state === "Settled" && !DEMO) parts.push(h("h3", {}, "Delivered answer"), h("p", { class: "note" }, "Private to the agent (shown here only with the admin token saved under Demo controls)."));
  box.replaceChildren(...parts);
}

// Before/after balance: "before" = spendable + held when first seen (a hold moves money from spendable into held and
// back), "now" = spendable now. A cancelled request should show no change; a settled one shows the amount paid.
function balanceBlock(v, pr) {
  const b = pr.agent_balance;
  if (!b) return h("p", { class: "note" }, "Not available: the agent's node is not on this machine.");
  const local = big(b.local), held = big(b.held) ?? 0n;
  const before = P.first ? P.first.local + (P.first.held ?? 0n) : null;
  const delta = before != null ? local - before : null;
  const boxes = h("div", { class: "balance" },
    h("div", { class: "box" }, h("small", {}, P.first?.atWin ? "when the request won" : P.first?.finalAtStart ? "when opened (already finished)" : "before (spendable + held)"), h("b", {}, before == null ? "–" : ckb(before)), h("div", { class: "note" }, "CKB")),
    h("div", { class: "arrowbig" }, "→"),
    h("div", { class: "box" }, h("small", {}, "now: spendable"), h("b", {}, ckb(local)), h("div", { class: "note" }, held > 0n ? `+ ${ckb(held)} CKB held in flight` : "nothing held")));
  let verdict;
  const amt = big(v.amount) ?? 0n;
  if (v.state === "Cancelled" || v.state === "Unpaid") {
    verdict = held === 0n && delta != null && delta >= 0n && !P.first.finalAtStart
      ? h("div", { class: "verdict refund" }, v.state === "Unpaid" ? `✓ Nothing was taken: change ${ckb(delta)} CKB.` : `✓ Money returned in full: change ${ckb(delta)} CKB, the agent paid nothing.`)
      : h("div", { class: "verdict wait" }, pr.provider_invoice === "Cancelled" ? "Invoice cancelled: the provider can never claim this money." : "Cancelling…");
  } else if (v.state === "Settled") {
    verdict = h("div", { class: "verdict paid" }, `Paid on delivery: ${ckb(amt)} CKB${delta != null && !P.first.finalAtStart ? ` (balance change ${ckb(delta)} CKB)` : ""}.`);
  } else {
    verdict = h("div", { class: "verdict wait" }, held > 0n ? `Locked, not paid: ${ckb(held)} CKB is held until the answer arrives.` : "Waiting for the agent to lock payment.");
  }
  return h("div", {}, boxes, verdict, h("p", { class: "note" }, `Totals across the agent's ${b.channels ?? ""} channel(s); other requests by the same agent move them too.`));
}

// On settlement the agent's node learns the preimage K; anyone can check sha256(K) == payment hash.
function receiptBlock(v, pr) {
  const pre = pr.agent_payment?.preimage || v.preimage;
  if (!pre) return h("p", { class: "note" }, FINAL.has(v.state) && v.state !== "Settled" ? "No receipt: the payment never completed, so the secret was never revealed." : "The secret is revealed only after delivery.");
  const out = h("div", {});
  const key = pre + v.payment_hash;
  const show = (hash) => out.replaceChildren(
    h("div", { class: "hashes" }, `preimage ${pre}`, h("br"), `sha256 → ${hash}`, h("br"), `payment hash ${v.payment_hash}`),
    hash === String(v.payment_hash).toLowerCase() ? h("p", { class: "check ok" }, "✓ sha256(preimage) = payment hash (checked in this browser)") : h("p", { class: "check no" }, "✗ sha256(preimage) does not match the payment hash"));
  if (P.hashes.has(key)) show(P.hashes.get(key));
  else sha256hex(pre).then((x) => { P.hashes.set(key, x); show(x); });
  return out;
}
async function sha256hex(hex) {
  const bytes = new Uint8Array(String(hex).replace(/^0x/, "").match(/../g).map((b) => parseInt(b, 16)));
  if (crypto?.subtle) {
    const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return "0x" + [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  return "0x" + sha256js(bytes); // crypto.subtle needs a secure context (localhost or https)
}
/** Small pure-JS SHA-256, used only when crypto.subtle is unavailable (e.g. page opened via a LAN IP). */
function sha256js(bytes) {
  const k = [], H = [], frac = (x) => ((x - Math.floor(x)) * 4294967296) | 0;
  for (let n = 2, c = 0; c < 64; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
    if (prime) { if (c < 8) H[c] = frac(Math.sqrt(n)); k[c++] = frac(Math.cbrt(n)); }
  }
  const l = bytes.length, words = new Int32Array(((l + 9 + 63) >> 6) << 4);
  for (let i = 0; i < l; i++) words[i >> 2] |= bytes[i] << (24 - (i & 3) * 8);
  words[l >> 2] |= 0x80 << (24 - (l & 3) * 8);
  words[words.length - 1] = l * 8;
  const w = new Int32Array(64), rot = (x, r) => (x >>> r) | (x << (32 - r));
  for (let j = 0; j < words.length; j += 16) {
    let [a, b, c, d, e, f, g, hh] = H;
    for (let i = 0; i < 64; i++) {
      if (i < 16) w[i] = words[j + i];
      else { const x = w[i - 15], y = w[i - 2]; w[i] = (w[i - 16] + (rot(x, 7) ^ rot(x, 18) ^ (x >>> 3)) + w[i - 7] + (rot(y, 17) ^ rot(y, 19) ^ (y >>> 10))) | 0; }
      const t1 = (hh + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + k[i] + w[i]) | 0;
      const t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    [a, b, c, d, e, f, g, hh].forEach((x, i) => (H[i] = (H[i] + x) | 0));
  }
  return H.map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
}

// ---------- rounds, anchors, comparison ----------
function renderRounds() {
  const box = $("#rounds");
  const rs = [...S.rounds.values()].sort((a, b) => b.round - a.round).slice(0, 10);
  box.textContent = "";
  if (!rs.length) return box.append(h("p", { class: "empty" }, "No rounds yet."));
  for (const r of rs) {
    const outcome = new Map();
    for (const w of r.winners ?? []) outcome.set(w.req, `won → ${w.provider}`);
    for (const w of r.standby ?? []) outcome.set(w.req, `standby → ${w.provider}`);
    for (const id of r.over_cap ?? []) outcome.set(id, "over its price cap");
    const bids = [...(r.bids ?? [])].sort((a, b) => (big(b.bid) > big(a.bid) ? 1 : big(b.bid) < big(a.bid) ? -1 : 0));
    const d = h("details", { class: "round", open: S.openRounds.has(r.round) },
      h("summary", {}, h("b", {}, `Round ${r.round}`), h("span", { class: "price-b" }, `${ckb(r.price)} CKB`),
        h("span", { class: "tag" + (r.contested ? "" : " grey") }, r.contested ? "contested" : "calm"),
        h("span", { class: "cap", style: "margin:0" }, `${bids.length} bid${bids.length === 1 ? "" : "s"} · ${r.k} free slot${r.k === 1 ? "" : "s"}${r.at ? " · " + clock(r.at) : ""}`)),
      h("table", { "aria-label": `Bids in round ${r.round}` }, h("thead", {}, h("tr", {}, h("th", {}, "Request"), h("th", {}, "Agent"), h("th", { class: "num" }, "Bid (CKB)"), h("th", {}, "Outcome"))),
        h("tbody", {}, bids.map((b) => h("tr", {}, h("td", { class: "mono" }, short(b.req)), h("td", {}, b.agent), h("td", { class: "num" }, ckb(b.bid)), h("td", {}, outcome.get(b.req) ?? "still queued"))))),
      h("p", { class: "note" }, `Clearing price ${ckb(r.price)} CKB (reserve ${ckb(r.reserve)}). Winners ${r.winners?.length ?? 0}, standby ${r.standby?.length ?? 0}, over cap ${r.over_cap?.length ?? 0}.${r.log_seq ? ` Log record #${r.log_seq}.` : ""}`));
    d.addEventListener("toggle", () => (d.open ? S.openRounds.add(r.round) : S.openRounds.delete(r.round)));
    box.append(d);
  }
}

function renderAnchors() {
  const box = $("#anchors");
  const a = S.anchors;
  box.textContent = "";
  if (!a) return box.append(h("p", { class: "empty" }, "Loading…"));
  const addr = a.address;
  box.append(h("div", { class: "anchor-meta" },
    addr ? h("span", {}, "Anchoring address ", h("a", { href: `https://testnet.explorer.nervos.org/address/${addr}`, target: "_blank", rel: "noopener" }, `${addr.slice(0, 14)}…${addr.slice(-8)}`)) : "Anchoring address unknown",
    a.balance_ckb != null ? ` · balance ${a.balance_ckb} CKB` : "",
    a.every_ms ? ` · a new anchor every ${Math.round(a.every_ms / 60000)} min (when the log has grown)` : "",
    a.note ? ` · ${a.note}` : ""));
  if (a.last_error) box.append(h("p", { class: "err" }, `Last error: ${a.last_error}`));
  if (a.funding_note) box.append(h("p", { class: "note" }, `Funding: ${a.funding_note}`));
  if (!a.anchors?.length) return box.append(h("p", { class: "empty" }, "No anchors written yet."));
  box.append(h("table", { "aria-label": "CKB anchor chain" }, h("thead", {}, h("tr", {}, h("th", {}, "#"), h("th", {}, "Log records"), h("th", {}, "Merkle root"), h("th", {}, "Providers (delivered / cancelled)"), h("th", {}, "Tx"))),
    h("tbody", {}, a.anchors.map((x) => h("tr", {},
      h("td", {}, x.seq), h("td", {}, `${x.fromRecord}–${x.toRecord}`), h("td", { class: "mono", title: x.root }, shortHash(x.root)),
      h("td", {}, (x.providers ?? []).map((p) => `${p.id} ${p.delivered}/${p.cancelled}`).join(", ") || "–"),
      h("td", {}, x.explorer ? h("a", { href: x.explorer, target: "_blank", rel: "noopener" }, "explorer ↗") : shortHash(x.txHash)))))));
}

// Fixed-price comparison: assumption (stated in the caption) = a flat priority tier at 2x the base price, always.
function renderCompare() {
  const box = $("#compare");
  const rows = [...S.settled.values()];
  box.textContent = "";
  if (!rows.length) return box.append(h("p", { class: "empty" }, "No settled requests seen yet in this session."));
  const group = (name, rs) => {
    const paid = rs.reduce((s, r) => s + (big(r.amount) ?? 0n), 0n);
    const flat = rs.reduce((s, r) => s + 2n * (big(r.base_price) ?? 0n), 0n);
    const diff = flat - paid;
    return h("tr", {}, h("td", {}, name), h("td", { class: "num" }, rs.length), h("td", { class: "num" }, ckb(paid)), h("td", { class: "num" }, ckb(flat)),
      h("td", { class: "num " + (diff >= 0n ? "save" : "more") }, rs.length ? (diff >= 0n ? `${ckb(diff)} cheaper` : `${ckb(-diff)} dearer`) : "–"));
  };
  const calm = rows.filter((r) => !(big(r.priority_price) > 0n)), peak = rows.filter((r) => big(r.priority_price) > 0n);
  box.append(h("table", { class: "compare", "aria-label": "Auction versus fixed-price comparison" },
    h("thead", {}, h("tr", {}, h("th", {}, ""), h("th", { class: "num" }, "Settled"), h("th", { class: "num" }, "Auction: paid (CKB)"), h("th", { class: "num" }, "Flat 2× base (CKB)"), h("th", { class: "num" }, "Auction vs flat (CKB)"))),
    h("tbody", {}, group("Calm (priority price 0)", calm), group("Peak (contested rounds)", peak), group("All", rows))));
}

// ---------- demo mode: everything comes from fixture.json ----------
function demoApi(path) {
  const f = S.fixture;
  if (path.startsWith("/v1/market")) return { ...f.market, open: f.requests.filter((r) => !FINAL.has(r.state)) };
  if (path.startsWith("/v1/rounds")) return { rounds: f.rounds };
  if (path.startsWith("/v1/anchors")) return f.anchors;
  throw new Error("not in fixture");
}
// Proof frames: requests with recorded frames step through them (one per poll, then loop), others get a static proof.
function demoProof(id) {
  const frames = S.fixture.proofs[id];
  if (frames) {
    if (P.frame >= frames.length + 3) Object.assign(P, { frame: 0, first: null, sawTlc: false });
    return frames[Math.min(P.frame++, frames.length - 1)];
  }
  const view = S.fixture.requests.find((r) => r.id === id);
  const inv = { Invoiced: "Open", Locked: "Received", Serving: "Received", Delivered: "Received", Settled: "Paid", Cancelled: "Cancelled", Unpaid: "Cancelled" }[view.state];
  const pay = { Locked: "Inflight", Serving: "Inflight", Delivered: "Inflight", Settled: "Success", Cancelled: "Failed" }[view.state];
  return { view, proof: { id, state: view.state, payment_hash: view.payment_hash, amount: view.amount, provider_invoice: inv ?? null,
    agent_payment: pay ? { status: pay, fee: "0x0", preimage: view.preimage ?? null, failed_error: null } : null, agent_pending_tlcs: [], agent_balance: null } };
}

// ---------- start ----------
function initToken() {
  const sync = () => { $("#token").value = localStorage.getItem(TOKEN_KEY) ?? ""; schedule("providers"); };
  $("#token-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const v = $("#token").value.trim();
    v ? localStorage.setItem(TOKEN_KEY, v) : localStorage.removeItem(TOKEN_KEY);
    toast(v ? "Token saved in this browser. Demo controls are shown on each provider." : "Token cleared.");
    sync();
  });
  $("#token-clear").addEventListener("click", () => { localStorage.removeItem(TOKEN_KEY); toast("Token cleared."); sync(); });
  sync();
}

async function main() {
  $("#proof-close").addEventListener("click", closeProof);
  initToken();
  const demoLink = $("#demo-link");
  if (DEMO) {
    demoLink.href = "/";
    demoLink.textContent = "Back to live market";
  }
  if (DEMO) {
    $("#demo-banner").hidden = false;
    document.title = "DEMO DATA · " + document.title;
    S.fixture = await (await fetch("fixture.json")).json();
    setConn(false);
    for (const r of S.fixture.requests) upsertReq(r, false);
    await Promise.all([loadMarket(), loadRounds(), loadAnchors()]);
    select(Object.keys(S.fixture.proofs)[1] ?? Object.keys(S.fixture.proofs)[0]); // the cancelled-and-refunded example
  } else {
    setConn(false, "connecting…");
    await Promise.all([loadMarket(), loadRounds(), loadAnchors()]);
    connect();
    setInterval(loadMarket, 2500);   // slot counts and provider stats aren't in the SSE stream
    setInterval(loadAnchors, 60_000);
  }
  schedule("header", "chart", "providers", "requests", "rounds", "anchors", "compare");
}
main();
