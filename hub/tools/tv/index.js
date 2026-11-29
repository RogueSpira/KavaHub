// TV Screens: everything the TVs in the bar show (the board itself lives at /board/).
//   #/tool/tv                   Today — tap who's opening and closing
//   #/tool/tv/events            Events (with repeats and flyers)
//   #/tool/tv/content[/<id>]    Slide content: Who's Working roster, happy hour, specials, ticker…
//   #/tool/tv/screens           Manage: which slides each TV shows, order, timing, colors
//   #/tool/tv/perms             Manage: which roles may change each part
//   #/tool/tv/import            Manage: one-time move from the old Google Sheets
// Use = see today, and change the parts your role is given in Permissions (Who's Working by default).
// Manage = change everything.
import { h, clear, modal, confirm, field, seg } from "../../js/ui.js";
import { shrinkImage } from "../../js/images.js";
import {
  SECTIONS, sectionById, SLIDES, slideById, DEFAULT_PERMS, withDefaults, crewFor, businessKey, businessDate, keyOf,
  dateOfKey, WEEKDAYS, NTH, occurrences, repeatLabel, isRecurring, okImage, timeMinutes, fmtTime, monthKey, themeFor,
} from "../../js/tv-shared.js";
import { levelFor } from "../../js/perms.js";
import { topperOf, topperStyle, validHat, clamp, TOPPERS, DEFAULT_TOPPER, MANNY_SPOT } from "../../js/hat.js";

const BOARD = "/board/";
// Like el.append, but skips empty bits (null/false) and flattens lists.
const add = (el, ...kids) => { el.append(...kids.flat(Infinity).filter((k) => k != null && k !== false)); return el; };

export function mount(el, ctx) {
  const manage = ctx.level >= 2;
  const [view = "today", arg] = ctx.sub;
  let tv = null, failed = false, paintView = () => {};

  const roleId = () => ctx.session()?.me?.roleId;
  // Mirrors the database rules: Manage → everything; otherwise the roles ticked in Permissions
  // (before Permissions is ever saved, anyone with Use can change Who's Working).
  const canEdit = (section) => manage || (ctx.level >= 1 && (tv?.config ? (tv.config.perms?.[section] || []).includes(roleId()) : section === "crew"));
  const store = { get tv() { return tv; }, get failed() { return failed; }, canEdit, manage };

  const nav = h("nav", { class: "tabs", role: "tablist" });
  const pane = h("section", { class: "pane" });
  add(el, nav, pane);

  function tabs() {
    const t = [["today", "Today"]];
    if (tv && canEdit("events")) t.push(["events", "Events"]);
    if (tv && SECTIONS.some((s) => s.id !== "events" && canEdit(s.id))) t.push(["content", "Slides"]);
    if (manage) t.push(["screens", "Screens"], ["perms", "Permissions"], ["import", "Import"]);
    return t;
  }
  function paintNav() {
    const t = tabs();
    clear(nav);
    if (t.length < 2) { nav.hidden = true; return; }
    nav.hidden = false;
    for (const [id, label] of t) add(nav, h("button", { type: "button", role: "tab", "aria-selected": String(view === id), class: `tab${view === id ? " on" : ""}`,
      onclick: () => ctx.navigate(id === "today" ? ctx.base : `${ctx.base}/${id}`) }, label));
  }
  paintNav();

  if (view === "events") paintView = guard(pane, store, () => canEdit("events"), () => eventsView(pane, ctx, store));
  else if (view === "content" && arg) paintView = guard(pane, store, () => canEdit(arg) && sectionById(arg), () => (arg === "crew" ? crewEditor : sectionEditor)(pane, ctx, store, arg));
  else if (view === "content") paintView = guard(pane, store, () => true, () => contentList(pane, ctx, store));
  else if (manage && view === "screens") paintView = guard(pane, store, () => true, () => screensView(pane, ctx, store));
  else if (manage && view === "perms") paintView = guard(pane, store, () => true, () => permsView(pane, ctx, store));
  else if (manage && view === "import") paintView = guard(pane, store, () => true, () => importView(pane, ctx, store));
  else paintView = todayView(pane, ctx, store);
  paintView();
  // Subscribe last: the demo backend answers straight away.
  const stop = ctx.api.watchTv((data, err) => { if (err) failed = true; tv = data || {}; paintNav(); paintView(); });
  return () => stop();
}

// Waits for the data, checks access, then builds the view once and hands over its paint().
function guard(pane, store, allowed, make) {
  let inner = null;
  return () => {
    if (inner) return inner();
    clear(pane);
    if (store.failed) { add(pane, h("p", { class: "modal-err" }, "Couldn't load the TV settings. The database rules may need updating.")); return; }
    if (!store.tv) { add(pane, h("p", { class: "loading" }, "Loading…")); return; }
    if (!allowed()) { add(pane, h("p", { class: "muted empty" }, "You don't have access to change this part of the TVs.")); return; }
    inner = make() || (() => {});
    inner();
  };
}
const nameOf = (ctx) => ctx.session()?.me?.name || "Someone";
const saved = (ctx, what) => { ctx.toast("Saved — the TVs update in a few seconds"); ctx.log("Changed TV content", what); };
const fail = (ctx, e) => ctx.toast(e?.message?.includes("permission") ? "You don't have access to change that." : (e?.message || "Couldn't save."), "err");

function boardLinks(tv) {
  const screens = Object.entries(tv?.config?.screens || {});
  const links = screens.length ? screens.map(([id, s]) => [`${BOARD}?tv=${encodeURIComponent(id)}`, `📺 ${s.name || `TV ${id}`}`]) : [[BOARD, "📺 Open the TV board"]];
  return h("div", { class: "tv-links" }, links.map(([href, label]) => h("a", { class: "btn small ghost", href, target: "_blank", rel: "noopener" }, label, " ↗")));
}

/* ======================================================================
   Photo picker used everywhere: shows the picture, Upload / Remove.
   ====================================================================== */
function photoInput(ctx, value, onChange, { label = "Add photo", round = false } = {}) {
  const wrap = h("div", { class: "tv-photo" });
  const fileIn = h("input", { type: "file", accept: "image/*", hidden: true, onchange: async (e) => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    status.textContent = "Uploading…"; btn.disabled = true;
    try { const src = await ctx.api.uploadImage("tv", await shrinkImage(f)); value = src; onChange(src); paint(); }
    catch (err) { status.textContent = `Couldn't upload: ${err.message}`; }
    btn.disabled = false;
  } });
  const status = h("span", { class: "muted small" });
  const btn = h("button", { class: "btn small", type: "button", onclick: () => fileIn.click() });
  function paint() {
    status.textContent = "";
    btn.textContent = value ? "Change" : `📷 ${label}`;
    add(clear(wrap), 
      okImage(value) ? h("img", { class: `tv-thumb${round ? " round" : ""}`, src: value, alt: "" }) : h("div", { class: `tv-thumb empty${round ? " round" : ""}` }, "🖼️"),
      h("div", { class: "tv-photo-btns" }, btn, value ? h("button", { class: "btn small ghost", type: "button", onclick: () => { value = ""; onChange(""); paint(); } }, "Remove") : null, status),
      fileIn);
  }
  paint();
  return wrap;
}
const avatar = (p, cls = "") => (p && okImage(p.photo)
  ? h("img", { class: `tv-face-img ${cls}`, src: p.photo, alt: "" })
  : h("span", { class: `tv-face-img initial ${cls}` }, p ? (p.name || "?")[0].toUpperCase() : "—"));

/* ======================================================================
   TODAY — who's opening and closing (one tap), and what's on tonight
   ====================================================================== */
