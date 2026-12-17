// Run this project's own Fiber v0.10.1 testnet nodes on this PC. Adapted from Handoff's spike script, but with
// its own ports, keys and data folder, so it can never touch Handoff's nodes.
//
//   node scripts/nodes.mjs install            download fnn, write configs, keys and a password
//   node scripts/nodes.mjs start [name...]    start nodes in the background (default: all)
//   node scripts/nodes.mjs stop [name...]
//   node scripts/nodes.mjs status             running?, pubkey, L1 balance, channels
//   node scripts/nodes.mjs fund [name...] [--if-low] [--wait]   claim 10,000 test CKB per node from the Nervos faucet
//   node scripts/nodes.mjs topology           connect peers and open the demo channels (hub <-> everyone)
//   node scripts/nodes.mjs channels [name]    list channels with balances and pending TLCs
//   node scripts/nodes.mjs connect            reconnect every node to the hub (needed after the PC sleeps)
//   node scripts/nodes.mjs biscuit [--days 90] turn on Biscuit RPC auth on the provider nodes and mint their tokens
//                                             (an owner token, and an invoices-only token for the market); then
//                                             restart those nodes: stop provA provB && start provA provB
//   node scripts/nodes.mjs logs <name>
//
// Everything lives in .data/fiber (git-ignored). Nodes listen on 127.0.0.1 only.
import { spawn, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, openSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { scriptToAddress } from "../src/common/ckb-address.mjs";
import { hex, CKB, ckb, sleep, big } from "../src/fiber/rpc.mjs";
import { NODES } from "../src/common/topology.mjs";
import { nodeClient, ownerTokenPath, marketTokenPath } from "../src/fiber/clients.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASE = process.env.FIBER_HOME ?? join(ROOT, ".data", "fiber");
const VERSION = "v0.10.1";
const WIN = process.platform === "win32";
const ASSET = WIN ? "fnn_v0.10.1-x86_64-windows.tar.gz" : "fnn_v0.10.1-x86_64-linux-portable.tar.gz";
const URL = `https://github.com/nervosnetwork/fiber/releases/download/${VERSION}/${ASSET}`;
const FNN = join(BASE, "dl", WIN ? "fnn.exe" : "fnn");
const FAUCET = "https://faucet-api.nervos.org/claim_events";
const CKB_RPC = "https://testnet.ckb.dev/";
const pwFile = join(BASE, "password.txt");
const pidFile = (n) => join(BASE, n, "fnn.pid");
const names = (args) => (args.length ? args : Object.keys(NODES));
const node = (n) => nodeClient(n);

function password() {
  if (!existsSync(pwFile)) throw new Error("Run install first (no password file)");
  return readFileSync(pwFile, "utf8").trim();
}

async function install() {
  mkdirSync(join(BASE, "dl"), { recursive: true });
  if (!existsSync(FNN)) {
    const tgz = join(BASE, "dl", "fnn.tar.gz");
    if (!existsSync(tgz)) {
      console.log("Downloading", URL);
      const res = await fetch(URL);
      if (!res.ok) throw new Error(`download failed: ${res.status}`);
      writeFileSync(tgz, Buffer.from(await res.arrayBuffer()));
    }
    execFileSync("tar", ["xzf", "fnn.tar.gz"], { cwd: join(BASE, "dl"), stdio: "inherit" });
  }
  console.log(execFileSync(FNN, ["--version"]).toString().trim());
  const template = readFileSync(join(BASE, "dl", "config", "testnet", "config.yml"), "utf8");
  for (const [n, { p2p, rpc }] of Object.entries(NODES)) {
    mkdirSync(join(BASE, n, "ckb"), { recursive: true });
    let cfg = template
      .replace('listening_addr: "/ip4/0.0.0.0/tcp/8228"', `listening_addr: "/ip4/127.0.0.1/tcp/${p2p}"`)
      .replace('listening_addr: "127.0.0.1:8227"', `listening_addr: "127.0.0.1:${rpc}"`)
      // testnet.ckbapp.dev (the template default) times out on large responses such as the 2.3 MB genesis block that
      // channel funding reads, so every funding attempt failed. testnet.ckb.dev serves it in seconds.
      .replace('rpc_url: "https://testnet.ckbapp.dev/"', 'rpc_url: "https://testnet.ckb.dev/"');
    if (!cfg.includes(`tcp/${p2p}"`) || !cfg.includes(`127.0.0.1:${rpc}"`)) throw new Error("config template changed; edit by hand");
    // Push notifications (pubsub) so the market need not poll hard (Fiber #1742).
    if (/enabled_modules:/.test(cfg) && !cfg.includes("pubsub")) cfg = cfg.replace(/enabled_modules:\s*\[([^\]]*)\]/, (m, a) => `enabled_modules: [${a}, "pubsub"]`);
    writeFileSync(join(BASE, n, "config.yml"), cfg);
    const key = join(BASE, n, "ckb", "key");
    if (!existsSync(key)) writeFileSync(key, randomBytes(32).toString("hex") + "\n", { mode: 0o600 });
  }
  if (!existsSync(pwFile)) writeFileSync(pwFile, randomBytes(18).toString("base64url") + "\n", { mode: 0o600 });
  console.log(`Installed ${Object.keys(NODES).length} nodes in ${BASE}`);
}

