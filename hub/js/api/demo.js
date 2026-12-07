// Demo backend: same functions as firebase.js, but everything lives in memory.
// Used while firebaseConfig is empty (or with ?demo in the URL) so the hub can be
// previewed and clicked through without a Firebase project. Nothing is saved.
//
// Sample PINs:  Rogue (Owner) 2580 · Josh (Manager) 3690 · Daniel 1357 · Wheatyn 2468
// Add ?demo=fresh to the URL to see the first-time setup screen instead.
import { LOCATION_ID } from "../config.js";

export const mode = "demo";
const fresh = new URLSearchParams(location.search).get("demo") === "fresh";
const now = () => new Date();
let seq = 1;
const id = (p) => `${p}-${(seq++).toString(36)}`;

const ROLES = {
  owner: { id: "owner", name: "Owner", rank: 100, system: true, perms: {} },
  manager: { id: "manager", name: "Manager", rank: 50, system: false, perms: { tv: 2, checklists: 2, knowledge: 2, suggestions: 2, quests: 2, menus: 2, reels: 2, inventory: 2, admin: 0 } },
  kavatender: { id: "kavatender", name: "Kavatender", rank: 10, system: false, perms: { tv: 1, checklists: 1, knowledge: 1, suggestions: 1, quests: 1, menus: 1, reels: 1, inventory: 0, admin: 0 } },
};
const store = {
  location: fresh ? null : { id: LOCATION_ID, name: "Kava & Co. Mandarin", setupDone: true, settings: { autoLockSeconds: 120 } },
  roles: fresh ? {} : structuredClone(ROLES),
  tools: fresh ? {} : Object.fromEntries(["tv", "checklists", "quests", "menus", "reels", "knowledge", "suggestions", "admin"].map((t, i) => [t, { enabled: true, order: i }])),
  users: {},
  pins: {}, // pin -> uid  (demo only; the real backend never stores PINs)
  activity: [],
};
function addUser(name, roleId, pin) {
  const uid = id("u");
  store.users[uid] = { uid, name, roleId, active: true, overrides: {}, createdAt: now(), lastLoginAt: null };
  store.pins[pin] = uid;
  return uid;
}
if (!fresh) {
  // Sample folders and link tiles (Admin → Tiles).
  Object.assign(store.tools, {
    "folder-makers": { kind: "folder", name: "Maker Tools", icon: "🎨", order: 4 },
    "folder-events": { kind: "folder", name: "Event Tools", icon: "🎉", order: 5 },
    "link-scores": { kind: "link", name: "Trivia Scores", icon: "🏆", blurb: "Score tracker & Jeopardy board", url: "https://kavatriviascores.netlify.app", roles: ["manager"], enabled: true, order: 0, folder: "folder-events" },
    "link-vote": { kind: "link", name: "KavaVote", icon: "🗳️", blurb: "Live voting", url: "https://kavavote.netlify.app", roles: [], enabled: true, order: 1, folder: "folder-events" },
    "link-karaoke": { kind: "link", name: "Karaoke Queue", icon: "🎤", blurb: "Karaoke night sign-ups", url: "https://kavakaraoke.netlify.app", roles: [], enabled: true, order: 2, folder: "folder-events" },
  });
  store.tools.menus = { ...store.tools.menus, folder: "folder-makers", order: 0 };
  store.tools.reels = { ...store.tools.reels, folder: "folder-makers", order: 1 };
  addUser("Rogue", "owner", "2580");
  addUser("Josh", "manager", "3690");
  addUser("Daniel", "kavatender", "1357");
  addUser("Wheatyn", "kavatender", "2468");
  store.activity.push({ id: id("a"), at: now(), actorName: "System", tool: "admin", action: "Demo data loaded", detail: "" });
}

/* ---------- tiny change-notification system ---------- */
const subs = new Set();
const changed = () => setTimeout(() => subs.forEach((f) => f()), 0);
const watch = (fn) => { subs.add(fn); fn(); return () => subs.delete(fn); };
const wait = (ms = 250) => new Promise((r) => setTimeout(r, ms));

let currentUid = null;
const me = () => store.users[currentUid];
const rankOf = (roleId) => (roleId === "owner" ? 1000 : store.roles[roleId]?.rank ?? 0);
function requireAdmin() {
  const u = me();
  if (!u || !u.active) throw new Error("Please sign in again.");
  const lvl = u.roleId === "owner" ? 2 : (u.overrides.admin ?? store.roles[u.roleId]?.perms.admin ?? 0);
  if (lvl < 2) throw new Error("You don't have access to administration.");
  return { u, isOwner: u.roleId === "owner", rank: rankOf(u.roleId) };
}
function checkPin(pin) {
  const p = String(pin ?? "");
  if (!/^\d{4}$/.test(p)) throw new Error("PIN must be exactly 4 digits.");
  return p;
}
function cleanName(n) {
  n = String(n || "").trim().replace(/\s+/g, " ");
  if (!n) throw new Error("Name is required.");
  if (n.length > 40) throw new Error("Name is too long (40 characters max).");
  return n;
}
function addActivity(tool, action, detail = "") {
  const u = me();
  store.activity.unshift({ id: id("a"), at: now(), actorUid: u?.uid, actorName: u?.name || "System", tool, action, detail });
  changed();
}