function todayView(pane, ctx, store) {
  return () => {
    clear(pane);
    if (store.failed) { add(pane, h("p", { class: "modal-err" }, "Couldn't load the TV settings. The database rules may need updating.")); return; }
    const tv = store.tv;
    if (!tv) { add(pane, h("p", { class: "loading" }, "Loading…")); return; }
    const key = businessKey(), crew = withDefaults("crew", tv.crew), now = crewFor(tv.crew);
    const day = dateOfKey(key), edit = store.canEdit("crew");
    const todayEntry = crew.days?.[key];
    const weekly = crew.weekly?.[day.getDay()] || {};

    add(pane, h("h2", { class: "cl-date" }, `Today · ${day.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" })}`));
    if (!crew.roster.length) {
      add(pane, h("div", { class: "card empty-card" }, h("p", {}, "No kavatenders have been added to the TVs yet."),
        edit ? h("button", { class: "btn primary", type: "button", onclick: () => ctx.navigate(`${ctx.base}/content/crew`) }, "Add kavatenders") : null));
    } else {
      add(pane, h("p", { class: "muted tv-lead" }, edit ? "Tap a face to change who the TVs show today. It goes back to the weekly schedule tomorrow." : "Who the TVs show today."));
      const grid = h("div", { class: "tv-slots" });
      for (const [slot, label] of [["opener", "☀️ Opening"], ["closer", "🌙 Closing"]]) {
        const cur = now[slot];
        const fromToday = todayEntry && todayEntry[slot] !== undefined;
        add(grid, h("div", { class: "card tv-slot" },
          h("div", { class: "tv-slot-head" }, h("span", { class: "tv-slot-label" }, label),
            h("span", { class: "muted small" }, fromToday ? `Changed by ${todayEntry.by || "someone"}` : "Weekly schedule")),
          h("div", { class: "tv-slot-now" }, avatar(cur, "big"), h("span", { class: "tv-slot-name" }, cur ? cur.name : "Nobody")),
          edit ? h("div", { class: "tv-faces" },
            crew.roster.map((p) => h("button", { type: "button", class: `tv-face${cur?.id === p.id ? " on" : ""}`, "aria-pressed": String(cur?.id === p.id),
              onclick: () => setSlot(slot, p.id, p.name) }, avatar(p), h("span", {}, p.name))),
            h("button", { type: "button", class: `tv-face${!cur ? " on" : ""}`, onclick: () => setSlot(slot, null, "nobody") }, h("span", { class: "tv-face-img initial" }, "—"), h("span", {}, "Nobody"))) : null));
      }
      add(pane, grid);
      if (edit && todayEntry) add(pane, h("button", { class: "btn ghost small tv-reset", type: "button", onclick: resetToday }, "↺ Go back to the weekly schedule for today"));
    }

    // What's on tonight / next
    const occ = occurrences(withDefaults("events", tv.events).items, businessDate(), 14);
    const tonight = occ.filter((o) => o.key === key), next = occ.find((o) => o.key !== key);
    add(pane, h("div", { class: "card tv-tonight" },
      h("h3", {}, "On the TVs"),
      tonight.length ? tonight.map((o) => h("p", {}, h("b", {}, "Tonight: "), `${o.ev.title}${o.ev.time ? ` · ${o.ev.time}` : ""}`)) : h("p", { class: "muted" }, "Nothing on tonight."),
      next ? h("p", { class: "muted" }, `Next: ${next.ev.title} · ${next.date.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}`) : null),
      boardLinks(tv));

    async function setSlot(slot, id, name) {
      const entry = { opener: todayEntry?.opener !== undefined ? todayEntry.opener : (weekly.opener || null),
        closer: todayEntry?.closer !== undefined ? todayEntry.closer : (weekly.closer || null),
        [slot]: id, by: nameOf(ctx), at: new Date().toISOString() };
      try {
        await ctx.api.mergeTv("crew", { days: { [key]: entry } });
        ctx.toast(`${slot === "opener" ? "Opening" : "Closing"}: ${id ? name : "nobody"}`);
        ctx.log("Changed today's crew", `${slot === "opener" ? "Opening" : "Closing"}: ${id ? name : "nobody"}`);
        // Tidy up changes older than two weeks.
        const old = Object.keys(crew.days || {}).filter((k) => k < keyOf(new Date(day.getTime() - 14 * 864e5)));
        for (const k of old) ctx.api.clearTvField("crew", `days.${k}`).catch(() => {});
      } catch (e) { fail(ctx, e); }
    }
    async function resetToday() {
      try { await ctx.api.clearTvField("crew", `days.${key}`); ctx.toast("Back to the weekly schedule"); ctx.log("Changed today's crew", "Back to the weekly schedule"); }
      catch (e) { fail(ctx, e); }
    }
  };
}

/* ======================================================================
   EVENTS
   ====================================================================== */
const to24 = (t) => { if (!t) return ""; const m = timeMinutes(t); return m >= 24 * 60 ? "" : `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
const newId = (title) => `${String(title || "event").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "event"}-${Math.random().toString(36).slice(2, 7)}`;

function eventsView(pane, ctx, store) {
  let showPast = false;
  const paint = () => {
    const items = withDefaults("events", store.tv.events).items || [];
    const todayKey = businessKey();
    const recurring = items.filter(isRecurring).sort((a, b) => ((+a.weekday + 6) % 7) - ((+b.weekday + 6) % 7) || timeMinutes(a.time) - timeMinutes(b.time));
    const once = items.filter((e) => e.repeat === "once").sort((a, b) => (a.date || "").localeCompare(b.date || "") || timeMinutes(a.time) - timeMinutes(b.time));
    const upcoming = once.filter((e) => (e.date || "") >= todayKey), past = once.filter((e) => (e.date || "") < todayKey).reverse();
    const next = Object.fromEntries(occurrences(items, businessDate(), 70).reverse().map((o) => [o.ev.id, o.date]));

    // One event entry → everything else: a reel or a menu, already filled in from this event.
    const canReel = levelFor(ctx.session(), "reels") >= 1, canMenu = levelFor(ctx.session(), "menus") >= 1;
    const makers = (e) => (e.active === false || (e.repeat === "once" && (e.date || "") < todayKey) || !(canReel || canMenu) ? null
      : h("div", { class: "tv-ev-makers" },
        canReel ? h("button", { class: "btn small ghost", type: "button", title: "Make a reel for this event", onclick: () => ctx.navigate(`#/tool/reels/event/${encodeURIComponent(e.id)}`) }, "🎬 Reel") : null,
        canMenu ? h("button", { class: "btn small ghost", type: "button", title: "Make a menu for this event", onclick: () => ctx.navigate(`#/tool/menus/new/express/event/${encodeURIComponent(e.id)}`) }, "🧾 Menu") : null));
    const row = (e) => h("div", { class: "tv-ev-wrap" }, rowBtn(e), makers(e));
    const rowBtn = (e) => h("button", { type: "button", class: `row tv-ev${e.active === false ? " row-off" : ""}`, onclick: () => editEvent(ctx, store, e) },
      okImage(e.image) ? h("img", { class: "tv-ev-thumb", src: e.image, alt: "" }) : h("span", { class: "tv-ev-thumb empty" }, "📅"),
      h("span", { class: "row-main" },
        h("span", { class: "row-title" }, e.title, e.featured ? h("span", { class: "chip chip-ok" }, "Own slide") : null, e.active === false ? h("span", { class: "chip chip-off" }, "Off") : null),
        e.featured ? h("span", { class: "muted small" }, themeFor(e, businessDate()) ? `This month's theme: ${themeFor(e, businessDate())}` : "No theme set for this month") : null,
        h("span", { class: "row-sub" }, [repeatLabel(e), e.time, e.banner].filter(Boolean).join(" · ")),
        isRecurring(e) && next[e.id] && e.active !== false ? h("span", { class: "muted small" }, `Next: ${next[e.id].toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}`) : null),
      h("span", { class: "row-go" }, "›"));

    add(clear(pane), 
      h("div", { class: "pane-head" }, h("p", { class: "muted" }, "Everything on the Tonight, Every Week, Up Next and Calendar slides."),
        h("button", { class: "btn primary", type: "button", onclick: () => editEvent(ctx, store, null) }, "+ New event")),
      h("h3", { class: "tv-h3" }, "Repeating"),
      recurring.length ? h("div", { class: "rows" }, recurring.map(row)) : h("p", { class: "muted small" }, "No weekly or monthly events."),
      h("h3", { class: "tv-h3" }, "Coming up"),
      upcoming.length ? h("div", { class: "rows" }, upcoming.map(row)) : h("p", { class: "muted small" }, "No one-time events coming up."),
      past.length ? h("div", { class: "tv-past" },
        h("button", { class: "btn ghost small", type: "button", onclick: () => { showPast = !showPast; paint(); } }, showPast ? "Hide past events" : `Show past events (${past.length})`),
        showPast ? [h("div", { class: "rows" }, past.map(row)),
          h("button", { class: "btn small ghost", type: "button", onclick: async () => {
            if (!(await confirm(`Delete ${past.length} past event${past.length === 1 ? "" : "s"}?`, "They're already off the TVs. This just tidies the list.", "Delete"))) return;
            try { await ctx.api.saveTv("events", { items: (withDefaults("events", store.tv.events).items || []).filter((e) => !(e.repeat === "once" && (e.date || "") < todayKey)) }); saved(ctx, "Cleared past events"); }
            catch (e) { fail(ctx, e); }
          } }, "Delete past events")] : null) : null);
  };
  return paint;
}

