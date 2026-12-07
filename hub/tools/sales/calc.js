// Sales math. Pure functions (no DOM, no Firebase) so they can be tested.
// A day is { d: "YYYY-MM-DD", s: net sales, t: transactions or null, e: event name or "", n: note }.
// Dates are plain local calendar days, never UTC.

export const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const p2 = (n) => String(n).padStart(2, "0");
export const ds = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const dt = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const add = (s, n) => { const d = dt(s); d.setDate(d.getDate() + n); return ds(d); };
export const weekday = (s) => dt(s).getDay();
export const weekStart = (s) => add(s, -((weekday(s) + 6) % 7)); // weeks run Monday–Sunday
const monthStart = (s) => s.slice(0, 8) + "01";
const lastOfMonth = (y, m) => new Date(y, m + 1, 0).getDate();
export const pct = (a, b) => (b > 0 ? ((a - b) / b) * 100 : null);

// The day to log by default: before 5 AM it's still last night's business day.
export function businessDay(now = new Date()) {
  const d = new Date(now);
  if (d.getHours() < 5) d.setDate(d.getDate() - 1);
  return ds(d);
}

// Sorted copy + lookup by date.
export function index(days) {
  const E = (days || []).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.d)).slice().sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  return { E, M: new Map(E.map((x) => [x.d, x])) };
}

// Totals for an inclusive date range. ts/tx = sales and transactions on days that have a transaction count.
export function sum(M, a, b) {
  let t = 0, n = 0, tx = 0, ts = 0;
  for (let d = a; d <= b; d = add(d, 1)) {
    const x = M.get(d);
    if (!x) continue;
    t += x.s; n++;
    if (x.t) { tx += x.t; ts += x.s; }
  }
  return { t, n, tx, ts };
}

// Same day-of-month cut-off in the month before (Dec 10 → Nov 1–10; Mar 31 → Feb 1–28).
function prevMonthSpan(anchor) {
  const a = dt(anchor), pm = new Date(a.getFullYear(), a.getMonth() - 1, 1);
  const end = new Date(pm.getFullYear(), pm.getMonth(), Math.min(a.getDate(), lastOfMonth(pm.getFullYear(), pm.getMonth())));
  return { from: ds(pm), to: ds(end), label: MO[pm.getMonth()] };
}

export function kpis(M, anchor) {
  const A = anchor;
  const c7 = sum(M, add(A, -6), A), p7 = sum(M, add(A, -13), add(A, -7));
  const pm = prevMonthSpan(A);
  const mtd = sum(M, monthStart(A), A), pmtd = sum(M, pm.from, pm.to);
  const c30 = sum(M, add(A, -29), A), p30 = sum(M, add(A, -59), add(A, -30));
  const avg = (x) => (x.n ? x.t / x.n : null), tick = (x) => (x.tx ? x.ts / x.tx : null);
  const ch = (a, b) => (a == null || b == null ? null : pct(a, b));
  return {
    week: { value: c7.t, change: p7.n ? pct(c7.t, p7.t) : null },
    month: { value: mtd.t, change: pmtd.n ? pct(mtd.t, pmtd.t) : null, label: MO[dt(A).getMonth()], prevLabel: pm.label },
    perDay: { value: avg(c30), change: ch(avg(c30), avg(p30)) },
    ticket: { value: tick(c30), change: ch(tick(c30), tick(p30)) },
    ytd: (() => {
      const y = +A.slice(0, 4), cur = sum(M, `${y}-01-01`, A), prev = sum(M, `${y - 1}-01-01`, yearsBack(A, 1));
      return { value: cur.t, change: prev.n ? pct(cur.t, prev.t) : null, label: String(y), prevLabel: String(y - 1), hasPrev: prev.n > 0 };
    })(),
  };
}

// Last `count` Mon–Sun weeks, newest first. A week still in progress is compared with
// the same number of days of the week before.
export function weeks(M, anchor, count = 12) {
  const ws = weekStart(anchor), out = [];
  for (let i = count; i >= 0; i--) {
    const a = add(ws, -7 * i), b = add(a, 6), part = b > anchor;
    out.push({ start: a, part, ...sum(M, a, part ? anchor : b) });
  }
  const rows = [];
  for (let i = 1; i < out.length; i++) {
    const o = out[i], prev = out[i - 1];
    const prevTotal = o.part ? sum(M, prev.start, add(prev.start, Math.round((dt(anchor) - dt(o.start)) / 864e5))).t : prev.t;
    rows.push({ ...o, change: o.n && prev.n ? pct(o.t, prevTotal) : null });
  }
  return rows.reverse();
}