/* ---------- auth ---------- */
export async function setupStatus() { await wait(150); return { needsSetup: !store.location }; }
export async function setupOwner({ setupCode, name, pin }) {
  await wait();
  if (!setupCode) throw new Error("That setup code isn't right.");
  if (store.location) throw new Error("This location is already set up.");
  checkPin(pin);
  store.location = { id: LOCATION_ID, name: "Kava & Co. Mandarin", setupDone: true, settings: { autoLockSeconds: 120 } };
  store.roles = structuredClone(ROLES);
  store.tools = Object.fromEntries(["tv", "checklists", "quests", "menus", "reels", "knowledge", "suggestions", "admin"].map((t, i) => [t, { enabled: true, order: i }]));
  currentUid = addUser(cleanName(name), "owner", pin);
  addActivity("admin", "Set up location", `Owner: ${name}`);
}
export async function login(pin) {
  await wait(300);
  const uid = store.pins[pin];
  if (!uid || !store.users[uid].active) throw new Error("That PIN didn't work.");
  store.users[uid].lastLoginAt = now();
  currentUid = uid;
  changed();
}
export async function logout() { currentUid = null; changed(); }

export function onSession(cb) {
  return watch(() => {
    const u = me();
    if (!u) return cb(null);
    if (!u.active) { currentUid = null; return cb(null); }
    cb(structuredClone({
      uid: u.uid, me: u, role: store.roles[u.roleId], roles: store.roles,
      tools: store.tools, location: store.location,
    }));
  });
}

/* ---------- people ---------- */
export function watchUsers(cb) {
  return watch(() => cb(structuredClone(Object.values(store.users).sort((a, b) => a.name.localeCompare(b.name)))));
}
export async function createUser({ name, roleId, pin }) {
  await wait();
  const c = requireAdmin();
  name = cleanName(name);
  if (!store.roles[roleId]) throw new Error("Pick a role.");
  if (!c.isOwner && rankOf(roleId) >= c.rank) throw new Error("You can only add people below your own role.");
  checkPin(pin);
  if (store.pins[pin]) throw new Error("That PIN is already in use. Pick a different one.");
  addUser(name, roleId, pin);
  addActivity("admin", "Added person", `${name} (${roleId})`);
}
export async function updateUser(uid, patch) {
  await wait();
  const c = requireAdmin();
  const t = store.users[uid];
  if (!t) throw new Error("That person wasn't found.");
  if (!c.isOwner && rankOf(t.roleId) >= c.rank) throw new Error("You can't change someone at or above your role.");
  const losingOwner = t.roleId === "owner" && t.active && ((patch.roleId && patch.roleId !== "owner") || patch.active === false);
  if (losingOwner && Object.values(store.users).filter((u) => u.roleId === "owner" && u.active).length <= 1) {
    throw new Error("There has to be at least one active Owner.");
  }
  if (uid === currentUid && patch.active === false) throw new Error("You can't deactivate yourself.");
  if (patch.name !== undefined) t.name = cleanName(patch.name);
  if (patch.roleId !== undefined) t.roleId = patch.roleId;
  if (patch.active !== undefined) t.active = !!patch.active;
  if (patch.overrides !== undefined) t.overrides = Object.fromEntries(Object.entries(patch.overrides).filter(([, v]) => v !== null));
  addActivity("admin", "Updated person", t.name);
}
export async function resetPin(uid, pin) {
  await wait();
  requireAdmin();
  checkPin(pin);
  if (store.pins[pin] && store.pins[pin] !== uid) throw new Error("That PIN is already in use. Pick a different one.");
  for (const [p, u] of Object.entries(store.pins)) if (u === uid) delete store.pins[p];
  store.pins[pin] = uid;
  addActivity("admin", "Reset PIN", store.users[uid].name);
}

export async function revealPin(uid) {
  await wait(200);
  const c = requireAdmin();
  const t = store.users[uid];
  if (!t) throw new Error("That person wasn't found.");
  if (!c.isOwner && rankOf(t.roleId) >= c.rank && uid !== currentUid) throw new Error("You can't view the PIN of someone at or above your role.");
  const pin = Object.entries(store.pins).find(([, u]) => u === uid)?.[0];
  if (!pin) throw new Error("No PIN on file for this person. Use Reset PIN to set one.");
  addActivity("admin", "Viewed PIN", t.name);
  return pin;
}

