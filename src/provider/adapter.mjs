// Provider adapter: a thin sidecar in front of an OpenAI-compatible model server (llama.cpp or vLLM).
// The market dispatches a request here only after the agent's payment is locked in a hold invoice.
//
//   POST /v1/serve      { request_id, model, messages, max_tokens }  ->  { content, usage, ttft_ms, total_ms }
//   GET  /health        upstream reachable?, in-flight count
//   POST /admin/fault   { mode: "none" | "crash" | "hang" | "empty" }   chaos switch for the demo and tests
//
// Requests must carry `authorization: Bearer <PROVIDER_TOKEN>` (shared with the market), so nobody else can use the
// provider's hardware for free.
import { createServer } from "node:http";

export function makeAdapter({ upstream, token, model, mock = null }) {
  let fault = "none";
  let inflight = 0;

  async function serve({ messages, max_tokens }) {
    if (fault === "crash") throw new Error("provider crashed (fault switch)");
    if (fault === "hang") await new Promise(() => {}); // never answers: the market's timeout must cancel
    if (fault === "empty") return { content: "", usage: { completion_tokens: 0 }, ttft_ms: 0, total_ms: 0 };
    const t0 = performance.now();
    if (mock) {
      // Test-only stand-in model: deterministic text after a short delay.
      await new Promise((r) => setTimeout(r, mock.delayMs ?? 20));
      const content = `mock answer: ${String(messages.at(-1)?.content ?? "").slice(0, 40)}`;
      return { content, usage: { completion_tokens: Math.min(max_tokens, 8) }, ttft_ms: mock.delayMs ?? 20, total_ms: performance.now() - t0 };
    }
    // Stream so we can measure time to first token, the number priority is supposed to improve.
    const res = await fetch(`${upstream}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model, messages, max_tokens, stream: true, stream_options: { include_usage: true } }),
    });
    if (!res.ok) throw new Error(`upstream ${res.status}: ${(await res.text()).slice(0, 200)}`);
    let content = "", ttft = null, usage = null, buf = "";
    const decoder = new TextDecoder();
    for await (const chunk of res.body) {
      buf += decoder.decode(chunk, { stream: true });
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") continue;
        let j;
        try { j = JSON.parse(data); } catch { continue; }
        const delta = j.choices?.[0]?.delta?.content;
        if (delta) {
          if (ttft == null) ttft = performance.now() - t0;
          content += delta;
        }
        if (j.usage) usage = j.usage;
      }
    }
    return { content, usage: usage ?? { completion_tokens: null }, ttft_ms: ttft == null ? null : Math.round(ttft), total_ms: Math.round(performance.now() - t0) };
  }

  async function health() {
    if (mock) return { ok: true, inflight, fault, upstream: "mock" };
    try {
      const r = await fetch(`${upstream}/health`, { signal: AbortSignal.timeout(2000) });
      return { ok: r.ok, inflight, fault, upstream };
    } catch (e) {
      return { ok: false, inflight, fault, upstream, error: e.message };
    }
  }

  const server = createServer(async (req, res) => {
    const send = (code, body) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    try {
      if (req.method === "GET" && req.url === "/health") return send(200, await health());
      if (req.headers.authorization !== `Bearer ${token}`) return send(401, { error: "unauthorized" });
      const body = await readJson(req);
      if (req.method === "POST" && req.url === "/admin/fault") {
        if (!["none", "crash", "hang", "empty"].includes(body.mode)) return send(400, { error: "bad mode" });
        fault = body.mode;
        return send(200, { fault });
      }
      if (req.method === "POST" && req.url === "/v1/serve") {
        inflight++;
        try {
          return send(200, await serve(body));
        } finally {
          inflight--;
        }
      }
      send(404, { error: "not found" });
    } catch (e) {
      send(502, { error: e.message });
    }
  });

  return { server, serve, setFault: (m) => (fault = m), health };
}

export async function readJson(req, limit = 1_000_000) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Object.assign(new Error("body too large"), { status: 413 });
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw Object.assign(new Error("invalid JSON"), { status: 400 });
  }
}

/** The market's side: call a provider adapter over HTTP. */
export function adapterClient({ url, token }) {
  return {
    async serve(r) {
      const res = await fetch(`${url}/v1/serve`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ request_id: r.id, model: r.model, messages: r.messages, max_tokens: r.max_tokens }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `adapter HTTP ${res.status}`);
      return body;
    },
    async fault(mode) {
      const res = await fetch(`${url}/admin/fault`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ mode }),
      });
      return res.json();
    },
    health: () => fetch(`${url}/health`).then((r) => r.json()).catch((e) => ({ ok: false, error: e.message })),
  };
}
