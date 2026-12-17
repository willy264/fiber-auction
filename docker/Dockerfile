# STATUS (17 Dec 2026): written but NOT yet built or run. Docker Desktop was not running and the PC had
# too little free memory to test it next to the live demo. Expect first-run fixes.
# The whole demo in one container: 6 Fiber testnet nodes, 2 llama.cpp providers, adapters, market, dashboard.
#   docker compose -f docker/compose.yml up --build      then open http://127.0.0.1:8400/
# State (node keys, testnet funds, channels, model, DBs) lives in the faa-data volume and survives restarts.

# llama-server (CPU build) comes from the official llama.cpp image; we run on top of it.
FROM ghcr.io/ggml-org/llama.cpp:server

ARG NODE_VERSION=24.11.0
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl tar && rm -rf /var/lib/apt/lists/* \
 && cd /tmp \
 && curl -fsSLO https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.gz \
 && curl -fsSLO https://nodejs.org/dist/v${NODE_VERSION}/SHASUMS256.txt \
 && grep " node-v${NODE_VERSION}-linux-x64.tar.gz\$" SHASUMS256.txt | sha256sum -c - \
 && tar -xzf node-v${NODE_VERSION}-linux-x64.tar.gz -C /usr/local --strip-components=1 \
 && rm -f node-v${NODE_VERSION}-linux-x64.tar.gz SHASUMS256.txt \
 && node --version

WORKDIR /faa
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY scripts ./scripts
COPY config ./config
COPY dashboard ./dashboard
COPY docker/run.sh ./docker/run.sh

ENV FAA_HOST=0.0.0.0 \
    FAA_LLAMA=/app/llama-server \
    FIBER_HOME=/faa/.data/fiber
VOLUME /faa/.data
EXPOSE 8400
ENTRYPOINT ["sh", "/faa/docker/run.sh"]
