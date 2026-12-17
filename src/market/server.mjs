// The market's HTTP API (and the dashboard's static files).
//
// Agents
//   POST   /v1/requests                 submit {agent, model, messages, max_tokens, bid, max_total, deadline_ms};
//                                        the reply carries `key`, the agent's secret for this request
//   GET    /v1/requests/:id?since=v&wait=ms   long-poll a request. With header x-request-key: the invoice (state
//                                        Invoiced) and the answer (Settled). Without it: the public view only
//   POST   /v1/requests/:id/bid         raise a queued bid {bid}       (needs x-request-key)
//   DELETE /v1/requests/:id             withdraw a queued request      (needs x-request-key)
// Public (anyone can audit)
//   GET    /v1/market                   queues, providers, reputation, config
//   GET    /v1/requests?recent=40       newest requests, public view (no answers, no invoices)
//   GET    /v1/rounds?limit=            recent rounds with every bid
//   GET    /v1/log?from=&to=            signed, hash-chained log entries + the market's public key
//   GET    /v1/anchors                  CKB anchors of the log
//   GET    /v1/proof/:id                live Fiber state of a request, read from the nodes themselves
//   GET    /v1/events                   server-sent events: request changes and rounds
// Admin (bearer admin token; demo controls)
//   POST   /v1/admin/fault              {provider, mode}  flip a provider's fault switch
//   POST   /v1/admin/pause              {provider, paused}
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname, normalize } from "node:path";
import { readJson } from "../provider/adapter.mjs";
import { publicView } from "./engine.mjs";

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json" };
const json = (v) => JSON.stringify(v, (k, x) => (typeof x === "bigint" ? x.toString() : x));

export function makeServer({ engine, log, anchors = null, proof = null, admin = null, staticDir = null, adminToken = null }) {
  const sse = new Set();
  const broadcast = (type, data) => {
    const msg = `event: ${type}\ndata: ${json(data)}\n\n`;
    for (const res of sse) res.write(msg);
  };
  engine.events.on("request", (v, event) => broadcast("request", { ...v, event, messages: undefined }));
  engine.events.on("round", (r) => broadcast("round", r));
  if (anchors?.events) anchors.events.on("anchor", (a) => broadcast("anchor", a));
  setInterval(() => { for (const res of sse) res.write(": ping\n\n"); }, 15_000).unref();

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    const send = (code, body) => {
      res.writeHead(code, { "content-type": "application/json", "access-control-allow-origin": "*" });
      res.end(json(body));
    };
    try {
      const p = url.pathname;
      let m;
      if (req.method === "OPTIONS") {
        res.writeHead(204, { "access-control-allow-origin": "*", "access-control-allow-methods": "GET,POST,DELETE", "access-control-allow-headers": "content-type,authorization,x-request-key" });
        return res.end();
      }
      if (req.method === "POST" && p === "/v1/requests") return send(201, engine.submit(await readJson(req)));
      // The agent proves it owns a request with the key it got on submit (header x-request-key); admin sees all.
      const isAdmin = !!adminToken && req.headers.authorization === `Bearer ${adminToken}`;
      const owner = (id) => isAdmin || engine.owns(id, req.headers["x-request-key"]);
      if (req.method === "GET" && p === "/v1/requests") return send(200, { requests: engine.recent(Math.min(Number(url.searchParams.get("recent") ?? 40), 200)) });
      if ((m = p.match(/^\/v1\/requests\/(r_[0-9a-f]{16})$/))) {
        if (req.method === "GET") {
          const since = Number(url.searchParams.get("since") ?? -1);
          const wait = Math.min(Number(url.searchParams.get("wait") ?? 0), 30_000);
          const v = wait > 0 ? await engine.waitChange(m[1], since, wait) : engine.get(m[1]);
          if (!v) return send(404, { error: "not found" });
          return send(200, owner(m[1]) ? v : publicView(v));
        }
        if (req.method === "DELETE") return owner(m[1]) ? send(200, engine.withdraw(m[1])) : send(403, { error: "x-request-key required" });
      }
      if ((m = p.match(/^\/v1\/requests\/(r_[0-9a-f]{16})\/bid$/)) && req.method === "POST") {
        if (!owner(m[1])) return send(403, { error: "x-request-key required" });
        return send(200, engine.raise(m[1], (await readJson(req)).bid));
      }
      if (req.method === "GET" && p === "/v1/market") return send(200, { ...engine.snapshot(), log_tip: log.tip(), log_public_key: log.publicKeyHex });
      if (req.method === "GET" && p === "/v1/rounds") return send(200, { rounds: engine.recentRounds(Math.min(Number(url.searchParams.get("limit") ?? 50), 500)) });
      if (req.method === "GET" && p === "/v1/log") {
        const tip = log.tip().seq;
        const to = Math.min(Number(url.searchParams.get("to") ?? tip), tip);
        const from = Math.max(1, Number(url.searchParams.get("from") ?? Math.max(1, to - 199)));
        if (to - from > 5000) return send(400, { error: "range too large (max 5000)" });
        return send(200, { publicKeyHex: log.publicKeyHex, entries: log.range(from, to) });
      }
      if (req.method === "GET" && p === "/v1/anchors") return send(200, anchors ? await anchors.list() : { anchors: [], note: "anchoring disabled" });
      if (req.method === "GET" && (m = p.match(/^\/v1\/proof\/(r_[0-9a-f]{16})$/))) {
        if (!proof) return send(404, { error: "proof view disabled" });
        const v = engine.get(m[1]);
        return v ? send(200, await proof(v)) : send(404, { error: "not found" });
      }
      if (req.method === "GET" && p === "/v1/events") {
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive", "access-control-allow-origin": "*" });
        res.write(`event: hello\ndata: ${json({ round: engine.snapshot().round })}\n\n`);
        sse.add(res);
        req.on("close", () => sse.delete(res));
        return;
      }
      if (p.startsWith("/v1/admin/")) {
        if (!adminToken || req.headers.authorization !== `Bearer ${adminToken}`) return send(401, { error: "admin token required" });
        const body = await readJson(req);
        if (p === "/v1/admin/fault" && admin?.fault) return send(200, await admin.fault(body.provider, body.mode));
        if (p === "/v1/admin/anchor" && anchors) return send(200, (await anchors.anchorNow()) ?? { note: "nothing new to anchor, or an anchor is already being written" });
        if (p === "/v1/admin/pause") {
          const prov = engine.providers.find((x) => x.id === body.provider);
          if (!prov) return send(404, { error: "no such provider" });
          prov.paused = !!body.paused;
          return send(200, { provider: prov.id, paused: prov.paused });
        }
        return send(404, { error: "no such admin action" });
      }
      if (req.method === "GET" && staticDir) {
        const rel = normalize(p === "/" ? "/index.html" : p).replace(/^([/\\])+/, "");
        if (rel.includes("..")) return send(400, { error: "bad path" });
        try {
          const body = await readFile(join(staticDir, rel));
          res.writeHead(200, { "content-type": MIME[extname(rel)] ?? "application/octet-stream" });
          return res.end(body);
        } catch {}
      }
      send(404, { error: "not found" });
    } catch (e) {
      send(e.status ?? 500, { error: e.message });
    }
  });
  return server;
}