async function editEvent(ctx, store, ev) {
  const e = ev ? structuredClone(ev) : { repeat: "once", date: businessKey(), weekday: 4, nth: 1, time: "8:00 PM", active: true };
  const title = h("input", { class: "input", maxlength: "80", value: e.title || "", placeholder: "e.g. Trivia Night" });
  const date = h("input", { class: "input", type: "date", value: e.date || businessKey() });
  const wd = h("select", { class: "input" }, WEEKDAYS.map((w, i) => h("option", { value: i, selected: Number(e.weekday) === i }, w)));
  const nth = h("select", { class: "input" }, [1, 2, 3, 4, -1].map((n) => h("option", { value: n, selected: Number(e.nth ?? 1) === n }, NTH[n])));
  const time = h("input", { class: "input", type: "time", value: to24(e.time) });
  const banner = h("input", { class: "input", maxlength: "40", value: e.banner || "", placeholder: "Short tag, e.g. Live Music" });
  const details = h("textarea", { class: "input textarea", rows: "3", maxlength: "400", placeholder: "Theme, prizes, what to bring…" }, e.details || "");
  const host = h("input", { class: "input", maxlength: "60", value: e.host || "", placeholder: "Optional" });
  const from = h("input", { class: "input", type: "date", value: e.from || "" });
  const until = h("input", { class: "input", type: "date", value: e.until || "" });
  let image = e.image || "", active = e.active !== false, repeat = e.repeat || "once", featured = !!e.featured;

  // Featured: its own slide with a theme for each month (Trivia).
  const today = businessDate(), thisM = monthKey(today), nextD = new Date(today.getFullYear(), today.getMonth() + 1, 1), nextM = monthKey(nextD);
  const mName = (d) => d.toLocaleDateString([], { month: "long" });
  const themes = { ...(e.themes || {}) };
  const themeNow = h("input", { class: "input", maxlength: "80", value: themes[thisM] || "", placeholder: "e.g. Trailer Trash Night" });
  const themeNext = h("input", { class: "input", maxlength: "80", value: themes[nextM] || "", placeholder: "Optional — switches over on the 1st" });
  const themeNote = h("input", { class: "input", maxlength: "160", value: e.themeNote ?? "", placeholder: "e.g. The last Thursday each month is a costume party — dress the theme!" });
  const lastNote = h("input", { class: "input", maxlength: "160", value: e.lastNote ?? "", placeholder: "e.g. Tonight is the costume party — come dressed for the theme!" });
  const featBox = h("div", { class: "form" });
  function paintFeat() {
    add(clear(featBox), featured ? [
      h("div", { class: "tv-two" }, field(`${mName(today)}'s theme`, themeNow), field(`${mName(nextD)}'s theme`, themeNext)),
      field("Line under the theme", themeNote),
      repeat !== "once" ? field("Line on the last one of the month (that night only)", lastNote) : null,
    ] : null);
  }
  paintFeat();

  const whenBox = h("div", { class: "form" });
  function paintWhen() {
    add(clear(whenBox), 
      repeat === "once" ? field("Date", date) : null,
      repeat === "monthly" ? h("div", { class: "tv-two" }, field("Which", nth), field("Day", wd)) : null,
      repeat === "weekly" ? field("Day", wd) : null,
      repeat !== "once" ? h("div", { class: "tv-two" }, field("Starts (optional)", from), field("Ends (optional)", until)) : null);
  }
  paintWhen();
  const body = h("div", { class: "form" },
    field("Title", title),
    field("How often", seg([{ value: "once", label: "One time" }, { value: "weekly", label: "Every week" }, { value: "monthly", label: "Once a month" }], repeat, (v) => { repeat = v; paintWhen(); })),
    whenBox,
    h("div", { class: "tv-two" }, field("Time", time), field("Tag", banner)),
    field("Details", details, "Wrap words in **double stars** to make them gold on the TV."),
    field("Host", host),
    field("Own slide with a monthly theme", seg([{ value: true, label: "Yes" }, { value: false, label: "No" }], featured, (v) => { featured = v; paintFeat(); }),
      "For Trivia: it gets its own slide each rotation and stays off Tonight, Up Next and Every Week, so it only shows once."),
    featBox,
    field("Flyer or photo", photoInput(ctx, image, (v) => { image = v; }, { label: "Add flyer" })),
    field("Show on the TVs", seg([{ value: true, label: "On" }, { value: false, label: "Off", cls: "danger" }], active, (v) => { active = v; })));

  const actions = [];
  if (ev) actions.push({ label: "Delete", kind: "ghost", onClick: async () => {
    if (!(await confirm(`Delete “${ev.title}”?`, "It comes off the TVs right away.", "Delete"))) return false;
    await writeEvents(ctx, store, (items) => items.filter((x) => x.id !== ev.id));
    ctx.log("Deleted event", ev.title); ctx.toast("Event deleted");
    return true;
  } });
  actions.push({ label: "Cancel", kind: "ghost", value: false }, { label: ev ? "Save" : "Add event", kind: "primary", onClick: async () => {
    const t = title.value.trim();
    if (!t) throw new Error("Give the event a title.");
    if (repeat === "once" && !date.value) throw new Error("Pick a date.");
    if (repeat !== "once" && from.value && until.value && until.value < from.value) throw new Error("The end date is before the start date.");
    const out = { id: ev?.id || newId(t), title: t, repeat, active };
    if (repeat === "once") out.date = date.value;
    else { out.weekday = Number(wd.value); if (repeat === "monthly") out.nth = Number(nth.value); if (from.value) out.from = from.value; if (until.value) out.until = until.value; }
    if (time.value) out.time = fmtTime(time.value);
    for (const [k, inp] of [["banner", banner], ["details", details], ["host", host]]) if (inp.value.trim()) out[k] = inp.value.trim();
    if (image) out.image = image;
    if (featured) {
      out.featured = true;
      // Keep last month's and later themes; drop older ones.
      const keep = Object.fromEntries(Object.entries(themes).filter(([k, v]) => v && k >= monthKey(new Date(today.getFullYear(), today.getMonth() - 1, 1))));
      for (const [k, inp] of [[thisM, themeNow], [nextM, themeNext]]) { if (inp.value.trim()) keep[k] = inp.value.trim(); else delete keep[k]; }
      out.themes = keep;
      if (themeNote.value.trim()) out.themeNote = themeNote.value.trim();
      if (repeat !== "once" && lastNote.value.trim()) out.lastNote = lastNote.value.trim();
    }
    await writeEvents(ctx, store, (items) => (ev ? items.map((x) => (x.id === ev.id ? out : x)) : [...items, out]));
    ctx.log(ev ? "Edited event" : "Added event", t); ctx.toast(ev ? "Saved — the TVs update in a few seconds" : "Event added");
    return true;
  } });
  await modal({ title: ev ? "Edit event" : "New event", body, actions, wide: true });
}
// Always starts from the latest list, so two people editing different events don't undo each other.
async function writeEvents(ctx, store, change) {
  const items = withDefaults("events", store.tv.events).items || [];
  await ctx.api.saveTv("events", { items: change(items) });
}

/* ======================================================================
   SLIDES (content) — list of parts this person may change
   ====================================================================== */
