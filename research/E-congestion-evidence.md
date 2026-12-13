# E: Is AI inference capacity congested at peak times?

Research date: 13 Dec 2026. Every number below has a URL next to it. Each item is tagged:

- **[HARD]**: measured telemetry, official provider documentation, or official pricing.
- **[OWN]**: our own count from public APIs, done for this report. The method is described so anyone can reproduce it.
- **[SOFT]**: forum or GitHub reports, single-user anecdotes, or numbers from a secondary source.
- **[UNVERIFIED]**: a figure we saw quoted but could not confirm at the original source.

---

## 0. Bottom line for the critic

The critic says congestion is staged. Three kinds of evidence say it is real:

1. **Requests fail in production, mostly because of capacity.** Datadog's telemetry from thousands of organisations found that about 5% of LLM calls failed in Feb 2026, and about 60% of those failures were rate limits. Gateway data from Requesty shows some provider/month pairs with 2–16% of attempts rejected with a 429.
2. **The congestion follows the clock.** Anthropic officially throttles subscribers harder on weekdays from 05:00 to 11:00 PT. DeepSeek officially charges **2x** during two weekday UTC windows. Academic incident data and our own count of status-page incidents both show failures clustering in weekday working hours.
3. **Providers already sell priority, at a premium of 75% to 6x.** OpenAI Fast mode costs about 2x Standard. Gemini Priority costs 75–100% more than Standard. Claude fast mode was launched at 6x. In the other direction, batch and flex tiers give 30–50% discounts for accepting delay. Google's documentation says outright that under high demand, lower-priority traffic is throttled first.

What the evidence does *not* show is that congestion is constant. Median provider error rates in a calm month are low: 0.07% 5xx and 0.22% 429 in Nov 2026. Congestion arrives in bursts, at peak hours, after model launches, and during incidents. That is the argument to make: a priority auction is worth most when bursts happen, and bursts happen every week.

---

## 1. Overload and rate-limit error rates

### 1.1 Cross-provider production telemetry

| Source | Finding | Tag |
|---|---|---|
| Datadog *State of AI Engineering 2026*, published 21 Apr 2026, based on LLM Observability telemetry from "thousands of organizations" | In **Feb 2026, 5% of all LLM call spans returned an error, and 60% of those were rate-limit errors.** In Mar 2026 the error rate was 2%, and almost a third of the errors were rate limits, about **8.4 million rate-limit errors in that month**. Datadog labelled 429 as "rate limit" and 50x as transient server errors. Caveat: the sample leans toward heavy infrastructure users. https://datadoghq.com/state-of-ai-engineering/ ; press release: https://www.datadoghq.com/newsroom/press-releases/datadog-state-of-ai-engineering-report-2026/ | HARD |
| Requesty gateway, *Provider error rates*, monthly, CC BY 4.0. Counts are per attempt: a failed attempt still counts if the gateway later fell back successfully. | **July 2026:** Vertex (Gemini) 3.61% provider errors, 2.61% of them 429, on 22% of traffic. Anthropic 1.12% errors, all 5xx, on 17.7% of traffic. OpenAI 0.88%, nearly all 5xx. Fireworks 8.12%. https://www.requesty.ai/data/provider-error-rates/2026-07 | HARD (no sample size published) |
| Requesty, May 2026 | OpenAI 1.88% errors, 1.41% of them 429, on 31% of traffic. Azure 2.63% 429. Vertex (Gemini) 1.29% 429. **4 of 11 major providers returned 429 on more than 1% of requests.** https://www.requesty.ai/data/provider-error-rates/2026-05 | HARD |
| Requesty, Nov 2026 | Novita 15.55% 429, DeepInfra 7.41%, Azure 4.18%, Melious 2.40%. **Median provider: 0.07% 5xx and 0.22% 429.** That is a calm month for the large labs: Anthropic 0.69%, OpenAI 0.70%. https://www.requesty.ai/data/provider-error-rates/2026-11 | HARD |

