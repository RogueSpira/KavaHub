import { test } from "node:test";
import assert from "node:assert/strict";
import { itemStats, countDue, DAY } from "../hub/tools/inventory/calc.js";

const t = (day) => new Date(Date.UTC(2026, 10, 1) + day * DAY);
const item = { id: "vanilla", name: "Vanilla syrup", unit: "bottle", minLevel: null };

test("weekly usage from counts and deliveries", () => {
  const counts = [
    { at: t(0), qty: { vanilla: 10 } },
    { at: t(7), qty: { vanilla: 6 } },       // used 4
    { at: t(14), qty: { vanilla: 8 } },      // +6 delivered, used 4
  ];
  const deliveries = [{ at: t(10), qty: { vanilla: 6 } }];
  const s = itemStats(item, counts, deliveries, {}, t(14));
  assert.equal(s.intervals.length, 2);
  assert.equal(s.intervals[1].used, 4);
  assert.equal(s.perWeek, 4);
  assert.equal(s.onHand, 8);
  assert.equal(Math.round(s.daysLeft), 14);
  assert.equal(s.status, "ok");
});

test("low and out, with a suggested amount to buy", () => {
  const counts = [{ at: t(0), qty: { vanilla: 10 } }, { at: t(7), qty: { vanilla: 3 } }]; // 7/week
  const low = itemStats(item, counts, [], { warnDays: 10, buyWeeks: 2 }, t(7));
  assert.equal(low.status, "low");           // 3 bottles = 3 days left
  assert.equal(low.buy, 11);                 // 2 weeks (14) - 3 on hand
  const out = itemStats(item, [...counts, { at: t(9), qty: { vanilla: 0 } }], [], {}, t(9));
  assert.equal(out.status, "out");
  assert.ok(out.buy >= 1);
});

test("a delivery after the last count raises what's on hand", () => {
  const counts = [{ at: t(0), qty: { vanilla: 2 } }];
  const s = itemStats(item, counts, [{ at: t(1), qty: { vanilla: 6 } }], {}, t(2));
  assert.equal(s.onHand, 8);
  assert.equal(s.status, "ok");              // no usage rate yet
  assert.equal(s.perWeek, null);
});

test("minimum level warns even without a usage rate", () => {
  const s = itemStats({ ...item, minLevel: 2 }, [{ at: t(0), qty: { vanilla: 2 } }], [], {}, t(0));
  assert.equal(s.status, "low");
  assert.equal(s.buy, 1);
});

test("recent weeks count more", () => {
  const counts = [
    { at: t(0), qty: { vanilla: 30 } },
    { at: t(7), qty: { vanilla: 28 } },      // 2/week
    { at: t(14), qty: { vanilla: 20 } },     // 8/week (recent, weighs more)
  ];
  const s = itemStats(item, counts, [], {}, t(14));
  assert.ok(s.perWeek > 5 && s.perWeek < 8);
});

test("never counted, and miscounts", () => {
  assert.equal(itemStats(item, [], [], {}, t(0)).status, "new");
  const s = itemStats(item, [{ at: t(0), qty: { vanilla: 2 } }, { at: t(7), qty: { vanilla: 5 } }], [], {}, t(7));
  assert.equal(s.intervals[0].used, 0);
  assert.equal(s.intervals[0].odd, true);
});

test("count due after a week", () => {
  assert.equal(countDue([], {}, t(0)).due, true);
  assert.equal(countDue([{ at: t(0) }], {}, t(3)).due, false);
  assert.equal(countDue([{ at: t(0) }], {}, t(7)).due, true);
});

test("weeks it was out don't drag the usage rate down", () => {
  const counts = [{ at: t(0), qty: { vanilla: 6 } }, { at: t(7), qty: { vanilla: 0 } }, { at: t(14), qty: { vanilla: 0 } }];
  const s = itemStats(item, counts, [], {}, t(14));
  assert.equal(s.perWeek, 6);
  assert.equal(s.status, "out");
  assert.equal(s.buy, 12);
});
