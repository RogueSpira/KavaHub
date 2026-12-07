// Sales: log each day's numbers, then see the trends.
//   #/tool/sales                 Log a day (+ headline numbers and the last week)
//   #/tool/sales/log/<date>      Log, opened on that day to edit it
//   #/tool/sales/trends          Daily chart, week over week, month over month
//   #/tool/sales/years           Year over year: any period vs the same period every past year
//   #/tool/sales/slow            Weekday averages and unusually slow days
//   #/tool/sales/events          Each recurring event: lift and event-over-event change
//   #/tool/sales/history         Every logged day; paste in past days (Manage); copy as CSV
// Data: locations/{loc}/tools-data/sales/days/{YYYY-MM-DD}. The math lives in calc.js.
import { h, clear, confirm } from "../../js/ui.js";
import * as C from "./calc.js";

const add = (el, ...kids) => { el.append(...kids.flat(Infinity).filter((k) => k != null && k !== false)); return el; };
const arrow = (p) => (p == null ? "" : p >= 0.5 ? "▲ " : p <= -0.5 ? "▼ " : "");
const pctText = (p) => (p == null ? "—" : `${arrow(p)}${p > 0 ? "+" : ""}${p.toFixed(Math.abs(p) < 10 ? 1 : 0)}%`);
const pctClass = (p) => (p == null ? "sl-flat" : p >= 0.5 ? "sl-up" : p <= -0.5 ? "sl-dn" : "sl-flat");
const change = (p) => h("span", { class: pctClass(p) }, pctText(p));