Requesty itself warns that its 429 rates partly reflect how much quota each API key holds, not only global congestion (same pages). Its 5xx figures are the cleaner congestion signal. Anthropic's 529 errors appear inside 5xx.

### 1.2 What the error codes mean, in the providers' own words

These definitions matter because they let a 429 or 529 count as evidence of *shared* congestion rather than one user going over quota.

- **Anthropic 529 `overloaded_error`:** "A 529 error can occur when the API experiences high traffic across all users." https://platform.claude.com/docs/en/api/errors **[HARD]**
- **Anthropic on its Priority Tier:** "The API prioritizes requests in this tier over all other requests. This prioritization helps minimize 'server overloaded' errors, even during peak times." https://platform.claude.com/docs/en/api/service-tiers **[HARD]** This is an official admission that overloads happen at peak times and that priority is the fix.
- **Google Vertex dynamic shared quota:** "If you receive a 429 error, it doesn't indicate that you've hit a fixed quota. It indicates temporary high contention for a specific shared resource." Also: "During periods of high demand across Gemini, excess burst traffic is throttled before traffic within tier thresholds." https://docs.cloud.google.com/vertex-ai/generative-ai/docs/dynamic-shared-quota **[HARD]** Google is describing a priority queue keyed on spend tier.

### 1.3 Status-page incident frequency

| Source | Finding | Tag |
|---|---|---|
| Our pull of `status.claude.com/api/v2/incidents.json`, the latest 50 incidents | **50 incidents between 1 Sep and 11 Dec 2026, about 101 days, so roughly one every two days.** 34 of the 50 are titled "Elevated errors…". By impact: 31 major, 2 critical, 13 minor, 4 none. Median duration 73 minutes. https://status.claude.com/api/v2/incidents.json | OWN (from official data) |
| IsDown, December 2025 report | Anthropic: 20 incidents (7 major), about 184.5 incident-hours. OpenAI: 22 incidents (1 major), about 182.7 h. DeepSeek: 4. Gemini: 0 official incidents. IsDown warns that each provider reports differently. https://isdown.app/blog/llm-providers-status-report-december-2025 | HARD (self-reported by providers) |
| Notebookcheck, 4 Sep 2026, rolling 90-day status-page figures | claude.ai 99.4% (about 13 h down), Claude API 99.5%, ChatGPT 99.64% (about 8 h), OpenAI API 99.94%. OpenAI's history page listed **36 incidents in July 2026** and 19 in August. During the 3 Sep 2026 outage, Downdetector peaked above 35,000 ChatGPT reports. https://www.notebookcheck.net/ChatGPT-and-Claude-downtime-8-and-13-hours-in-the-past-90-days.1388355.0.html | HARD / SOFT (Downdetector) |
| Chu et al., arXiv 2501.12469 (2025), an empirical study of LLM service incidents | 537 incidents across 8 services from OpenAI, Anthropic and Character.AI, up to Aug 2024. Mean time between failures: **Anthropic API 5.22 days, OpenAI API 5.64 days.** Mean time to repair: 2.81 h and 2.56 h. 35% of Anthropic incidents recur within one day of the previous one. https://arxiv.org/html/2501.12469v1 | HARD (older data; the paper has some internal table inconsistencies, so cite the means with care) |
| AIWatch via DevOps.com, Apr 2026 | "Claude API 96.46% official uptime, 40 incidents; OpenAI API 97.44%". We could not open the article (HTTP 403). https://devops.com/llm-api-outages-an-sre-playbook-for-ai-provider-downtime | UNVERIFIED |

Caveat: an incident is not the same thing as congestion. Some incidents are bugs or billing problems. Anthropic lists Opus, Sonnet and Haiku as separate components, so one event can be counted more than once.

### 1.4 Developer pain signals

These are confirmed counts, but they measure complaints, not error rates.