function running(n) {
  if (!existsSync(pidFile(n))) return null;
  const pid = Number(readFileSync(pidFile(n), "utf8"));
  try {
    process.kill(pid, 0);
    return pid;
  } catch {
    return null;
  }
}

function startOne(n) {
  if (!NODES[n]) throw new Error(`unknown node ${n}`);
  if (running(n)) return console.log(`${n} already running (pid ${running(n)})`);
  const dir = join(BASE, n);
  const log = openSync(join(dir, "node.log"), "a");
  const child = spawn(FNN, ["-c", join(dir, "config.yml"), "-d", dir], {
    detached: true,
    windowsHide: true,
    stdio: ["ignore", log, log],
    env: { ...process.env, RUST_LOG: process.env.RUST_LOG ?? "info", FIBER_SECRET_KEY_PASSWORD: password() },
  });
  writeFileSync(pidFile(n), String(child.pid));
  child.unref();
  console.log(`${n} started (pid ${child.pid})`);
}

function stopOne(n) {
  const pid = running(n);
  if (!pid) return console.log(`${n} was not running`);
  try {
    if (WIN) execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(pid, "SIGTERM");
  } catch {}
  rmSync(pidFile(n), { force: true });
  console.log(`${n} stopped`);
}

async function l1Balance(lockScript) {
  const res = await fetch(CKB_RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0", id: 1, method: "get_cells_capacity",
      params: [{ script: { code_hash: lockScript.code_hash, hash_type: lockScript.hash_type, args: lockScript.args }, script_type: "lock" }],
    }),
  });
  const body = await res.json();
  return body.result ? ckb(body.result.capacity) : null;
}

async function status() {
  for (const n of Object.keys(NODES)) {
    const pid = running(n);
    if (!pid) { console.log(`${n.padEnd(8)} stopped`); continue; }
    try {
      const info = await node(n).info();
      const addr = scriptToAddress(info.default_funding_lock_script, "ckt");
      const bal = await l1Balance(info.default_funding_lock_script).catch(() => null);
      const chans = await node(n).channels();
      const ready = chans.filter((c) => c.state?.state_name === "ChannelReady").length;
      console.log(`${n.padEnd(8)} pid ${pid}  ${info.pubkey}\n         L1 ${bal ?? "?"} CKB  ${addr}\n         channels ${ready} ready / ${chans.length}`);
    } catch (e) {
      console.log(`${n.padEnd(8)} pid ${pid}  (rpc not up yet: ${e.message})`);
    }
  }
}

// --if-low: skip nodes that already have channels or at least 3,000 CKB (so a restart doesn't re-claim).
// --wait:   block until every claimed node shows at least 3,000 CKB on L1 (the faucet takes a minute or two).
async function fund(list, { ifLow = false, wait = false } = {}) {
  const claimed = [];
  for (const n of list) {
    let info;
    for (let i = 0; !info; i++) { // a node that was just started needs a few seconds before its RPC answers
      try { info = await node(n).info(); } catch (e) { if (i > 30) throw e; await sleep(2000); }
    }
    const address = scriptToAddress(info.default_funding_lock_script, "ckt");
    if (ifLow) {
      const bal = await l1Balance(info.default_funding_lock_script).catch(() => null);
      const chans = await node(n).channels().catch(() => []);
      if (chans.length || (bal != null && bal >= 3000)) { console.log(`${n}: funded already (${bal} CKB, ${chans.length} channels)`); continue; }
    }
    claimed.push([n, info.default_funding_lock_script]);
    const res = await fetch(FAUCET, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ claim_event: { address_hash: address, amount: "10000" } }),
    });
    console.log(`${n}: faucet ${res.status} ${(await res.text()).slice(0, 160)}`);
    await sleep(1500);
  }
  if (!wait) return;
  for (const [n, lock] of claimed) {
    for (let i = 0; ; i++) {
      const bal = await l1Balance(lock).catch(() => null);
      if (bal != null && bal >= 3000) { console.log(`${n}: ${bal} CKB on L1`); break; }
      if (i > 60) throw new Error(`${n}: faucet funds did not arrive within 10 minutes`);
      await sleep(10_000);
    }
  }
}

