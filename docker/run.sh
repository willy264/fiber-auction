#!/bin/sh
# Container entrypoint: set up (first run only) and start everything, then follow the market log.
set -e
cd /faa
MODEL_URL="https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf"
MODEL_SHA="74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db"
MODEL=.data/models/qwen2.5-0.5b-instruct-q4_k_m.gguf

# PIDs from a previous container mean nothing here (and could match an unrelated process).
rm -f .data/fiber/*/fnn.pid .data/run/*.pid

if [ ! -f "$MODEL" ]; then
  echo "== downloading the model (about 490 MB)"
  mkdir -p .data/models
  curl -fL --retry 5 -C - -o "$MODEL.part" "$MODEL_URL"
  echo "$MODEL_SHA  $MODEL.part" | sha256sum -c -
  mv "$MODEL.part" "$MODEL"
fi

echo "== Fiber nodes (testnet)"
node scripts/nodes.mjs install
node scripts/nodes.mjs start
node scripts/nodes.mjs fund --if-low --wait
echo "== channels (first run: about 10-15 minutes, they open one at a time on-chain)"
node scripts/nodes.mjs topology
node scripts/nodes.mjs connect

echo "== model servers, adapters, market"
node scripts/demo.mjs start
node -e "const s=require('/faa/.data/secrets.json');console.log('\nReady. Dashboard: http://127.0.0.1:8400/   admin token (demo controls): '+s.adminToken+'\nTry:  docker compose -f docker/compose.yml exec faa node src/agent/cli.mjs agent1 ask \"What is a payment channel?\" --bid 0.05 --tokens 48\n')"
exec tail -n 0 -F .data/run/market.log
