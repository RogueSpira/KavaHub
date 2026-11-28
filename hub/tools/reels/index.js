// Reel Maker: short vertical videos (1080×1920) in the Kava & Co. look for Instagram Reels and Stories.
// Pick a template, fill it in (or pull from TV Screens), watch the preview, then "Make video" records
// it right here and hands it to the share sheet (Instagram, Photos…) or downloads it.
// No music is added: pick a sound inside Instagram after uploading.
import { h, clear, field, seg } from "../../js/ui.js";
import { W, H, TEMPLATES, LOOKS, drawFrame, DISPLAY } from "./draw.js";
import { Muxer, ArrayBufferTarget } from "../../vendor/mp4-muxer.mjs";
import { withDefaults, occurrences, businessDate, crewFor, dateOfKey, themeFor } from "../../js/tv-shared.js";

const add = (el, ...kids) => { el.append(...kids.flat(Infinity).filter((k) => k != null && k !== false)); return el; };
const LOGO = "/board/assets/mandarin-logo.png", MANNY = "/board/assets/manny.png";
const LENGTHS = [7, 10, 15];

// Images from the hub itself (uploads, board assets) can go into the video; pictures from other
// sites (like Google Drive) can't be recorded by the browser, so those are skipped.
const sameSite = (src) => typeof src === "string" && (src.startsWith("/") || src.startsWith(location.origin) || src.startsWith("blob:") || src.startsWith("data:"));
const loadImg = (src) => new Promise((res) => {
  if (!src || !sameSite(src)) { res(null); return; }
  const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src;
});

// Making the video. Instagram needs H.264 MP4, so every path below produces exactly that.
//  1. The browser's built-in encoder (WebCodecs): Chrome, Edge, Safari, most phones. Fast.
//  2. If that's missing or fails (e.g. Firefox), a bundled H.264 encoder that runs in the page
//     (WebAssembly). Works in every modern browser; a bit slower.
// Both draw each frame at full size off-screen, so the video never depends on playback speed.
const FPS = 30;
// Normal reels hold the end card a moment; full-screen ones (pause game) loop, so exactly D seconds.
const frameCount = (seconds, reel) => Math.round((seconds + (TEMPLATES[reel?.template]?.fullBleed ? 0 : 0.3)) * FPS);
const tick = () => new Promise((r) => setTimeout(r, 0));

async function h264Config() {
  if (!window.VideoEncoder || !window.VideoFrame) return null;
  for (const codec of ["avc1.640034", "avc1.640033", "avc1.640032", "avc1.640028", "avc1.4d0034", "avc1.4d0028", "avc1.42003e", "avc1.420034", "avc1.42002a"]) {
    for (const hardwareAcceleration of ["no-preference", "prefer-software"]) {
      const config = { codec, width: W, height: H, bitrate: 10_000_000, framerate: FPS, hardwareAcceleration, avc: { format: "avc" } };
      try { if ((await VideoEncoder.isConfigSupported(config)).supported) return config; } catch {}
    }
  }
  return null;
}
async function encodeWebCodecs(reel, assets, onProgress) {
  const config = await h264Config();
  if (!config) return null;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d");
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({ target, video: { codec: "avc", width: W, height: H, frameRate: FPS }, fastStart: "in-memory" });
  let failed = null, chunks = 0;
  const enc = new VideoEncoder({
    output: (chunk, meta) => {
      try {
        if (!chunks && !meta?.decoderConfig?.description) throw new Error("encoder gave no H.264 header");
        muxer.addVideoChunk(chunk, meta); chunks++;
      } catch (e) { failed = e; }
    },
    error: (e) => { failed = e; },
  });
  try { enc.configure(config); } catch (e) { return null; }
  const D = reel.seconds, frames = frameCount(D, reel), us = 1e6 / FPS;
  for (let i = 0; i < frames && !failed; i++) {
    drawFrame(g, Math.min(i / FPS, D), reel, assets);
    const frame = new VideoFrame(c, { timestamp: Math.round(i * us), duration: Math.round(us) });
    try { enc.encode(frame, { keyFrame: i % (FPS * 2) === 0 }); } catch (e) { failed = e; }
    frame.close();
    while (enc.encodeQueueSize > 6 && !failed) await new Promise((r) => setTimeout(r, 5));
    if (i % 6 === 0) { onProgress(i / frames); await tick(); }
  }
  if (!failed) await enc.flush().catch((e) => { failed = e; });
  try { enc.close(); } catch {}
  if (failed || chunks < frames * 0.9) { console.warn("Built-in H.264 encoder didn't work, using the bundled one", failed); return null; }
  muxer.finalize();
  return new Blob([target.buffer], { type: "video/mp4" });
}