/* ---------- roles ---------- */
export async function setRoleAccess(roleId, toolId, level) {
  await wait(120);
  if (me()?.roleId !== "owner" || roleId === "owner") throw new Error("Only an Owner can change roles.");
  store.roles[roleId].perms = { ...store.roles[roleId].perms, [toolId]: level };
  changed();
}
export async function createRole(name, rank) {
  await wait();
  if (me()?.roleId !== "owner") throw new Error("Only an Owner can change roles.");
  name = cleanName(name);
  const rid = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (store.roles[rid]) throw new Error("A role with that name already exists.");
  store.roles[rid] = { id: rid, name, rank: Math.max(1, Math.min(99, rank | 0 || 20)), system: false, perms: {} };
  addActivity("admin", "Added role", name);
  return { id: rid };
}
export async function deleteRole(roleId) {
  await wait();
  if (me()?.roleId !== "owner") throw new Error("Only an Owner can change roles.");
  if (Object.values(store.users).some((u) => u.roleId === roleId)) throw new Error("Move everyone off this role before deleting it.");
  const n = store.roles[roleId]?.name;
  delete store.roles[roleId];
  addActivity("admin", "Deleted role", n);
}

/* ---------- tiles & settings ---------- */
export async function saveTool(toolId, cfg) { await wait(80); requireAdmin(); store.tools[toolId] = { ...(store.tools[toolId] || {}), ...structuredClone(cfg) }; changed(); }
export async function deleteTile(tid) { await wait(80); requireAdmin(); delete store.tools[tid]; changed(); }
export async function saveSettings(settings) { await wait(80); if (me()?.roleId !== "owner") throw new Error("Only an Owner can change settings."); store.location.settings = settings; changed(); }

/* ---------- activity ---------- */
export function watchActivity(cb) { return watch(() => cb(structuredClone(store.activity.slice(0, 150)))); }
export async function log(_session, tool, action, detail = "") { addActivity(tool, action, detail); }

/* ---------- Suggestion Box ---------- */
const sugg = fresh ? [] : [
  { id: id("s"), text: "Could we get a second blender for the smoothie rush on weekends?", authorUid: null, authorName: "Daniel", createdAt: new Date(Date.now() - 3 * 864e5), status: "planned", response: "Yes — ordering one this week.", respondedBy: "Rogue", respondedAt: new Date(Date.now() - 2 * 864e5) },
  { id: id("s"), text: "Board game night on Tuesdays? Slow night, could bring people in.", authorUid: null, authorName: "Wheatyn", createdAt: new Date(Date.now() - 864e5), status: "new" },
];
function suggAuthorFix() { for (const s of sugg) if (!s.authorUid) s.authorUid = Object.values(store.users).find((u) => u.name === s.authorName)?.uid; }
suggAuthorFix();
export function watchSuggestions(cb) { return watch(() => cb(structuredClone(sugg))); }
export async function addSuggestion(session, text) {
  await wait(150);
  sugg.unshift({ id: id("s"), text, authorUid: session.uid, authorName: session.me.name, createdAt: now(), status: "new" });
  changed();
}
export async function respondSuggestion(session, sid, { status, response }) {
  await wait(150);
  const s = sugg.find((x) => x.id === sid);
  Object.assign(s, { status, response, respondedBy: session.me.name, respondedAt: now() });
  changed();
}
export async function deleteSuggestion(sid) {
  await wait(120);
  const i = sugg.findIndex((x) => x.id === sid);
  if (i >= 0) sugg.splice(i, 1);
  changed();
}

