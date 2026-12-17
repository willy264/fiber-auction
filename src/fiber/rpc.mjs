// Thin JSON-RPC client for Fiber (fnn v0.10.1) nodes. Numbers travel as 0x-hex strings.
// One keep-alive client per node (Node's fetch pools connections); never poll tighter than ~200 ms (Fiber #1742).

export const CKB = 100_000_000n; // shannons per CKB
export const hex = (n) => "0x" + BigInt(n).toString(16);
export const big = (v) => (v == null ? 0n : BigInt(v));
export const ckb = (shannons) => Number(big(shannons)) / 1e8;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A TLC listed in pending_tlcs only still holds money if it is not being removed (lesson from Handoff).
export const tlcHeld = (t) => !JSON.stringify(t.status ?? "").includes("Remove");

let nextId = 0;
export async function rpc(url, method, params, { timeoutMs = 20_000, token } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    const headers = { "content-type": "application/json" };
    if (token) headers.authorization = `Bearer ${token}`;
    res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({ jsonrpc: "2.0", id: ++nextId, method, params: params === undefined ? [] : [params] }),
      signal: ctrl.signal,
    });
  } catch (e) {
    const err = new Error(`cannot reach ${url} (${method}): ${e.cause?.code ?? e.message}`);
    err.unreachable = true;
    throw err;
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 429) {
    const err = new Error(`${method}: node RPC busy (HTTP 429)`);
    err.busy = true;
    throw err;
  }
  const body = await res.json();
  if (body.error) {
    const err = new Error(`${method}: ${body.error.message ?? JSON.stringify(body.error)}${body.error.data ? " " + JSON.stringify(body.error.data) : ""}`);
    err.rpc = body.error;
    throw err;
  }
  return body.result;
}

/** A small typed wrapper around one node. */
export function fiberNode(url, { token } = {}) {
  const call = (method, params, opts = {}) => rpc(url, method, params, { token, ...opts });
  return {
    url,
    call,
    info: () => call("node_info"),
    channels: (params = {}) => call("list_channels", params).then((r) => r.channels ?? []),
    // Hold invoice: we pass the payment hash only; the node never learns the secret until settle.
    newHoldInvoice: ({ amount, paymentHash, description, expirySec = 120, finalExpiryDeltaMs }) =>
      call("new_invoice", {
        amount: hex(amount),
        currency: "Fibt",
        payment_hash: paymentHash,
        hash_algorithm: "sha256",
        description,
        expiry: hex(expirySec),
        ...(finalExpiryDeltaMs ? { final_expiry_delta: hex(finalExpiryDeltaMs) } : {}),
      }),
    newInvoice: ({ amount, description, expirySec = 600 }) =>
      call("new_invoice", { amount: hex(amount), currency: "Fibt", description, expiry: hex(expirySec), hash_algorithm: "sha256" }),
    getInvoice: (paymentHash) => call("get_invoice", { payment_hash: paymentHash }),
    settleInvoice: (paymentHash, preimage) => call("settle_invoice", { payment_hash: paymentHash, payment_preimage: preimage }),
    cancelInvoice: (paymentHash) => call("cancel_invoice", { payment_hash: paymentHash }),
    parseInvoice: (invoice) => call("parse_invoice", { invoice }),
    // tlc_expiry_limit pins Fiber's random expiry padding so a stuck hold can't lock funds for days (research/C §3.3).
    sendPayment: ({ invoice, tlcExpiryLimitMs = 38_400_000, maxFeeRate = 5, timeoutSec = 30 }) =>
      call("send_payment", { invoice, tlc_expiry_limit: hex(tlcExpiryLimitMs), max_fee_rate: hex(maxFeeRate), timeout: hex(timeoutSec) }),
    getPayment: (paymentHash) => call("get_payment", { payment_hash: paymentHash }),
  };
}

/** Sum of a node's spendable and held balances across ready channels. */
export async function balances(node) {
  const chans = await node.channels();
  let local = 0n, remote = 0n, held = 0n, pending = 0;
  for (const c of chans) {
    if (c.state?.state_name !== "ChannelReady") continue;
    local += big(c.local_balance);
    remote += big(c.remote_balance);
    held += big(c.offered_tlc_balance);
    pending += (c.pending_tlcs ?? []).filter(tlcHeld).length;
  }
  return { local, remote, held, pending, channels: chans.length };
}