export function months(M, anchor, count = 12) {
  const a = dt(anchor), out = [];
  for (let i = count; i >= 0; i--) {
    const m = new Date(a.getFullYear(), a.getMonth() - i, 1), from = ds(m);
    const last = ds(new Date(m.getFullYear(), m.getMonth() + 1, 0)), part = last > anchor;
    out.push({ start: from, label: `${MO[m.getMonth()]} '${String(m.getFullYear()).slice(2)}`, part, ...sum(M, from, part ? anchor : last) });
  }
  const rows = [];
  for (let i = 1; i < out.length; i++) {
    const o = out[i], prev = out[i - 1];
    const prevTotal = o.part ? (() => { const s = prevMonthSpan(anchor); return sum(M, s.from, s.to).t; })() : prev.t;
    if (o.n) rows.push({ ...o, change: prev.n ? pct(o.t, prevTotal) : null });
  }
  return rows.reverse();
}

// Weekday averages over the last 12 weeks. reg = average on days with no event
// (falls back to all no-event days when a weekday always has an event, e.g. trivia Wednesdays).
export function baseline(E, anchor) {
  const from = add(anchor, -83), b = WD.map(() => ({ at: 0, an: 0, rt: 0, rn: 0 }));
  for (const x of E) {
    if (x.d < from || x.d > anchor) continue;
    const w = b[weekday(x.d)];
    w.at += x.s; w.an++;
    if (!x.e) { w.rt += x.s; w.rn++; }
  }
  const rt = b.reduce((s, w) => s + w.rt, 0), rn = b.reduce((s, w) => s + w.rn, 0), overall = rn ? rt / rn : 0;
  return b.map((w) => ({ all: w.an ? w.at / w.an : 0, reg: w.rn ? w.rt / w.rn : overall, n: w.an }));
}

// Days (no event) in the last 60 that came in `below`% or more under a normal day for that weekday.
export function slowDays(E, anchor, base, below = 20) {
  const from = add(anchor, -59);
  return E.filter((x) => x.d >= from && x.d <= anchor && !x.e)
    .map((x) => ({ ...x, change: pct(x.s, base[weekday(x.d)].reg) }))
    .filter((x) => x.change != null && x.change <= -below)
    .sort((a, b) => a.change - b.change);
}

// Recurring events grouped by name (case doesn't matter). Lift = average % vs a normal day on the same weekday.
export function events(E, base) {
  const g = new Map();
  for (const x of E) {
    if (!x.e) continue;
    const k = x.e.trim().toLowerCase();
    if (!g.has(k)) g.set(k, { name: x.e.trim(), days: [] });
    g.get(k).days.push(x);
  }
  return [...g.values()].map((G) => {
    const days = G.days, lifts = days.map((x) => pct(x.s, base[weekday(x.d)].reg)).filter((v) => v != null);
    const runs = days.map((x, i) => ({ ...x, change: i ? pct(x.s, days[i - 1].s) : null, lift: pct(x.s, base[weekday(x.d)].reg) }));
    return {
      name: G.name, count: days.length, last: days[days.length - 1].d,
      avg: days.reduce((s, x) => s + x.s, 0) / days.length,
      lift: lifts.length ? lifts.reduce((s, v) => s + v, 0) / lifts.length : null,
      runs: runs.reverse(),
    };
  }).sort((a, b) => (a.last < b.last ? 1 : -1));
}

// 7-day rolling average (of logged days) for each day in the list.
export function rolling(M, list, days = 7) {
  return list.map((x) => { const r = sum(M, add(x.d, -(days - 1)), x.d); return r.n ? r.t / r.n : x.s; });
}

// Paste-in import: "date, sales, transactions, event, note" per line (comma or tab).
// Dates as 2026-11-28 or 11/28/2026. Returns { rows, bad } — bad = lines that couldn't be read.
export function parseImport(text) {
  const rows = [], bad = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    if (!line.trim()) continue;
    const c = line.split(/\t|,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((x) => x.trim().replace(/^"|"$/g, "").replace(/""/g, '"'));
    let d = c[0], m;
    if ((m = d.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/))) d = `${m[3].length === 2 ? "20" + m[3] : m[3]}-${p2(m[1])}-${p2(m[2])}`;
    const s = parseFloat((c[1] || "").replace(/[$,\s]/g, ""));
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(d) && ds(dt(d)) === d && isFinite(s) && s >= 0 && s <= 1000000;
    if (!valid) { if (!/date/i.test(line)) bad.push(line); continue; }
    const t = parseInt((c[2] || "").replace(/[,\s]/g, ""), 10);
    rows.push({ d, s: Math.round(s * 100) / 100, t: t > 0 && t <= 100000 ? t : null, e: (c[3] || "").slice(0, 60), n: (c[4] || "").slice(0, 200) });
  }
  return { rows, bad };
}