function contentList(pane, ctx, store) {
  return () => {
    const tv = store.tv;
    const summary = {
      crew: () => `${withDefaults("crew", tv.crew).roster.length} kavatenders`,
      happyhour: () => `${(withDefaults("happyhour", tv.happyhour).slots || []).length} times a day`,
      specials: () => `${withDefaults("specials", tv.specials).items.length} specials`,
      signature: () => `${withDefaults("signature", tv.signature).items.length} drinks`,
      products: () => `${withDefaults("products", tv.products).items.length} botanicals`,
      community: () => { const c = withDefaults("community", tv.community); return [c.driveFolder ? "Google Drive folder" : "", c.photos.length ? `${c.photos.length} added here` : ""].filter(Boolean).join(" + ") || "No photos"; },
      ticker: () => `${withDefaults("ticker", tv.ticker).items.length} messages`,
      welcome: () => withDefaults("welcome", tv.welcome).headline || "",
      qr: () => (withDefaults("qr", tv.qr).url || "").replace(/^https?:\/\//, ""),
    };
    const list = SECTIONS.filter((s) => s.id !== "events" && store.canEdit(s.id));
    add(clear(pane), h("div", { class: "rows" }, list.map((s) => h("button", { type: "button", class: "row", onclick: () => ctx.navigate(`${ctx.base}/content/${s.id}`) },
      h("span", { class: "tv-sec-icon" }, s.icon),
      h("span", { class: "row-main" }, h("span", { class: "row-title" }, s.name), h("span", { class: "row-sub" }, summary[s.id]?.() || s.blurb)),
      h("span", { class: "row-go" }, "›")))));
  };
}

/* ---------------- Who's Working: roster + weekly pattern ---------------- */
function crewEditor(pane, ctx, store) {
  const start = withDefaults("crew", store.tv.crew);
  const roster = structuredClone(start.roster || []);
  const weekly = structuredClone(start.weekly || {});
  const rosterBox = h("div", { class: "tv-items" }), weekBox = h("div", { class: "tv-week" });
  const save = h("button", { class: "btn primary", type: "button", onclick: doSave }, "Save");

  // Head spots for the photo topper (Santa hat, party hat…): found automatically from each person's
  // face, then fixable by hand. Which graphic shows is set in Screens → Photo toppers.
  const hatNote = h("p", { class: "muted small tv-lead" });
  async function autoHat(p) {
    if (!p.photo || !okImage(p.photo)) return;
    p.hatState = "finding"; paintRoster();
    try {
      const { findHat } = await import("../../js/facefind.js");
      const hat = await findHat(p.photo);
      p.hat = hat; p.hatState = hat ? "auto" : "none"; p.hatChanged = true;
    } catch (e) { console.warn("[tv] face finder", e); p.hatState = "none"; }
    paintRoster(); paintHatNote();
  }
  function paintHatNote() {
    const n = roster.filter((p) => p.hatChanged).length;
    hatNote.textContent = n ? `🎩 Hats placed for ${n} ${n === 1 ? "person" : "people"}. Check them with the 🎩 button, then tap Save.` : "";
  }
  function hatButton(p) {
    if (!p.photo) return null;
    const label = p.hatState === "finding" ? "🎩 Finding face…" : p.hatState === "none" ? "🎩 Place hat" : validHat(p.hat) ? "🎩 Hat" : "🎩 Place hat";
    return h("button", { class: `btn small ghost tv-hat-btn${p.hatState === "none" ? " warn" : ""}`, type: "button", disabled: p.hatState === "finding", onclick: () => editHat(p) }, label);
  }
  async function editHat(p) {
    let hat = validHat(p.hat) ? { ...p.hat } : { x: 50, y: 22, w: 40, r: 0 };
    const tp = topperOf(store.tv.config?.topper);
    const hatImg = h("img", { class: "tv-hat", src: tp.src || TOPPERS.santa.src, alt: "", draggable: "false" });
    const stage = h("div", { class: "tv-hat-stage" }, h("img", { class: "tv-hat-photo", src: p.photo, alt: "", draggable: "false" }), hatImg);
    const note = h("p", { class: "muted small" });
    const size = h("input", { type: "range", min: "15", max: "140", step: "1", value: hat.w, oninput: (e) => { hat.w = +e.target.value; paint(); } });
    const tilt = h("input", { type: "range", min: "-40", max: "40", step: "1", value: hat.r || 0, oninput: (e) => { hat.r = +e.target.value; paint(); } });
    const paint = () => Object.assign(hatImg.style, topperStyle(hat, tp.src ? tp : topperOf({ graphic: "santa" })));
    const say = (st) => { note.textContent = st === "auto" ? "Placed automatically. Drag it if it's off." : st === "none" ? "Couldn't find a face in this photo. Drag the hat onto their head." : "Drag the hat onto their head. Use the sliders for size and tilt."; };
    // Drag: pointer moves turn into % of the frame.
    let drag = null;
    hatImg.addEventListener("pointerdown", (e) => { e.preventDefault(); hatImg.setPointerCapture(e.pointerId); const r = stage.getBoundingClientRect(); drag = { sx: e.clientX, sy: e.clientY, x: hat.x, y: hat.y, w: r.width, h: r.height }; });
    hatImg.addEventListener("pointermove", (e) => { if (!drag) return; hat.x = clamp(drag.x + ((e.clientX - drag.sx) / drag.w) * 100, -20, 120); hat.y = clamp(drag.y + ((e.clientY - drag.sy) / drag.h) * 100, -20, 120); paint(); });
    const end = () => { drag = null; };
    hatImg.addEventListener("pointerup", end); hatImg.addEventListener("pointercancel", end);
    const again = h("button", { class: "btn small", type: "button", onclick: async (e) => {
      const b = e.currentTarget; b.disabled = true; note.textContent = "Looking for the face…";
      try {
        const { findHat } = await import("../../js/facefind.js");
        const found = await findHat(p.photo);
        if (found) { hat = { ...found }; size.value = hat.w; tilt.value = hat.r; paint(); }
        say(found ? "auto" : "none");
      } catch { note.textContent = "The face finder didn't load. Place the hat by hand."; }
      b.disabled = false;
    } }, "🔍 Find the face again");
    paint(); say(p.hatState === "none" ? "none" : validHat(p.hat) && p.hat.auto ? "auto" : "");
    const ok = await modal({ title: `Hat spot · ${p.name || "Kavatender"}`, body: h("div", { class: "tv-hat-edit" }, stage, note,
      field("Size", size), field("Tilt", tilt), h("div", { class: "tv-hat-actions" }, again),
      h("p", { class: "muted small" }, `Showing the ${tp.name.toLowerCase()}. Any topper you pick later sits in this same spot. Saved when you tap Save on this page.`)),
      actions: [{ label: "Cancel", kind: "ghost", value: false }, { label: "Use this", kind: "primary", value: true }] });
    if (!ok) return;
    p.hat = { x: hat.x, y: hat.y, w: hat.w, r: hat.r || 0, auto: false }; p.hatState = ""; p.hatChanged = true;
    paintRoster(); paintHatNote();
  }

  function paintRoster() {
    clear(rosterBox);
    roster.forEach((p, i) => add(rosterBox, h("div", { class: "card tv-item tv-person" },
      photoInput(ctx, p.photo, (v) => { p.photo = v; p.hat = null; p.hatState = ""; if (v) autoHat(p); else paintRoster(); }, { round: true }),
      h("input", { class: "input", maxlength: "30", value: p.name || "", placeholder: "Name", oninput: (e) => { p.name = e.target.value; paintWeek(); } }),
      hatButton(p),
      h("button", { class: "icon-btn", type: "button", "aria-label": `Remove ${p.name}`, onclick: async () => {
        if (!(await confirm(`Remove ${p.name || "this person"}?`, "They'll come off the weekly schedule too.", "Remove"))) return;
        roster.splice(i, 1);
        for (const d of Object.values(weekly)) for (const k of ["opener", "closer"]) if (d[k] === p.id) d[k] = null;
        paintRoster(); paintWeek();
      } }, "✕"))));
    add(rosterBox, h("button", { class: "btn", type: "button", onclick: () => {
      const base = "new"; let id = `${base}-${Math.random().toString(36).slice(2, 6)}`;
      roster.push({ id, name: "", photo: "" }); paintRoster(); paintWeek();
      rosterBox.querySelectorAll("input.input")[roster.length - 1]?.focus();
    } }, "+ Add a kavatender"));
  }
  function paintWeek() {
    clear(weekBox);
    for (const d of [1, 2, 3, 4, 5, 6, 0]) {
      const cur = weekly[d] || {};
      const sel = (k) => h("select", { class: "input", onchange: (e) => { weekly[d] = { ...(weekly[d] || {}), [k]: e.target.value || null }; } },
        h("option", { value: "" }, "—"), roster.filter((p) => p.name.trim()).map((p) => h("option", { value: p.id, selected: cur[k] === p.id }, p.name)));
      add(weekBox, h("div", { class: "tv-week-row" }, h("span", { class: "tv-week-day" }, WEEKDAYS[d]), field("☀️ Opening", sel("opener")), field("🌙 Closing", sel("closer"))));
    }
  }
  async function doSave() {
    const clean = roster.map((p) => ({ ...p, name: p.name.trim() })).filter((p) => p.name);
    // Give new people a readable id from their name.
    const used = new Set(clean.filter((p) => !p.id.startsWith("new-")).map((p) => p.id));
    for (const p of clean) if (p.id.startsWith("new-")) {
      let id = p.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "staff", n = 2;
      while (used.has(id)) id = `${id.replace(/-\d+$/, "")}-${n++}`;
      for (const d of Object.values(weekly)) for (const k of ["opener", "closer"]) if (d[k] === p.id) d[k] = id;
      used.add(id); p.id = id;
    }
    const ids = new Set(clean.map((p) => p.id));
    const week = {};
    for (let d = 0; d < 7; d++) { const w = weekly[d] || {}; week[d] = { opener: ids.has(w.opener) ? w.opener : null, closer: ids.has(w.closer) ? w.closer : null }; }
    save.disabled = true;
    try {
      const r2 = (v) => Math.round(v * 10) / 10;
      await ctx.api.mergeTv("crew", { roster: clean.map(({ id, name, photo, hat }) => ({ id, name, photo: photo || "",
        ...(photo && validHat(hat) ? { hat: { x: r2(hat.x), y: r2(hat.y), w: r2(hat.w), r: Math.round(hat.r || 0), auto: !!hat.auto } } : {}) })), weekly: week });
      saved(ctx, "Who's Working"); ctx.navigate(`${ctx.base}/content`);
    } catch (e) { fail(ctx, e); save.disabled = false; }
  }

  add(clear(pane), backTo(ctx), h("h2", { class: "cl-date" }, "🧑‍🍳 Who's Working"),
    h("h3", { class: "tv-h3" }, "Kavatenders"), h("p", { class: "muted small tv-lead" }, "Names and photos shown on the TVs. A tall photo (portrait) looks best."), hatNote, rosterBox,
    h("h3", { class: "tv-h3" }, "Weekly schedule"), h("p", { class: "muted small tv-lead" }, "Who the TVs show each day unless someone changes it on the Today tab."), weekBox,
    h("div", { class: "cl-edit-actions tv-save" }, h("span", { class: "spacer" }), save));
  paintRoster(); paintWeek();
  // Anyone with a photo but no hat yet gets one placed automatically (one at a time).
  (async () => { for (const p of roster) if (p.photo && !validHat(p.hat)) await autoHat(p); })();
  return null;
}
const backTo = (ctx) => h("button", { class: "btn ghost small", type: "button", onclick: () => ctx.navigate(`${ctx.base}/content`) }, "← All slides");

/* ---------------- everything else: one form per section ---------------- */
// fields: [key, label, type, hint?]   type: text | textarea | time | image | images | url
const SPECS = {
  welcome: { fields: [["eyebrow", "Small line on top", "text"], ["headline", "Big headline", "text"], ["sub", "Line under the tagline (optional)", "text"]],
    note: "The tagline “Jacksonville's First Kava Bar - Your Second Home” always shows." },
  happyhour: { fields: [["title", "Title", "text"], ["sub", "Small line on top", "text"]],
    list: { key: "slots", noun: "time", max: 6, required: "start", item: [["label", "Name", "text"], ["start", "Starts", "time"], ["end", "Ends", "time"]] },
    note: "While a happy hour is on, the TVs show a “Live now” countdown." },
  specials: { list: { key: "items", noun: "special", max: 20, item: [["name", "Drink", "text"], ["desc", "Description", "text"], ["image", "Photo (optional)", "image"]] } },
  signature: { list: { key: "items", noun: "drink", max: 20, item: [["drink", "Drink", "text"], ["staff", "Whose drink", "text"], ["desc", "What's in it", "text"], ["image", "Photo (optional)", "image"]] } },
  products: { list: { key: "items", noun: "botanical", max: 20, item: [["name", "Name", "text"], ["blurb", "About it", "textarea"], ["images", "Photos (up to 2)", "images"]] },
    note: "One shows each time the slide comes around." },
  ticker: { list: { key: "items", noun: "message", max: 30, strings: true, item: [["text", "Message", "text"]] },
    note: "Wrap words in **double stars** to make them gold." },
  community: { fields: [["title", "Title", "text"], ["footer", "Line at the bottom", "text", "e.g. Send your photos to **Christian@kavaandcompany.com**"],
    ["driveFolder", "Google Drive folder (link or ID)", "text", "Photos in this folder show up on the TVs on their own (checked every 30 minutes). The folder must be shared with anyone who has the link."]],
    photos: true, note: "Photos come from the Google Drive folder, plus any you add below." },
  qr: { fields: [["title", "Events QR title", "text"], ["text", "Events QR text", "textarea"], ["url", "Events QR link", "url"],
    ["voteSite", "Live vote site", "url", "Used by the Live Vote Results slide"], ["feudSurvey", "Feud survey link", "url", "Used by the Feud Survey QR slide"]] },
};
const BLANK = { welcome: { eyebrow: "", headline: "", sub: "" }, happyhour: { title: "", sub: "", slots: [] }, community: { title: "", footer: "", driveFolder: "", photos: [] }, qr: {} };

function sectionEditor(pane, ctx, store, id) {
  const sec = sectionById(id), spec = SPECS[id];
  const data = structuredClone({ ...(BLANK[id] || {}), ...withDefaults(id, store.tv[id]) });
  const L = spec.list;
  if (L) data[L.key] = (data[L.key] || []).map((x) => (L.strings ? { text: x } : x));
  const save = h("button", { class: "btn primary", type: "button", onclick: doSave }, "Save");
  const listBox = h("div", { class: "tv-items" }), photoBox = h("div", { class: "tv-photos" });

  const input = (obj, [key, , type], onInput) => {
    if (type === "image") return photoInput(ctx, obj[key], (v) => { obj[key] = v; });
    if (type === "images") {
      const box = h("div", { class: "tv-imgs" });
      const paint = () => {
        obj[key] = (obj[key] || []).filter(Boolean);
        add(clear(box), obj[key].map((src, i) => photoInput(ctx, src, (v) => { obj[key][i] = v; if (!v) paint(); })),
          obj[key].length < 2 ? photoInput(ctx, "", (v) => { if (v) { obj[key].push(v); paint(); } }) : null);
      };
      paint(); return box;
    }
    const attrs = { class: "input", value: obj[key] || "", oninput: (e) => { obj[key] = e.target.value; onInput?.(); } };
    if (type === "textarea") return h("textarea", { class: "input textarea", rows: "3", oninput: attrs.oninput }, obj[key] || "");
    if (type === "time") return h("input", { ...attrs, type: "time" });
    if (type === "url") return h("input", { ...attrs, type: "url", placeholder: "https://…" });
    return h("input", { ...attrs, type: "text", maxlength: "200" });
  };

  function paintList() {
    const items = data[L.key];
    clear(listBox);
    items.forEach((it, i) => add(listBox, h("div", { class: "card tv-item" },
      h("div", { class: "tv-item-fields" }, L.item.map((f) => field(f[1], input(it, f)))),
      h("div", { class: "tv-item-btns" },
        h("button", { class: "icon-btn", type: "button", "aria-label": "Move up", disabled: i === 0, onclick: () => { items.splice(i - 1, 0, items.splice(i, 1)[0]); paintList(); } }, "↑"),
        h("button", { class: "icon-btn", type: "button", "aria-label": "Move down", disabled: i === items.length - 1, onclick: () => { items.splice(i + 1, 0, items.splice(i, 1)[0]); paintList(); } }, "↓"),
        h("button", { class: "icon-btn", type: "button", "aria-label": "Remove", onclick: () => { items.splice(i, 1); paintList(); } }, "✕")))));
    if (items.length < L.max) add(listBox, h("button", { class: "btn", type: "button", onclick: () => {
      items.push(Object.fromEntries(L.item.map(([k, , t]) => [k, t === "images" ? [] : ""]))); paintList();
      listBox.querySelectorAll(".tv-item")[items.length - 1]?.querySelector("input,textarea")?.focus();
    } }, `+ Add a ${L.noun}`));
    if (!items.length) listBox.prepend(h("p", { class: "muted small" }, `No ${L.noun}s yet — the slide is skipped until there's one.`));
  }
  function paintPhotos() {
    const photos = data.photos = (data.photos || []).map((p) => (typeof p === "string" ? p : p?.src)).filter(Boolean);
    const status = h("span", { class: "muted small" });
    const fileIn = h("input", { type: "file", accept: "image/*", multiple: true, hidden: true, onchange: async (e) => {
      const files = [...e.target.files]; e.target.value = "";
      for (const [n, f] of files.entries()) {
        status.textContent = `Uploading ${n + 1} of ${files.length}…`;
        try { photos.push(await ctx.api.uploadImage("tv", await shrinkImage(f))); }
        catch (err) { ctx.toast(`Couldn't upload a photo: ${err.message}`, "err"); }
      }
      paintPhotos();
    } });
    add(clear(photoBox), 
      h("div", { class: "tv-photo-grid" }, photos.map((src, i) => h("div", { class: "tv-photo-cell" },
        okImage(src) ? h("img", { src, alt: "", loading: "lazy" }) : h("span", { class: "muted small" }, "?"),
        h("button", { class: "icon-btn small", type: "button", "aria-label": "Remove photo", onclick: () => { photos.splice(i, 1); paintPhotos(); } }, "✕")))),
      h("div", { class: "kb-photo-bar" }, h("button", { class: "btn", type: "button", onclick: () => fileIn.click() }, "📷 Add photos"), status, fileIn));
  }
  async function doSave() {
    const out = { ...data };
    for (const [k, , type] of spec.fields || []) if (type !== "image" && typeof out[k] === "string") out[k] = out[k].trim();
    if (L) {
      const keyField = L.required || L.item[0][0];
      let items = out[L.key].map((it) => Object.fromEntries(Object.entries(it).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v])))
        .filter((it) => it[keyField]);
      if (id === "happyhour") {
        if (items.some((s) => !s.start || !s.end)) { ctx.toast("Every happy hour needs a start and end time.", "err"); return; }
        if (items.some((s) => s.end <= s.start)) { ctx.toast("A happy hour ends before it starts.", "err"); return; }
        items = items.sort((a, b) => a.start.localeCompare(b.start));
      }
      out[L.key] = L.strings ? items.map((it) => it.text) : items;
    }
    if (id === "community" && out.driveFolder) {
      const m = /\/folders\/([A-Za-z0-9_-]{10,})/.exec(out.driveFolder) || /[?&]id=([A-Za-z0-9_-]{10,})/.exec(out.driveFolder) || /^([A-Za-z0-9_-]{10,})$/.exec(out.driveFolder);
      if (!m) { ctx.toast("That doesn't look like a Google Drive folder link.", "err"); return; }
      out.driveFolder = m[1];
    }
    if (id === "qr") for (const k of ["url", "voteSite", "feudSurvey"]) if (out[k] && !/^https:\/\//.test(out[k])) { ctx.toast("Links need to start with https://", "err"); return; }
    save.disabled = true;
    try { await ctx.api.saveTv(id, out); saved(ctx, sec.name); ctx.navigate(`${ctx.base}/content`); }
    catch (e) { fail(ctx, e); save.disabled = false; }
  }

  add(clear(pane), backTo(ctx), h("h2", { class: "cl-date" }, `${sec.icon} ${sec.name}`),
    spec.note ? h("p", { class: "muted small tv-lead" }, spec.note) : null,
    spec.fields ? h("div", { class: "form tv-form" }, spec.fields.map((f) => field(f[1], input(data, f), f[3]))) : null,
    L ? listBox : null, spec.photos ? [h("h3", { class: "tv-h3" }, "Photos"), photoBox] : null,
    h("div", { class: "cl-edit-actions tv-save" }, h("span", { class: "spacer" }), save));
  if (L) paintList();
  if (spec.photos) paintPhotos();
  return null;
}

