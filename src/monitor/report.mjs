// Human-readable report.md from a built profile: 24 x 7 grids (UTC hour x weekday).
import { DAY_NAMES } from "./profile.mjs";

function grid(title, values, fmt) {
  const head = `| UTC hour | ${DAY_NAMES.join(" | ")} |\n|---|${DAY_NAMES.map(() => "---:").join("|")}|`;
  const lines = [];
  for (let h = 0; h < 24; h++) {
    const cells = DAY_NAMES.map((_, d) => {
      const v = values[d * 24 + h];
      return v === null || v === undefined ? "." : fmt(v);
    });
    lines.push(`| ${String(h).padStart(2, "0")}:00 | ${cells.join(" | ")} |`);
  }
  return `### ${title}\n\n${head}\n${lines.join("\n")}\n`;
}

export function renderReport(profile, { models = [], fetchErrors = 0, generatedAt = new Date().toISOString() } = {}) {
  const { meta, stats, bins } = profile;
  const honest =
    meta.days_covered < 7
      ? `**Coverage is thin.** The data spans ${meta.days_covered} days over ${meta.distinct_utc_dates} UTC date(s), so only ` +
        `${meta.covered_bins} of 168 hour-of-week bins had any sample, and each covered bin rests on a single week at most. ` +
        `research/E §6 asks for 3 days minimum (three weekday peaks) and 7 days to include a weekend. ` +
        `Treat every bin below as one observation, not a pattern.`
      : `The data spans ${meta.days_covered} days; ${meta.covered_bins} of 168 bins have samples.`;
  const source =
    meta.source === "measured"
      ? `**Profile source: measured.** Formula: ${meta.formula}. Empty bins filled: ${meta.filled_bins}.`
      : `**Profile source: FALLBACK (not measured).** Reason: ${meta.reason}. The bins are 1 inside the officially ` +
        `published peak windows below and 0 elsewhere:\n\n${meta.windows.map((w) => `- ${w.source}${w.note ? ` (${w.note})` : ""}`).join("\n")}`;

  return `# Congestion monitor report

Generated ${generatedAt}. Track A of research/E §6: public OpenRouter endpoint stats and status.claude.com, polled every 5 minutes.
Observed from one client and one region.

- OpenRouter rows logged: ${meta.rows} (${models.length} models)
- Statuspage rows logged: ${meta.statuspage_rows}
- Failed fetches: ${fetchErrors}
- Time span: ${meta.first_ts ?? "n/a"} to ${meta.last_ts ?? "n/a"}
- Latency data available: ${meta.latency_available ? "yes" : "no (OpenRouter returns latency_last_30m = null to unauthenticated callers, so the index uses uptime only)"}

${honest}

${source}

Bins are hour-of-week in UTC (Monday = 0). "." = no samples.

${grid("Mean degraded uptime, % (100 - uptime_last_5m, averaged over endpoints)", stats.degraded_mean, (v) => (v * 100).toFixed(2))}
${grid("Mean latency_last_30m (API units)", stats.latency_mean, (v) => v.toFixed(0))}
${grid("Samples (endpoint rows) per bin", stats.samples.map((n) => n || null), (v) => String(v))}
${grid("Share of status.claude.com polls with an open incident", stats.incident_share, (v) => v.toFixed(2))}
${grid(`Congestion index used by the demo (${meta.source})`, bins, (v) => v.toFixed(2))}
Models: ${models.join(", ")}
`;
}
