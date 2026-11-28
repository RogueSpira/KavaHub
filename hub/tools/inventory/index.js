// Inventory: a weekly count, deliveries, usage rates and what to buy.
//   #/tool/inventory            Stock: what's low or out, what to buy, everything on hand
//   #/tool/inventory/count      the weekly count
//   #/tool/inventory/delivery   log a shipment that came in
//   #/tool/inventory/reports    usage charts for every item, and the history of counts and deliveries
//   #/tool/inventory/items      Manage: add and change items; settings
// The math lives in calc.js.
import { h, clear, modal, confirm, field, seg } from "../../js/ui.js";
import { itemStats, allStats, countDue, chartSeries, settingsOf, fmt, DAY } from "./calc.js";

const add = (el, ...kids) => { el.append(...kids.flat(Infinity).filter((k) => k != null && k !== false)); return el; };
const CATEGORIES = ["Syrups", "Mixers", "Kava", "Cups & lids", "Cleaning", "Supplies", "Snacks"];
const UNITS = ["bottle", "jug", "can", "carton", "bag", "box", "sleeve", "roll", "pack", "case", "each"];
const STATUS = { out: ["Out", "inv-out"], low: ["Low", "inv-low"], ok: ["OK", "inv-ok"], new: ["Not counted", "inv-new"] };
const plurals = (unit) => (!unit || /s$/.test(unit) ? unit : /(x|ch|sh)$/.test(unit) ? `${unit}es` : `${unit}s`);
const plural = (n, unit) => `${fmt(n)} ${n === 1 ? unit : plurals(unit)}`;
const dateLabel = (d) => d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });

export function mount(el, ctx) {
  const manage = ctx.level >= 2;
  const view = ctx.sub[0] || "stock";
  let data = null, failed = false;
  let range = 84; // days shown in the report charts
  let lastCategory = ""; // remembered between "Add item"s
  const pane = h("section", { class: "pane" });
  const nav = h("nav", { class: "tabs", role: "tablist" });
  add(el, nav, pane);

  const views = { stock, count: countView, delivery: deliveryView, reports, items: manage ? itemsView : null };
  const paintView = (views[view] || stock)();
  function paintNav() {
    const tabs = [["stock", "Stock"], ["count", "Weekly count"], ["delivery", "Log a delivery"], ["reports", "Reports"]];
    if (manage) tabs.push(["items", "Items & settings"]);
    clear(nav);
    for (const [id, label] of tabs) add(nav, h("button", { type: "button", role: "tab", "aria-selected": String(view === id), class: `tab${view === id ? " on" : ""}`,
      onclick: () => ctx.navigate(id === "stock" ? ctx.base : `${ctx.base}/${id}`) }, label));
  }
  const repaint = () => { paintNav(); paintView(); };
  repaint();
  const stop = ctx.api.watchInventory((d, err) => { if (err) failed = true; data = d; repaint(); });
  return () => stop();

  /* ---------- shared bits ---------- */
  function notReady() {
    if (failed) { add(clear(pane), h("p", { class: "modal-err" }, "Couldn't load Inventory. The database rules may need updating.")); return true; }
    if (!data) { add(clear(pane), h("p", { class: "loading" }, "Loading…")); return true; }
    return false;
  }
  function active() { return data.items.filter((i) => i.active !== false); }
  function stats() { return allStats(data.items, data.counts, data.deliveries, data.settings); }
  function byCategory(list, key = (x) => x.category) {
    const groups = new Map();
    for (const x of list) { const c = key(x) || "Other"; if (!groups.has(c)) groups.set(c, []); groups.get(c).push(x); }
    return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }
  function statusChip(st) { const [label, cls] = STATUS[st] || STATUS.new; return h("span", { class: `chip ${cls}` }, label); }
  function daysText(s) {
    if (s.status === "new") return "Count it once to start";
    if (s.status === "out") return "Out";
    if (s.daysLeft == null) return "Usage shows after 2 counts";
    if (s.daysLeft === Infinity) return "Not being used";
    const d = Math.floor(s.daysLeft);
    return d < 1 ? "Runs out today" : d < 14 ? `About ${d} day${d === 1 ? "" : "s"} left` : `About ${Math.round(d / 7)} weeks left`;
  }
  function noItems() {
    return h("div", { class: "card empty-card" }, h("p", {}, "No items yet."),
      manage ? h("button", { class: "btn primary", type: "button", onclick: () => ctx.navigate(`${ctx.base}/items`) }, "+ Add your items") : h("p", { class: "muted small" }, "A manager needs to add the items first."));
  }

  /* ---------- Stock ---------- */
  function stock() {
    return () => {
      if (notReady()) return;
      const all = stats(), due = countDue(data.counts, data.settings), cfg = settingsOf(data.settings);
      if (!all.length) { add(clear(pane), noItems()); return; }
      const need = all.filter((s) => s.status === "out" || s.status === "low").sort((a, b) => (a.status === "out" ? -1 : 0) - (b.status === "out" ? -1 : 0) || (a.daysLeft ?? 0) - (b.daysLeft ?? 0));
      const out = need.filter((s) => s.status === "out").length;
      add(clear(pane),
        // Warnings
        due.due ? h("div", { class: "card inv-alert" }, h("strong", {}, due.last ? `⏰ Weekly count is due. Last one was ${Math.floor(due.days)} days ago (${dateLabel(due.last)}).` : "⏰ No count yet. Do the first one to start tracking."),
          h("button", { class: "btn small primary", type: "button", onclick: () => ctx.navigate(`${ctx.base}/count`) }, "Start the count")) : null,
        h("div", { class: "inv-summary" },
          summaryTile(out, "Out", "inv-out"), summaryTile(need.length - out, "Low", "inv-low"), summaryTile(all.filter((s) => s.status === "ok").length, "OK", "inv-ok"),
          h("div", { class: "inv-tile" }, h("span", { class: "inv-tile-n small-n" }, due.last ? dateLabel(due.last) : "—"), h("span", { class: "muted small" }, "Last count"))),
        // What to buy
        h("div", { class: "card inv-buy" },
          h("div", { class: "inv-buy-head" }, h("h3", { class: "inv-h" }, "🛒 What to buy"),
            need.length ? h("button", { class: "btn small", type: "button", onclick: () => copyList(need) }, "📋 Copy list") : null),
          need.length
            ? [h("p", { class: "muted small" }, `Enough for about ${cfg.buyWeeks} week${cfg.buyWeeks === 1 ? "" : "s"} of normal use.`),
              h("div", { class: "inv-buy-list" }, need.map((s) => h("div", { class: "inv-buy-row" },
                statusChip(s.status), h("span", { class: "inv-buy-name" }, s.item.name),
                h("span", { class: "inv-buy-qty" }, `Buy ${plural(s.buy, s.item.unit)}`),
                h("span", { class: "muted small inv-buy-why" }, `${fmt(s.onHand)} left${s.perWeek ? ` · uses ~${fmt(s.perWeek)}/week` : ""}`))))]
            : h("p", { class: "muted" }, "Nothing's low right now. 🎉")),
        // Everything on hand
        h("h3", { class: "inv-h inv-h-gap" }, "On hand"),
        byCategory(all, (s) => s.item.category).map(([cat, list]) => h("div", { class: "card inv-cat" },
          h("div", { class: "inv-cat-name" }, cat),
          list.map((s) => h("button", { type: "button", class: "inv-row", onclick: () => itemDetail(s.item.id) },
            h("span", { class: "inv-row-name" }, s.item.name),
            h("span", { class: "inv-row-qty" }, s.onHand == null ? "—" : plural(s.onHand, s.item.unit)),
            h("span", { class: "inv-row-rate muted small" }, s.perWeek == null ? "" : `${fmt(s.perWeek)}/wk`),
            h("span", { class: "inv-row-left muted small" }, daysText(s)),
            statusChip(s.status))))));
    };
  }
  function summaryTile(n, label, cls) { return h("div", { class: `inv-tile ${cls}` }, h("span", { class: "inv-tile-n" }, n), h("span", { class: "small" }, label)); }
  async function copyList(need) {
    const text = [`Mandarin order list (${new Date().toLocaleDateString()})`, ...need.map((s) => `- ${s.item.name}: ${plural(s.buy, s.item.unit)}`)].join("\n");
    try { await navigator.clipboard.writeText(text); ctx.toast("Copied. Paste it in a text or email."); }
    catch { await modal({ title: "Order list", body: h("textarea", { class: "input textarea", rows: "10", readonly: true }, text), actions: [{ label: "Done", kind: "primary", value: true }] }); }
  }

  /* ---------- Weekly count ---------- */
  function countView() {
    let built = false, qty = {};
    return () => {
      if (notReady()) return;
      if (built) return; // don't wipe what someone is typing when data changes
      const items = active();
      if (!items.length) { add(clear(pane), noItems()); return; }
      built = true;
      const lastOf = (id) => { const c = data.counts.find((x) => typeof x.qty?.[id] === "number"); return c ? c.qty[id] : null; };
      const done = h("span", { class: "muted small" });
      const paintDone = () => { const n = Object.keys(qty).length; done.textContent = `${n} of ${items.length} counted`; };
      const row = (it) => {
        const last = lastOf(it.id);
        const inp = h("input", { class: "input inv-num", type: "number", inputmode: "decimal", min: "0", step: "0.5", placeholder: "—",
          oninput: () => { const v = inp.value.trim(); if (v === "") delete qty[it.id]; else qty[it.id] = Math.max(0, Number(v)); paintDone(); } });
        const bump = (d) => { const v = Math.max(0, (Number(inp.value) || 0) + d); inp.value = String(v); qty[it.id] = v; paintDone(); };
        return h("div", { class: "inv-count-row" },
          h("div", { class: "inv-count-name" }, h("span", {}, it.name), h("span", { class: "muted small" }, `${plurals(it.unit)}${last != null ? ` · last time ${fmt(last)}` : ""}`)),
          h("div", { class: "inv-stepper" },
            h("button", { class: "icon-btn", type: "button", "aria-label": "Less", onclick: () => bump(-1) }, "−"), inp,
            h("button", { class: "icon-btn", type: "button", "aria-label": "More", onclick: () => bump(1) }, "+")));
      };
      paintDone();
      add(clear(pane),
        h("div", { class: "pane-head" }, h("p", { class: "muted" }, "Count what's on the shelf and under the bar. Half bottles are fine (type 2.5). Leave something blank if you didn't count it.")),
        byCategory(items).map(([cat, list]) => h("div", { class: "card inv-cat" }, h("div", { class: "inv-cat-name" }, cat), list.map(row))),
        h("div", { class: "inv-save-bar" }, done,
          h("button", { class: "btn primary", type: "button", onclick: async (e) => {
            const n = Object.keys(qty).length;
            if (!n) { ctx.toast("Count at least one item first.", "err"); return; }
            if (n < items.length && !(await confirm("Save a partial count?", `${items.length - n} item${items.length - n === 1 ? " wasn't" : "s weren't"} counted. They'll keep their last count.`, "Save", "primary"))) return;
            e.currentTarget.disabled = true;
            try {
              await ctx.api.saveInvCount(ctx.session(), qty);
              ctx.log("Did the inventory count", `${n} items`); ctx.toast("Count saved 👍");
              ctx.navigate(ctx.base);
            } catch (err) { ctx.toast(err.message, "err"); e.currentTarget.disabled = false; }
          } }, "Save count")));
    };
  }

  /* ---------- Log a delivery ---------- */
  function deliveryView() {
    let built = false, qty = {};
    return () => {
      if (notReady()) return;
      if (built) return;
      const items = active();
      if (!items.length) { add(clear(pane), noItems()); return; }
      built = true;
      const when = h("input", { class: "input", type: "date", value: "", max: new Date().toISOString().slice(0, 10) });
      const note = h("input", { class: "input", maxlength: "200", placeholder: "Optional, e.g. Amazon order, Restaurant Depot" });
      const row = (it) => {
        const inp = h("input", { class: "input inv-num", type: "number", inputmode: "decimal", min: "0", step: "0.5", placeholder: "0",
          oninput: () => { const v = Number(inp.value); if (!inp.value.trim() || !(v > 0)) delete qty[it.id]; else qty[it.id] = v; } });
        return h("div", { class: "inv-count-row" }, h("div", { class: "inv-count-name" }, h("span", {}, it.name), h("span", { class: "muted small" }, plurals(it.unit))), inp);
      };
      add(clear(pane),
        h("div", { class: "pane-head" }, h("p", { class: "muted" }, "Enter what came in. Leave everything else blank.")),
        h("div", { class: "card form" }, h("div", { class: "tv-two" },
          field("When it came in", when, "Leave blank for today (right now)."), field("Note", note))),
        byCategory(items).map(([cat, list]) => h("div", { class: "card inv-cat" }, h("div", { class: "inv-cat-name" }, cat), list.map(row))),
        h("div", { class: "inv-save-bar" }, h("span", {}),
          h("button", { class: "btn primary", type: "button", onclick: async (e) => {
            const n = Object.keys(qty).length;
            if (!n) { ctx.toast("Enter at least one item that came in.", "err"); return; }
            // A past date is saved at noon that day; today means right now.
            let at = null;
            if (when.value && when.value !== new Date().toISOString().slice(0, 10)) { const [y, m, d] = when.value.split("-").map(Number); at = new Date(y, m - 1, d, 12); }
            e.currentTarget.disabled = true;
            try {
              await ctx.api.saveInvDelivery(ctx.session(), { qty, note: note.value.trim(), at });
              ctx.log("Logged an inventory delivery", `${n} items`); ctx.toast("Delivery saved 📦");
              ctx.navigate(ctx.base);
            } catch (err) { ctx.toast(err.message, "err"); e.currentTarget.disabled = false; }
          } }, "Save delivery")));
    };
  }

  /* ---------- Reports ---------- */
  function reports() {
    return () => {
      if (notReady()) return;
      const all = stats();
      if (!all.length) { add(clear(pane), noItems()); return; }
      const since = Date.now() - range * DAY;
      const ranked = [...all].sort((a, b) => (b.perWeek ?? -1) - (a.perWeek ?? -1));
      add(clear(pane),
        h("div", { class: "pane-head" }, h("p", { class: "muted" }, "Weekly usage for every item. Tap one for its full chart."),
          seg([{ value: 56, label: "8 weeks" }, { value: 84, label: "12 weeks" }, { value: 182, label: "6 months" }, { value: 3650, label: "All" }], range, (v) => { range = v; paintView(); }, { small: true })),
        h("div", { class: "card inv-report" },
          h("div", { class: "inv-report-head muted small" }, h("span", {}, "Item"), h("span", {}, "Used per week"), h("span", {}, "Trend"), h("span", {}, "On hand")),
          ranked.map((s) => {
            const { bars } = chartSeries(s, since);
            return h("button", { type: "button", class: "inv-report-row", onclick: () => itemDetail(s.item.id) },
              h("span", { class: "inv-row-name" }, s.item.name, h("span", { class: "muted small" }, ` ${s.item.category || ""}`)),
              h("span", { class: "inv-report-rate" }, s.perWeek == null ? "—" : plural(s.perWeek, s.item.unit)),
              sparkline(bars), h("span", { class: "inv-report-hand" }, s.onHand == null ? "—" : fmt(s.onHand), " ", statusChip(s.status)));
          })),
        h("h3", { class: "inv-h inv-h-gap" }, "History"),
        historyList());
    };
  }
  function historyList() {
    const names = Object.fromEntries(data.items.map((i) => [i.id, i]));
    const entries = [...data.counts.map((c) => ({ kind: "count", ...c })), ...data.deliveries.map((d) => ({ kind: "delivery", ...d }))]
      .sort((a, b) => b.at - a.at).slice(0, 40);
    if (!entries.length) return h("div", { class: "card empty-card" }, h("p", {}, "No counts or deliveries yet."));
    return h("div", { class: "rows" }, entries.map((e) => {
      const n = Object.keys(e.qty || {}).length;
      return h("div", { class: "row inv-hist" },
        h("div", { class: "row-main" },
          h("div", { class: "row-title" }, e.kind === "count" ? "🧮 Count" : "📦 Delivery", h("span", { class: "muted small" }, ` · ${dateLabel(e.at)} · ${e.by || ""}`)),
          h("div", { class: "row-sub" }, e.kind === "count" ? `${n} item${n === 1 ? "" : "s"} counted`
            : Object.entries(e.qty).map(([id, q]) => `${fmt(q)} ${names[id]?.name || "(removed item)"}`).join(", ") + (e.note ? ` · ${e.note}` : ""))),
        h("div", { class: "row-actions" },
          e.kind === "count" ? h("button", { class: "btn small ghost", type: "button", onclick: () => showCount(e, names) }, "View") : null,
          manage ? h("button", { class: "btn small ghost", type: "button", onclick: async () => {
            if (!(await confirm(`Delete this ${e.kind}?`, "Usage rates are worked out again without it. Use this for mistakes.", "Delete"))) return;
            try { await ctx.api.deleteInvEntry(e.kind, e.id); ctx.log(`Deleted an inventory ${e.kind}`, dateLabel(e.at)); ctx.toast("Deleted"); } catch (err) { ctx.toast(err.message, "err"); }
          } }, "Delete") : null));
    }));
  }
  function showCount(c, names) {
    const rows = Object.entries(c.qty).map(([id, q]) => [names[id]?.name || "(removed item)", q, names[id]?.unit || ""]).sort((a, b) => a[0].localeCompare(b[0]));
    modal({ title: `Count · ${dateLabel(c.at)}`, body: h("div", { class: "inv-count-view" }, h("p", { class: "muted small" }, `By ${c.by}`),
      rows.map(([name, q, unit]) => h("div", { class: "inv-count-view-row" }, h("span", {}, name), h("strong", {}, plural(q, unit))))), actions: [{ label: "Close", kind: "primary", value: true }] });
  }

  // One item: its usage chart and numbers.
  function itemDetail(itemId) {
    const item = data.items.find((i) => i.id === itemId);
    if (!item) return;
    const s = itemStats(item, data.counts, data.deliveries, data.settings);
    const since = Date.now() - range * DAY;
    const { bars, stock: pts } = chartSeries(s, since);
    const received = data.deliveries.filter((d) => typeof d.qty?.[itemId] === "number" && d.at >= since).reduce((n, d) => n + d.qty[itemId], 0);
    const totalUsed = bars.reduce((n, b) => n + b.used, 0);
    modal({
      title: item.name, wide: true,
      body: h("div", { class: "inv-detail" },
        h("div", { class: "inv-summary" },
          h("div", { class: "inv-tile" }, h("span", { class: "inv-tile-n" }, s.onHand == null ? "—" : fmt(s.onHand)), h("span", { class: "muted small" }, `${plurals(item.unit)} on hand`)),
          h("div", { class: "inv-tile" }, h("span", { class: "inv-tile-n" }, s.perWeek == null ? "—" : fmt(s.perWeek)), h("span", { class: "muted small" }, "used per week")),
          h("div", { class: "inv-tile" }, h("span", { class: "inv-tile-n small-n" }, daysText(s)), h("span", { class: "muted small" }, statusChip(s.status))),
          h("div", { class: "inv-tile" }, h("span", { class: "inv-tile-n" }, fmt(totalUsed)), h("span", { class: "muted small" }, `used · ${fmt(received)} received`))),
        bars.length || pts.length ? usageChart(bars, pts, item.unit) : h("p", { class: "muted" }, "The chart fills in after two counts."),
        h("p", { class: "muted small" }, "Bars: how much was used per week between counts. Line: what was on hand at each count."),
        s.intervals.some((iv) => iv.odd) ? h("p", { class: "muted small" }, "⚠ Some counts went up without a delivery logged. A delivery may be missing, or a count was off.") : null,
        item.minLevel != null ? h("p", { class: "muted small" }, `Warns at ${plural(item.minLevel, item.unit)} or less.`) : null),
      actions: [{ label: "Close", kind: "primary", value: true }],
    });
  }

  /* ---------- charts (plain SVG) ---------- */
  function svg(tag, attrs = {}, kids = []) {
    const n = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    for (const k of kids) if (k) n.append(k);
    return n;
  }
  function sparkline(bars) {
    const last = bars.slice(-10), W = 120, H = 28;
    const max = Math.max(...last.map((b) => b.perWeek), 0.0001);
    const bw = W / Math.max(last.length, 1);
    return h("span", { class: "inv-spark" }, last.length ? svg("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H }, last.map((b, i) =>
      svg("rect", { x: i * bw + 1, y: H - (b.perWeek / max) * (H - 2), width: Math.max(2, bw - 3), height: Math.max(1, (b.perWeek / max) * (H - 2)), rx: 2, class: i === last.length - 1 ? "inv-spark-now" : "inv-spark-bar" }))) : h("span", { class: "muted small" }, "—"));
  }
  function usageChart(bars, pts, unit) {
    const W = 640, H = 260, L = 44, R = 44, T = 16, B = 34;
    const times = [...bars.flatMap((b) => [b.from, b.to]), ...pts.map((p) => p.at)].map(Number);
    const t0 = Math.min(...times), t1 = Math.max(...times, t0 + DAY);
    const x = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R);
    const maxRate = Math.max(...bars.map((b) => b.perWeek), 0.0001) * 1.15;
    const maxStock = Math.max(...pts.map((p) => p.qty), 0.0001) * 1.15;
    const yR = (v) => T + (1 - v / maxRate) * (H - T - B), yS = (v) => T + (1 - v / maxStock) * (H - T - B);
    const g = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "inv-chart", role: "img", "aria-label": `Weekly usage chart (${plurals(unit)})` });
    // grid + left axis (usage per week)
    for (let i = 0; i <= 4; i++) {
      const v = (maxRate / 1.15) * (i / 4), yy = yR(v);
      g.append(svg("line", { x1: L, x2: W - R, y1: yy, y2: yy, class: "inv-grid" }), svg("text", { x: L - 6, y: yy + 4, class: "inv-axis", "text-anchor": "end" }, [document.createTextNode(fmt(v))]));
      const sv = (maxStock / 1.15) * (i / 4);
      g.append(svg("text", { x: W - R + 6, y: yS(sv) + 4, class: "inv-axis inv-axis-r" }, [document.createTextNode(fmt(sv, 0))]));
    }
    g.append(svg("text", { x: 4, y: 12, class: "inv-axis" }, [document.createTextNode("per week")]), svg("text", { x: W - 4, y: 12, class: "inv-axis inv-axis-r", "text-anchor": "end" }, [document.createTextNode("on hand")]));
    // bars: one per stretch between counts
    for (const b of bars) {
      const x0 = x(+b.from) + 2, x1 = x(+b.to) - 2, top = yR(b.perWeek);
      g.append(svg("rect", { x: x0, y: top, width: Math.max(3, x1 - x0), height: Math.max(1, H - B - top), rx: 4, class: b.odd ? "inv-bar odd" : "inv-bar" },
        [svg("title", {}, [document.createTextNode(`${dateLabel(b.from)} – ${dateLabel(b.to)}: used ${fmt(b.used)} (${fmt(b.perWeek)}/week)${b.received ? `, ${fmt(b.received)} came in` : ""}`)])]));
    }
    // line: stock at each count
    if (pts.length) {
      g.append(svg("polyline", { points: pts.map((p) => `${x(+p.at)},${yS(p.qty)}`).join(" "), class: "inv-line" }));
      for (const p of pts) g.append(svg("circle", { cx: x(+p.at), cy: yS(p.qty), r: 4, class: "inv-dot" }, [svg("title", {}, [document.createTextNode(`${dateLabel(p.at)}: ${fmt(p.qty)} on hand`)])]));
    }
    // date labels
    const ticks = pts.length > 8 ? pts.filter((_, i) => i % Math.ceil(pts.length / 8) === 0) : pts;
    for (const p of ticks) g.append(svg("text", { x: x(+p.at), y: H - 12, class: "inv-axis", "text-anchor": "middle" }, [document.createTextNode(p.at.toLocaleDateString([], { month: "numeric", day: "numeric" }))]));
    return h("div", { class: "inv-chart-wrap" }, g);
  }

  /* ---------- Items & settings (Manage) ---------- */
  function itemsView() {
    return () => {
      if (notReady()) return;
      const cfg = settingsOf(data.settings);
      const archived = data.items.filter((i) => i.active === false);
      add(clear(pane),
        h("div", { class: "pane-head" }, h("p", { class: "muted" }, "Everything you want to keep stocked. Add things as you think of them."),
          h("button", { class: "btn primary", type: "button", onclick: () => editItem(null) }, "+ Add item")),
        active().length ? byCategory(active()).map(([cat, list]) => h("div", { class: "card inv-cat" }, h("div", { class: "inv-cat-name" }, cat),
          list.map((it) => h("button", { type: "button", class: "inv-row", onclick: () => editItem(it) },
            h("span", { class: "inv-row-name" }, it.name), h("span", { class: "muted small" }, `counted in ${plurals(it.unit)}`),
            h("span", { class: "muted small" }, it.minLevel != null ? `warns at ${fmt(it.minLevel)}` : ""), h("span", { class: "row-go" }, "›")))))
          : h("div", { class: "card empty-card" }, h("p", {}, "No items yet. Tap “+ Add item” to start.")),
        archived.length ? [h("h3", { class: "inv-h inv-h-gap" }, "Not tracking"), h("div", { class: "card inv-cat" }, archived.map((it) =>
          h("button", { type: "button", class: "inv-row row-off", onclick: () => editItem(it) }, h("span", { class: "inv-row-name" }, it.name), h("span", { class: "row-go" }, "›"))))] : null,
        h("h3", { class: "inv-h inv-h-gap" }, "Settings"),
        h("div", { class: "card form" },
          field("Warn when an item has fewer than", numSetting("warnDays", cfg.warnDays, 1, 60), "days left at the current rate."),
          field("“What to buy” covers", numSetting("buyWeeks", cfg.buyWeeks, 1, 8), "weeks of normal use."),
          field("The count is due every", numSetting("countEvery", cfg.countEvery, 1, 31), "days. A reminder shows on the Stock page after that.")));
    };
  }
  function numSetting(key, value, min, max) {
    return h("input", { class: "input inv-set", type: "number", min, max, step: "1", value, onchange: async (e) => {
      const v = Math.round(Number(e.target.value));
      if (!(v >= min && v <= max)) { ctx.toast(`Pick a number from ${min} to ${max}.`, "err"); e.target.value = value; return; }
      try { await ctx.api.saveInvSettings(ctx.session(), { [key]: v }); ctx.toast("Saved"); } catch (err) { ctx.toast(err.message, "err"); }
    } });
  }
  async function editItem(it) {
    const name = h("input", { class: "input", maxlength: "60", value: it?.name || "", placeholder: "e.g. Vanilla syrup" });
    // Category is picked from a list (the presets plus any already in use). "New category…" opens a box
    // to type one. A new item starts on the category used last, so adding a run of syrups is quick.
    const cats = [...new Set([...CATEGORIES, ...data.items.map((i) => i.category).filter(Boolean)])].sort((a, b) => a.localeCompare(b));
    const startCat = it ? it.category || "" : lastCategory || cats[0];
    const NEW = "__new";
    const newCat = h("input", { class: "input", maxlength: "30", placeholder: "Type the new category", hidden: true });
    const category = h("select", { class: "input", onchange: () => { newCat.hidden = category.value !== NEW; if (!newCat.hidden) newCat.focus(); } },
      [...cats.map((c) => h("option", { value: c, selected: c === startCat }, c)),
        !it?.category && it ? h("option", { value: "", selected: true }, "(none)") : null,
        h("option", { value: NEW }, "+ New category…")].filter(Boolean));
    const catValue = () => (category.value === NEW ? newCat.value.trim() : category.value);
    const unitList = h("datalist", { id: "inv-units" }, UNITS.map((u) => h("option", { value: u })));
    const unit = h("input", { class: "input", maxlength: "20", list: "inv-units", value: it?.unit || "bottle", placeholder: "bottle" });
    const min = h("input", { class: "input", type: "number", min: "0", step: "0.5", value: it?.minLevel ?? "", placeholder: "Optional" });
    let tracking = it ? it.active !== false : true;
    const actions = [];
    if (it) actions.push({ label: "Delete", kind: "ghost", onClick: async () => {
      const used = data.counts.some((c) => it.id in (c.qty || {})) || data.deliveries.some((d) => it.id in (d.qty || {}));
      if (used) { ctx.toast("It has counts on record, so set it to “Not tracking” instead.", "err"); return false; }
      if (!(await confirm(`Delete “${it.name}”?`, "", "Delete"))) return false;
      await ctx.api.deleteInvItem(it.id); ctx.log("Deleted inventory item", it.name); ctx.toast("Deleted");
      return true;
    } });
    actions.push({ label: "Cancel", kind: "ghost", value: false }, { label: it ? "Save" : "Add item", kind: "primary", onClick: async () => {
      const n = name.value.trim(), u = unit.value.trim().replace(/s$/i, "").toLowerCase() || "each";
      if (!n) throw new Error("Give it a name.");
      if (data.items.some((x) => x.id !== it?.id && x.name.toLowerCase() === n.toLowerCase())) throw new Error("There's already an item with that name.");
      const m = min.value.trim() === "" ? null : Math.max(0, Number(min.value));
      if (category.value === NEW && !newCat.value.trim()) throw new Error("Type the new category's name.");
      await ctx.api.saveInvItem(ctx.session(), it?.id, { name: n, category: catValue(), unit: u, minLevel: m, active: tracking });
      lastCategory = catValue();
      ctx.log(it ? "Edited inventory item" : "Added inventory item", n); ctx.toast(it ? "Saved" : `Added ${n}`);
      return true;
    } });
    await modal({ title: it ? "Edit item" : "New item", actions, body: h("div", { class: "form" }, unitList,
      field("Name", name),
      h("div", { class: "tv-two" }, field("Category", h("div", { class: "inv-cat-pick" }, category, newCat)), field("Counted in", unit, "What you count: bottle, sleeve, bag…")),
      field("Warn at (optional)", min, "Show it as low at this many or fewer, even before there's a usage rate."),
      it ? field("Tracking", seg([{ value: true, label: "Tracking" }, { value: false, label: "Not tracking" }], tracking, (v) => { tracking = v; }), "“Not tracking” hides it from counts and the stock list but keeps its history.") : null) });
  }
}