/* ======================================================================
   SCREENS (Manage) — slides, order, timing and colors per TV
   ====================================================================== */
// Holiday look for every TV: garland, tinsel and (optionally) snow. Saves the moment it's changed.
// Stored in tv/config as holiday: { on, snow: "off" | "light" | "heavy", until: "YYYY-MM-DD" | "" }.
function holidayCard(ctx, store) {
  // Kept here too, so the card shows the new setting straight away (the TV data catches up a moment later).
  let mine = null;
  const cur = () => ({ on: false, snow: "light", until: "", ...(mine || store.tv.config?.holiday || {}) });
  const card = h("div", { class: "card form tv-holiday" });
  async function save(changes) {
    const next = { ...cur(), ...changes };
    try {
      await ctx.api.saveTv("config", { perms: DEFAULT_PERMS, screens: {}, ...(store.tv.config || {}), holiday: next });
      mine = next;
      ctx.toast(changes.on === true ? "🎄 Holiday look is on. The TVs change in a few seconds." : changes.on === false ? "Holiday look is off" : "Saved");
      ctx.log(changes.on === true ? "Turned on the TV holiday look" : changes.on === false ? "Turned off the TV holiday look" : "Changed the TV holiday look", "");
    } catch (e) { fail(ctx, e); }
    paint();
  }
  function paint() {
    const hol = cur();
    const ended = hol.on && hol.until && businessKey() >= hol.until;
    const live = hol.on && !ended;
    // A sensible end date the first time it's turned on: Jan 2 after the holidays.
    const jan2 = () => { const d = new Date(); return `${d.getMonth() >= 6 ? d.getFullYear() + 1 : d.getFullYear()}-01-02`; };
    add(clear(card),
      h("div", { class: "tv-holiday-head" }, h("span", { class: "tv-holiday-title" }, "🎄 Holiday look"), live ? h("span", { class: "chip chip-ok" }, "On") : null),
      h("p", { class: "muted small" }, "Garland with bows and twinkling lights across the top, tinsel down the sides and along the news bar, and falling snow. Every TV switches together."),
      live ? null : h("a", { class: "btn small ghost", href: `${BOARD}?holiday`, target: "_blank", rel: "noopener" }, "Preview it first ↗"),
      field("Holiday look", seg([{ value: false, label: "Off" }, { value: true, label: "🎄 On" }], live, (v) => save(v ? { on: true, until: hol.until && businessKey() < hol.until ? hol.until : jan2() } : { on: false }))),
      live ? h("div", { class: "tv-two" },
        field("Snow", seg([{ value: "off", label: "None" }, { value: "light", label: "❄ Light" }, { value: "heavy", label: "❄❄ Heavy" }], hol.snow || "light", (v) => save({ snow: v }))),
        field("Turn off by itself on", h("input", { class: "input", type: "date", value: hol.until || "", onchange: (e) => save({ until: e.target.value || "" }) }),
          "Leave blank to keep it on until you switch it off.")) : null,
      ended ? h("p", { class: "muted small" }, `It switched off by itself on ${dateOfKey(hol.until).toLocaleDateString([], { month: "short", day: "numeric" })}.`) : null);
  }
  paint();
  return card;
}

