// Agent command line.
//   node src/agent/cli.mjs <agentId> ask "question" [--bid 0.05] [--tokens 64]   one request; prints answer + receipt
//   node src/agent/cli.mjs <agentId> balance                                      the agent node's channel balance
// Bids are in CKB. The agent's caps (maxPerRequest, budgetPerHour) come from config/demo.json.
import { loadDemoConfig } from "../common/config.mjs";
import { rpcUrl } from "../common/topology.mjs";
import { fiberNode, balances, ckb } from "../fiber/rpc.mjs";
import { makeAgent } from "./sdk.mjs";

const [agentId, cmd, ...rest] = process.argv.slice(2);
const cfg = loadDemoConfig();
const a = cfg.agents.find((x) => x.id === agentId);
if (!a || !cmd) {
  console.log('usage: node src/agent/cli.mjs <agent1|agent2|agent3> ask "question" [--bid CKB] [--tokens N]  |  balance');
  process.exit(1);
}
const opt = (name, dflt) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : dflt;
};
const node = fiberNode(rpcUrl(a.node));
const market = process.env.MARKET_URL ?? `http://127.0.0.1:${cfg.market.port}`;

if (cmd === "balance") {
  const b = await balances(node);
  console.log({ agent: a.id, spendable_ckb: ckb(b.local), held_ckb: ckb(b.held), pending_tlcs: b.pending, channels: b.channels });
} else if (cmd === "ask") {
  const agent = makeAgent({
    id: a.id,
    marketUrl: market,
    node,
    caps: { maxPerRequest: a.maxPerRequest, maxPerHour: a.budgetPerHour },
    onEvent: (v) => console.log(`  ${new Date().toISOString().slice(11, 23)}  ${v.event ?? v.state}${v.reason ? ` (${v.reason})` : ""}`),
  });
  const bid = BigInt(Math.round(Number(opt("bid", "0")) * 1e8));
  const r = await agent.chat({ model: cfg.providers[0].model, messages: [{ role: "user", content: rest.find((x) => !x.startsWith("--") && !/^[\d.]+$/.test(x)) ?? "Say hello." }], max_tokens: Number(opt("tokens", "64")), bid });
  console.log(JSON.stringify({ ...r, amount_ckb: r.amount ? ckb(r.amount) : null }, null, 2));
} else {
  console.log(`unknown command ${cmd}`);
  process.exit(1);
}
