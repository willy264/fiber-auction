// The demo's Fiber nodes on this PC. Ports are chosen away from 8227/8228/8237/8238 (Handoff's local nodes).
// channelCkb: who funds what. The hub funds hub->provider channels; agents fund agent->hub channels.
export const NODES = {
  hub: { role: "hub", rpc: 8411, p2p: 8412 },
  provA: { role: "provider", rpc: 8421, p2p: 8422, channelCkb: 2000 },
  provB: { role: "provider", rpc: 8431, p2p: 8432, channelCkb: 2000 },
  agent1: { role: "agent", rpc: 8441, p2p: 8442, channelCkb: 1500 },
  agent2: { role: "agent", rpc: 8451, p2p: 8452, channelCkb: 1500 },
  agent3: { role: "agent", rpc: 8461, p2p: 8462, channelCkb: 1500 },
};

export const rpcUrl = (name) => `http://127.0.0.1:${NODES[name].rpc}`;