- **[OWN] GitHub, `anthropics/claude-code`:** **278 issues mention "529 overloaded"**, with 665 reactions and 1,553 comments between them. The top issue is #3572, "Repeated 529 Status Codes", opened 15 Jul 2025, with **139 reactions and 274 comments**. New issues cluster in bursts: **Jul 2025 (51), Mar 2026 (52), Jul 2026 (50).** The Mar 2026 burst coincides with the peak-hour limits in section 2. Query: https://api.github.com/search/issues?q=repo:anthropics/claude-code+529+overloaded+in:title,body+type:issue ; top issue: https://github.com/anthropics/claude-code/issues/3572
- **[OWN] GitHub, `google-gemini/gemini-cli`:** **287 issues mention 429.** The top two are #24937, "Tracking: 429 / Capacity Issues" (opened by a maintainer on 8 Apr 2026, 95 reactions, 131 comments, about 13 duplicates merged in), and #1502, "gemini-2.5-pro … 429 Too Many Requests" (94 reactions, 127 comments). https://github.com/google-gemini/gemini-cli/issues/24937 ; https://github.com/google-gemini/gemini-cli/issues/1502
- **[SOFT] Vertex AI forum, 3 Jul 2025:** a user reported "10–15% 429 errors (RESOURCE EXHAUSTED) over 24-hour periods … spikes up to 45% during peak demand" on Gemini 2.0 Flash. A community reply attributed this to the dynamic shared quota pool being exhausted. One user, no stated sample size. https://discuss.google.dev/t/high-429-error-rates-with-gemini-2-0-flash-on-vertex-ai/193339
- **[SOFT] Gemini API forum, Aug 2026:** one user with roughly 5–7k calls/day at flat volume saw daily failures on gemini-3.6-flash rise **from 0.2% to 5.9%** between 30 Jul and 6 Aug. Google staff "escalated". Some of these 429s were later linked to file-URL inputs, so not all of them are congestion. https://discuss.ai.google.dev/t/429-resource-exhausted-at-0-03-of-quota-reproducible-across-projects-tiers-and-endpoints/177317.md
- **[HARD] DeepSeek, Feb 2025:** DeepSeek suspended API top-ups for about 3 weeks because of server capacity limits (Bloomberg https://www.bloomberg.com/news/articles/2025-02-06/deepseek-limits-access-to-ai-model-as-demand-strains-capacity ; TechCrunch https://techcrunch.com/2025/02/25/deepseek-reopens-access-to-its-api-after-three-week-pause/). TechCrunch also noted that daytime capacity would stay strained after access reopened. In Requesty's 2026 data, DeepSeek's error rate is now the lowest of the major providers (0.04–0.21%), so this episode is historical.

### 1.5 Claims we looked for and did not find

- No provider publishes a percentage of requests that got 529 or 429. Status pages report incidents, not rates.
- OpenRouter's uptime pages and endpoints API give uptime per provider, but OpenRouter publishes no history and no definition of what counts toward uptime (https://openrouter.ai/docs/features/uptime-optimization). That gap is why section 6 exists.
- Several blog figures are not real measurements: "1–5% of LLM calls fail", "529 rate jumped from <1% to >20%", "peaks Tue–Thu 10–2 PST". They are illustrations or anecdotes, for example https://dev.to/kevinzy189/claude-status-why-your-claude-api-keeps-returning-529-overloadederror-a-production-debugging-61i. **Do not cite them.**

---

## 2. Time-of-day patterns

| Evidence | Detail | Tag |
|---|---|---|
| **Anthropic peak-hour throttling (25–26 Mar 2026)** | "To manage growing demand for Claude we're adjusting our five hour session limits for free/Pro/Max subs during peak hours." Peak is **weekdays 05:00–11:00 PT (13:00–19:00 GMT)**. "~7 percent of users will hit session limits they wouldn't have before." Weekly totals were unchanged, and off-peak capacity was increased to compensate. https://tollbit.theregister.com/2026/03/26/anthropic_tweaks_usage_limits (The Register). Schedule mirrored at https://pforret.github.io/PeakClaude/about | HARD (official statement by an Anthropic staff member). We could not confirm whether it still applies in Dec 2026. |
| **DeepSeek peak pricing, current official rate card** | "Peak hours are 01:00–04:00 and 06:00–10:00 UTC, Monday through Friday… Off-peak rates are half of the peak rates." Example: deepseek-v4-pro output costs **$3.96/M at peak and $1.98/M off-peak.** https://api-docs.deepseek.com/quick_start/pricing ; coverage: https://www.dqindia.com/news/deepseek-api-pricing-weekend-v4-pro-cost-12425332 (24 Aug 2026). The 2025 version was 50–75% off during 16:30–00:30 UTC: https://www.bloomberg.com/news/articles/2025-02-26/deepseek-slashes-off-peak-prices-to-balance-out-ai-demand | HARD. **This is official time-of-day surge pricing for inference.** |
| Chu et al., arXiv 2501.12469 | "OpenAI and Anthropic's services failures exhibit periodic patterns that more frequent on weekdays than on weekends." Failures peak at about **08:00–16:00 PDT** and fall at night. https://arxiv.org/html/2501.12469v1 | HARD (data to Aug 2024; the hourly counts are only in a figure) |
| **[OWN] Our timing analysis of status.claude.com incidents, Sep–Dec 2026, n=50** | **27 of 50 (54%) incidents started on weekdays between 05:00 and 17:00 Pacific**, a window that covers only 35.7% of the week's hours. Rough binomial z ≈ 2.7. Only 7 of 50 (14%) fell on weekends, against 28.6% of hours. By weekday, Mon–Sun: 5, 12, 12, 8, 6, 4, 3. Source data: https://status.claude.com/api/v2/incidents.json | OWN. Small sample, and confounded: deployments also happen in working hours. |
| [OWN] Weekdays on which claude-code 529 issues were opened (n=278) | Mon 31, **Tue 62, Wed 62**, Thu 45, Fri 39, **Sat 13**, Sun 26. Same API query as in 1.4. | OWN / SOFT. Confounded by when developers work. |
| Hour-of-day latency | We found **no rigorous published study** of LLM latency by hour. One blog reports a 2x slower response at 9pm than at 9am, a single anecdote: https://www.skcript.com/blog/why-we-built-an-llm-latency-benchmark | SOFT. **This is the gap to fill ourselves (section 6).** |

---

## 3. Providers already price congestion and priority

| Provider / mechanism | Price | Source | Tag |
|---|---|---|---|
| OpenAI **Fast mode** (formerly "Priority processing", renamed 30 Jul 2026) | "Fast mode charges a per-token premium over Standard." For GPT-5.6 Sol, "Fast mode costs **twice** the corresponding Standard rate": $10/M input and $60/M output for short context. Up to 2.5x faster. If traffic ramps too quickly, requests are downgraded to standard. | https://developers.openai.com/api/docs/guides/priority-processing | HARD |
| OpenAI **Flex** / background mode | Flex is billed at Batch rates and "may return a 429 Resource Unavailable… You will not be charged." Background mode: a **2-hour completion window costs 30% less than Standard, and an 8-hour window costs 40% less.** Flex is being wound down. | https://developers.openai.com/docs/guides/flex-processing ; launch at 50% off: https://techcrunch.com/2025/04/17/openai-launches-flex-processing-for-cheaper-slower-ai-tasks/ | HARD |
| OpenAI spend-based tiers | Tiers are Build ($5 paid in), Launch ($100), Grow ($500). TPM goes from 1M to 40M on the main model families. Limits grow with spend. | https://developers.openai.com/api/docs/guides/rate-limits | HARD |
| Google Gemini **Priority inference** (2 Apr 2026) | "**75–100% more** than the standard API". Labelled "Non-sheddable"; Flex is labelled "Best-effort (Sheddable)". Priority keeps reliability "even during peak load". When priority capacity is full, overflow is downgraded to Standard instead of failing with 429/503. Default priority quota is 0.3x the standard rate limit. | https://aistudio.google.com/docs/priority-inference ; https://blog.google/innovation-and-ai/technology/developers-tools/introducing-flex-and-priority-inference/ | HARD |
| Google Gemini **Flex** and Batch | Flex costs 50% of Standard. Batch costs 50% of Standard, with up to 24 h latency. | same as above | HARD |
| Google Vertex shared-quota tiers | Spend over 30 days sets your tier ($10 to over $50k). TPM thresholds run from 500k to 10M (Pro models). Traffic within your tier threshold is served ahead of burst traffic when demand is high. **Provisioned Throughput** is the reserved-capacity product. | https://docs.cloud.google.com/vertex-ai/generative-ai/docs/dynamic-shared-quota | HARD |
| Anthropic **Priority Tier** | A capacity commitment of 1, 3, 6 or 12 months, targeting 99.5% uptime. Status: **"no longer available for purchase"**. Anthropic now routes buyers to sales for guaranteed capacity. | https://platform.claude.com/docs/en/api/service-tiers | HARD |
| Anthropic **fast mode** (research preview) | Launched on Opus 4.6 at **6x standard ($30/$150 per M)**. Later $10/$50 on Opus 4.8 and Opus 5. | https://claude.com/changelog/fast-mode-opus-4-8 ; https://simonwillison.net/2026/feb/7/claude-fast-mode/ ; https://code.claude.com/docs/en/fast-mode | HARD |
| Anthropic Batch | 50% cheaper. "Most batches finishing in less than 1 hour". | https://platform.claude.com/docs/en/build-with-claude/batch-processing | HARD |
| DeepSeek peak pricing | Peak hours cost 2x (see section 2). | https://api-docs.deepseek.com/quick_start/pricing | HARD |

**Reading.** Every major lab sells some combination of "pay more to skip the queue", "pay less to wait", and "your limits rise with spend". The prices vary widely. A priority premium ranges from +75% to 6x, a delay discount from 30% to 75%, and limits step up with spend. All of these are **fixed list prices on a single provider**. None is discovered by an auction, and none moves with real-time load. DeepSeek's schedule is the closest to dynamic, and it is only a fixed clock. Two other signals point the same way. Anthropic stopped selling Priority Tier commitments, and OpenAI is winding down Flex. Long-term reserved priority appears to be giving way to per-request priority pricing, which is the shape our market uses.

---

## 4. GPU supply side

| Metric | Figure | Source | Tag |
|---|---|---|---|
| SemiAnalysis H100 spot-contract composite index | Fell from **$6.62/GPU-h (2H 2023)** to about $2.80 by mid-2025, then stayed flat at **$2.79–$2.90 from Jul 2025 to Mar 2026**. The contract 25th–75th percentile band rose from $1.50–2.05 (Jan 2026) to $2.10–2.70 (Apr 2026), and some H100 rows were marked "Sold Out" for Feb–Apr 2026. Published on Bloomberg as SAH100SC. | https://gpu-index.semianalysis.com/ | HARD (column labels unclear in the extract) |
| Silicon Data H100 neocloud index (SDH100RT) | Apr–May 2026: $2.47–$2.76, up 12.7% over the three months to early June. The hyperscaler H100 tier is about **$7.40–7.55**, roughly 3x the neocloud price. | https://www.silicondata.com/blog/h100-index-may-2026-two-tiers-two-regimes | HARD |
| Silicon Data, later readings | We saw "$2.00 (Dec 2025) → $2.88 (Oct 2026), +44%" and "$3.19 on 8 Dec 2026" quoted in secondary sources. | https://www.silicondata.com/products/silicon-index?gpu=h100 | UNVERIFIED (trackers disagree) |
| Vast.ai marketplace prices (16 Nov 2026) | H100 SXM from $1.73/h, median $1.93/h. **RTX 4090 from $0.27/h, median $0.50/h.** | https://markaicode.com/pricing/vast-ai-pricing/ (read from vast.ai/pricing) | SOFT/HARD |
| Vast.ai supply | "17,000 GPUs from 1,300 independent providers", self-reported. Other sources say 350 hosts (2024) and more than 20k GPUs (2026), so the count is inconsistent. | https://www.streetinsider.com/Press+Releases/Vast.ai+Launches+Serverless+Orchestration+Layer+for+Global+GPU+Cloud/25722391.html | SOFT (vendor claim) |
| **Idle capacity: Cast AI 2026 Kubernetes report** | Across **23,000 clusters** on AWS, GCP and Azure, average **GPU utilisation was 5%**, and teams provisioned about 20x more GPU than they used. | https://itbrief.news/story/cast-ai-report-finds-5-gpu-use-in-kubernetes-clusters (22 Apr 2026) | HARD (vendor telemetry; methodology only briefly described) |
| Idle capacity: VentureBeat VB Pulse survey | 81% of 68 production AI enterprises reported GPU utilisation of 50% or less. | https://venturebeat.com/infrastructure/ai-bubble-update-79-of-companies-say-their-gpus-sit-idle-at-least-half-the-time-yet-most-plan-new-ai-platforms | SOFT (n=68) |

**Reading.** Capacity is tight and wasted at the same time. Rental prices stopped falling in mid-2025 and some contract bands rose in 2026. Front-door APIs throttle at peak. Yet enterprise GPUs run at single-digit utilisation, and marketplaces list consumer cards for about $0.30–0.50/h. That gap is what a market fixes: idle independent capacity has no channel to sell into peak demand. **Caveat:** we found no public figure for the idle share of Vast.ai or RunPod listings. Do not claim "X% of marketplace GPUs are idle."

---

## 5. Agent workloads

| Evidence | Detail | Tag |
|---|---|---|
| Agents now dominate token volume | OpenRouter *State of AI 2026*, released 8 Dec 2026: agentic tokens overtook human tokens in the week of 2 Feb 2026. **Agentic keys sent 79% of tokens in Nov 2026, up from 19% in Dec 2025.** Agentic generations are 24x longer than human ones. Tokens grew 2,365% year on year. | https://openrouter.ai/state-of-ai/2026/llms.txt ; https://openrouter.ai/data/newsletter/state-of-ai-2026 | HARD (the 79% figure is from the newsletter and search summaries; the 24x and 2,365% figures are from the report index) |
| Agents caused Anthropic's capacity rationing | 28 Jul 2025: Anthropic added weekly limits because some users run Claude Code "continuously in the background, 24/7", affecting "less than 5% of subscribers". The status page showed at least 7 Claude Code outages in the preceding month. | https://techcrunch.com/2025/07/28/anthropic-unveils-new-rate-limits-to-curb-claude-code-power-users/ | HARD |
| Agent harnesses retry by default | Anthropic SDKs retry 5xx twice. **Claude Code retries up to 10 times.** One Max user saw retries continue for more than 8 minutes. | https://openrouter.ai/blog/tutorials/claude-529-overloaded (28 Oct 2026) | HARD (docs) / SOFT (the 8-minute case) |
| Agent framework adoption | Agent framework use roughly doubled, from about 9% to about 18% of organisations, between early 2025 and early 2026. Tokens per request doubled for the median customer and **quadrupled at p90**. | https://datadoghq.com/state-of-ai-engineering/ | HARD |
| **Counter-evidence** | Datadog found **59% of agentic application requests made only one service call**, and only 18% made three or more. Most agent traffic is not yet the long multi-call loops we picture. | same | HARD |
| Retry storms | "Capping concurrent calls … dropped our 429 rate from 12% to 1%". A single anecdote. | https://dev.to/p0rt/your-ai-agent-isnt-failing-because-it-hallucinates-its-failing-because-of-rate-limits-2d60 | SOFT |

**Reading.** Agents are now most of the token volume. They retry automatically, which turns one 529 into several more requests during an overload. Their usage was the direct cause of Anthropic's 2025 and 2026 rationing. We found no published dataset that compares 429 rates for agent traffic with human traffic, so do not claim one exists.

---

## 6. Measurement plan: collect our own congestion data (designed, not run)

**Goal:** an hour-of-week curve of error rate and latency for 5–10 popular inference endpoints over 3–7 days. The data will also serve as the **replay profile for the demo**: the auction is driven by measured load instead of invented load, which answers "a demo has none".

### Track A: passive, $0, the main dataset

Poll public, unauthenticated JSON endpoints. These reflect *all* traffic through the service, not just ours, so the statistics are far stronger than a probe of our own.

1. **OpenRouter endpoints API.** `GET https://openrouter.ai/api/v1/models/{author}/{slug}/endpoints`. No key is needed; we checked the schema once on 13 Dec 2026. Each provider endpoint returns `status`, `uptime_last_5m`, `uptime_last_30m`, `uptime_last_1d`, `latency_last_30m`, `throughput_last_30m`, `service_tier` and `pricing`.
   - Models: about 10 high-traffic ones (Claude Sonnet/Opus current, GPT current, Gemini Flash/Pro, DeepSeek V4/flash, Llama/Qwen open-weights). That covers about 50 provider endpoints.
   - Cadence: every 5 minutes, because `uptime_last_5m` is the finest field. That is 10 GETs per poll, about 2,900/day, about 20k a week. This is trivial load, but keep it at 5 minutes or slower.
2. **Statuspage APIs.** `GET https://status.claude.com/api/v2/summary.json` and `/incidents.json` every 5 minutes. Do the same for any other provider whose status page is Statuspage-hosted (check each first). OpenAI's status page is not Statuspage, so scrape its incident history at most hourly.

**Log one row per (poll, endpoint):**
`ts_utc, model_slug, provider_name, tag, service_tier, status, uptime_last_5m, uptime_last_30m, uptime_last_1d, latency_last_30m, throughput_last_30m, price_prompt, price_completion`.
For status pages, log `ts_utc, provider, component, component_status, open_incident_ids, incident_impact`.

**Cost:** $0, on a laptop or free-tier VM with a cron job or GitHub Actions schedule (Actions may fire late; a VM is more reliable).

### Track B: active probes, about $2–10 for 7 days, ground truth for our own experience

Send tiny real requests: a fixed prompt of about 20 tokens, `max_tokens=1`, streaming on, so time-to-first-token (TTFT) is measured.

- **Targets, 6–8:** Anthropic direct (Haiku plus current Sonnet), OpenAI direct (cheapest current model), Gemini API (Flash), DeepSeek direct, and 2–3 OpenRouter-pinned providers using `provider: {order:[X], allow_fallbacks:false}` so the result is not hidden by fallback.
- **Cadence:** one request per target every 5 minutes, about 2,016 per target per week. Never more than 1 request per minute per endpoint.
- **Cost:** about 30 input tokens and 1 output token per call. Even at Opus-class prices ($5/$25 per M) that is about $0.0002 per call, about $0.40 per target per week. Cheap models cost about 10x less. **Total under $5; set a hard $10 spend cap on each key.**
- **Log one row per request:** `ts_utc, target, model, http_status, error_type` (e.g. `overloaded_error`, `rate_limit_error`, `RESOURCE_EXHAUSTED`), `error_message_prefix` (first 120 characters, no prompt content), OpenRouter `error.metadata.provider_code`, `ttft_ms`, `total_ms`, `retry_after`, rate-limit headers (`anthropic-ratelimit-*`, `x-ratelimit-*`), returned `service_tier` / `x-gemini-service-tier`, `request_id`, and `client_region`.
- **Do not retry on failure.** Log the error and wait for the next slot. This avoids adding load and keeps every sample independent.
- **Separating congestion from our own quota:** treat **Anthropic 529, Gemini 429 under dynamic shared quota, and 5xx** as shared-congestion signals; the provider documents quoted in 1.2 define them that way. Treat other 429s as possibly our own quota and report them separately. Run on a paid key at the lowest tier, and say in the write-up that this is what a small agent would experience.

### Free-tier variant (optional; weaker evidence)

OpenRouter `:free` models allow 20 requests per minute and **50/day, or 1,000/day after $10 of credits** (https://openrouter.ai/docs/api-reference/limits.md). Probing 3 free models every 5 minutes uses 864 requests a day, which fits only in the $10-credit tier. **Caveat:** free-tier 429s mostly reflect OpenRouter's own free-tier limits, not provider congestion. Use the `provider_code` field to tell them apart, or skip this variant.

### Analysis

- Group the data into 168 hour-of-week bins, in UTC, and also in PT because that is when Anthropic's peak runs.
- Report the error rate with Wilson 95% confidence intervals, and TTFT p50 and p95, for each bin and each target. Compare weekday 13:00–19:00 UTC against nights and weekends.
- **Be honest about statistical power.** At a base rate of about 0.5–1%, 2,016 probes per target yield only about 10–20 errors, which is not enough for hour-level error claims from Track B alone. **Latency (TTFT p95) is the main signal from Track B**, because every request produces a value. Error-rate claims should come mainly from Track A, which reflects all OpenRouter traffic.
- Record any official incident that falls inside the window and show results both with and without incident periods. If the curve is flat, publish that too.

### Ethics and terms of service

- Probing your own paid key at a low rate is ordinary monitoring. Statuspage JSON and OpenRouter's public model APIs exist for programmatic use. Keep to one call per 5 minutes per resource, set a descriptive User-Agent with no personal data, and never rotate keys or IPs to get around limits.
- Do not store or publish model outputs; they are not needed. Publish only aggregate rates.
- Read each provider's terms before publishing comparisons: OpenAI's Services Agreement, Anthropic's Commercial Terms, Google's Gemini API terms, DeepSeek's terms. We are not aware of any prohibition on low-rate availability monitoring, but we have not checked each document clause by clause. Avoid anything that could look like interference with service, and label the results as "observed from one client and one region".
- Scraping a non-API status page such as OpenAI's should respect robots.txt and run at most hourly.

### Timeline

About 2 hours to build: a single Python script, a SQLite file, and a cron job. Start immediately, because 3 days is the minimum to see three weekday peaks and 7 days includes a weekend. Add a daily snapshot chart to the pitch.

---

## The 3 strongest numbers for the pitch

1. **About 5% of production LLM calls failed in Feb 2026, and about 60% of those failures were rate limits.** Source: Datadog *State of AI Engineering 2026*, telemetry from thousands of organisations. https://datadoghq.com/state-of-ai-engineering/ (March was lower, 2% failures with about a third rate limits. Cite the month.)
2. **Inference already has official peak hours.** DeepSeek charges **2x** on weekdays 01:00–04:00 and 06:00–10:00 UTC (https://api-docs.deepseek.com/quick_start/pricing). Anthropic burns subscriber session limits faster on weekdays 05:00–11:00 PT "to manage growing demand", which affects about 7% of users (https://tollbit.theregister.com/2026/03/26/anthropic_tweaks_usage_limits). Our own count: 54% of Claude status incidents from Sep to Dec 2026 started in weekday working hours (05:00–17:00 PT), which cover only 36% of the week.
3. **The market already pays 1.75x to 6x for priority.** Gemini Priority costs +75–100% and is "non-sheddable" during peak load (https://aistudio.google.com/docs/priority-inference). OpenAI Fast mode costs 2x (https://developers.openai.com/api/docs/guides/priority-processing). Claude fast mode launched at 6x (https://simonwillison.net/2026/feb/7/claude-fast-mode/). Every one of these is a fixed list price from a single provider. **None is set by an auction across providers.**

Backup if challenged: Requesty's per-attempt gateway data shows provider 429 rates of **2.6% (Vertex Gemini, July 2026)** and **7.4–15.6% (DeepInfra and Novita, Nov 2026)**. https://www.requesty.ai/data/provider-error-rates/2026-11

**The honest counterpoint, which you should state before the critic does:** in calm months the median provider has only about 0.07% 5xx and 0.22% 429 (Requesty, Nov 2026). Congestion is bursty, not constant. The auction's value is concentrated in peak hours, launch weeks and incidents. Those happen weekly: about one Claude incident every two days from Sep to Dec 2026.