// Photo toppers: a graphic on each kavatender's head (and Manny's) on the TVs. Pick a built-in one or
// upload your own (a PNG with a see-through background), choose when it shows, and fine-tune the fit.
// Saved in tv/config.topper (see js/hat.js).
function topperCard(ctx, store) {
  let mine = null;
  const cur = () => ({ ...DEFAULT_TOPPER, ...(mine || store.tv.config?.topper || {}) });
  const card = h("div", { class: "card form tv-topper" });
  async function save(changes, quiet) {
    const next = { ...cur(), ...changes };
    try {
      await ctx.api.saveTv("config", { perms: DEFAULT_PERMS, screens: {}, ...(store.tv.config || {}), topper: next });
      mine = next;
      if (!quiet) ctx.toast("Saved. The TVs update in a few seconds.");
      ctx.log("Changed the TV photo topper", next.graphic);
    } catch (e) { fail(ctx, e); }
    paint();
  }
  const fileIn = h("input", { type: "file", accept: "image/png,image/webp,image/gif,image/svg+xml,image/*", hidden: true, onchange: async (e) => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    try {
      ctx.toast("Uploading…");
      const src = await ctx.api.uploadImage("tv", await shrinkImage(f));
      await save({ graphic: "custom", src, lift: 0, size: 100 });
    } catch (err) { ctx.toast(`Couldn't upload: ${err.message}`, "err"); }
  } });
  // A sample photo (someone with a head spot) and Manny, to see the fit.
  function preview(t) {
    const roster = withDefaults("crew", store.tv.crew).roster || [];
    const who = roster.find((p) => p.photo && validHat(p.hat) && okImage(p.photo));
    const pic = (src, spot, cls) => h("div", { class: `tv-topper-pic ${cls}` }, h("img", { class: "tv-topper-base", src, alt: "" }),
      t.src ? h("img", { class: "tv-topper-hat", src: t.src, alt: "", style: topperStyle(spot, t) }) : null);
    return h("div", { class: "tv-topper-previews" },
      who ? pic(who.photo, who.hat, "frame") : h("div", { class: "tv-topper-pic frame empty muted small" }, "Add staff photos in Slides → Who's Working to see it on a person"),
      pic("/board/assets/manny.png", MANNY_SPOT, "manny"));
  }
  function paint() {
    const t = topperOf(cur());
    const choice = (id, label, src) => h("button", { type: "button", class: `tv-topper-choice${t.graphic === id ? " on" : ""}`, title: label,
      onclick: () => (id === "custom" && !cur().src ? fileIn.click() : save({ graphic: id, lift: 0, size: 100 })) },
      src ? h("img", { src, alt: "" }) : h("span", { class: "tv-topper-up" }, "＋"), h("span", { class: "small" }, label));
    add(clear(card),
      h("div", { class: "tv-holiday-head" }, h("span", { class: "tv-holiday-title" }, "🎩 Photo toppers")),
      h("p", { class: "muted small" }, "A graphic on each kavatender's head, and on Manny. The hat spots come from Slides → Who's Working (🎩 button)."),
      field("Show on the TVs", seg([{ value: "off", label: "Off" }, { value: "holiday", label: "With the holiday look" }, { value: "always", label: "Always" }], t.show, (v) => save({ show: v }))),
      field("Graphic", h("div", { class: "tv-topper-grid" },
        Object.entries(TOPPERS).map(([id, g]) => choice(id, g.name, g.src)),
        choice("custom", cur().src ? "Your picture" : "Upload your own", cur().src || ""),
        cur().src ? h("button", { class: "btn small ghost", type: "button", onclick: () => fileIn.click() }, "Upload a different one") : null, fileIn)),
      t.src ? preview(t) : null,
      t.src ? h("div", { class: "tv-two" },
        field("Sits higher / lower", h("input", { type: "range", min: "-30", max: "30", step: "1", value: -(cur().lift || 0),
          oninput: (e) => { mine = { ...cur(), lift: -Number(e.target.value) }; paintPreviewOnly(); }, onchange: (e) => save({ lift: -Number(e.target.value) }, true) })),
        field("Size", h("input", { type: "range", min: "50", max: "200", step: "5", value: cur().size || 100,
          oninput: (e) => { mine = { ...cur(), size: Number(e.target.value) }; paintPreviewOnly(); }, onchange: (e) => save({ size: Number(e.target.value) }, true) }))) : null,
      h("a", { class: "btn small ghost", href: `${BOARD}?topper=${encodeURIComponent(t.graphic)}`, target: "_blank", rel: "noopener" }, "Preview on a TV screen ↗"));
  }
  function paintPreviewOnly() {
    const old = card.querySelector(".tv-topper-previews");
    if (old) old.replaceWith(preview(topperOf(cur())));
  }
  paint();
  return card;
}