/* ---------- Opening & Closing checklists ---------- */
const clTemplates = fresh ? {} : {
  opening: { name: "Opening", items: ["Turn on lights, music and TVs", "Count the drawer", "Make the first kava batch", "Check fridge temps", "Wipe down the bar and tables", "Unlock the door and flip the sign"].map((text, i) => ({ id: `o${i}`, text, priority: i === 1 || i === 3 ? "critical" : "normal" })) },
  shift: { name: "Shift Change", items: ["Count the drawer", "Restock cups and lids", "Check kava levels — make a batch if under half", "Hand off notes to next kavatender"].map((text, i) => ({ id: `s${i}`, text })) },
  closing: { name: "Closing", items: ["Last call announced", "Clean and sanitize the shells and pitchers", "Wipe down the bar", "Keg count", "Turn off the TVs", "Take out trash and recycling", "Sweep and mop", "Count the drawer and drop", "Lights off, lock up"].map((text, i) => ({ id: `c${i}`, text, priority: ["Keg count", "Count the drawer and drop", "Lights off, lock up"].includes(text) ? "critical" : text === "Turn off the TVs" ? "low" : "normal" })) },
};
const clDays = {}; // `${date}_${listId}` -> run
{
  const { businessKey, prevKey, dayStartOf } = await import("../../tools/checklists/days.js");
  if (!fresh) {
    const y = prevKey(businessKey()), t = businessKey();
    const at = (key, h, m) => { const d = dayStartOf(key); d.setHours(h, m); return d; };
    const run = (date, listId, who, doneIdx, hour) => {
      const tpl = clTemplates[listId];
      const checks = {};
      doneIdx.forEach((i, n) => { const it = tpl.items[i]; checks[it.id] = { text: it.text, by: who, byUid: null, at: at(date, hour, 5 + n * 4) }; });
      clDays[`${date}_${listId}`] = { date, listId, listName: tpl.name, dayStart: dayStartOf(date), items: structuredClone(tpl.items), checks };
    };
    run(y, "opening", "Josh", [0, 1, 2, 3, 4, 5], 9);
    run(y, "shift", "Daniel", [0, 1, 2, 3], 15);
    run(y, "closing", "Wheatyn", [0, 1, 2, 5, 7, 8], 22);
    clDays[`${y}_closing`].submitted = { by: "Wheatyn", byUid: null, at: at(y, 22, 40), done: 6, total: 9, skippedCritical: ["Keg count"] };
    clDays[`${y}_opening`].submitted = { by: "Josh", byUid: null, at: at(y, 9, 30), done: 6, total: 6, skippedCritical: [] };
    run(t, "opening", "Daniel", [0, 1, 2], 9);
  }
}
export function watchChecklistTemplates(cb) { return watch(() => cb(structuredClone(clTemplates))); }
export async function saveChecklistTemplate(listId, { name, items }) {
  await wait(150);
  clTemplates[listId] = { name, items: items.map(({ id, text, priority }) => ({ id, text, priority: priority || "normal" })) };
  changed();
}
export function watchChecklistDay(dateKey, cb) {
  return watch(() => cb(structuredClone({
    opening: clDays[`${dateKey}_opening`] || null, shift: clDays[`${dateKey}_shift`] || null, closing: clDays[`${dateKey}_closing`] || null,
  })));
}
export async function setChecklistItem(session, { dateKey, dayStart, listId, listName, items }, item, checked) {
  await wait(80);
  const k = `${dateKey}_${listId}`;
  const r = clDays[k] || (clDays[k] = { date: dateKey, listId, listName, dayStart, items: [], checks: {} });
  r.items = structuredClone(items); r.listName = listName;
  if (checked) r.checks[item.id] = { text: item.text, by: session.me.name, byUid: session.uid, at: now() };
  else delete r.checks[item.id];
  changed();
}
export async function submitChecklist(session, { dateKey, dayStart, listId, listName, items }, { done, total, skippedCritical }) {
  await wait(120);
  const k = `${dateKey}_${listId}`;
  const r = clDays[k] || (clDays[k] = { date: dateKey, listId, listName, dayStart, items: [], checks: {} });
  r.items = structuredClone(items); r.listName = listName;
  r.submitted = { by: session.me.name, byUid: session.uid, at: now(), done, total, skippedCritical };
  changed();
}
export function watchChecklistHistory(since, cb) {
  return watch(() => cb(structuredClone(Object.values(clDays).filter((r) => r.dayStart >= since).sort((a, b) => b.dayStart - a.dayStart))));
}

/* ---------- Knowledge Bank ---------- */
const kb = fresh ? [] : [
  { title: "Making a kava batch (sample)", category: "Processes", body: "## What you need\n- 1 strainer bag\n- Warm water (not hot)\n- Kava root powder\n\n## Steps\n1. Measure the powder into the strainer bag.\n2. Add warm water to the bucket.\n3. Knead the bag for **10 minutes**, squeezing firmly.\n4. Wring out the bag and discard the pulp.\n\n**Tip:** label the batch with the time it was made." },
  { title: "Mango Tango (sample)", category: "Recipes", body: "## Ingredients\n- 8 oz kava\n- 2 oz mango juice\n- Splash of lime\n\n## Build\n1. Fill a shell with ice.\n2. Add kava, then mango juice.\n3. Top with lime and stir.\n\nServe with a lime wheel." },
  { title: "What is kava? (sample)", category: "Education", body: "Kava is a drink made from the root of the *Piper methysticum* plant, traditional across the Pacific Islands.\n\nMore background: https://en.wikipedia.org/wiki/Kava" },
].map((a, i) => ({ id: `kb${i}`, ...a, createdBy: "Rogue", updatedBy: "Rogue", createdAt: new Date(Date.now() - (5 - i) * 864e5), updatedAt: new Date(Date.now() - (5 - i) * 864e5) }));
export function watchArticles(cb) { return watch(() => cb(structuredClone([...kb].sort((a, b) => a.title.localeCompare(b.title))))); }
export async function saveArticle(session, aid, { title, category, body }) {
  await wait(150);
  if (aid) { Object.assign(kb.find((a) => a.id === aid), { title, category, body, updatedAt: now(), updatedBy: session.me.name }); changed(); return aid; }
  const a = { id: id("kb"), title, category, body, createdAt: now(), createdBy: session.me.name, updatedAt: now(), updatedBy: session.me.name };
  kb.push(a); changed(); return a.id;
}
export async function deleteArticle(aid) { await wait(100); const i = kb.findIndex((a) => a.id === aid); if (i >= 0) kb.splice(i, 1); changed(); }

