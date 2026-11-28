// Inventory math, kept separate so it can be tested.
//
// Data:
//   item      { id, name, category, unit, minLevel (number | null), active }
//   count     { id, at: Date, by, qty: { [itemId]: number } }   a weekly count (items left out weren't counted)
//   delivery  { id, at: Date, by, qty: { [itemId]: number }, note }
//   settings  { warnDays, buyWeeks, countEvery }
//
// Usage between two counts = earlier count + what was delivered in between − later count.
// The weekly usage rate is a weighted average of the last few of those, recent weeks counting more.

export const DAY = 864e5;
export const DEFAULT_SETTINGS = { warnDays: 10, buyWeeks: 2, countEvery: 7 };
const WEIGHTS = [4, 3, 2, 1]; // most recent interval first

export const settingsOf = (s) => ({ ...DEFAULT_SETTINGS, ...(s || {}) });
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

// Total delivered of one item in (from, to].
function deliveredBetween(deliveries, itemId, from, to) {
  let n = 0;
  for (const d of deliveries) {
    const q = num(d.qty?.[itemId]);
    if (q != null && d.at > from && d.at <= to) n += q;
  }
  return n;
}

// Everything worth knowing about one item.
export function itemStats(item, counts, deliveries, settings, now = new Date()) {
  const cfg = settingsOf(settings);
  const points = counts
    .filter((c) => num(c.qty?.[item.id]) != null)
    .map((c) => ({ at: c.at, qty: c.qty[item.id], by: c.by }))
    .sort((a, b) => a.at - b.at);

  // Usage for each stretch between two counts (stretches under half a day are skipped: a recount, not usage).
  const intervals = [];
  let prev = null;
  for (const p of points) {
    if (prev && p.at - prev.at >= DAY / 2) {
      const received = deliveredBetween(deliveries, item.id, prev.at, p.at);
      const raw = prev.qty + received - p.qty;
      const days = (p.at - prev.at) / DAY;
      // It was out the whole time (nothing on hand, nothing came in): that's not low demand, so it
      // doesn't drag the usage rate down.
      const wasOut = prev.qty + received <= 0;
      intervals.push({ wasOut, from: prev.at, to: p.at, days, received, used: Math.max(0, raw), odd: raw < -0.01, perWeek: (Math.max(0, raw) / days) * 7 });
    }
    prev = p; // (a same-day recount just replaces the earlier number)
  }

  // Weighted weekly rate from the last 4 stretches.
  const recent = intervals.filter((iv) => !iv.wasOut).slice(-WEIGHTS.length).reverse();
  let wUsed = 0, wDays = 0;
  recent.forEach((iv, i) => { wUsed += iv.used * WEIGHTS[i]; wDays += iv.days * WEIGHTS[i]; });
  const perWeek = wDays > 0 ? (wUsed / wDays) * 7 : null;

  const last = points[points.length - 1] || null;
  const onHand = last ? Math.max(0, last.qty + deliveredBetween(deliveries, item.id, last.at, now)) : null;
  const daysLeft = onHand == null || perWeek == null ? null : perWeek > 0 ? onHand / (perWeek / 7) : Infinity;
  const min = num(item.minLevel);

  let status = "new";
  if (onHand != null) {
    if (onHand <= 0) status = "out";
    else if ((min != null && onHand <= min) || (daysLeft != null && daysLeft <= cfg.warnDays)) status = "low";
    else status = "ok";
  }

  // How much to buy: enough for `buyWeeks` of normal use (and at least back above the warning level).
  let buy = 0;
  if (status === "out" || status === "low") {
    const want = Math.max(perWeek != null ? perWeek * cfg.buyWeeks : 0, min != null ? min + 1 : 0, 1);
    buy = Math.max(1, Math.ceil(want - (onHand || 0) - 1e-9));
  }

  return { item, points, intervals, perWeek, last, onHand, daysLeft, status, buy };
}

export function allStats(items, counts, deliveries, settings, now = new Date()) {
  return items.filter((i) => i.active !== false).map((i) => itemStats(i, counts, deliveries, settings, now));
}

// When the last count was, and whether a new one is due.
export function countDue(counts, settings, now = new Date()) {
  const cfg = settingsOf(settings);
  const last = counts.reduce((m, c) => (!m || c.at > m ? c.at : m), null);
  const days = last ? (now - last) / DAY : null;
  return { last, days, due: !last || days >= cfg.countEvery };
}

// Week-by-week usage for the chart: each stretch between counts, plus the stock at each count.
export function chartSeries(stats, sinceMs) {
  const since = sinceMs ? new Date(sinceMs) : null;
  return {
    bars: stats.intervals.filter((iv) => !since || iv.to >= since),
    stock: stats.points.filter((p) => !since || p.at >= since),
  };
}

// "1.5", "2", "0.25" — no long decimals.
export const fmt = (n, places = 1) => (n == null ? "—" : Number.isInteger(n) ? String(n) : String(Math.round(n * 10 ** places) / 10 ** places));
