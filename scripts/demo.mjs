// Start / stop the demo's off-chain services in the background (the Fiber nodes are managed by nodes.mjs).
//
//   node scripts/demo.mjs start [svc...]    llama servers, provider adapters, market (default: all, in that order)
//   node scripts/demo.mjs stop [svc...]
//   node scripts/demo.mjs status
//   node scripts/demo.mjs logs <svc>
//
// Services: llama-provA, llama-provB, adapter-provA, adapter-provB, market. Logs and pid files: .data/run/.
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, openSync, rmSync } from "node:fs";
import { join } from "node:path";
import { loadDemoConfig, DATA, ROOT } from "../src/common/config.mjs";

const RUN = join(DATA, "run");
const LLAMA = process.env.FAA_LLAMA ?? join(DATA, "dl-llama", process.platform === "win32" ? "llama-server.exe" : "llama-server");
const MODEL = process.env.FAA_MODEL ?? join(DATA, "models", "qwen2.5-0.5b-instruct-q4_k_m.gguf");
const cfg = loadDemoConfig();

const SERVICES = {};
for (const p of cfg.providers) {
  // -np = parallel slots: the provider's real concurrency, the same number it declares to the market.
  SERVICES[`llama-${p.id}`] = {
    cmd: LLAMA,
    args: ["-m", MODEL, "--host", "127.0.0.1", "--port", String(p.llamaPort), "-np", String(p.slots), "-t", String(process.env.FAA_LLAMA_THREADS ?? p.llamaThreads ?? 3), "-c", String(2048 * p.slots)],
    health: `http://127.0.0.1:${p.llamaPort}/health`,
  };
}
for (const p of cfg.providers) {
  SERVICES[`adapter-${p.id}`] = { cmd: process.execPath, args: [join(ROOT, "src", "provider", "main.mjs"), p.id], health: `http://127.0.0.1:${p.adapterPort}/health` };
}
SERVICES.market = { cmd: process.execPath, args: [join(ROOT, "src", "market", "main.mjs")], health: `http://127.0.0.1:${cfg.market.port}/v1/market` };

const pidFile = (s) => join(RUN, `${s}.pid`);
function running(s) {
  if (!existsSync(pidFile(s))) return null;
  const pid = Number(readFileSync(pidFile(s), "utf8"));
  try {
    process.kill(pid, 0);
    return pid;
  } catch {
    return null;
  }
}

async function healthy(url, ms = 60_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (r.ok) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

async function start(s) {
  const svc = SERVICES[s];
  if (!svc) throw new Error(`unknown service ${s}`);
  if (running(s)) return console.log(`${s} already running (pid ${running(s)})`);
  if (svc.cmd === LLAMA && !existsSync(MODEL)) throw new Error(`model missing: ${MODEL}`);
  mkdirSync(RUN, { recursive: true });
  const log = openSync(join(RUN, `${s}.log`), "a");
  const child = spawn(svc.cmd, svc.args, { cwd: ROOT, detached: true, windowsHide: true, stdio: ["ignore", log, log] });
  writeFileSync(pidFile(s), String(child.pid));
  child.unref();
  const ok = await healthy(svc.health);
  console.log(`${s.padEnd(15)} pid ${child.pid}  ${ok ? "healthy" : "NOT healthy yet: see node scripts/demo.mjs logs " + s}`);
}

function stop(s) {
  const pid = running(s);
  if (!pid) return console.log(`${s} was not running`);
  try {
    if (process.platform === "win32") execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(pid, "SIGTERM");
  } catch {}
  rmSync(pidFile(s), { force: true });
  console.log(`${s} stopped`);
}

const [cmd, ...args] = process.argv.slice(2);
const list = args.length ? args : Object.keys(SERVICES);
try {
  if (cmd === "start") for (const s of list) await start(s);
  else if (cmd === "stop") for (const s of [...list].reverse()) stop(s);
  else if (cmd === "status") for (const s of Object.keys(SERVICES)) console.log(`${s.padEnd(15)} ${running(s) ? "running pid " + running(s) : "stopped"}`);
  else if (cmd === "logs") console.log(readFileSync(join(RUN, `${args[0] ?? "market"}.log`), "utf8").split("\n").slice(-40).join("\n"));
  else console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(0, 9).join("\n"));
} catch (e) {
  console.error("ERROR:", e.message);
  process.exit(1);
}