function screensView(pane, ctx, store) {
  const cfg = withDefaults("config", store.tv.config);
  const screens = structuredClone(cfg.screens || {});
  const box = h("div", { class: "tv-screens" });
  const save = h("button", { class: "btn primary", type: "button", onclick: doSave }, "Save screens");

  function paint() {
    clear(box);
    const ids = Object.keys(screens).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (!ids.length) add(box, h("p", { class: "muted" }, "No TVs set up yet. Until you add one, every TV shows all the slides in green."));
    for (const id of ids) {
      const s = screens[id];
      s.slides = (s.slides || []).map((x) => (typeof x === "string" ? { id: x } : x)).filter((x) => slideById(x.id));
      // Screens saved before the Featured slide existed show it in front of Tonight (same as the TVs do).
      if (!s.v) { if (!s.slides.some((x) => x.id === "featured")) { const at = s.slides.findIndex((x) => x.id === "tonight"); s.slides.splice(at >= 0 ? at : 0, 0, { id: "featured" }); } s.v = 2; }
      const onIds = s.slides.map((x) => x.id);
      const rows = [...s.slides.map((x) => ({ ...x, on: true })), ...SLIDES.filter((x) => !onIds.includes(x.id)).map((x) => ({ id: x.id, on: false }))];
      const slideList = h("div", { class: "tv-slide-list" }, rows.map((r) => {
        const pos = s.slides.findIndex((x) => x.id === r.id);
        return h("div", { class: `tv-slide${r.on ? "" : " off"}` },
          h("label", { class: "tv-check" }, h("input", { type: "checkbox", checked: r.on, onchange: (e) => {
            if (e.target.checked) s.slides.push({ id: r.id }); else s.slides = s.slides.filter((x) => x.id !== r.id);
            paint();
          } }), h("span", {}, slideById(r.id).name)),
          r.on ? h("input", { class: "input tv-secs", type: "number", min: "4", max: "120", inputmode: "numeric", placeholder: String(s.seconds || 12), value: r.seconds || "",
            "aria-label": "Seconds", title: "Seconds for this slide (blank = the TV's default)", oninput: (e) => { const v = Number(e.target.value); if (v) s.slides[pos].seconds = v; else delete s.slides[pos].seconds; } }) : null,
          r.on ? h("button", { class: "icon-btn small", type: "button", "aria-label": "Move up", disabled: pos === 0, onclick: () => { s.slides.splice(pos - 1, 0, s.slides.splice(pos, 1)[0]); paint(); } }, "↑") : null,
          r.on ? h("button", { class: "icon-btn small", type: "button", "aria-label": "Move down", disabled: pos === s.slides.length - 1, onclick: () => { s.slides.splice(pos + 1, 0, s.slides.splice(pos, 1)[0]); paint(); } }, "↓") : null);
      }));
      add(box, h("div", { class: "card tv-screen" },
        h("div", { class: "tv-screen-head" },
          h("input", { class: "input tv-screen-name", value: s.name || "", maxlength: "30", placeholder: `TV ${id}`, oninput: (e) => { s.name = e.target.value; } }),
          h("a", { class: "btn small ghost", href: `${BOARD}?tv=${encodeURIComponent(id)}`, target: "_blank", rel: "noopener" }, "Open ↗"),
          h("button", { class: "icon-btn", type: "button", "aria-label": "Remove this TV", onclick: async () => {
            if (!(await confirm(`Remove ${s.name || `TV ${id}`}?`, "That TV will go back to showing every slide.", "Remove"))) return;
            delete screens[id]; paint();
          } }, "✕")),
        h("p", { class: "muted small" }, "Address for this TV: ", h("b", {}, `${location.host}${BOARD}?tv=${id}`)),
        h("div", { class: "tv-two" },
          field("Colors", seg([{ value: "green", label: "🌿 Jungle" }, { value: "orange", label: "🌙 Night" }], s.theme === "orange" ? "orange" : "green", (v) => { s.theme = v; })),
          field("Seconds per slide", h("input", { class: "input", type: "number", min: "4", max: "120", inputmode: "numeric", value: s.seconds || 12, oninput: (e) => { s.seconds = Math.max(4, Math.min(120, Number(e.target.value) || 12)); } }))),
        field("Slides (in order)", slideList, "Slides with nothing to show (no events tonight, no photos…) are skipped automatically.")));
    }
  }
  async function doSave() {
    save.disabled = true;
    try {
      const latest = withDefaults("config", store.tv.config);
      const clean = Object.fromEntries(Object.entries(screens).map(([id, s]) => [id, { v: 2, name: (s.name || "").trim() || `TV ${id}`, theme: s.theme === "orange" ? "orange" : "green", seconds: Number(s.seconds) || 12, slides: s.slides }]));
      await ctx.api.saveTv("config", { perms: latest.perms || DEFAULT_PERMS, ...latest, screens: clean });
      saved(ctx, "Screens");
    } catch (e) { fail(ctx, e); }
    save.disabled = false;
  }
  add(clear(pane),
    holidayCard(ctx, store),
    topperCard(ctx, store),
    h("div", { class: "pane-head" }, h("p", { class: "muted" }, "Pick what each TV shows. Each TV opens its own address."),
      h("button", { class: "btn", type: "button", onclick: () => {
        const n = Math.max(0, ...Object.keys(screens).map(Number).filter((x) => !isNaN(x))) + 1;
        screens[String(n)] = { v: 2, name: `TV ${n}`, theme: "green", seconds: 12, slides: SLIDES.filter((x) => x.id !== "feud").map((x) => ({ id: x.id })) };
        paint();
      } }, "+ Add a TV")),
    box, h("div", { class: "cl-edit-actions tv-save" }, h("span", { class: "spacer" }), save));
  paint();
  return null;
}

