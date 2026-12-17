// Run this project's own Fiber v0.10.1 testnet nodes on this PC. Adapted from Handoff's spike script, but with
// its own ports, keys and data folder, so it can never touch Handoff's nodes.
//
//   node scripts/nodes.mjs install            download fnn, write configs, keys and a password
//   node scripts/nodes.mjs start [name...]    start nodes in the background (default: all)
//   node scripts/nodes.mjs stop [name...]
//   node scripts/nodes.mjs status             running?, pubkey, L1 balance, channels
//   node scripts/nodes.mjs fund [name...]     claim 10,000 test CKB per node from the Nervos faucet
//   node scripts/nodes.mjs topology           connect peers and open the demo channels (hub <-> everyone)
//   node scripts/nodes.mjs channels [name]    list channels with balances and pending TLCs
//   node scripts/nodes.mjs connect            reconnect every node to the hub (needed after the PC sleeps)
//   node scripts/nodes.mjs logs <name>
//
// Everything lives in .data/fiber (git-ignored). Nodes listen on 127.0.0.1 only.
import { spawn, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, openSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { scriptToAddress } from "../src/common/ckb-address.mjs";
import { fiberNode, hex, CKB, ckb, sleep, big } from "../src/fiber/rpc.mjs";
import { NODES } from "../src/common/topology.mjs";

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
const node = (n) => fiberNode(`http://127.0.0.1:${NODES[n].rpc}`);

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

async function fund(list) {
  for (const n of list) {
    const info = await node(n).info();
    const address = scriptToAddress(info.default_funding_lock_script, "ckt");
    const res = await fetch(FAUCET, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ claim_event: { address_hash: address, amount: "10000" } }),
    });
    console.log(`${n}: faucet ${res.status} ${(await res.text()).slice(0, 160)}`);
    await sleep(1500);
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
    case "fund": await fund(names(args)); break;
    case "topology": await topology(); break;
    case "channels": await channels(names(args)); break;
    case "connect": await connect(); break;
    case "logs": console.log(readFileSync(join(BASE, args[0] ?? "hub", "node.log"), "utf8").split("\n").slice(-40).join("\n")); break;
    default: console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(0, 14).join("\n"));
  }
} catch (e) {
  console.error("ERROR:", e.message);
  process.exit(1);
}
void big;
