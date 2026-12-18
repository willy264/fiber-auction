// Records the demo video from the LIVE market: dashboard (through an SSH tunnel) + real commands run on the server,
// paced by the ElevenLabs narration made by narrate.mjs. Output: .data/video/demo.mp4
//   node scripts/video/record.mjs [sceneId ...]       (no ids = all scenes; the final cut always joins every scene clip)
// Env: FAA_SSH (default "ubuntu@51.21.54.215"), FAA_SSH_KEY (default ~/.ssh/handoff_oracle), BROWSER, FFMPEG.
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir, homedir } from "node:os";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = JSON.parse(readFileSync(join(ROOT, "video", "script.json"), "utf8"));
const [W, H] = script.size;
const VID = join(ROOT, ".data", "video");
const SSH = process.env.FAA_SSH ?? "ubuntu@51.21.54.215";
const KEY = process.env.FAA_SSH_KEY ?? join(homedir(), ".ssh", "handoff_oracle");
const FFMPEG = process.env.FFMPEG ?? "ffmpeg";
const TUNNEL_PORT = 18400;
const FPS = 5, DASH_W_SPLIT = 1180, TERM_W = W - DASH_W_SPLIT;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const only = process.argv.slice(2);

const audioSeconds = (f) => Number(execFileSync(FFMPEG.replace(/ffmpeg(\.exe)?$/i, "ffprobe$1"), ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString().trim());

// ---------- browser (DevTools protocol), as in scripts/dash-check.mjs ----------
const BROWSERS = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/chromium", "/usr/bin/google-chrome"];
const exe = process.env.BROWSER ?? BROWSERS.find((b) => existsSync(b));
if (!exe) throw new Error("no Edge/Chrome found; set BROWSER");
const port = 9300 + Math.floor(Math.random() * 500);
const profile = mkdtempSync(join(tmpdir(), "faa-video-"));
const br = spawn(exe, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--no-first-run", `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, "about:blank"], { stdio: "ignore" });
const tunnel = spawn("ssh", ["-i", KEY, "-o", "BatchMode=yes", "-o", "ExitOnForwardFailure=yes", "-N", "-L", `${TUNNEL_PORT}:127.0.0.1:8400`, SSH], { stdio: "ignore" });

async function page(url) {
  let ver;
  for (let i = 0; i < 50 && !ver; i++) { await sleep(200); ver = await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.json()).catch(() => null); }
  const t = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" }).then((r) => r.json());
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
  const cdp = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await cdp("Page.enable"); await cdp("Runtime.enable");
  const p = {
    cdp,
    size: (w, h) => cdp("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false }),
    go: async (u) => { await cdp("Page.navigate", { url: u }); await sleep(1500); },
    eval: async (expr) => (await cdp("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value,
    shot: async (file) => { await cdp("Page.bringToFront"); const s = await cdp("Page.captureScreenshot", { format: "jpeg", quality: 88, optimizeForSpeed: true }); writeFileSync(file, Buffer.from(s.result.data, "base64")); },
    close: () => ws.close(),
  };
  if (url) await p.go(url);
  return p;
}

const TERM_HTML = `<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;height:100%;background:#0f1419;color:#d6deeb;font:19px/1.45 Consolas,'Cascadia Mono',monospace}
#bar{background:#1b2430;color:#8a99ad;padding:10px 18px;font-size:15px;letter-spacing:.04em}
#t{padding:16px 18px;white-space:pre-wrap;word-break:break-word}
.cmd{color:#7fdbca}.ok{color:#addb67}.bad{color:#ff6b6b}
.card{display:flex;flex-direction:column;justify-content:center;align-items:center;height:100%;background:#fff;color:#111;font-family:'Segoe UI',system-ui,sans-serif;text-align:center}
.card h1{font-size:76px;margin:0 0 28px;letter-spacing:-.02em}.card p{font-size:30px;line-height:1.5;color:#444;margin:0}
.card small{margin-top:46px;font-size:20px;color:#888}
</style><div id="root"><div id="bar">live server · CKB testnet</div><div id="t"></div></div><script>
const esc=(s)=>s.replace(/[&<>]/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
window.add=(l,c)=>{const d=document.createElement('div');if(c)d.className=c;d.innerHTML=esc(l);document.getElementById('t').append(d);window.scrollTo(0,1e9)};
window.card=(h,p)=>{document.getElementById('root').outerHTML='<div class="card"><h1>'+h+'</h1><p>'+p+'</p><small>live on CKB testnet · Fiber Network</small></div>'};
</script>`;

function runOnServer(cmd, filter, term) {
  const remote = `cd ~/fiber-agent-auction && ${cmd} 2>&1 | grep --line-buffered -v Experimental${filter ? ` | grep --line-buffered -E '${filter.replace(/'/g, "'\\''")}'` : ""}`;
  const ch = spawn("ssh", ["-i", KEY, "-o", "BatchMode=yes", SSH, remote]);
  let buf = "";
  const lines = [];
  ch.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { lines.push(buf.slice(0, i)); buf = buf.slice(i + 1); } });
  const done = new Promise((r) => ch.on("close", r));
  // push lines to the terminal page as they arrive
  const pump = (async () => {
    let n = 0, finished = false;
    done.then(() => (finished = true));
    while (!finished || n < lines.length) {
      while (n < lines.length) {
        const l = lines[n++];
        const cls = /PASS|Settled|"verified": true|ENFORCED/.test(l) ? "ok" : /FAIL/.test(l) ? "bad" : "";
        await term.eval(`add(${JSON.stringify(l)}, ${JSON.stringify(cls)})`);
      }
      await sleep(100);
    }
  })();
  return Promise.all([done, pump]);
}