let hmeLoading = null;
function loadHme() {
  if (window.HME) return Promise.resolve(window.HME);
  hmeLoading ||= new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = "/vendor/h264-mp4-encoder.web.js";
    s.onload = () => (window.HME ? res(window.HME) : rej(new Error("Video encoder didn't load")));
    s.onerror = () => { hmeLoading = null; rej(new Error("Couldn't load the video encoder. Check the connection and try again.")); };
    document.head.append(s);
  });
  return hmeLoading;
}
async function encodeWasm(reel, assets, onProgress) {
  const HME = await loadHme();
  const enc = await HME.createH264MP4Encoder();
  enc.width = W; enc.height = H; enc.frameRate = FPS;
  enc.speed = 10; enc.quantizationParameter = 24; enc.groupOfPictures = FPS * 2;
  enc.initialize();
  try {
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d", { willReadFrequently: true });
    const D = reel.seconds, frames = frameCount(D, reel);
    for (let i = 0; i < frames; i++) {
      drawFrame(g, Math.min(i / FPS, D), reel, assets);
      enc.addFrameRgba(g.getImageData(0, 0, W, H).data);
      onProgress(i / frames);
      await tick();
    }
    enc.finalize();
    const bytes = enc.FS.readFile(enc.outputFilename);
    return new Blob([bytes], { type: "video/mp4" });
  } finally {
    try { enc.FS.unlink(enc.outputFilename); } catch {}
    try { enc.delete(); } catch {}
  }
}

// Phone photos can be 12+ megapixels; drawing that 30 times a second is slow. Keep a copy that's
// just big enough for a 1080-wide video.
function shrink(img, max = 1500) {
  if (!img) return null;
  const w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, max / Math.max(w, h));
  if (k >= 1) return img;
  const c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = Math.round(h * k);
  const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

