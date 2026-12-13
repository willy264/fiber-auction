// An in-memory stand-in for Fiber hold invoices, for unit tests only (the demo and the spike use real nodes).
// It models only what the engine relies on: invoice states Open -> Received -> Paid | Cancelled, sha256 locks,
// "settle needs the right preimage", "settle only from Received", and agents paying invoices.
import { createHash } from "node:crypto";

const sha256 = (hex) => "0x" + createHash("sha256").update(Buffer.from(hex.replace(/^0x/, ""), "hex")).digest("hex");

export function mockNetwork() {
  const invoices = new Map(); // address -> invoice
  const byHash = new Map();
  const balances = new Map(); // agent -> { local, held }
  let n = 0;

  function providerNode(id) {
    return {
      id,
      async newHoldInvoice({ amount, paymentHash, description }) {
        const address = `fibt-mock-${id}-${++n}`;
        const inv = { address, amount: BigInt(amount), H: paymentHash, status: "Open", provider: id, description, payer: null };
        invoices.set(address, inv);
        byHash.set(paymentHash, inv);
        return { invoice_address: address, invoice: { amount } };
      },
      async getInvoice(H) {
        const inv = byHash.get(H);
        if (!inv) throw new Error("InvoiceNotFound");
        return { status: inv.status };
      },
      async settleInvoice(H, K) {
        const inv = byHash.get(H);
        if (!inv) throw new Error("InvoiceNotFound");
        if (sha256(K) !== H) throw new Error("Hash mismatch");
        if (inv.status !== "Received") throw new Error(`InvoiceNot Received (${inv.status})`);
        inv.status = "Paid";
        const b = balances.get(inv.payer);
        b.held -= inv.amount;
        b.local -= inv.amount;
        inv.preimage = K;
      },
      async cancelInvoice(H) {
        const inv = byHash.get(H);
        if (!inv) throw new Error("InvoiceNotFound");
        if (inv.status === "Paid") throw new Error("InvoiceAlreadyPaid");
        if (inv.status === "Received") balances.get(inv.payer).held -= inv.amount;
        inv.status = "Cancelled";
        return { status: "Cancelled" };
      },
    };
  }

  function agentWallet(id, local = 10_000_000_000n) {
    balances.set(id, { local, held: 0n });
    return {
      id,
      balance: () => ({ ...balances.get(id) }),
      async pay(address, { delayMs = 5 } = {}) {
        const inv = invoices.get(address);
        if (!inv) throw new Error("invoice not found");
        if (inv.status !== "Open") throw new Error(`invoice ${inv.status}`);
        await new Promise((r) => setTimeout(r, delayMs));
        const b = balances.get(id);
        if (b.local - b.held < inv.amount) throw new Error("insufficient balance");
        b.held += inv.amount;
        inv.payer = id;
        inv.status = "Received";
      },
      preimageOf: (H) => byHash.get(H)?.preimage ?? null,
    };
  }

  return { providerNode, agentWallet, invoices, byHash };
}