/* ---------- pictures ---------- */
// Demo: nothing is uploaded; the picture stays in the page as-is.
export async function uploadImage(_tool, dataUrl) { await wait(300); return dataUrl; }
export async function copyImage(_tool, url) { await wait(150); return url; }

/* ---------- Inventory (demo: 8 weeks of made-up counts so the charts have something to show) ---------- */
const inv = (() => {
  const items = [
    ["Vanilla syrup", "Syrups", "bottle", 6.2, 2], ["Hibiscus syrup", "Syrups", "bottle", 3.1, null], ["Mango purée", "Syrups", "bottle", 2.4, null],
    ["Coconut cream", "Mixers", "can", 9, 4], ["Oat milk", "Mixers", "carton", 7.5, null], ["Lemon juice", "Mixers", "bottle", 1.2, null],
    ["16 oz cups", "Cups & lids", "sleeve", 4.5, 2], ["Lids", "Cups & lids", "sleeve", 4.3, 2], ["Straws", "Cups & lids", "box", 0.6, null],
    ["Kava root (1 kg)", "Kava", "bag", 2.8, 2], ["Sanitizer", "Cleaning", "jug", 0.4, null], ["Paper towels", "Cleaning", "roll", 5, 4],
  ].map(([name, category, unit, rate, minLevel], i) => ({ id: `it${i}`, name, category, unit, minLevel, active: true, rate }));
  const day = 864e5, start = Date.now() - 56 * day;
  const counts = [], deliveries = [], stock = Object.fromEntries(items.map((it) => [it.id, Math.ceil(it.rate * 2.5)]));
  for (let w = 0; w <= 8; w++) {
    const at = new Date(start + w * 7 * day);
    if (w) for (const it of items) stock[it.id] = Math.max(0, Math.round((stock[it.id] - it.rate * (0.75 + ((w * 7 + it.id.length * 3) % 5) / 10)) * 2) / 2);
    counts.push({ id: `c${w}`, at, by: w % 2 ? "Rogue" : "Josh", qty: { ...stock } });
    if (w < 8 && w % 2 === 0) {
      const qty = {};
      for (const it of items) if (stock[it.id] < it.rate * 2 && !["it1", "it7"].includes(it.id)) { qty[it.id] = Math.ceil(it.rate * 2); stock[it.id] += qty[it.id]; }
      if (Object.keys(qty).length) deliveries.push({ id: `d${w}`, at: new Date(+at + 3 * day), by: "Josh", qty, note: "Weekly order" });
    }
  }
  items.forEach((it) => delete it.rate);
  return { items, counts: counts.reverse(), deliveries: deliveries.reverse(), settings: {} };
})();
const invLevel = () => { const u = me(); return !u ? 0 : u.roleId === "owner" ? 2 : (u.overrides.inventory ?? store.roles[u.roleId]?.perms.inventory ?? 0); };
const needInv = (lvl) => { if (invLevel() < lvl) throw new Error("Missing or insufficient permissions."); };
export function watchInventory(cb) { return watch(() => cb(structuredClone(inv))); }
export async function saveInvItem(session, iid, data) {
  await wait(100); needInv(2);
  const clean = { name: data.name, category: data.category, unit: data.unit, minLevel: data.minLevel ?? null, active: data.active !== false };
  if (iid) Object.assign(inv.items.find((x) => x.id === iid), clean); else { iid = id("it"); inv.items.push({ id: iid, ...clean }); }
  inv.items.sort((a, b) => a.name.localeCompare(b.name)); changed(); return iid;
}
export async function deleteInvItem(iid) { await wait(80); needInv(2); inv.items = inv.items.filter((x) => x.id !== iid); changed(); }
export async function saveInvCount(session, qty) { await wait(120); needInv(1); inv.counts.unshift({ id: id("c"), at: now(), by: session.me.name, qty }); changed(); }
export async function saveInvDelivery(session, { qty, note, at }) { await wait(120); needInv(1); inv.deliveries.unshift({ id: id("d"), at: at || now(), by: session.me.name, qty, note: note || "" }); inv.deliveries.sort((a, b) => b.at - a.at); changed(); }
export async function deleteInvEntry(kind, eid) { await wait(80); needInv(2); const k = kind === "count" ? "counts" : "deliveries"; inv[k] = inv[k].filter((x) => x.id !== eid); changed(); }
export async function saveInvSettings(session, s) { await wait(80); needInv(2); inv.settings = { ...inv.settings, ...s }; changed(); }