export function mount(el, ctx) {
  let tv = null;
  const reel = { template: "drink", look: "cream", seconds: 10, data: {} };
  const assets = { logo: null, manny: null, photo: null, items: new Map() }; // items: list-row photos, by URL
  let photoUrl = "", photoSource = "";
  // #/tool/reels/event/<eventId>: opened from an event in TV Screens; filled in once TV data arrives.
  let wantEvent = ctx.sub[0] === "event" ? ctx.sub[1] || "" : "";
  if (wantEvent) reel.template = "event";
  // Monthly recap: which month, the photos added to the community folder that month, and which are in.
  // Early in a month (first week) it starts on last month, so the recap is ready to go.
  const recap = { month: (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() - (d.getDate() <= 7 ? 1 : 0), 1); })(), list: null, error: "", loading: false };
  Promise.all([loadImg(LOGO), loadImg(MANNY)]).then(([l, m]) => { assets.logo = l; assets.manny = m; });
  document.fonts?.load?.(`80px ${DISPLAY.split(",")[0]}`).catch(() => {});

  const fillDefaults = () => {
    const tpl = TEMPLATES[reel.template];
    reel.data = Object.fromEntries(tpl.fields.map(([k, , ex]) => [k, tpl.blank ? "" : ex]));
    if (tpl.list) reel.data.items = structuredClone(tpl.list.sample || []);
    reel.data.end = tpl.end;
    const lengths = tpl.lengths || LENGTHS;
    if (!lengths.includes(reel.seconds)) reel.seconds = tpl.seconds || 10;
    if (reel.template === "week" && tv) fillWeek();
    if (reel.template === "recap") { reel.data.photos = []; recap.list = null; if (tv) loadRecapMonth(); }
    if (reel.template === "pause") Object.assign(reel.data, { emoji: "🥥", flash: 2, target: "middle", emoteUpload: !!assets.items.get("pause:emote") });
    loadRowImages();
    setPhoto(null);
  };

  /* ---------- layout ---------- */
  const form = h("div", { class: "mm-edit" });
  // The preview draws at half size (4× fewer pixels) so typing stays smooth; the video is full size.
  const PREVIEW = 0.5;
  const canvas = h("canvas", { width: W * PREVIEW, height: H * PREVIEW, class: "rm-canvas" });
  const g = canvas.getContext("2d");
  const playBtn = h("button", { class: "btn small", type: "button", onclick: () => { start = performance.now(); playing = true; } }, "↺ Play again");
  const makeBtn = h("button", { class: "btn primary", type: "button", onclick: makeVideo }, "🎬 Make video");
  const status = h("div", { class: "muted small" });
  const result = h("div", { class: "rm-result" });
  const tool = h("div", { class: "mm-tool", "data-pane": "edit" }, form,
    h("div", { class: "mm-preview" }, h("div", { class: "rm-stage" }, canvas), h("div", { class: "sq-actions" }, playBtn, makeBtn), status, result));
  const mobileTabs = h("div", { class: "mm-mobile-tabs" }, seg([{ value: "edit", label: "Edit" }, { value: "preview", label: "Preview" }], "edit",
    (v) => { tool.dataset.pane = v; }, { small: true }));
  add(el, h("div", { class: "pane-head" }, h("p", { class: "muted" }, "Make a short vertical video for Reels or Stories. Add your music in Instagram after uploading."), mobileTabs), tool);

  /* ---------- the form ---------- */
  const pullBox = h("div");
  function build() {
    const tpl = TEMPLATES[reel.template];
    add(clear(form),
      h("div", { class: "card form" },
        field("Template", h("div", { class: "rm-templates" }, Object.entries(TEMPLATES).map(([k, t]) => h("button", { type: "button", class: `rm-tpl${k === reel.template ? " on" : ""}`,
          onclick: () => { if (k === reel.template) return; reel.template = k; fillDefaults(); build(); restart(); } }, h("span", { class: "rm-tpl-icon" }, t.icon), t.name)))),
        tpl.fullBleed ? null : field("Background", h("div", { class: "rm-looks" }, Object.entries(LOOKS).map(([k, l]) => h("button", { type: "button", class: `rm-look${k === reel.look ? " on" : ""}`,
          onclick: (e) => { reel.look = k; e.currentTarget.parentElement.querySelectorAll(".rm-look").forEach((b) => b.classList.toggle("on", b === e.currentTarget)); restart(); } },
          h("span", { class: "rm-swatch", style: { background: l.swatch } }), l.name)))),
        field("Length", seg((tpl.lengths || LENGTHS).map((s) => ({ value: s, label: `${s} sec` })), reel.seconds, (v) => { reel.seconds = v; restart(); }))),
      pullBox,
      h("div", { class: "card form" },
        tpl.fields.map(([k, label, ex]) => field(label, input(k, k === "desc" ? "textarea" : "text", ex))),
        tpl.photo ? field(tpl.photo, photoPicker()) : null,
        tpl.list ? listEditor(tpl.list) : null,
        tpl.fullBleed ? null : field("Last screen says", input("end", "text"), "Shows over the logo at the very end.")),
      reel.template === "pause" ? pauseCard() : null);
    paintPulls();
  }
  function input(k, kind, hint = "") {
    const attrs = { class: kind === "textarea" ? "input textarea" : "input", maxlength: k === "desc" ? "140" : "60", placeholder: hint,
      oninput: (e) => { reel.data[k] = e.target.value; } };
    return kind === "textarea" ? h("textarea", { ...attrs, rows: "2" }, reel.data[k] || "") : h("input", { ...attrs, value: reel.data[k] || "" });
  }
  // Editable rows for list templates. spec.top: inputs side by side; spec.below: one under them.
  function listEditor(spec) {
    const box = h("div", { class: "mm-edit" });
    const inp = (it, [k, placeholder, max, cls]) => h("input", { class: `input${cls ? ` ${cls}` : ""}`, value: it[k] || "", maxlength: String(max), placeholder, oninput: (e) => { it[k] = e.target.value; } });
    const blank = () => Object.fromEntries([...spec.top, spec.below].map(([k]) => [k, ""]));
    const paint = () => {
      clear(box);
      reel.data.items.forEach((it, i) => add(box, h("div", { class: "mm-item-row" },
        h("div", { class: "mm-item-top" }, spec.top.map((c) => inp(it, c)),
          spec.photo ? rowPhoto(it, paint) : null,
          h("button", { class: "icon-btn small", type: "button", "aria-label": "Remove", onclick: () => { reel.data.items.splice(i, 1); paint(); } }, "✕")),
        inp(it, spec.below))));
      if (reel.data.items.length < spec.max) add(box, h("button", { class: "btn small", type: "button", onclick: () => { reel.data.items.push(blank()); paint(); } }, spec.addLabel));
    };
    paint();
    return field(spec.label, box);
  }
  // A row's photo (e.g. the event's flyer): tap to add or change, × to remove.
  function rowPhoto(it, repaint) {
    const fileIn = h("input", { type: "file", accept: "image/*", hidden: true, onchange: (e) => {
      const f = e.target.files[0]; e.target.value = ""; if (!f) return;
      it.image = URL.createObjectURL(f); loadRowImages(); repaint();
    } });
    return h("span", { class: "rm-rowpic" },
      h("button", { type: "button", class: "rm-rowpic-btn", title: it.image ? "Change photo" : "Add a photo", onclick: () => fileIn.click() },
        it.image ? h("img", { src: it.image, alt: "" }) : "📷"),
      it.image ? h("button", { type: "button", class: "rm-rowpic-x", "aria-label": "Remove photo", onclick: () => { it.image = ""; repaint(); } }, "×") : null, fileIn);
  }
  // Load (and shrink) every row photo so the preview and the video can draw them.
  function loadRowImages() {
    for (const it of reel.data.items || []) {
      const src = it.image;
      if (!src || assets.items.has(src) || !sameSite(src)) continue;
      assets.items.set(src, null);
      loadImg(src).then((img) => { if (img) assets.items.set(src, shrink(img, 500)); else assets.items.delete(src); });
    }
  }
  function photoPicker() {
    const wrap = h("div", { class: "tv-photo" });
    const fileIn = h("input", { type: "file", accept: "image/*", hidden: true, onchange: (e) => {
      const f = e.target.files[0]; e.target.value = ""; if (!f) return;
      setPhoto(URL.createObjectURL(f), "upload"); paintPhoto();
    } });
    const paintPhoto = () => add(clear(wrap),
      photoUrl ? h("img", { class: "tv-thumb", src: photoUrl, alt: "" }) : h("div", { class: "tv-thumb empty" }, "🖼️"),
      h("div", { class: "tv-photo-btns" }, h("button", { class: "btn small", type: "button", onclick: () => fileIn.click() }, photoUrl ? "Change" : "📷 Add photo"),
        photoUrl ? h("button", { class: "btn small ghost", type: "button", onclick: () => { setPhoto(null); paintPhoto(); } }, "Remove") : null), fileIn);
    paintPhoto();
    return wrap;
  }
  function setPhoto(src, from = "") {
    if (photoUrl.startsWith("blob:") && photoSource === "upload") URL.revokeObjectURL(photoUrl);
    photoUrl = src || ""; photoSource = from; assets.photo = null;
    if (src) loadImg(src).then((img) => { if (photoUrl === src) assets.photo = shrink(img); });
  }

  /* ---------- pause game ---------- */
  const EMOJIS = ["🥥", "🍹", "🧋", "⭐", "🔥", "❤️", "🎉", "🌴", "🍍", "👻", "🎃", "💀"];
  const pauseUrls = { hidden: "", emote: "" };
  // Hidden image and an uploaded emote, kept in assets.items so the preview and video can draw them.
  function setPauseImage(kind, src) {
    const key = `pause:${kind}`;
    if (pauseUrls[kind].startsWith("blob:")) URL.revokeObjectURL(pauseUrls[kind]);
    pauseUrls[kind] = src || ""; assets.items.delete(key);
    if (src) { assets.items.set(key, null); loadImg(src).then((img) => { if (pauseUrls[kind] === src && img) assets.items.set(key, shrink(img, kind === "emote" ? 500 : 1500)); }); }
  }
  function imagePick(kind, emptyIcon, onChange) {
    const wrap = h("div", { class: "tv-photo" });
    const fileIn = h("input", { type: "file", accept: "image/*", hidden: true, onchange: (e) => {
      const f = e.target.files[0]; e.target.value = ""; if (!f) return;
      setPauseImage(kind, URL.createObjectURL(f)); onChange?.(true); paint();
    } });
    const paint = () => add(clear(wrap),
      pauseUrls[kind] ? h("img", { class: "tv-thumb", src: pauseUrls[kind], alt: "" }) : h("div", { class: "tv-thumb empty" }, emptyIcon),
      h("div", { class: "tv-photo-btns" }, h("button", { class: "btn small", type: "button", onclick: () => fileIn.click() }, pauseUrls[kind] ? "Change" : "📷 Add image"),
        pauseUrls[kind] ? h("button", { class: "btn small ghost", type: "button", onclick: () => { setPauseImage(kind, ""); onChange?.(false); paint(); } }, "Remove") : null), fileIn);
    paint();
    return wrap;
  }
  function pauseCard() {
    const d = reel.data;
    const emojiRow = h("div", { class: "rm-emojis" });
    const paintEmojis = () => add(clear(emojiRow), EMOJIS.map((e) => h("button", { type: "button", class: `rm-emoji${!d.emoteUpload && d.emoji === e ? " on" : ""}`,
      onclick: () => {
        // Keep the "Pause when the … hits the line!" text in step with the emoji.
        if (d.kicker?.includes(d.emoji)) d.kicker = d.kicker.replace(d.emoji, e);
        d.emoji = e; d.emoteUpload = false; build(); restart();
      } }, e)));
    paintEmojis();
    return h("div", { class: "card form" },
      field("Hidden image (shows only for a split second)", imagePick("hidden", "🙈"), "What people see if they pause at the right moment."),
      field("What falls", emojiRow),
      field("…or your own picture", imagePick("emote", "🖼️", (on) => { d.emoteUpload = on; paintEmojis(); restart(); }), "A PNG with a see-through background works best (Manny, a drink, a logo)."),
      field("Where the line is", seg([{ value: "high", label: "High" }, { value: "middle", label: "Middle" }, { value: "low", label: "Low" }], d.target || "middle", (v) => { d.target = v; restart(); })),
      field("How long the hidden image flashes", seg([{ value: 1, label: "1 frame (hard)" }, { value: 2, label: "2 frames" }, { value: 3, label: "3 frames (easy)" }], d.flash || 2, (v) => { d.flash = v; restart(); }),
        "The video runs at 30 frames a second. Instagram sometimes blurs a 1-frame flash; 2–3 is safer. The preview shows it a little longer so you can check it."),
      h("p", { class: "muted small" }, "The length sets the speed: 5 sec falls fast, 10 sec falls slow. The reel loops straight back to the start."));
  }

  /* ---------- monthly recap: photos from the community Drive folder ---------- */
  const MAX_RECAP = 15;
  const monthName = (d) => d.toLocaleDateString([], { month: "long" });
  function recapFolder() { return withDefaults("community", tv?.community).driveFolder || (ctx.api.mode === "demo" ? "demo" : ""); }
  async function loadRecapMonth() {
    const folder = recapFolder();
    recap.list = null; recap.error = "";
    if (!folder) { recap.error = "No community photo folder is set yet. Add it in TV Screens → Community Photos."; paintPulls(); return; }
    recap.loading = true; paintPulls();
    // Title follows the month unless someone changed it.
    if (!reel.data.title || /^(This Month|[A-Z][a-z]+) at Mandarin$/.test(reel.data.title)) { reel.data.title = `${monthName(recap.month)} at Mandarin`; build(); }
    const m = recap.month, from = new Date(m.getFullYear(), m.getMonth(), 1), to = new Date(m.getFullYear(), m.getMonth() + 1, 1);
    try {
      const list = await ctx.api.listDrivePhotos(folder, from, to);
      if (recap.month !== m) return;
      recap.list = list;
      // Start with up to 15, spread across the month.
      const step = list.length / Math.min(MAX_RECAP, list.length || 1);
      reel.data.photos = list.length <= MAX_RECAP ? list.map((p) => `drive:${p.id}`) : Array.from({ length: MAX_RECAP }, (_, i) => `drive:${list[Math.floor(i * step)].id}`);
      loadRecapPhotos();
    } catch (e) { recap.error = `Couldn't read the community folder: ${e.message}`; }
    recap.loading = false; paintPulls(); restart();
  }
  // Fetch the chosen photos (3 at a time) so the preview and the video can draw them.
  let recapQueue = Promise.resolve();
  function loadRecapPhotos() {
    const todo = (reel.data.photos || []).filter((k) => !assets.items.has(k));
    for (const k of todo) assets.items.set(k, null);
    const run = async (k) => {
      try {
        const src = await ctx.api.drivePhoto(k.slice(6));
        const img = await loadImg(src);
        if (img) assets.items.set(k, shrink(img, 1100)); else assets.items.delete(k);
        if (src.startsWith("blob:")) URL.revokeObjectURL(src);
      } catch (e) { assets.items.delete(k); console.warn("[reels] photo", k, e.message); }
      paintRecapCount();
    };
    const lanes = [0, 1, 2].map((n) => todo.filter((_, i) => i % 3 === n));
    recapQueue = Promise.all(lanes.map(async (lane) => { for (const k of lane) await run(k); }));
    paintRecapCount();
  }
  const recapCount = h("span", { class: "muted small" });
  function paintRecapCount() {
    const sel = reel.data.photos || [];
    const ready = sel.filter((k) => assets.items.get(k)).length;
    recapCount.textContent = `${sel.length} of ${MAX_RECAP} picked${ready < sel.length ? ` · loading ${ready}/${sel.length}…` : ""}`;
  }
  function recapPicker() {
    const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() - i, 1); });
    const monthSel = h("select", { class: "input", onchange: (e) => { recap.month = months[Number(e.target.value)]; loadRecapMonth(); } },
      months.map((d, i) => h("option", { value: i, selected: d.getTime() === recap.month.getTime() }, d.toLocaleDateString([], { month: "long", year: "numeric" }))));
    const grid = h("div", { class: "rm-recap-grid" });
    const paintGrid = () => {
      clear(grid);
      for (const p of recap.list || []) {
        const k = `drive:${p.id}`, on = reel.data.photos.includes(k);
        add(grid, h("button", { type: "button", class: `rm-recap-pic${on ? " on" : ""}`, title: p.at.toLocaleDateString(),
          onclick: () => {
            const sel = reel.data.photos;
            if (on) sel.splice(sel.indexOf(k), 1);
            else if (sel.length >= MAX_RECAP) { ctx.toast(`Up to ${MAX_RECAP} photos. Take one out first.`, "err"); return; }
            else { sel.push(k); sel.sort((a, b) => order(a) - order(b)); }
            loadRecapPhotos(); paintGrid(); restart();
          } }, h("img", { src: p.thumb, alt: "", loading: "lazy" }), on ? h("span", { class: "rm-recap-n" }, reel.data.photos.indexOf(k) + 1) : null));
      }
    };
    const order = (k) => (recap.list || []).findIndex((p) => `drive:${p.id}` === k);
    paintGrid(); paintRecapCount();
    const list = recap.list || [];
    return h("div", { class: "card form" },
      field("Month", monthSel, "Photos added to the community Drive folder that month."),
      recap.error ? h("p", { class: "modal-err" }, recap.error)
        : recap.loading ? h("p", { class: "loading" }, "Looking in the folder…")
        : !list.length ? h("p", { class: "muted" }, "No photos were added to the folder that month.")
        : [h("div", { class: "rm-recap-bar" }, recapCount,
            h("button", { class: "btn small ghost", type: "button", onclick: () => { reel.data.photos = []; paintGrid(); paintRecapCount(); restart(); } }, "Clear"),
            h("button", { class: "btn small ghost", type: "button", onclick: () => { reel.data.photos = list.slice(0, MAX_RECAP).map((p) => `drive:${p.id}`); loadRecapPhotos(); paintGrid(); restart(); } }, `First ${Math.min(MAX_RECAP, list.length)}`)),
          h("p", { class: "muted small" }, `Tap photos to put them in or take them out (up to ${MAX_RECAP}). They play in the order they were added.`),
          grid]);
  }

  /* ---------- pull from TV Screens ---------- */
  // Event promo from one occurrence of a TV Screens event ({ ev, date, key }).
  function fillFromEvent(o) {
    const ev = o.ev, days = Math.round((o.date - businessDate()) / 864e5);
    reel.data.title = ev.title;
    reel.data.when = `${o.date.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}${ev.time ? ` · ${ev.time}` : ""}`;
    reel.data.kicker = days === 0 ? "Tonight" : days === 1 ? "Tomorrow" : days < 7 ? `This ${o.date.toLocaleDateString([], { weekday: "long" })}` : "Coming up";
    const theme = ev.featured ? themeFor(ev, o.date) : "";
    reel.data.desc = (ev.details || (theme ? `This month's theme: ${theme}` : "") || "").replace(/\*\*/g, "");
    setPhoto(ev.image && sameSite(ev.image) ? ev.image : null, ev.image ? "hub" : "");
  }
  // Next time the event happens (or its date, if it's a one-off that's already passed).
  function nextOf(eventId) {
    const items = withDefaults("events", tv?.events).items || [];
    const hit = occurrences(items, businessDate(), 90).find((o) => o.ev.id === eventId);
    if (hit) return hit;
    const ev = items.find((x) => x.id === eventId);
    return ev ? { ev, date: ev.date ? dateOfKey(ev.date) : businessDate(), key: ev.date || "" } : null;
  }
  // "This week at Mandarin": the next 7 days of events, one line per day (same-day events joined).
  function fillWeek() {
    const from = businessDate();
    const to = new Date(from); to.setDate(from.getDate() + 6);
    const short = (d) => d.toLocaleDateString([], { month: "short", day: "numeric" });
    reel.data.kicker = `${short(from)} – ${short(to)}`;
    const byDay = new Map();
    for (const o of occurrences(withDefaults("events", tv?.events).items, from, 7)) {
      if (!byDay.has(o.key)) byDay.set(o.key, { date: o.date, evs: [] });
      byDay.get(o.key).evs.push(o.ev);
    }
    reel.data.items = [...byDay.values()].slice(0, 7).map(({ date, evs }) => ({
      image: evs.map((e) => e.image).find(sameSite) || "",
      day: `${date.toLocaleDateString([], { weekday: "short" })} ${date.getMonth() + 1}/${date.getDate()}`,
      name: evs.map((e) => e.title).join(" + "),
      time: [...new Set(evs.map((e) => e.time).filter(Boolean))].join(" · "),
    }));
  }

  function paintPulls() {
    clear(pullBox);
    if (!tv) return;
    const t = reel.template;
    const pickRow = (label, options, onPick) => options.length ? add(pullBox, h("div", { class: "card form" }, field(label,
      h("select", { class: "input", onchange: (e) => { const o = options[Number(e.target.value)]; if (o) { onPick(o); build(); restart(); } } },
        h("option", { value: "" }, "Choose…"), options.map((o, i) => h("option", { value: i }, o.label)))))) : null;
    if (t === "event") {
      const occ = occurrences(withDefaults("events", tv.events).items, businessDate(), 30);
      const seen = new Set();
      const opts = occ.filter((o) => (seen.has(o.ev.id) ? false : seen.add(o.ev.id))).slice(0, 15).map((o) => ({
        label: `${o.ev.title} · ${o.date.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}`, o }));
      pickRow("Fill from an upcoming event", opts, ({ o }) => fillFromEvent(o));
    } else if (t === "recap") {
      add(pullBox, recapPicker());
    } else if (t === "week") {
      add(pullBox, h("div", { class: "card" }, h("button", { class: "btn small", type: "button", onclick: () => { fillWeek(); loadRowImages(); build(); restart(); } }, "↻ Fill from this week's events"),
        h("p", { class: "muted small", style: { marginTop: "8px" } }, "Pulls the next 7 days from TV Screens. Edit or remove any line after.")));
    } else if (t === "specials") {
      const sp = withDefaults("specials", tv.specials).items || [];
      if (sp.length) add(pullBox, h("div", { class: "card" }, h("button", { class: "btn small", type: "button", onclick: () => {
        reel.data.items = sp.slice(0, 5).map((x) => ({ name: x.name, desc: (x.desc || "").replace(/\*\*/g, ""), price: "" }));
        build(); restart();
      } }, `Fill from TV specials (${Math.min(5, sp.length)})`), h("p", { class: "muted small", style: { marginTop: "8px" } }, "Then add the prices.")));
    } else if (t === "staff") {
      const roster = withDefaults("crew", tv.crew).roster || [];
      const today = crewFor(tv.crew);
      pickRow("Fill from Who's Working", roster.map((p) => ({ label: `${p.name}${today.opener?.id === p.id || today.closer?.id === p.id ? " (working today)" : ""}`, p })), ({ p }) => {
        reel.data.title = p.name;
        if (p.photo && sameSite(p.photo)) setPhoto(p.photo, "hub");
      });
    } else if (t === "drink") {
      const items = [...(withDefaults("signature", tv.signature).items || []).map((x) => ({ label: `${x.drink} (${x.staff || "signature"})`, name: x.drink, desc: x.desc, image: x.image })),
        ...(withDefaults("specials", tv.specials).items || []).map((x) => ({ label: `${x.name} (special)`, name: x.name, desc: x.desc, image: x.image }))];
      pickRow("Fill from TV specials / signature drinks", items, (x) => {
        reel.data.title = x.name; reel.data.desc = (x.desc || "").replace(/\*\*/g, "");
        if (x.image && sameSite(x.image)) setPhoto(x.image, "hub");
      });
    }
  }

  /* ---------- preview loop ---------- */
  // ~30 fps is plenty for a preview. Skips drawing while the preview is hidden (phone Edit tab,
  // another browser tab) or while the video is being made.
  let start = performance.now(), playing = true, raf = 0, busy = false, last = 0, quietUntil = 0;
  // While someone is typing, hold the preview still so every keystroke gets the whole CPU;
  // it catches up a moment after they pause.
  form.addEventListener("input", () => { quietUntil = performance.now() + 300; });
  const restart = () => { start = performance.now(); playing = true; };
  function loop(now) {
    raf = requestAnimationFrame(loop);
    if (busy || document.hidden || now - last < 32 || now < quietUntil || !canvas.offsetParent) return;
    last = now;
    let t = (now - start) / 1000;
    const hold = TEMPLATES[reel.template]?.fullBleed ? 0 : 0.8;
    if (t > reel.seconds + hold) { start = now; t -= reel.seconds + hold; } // loop (short pause on the end card)
    g.setTransform(PREVIEW, 0, 0, PREVIEW, 0, 0);
    drawFrame(g, Math.min(t, reel.seconds), reel, assets, PREVIEW);
  }

  /* ---------- export ---------- */
  async function makeVideo() {
    if (busy) return;
    if (reel.template === "pause") {
      if (!assets.photo || !assets.items.get("pause:hidden")) { ctx.toast(!assets.photo ? "Add a base image first." : "Add the hidden image first.", "err"); return; }
    }
    if (reel.template === "recap") {
      const sel = reel.data.photos || [];
      if (!sel.length) { ctx.toast("Pick some photos first.", "err"); return; }
      if (sel.some((k) => !assets.items.get(k))) {
        status.textContent = "Waiting for the photos to finish loading…";
        await recapQueue;
        if (sel.some((k) => !assets.items.get(k))) { ctx.toast("Some photos couldn't load. Take them out or try again.", "err"); status.textContent = ""; return; }
      }
    }
    if (assets.photo == null && photoUrl) await new Promise((r) => setTimeout(r, 300));
    await document.fonts?.ready;
    busy = true; makeBtn.disabled = true; playBtn.disabled = true; clear(result);
    const progress = (p) => { status.textContent = `Making the video… ${Math.round(p * 100)}% (keep this screen open)`; };
    let blob = null;
    try {
      blob = await encodeWebCodecs(reel, assets, progress).catch((e) => { console.warn(e); return null; });
      if (!blob) blob = await encodeWasm(reel, assets, progress);
    } catch (e) {
      console.error(e);
      status.textContent = `Couldn't make the video: ${e.message || e}`;
    }
    busy = false; makeBtn.disabled = false; playBtn.disabled = false; restart();
    if (blob) showResult(blob);
  }
  function showResult(blob) {
    const name = `kava-${reel.template}-${(reel.data.title || "reel").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30)}.mp4`;
    const file = new File([blob], name, { type: blob.type });
    const url = URL.createObjectURL(blob);
    status.textContent = `Done · ${(blob.size / 1e6).toFixed(1)} MB · MP4 (H.264, ready for Instagram)`;
    const canShare = navigator.canShare?.({ files: [file] });
    add(result,
      h("video", { class: "rm-video", src: url, controls: true, playsinline: true, muted: true, loop: true }),
      h("div", { class: "sq-actions" },
        canShare ? h("button", { class: "btn primary", type: "button", onclick: async () => {
          try { await navigator.share({ files: [file], title: reel.data.title || "Kava & Co." }); } catch (e) { if (e.name !== "AbortError") ctx.toast(e.message, "err"); }
        } }, "📤 Share (Instagram, Photos…)") : null,
        h("a", { class: "btn", href: url, download: name }, "⬇ Download")));
    ctx.log("Made a reel", `${TEMPLATES[reel.template].name}: ${reel.data.title || ""}`);
  }

  fillDefaults(); build(); raf = requestAnimationFrame(loop);
  const stopTv = ctx.api.watchTv((d) => {
    const first = !tv; tv = d || {};
    if (first && wantEvent) {
      const o = nextOf(wantEvent); wantEvent = "";
      if (o) { fillFromEvent(o); build(); restart(); return; }
      ctx.toast("That event wasn't found.", "err");
    }
    if (first && reel.template === "week") { fillWeek(); loadRowImages(); build(); }
    else if (first && reel.template === "recap") loadRecapMonth();
    else paintPulls();
  });
  return () => { cancelAnimationFrame(raf); stopTv(); if (photoSource === "upload" && photoUrl) URL.revokeObjectURL(photoUrl); };
}
