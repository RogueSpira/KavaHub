// Holiday look for the TV board: a garland with bows, ornaments and twinkling lights across the
// top, tinsel hanging down both sides and along the news ticker, and (optionally) falling snow.
// Turned on in Kava Hub → TV Screens → Screens (saved in tv/config as `holiday`):
//   holiday: { on: true, snow: "off" | "light" | "heavy", until: "2027-01-02" }
// `until` is optional: from that day on the TVs go back to normal by themselves.
// Kept light for Fire TV sticks: everything is drawn once, and only opacity/transform animate.

const SVG = "http://www.w3.org/2000/svg";
const el = (tag, attrs = {}, kids = []) => {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  for (const k of kids) n.append(k);
  return n;
};
const LIGHTS = ["#FF8A2A", "#F0BF17", "#C0FF5B", "#FF4D4D", "#FFF3E0", "#45DBE0"];
const BALLS = ["#F36F03", "#D7263D", "#F0BF17", "#C0FF5B", "#FF8A2A", "#D7263D"];

let root = null, built = "", resizeTimer = 0;

// Is the holiday look on right now? (today's date as YYYY-MM-DD)
export function holidayOn(h, todayKey) {
  return !!h?.on && !(h.until && todayKey >= h.until);
}

export function applyHoliday(h, todayKey) {
  const on = holidayOn(h, todayKey);
  document.body.classList.toggle("holiday", on);
  const want = on ? `${h.snow || "light"}` : "";
  if (want === built) return;
  built = want;
  root?.remove(); root = null;
  if (!on) return;
  root = document.createElement("div");
  root.id = "holiday";
  root.setAttribute("aria-hidden", "true");
  root.append(garland(), tinselSide("left"), tinselSide("right"), tickerTinsel());
  if (h.snow !== "off") root.append(snow(h.snow === "heavy" ? 70 : 36));
  document.body.append(root);
}

// Redraw the garland if the TV's size changes (the SVG is drawn to the real pixel size).
addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (root) { const g = root.querySelector(".hol-garland"); g?.replaceWith(garland()); } }, 400);
});

/* ---------- garland across the top ---------- */
function garland() {
  const W = innerWidth, vh = innerHeight / 100, H = 11 * vh;
  const swags = W > 1400 ? 7 : W > 900 ? 6 : 4;
  const top = 0.8 * vh, dip = 3.6 * vh, step = W / swags;
  const pts = Array.from({ length: swags + 1 }, (_, i) => i * step);
  // One smooth line of swags: a curve from each hook down and back up to the next.
  let d = `M ${-step * 0.15} ${top - vh}`;
  for (let i = 0; i < swags; i++) d += ` Q ${pts[i] + step / 2} ${top + dip * 2} ${pts[i + 1]} ${top}`;
  d += ` L ${W + step * 0.15} ${top - vh}`;
  const svg = el("svg", { class: "hol-garland", width: W, height: H, viewBox: `0 0 ${W} ${H}` });
  // Fir branches: a dark base, then two layers of short "needle" dashes for a fuzzy edge.
  svg.append(
    el("path", { d, fill: "none", stroke: "#0f3d1f", "stroke-width": 3.2 * vh, "stroke-linecap": "round" }),
    el("path", { d, fill: "none", stroke: "#1f6b32", "stroke-width": 3.8 * vh, "stroke-dasharray": `${0.25 * vh} ${0.55 * vh}`, "stroke-linecap": "round", opacity: ".9" }),
    el("path", { d, fill: "none", stroke: "#3d9a46", "stroke-width": 2.6 * vh, "stroke-dasharray": `${0.18 * vh} ${0.7 * vh}`, "stroke-dashoffset": 0.3 * vh, "stroke-linecap": "round", opacity: ".8" }),
    // a ribbon of gold tinsel woven through
    el("path", { d, fill: "none", stroke: "#F0BF17", "stroke-width": 0.35 * vh, "stroke-dasharray": `${1.4 * vh} ${0.9 * vh}`, opacity: ".85", transform: `translate(0 ${0.5 * vh})` }),
  );
  // Ornaments hanging from the low point of each swag.
  const path = el("path", { d }); svg.append(path); path.setAttribute("visibility", "hidden");
  // (only in the middle of the screen, so the logo and the clock stay clear)
  for (let i = 0; i < swags; i++) {
    const x = pts[i] + step / 2, y = top + dip;
    if (x < W * 0.24 || x > W * 0.76) continue;
    const len = (i % 2 ? 2.2 : 1.2) * vh, r = (i % 3 === 0 ? 1.7 : 1.35) * vh, c = BALLS[i % BALLS.length];
    svg.append(el("g", { class: "hol-ball", style: `animation-delay:${(i * 0.37).toFixed(2)}s; transform-origin:${x}px ${y}px` }, [
      el("line", { x1: x, y1: y, x2: x, y2: y + len, stroke: "#F0BF17", "stroke-width": 0.18 * vh }),
      el("rect", { x: x - 0.45 * vh, y: y + len - 0.2 * vh, width: 0.9 * vh, height: 0.6 * vh, rx: 0.15 * vh, fill: "#d9b44a" }),
      el("circle", { cx: x, cy: y + len + r + 0.3 * vh, r, fill: c, stroke: "#0b0800", "stroke-width": 0.22 * vh }),
      el("circle", { cx: x - r * 0.35, cy: y + len + r * 0.65 + 0.3 * vh, r: r * 0.28, fill: "#fff", opacity: ".55" }),
    ]));
  }
  // Bows on the hooks.
  for (const x of pts) svg.append(bow(x, top + 0.2 * vh, vh));
  // Twinkling lights along the garland.
  const total = (() => { try { return path.getTotalLength(); } catch { return W * 1.2; } })();
  const n = Math.round(W / (3.2 * vh));
  for (let i = 0; i < n; i++) {
    let p; try { p = path.getPointAtLength((i + 0.5) * (total / n)); } catch { p = { x: (i + 0.5) * (W / n), y: top + dip / 2 }; }
    if (p.x < 0 || p.x > W) continue;
    const c = LIGHTS[i % LIGHTS.length], off = (i % 2 ? 1 : -1) * 0.9 * vh;
    svg.append(el("g", { class: "hol-light", style: `animation-delay:${((i * 0.53) % 2.4).toFixed(2)}s` }, [
      el("circle", { cx: p.x, cy: p.y + off, r: 1.1 * vh, fill: c, opacity: ".28" }),
      el("ellipse", { cx: p.x, cy: p.y + off, rx: 0.48 * vh, ry: 0.65 * vh, fill: c, stroke: "#0b0800", "stroke-width": 0.12 * vh }),
    ]));
  }
  return svg;
}
function bow(x, y, vh) {
  const s = vh * 1.1, red = "#D7263D", dark = "#9b1328";
  return el("g", {}, [
    el("path", { d: `M ${x} ${y} L ${x - 0.9 * s} ${y + 2.4 * s} L ${x - 0.2 * s} ${y + 2.1 * s} Z`, fill: dark }),
    el("path", { d: `M ${x} ${y} L ${x + 0.9 * s} ${y + 2.4 * s} L ${x + 0.2 * s} ${y + 2.1 * s} Z`, fill: dark }),
    el("ellipse", { cx: x - 1.1 * s, cy: y, rx: 1.15 * s, ry: 0.75 * s, fill: red, stroke: "#0b0800", "stroke-width": 0.15 * vh }),
    el("ellipse", { cx: x + 1.1 * s, cy: y, rx: 1.15 * s, ry: 0.75 * s, fill: red, stroke: "#0b0800", "stroke-width": 0.15 * vh }),
    el("circle", { cx: x, cy: y, r: 0.55 * s, fill: dark, stroke: "#0b0800", "stroke-width": 0.15 * vh }),
  ]);
}