/* ======================================================================
   PERMISSIONS (Manage) — which roles may change each part
   ====================================================================== */
function permsView(pane, ctx, store) {
  return () => {
    const s = ctx.session();
    const roles = Object.values(s?.roles || {}).filter((r) => r.id !== "owner").sort((a, b) => (b.rank || 0) - (a.rank || 0));
    const cfg = store.tv.config;
    const perms = cfg ? (cfg.perms || {}) : DEFAULT_PERMS;
    const toggle = async (sec, roleId, on) => {
      const next = { ...perms, [sec]: on ? [...new Set([...(perms[sec] || []), roleId])] : (perms[sec] || []).filter((x) => x !== roleId) };
      try { await ctx.api.saveTv("config", { screens: {}, ...(cfg || {}), perms: next }); ctx.log("Changed TV permissions", `${sectionById(sec).name}: ${roleId} ${on ? "can" : "can't"} change`); }
      catch (e) { fail(ctx, e); }
    };
    add(clear(pane), 
      h("p", { class: "muted tv-lead" }, "Who can change each part of the TVs. Anyone with Manage on TV Screens can always change everything, and a role needs at least Use on TV Screens (Admin → Roles & Access) to get any of these."),
      h("div", { class: "card", style: { padding: 0, overflowX: "auto" } }, h("table", { class: "access-grid tv-perms" },
        h("thead", {}, h("tr", {}, h("th", {}, "Part of the TV"), roles.map((r) => h("th", {}, r.name)))),
        h("tbody", {}, SECTIONS.map((sec) => h("tr", {},
          h("td", {}, h("b", {}, `${sec.icon} ${sec.name}`), h("span", { class: "muted small", style: { display: "block" } }, sec.blurb)),
          roles.map((r) => {
            const lvl = r.perms?.tv || 0;
            if (lvl >= 2) return h("td", { class: "muted small" }, "✓ Always");
            if (lvl < 1) return h("td", { class: "muted small" }, "No TV access");
            const on = (perms[sec.id] || []).includes(r.id);
            return h("td", {}, seg([{ value: true, label: "Can change" }, { value: false, label: "No" }], on, (v) => toggle(sec.id, r.id, v), { small: true }));
          })))))));
  };
}

/* ======================================================================
   IMPORT (Manage) — bring everything over from the old Google Sheets
   ====================================================================== */
function importView(pane, ctx, store) {
  const status = h("div");
  const go = h("button", { class: "btn primary", type: "button", onclick: read }, "Read the Google Sheets");
  add(clear(pane), h("div", { class: "card tv-import" },
    h("h3", {}, "Move from Google Sheets"),
    h("p", { class: "muted" }, "Reads the old TV sheets (schedule, events, staff photos, specials, signature drinks, botanicals, ticker and screens) and shows what it found before anything changes. Pictures stored in Google Drive are copied into the hub, so only Community Photos keep coming from the Drive folder."),
    go, status));

  async function read() {
    go.disabled = true; add(clear(status), h("p", { class: "loading" }, "Reading the sheets…"));
    try {
      const { fetchSheets, convert, copyDrivePictures } = await import("./import.js");
      const { rows, failed } = await fetchSheets();
      const { sections, notes } = convert(rows);
      const names = { crew: "Who's Working", events: "Events", specials: "Drink Specials", signature: "Signature Drinks", products: "Know Your Botanicals", ticker: "Ticker", community: "Community Photos", screens: "Screens" };
      const keys = Object.keys(sections);
      const picked = new Set(keys);
      clear(status);
      if (failed.length) add(status, h("p", { class: "modal-err" }, `Couldn't read: ${failed.join(", ")}. Those parts are left as they are.`));
      if (!keys.length) { add(status, h("p", {}, "Nothing to bring over.")); go.disabled = false; return; }
      add(status, h("ul", { class: "cl-warn-list norm" }, notes.map((n) => h("li", {}, n))),
        h("p", { class: "field-label" }, "Bring over:"),
        h("div", { class: "tv-import-picks" }, keys.map((k) => h("label", { class: "tv-check" },
          h("input", { type: "checkbox", checked: true, onchange: (e) => (e.target.checked ? picked.add(k) : picked.delete(k)) }), h("span", {}, names[k] || k)))),
        h("p", { class: "muted small" }, "This replaces what's in those parts now. Today's crew changes are kept."),
        h("button", { class: "btn primary", type: "button", onclick: async (e) => {
          const btn = e.target; btn.disabled = true;
          try {
            const chosen = Object.fromEntries([...picked].map((k) => [k, sections[k]]));
            const { failed: lost } = await copyDrivePictures(chosen, (url) => ctx.api.copyImage("tv", url),
              (n, total) => { btn.textContent = `Copying pictures ${n} of ${total}…`; });
            btn.textContent = "Saving…";
            const tv = store.tv;
            for (const k of picked) {
              if (k === "screens") await ctx.api.saveTv("config", { perms: DEFAULT_PERMS, ...(tv.config || {}), screens: sections.screens });
              else if (k === "crew") await ctx.api.mergeTv("crew", sections.crew);
              else await ctx.api.saveTv(k, { ...(tv[k] || {}), ...sections[k] });
            }
            ctx.log("Imported from Google Sheets", [...picked].map((k) => names[k] || k).join(", "));
            if (lost.length) {
              btn.textContent = "Imported";
              add(status, h("p", { class: "modal-err" }, `Imported, but these pictures couldn't be copied from Google Drive (add them again by hand): ${lost.join(", ")}.`));
              return;
            }
            ctx.toast("Imported — check the Events and Slides tabs");
            ctx.navigate(ctx.base);
          } catch (err) { fail(ctx, err); btn.disabled = false; btn.textContent = "Import"; }
        } }, "Import"));
    } catch (e) { add(clear(status), h("p", { class: "modal-err" }, e.message || "Couldn't read the sheets.")); }
    go.disabled = false;
  }
  return null;
}
