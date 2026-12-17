// Agent SDK: submit a request with a priority bid, pay the market's hold invoice from the agent's OWN Fiber node
// (within hard caps: the human checkpoint), and get back the answer plus a receipt.
//
//   const agent = makeAgent({ id, marketUrl, node, caps: { maxPerRequest, maxPerHour } });
//   const r = await agent.chat({ model, messages, max_tokens, bid, deadline_ms });
//   r.state === "Settled" ? r.answer : r.reason      r.receipt.verified === sha256(preimage) == payment_hash
//
// The SDK refuses to pay anything above its caps, an invoice whose amount or payment hash differs from what the
// market announced, or anything after the request's deadline. A Cancelled request is confirmed on the agent's own
// node (payment Failed, nothing held), so "you paid nothing" is checked, not assumed.
import { createHash } from "node:crypto";
import { big, sleep } from "../fiber/rpc.mjs";

const FINAL = new Set(["Settled", "Cancelled", "Unpaid", "Expired", "Withdrawn", "Rejected"]);
const sha256 = (hex) => "0x" + createHash("sha256").update(Buffer.from(hex.replace(/^0x/, ""), "hex")).digest("hex");
const HOUR = 3_600_000;

export function makeAgent({ id, marketUrl, node, caps, onEvent = () => {} }) {
  const spends = []; // { at, amount } of settled payments, for the hourly cap
  const spentLastHour = () => spends.filter((s) => s.at > Date.now() - HOUR).reduce((a, s) => a + s.amount, 0n);
  const maxPerRequest = BigInt(caps.maxPerRequest);
  const maxPerHour = BigInt(caps.maxPerHour);

  async function api(method, path, body, key) {
    const headers = body ? { "content-type": "application/json" } : {};
    if (key) headers["x-request-key"] = key; // proves this agent owns the request: needed to see the answer
    const res = await fetch(`${marketUrl}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body, (k, v) => (typeof v === "bigint" ? v.toString() : v)) : undefined,
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(j.error ?? `market HTTP ${res.status}`), { status: res.status });
    return j;
  }

  /** Read amount and payment hash from the invoice using the agent's own node (never trust the market's word). */
  async function inspectInvoice(invoice) {
    const parsed = await node.parseInvoice(invoice);
    const inv = parsed.invoice ?? parsed;
    return { amount: big(inv.amount), hash: inv.data?.payment_hash ?? inv.payment_hash };
  }

  async function chat({ model, messages, max_tokens = 128, bid = 0n, deadline_ms = 120_000 }) {
    const room = maxPerHour - spentLastHour();
    const maxTotal = room < maxPerRequest ? room : maxPerRequest;
    if (maxTotal <= 0n) return { state: "Rejected", reason: "hourly budget used up (agent cap)" };
    if (BigInt(bid) > maxTotal) bid = maxTotal;
    let v = await api("POST", "/v1/requests", { agent: id, model, messages, max_tokens, bid, max_total: maxTotal, deadline_ms });
    const key = v.key;
    onEvent(v);
    let paid = false;
    const t0 = Date.now();
    while (!FINAL.has(v.state)) {
      if (v.state === "Invoiced" && !paid) {
        paid = true;
        const { amount, hash } = await inspectInvoice(v.invoice);
        const problem =
          amount !== BigInt(v.amount) ? `invoice amount ${amount} differs from the announced ${v.amount}`
          : hash !== v.payment_hash ? "invoice payment hash differs from the announced one"
          : amount > maxTotal ? `invoice ${amount} above this request's cap ${maxTotal}`
          : amount > maxPerHour - spentLastHour() ? "would exceed the hourly cap"
          : Date.now() > v.deadline_at ? "deadline passed"
          : null;
        if (problem) {
          paid = false;
          onEvent({ ...v, event: "Refused", reason: problem });
          // Stop here without paying; the market cancels the invoice when the pay window ends.
          while (!FINAL.has(v.state)) v = await api("GET", `/v1/requests/${v.id}?since=${v.version}&wait=25000`, undefined, key);
          break;
        }
        await node.sendPayment({ invoice: v.invoice });
        onEvent({ ...v, event: "Paid" });
      }
      v = await api("GET", `/v1/requests/${v.id}?since=${v.version}&wait=25000`, undefined, key);
      onEvent(v);
    }
    const out = { id: v.id, state: v.state, reason: v.reason, amount: v.amount, priority_price: v.priority_price, provider: v.provider, round: v.round, mode: v.mode, ttft_ms: v.ttft_ms, wall_ms: Date.now() - t0 };
    if (v.state === "Settled") {
      // Receipt: the secret our own node learned when the payment completed.
      let pay = null;
      for (let i = 0; i < 50; i++) {
        pay = await node.getPayment(v.payment_hash).catch(() => null);
        if (pay?.status === "Success") break;
        await sleep(200);
      }
      const preimage = pay?.payment_preimage ?? null;
      spends.push({ at: Date.now(), amount: big(v.amount) + big(pay?.fee) });
      out.answer = v.answer;
      out.fee = pay?.fee ?? null;
      out.receipt = { payment_hash: v.payment_hash, preimage, verified: !!preimage && sha256(preimage) === v.payment_hash };
    } else if (paid && v.payment_hash) {
      // Confirm the refund on our own node: the payment must end Failed with nothing held.
      let pay = null;
      for (let i = 0; i < 100; i++) {
        pay = await node.getPayment(v.payment_hash).catch(() => null);
        if (!pay || pay.status === "Failed") break;
        await sleep(300);
      }
      out.refund = { payment_status: pay?.status ?? "none", failed_error: pay?.failed_error ?? null, charged: pay?.status === "Success" };
    }
    return out;
  }

  return { id, chat, spentLastHour, caps: { maxPerRequest, maxPerHour } };
}

/**
 * Budget-pacing autobidder (after the Inference Auctions paper, arXiv 2609.40070): bid = value / (1 + mu), where
 * mu rises when spending runs ahead of the per-hour budget and falls when it lags. value = what priority on one
 * request is worth to this agent (shannons). Background agents use value 0 and only take spare capacity.
 */
export function makeAutobidder({ value, budgetPerHour, eta = 0.5, windowMs = 10 * 60_000 }) {
  let mu = 0;
  const spends = [];
  return {
    bid: () => BigInt(Math.floor(Number(value) / (1 + mu))),
    record(amount, at = Date.now()) {
      spends.push({ at, amount: Number(amount) });
      const spent = spends.filter((s) => s.at > at - windowMs).reduce((a, s) => a + s.amount, 0);
      const target = (Number(budgetPerHour) * windowMs) / HOUR;
      mu = Math.max(0, mu + eta * (spent / target - 1));
    },
    get mu() {
      return mu;
    },
  };
}