/* ---------- community photos (demo: a few local pictures stand in for the Drive folder) ---------- */
const DEMO_PICS = ["/board/assets/christian.jpg", "/board/assets/drinks/upnext.jpg", "/board/assets/crew/wheatyn.jpg", "/board/assets/drinks/welcome.jpg",
  "/board/assets/crew/daniel.jpg", "/board/assets/drinks/qr.jpg", "/board/assets/crew/josh.jpg", "/board/assets/mandarin-pattern.jpg"];
export async function listDrivePhotos(_folder, from, to) {
  await wait(250);
  const span = Math.max(1, Math.min(Date.now(), to) - from);
  return Array.from({ length: 18 }, (_, i) => ({ id: `demo${String(i).padStart(8, "0")}`, name: `photo-${i + 1}.jpg`, at: new Date(+from + (span * i) / 18), thumb: DEMO_PICS[i % DEMO_PICS.length] }));
}
export async function drivePhoto(id) { await wait(120); return DEMO_PICS[Number(id.slice(4)) % DEMO_PICS.length]; }

/* ---------- TV Screens ---------- */
const tv = {};
{
  const { sampleTv } = await import("../tv-sample.js");
  if (!fresh) for (const [k, v] of Object.entries(sampleTv())) if (v !== undefined) tv[k] = v;
}
const tvCanEdit = (docId) => {
  const u = me(); if (!u) return false;
  const lvl = u.roleId === "owner" ? 2 : (u.overrides.tv ?? store.roles[u.roleId]?.perms.tv ?? 0);
  if (lvl >= 2) return true;
  if (docId === "config" || lvl < 1) return false;
  return tv.config ? (tv.config.perms?.[docId] || []).includes(u.roleId) : docId === "crew";
};
export function watchTv(cb) { return watch(() => cb(structuredClone(tv))); }
export async function saveTv(docId, data) {
  await wait(120);
  if (!tvCanEdit(docId)) throw new Error("Missing or insufficient permissions.");
  tv[docId] = structuredClone(data); changed();
}
function deepMerge(a, b) {
  const out = { ...(a || {}) };
  for (const [k, v] of Object.entries(b)) out[k] = v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date) ? deepMerge(out[k], v) : v;
  return out;
}
export async function mergeTv(docId, data) {
  await wait(100);
  if (!tvCanEdit(docId)) throw new Error("Missing or insufficient permissions.");
  tv[docId] = deepMerge(tv[docId], structuredClone(data)); changed();
}
export async function clearTvField(docId, path) {
  await wait(80);
  if (!tvCanEdit(docId)) throw new Error("Missing or insufficient permissions.");
  const parts = path.split("."); let o = tv[docId];
  for (const p of parts.slice(0, -1)) o = o?.[p];
  if (o) delete o[parts.at(-1)];
  changed();
}