async function recordScene(s, dash, term) {
  const audio = join(VID, "audio", `${s.id}.mp3`);
  if (!existsSync(audio)) throw new Error(`no narration for ${s.id}: run scripts/video/narrate.mjs first`);
  const voice = audioSeconds(audio);
  const LEAD = 0.5, TAIL = 1.0;
  const dir = join(VID, "frames", s.id);
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });

  const split = !!s.term;
  await dash.size(split ? DASH_W_SPLIT : W, H);
  await term.size(split ? TERM_W : W, H);
  await term.go("data:text/html;base64," + Buffer.from(TERM_HTML).toString("base64"));
  if (s.card) await term.eval(`card(${JSON.stringify(s.card.title)}, ${JSON.stringify(s.card.sub)})`);
  await dash.eval(`document.querySelector(${JSON.stringify(s.dash?.[0]?.[1] ?? "body")}).scrollIntoView({block:'start'}); true`);
  await sleep(400);

  let cmdDone = !s.term, cmdDoneAt = 0;
  const t0 = Date.now();
  if (s.term) {
    await term.eval(`add(${JSON.stringify("$ " + s.term)}, "cmd")`);
    runOnServer(s.term, s.termFilter, term).then(() => { cmdDone = true; cmdDoneAt = (Date.now() - t0) / 1000; });
  }
  const scrolls = [...(s.dash ?? [])].slice(1);
  const frames = []; // [file, kind, t]
  let i = 0;
  for (;;) {
    const t = (Date.now() - t0) / 1000;
    const need = Math.max(voice + LEAD + TAIL, cmdDone ? cmdDoneAt + 2.5 : Infinity);
    if (t >= need || t > 180) break;
    while (scrolls.length && scrolls[0][0] <= t) { const [, sel] = scrolls.shift(); await dash.eval(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({behavior:'smooth',block:'start'}); true`); }
    const showCard = s.card && t < (s.cardSeconds ?? 99);
    const n = String(i++).padStart(5, "0");
    if (split) {
      await dash.shot(join(dir, `d${n}.jpg`)); await term.shot(join(dir, `t${n}.jpg`));
      frames.push([n, "split", t]);
    } else if (showCard) { await term.shot(join(dir, `c${n}.jpg`)); frames.push([n, "card", t]); }
    else { await dash.shot(join(dir, `d${n}.jpg`)); frames.push([n, "dash", t]); }
    const next = t0 + i * (1000 / FPS);
    if (next > Date.now()) await sleep(next - Date.now());
  }
  const total = (Date.now() - t0) / 1000;
  // concat lists with real per-frame durations
  const list = (prefix) => frames.map(([n, , t], k) => `file '${prefix}${n}.jpg'\nduration ${((frames[k + 1]?.[2] ?? total) - t).toFixed(3)}`).join("\n") + `\nfile '${prefix}${frames.at(-1)[0]}.jpg'\n`;
  const kindPrefix = (k) => (k === "card" ? "c" : "d");
  // single-panel scenes may switch from card to dashboard: one list with per-frame prefix
  const listSingle = frames.map(([n, k, t], j) => `file '${kindPrefix(k)}${n}.jpg'\nduration ${((frames[j + 1]?.[2] ?? total) - t).toFixed(3)}`).join("\n") + `\nfile '${kindPrefix(frames.at(-1)[1])}${frames.at(-1)[0]}.jpg'\n`;
  const clip = join(VID, "clips", `${s.id}.mp4`);
  mkdirSync(dirname(clip), { recursive: true });
  const enc = ["-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-r", "25", "-c:a", "aac", "-b:a", "160k", "-ar", "44100", "-ac", "2"];
  const audioIn = ["-i", audio];
  const afilter = `adelay=${LEAD * 1000}|${LEAD * 1000},apad`;
  if (split) {
    writeFileSync(join(dir, "d.txt"), list("d")); writeFileSync(join(dir, "t.txt"), list("t"));
    execFileSync(FFMPEG, ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", join(dir, "d.txt"), "-f", "concat", "-safe", "0", "-i", join(dir, "t.txt"), ...audioIn,
      "-filter_complex", `[0:v]scale=${DASH_W_SPLIT}:${H},setsar=1[a];[1:v]scale=${TERM_W}:${H},setsar=1[b];[a][b]hstack=inputs=2,fps=25[v];[2:a]${afilter}[au]`,
      "-map", "[v]", "-map", "[au]", "-t", total.toFixed(2), ...enc, clip]);
  } else {
    writeFileSync(join(dir, "s.txt"), listSingle);
    execFileSync(FFMPEG, ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", join(dir, "s.txt"), ...audioIn,
      "-filter_complex", `[0:v]scale=${W}:${H},setsar=1,fps=25[v];[1:a]${afilter}[au]`, "-map", "[v]", "-map", "[au]", "-t", total.toFixed(2), ...enc, clip]);
  }
  console.log(`${s.id}: ${frames.length} frames, ${total.toFixed(1)} s (voice ${voice.toFixed(1)} s${s.term ? `, command ${cmdDoneAt.toFixed(1)} s` : ""}) -> ${clip}`);
}

try {
  const dash = await page();
  const term = await page();
  await dash.size(W, H);
  let ok = false;
  for (let k = 0; k < 20 && !ok; k++) { await sleep(500); ok = await fetch(`http://127.0.0.1:${TUNNEL_PORT}/v1/market`).then((r) => r.ok).catch(() => false); }
  if (!ok) throw new Error("tunnel to the live market did not come up");
  await dash.go(`http://127.0.0.1:${TUNNEL_PORT}/`);
  await sleep(4000); // let SSE fill the chart and tables
  for (const s of script.scenes) if (!only.length || only.includes(s.id)) await recordScene(s, dash, term);
  // final cut: every scene clip in order
  const clips = script.scenes.map((s) => join(VID, "clips", `${s.id}.mp4`));
  const missing = clips.filter((c) => !existsSync(c));
  if (missing.length) console.log("not joined yet, missing clips:", missing.map((m) => m.split(/[\\/]/).pop()).join(", "));
  else {
    writeFileSync(join(VID, "clips.txt"), clips.map((c) => `file '${c.replace(/\\/g, "/")}'`).join("\n"));
    execFileSync(FFMPEG, ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", join(VID, "clips.txt"), "-c", "copy", "-movflags", "+faststart", join(VID, "demo.mp4")]);
    console.log("final ->", join(VID, "demo.mp4"), `(${audioSeconds(join(VID, "demo.mp4")).toFixed(1)} s)`);
  }
  dash.close(); term.close();
} finally {
  br.kill(); tunnel.kill();
}