export function mount(el, ctx) {
  const manage = ctx.level >= 2;
  const view = ctx.sub[0] || "log";
  let E = [], M = new Map(), loaded = false, failed = false;
  let range = 30, histN = 30, period = "ytd";
  const cleanups = [];

  const root = h("div", { class: "sales" });
  const nav = h("nav", { class: "tabs", role: "tablist" });
  const pane = h("section", { class: "sl-pane" });
  add(el, add(root, nav, pane));

  const tabs = [["log", "Log a day"], ["trends", "Trends"], ["years", "Year over year"], ["slow", "Slow days"], ["events", "Events"], ["history", "History"]];
  for (const [id, label] of tabs) add(nav, h("button", { type: "button", role: "tab", "aria-selected": String(view === id), class: `tab${view === id ? " on" : ""}`,
    onclick: () => ctx.navigate(id === "log" ? ctx.base : `${ctx.base}/${id}`) }, label));

  const anchor = () => (E.length ? E[E.length - 1].d : C.businessDay());
  const views = { log: logView, trends: trendsView, years: yearsView, slow: slowView, events: eventsView, history: historyView };
  const paint = (views[view] || logView)();

  const stop = ctx.api.watchSales((days, err) => {
    if (err) { failed = true; loaded = true; paint(); return; }
    ({ E, M } = C.index(days)); loaded = true; paint();
  });
  return () => { stop(); cleanups.forEach((f) => f()); };

  /* ---------- shared bits ---------- */
  function notReady(box) {
    if (failed) { add(clear(box), h("p", { class: "modal-err" }, "Couldn't load Sales. The database rules may need updating (see the update notes).")); return true; }
    if (!loaded) { add(clear(box), h("p", { class: "loading" }, "Loading…")); return true; }
    return false;
  }
  function empty(box, msg) {
    add(clear(box), h("div", { class: "sl-card sl-empty" }, h("p", {}, msg),
      view !== "log" ? h("button", { class: "btn primary", type: "button", onclick: () => ctx.navigate(ctx.base) }, "Log a day") : null));
  }
  function card(title, sub, ...kids) {
    return h("div", { class: "sl-card" }, h("h2", {}, title), sub ? h("p", { class: "sl-sub" }, sub) : null, ...kids);
  }
  // A bar row: label · bar · amount · change
  function bar(label, value, max, ch, cls = "") {
    return h("div", { class: `sl-row ${cls}` }, h("span", { class: "sl-lb" }, label),
      h("span", { class: "sl-bar" }, h("i", { style: { width: `${max ? Math.max(2, (value / max) * 100) : 0}%` } })),
      h("span", { class: "sl-v" }, C.usd(value)), h("span", { class: "sl-ch" }, ch));
  }

  /* ---------- Log a day ---------- */
  function logView() {
    const f = {
      d: h("input", { class: "input", type: "date", required: true }),
      s: h("input", { class: "input sl-money", inputmode: "decimal", placeholder: "0.00", autocomplete: "off" }),
      t: h("input", { class: "input", inputmode: "numeric", placeholder: "optional", autocomplete: "off" }),
      e: h("input", { class: "input", list: "sl-events", placeholder: "none — or e.g. Trivia Night", autocomplete: "off", maxlength: "60" }),
      n: h("input", { class: "input", placeholder: "optional — weather, staffing, promo…", autocomplete: "off", maxlength: "200" }),
    };
    const dl = h("datalist", { id: "sl-events" });
    const title = h("h2", {}, "Log a day");
    const saveBtn = h("button", { class: "btn primary sl-save", type: "submit" }, "Save day");
    const msg = h("p", { class: "sl-msg", role: "status" });
    const lbl = (text, input, cls = "") => h("label", { class: `field ${cls}` }, h("span", { class: "field-label" }, text), input);
    const form = h("form", { class: "sl-card sl-form", autocomplete: "off" }, title,
      h("div", { class: "sl-grid" }, lbl("Date", f.d), lbl("Net sales ($)", f.s), lbl("Transactions", f.t), lbl("Event", f.e, "sl-wide"), lbl("Note", f.n, "sl-full")),
      dl, h("div", { class: "sl-acts" }, saveBtn, h("button", { class: "btn ghost", type: "button", onclick: () => { reset(); msg.textContent = ""; } }, "Clear")), msg);
    const live = h("div", { class: "sl-live" });
    add(clear(pane), form, quanticCard(), live);

    let filledFor = null;
    function reset() { f.d.value = C.businessDay(); f.s.value = f.t.value = f.e.value = f.n.value = ""; filledFor = null; label(); }
    function fill(x) { f.d.value = x.d; f.s.value = x.s; f.t.value = x.t || ""; f.e.value = x.e || ""; f.n.value = x.n || ""; filledFor = x.d; label(); }
    function label() {
      const ex = M.has(f.d.value);
      title.textContent = ex ? `Edit ${C.dayLabel(f.d.value)}` : "Log a day";
      saveBtn.textContent = ex ? "Update day" : "Save day";
    }
    f.d.addEventListener("change", () => { const x = M.get(f.d.value); if (x) fill(x); else { if (filledFor) { f.s.value = f.t.value = f.e.value = f.n.value = ""; filledFor = null; } label(); } });
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const d = f.d.value, s = parseFloat(f.s.value.replace(/[$,\s]/g, "")), t = parseInt(f.t.value.replace(/[,\s]/g, ""), 10);
      if (!d) { msg.textContent = "Pick a date."; return; }
      if (!isFinite(s) || s < 0 || s > 1000000) { msg.textContent = "Enter the net sales as a number."; f.s.focus(); return; }
      if (d > C.add(C.businessDay(), 1)) { msg.textContent = "That date is in the future."; return; }
      const typed = f.e.value.trim(), known = eventNames().find((n) => n.toLowerCase() === typed.toLowerCase());
      const row = { d, s: Math.round(s * 100) / 100, t: isFinite(t) && t > 0 ? t : null, e: known || typed, n: f.n.value.trim() };
      const was = M.has(d);
      saveBtn.disabled = true; msg.textContent = "Saving…";
      try {
        await ctx.api.saveSalesDays(ctx.session(), [row]);
        ctx.log(was ? "Updated a day" : "Logged a day", C.dayLabel(d));
        ctx.toast(`${was ? "Updated" : "Saved"} ${C.dayLabel(d)} — ${C.usd2(row.s)}`);
        msg.textContent = ""; reset();
      } catch (e) { msg.textContent = e.message || "Couldn't save. Try again."; }
      saveBtn.disabled = false;
    });

    let first = true;
    return () => {
      if (notReady(live)) return;
      clear(dl); for (const n of eventNames()) dl.append(h("option", { value: n }));
      if (first) { first = false; const want = view === "log" && ctx.sub[1]; if (want && M.has(want)) fill(M.get(want)); else reset(); }
      else label();
      clear(live);
      if (!E.length) { add(live, h("div", { class: "sl-card sl-empty" }, h("p", {}, "No days logged yet. Your trends fill in as you go — or paste in past days from History."))); return; }
      add(live, kpiTiles());
      const recent = E.slice(-7).reverse();
      add(live, card("Last 7 logged days", null, h("ul", { class: "sl-list" }, recent.map((x) => dayItem(x, () => { fill(x); form.scrollIntoView({ behavior: "smooth", block: "start" }); f.s.focus({ preventScroll: true }); })))));
    };
  }

  /* ---------- Quantic report import ---------- */
  // Quantic → Reports → Sale By Date → export CSV. Pick the file here (or paste it in History).
  function quanticCard() {
    const file = h("input", { type: "file", accept: ".csv,text/csv", class: "sl-file", id: "sl-qfile" });
    const pick = h("label", { class: "btn primary sl-pick", for: "sl-qfile" }, "Choose Quantic report");
    const out = h("div", { class: "sl-qout" });
    file.addEventListener("change", async () => {
      const f = file.files && file.files[0];
      if (!f) return;
      try { quanticPreview(await f.text(), out, f.name); } catch { add(clear(out), h("p", { class: "sl-msg" }, "Couldn't read that file.")); }
      file.value = "";
    });
    return h("div", { class: "sl-card sl-quantic" }, h("h2", {}, "Import from Quantic"),
      h("p", { class: "sl-sub" }, "Export the Sale By Date report as CSV, then choose it here. Card and cash are added up per day (net sales, before tax and tips). Events, notes and transaction counts you've already logged stay as they are."),
      file, h("div", { class: "sl-acts" }, pick), out);
  }

  // Shows what the report would change, then saves on "Import".
  function quanticPreview(text, out, fileName) {
    if (!C.isQuantic(text)) { add(clear(out), h("p", { class: "sl-msg" }, "That doesn't look like a Quantic Sale By Date report — the first line should include DATE and NET SALE.")); return; }
    const { days, bad } = C.parseQuantic(text);
    if (!days.length) { add(clear(out), h("p", { class: "sl-msg" }, "No days found in that report.")); return; }
    const today = C.businessDay(), plan = C.planQuantic(days, M, today);
    const writes = [...plan.add, ...plan.change];
    const total = days.filter((x) => x.d < today).reduce((t, x) => t + x.s, 0);
    const line = (n, text) => (n ? h("li", {}, h("b", {}, String(n)), ` ${text}`) : null);
    const btn = h("button", { class: "btn primary", type: "button", disabled: !writes.length }, writes.length ? `Import ${writes.length} day${writes.length > 1 ? "s" : ""}` : "Nothing new");
    const msg = h("p", { class: "sl-msg", role: "status" });
    add(clear(out), h("div", { class: "sl-qprev" },
      h("p", {}, h("b", {}, fileName || "Quantic report"), ` · ${C.dayLabel(days[0].d)} – ${C.dayLabel(days[days.length - 1].d)}`, plan.add.length + plan.change.length + plan.same.length ? ` · ${C.usd2(total)} net` : ""),
      h("ul", { class: "sl-qlist" },
        line(plan.add.length, `new day${plan.add.length > 1 ? "s" : ""} to add`),
        line(plan.change.length, `logged day${plan.change.length > 1 ? "s" : ""} with a different amount — will be updated`),
        line(plan.same.length, `already logged with the same amount — left alone`),
        plan.open.length ? h("li", {}, `${plan.open.map((x) => C.dayLabel(x.d)).join(", ")} skipped — still in progress (import it tomorrow for the full day)`) : null,
        bad.length ? h("li", {}, `${bad.length} line${bad.length > 1 ? "s" : ""} couldn't be read`) : null),
      plan.change.length ? h("details", {}, h("summary", {}, "See the changes"), h("ul", { class: "sl-list" }, plan.change.map((x) =>
        h("li", {}, h("span", {}, h("b", {}, C.dayLabel(x.d))), h("span", { class: "sl-li-r" }, `${C.usd2(x.was)} → ${C.usd2(x.s)}`))))) : null,
      h("div", { class: "sl-acts" }, btn, h("button", { class: "btn ghost", type: "button", onclick: () => clear(out) }, "Cancel")), msg));
    btn.addEventListener("click", async () => {
      btn.disabled = true; msg.textContent = "Importing…";
      try {
        await ctx.api.saveSalesDays(ctx.session(), writes.map(({ was, ...x }) => x));
        ctx.log("Imported Quantic report", `${writes.length} day${writes.length > 1 ? "s" : ""} (${C.shortLabel(days[0].d)} – ${C.shortLabel(days[days.length - 1].d)})`);
        ctx.toast(`Imported ${writes.length} day${writes.length > 1 ? "s" : ""} from Quantic`);
        add(clear(out), h("p", { class: "sl-msg sl-ok" }, `Done — ${plan.add.length} added, ${plan.change.length} updated.`));
      } catch (e) { msg.textContent = e.message || "Import failed."; btn.disabled = false; }
    });
  }

  function kpiTiles() {
    const k = C.kpis(M, anchor());
    const tile = (cls, l, v, ch, vs) => h("div", { class: `sl-kpi ${cls}` }, h("div", { class: "sl-kl" }, l), h("div", { class: "sl-kv" }, v), h("div", { class: "sl-kc" }, change(ch), ` ${vs}`));
    return h("div", { class: "sl-kpis" },
      tile("k1", "Last 7 days", C.usd(k.week.value), k.week.change, "vs prior 7"),
      tile("k2", `${k.month.label} to date`, C.usd(k.month.value), k.month.change, `vs same days in ${k.month.prevLabel}`),
      tile("k3", "Avg per day (30d)", k.perDay.value == null ? "—" : C.usd(k.perDay.value), k.perDay.change, "vs prior 30"),
      tile("k4", "Avg ticket (30d)", k.ticket.value == null ? "—" : C.usd2(k.ticket.value), k.ticket.change, "vs prior 30"),
      tile("k5", `${k.ytd.label} to date`, C.usd(k.ytd.value), k.ytd.change, k.ytd.hasPrev ? `vs same days in ${k.ytd.prevLabel}` : `no ${k.ytd.prevLabel} days logged yet`));
  }

  function dayItem(x, onEdit, extra) {
    return h("li", {},
      h("span", { class: "sl-li-main" }, h("b", {}, C.dayLabel(x.d)), ` · ${C.usd2(x.s)}`, x.t ? ` · ${x.t} tx` : "",
        x.e ? h("span", { class: "sl-ev" }, ` · ${x.e}`) : null, x.n ? h("span", { class: "sl-note" }, x.n) : null),
      h("span", { class: "sl-li-acts" }, onEdit ? h("button", { class: "btn small", type: "button", onclick: onEdit }, "Edit") : null, extra || null));
  }
  function eventNames() { return [...new Set(E.filter((x) => x.e).map((x) => x.e))].sort((a, b) => a.localeCompare(b)); }

  /* ---------- Trends ---------- */
  function trendsView() {
    const box = h("div");
    add(clear(pane), box);
    let svg = null, readout = null, pts = [], X = null;
    function draw() {
      if (!svg) return;
      const W = svg.clientWidth, H = svg.clientHeight;
      if (!W) return;
      const A = anchor(), from = C.add(A, -(range - 1));
      pts = E.filter((x) => x.d >= from && x.d <= A);
      if (pts.length < 2) { svg.innerHTML = `<text class="sl-ax" x="${W / 2}" y="${H / 2}" text-anchor="middle">Log a few days to see the line</text>`; X = null; return; }
      const nar = W < 520, L = nar ? 40 : 52, R = 10, T = 12, B = 24;
      const t0 = +C.dt(pts[0].d), t1 = +C.dt(pts[pts.length - 1].d);
      const raw = Math.max(...pts.map((p) => p.s)) || 1, st = 10 ** Math.floor(Math.log10(raw / 4));
      const step = [1, 2, 2.5, 5, 10].map((k) => k * st).find((k) => raw / k <= 4.5), max = Math.ceil(raw / step) * step;
      const x = (d) => L + ((+C.dt(d) - t0) / (t1 - t0)) * (W - L - R), y = (v) => T + (1 - v / max) * (H - T - B);
      X = { x, y };
      let g = "";
      for (let v = 0; v <= max + 1e-9; v += step) g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="sl-grid-l"/><text class="sl-ax" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v >= 1000 ? "$" + +(v / 1000).toFixed(1) + "k" : "$" + v}</text>`;
      const line = pts.map((p, i) => `${i ? "L" : "M"}${x(p.d).toFixed(1)} ${y(p.s).toFixed(1)}`).join("");
      const area = `${line}L${x(pts[pts.length - 1].d)} ${y(0)}L${x(pts[0].d)} ${y(0)}Z`;
      const avg = C.rolling(M, pts).map((v, i) => `${i ? "L" : "M"}${x(pts[i].d).toFixed(1)} ${y(v).toFixed(1)}`).join("");
      const dots = pts.filter((p) => p.e).map((p) => `<circle cx="${x(p.d)}" cy="${y(p.s)}" r="${nar ? 3.5 : 4.5}" class="sl-dot"/>`).join("");
      const ticks = [pts[0], pts[Math.floor(pts.length / 2)], pts[pts.length - 1]].map((p, i) => `<text class="sl-ax" x="${x(p.d)}" y="${H - 6}" text-anchor="${["start", "middle", "end"][i]}">${C.shortLabel(p.d)}</text>`).join("");
      svg.innerHTML = `<defs><linearGradient id="sl-ga" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#2563eb" stop-opacity=".28"/><stop offset="1" stop-color="#2563eb" stop-opacity=".03"/></linearGradient></defs>${g}
        <path d="${area}" fill="url(#sl-ga)"/><path d="${line}" class="sl-line" stroke-width="${nar ? 2 : 2.5}"/><path d="${avg}" class="sl-avg"/>${dots}${ticks}
        <line id="sl-hv" y1="${T}" y2="${H - B}" class="sl-hv" opacity="0"/><circle id="sl-hd" r="6" class="sl-hd" opacity="0"/>`;
    }
    function pick(ev) {
      if (!X || pts.length < 2) return;
      const r = svg.getBoundingClientRect(), mx = ev.clientX - r.left;
      const p = pts.reduce((a, c) => (Math.abs(X.x(c.d) - mx) < Math.abs(X.x(a.d) - mx) ? c : a));
      const base = C.baseline(E, anchor())[C.weekday(p.d)];
      const hv = svg.querySelector("#sl-hv"), hd = svg.querySelector("#sl-hd");
      hv.setAttribute("x1", X.x(p.d)); hv.setAttribute("x2", X.x(p.d)); hv.setAttribute("opacity", ".4");
      hd.setAttribute("cx", X.x(p.d)); hd.setAttribute("cy", X.y(p.s)); hd.setAttribute("opacity", "1");
      add(clear(readout), h("b", {}, C.dayLabel(p.d)), ` · ${C.usd2(p.s)}`, p.t ? ` · ${p.t} tx` : "", p.e ? h("span", { class: "sl-ev" }, ` · ${p.e}`) : null,
        " · ", change(C.pct(p.s, base.reg)), ` vs a normal ${C.WD[C.weekday(p.d)]}`);
    }
    return () => {
      if (notReady(box)) return;
      if (!E.length) { empty(box, "Nothing logged yet."); return; }
      const A = anchor();
      const rangeBtns = h("div", { class: "sl-range" }, [[30, "30 days"], [90, "90 days"], [365, "1 year"]].map(([v, l]) =>
        h("button", { type: "button", class: `btn small${range === v ? " on" : ""}`, "aria-pressed": String(range === v), onclick: (e) => {
          range = v; e.currentTarget.parentNode.querySelectorAll("button").forEach((b) => { const on = b === e.currentTarget; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); }); draw();
        } }, l)));
      readout = h("div", { class: "sl-readout" }, "Tap the chart for a day's numbers.");
      svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.addEventListener("pointermove", pick); svg.addEventListener("pointerdown", pick);
      const wk = C.weeks(M, A), wmax = Math.max(...wk.map((w) => w.t), 0);
      const mo = C.months(M, A), mmax = Math.max(...mo.map((m) => m.t), 0);
      add(clear(box),
        card("Daily sales", `Through ${C.dayLabel(A)}`, rangeBtns, readout, h("div", { class: "sl-fig" }, svg),
          h("div", { class: "sl-key" }, h("span", {}, h("i", { class: "k-line" }), "Daily sales"), h("span", {}, h("i", { class: "k-avg" }), "7-day average"), h("span", {}, h("i", { class: "k-dot" }), "Event day"))),
        h("div", { class: "sl-two" },
          card("Week over week", "Mon–Sun totals vs the week before. Striped = week in progress (compared with the same days last week).",
            h("div", { class: "sl-rows" }, wk.map((w) => bar(C.shortLabel(w.start), w.t, wmax, w.n ? change(w.change) : "—", w.part ? "part" : "")))),
          card("Month over month", "Monthly totals vs the month before. Striped = month in progress (compared with the same days last month).",
            h("div", { class: "sl-rows" }, mo.map((m) => bar(m.label, m.t, mmax, change(m.change), m.part ? "part" : ""))))));
      if (!cleanups.ro) { const ro = new ResizeObserver(() => draw()); cleanups.ro = ro; cleanups.push(() => ro.disconnect()); }
      cleanups.ro.disconnect(); cleanups.ro.observe(svg);
      draw();
    };
  }

  /* ---------- Year over year ---------- */
  function yearsView() {
    const box = h("div");
    add(clear(pane), box);
    const COLORS = ["#2563eb", "#ff7a1a", "#158a4f", "#8a94a8", "#c99700", "#d23b2f"];
    let svg = null, ro = null;
    const rng = (a, b) => (a === b ? C.shortLabel(a) : `${C.shortLabel(a)} – ${C.shortLabel(b)}`);

    function drawMonths(grid, years) {
      if (!svg) return;
      const W = svg.clientWidth, H = svg.clientHeight;
      if (!W) return;
      const nar = W < 520, L = nar ? 40 : 52, R = 10, T = 12, B = 24;
      const raw = Math.max(1, ...years.flatMap((y) => grid[y].map((m) => m.t))), st = 10 ** Math.floor(Math.log10(raw / 4));
      const step = [1, 2, 2.5, 5, 10].map((k) => k * st).find((k) => raw / k <= 4.5), max = Math.ceil(raw / step) * step;
      const x = (i) => L + (i / 11) * (W - L - R), y = (v) => T + (1 - v / max) * (H - T - B);
      let g = "";
      for (let v = 0; v <= max + 1e-9; v += step) g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="sl-grid-l"/><text class="sl-ax" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v >= 1000 ? "$" + +(v / 1000).toFixed(1) + "k" : "$" + v}</text>`;
      C.MO.forEach((m, i) => { if (!nar || i % 2 === 0) g += `<text class="sl-ax" x="${x(i)}" y="${H - 6}" text-anchor="middle">${m}</text>`; });
      const lines = years.slice().reverse().map((yr) => {
        const c = COLORS[years.indexOf(yr)], pts = grid[yr];
        let d = "", pen = false, dots = "";
        pts.forEach((m, i) => { if (!m.full || m.current) { pen = false; return; } d += `${pen ? "L" : "M"}${x(i).toFixed(1)} ${y(m.t).toFixed(1)}`; pen = true; dots += `<circle cx="${x(i)}" cy="${y(m.t)}" r="3" fill="${c}"/>`; });
        return `<path d="${d}" fill="none" stroke="${c}" stroke-width="${yr === years[0] ? 3 : 2}" stroke-linejoin="round"/>${dots}`;
      }).join("");
      svg.innerHTML = g + lines;
    }

    return () => {
      if (notReady(box)) return;
      if (!E.length) { empty(box, "Nothing logged yet."); return; }
      const A = anchor(), ys = C.yearsWithData(E);
      const rows = C.yoyCompare(E, M, period, A), w = C.yoyWindow(period, A);
      const pickPeriod = (v) => { period = v; paint(); };
      const btns = h("div", { class: "sl-range" }, C.YOY_PERIODS.slice(0, 4).map(([v, l]) =>
        h("button", { type: "button", class: `btn small${period === v ? " on" : ""}`, "aria-pressed": String(period === v), onclick: () => pickPeriod(v) }, l)));
      const sel = h("select", { class: "input sl-select", "aria-label": "Compare a whole month", onchange: (e) => pickPeriod(e.target.value) },
        h("option", { value: "", selected: !period.startsWith("m") }, "A whole month…"),
        C.YOY_PERIODS.slice(4).map(([v, l]) => h("option", { value: v, selected: period === v }, l)));
      add(btns, sel);
      const max = Math.max(...rows.map((r) => r.t), 0);
      const periodName = (C.YOY_PERIODS.find(([v]) => v === period) || [, ""])[1];
      const cmp = card(`${periodName} across years`,
        w.align === "weeks" ? "Lined up by week (52 weeks back) so each weekday compares with the same weekday. Change is vs the year before."
          : "Same calendar dates every year. Change is vs the year before.",
        btns,
        rows.length > 1 ? null : h("p", { class: "sl-callout" }, `Only ${ys[ys.length - 1]} has days logged for this period so far. Import older Quantic reports (any date range) and earlier years show up here.`),
        h("div", { class: "sl-yrows" }, rows.map((r) => h("div", { class: "sl-yrow" },
          bar(String(r.year), r.t, max, change(r.change)),
          h("div", { class: "sl-ymeta" }, `${rng(r.from, r.to)} · ${r.n} of ${r.days} days logged`, r.avg != null ? ` · ${C.usd(r.avg)}/day ` : "", r.avgChange != null ? change(r.avgChange) : null)))),
        rows.some((r) => r.n < r.days) ? h("p", { class: "sl-sub sl-foot" }, "When a year is missing days, its total isn't compared (a gap would look like a drop). The per-day average still is.") : null);

      const yt = C.yearTotals(E, M, A), ymax = Math.max(...yt.map((r) => r.t));
      const byDateLabel = C.shortLabel(A);
      const totals = card("Year totals", `Each full year, and how far along it was by ${byDateLabel}.`,
        h("div", { class: "sl-yrows" }, yt.map((r) => {
          const p = yt.find((x) => x.year === r.prev);
          return h("div", { class: "sl-yrow" },
            bar(String(r.year), r.t, ymax, p && !r.partial && !p.partial ? change(C.pct(r.t, p.t)) : "", r.partial ? "part" : ""),
            h("div", { class: "sl-ymeta" }, `${r.n} days logged${r.firstLogged > `${r.year}-01-01` ? ` from ${C.shortLabel(r.firstLogged)}` : ""}`,
              r.avg != null ? ` · ${C.usd(r.avg)}/day` : "", ` · by ${byDateLabel}: ${C.usd(r.byDate.t)} `, p && p.byDate.n === p.byDate.days && r.byDate.n === r.byDate.days ? change(C.pct(r.byDate.t, p.byDate.t)) : null));
        })),
        yt.some((r) => r.partial) ? h("p", { class: "sl-sub sl-foot" }, "Striped = year not complete (still going, or logging started partway through). Full-year change only shows between complete years.") : null);

      const grid = C.monthGrid(E, M, A), gy = ys.slice(0, 6);
      svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      const head = h("tr", {}, h("th", {}, "Month"), gy.map((y) => h("th", {}, String(y))));
      const body = C.MO.map((m, i) => h("tr", {}, h("th", {}, m), gy.map((y, j) => {
        const c = grid[y][i];
        if (!c.n) return h("td", {}, "—");
        return h("td", {}, C.usd(c.t), c.change != null ? h("span", { class: "sl-cellch" }, change(c.change), c.current ? h("span", { class: "sl-flat" }, " so far") : null)
          : !c.full ? h("span", { class: "sl-cellch sl-flat" }, c.current && c.n === c.days ? "so far" : `${c.n} of ${c.days} days`) : null);
      })));
      const months = card("Month by month", `Monthly totals for each year${ys.length > 6 ? " (the 6 most recent)" : ""}. The chart leaves out the month still going and any month with days missing. Change in the table is vs the same month the year before; this month is compared with the same days last year.`,
        h("div", { class: "sl-key" }, gy.map((y, i) => h("span", {}, h("i", { style: { background: COLORS[i] } }), String(y)))),
        h("div", { class: "sl-fig" }, svg),
        h("div", { class: "sl-scroll" }, h("table", { class: "sl-table" }, h("thead", {}, head), h("tbody", {}, body))));

      add(clear(box), cmp, totals, months);
      if (ro) ro.disconnect();
      ro = new ResizeObserver(() => drawMonths(grid, gy));
      ro.observe(svg);
      if (!cleanups.yo) { cleanups.yo = true; cleanups.push(() => ro && ro.disconnect()); }
      drawMonths(grid, gy);
    };
  }

  /* ---------- Slow days ---------- */
  function slowView() {
    const box = h("div");
    add(clear(pane), box);
    return () => {
      if (notReady(box)) return;
      if (!E.length) { empty(box, "Nothing logged yet."); return; }
      const A = anchor(), base = C.baseline(E, A), order = [1, 2, 3, 4, 5, 6, 0], have = order.filter((w) => base[w].n);
      if (!have.length) { empty(box, "Log a couple of weeks to see weekday patterns."); return; }
      const max = Math.max(...have.map((w) => base[w].all));
      const lo = have.reduce((a, w) => (base[w].all < base[a].all ? w : a)), hi = have.reduce((a, w) => (base[w].all > base[a].all ? w : a));
      const slow = C.slowDays(E, A, base);
      add(clear(box),
        card("Average by weekday", "Last 12 weeks. Red = slowest, green = best. The small number is how many days it's based on.",
          h("div", { class: "sl-rows" }, have.map((w) => bar(C.WD[w], base[w].all, max, h("span", { class: "sl-flat" }, `${base[w].n}d`), w === lo ? "low" : w === hi ? "hi" : ""))),
          h("p", { class: "sl-callout" }, h("b", {}, C.WD[lo]), ` is your slowest day (avg ${C.usd(base[lo].all)}). `, h("b", {}, C.WD[hi]), ` is your best (avg ${C.usd(base[hi].all)}).`)),
        card("Unusually slow days", "Last 60 days, no event, 20% or more under a normal day for that weekday.",
          slow.length ? h("ul", { class: "sl-list" }, slow.map((x) => h("li", {},
            h("span", { class: "sl-li-main" }, h("b", {}, C.dayLabel(x.d)), ` · ${C.usd(x.s)}`, x.n ? h("span", { class: "sl-note" }, x.n) : null),
            h("span", { class: "sl-li-r" }, change(x.change)))))
            : h("p", { class: "sl-flat" }, "No unusually slow days lately.")));
    };
  }

  /* ---------- Events ---------- */
  function eventsView() {
    const box = h("div");
    add(clear(pane), box);
    return () => {
      if (notReady(box)) return;
      const base = C.baseline(E, anchor()), list = C.events(E, base);
      if (!list.length) { empty(box, "No events yet. When you log a day, type the event name (the same name each time) and it shows up here."); return; }
      add(clear(box), h("p", { class: "sl-intro" }, "Lift = how an event day compares with a normal (no-event) day on the same weekday. The change on each row is vs the time before."),
        list.map((G) => {
          const runs = G.runs.slice(0, 10), max = Math.max(...runs.map((r) => r.s));
          return h("div", { class: "sl-card sl-event" },
            h("div", { class: "sl-ev-head" }, h("h2", {}, G.name), h("span", { class: "sl-pill" }, change(G.lift), " lift")),
            h("p", { class: "sl-sub" }, `${G.count} time${G.count > 1 ? "s" : ""} · avg ${C.usd(G.avg)} · last ${C.dayLabel(G.last)}`),
            h("div", { class: "sl-rows" }, runs.map((r) => bar(C.shortLabel(r.d), r.s, max, change(r.change)))));
        }));
    };
  }

  /* ---------- History ---------- */
  function historyView() {
    const box = h("div");
    const imp = h("textarea", { class: "input sl-ta", placeholder: "2026-11-28, 1342.50, 96, Trivia Night\n11/29/2026, 980" });
    const impMsg = h("div", { class: "sl-msg", role: "status" });
    const impBtn = h("button", { class: "btn primary", type: "button", onclick: doImport }, "Import days");
    const exp = h("textarea", { class: "input sl-ta", readonly: true });
    const copyBtn = h("button", { class: "btn", type: "button", onclick: async () => {
      try { await navigator.clipboard.writeText(exp.value); copyBtn.textContent = "Copied"; } catch { exp.select(); copyBtn.textContent = "Selected — copy it"; }
    } }, "Copy");
    const list = h("div");
    const tools = h("div", {},
      manage ? h("details", { class: "sl-card sl-details" }, h("summary", {}, "Paste in past days"),
        h("p", { class: "sl-sub" }, "One day per line: date, sales, transactions, event, note. Only date and sales are needed. A pasted Quantic Sale By Date report works too. Dates like 2026-11-28 or 11/28/2026. A date that's already logged gets overwritten."),
        imp, h("div", { class: "sl-acts" }, impBtn), impMsg) : null,
      h("details", { class: "sl-card sl-details" }, h("summary", {}, "Copy all days (CSV)"), exp, h("div", { class: "sl-acts" }, copyBtn)));
    add(clear(pane), list, tools);

    async function doImport() {
      if (C.isQuantic(imp.value)) { quanticPreview(imp.value, impMsg, "Pasted Quantic report"); imp.value = ""; return; }
      const { rows, bad } = C.parseImport(imp.value);
      if (!rows.length) { impMsg.textContent = bad.length ? `Couldn't read any lines. First problem: "${bad[0].slice(0, 40)}"` : "Nothing to import."; return; }
      const over = rows.filter((r) => M.has(r.d)).length;
      if (over && !(await confirm("Overwrite days?", `${over} of these ${rows.length} days are already logged. Replace them with the pasted numbers?`, "Replace", "primary"))) return;
      impBtn.disabled = true; impMsg.textContent = "Importing…";
      try {
        await ctx.api.saveSalesDays(ctx.session(), rows);
        ctx.log("Imported days", `${rows.length} day${rows.length > 1 ? "s" : ""}`);
        imp.value = "";
        impMsg.textContent = `Imported ${rows.length} day${rows.length > 1 ? "s" : ""}.` + (bad.length ? ` Skipped ${bad.length} line${bad.length > 1 ? "s" : ""} I couldn't read (first: "${bad[0].slice(0, 40)}").` : "");
      } catch (e) { impMsg.textContent = e.message || "Import failed."; }
      impBtn.disabled = false;
    }
    async function del(x) {
      if (!(await confirm("Delete this day?", `${C.dayLabel(x.d)} — ${C.usd2(x.s)}. This can't be undone.`, "Delete"))) return;
      try { await ctx.api.deleteSalesDay(x.d); ctx.log("Deleted a day", C.dayLabel(x.d)); ctx.toast(`Deleted ${C.dayLabel(x.d)}`); }
      catch (e) { ctx.toast(e.message || "Couldn't delete.", "err"); }
    }
    return () => {
      if (notReady(list)) return;
      exp.value = C.toCsv(E);
      const rows = E.slice().reverse();
      add(clear(list), card(`${E.length} logged day${E.length === 1 ? "" : "s"}`, E.length ? `${C.dayLabel(E[0].d)} – ${C.dayLabel(E[E.length - 1].d)}` : "Nothing logged yet.",
        rows.length ? h("ul", { class: "sl-list" }, rows.slice(0, histN).map((x) => dayItem(x, () => ctx.navigate(`${ctx.base}/log/${x.d}`),
          manage ? h("button", { class: "btn small ghost", type: "button", onclick: () => del(x) }, "Delete") : null))) : null,
        rows.length > histN ? h("button", { class: "btn", type: "button", onclick: () => { histN += 60; paint(); } }, "Show more") : null));
    };
  }
}
