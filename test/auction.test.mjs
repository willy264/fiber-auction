import { test } from "node:test";
import assert from "node:assert/strict";
import { clearRound, basePrice } from "../src/market/auction.mjs";

const b = (id, bid, queuedAt = 0) => ({ id, bid: BigInt(bid), queuedAt });

test("no bids: nobody wins, price 0", () => {
  const r = clearRound({ k: 3, reserve: 10n, bids: [] });
  assert.deepEqual(r, { price: 0n, winners: [], standby: [], losers: [], contested: false });
});

test("contested: top k win at the highest losing bid", () => {
  const r = clearRound({ k: 2, reserve: 0n, bids: [b("a", 50), b("b", 30), b("c", 80), b("d", 10)] });
  assert.deepEqual(r.winners, ["c", "a"]);
  assert.equal(r.price, 30n);
  assert.deepEqual(r.losers, ["b", "d"]);
  assert.equal(r.contested, true);
});

test("fewer bids than slots: everyone wins at the reserve", () => {
  const r = clearRound({ k: 5, reserve: 7n, bids: [b("a", 50), b("b", 7)] });
  assert.deepEqual(r.winners, ["a", "b"]);
  assert.equal(r.price, 7n);
  assert.equal(r.contested, false);
});

test("price never goes below the reserve", () => {
  // Highest losing eligible bid equals the reserve here.
  const r = clearRound({ k: 1, reserve: 20n, bids: [b("a", 90), b("b", 20)] });
  assert.equal(r.price, 20n);
  assert.deepEqual(r.winners, ["a"]);
});

test("all bids below the reserve: they fill spare slots first come first served at price 0", () => {
  const r = clearRound({ k: 2, reserve: 100n, bids: [b("late", 50, 5), b("early", 10, 1), b("mid", 99, 3)] });
  assert.deepEqual(r.winners, []);
  assert.deepEqual(r.standby, ["early", "mid"]);
  assert.equal(r.price, 0n);
  assert.deepEqual(r.losers, ["late"]);
});

test("eligible bids are served before standby; standby only takes leftovers", () => {
  const r = clearRound({ k: 3, reserve: 10n, bids: [b("x", 5, 0), b("y", 15, 2), b("z", 0, 1)] });
  assert.deepEqual(r.winners, ["y"]);
  assert.deepEqual(r.standby, ["x", "z"]);
  assert.equal(r.price, 10n);
});

test("ties: whoever queued first wins", () => {
  const r = clearRound({ k: 1, reserve: 0n, bids: [b("second", 40, 2), b("first", 40, 1)] });
  assert.deepEqual(r.winners, ["first"]);
  assert.equal(r.price, 40n);
});

test("k = 0: nobody wins and every bid stays queued", () => {
  const r = clearRound({ k: 0, reserve: 0n, bids: [b("a", 5), b("b", 9)] });
  assert.deepEqual(r.winners, []);
  assert.deepEqual(r.losers.sort(), ["a", "b"]);
});

test("price never exceeds any winner's bid", () => {
  for (let trial = 0; trial < 500; trial++) {
    const bids = Array.from({ length: 1 + (trial % 9) }, (_, i) => b(`r${i}`, Math.floor(Math.random() * 100), i));
    const k = trial % 6;
    const reserve = BigInt(trial % 40);
    const r = clearRound({ k, reserve, bids });
    const bidOf = Object.fromEntries(bids.map((x) => [x.id, x.bid]));
    for (const w of r.winners) assert.ok(bidOf[w] >= r.price, `winner ${w} bid ${bidOf[w]} < price ${r.price}`);
    assert.ok(r.winners.length + r.standby.length <= k);
    assert.equal(r.winners.length + r.standby.length + r.losers.length, bids.length);
  }
});

test("base price charges max_tokens", () => {
  assert.equal(basePrice({ pricePerRequest: 1000n, pricePer1kTokens: 500n }, 256), 1000n + 128n);
});