export function toCsv(E) {
  const q = (v) => (v ? `"${String(v).replace(/"/g, '""')}"` : "");
  return "date,sales,transactions,event,note\n" + E.map((x) => [x.d, x.s.toFixed(2), x.t || "", q(x.e), q(x.n)].join(",")).join("\n");
}

export const usd = (v) => "$" + Math.round(v).toLocaleString("en-US");
export const usd2 = (v) => "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const dayLabel = (s) => { const d = dt(s); return `${WD[d.getDay()]}, ${MO[d.getMonth()]} ${d.getDate()}`; };
export const shortLabel = (s) => { const d = dt(s); return `${MO[d.getMonth()]} ${d.getDate()}`; };

/* ---------- Quantic "Sale By Date" report ---------- */
// The export has one row per day per pay type (creditCard, cash, …) and a "Total" row at the end.
// A day's sales = the NET SALE of all its rows added up (before tax and tips).

// Splits CSV text into rows of cells, handling quotes ("$1,181.89") and a leading byte-order mark.
export function csvRows(text) {
  const out = [];
  let row = [], cell = "", q = false;
  const s = String(text || "").replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim())) out.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) out.push(row);
  return out;
}

const header = (row) => row.map((c) => c.trim().toUpperCase().replace(/\*+$/, ""));
export const isQuantic = (text) => { const r = csvRows(String(text || "").split(/\r?\n/, 1)[0]); return !!r[0] && header(r[0]).includes("NET SALE") && header(r[0]).includes("DATE"); };

// "$1,181.89" → 1181.89 · "($13.42)" → -13.42
const money = (v) => { const t = String(v || "").trim(), neg = /^\(.*\)$/.test(t) || t.startsWith("-"); const n = parseFloat(t.replace(/[^0-9.]/g, "")); return isFinite(n) ? (neg ? -n : n) : NaN; };

// Returns { days: [{ d, s, payTypes }], bad: [lines it couldn't read], from, to }.
export function parseQuantic(text) {
  const rows = csvRows(text);
  if (!rows.length) return { days: [], bad: [] };
  const H = header(rows[0]), iD = H.indexOf("DATE"), iS = H.indexOf("NET SALE"), iP = H.indexOf("PAY TYPE");
  if (iD < 0 || iS < 0) return { days: [], bad: ["The first line doesn't have DATE and NET SALE columns."] };
  const by = new Map(), bad = [];
  for (const r of rows.slice(1)) {
    let d = (r[iD] || "").trim(), m;
    if (/^total$/i.test(d)) continue;
    if ((m = d.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/))) d = `${m[3].length === 2 ? "20" + m[3] : m[3]}-${p2(m[1])}-${p2(m[2])}`;
    const s = money(r[iS]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || ds(dt(d)) !== d || !isFinite(s)) { bad.push(r.join(",")); continue; }
    const x = by.get(d) || { d, s: 0, payTypes: [] };
    x.s += s;
    if (iP >= 0 && r[iP]) x.payTypes.push(r[iP].trim());
    by.set(d, x);
  }
  const days = [...by.values()].map((x) => ({ ...x, s: Math.round(x.s * 100) / 100 })).sort((a, b) => (a.d < b.d ? -1 : 1));
  return { days, bad, from: days[0]?.d, to: days[days.length - 1]?.d };
}

// Compares report days with what's already logged. Keeps each logged day's transactions, event and note;
// only the sales number comes from the report. Days on or after `today` (still in progress) are held back.
export function planQuantic(reportDays, M, today) {
  const plan = { add: [], change: [], same: [], open: [] };
  for (const x of reportDays) {
    if (x.d >= today) { plan.open.push(x); continue; }
    const had = M.get(x.d);
    const row = { d: x.d, s: x.s, t: had?.t ?? null, e: had?.e || "", n: had?.n || "" };
    if (!had) plan.add.push(row);
    else if (Math.abs(had.s - x.s) >= 0.005) plan.change.push({ ...row, was: had.s });
    else plan.same.push(row);
  }
  return plan;
}

/* ---------- Year over year ---------- */
// Same calendar date k years back (Feb 29 → Feb 28 in a non-leap year).
export function yearsBack(s, k) {
  const [y, m, d] = s.split("-").map(Number), Y = y - k;
  return `${Y}-${p2(m)}-${p2(Math.min(d, lastOfMonth(Y, m - 1)))}`;
}
const spanDays = (a, b) => Math.round((dt(b) - dt(a)) / 864e5) + 1;
export const yearsWithData = (E) => [...new Set(E.map((x) => +x.d.slice(0, 4)))].sort((a, b) => b - a);