// Demo topology (research/C §6): a star with the market hub in the middle. The hub funds its channels to providers
// (so it can forward to them); each agent funds its own channel to the hub.
async function topology() {
  const infos = {};
  for (const n of Object.keys(NODES)) infos[n] = await node(n).info();
  const hub = node("hub");
  const want = [];
  for (const [n, spec] of Object.entries(NODES)) {
    if (n === "hub") continue;
    if (spec.role === "provider") want.push({ opener: "hub", peer: n, amount: spec.channelCkb, public: true });
    else want.push({ opener: n, peer: "hub", amount: spec.channelCkb, public: false });
  }
  // One channel at a time: opening six at once overloaded the public CKB RPC and every funding was aborted.
  for (const w of want) {
    const opener = node(w.opener);
    const peerKey = infos[w.peer].pubkey;
    for (let attempt = 1; attempt <= 3; attempt++) {
      const live = (await opener.channels({ pubkey: peerKey })).filter((c) => !/Closed/.test(c.state?.state_name ?? ""));
      if (live.some((c) => c.state?.state_name === "ChannelReady")) { console.log(`${w.opener} -> ${w.peer}: ready`); break; }
      if (!live.length) {
        await opener.call("connect_peer", { pubkey: peerKey, address: `/ip4/127.0.0.1/tcp/${NODES[w.peer].p2p}` }).catch((e) => console.log("connect:", e.message));
        // The peer must finish its Init handshake first ("feature not found"); retry for up to ~1 minute.
        for (let i = 0; ; i++) {
          await sleep(5000);
          try {
            const r = await opener.call("open_channel", { pubkey: peerKey, funding_amount: hex(BigInt(w.amount) * CKB), public: w.public });
            console.log(`${w.opener} -> ${w.peer}: open_channel ${w.amount} CKB (attempt ${attempt}), temp id ${r.temporary_channel_id.slice(0, 18)}…`);
            break;
          } catch (e) {
            if (i >= 11 || !/feature not found|Init message/.test(e.message)) throw e;
          }
        }
      }
      // Wait for ChannelReady (on-chain confirmations), or for the channel to vanish (funding aborted -> reopen).
      const t0 = Date.now();
      let state = null;
      while (Date.now() - t0 < 10 * 60_000) {
        await sleep(10_000);
        const cs = (await opener.channels({ pubkey: peerKey })).filter((c) => !/Closed/.test(c.state?.state_name ?? ""));
        state = cs.find((c) => c.state?.state_name === "ChannelReady") ? "ChannelReady" : cs[0]?.state?.state_name ?? "gone";
        if (state === "ChannelReady" || state === "gone") break;
      }
      console.log(`${w.opener} -> ${w.peer}: ${state} after ${Math.round((Date.now() - t0) / 1000)} s`);
      if (state === "ChannelReady") break;
    }
  }
  void hub;
}

// After the PC sleeps, a node can lose all its peers and never reconnect. A channel whose peer is offline is
// left out of path finding, so payments fail with "no path found" although every channel shows ChannelReady.
async function connect() {
  const hub = node("hub");
  for (let round = 0; round < 6; round++) {
    const peers = new Set(((await hub.call("list_peers")).peers ?? []).map((p) => p.pubkey));
    const missing = [];
    for (const n of Object.keys(NODES)) {
      if (n === "hub") continue;
      const key = (await node(n).call("node_info")).pubkey;
      if (!peers.has(key)) missing.push([n, key]);
    }
    if (!missing.length) { console.log("all nodes connected to the hub"); return; }
    for (const [n, key] of missing) {
      console.log(`hub -> ${n}: reconnecting`);
      await hub.call("connect_peer", { pubkey: key, address: `/ip4/127.0.0.1/tcp/${NODES[n].p2p}` }).catch((e) => console.log("connect:", e.message));
    }
    await sleep(3000);
  }
  throw new Error("some nodes are still not connected to the hub");
}