/* ---------- Side Quests ---------- */
const quests = [], qsubs = [];
if (!fresh) {
  const days = (n) => new Date(Date.now() - n * 864e5);
  const uidOf = (n) => Object.values(store.users).find((u) => u.name === n)?.uid;
  const q = (title, details, repeat = false, open = true) => { const x = { id: id("q"), title, details, repeat, open, createdAt: days(20), createdBy: "Rogue", updatedAt: days(20), updatedBy: "Rogue" }; quests.push(x); return x; };
  const fridge = q("Deep clean the walk-in fridge", "Pull everything out, wipe shelves and walls, check dates on the way back in.");
  fridge.stars = 3;
  const under = q("Sweep under the bar coolers", "Pull the kick plates and get everything underneath. Mop after.", true);
  q("Organize the dry storage shelves", "Group like with like, label the bins, oldest stock to the front.");
  q("Wipe down all the barstool legs", "Every stool, every leg. Degreaser + rag.", true);
  const art = q("Dust the art and light fixtures", "Use the extendable duster in the closet.", false, false);
  const deco = q("Take down the Halloween decorations", "Everything into the orange bins, bins to the top shelf in storage.");
  { const d = new Date(); d.setDate(d.getDate() + 10); deco.unlockOn = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; deco.unlockAt = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 5); }
  const sub = (quest, name, n, status, extra = {}) => qsubs.push({ id: id("qs"), questId: quest.id, questTitle: quest.title, uid: uidOf(name), name, note: "", photo: "", at: days(n), status, ...(status !== "pending" ? { reviewedBy: "Rogue", reviewedAt: days(n - 0.5), reviewNote: "" } : {}), ...extra });
  for (let i = 0; i < 7; i++) sub(under, i % 3 ? "Daniel" : "Wheatyn", 18 - i * 2, "approved");
  sub(art, "Josh", 12, "approved"); sub(under, "Josh", 3, "approved"); sub(under, "Daniel", 1, "approved");
  for (let i = 0; i < 4; i++) sub(under, "Daniel", 30 + i, "approved");
  sub(fridge, "Wheatyn", 0.2, "pending", { note: "Threw out two expired syrups.", photo: "/board/assets/drinks/upnext.jpg", stars: 3 });
  sub(under, "Josh", 2, "rejected", { reviewNote: "Still a lot of dust behind the second cooler." });
  // Recurring quests: reopen on a schedule, one person per round.
  const menus = q("Wipe down the menu boards", "Glass cleaner on the boards and the TV screens.", true); menus.every = "day"; menus.on = [];
  const cups = q("Restock the to-go cups and lids", "Fill both sleeves at the bar, extras from storage.", true); cups.every = "week"; cups.on = [1, 4];
  const ice = q("Clean the ice machine", "Empty, sanitize, let it refill. Follow the sheet on the side.", true); ice.every = "month"; ice.on = [1]; ice.stars = 2;
  const t = new Date(Date.now() - 5 * 3600e3); const todayKey = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
  sub(menus, "Wheatyn", 0.1, "approved", { round: todayKey });
}
const meName = () => me()?.name;
const questLevel = () => { const u = me(); return !u ? 0 : u.roleId === "owner" ? 2 : (u.overrides.quests ?? store.roles[u.roleId]?.perms.quests ?? 0); };
const needQuest = (lvl) => { if (questLevel() < lvl) throw new Error("Missing or insufficient permissions."); };
export function watchQuests(cb) { return watch(() => cb(structuredClone(quests))); }
const unlockAtOf = (key) => { if (!key) return null; const [y, m, d] = key.split("-").map(Number); return new Date(y, m - 1, d, 5); };
export async function saveQuest(session, qid, { title, details, repeat, open, stars = 1, unlockOn = "", every = "", on = [] }) {
  await wait(120); needQuest(2);
  // every/on: the schedule for recurring quests (see tools/quests/schedule.js); "" = not recurring.
  const data = { title, details, repeat: !!repeat || !!every, every: every || "", on: every ? on : [], open: open !== false, stars, unlockOn, unlockAt: unlockAtOf(unlockOn), updatedAt: now(), updatedBy: meName() };
  if (qid) { Object.assign(quests.find((x) => x.id === qid), data); changed(); return qid; }
  const x = { id: id("q"), ...data, createdAt: now(), createdBy: meName() };
  quests.unshift(x); changed(); return x.id;
}
let questSettings = { maxShown: 0, autoApprove: false };
// Phone notifications need the real hub (they go through its server).
const noPush = async () => { await wait(100); throw new Error("Phone notifications don't work in demo mode."); };
export const pushKey = noPush, pushSubscribe = noPush, pushUnsubscribe = async () => {}, pushTest = noPush;
export function watchQuestSettings(cb) { return watch(() => cb(structuredClone(questSettings))); }
export async function saveQuestSettings(session, changes) { await wait(80); needQuest(2); questSettings = { ...questSettings, ...changes }; changed(); }
export async function setQuestOpen(session, qid, open) { await wait(80); needQuest(2); Object.assign(quests.find((x) => x.id === qid), { open, updatedAt: now() }); changed(); }
export async function deleteQuest(qid) { await wait(80); needQuest(2); const i = quests.findIndex((x) => x.id === qid); if (i >= 0) quests.splice(i, 1); changed(); }
export function watchQuestSubs(cb) { return watch(() => cb(structuredClone(qsubs).sort((a, b) => b.at - a.at))); }
export async function submitQuest(session, quest, { note, photo, round = "", auto = false }) {
  await wait(150); needQuest(1);
  const qq = quests.find((x) => x.id === quest.id);
  if (!qq?.open) throw new Error("That quest is closed.");
  if (qq.unlockAt && qq.unlockAt > now()) throw new Error("Missing or insufficient permissions.");
  if (round && qsubs.some((s) => s.questId === quest.id && s.round === round && s.status !== "rejected")) throw new Error("Someone already did this one. It opens again soon.");
  qsubs.unshift({ id: id("qs"), ...(round ? { round } : {}), questId: quest.id, questTitle: quest.title, uid: session.uid, name: session.me.name, note: note || "", photo: photo || "", at: now(), stars: qq.stars || 1,
    ...(auto && questSettings.autoApprove ? { status: "approved", auto: true, reviewedBy: "Auto-approved", reviewedAt: now(), reviewNote: "" } : { status: "pending" }) });
  changed();
}
export async function reviewQuestSub(session, sub, { status, reviewNote, closeQuest }) {
  await wait(120); needQuest(2);
  Object.assign(qsubs.find((x) => x.id === sub.id), { status, reviewNote: reviewNote || "", reviewedBy: session.me.name, reviewedAt: now() });
  if (closeQuest) { const q = quests.find((x) => x.id === sub.questId); if (q) q.open = false; }
  changed();
}
export async function withdrawQuestSub(sid) {
  await wait(80);
  const i = qsubs.findIndex((x) => x.id === sid);
  if (i < 0) return;
  const s = qsubs[i];
  if (!(questLevel() >= 2 || (s.uid === currentUid && s.status === "pending"))) throw new Error("Missing or insufficient permissions.");
  qsubs.splice(i, 1); changed();
}
export async function giveStars(session, { uid, name, stars, reason }) {
  await wait(120); needQuest(2);
  qsubs.unshift({ id: id("qs"), kind: "manual", questId: "", questTitle: reason || (stars > 0 ? "Bonus star" : "Star taken back"), uid, name, note: "", photo: "",
    at: now(), status: "approved", stars, reviewedBy: session.me.name, reviewedAt: now(), reviewNote: "" });
  changed();
}

