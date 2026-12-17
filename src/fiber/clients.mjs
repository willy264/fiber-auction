// Fiber node clients for the demo's nodes, with the right Biscuit token attached (build plan M8).
//
// A provider node with Biscuit auth on (`node scripts/nodes.mjs biscuit`) refuses any RPC without a token:
//   owner token   .data/fiber/<node>/owner.token        every permission; used by the node's own tooling
//   market token  .data/market/tokens/<node>.token      read/write("invoices") only, with an expiry: all the market
//                                                       needs for design (c). It cannot pay, close channels or read
//                                                       balances on the provider's node.
// Nodes without Biscuit (hub, agents) get no token and work as before.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DATA } from "../common/config.mjs";
import { rpcUrl } from "../common/topology.mjs";
import { fiberNode } from "./rpc.mjs";

export const FIBER_HOME = process.env.FIBER_HOME ?? join(DATA, "fiber");
export const ownerTokenPath = (name) => join(FIBER_HOME, name, "owner.token");
export const marketTokenPath = (name) => join(DATA, "market", "tokens", `${name}.token`);

const read = (p) => (existsSync(p) ? readFileSync(p, "utf8").trim() : undefined);

/** @param {string} name node name from topology.mjs  @param {{as?: "owner" | "market"}} [opts] */
export function nodeClient(name, { as = "owner" } = {}) {
  const token = as === "market" ? read(marketTokenPath(name)) : read(ownerTokenPath(name));
  return fiberNode(rpcUrl(name), { token });
}
