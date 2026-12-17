// Headless check of the dashboard in a real browser engine (Edge/Chrome via the DevTools protocol): loads the page,
// waits, then reports the connection pill, request rows, rounds, anchors and any JS errors.
//   node scripts/dash-check.mjs [url] [waitMs] [screenshot.png]
import { spawn } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const url = process.argv[2] ?? "http://127.0.0.1:8400/";
const waitMs = Number(process.argv[3] ?? 8000);
const shot = process.argv[4];
const BROWSERS = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/chromium", "/usr/bin/google-chrome"];
const { existsSync } = await import("node:fs");
const exe = process.env.BROWSER ?? BROWSERS.find((b) => existsSync(b));
if (!exe) throw new Error("no Edge/Chrome found; set BROWSER");
const port = 9300 + Math.floor(Math.random() * 500);
const profile = mkdtempSync(join(tmpdir(), "dash-check-"));
const br = spawn(exe, ["--headless=new", "--disable-gpu", "--no-first-run", `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, "--window-size=1400,3000", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  let targets;
  for (let i = 0; i < 50 && !targets; i++) { await sleep(200); targets = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).catch(() => null); }
  const page = targets.find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = new Map(); const errors = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
    if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails?.exception?.description ?? d.params.exceptionDetails?.text);
    if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") errors.push(d.params.args.map((a) => a.value ?? a.description).join(" "));
  };
  const cdp = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await cdp("Runtime.enable");
  await cdp("Page.enable");
  await cdp("Page.navigate", { url });
  await sleep(waitMs);
  const res = await cdp("Runtime.evaluate", { returnByValue: true, expression: `(() => ({
    conn: document.querySelector('.conn')?.textContent,
    requestRows: document.querySelectorAll('#reqs tr.row').length,
    roundItems: document.querySelectorAll('#rounds details, #rounds li').length,
    anchorRows: document.querySelectorAll('#anchors tbody tr').length,
    anchorsText: document.querySelector('#anchors')?.innerText.slice(0, 300),
  }))()` });
  console.log(JSON.stringify(res.result?.result?.value, null, 1));
  console.log("js errors:", errors.length ? errors : "none");
  if (shot) {
    const s = await cdp("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
    writeFileSync(shot, Buffer.from(s.result.data, "base64"));
    console.log("screenshot ->", shot);
  }
  ws.close();
} finally {
  br.kill();
}
