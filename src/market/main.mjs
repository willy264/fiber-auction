// Start the market: auction engine + HTTP API + dashboard, talking to the provider nodes and adapters in
// config/demo.json.   node src/market/main.mjs
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { loadDemoConfig, secrets, DATA, ROOT } from "../common/config.mjs";
import { balances, tlcHeld } from "../fiber/rpc.mjs";
import { adapterClient } from "../provider/adapter.mjs";
import { makeLog } from "./log.mjs";
import { makeEngine } from "./engine.mjs";
import { makeServer } from "./server.mjs";
import { nodeClient } from "../fiber/clients.mjs";

const cfg = loadDemoConfig();
const sec = secrets();
mkdirSync(join(DATA, "market"), { recursive: true });
const db = new DatabaseSync(join(DATA, "market", "market.db"));
db.exec("PRAGMA journal_mode = WAL");
const log = makeLog({ db, keyPath: join(DATA, "market", "log-key.pem") });

// The market reaches each provider's node to create, settle and cancel hold invoices (design "c"). In production
// this is a Biscuit token scoped to invoices on that node (build plan M8); here the nodes run on this PC.
const providers = cfg.providers.map((p) => ({
  id: p.id,
  model: p.model,
  slots: p.slots,
  pricePerRequest: BigInt(p.pricePerRequest),
  pricePer1kTokens: BigInt(p.pricePer1kTokens),
  fiber: nodeClient(p.node, { as: "market" }), // invoices-only Biscuit token when the provider has auth on
  adapter: adapterClient({ url: `http://127.0.0.1:${p.adapterPort}`, token: sec.providerTokens[p.id] }),
}));

const engine = makeEngine({
  db,
  log,
  providers,
  dispatch: (p, r) => p.adapter.serve(r),
  config: {
    roundMs: cfg.market.roundMs,
    reserve: BigInt(cfg.market.reserve),
    payWindowMs: cfg.market.payWindowMs,
    serveTimeoutMs: cfg.market.serveTimeoutMs,
  },
});

// Proof panel: what the Fiber nodes themselves say about a request (read-only). The demo agents' nodes are on this
// PC, so the market can show their side too; a real agent would show its own.
const agentNodes = Object.fromEntries(cfg.agents.map((a) => [a.id, nodeClient(a.node)]));
// The agent's balance when its request won, before any money moved, so the proof panel can show a true "before".
// In memory only (the last 2,000 requests); after a market restart the panel falls back to its own estimate.
const balanceAtWin = new Map();
engine.events.on("request", (v) => {
  const an = agentNodes[v.agent];
  if (v.state !== "Won" || !an || balanceAtWin.has(v.id)) return;
  balanceAtWin.set(v.id, null);
  balances(an).then((b) => balanceAtWin.set(v.id, b)).catch(() => balanceAtWin.delete(v.id));
  if (balanceAtWin.size > 2000) balanceAtWin.delete(balanceAtWin.keys().next().value);
});
async function proof(v) {
  const out = { id: v.id, state: v.state, payment_hash: v.payment_hash, amount: v.amount };
  if (!v.payment_hash) return out;
  const prov = providers.find((p) => p.id === v.provider);
  out.provider_invoice = await prov.fiber.getInvoice(v.payment_hash).then((r) => r.status).catch((e) => `error: ${e.message}`);
  const an = agentNodes[v.agent];
  if (an) {
    const pay = await an.getPayment(v.payment_hash).catch(() => null);
    out.agent_payment = pay ? { status: pay.status, fee: pay.fee, preimage: pay.payment_preimage ?? null, failed_error: pay.failed_error ?? null } : null;
    const chans = await an.channels().catch(() => []);
    const hashTlcs = chans.flatMap((c) => (c.pending_tlcs ?? []).filter((t) => t.payment_hash === v.payment_hash).map((t) => ({ channel: c.channel_id, amount: t.amount, status: t.status, held: tlcHeld(t), expiry: t.expiry })));
    out.agent_pending_tlcs = hashTlcs;
    out.agent_balance = await balances(an).catch(() => null);
    out.agent_balance_at_win = balanceAtWin.get(v.id) ?? null;
  }
  return out;
}

const admin = {
  fault: async (providerId, mode) => {
    const p = providers.find((x) => x.id === providerId);
    if (!p) throw Object.assign(new Error("no such provider"), { status: 404 });
    const r = await p.adapter.fault(mode);
    p.fault = mode;
    return r;
  },
};

let anchors = null;
try {
  const { makeAnchorService } = await import("../anchor/service.mjs");
  anchors = await makeAnchorService({ log, engine, everyMs: cfg.market.anchorEveryMs });
} catch (e) {
  console.log(`anchoring off (${e.code === "ERR_MODULE_NOT_FOUND" ? "module not present" : e.message})`);
}

await engine.reconcile();
engine.start();
const server = makeServer({ engine, log, anchors, proof, admin, staticDir: join(ROOT, "dashboard"), adminToken: sec.adminToken });
// FAA_HOST=0.0.0.0 only inside a container (docker/), where the port is published to the host's 127.0.0.1.
server.listen(cfg.market.port, process.env.FAA_HOST ?? "127.0.0.1", () => {
  console.log(`market on http://127.0.0.1:${cfg.market.port}  (round every ${cfg.market.roundMs / 1000}s, log key ${log.publicKeyHex.slice(0, 18)}…)`);
});