/* ---------- tinsel strands hanging down the sides ---------- */
function tinselSide(side) {
  const wrap = document.createElement("div");
  wrap.className = `hol-tinsel hol-${side}`;
  const colors = ["#F0BF17", "#dfe6ea", "#FF8A2A", "#F0BF17", "#C0FF5B"];
  // Only in the outer edge of the screen, outside the logo and the clock.
  for (let i = 0; i < 4; i++) {
    const strand = document.createElement("div");
    strand.className = "hol-strand";
    strand.style.setProperty("--len", `${30 + ((i * 17) % 34)}vh`);
    strand.style.setProperty("--x", `${0.35 + i * 0.7}vw`);
    strand.style.setProperty("--c", colors[i]);
    strand.style.animationDelay = `${(i * 0.7).toFixed(1)}s`;
    wrap.append(strand);
  }
  return wrap;
}

/* ---------- a fringe of tinsel along the top of the news ticker ---------- */
function tickerTinsel() {
  const d = document.createElement("div");
  d.className = "hol-fringe";
  d.append(Object.assign(document.createElement("div"), { className: "hol-fringe-shine" }));
  return d;
}

/* ---------- snow ---------- */
function snow(count) {
  const box = document.createElement("div");
  box.className = "hol-snow";
  for (let i = 0; i < count; i++) {
    const f = document.createElement("i");
    const big = Math.random() < 0.18;
    f.className = big ? "flake big" : "flake";
    if (big) f.textContent = "❄";
    const size = big ? 1.6 + Math.random() * 1.6 : 0.35 + Math.random() * 0.75;
    f.style.setProperty("--s", `${size.toFixed(2)}vh`);
    f.style.setProperty("--x", `${(Math.random() * 100).toFixed(1)}vw`);
    f.style.setProperty("--sway", `${(Math.random() * 6 - 3).toFixed(1)}vw`);
    f.style.setProperty("--o", (0.5 + Math.random() * 0.45).toFixed(2));
    const dur = (big ? 14 : 9) + Math.random() * 10;
    f.style.animationDuration = `${dur.toFixed(1)}s`;
    f.style.animationDelay = `${(-Math.random() * dur).toFixed(1)}s`; // already mid-fall when it starts
    box.append(f);
  }
  return box;
}