// Build plan M8. Each provider node gets its own Biscuit root key; the node only accepts tokens signed by it.
//   owner token:  every permission, for the provider's own tooling (this script, spike, chaos)
//   market token: read("invoices") + write("invoices") with an expiry. That is exactly new_invoice, get_invoice,
//                 parse_invoice, settle_invoice and cancel_invoice: enough to run design (c), nothing else.
// Checked against fnn v0.10.1: the market token cannot call node_info, list_channels, send_payment or
// shutdown_channel, and an expired token is refused. When the market token expires the market can no longer settle,
// so re-run this command before then (it keeps each node's root key and re-mints the tokens).
async function biscuit({ days = 90 } = {}) {
  const { PrivateKey, Biscuit, SignatureAlgorithm } = await import("@biscuit-auth/biscuit-wasm");
  const until = new Date(Date.now() + days * 86_400_000).toISOString().replace(/\.\d+Z$/, "Z");
  for (const [n, spec] of Object.entries(NODES)) {
    if (spec.role !== "provider") continue;
    const keyFile = join(BASE, n, "biscuit-root.key");
    const root = existsSync(keyFile) ? PrivateKey.fromString(readFileSync(keyFile, "utf8").trim()) : new PrivateKey(SignatureAlgorithm.Ed25519);
    writeFileSync(keyFile, root.toString(), { mode: 0o600 });
    const mint = (code) => { const b = Biscuit.builder(); b.addCode(code); return b.build(root).toBase64(); };
    const rights = ["node", "channels", "invoices", "payments", "peers", "graph", "watchtower", "cch"];
    writeFileSync(ownerTokenPath(n), mint(rights.map((r) => `read("${r}"); write("${r}");`).join(" ")) + "\n", { mode: 0o600 });
    mkdirSync(dirname(marketTokenPath(n)), { recursive: true });
    writeFileSync(marketTokenPath(n), mint(`read("invoices"); write("invoices"); check if time($t), $t < ${until};`) + "\n", { mode: 0o600 });
    const cfgFile = join(BASE, n, "config.yml");
    let cfg = readFileSync(cfgFile, "utf8").replace(/\n\s*biscuit_public_key: "[^"]*"/, "");
    const listen = `listening_addr: "127.0.0.1:${spec.rpc}"`;
    if (!cfg.includes(listen)) throw new Error(`${cfgFile}: rpc listening_addr not found; edit by hand`);
    cfg = cfg.replace(listen, `${listen}\n  biscuit_public_key: "${root.getPublicKey().toString()}"`);
    writeFileSync(cfgFile, cfg);
    console.log(`${n}: Biscuit auth configured; market token valid until ${until}`);
  }
  console.log("Restart the provider nodes to apply: node scripts/nodes.mjs stop provA provB && node scripts/nodes.mjs start provA provB");
}

async function channels(list) {
  for (const n of list) {
    const chans = await node(n).channels();
    console.log(`== ${n}`);
    for (const c of chans) {
      console.log(`  ${c.channel_id?.slice(0, 18)}… ${String(c.state?.state_name).padEnd(22)} local ${ckb(c.local_balance)} remote ${ckb(c.remote_balance)} offered ${ckb(c.offered_tlc_balance)} received ${ckb(c.received_tlc_balance)} pending ${(c.pending_tlcs ?? []).length}`);
    }
  }
}

const [cmd, ...args] = process.argv.slice(2);
try {
  switch (cmd) {
    case "install": await install(); break;
    case "start": names(args).forEach(startOne); break;
    case "stop": names(args).forEach(stopOne); break;
    case "status": await status(); break;
    case "fund": await fund(names(args.filter((a) => !a.startsWith("--"))), { ifLow: args.includes("--if-low"), wait: args.includes("--wait") }); break;
    case "topology": await topology(); break;
    case "channels": await channels(names(args)); break;
    case "connect": await connect(); break;
    case "biscuit": await biscuit({ days: Number(args[args.indexOf("--days") + 1]) || 90 }); break;
    case "logs": console.log(readFileSync(join(BASE, args[0] ?? "hub", "node.log"), "utf8").split("\n").slice(-40).join("\n")); break;
    default: console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(0, 17).join("\n"));
  }
} catch (e) {
  console.error("ERROR:", e.message);
  process.exit(1);
}
void big;
