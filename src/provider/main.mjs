// Run one provider adapter.  node src/provider/main.mjs <providerId>
// Reads config/demo.json (providers[].adapterPort, upstream, model) and the shared token from .data/secrets.json.
import { loadDemoConfig, secrets } from "../common/config.mjs";
import { makeAdapter } from "./adapter.mjs";

const id = process.argv[2];
const cfg = loadDemoConfig();
const p = cfg.providers.find((x) => x.id === id);
if (!p) {
  console.error(`unknown provider ${id}; known: ${cfg.providers.map((x) => x.id).join(", ")}`);
  process.exit(1);
}
const { server } = makeAdapter({
  upstream: p.upstream,
  token: secrets().providerTokens[id],
  model: p.upstreamModel ?? p.model,
  mock: p.upstream === "mock" ? { delayMs: 300 } : null,
});
server.listen(p.adapterPort, "127.0.0.1", () => console.log(`provider ${id} adapter on 127.0.0.1:${p.adapterPort} -> ${p.upstream}`));
