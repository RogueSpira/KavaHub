import { test } from "node:test";
import assert from "node:assert/strict";
import * as C from "../hub/tools/sales/calc.js";

const days = [];
// 8 weeks ending Sun 2026-11-29: $100/day, Wednesdays are "Trivia Night" at $150.
for (let d = "2026-10-05"; d <= "2026-11-29"; d = C.add(d, 1)) {
  const wed = C.weekday(d) === 3;
  days.push({ d, s: wed ? 150 : 100, t: 10, e: wed ? "Trivia Night" : "", n: "" });
}

test("dates stay local and weeks start Monday", () => {
  assert.equal(C.add("2026-03-08", 1), "2026-03-09"); // across the DST change
  assert.equal(C.weekStart("2026-12-06"), "2026-11-30");
  assert.equal(C.businessDay(new Date(2026, 11, 6, 2)), "2026-12-05");
  assert.equal(C.businessDay(new Date(2026, 11, 6, 9)), "2026-12-06");
});

test("week over week and month to date", () => {
  const { M } = C.index(days);
  const k = C.kpis(M, "2026-11-29");
  assert.equal(k.week.value, 750);
  assert.equal(k.week.change, 0);
  const w = C.weeks(M, "2026-11-29");
  assert.equal(w[0].start, "2026-11-23");
  assert.equal(w[0].t, 750);
  assert.equal(w[0].part, false);
});

test("partial week compares with the same days of the week before", () => {
  const { M } = C.index([...days, { d: "2026-11-30", s: 120, t: null, e: "", n: "" }]);
  const w = C.weeks(M, "2026-11-30");
  assert.equal(w[0].part, true);
  assert.equal(Math.round(w[0].change), 20); // Mon 120 vs Mon 100
});

test("events lift against normal days, even when the weekday is always an event", () => {
  const { E } = C.index(days);
  const base = C.baseline(E, "2026-11-29");
  const [triv] = C.events(E, base);
  assert.equal(triv.name, "Trivia Night");
  assert.equal(triv.count, 8);
  assert.equal(Math.round(triv.lift), 50);
  assert.equal(triv.runs[0].change, 0);
});

test("slow days and import parsing", () => {
  const { E } = C.index([...days.filter((x) => x.d !== "2026-11-24"), { d: "2026-11-24", s: 60, t: 5, e: "", n: "rain" }]);
  const slow = C.slowDays(E, "2026-11-29", C.baseline(E, "2026-11-29"));
  assert.equal(slow[0].d, "2026-11-24");
  const { rows, bad } = C.parseImport('date,sales\n11/28/2026, "$1,342.50", 96, Trivia Night\n2026-02-30, 5\n2026-11-29\t980');
  assert.deepEqual(rows.map((r) => [r.d, r.s, r.t, r.e]), [["2026-11-28", 1342.5, 96, "Trivia Night"], ["2026-11-29", 980, null, ""]]);
  assert.equal(bad.length, 1);
});

test("Quantic Sale By Date report: adds card + cash per day, skips the Total row", () => {
  const csv = '﻿"DATE","PAY TYPE","NET SALE","TAX","TOTAL","EXTRA CHARGE","TIPS*","REFUND","DEPOSIT"\n' +
    '"2026-11-07","creditCard","$1,181.89","$88.64","$1,270.53","$0.00","$166.80","($0.00)","$1,437.33"\n' +
    '"2026-11-07","cash","$97.25","$7.29","$104.54","$0.00","$0.00","($0.00)","$104.54"\n' +
    '"2026-11-11","cash","$32.64","$2.45","$35.09","$0.00","$0.00","($13.42)","$35.09"\n' +
    '"2026-12-07","cash","$18.24","$1.37","$19.61","$0.00","$0.00","($0.00)","$19.61"\n' +
    '"Total","","$1,330.02","$99.75","$1,429.77","$0.00","$166.80","($13.42)","$1,596.57"\n';
  assert.equal(C.isQuantic(csv), true);
  assert.equal(C.isQuantic("2026-11-28, 1342.50"), false);
  const { days, bad } = C.parseQuantic(csv);
  assert.deepEqual(days.map((x) => [x.d, x.s]), [["2026-11-07", 1279.14], ["2026-11-11", 32.64], ["2026-12-07", 18.24]]);
  assert.equal(bad.length, 0);
  const { M } = C.index([{ d: "2026-11-07", s: 1279.14, t: 90, e: "Trivia Night", n: "" }, { d: "2026-11-11", s: 30, t: 4, e: "", n: "rain" }]);
  const plan = C.planQuantic(days, M, "2026-12-07");
  assert.equal(plan.same.length, 1);
  assert.deepEqual(plan.change.map((x) => [x.d, x.s, x.was, x.t, x.n]), [["2026-11-11", 32.64, 30, 4, "rain"]]);
  assert.deepEqual(plan.open.map((x) => x.d), ["2026-12-07"]);
});

test("year over year: same window each year, back to the first logged day", () => {
  const all = [];
  // 2024-06-01 → 2026-12-06: $100/day in 2024, $110 in 2025, $121 in 2026
  for (let d = "2024-06-01"; d <= "2026-12-06"; d = C.add(d, 1)) all.push({ d, s: { 2024: 100, 2025: 110, 2026: 121 }[d.slice(0, 4)], t: null, e: "", n: "" });
  const { E, M } = C.index(all);
  const ytd = C.yoyCompare(E, M, "ytd", "2026-12-06");
  assert.deepEqual(ytd.map((r) => [r.year, r.from, r.to]), [[2026, "2026-01-01", "2026-12-06"], [2025, "2025-01-01", "2025-12-06"], [2024, "2024-01-01", "2024-12-06"]]);
  assert.equal(Math.round(ytd[0].change), 10);
  assert.equal(ytd[2].n, 189); // 2024 only logged from Jun 1
  assert.equal(Math.round(ytd[1].avgChange), 10);
  assert.equal(ytd[1].change, null); // 2024 is missing Jan–May, so totals aren't compared
  const wk = C.yoyCompare(E, M, "d7", "2026-12-06");
  assert.equal(wk[1].from, C.add("2026-11-30", -364));
  assert.equal(C.weekday(wk[1].from), C.weekday("2026-11-30"));
  const mar = C.yoyCompare(E, M, "m3", "2026-12-06");
  assert.deepEqual(mar.map((r) => r.year), [2026, 2025]); // no March 2024 data
  assert.equal(C.yearsBack("2024-02-29", 1), "2023-02-28");
  const k = C.kpis(M, "2026-12-06");
  assert.equal(Math.round(k.ytd.change), 10);
  const yt = C.yearTotals(E, M, "2026-12-06");
  assert.deepEqual(yt.map((r) => [r.year, r.partial]), [[2026, true], [2025, false], [2024, true]]);
  const g = C.monthGrid(E, M, "2026-12-06");
  assert.equal(g[2025][1].n, 28);
  assert.equal(g[2024][5].full, true); // logging started Jun 1, so June 2024 is complete
  assert.equal(g[2024][4].n, 0);
  assert.equal(g[2026][11].current, true);
  assert.equal(Math.round(g[2026][11].change), 10); // Dec 1–6 vs Dec 1–6 last year
  assert.equal(g[2025][5].change != null, true);
});