// The windows the Year over year tab can compare. "weeks" periods shift by 52 weeks
// so Mondays line up with Mondays; the others use the same calendar dates.
export const YOY_PERIODS = [
  ["ytd", "Year to date"], ["mtd", "Month to date"], ["d30", "Last 30 days"], ["d7", "Last 7 days"],
  ...MO.map((m, i) => [`m${i + 1}`, m]),
];
export function yoyWindow(period, anchor) {
  const y = +anchor.slice(0, 4);
  if (period === "ytd") return { from: `${y}-01-01`, to: anchor, align: "date" };
  if (period === "mtd") return { from: monthStart(anchor), to: anchor, align: "date" };
  if (period === "d30") return { from: add(anchor, -29), to: anchor, align: "weeks" };
  if (period === "d7") return { from: add(anchor, -6), to: anchor, align: "weeks" };
  const m = +period.slice(1); // a whole month — this year's if it has started, else last year's
  const Y = `${y}-${p2(m)}-01` <= anchor ? y : y - 1;
  const last = `${Y}-${p2(m)}-${p2(lastOfMonth(Y, m - 1))}`;
  return { from: `${Y}-${p2(m)}-01`, to: last < anchor ? last : anchor, align: "date" };
}

// The same window in every year back to the first logged day, newest first.
// change = vs the year before. avgChange = average per logged day vs the year before
// (fairer when some days weren't logged); the total's change only shows when both years are fully logged.
// Years with nothing logged in the window are left out.
export function yoyCompare(E, M, period, anchor) {
  if (!E.length) return [];
  const w = yoyWindow(period, anchor), first = E[0].d, rows = [];
  for (let k = 0; ; k++) {
    const from = w.align === "weeks" ? add(w.from, -364 * k) : yearsBack(w.from, k);
    const to = w.align === "weeks" ? add(w.to, -364 * k) : yearsBack(w.to, k);
    if (to < first) break;
    const r = sum(M, from, to);
    rows.push({ year: +from.slice(0, 4), from, to, days: spanDays(from, to), ...r, avg: r.n ? r.t / r.n : null });
  }
  for (let i = 0; i < rows.length; i++) {
    const p = rows[i + 1];
    // Totals only compare when both years have every day logged; otherwise a gap looks like a drop.
    const full = (r) => r && r.n === r.days;
    rows[i].change = full(p) && full(rows[i]) ? pct(rows[i].t, p.t) : null;
    rows[i].avgChange = p && p.n && rows[i].n ? pct(rows[i].avg, p.avg) : null;
  }
  return rows.filter((r) => r.n);
}

// Whole-year totals, newest first, plus each year "by this date" (Jan 1 → today's month/day).
export function yearTotals(E, M, anchor) {
  return yearsWithData(E).map((y, i, ys) => {
    const from = `${y}-01-01`, to = `${y}-12-31`, all = sum(M, from, to < anchor ? to : anchor);
    const bdTo = yearsBack(anchor, +anchor.slice(0, 4) - y), byDate = { ...sum(M, from, bdTo), days: spanDays(from, bdTo) };
    const firstLogged = E.find((x) => x.d.startsWith(String(y)))?.d;
    return { year: y, ...all, avg: all.n ? all.t / all.n : null, byDate, firstLogged, partial: to > anchor || firstLogged > from, prev: ys[i + 1] ?? null };
  });
}

// Monthly totals for each year: { [year]: [{ t, n, days, full, current, change } × 12] }.
// days = days in that month up to `anchor`; full = every one of them logged; current = the month still going.
// change = vs the same month the year before, only when both are fully logged
// (the current month is compared with the same days of last year's month).
export function monthGrid(E, M, anchor) {
  const g = {};
  for (const x of E) {
    if (x.d > anchor) continue;
    const y = +x.d.slice(0, 4), m = +x.d.slice(5, 7) - 1;
    if (!g[y]) g[y] = MO.map((_, i) => {
      const from = `${y}-${p2(i + 1)}-01`, end = `${y}-${p2(i + 1)}-${p2(lastOfMonth(y, i))}`;
      return { t: 0, n: 0, from, to: end < anchor ? end : anchor, current: from <= anchor && end > anchor };
    });
    g[y][m].t += x.s; g[y][m].n++;
  }
  for (const y of Object.keys(g)) for (const c of g[y]) { c.days = c.from > anchor ? 0 : spanDays(c.from, c.to); c.full = c.days > 0 && c.n === c.days; }
  for (const y of Object.keys(g).map(Number)) g[y].forEach((c, i) => {
    c.change = null;
    if (!c.full) return;
    const pf = yearsBack(c.from, 1), pt = yearsBack(c.to, 1), prev = sum(M, pf, pt);
    if (prev.n === spanDays(pf, pt)) c.change = pct(c.t, prev.t);
  });
  return g;
}
