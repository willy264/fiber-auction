// Track A sources (research/E §6): OpenRouter's public endpoints API and Statuspage summary.json.
// Both are unauthenticated. Parsers are pure so tests can run them on saved fixtures.

// Generic client name only: never put personal data in requests.
export const USER_AGENT = "fiber-agent-auction-monitor/0.1";

export async function fetchJson(url, { timeoutMs = 30_000 } = {}) {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

export const openRouterUrl = (slug) => `https://openrouter.ai/api/v1/models/${slug}/endpoints`;

const num = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

// latency/throughput are null for unauthenticated callers (seen 2026-12-13). If OpenRouter ever returns
// percentile objects instead of numbers, take p50 so the column stays numeric.
const metric = (v) => (v !== null && typeof v === "object" ? num(v.p50 ?? v.median ?? null) : num(v));

/**
 * One row per provider endpoint. Field names match the API except price_* (from pricing.prompt/completion,
 * USD per token). Uptimes are percentages 0–100, as the API returns them. status is the API's integer code
 * (0 = normal; negative values such as -2 appear on degraded endpoints).
 */
export function parseOpenRouterEndpoints(json, slug, tsUtc) {
  const eps = json?.data?.endpoints;
  if (!Array.isArray(eps)) throw new Error(`unexpected OpenRouter response for ${slug}`);
  return eps.map((e) => ({
    ts_utc: tsUtc,
    model_slug: slug,
    provider_name: e.provider_name ?? null,
    tag: e.tag ?? null,
    service_tier: e.service_tier ?? null,
    status: num(e.status),
    uptime_last_5m: num(e.uptime_last_5m),
    uptime_last_30m: num(e.uptime_last_30m),
    uptime_last_1d: num(e.uptime_last_1d),
    latency_last_30m: metric(e.latency_last_30m),
    throughput_last_30m: metric(e.throughput_last_30m),
    price_prompt: num(e.pricing?.prompt),
    price_completion: num(e.pricing?.completion),
  }));
}

const IMPACT_RANK = { none: 0, minor: 1, major: 2, critical: 3 };

/**
 * One row per (leaf) component. Group containers are skipped because their children are listed too.
 * open_incident_ids: comma-joined ids of unresolved incidents that name this component (null if none);
 * incident_impact: the worst impact among them.
 */
export function parseStatuspageSummary(json, provider, tsUtc) {
  if (!Array.isArray(json?.components)) throw new Error(`unexpected Statuspage response for ${provider}`);
  const open = (json.incidents ?? []).filter((i) => i.status !== "resolved" && i.status !== "postmortem");
  return json.components
    .filter((c) => !c.group)
    .map((c) => {
      const hits = open.filter((i) => (i.components ?? []).some((ic) => ic.id === c.id));
      const worst = hits.reduce((w, i) => ((IMPACT_RANK[i.impact] ?? 0) > (IMPACT_RANK[w] ?? -1) ? i.impact : w), null);
      return {
        ts_utc: tsUtc,
        provider,
        component: c.name,
        component_status: c.status ?? null,
        open_incident_ids: hits.length ? hits.map((i) => i.id).join(",") : null,
        incident_impact: worst,
      };
    });
}