/* ---------- Menu Maker ---------- */
const menusStore = [];
if (!fresh) {
  const { TEMPLATES } = await import("../../tools/menus/index.js");
  const m = TEMPLATES.express.make();
  menusStore.push({ id: id("m"), ...m, title: "Express menu (sample)", event: "Trivia Night", updatedAt: new Date(Date.now() - 2 * 864e5), updatedBy: "Rogue", createdAt: new Date(Date.now() - 5 * 864e5), createdBy: "Rogue", createdUid: Object.values(store.users).find((u) => u.name === "Rogue")?.uid });
}
const menuLevel = () => { const u = me(); return !u ? 0 : u.roleId === "owner" ? 2 : (u.overrides.menus ?? store.roles[u.roleId]?.perms.menus ?? 0); };
export function watchMenus(cb) { return watch(() => cb(structuredClone(menusStore).sort((a, b) => b.updatedAt - a.updatedAt))); }
export async function saveMenu(session, mid, data) {
  await wait(150);
  if (menuLevel() < 1) throw new Error("Missing or insufficient permissions.");
  if (mid) { Object.assign(menusStore.find((x) => x.id === mid), structuredClone(data), { updatedAt: now(), updatedBy: session.me.name }); changed(); return mid; }
  const x = { id: id("m"), ...structuredClone(data), updatedAt: now(), updatedBy: session.me.name, createdAt: now(), createdBy: session.me.name, createdUid: session.uid };
  menusStore.unshift(x); changed(); return x.id;
}
export async function deleteMenu(mid) {
  await wait(100);
  const i = menusStore.findIndex((x) => x.id === mid);
  if (i < 0) return;
  if (!(menuLevel() >= 2 || menusStore[i].createdUid === currentUid)) throw new Error("Missing or insufficient permissions.");
  menusStore.splice(i, 1); changed();
}

/* ---------- Sales (demo: about 2½ years of made-up days, so Year over year has something to show, with trivia Wednesdays and karaoke every other Friday) ---------- */
const sales = (() => {
  let a = 7;
  const r = () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const base = [950, 620, 560, 680, 760, 1250, 1520], out = new Map(), p2 = (n) => String(n).padStart(2, "0");
  for (let i = 900; i >= 1; i--) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const key = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`, w = d.getDay();
    let s = base[w] * (1 + ((900 - i) / 900) * 0.3) * (0.88 + r() * 0.24), e = "";
    if (w === 3) { e = "Trivia Night"; s *= 1.4 + r() * 0.2; }
    if (w === 5 && Math.floor(i / 7) % 2 === 0) { e = "Karaoke Night"; s *= 1.25 + r() * 0.15; }
    out.set(key, { s: Math.round(s * 100) / 100, t: Math.round(s / (13 + r() * 3)), e, n: "", updatedBy: "Rogue", updatedAt: now() });
  }
  return out;
})();
const salesLevel = () => { const u = me(); return !u ? 0 : u.roleId === "owner" ? 2 : (u.overrides.sales ?? store.roles[u.roleId]?.perms.sales ?? 0); };
const needSales = (lvl) => { if (salesLevel() < lvl) throw new Error("Missing or insufficient permissions."); };
export function watchSales(cb) { return watch(() => cb([...sales].map(([d, x]) => ({ d, ...structuredClone(x) })))); }
export async function saveSalesDays(session, days) {
  await wait(150); needSales(1);
  for (const x of days) sales.set(x.d, { s: x.s, t: x.t ?? null, e: x.e || "", n: x.n || "", updatedBy: session.me.name, updatedAt: now() });
  changed();
}
export async function deleteSalesDay(d) { await wait(80); needSales(2); sales.delete(d); changed(); }
