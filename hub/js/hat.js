// Photo toppers: a graphic (Santa hat, party hat, bunny ears, your own picture…) that sits on each
// staff member's head on the TV board, and on Manny. Shared by the TV board and the hub.
//
// Each person has a head spot, saved with their photo as percentages of the 3:4 photo frame:
//   hat: { x, y, w, r }   x, y = the middle of the forehead line   w = how wide a hat should be   r = tilt°
// (Found automatically from their face in the hub, and fixable by hand.)
//
// Which graphic, and when it shows, is set in TV Screens → Screens (tv/config.topper):
//   topper: { show: "holiday" | "always" | "off", graphic: "santa" | "party" | … | "custom", src, lift, size }
// Every graphic has an anchor: how far down the picture (in %) the line that sits on the forehead is,
// and a scale relative to a Santa hat. `lift` (−30…30) moves it up or down, `size` (50…200 %) resizes it.
export const FRAME_W = 3, FRAME_H = 4;
const DIR = "/board/assets/toppers";
export const TOPPERS = {
  santa: { name: "Santa hat", src: `${DIR}/santa.svg`, anchor: 81, scale: 1 },
  party: { name: "Party hat", src: `${DIR}/party.svg`, anchor: 93, scale: 0.72 },
  witch: { name: "Witch hat", src: `${DIR}/witch.svg`, anchor: 90, scale: 1.3 },
  bunny: { name: "Bunny ears", src: `${DIR}/bunny.svg`, anchor: 93, scale: 0.95 },
  crown: { name: "Crown", src: `${DIR}/crown.svg`, anchor: 90, scale: 0.85 },
};
export const DEFAULT_TOPPER = { show: "holiday", graphic: "santa", src: "", lift: 0, size: 100 };
// Manny's head spot (as % of his picture), and the corner spot for a photo with no head spot yet.
export const MANNY_SPOT = { x: 43, y: 11, w: 58, r: -12 };
export const CORNER_SPOT = { x: 10, y: 18, w: 54, r: -22 };

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v) || 0));
export const validHat = (h) => !!h && [h.x, h.y, h.w].every((v) => typeof v === "number" && Number.isFinite(v));

// The settings, filled in, plus the picture to use: { ...settings, src, anchor, scale, name }.
export function topperOf(cfg) {
  const t = { ...DEFAULT_TOPPER, ...(cfg || {}) };
  const base = t.graphic === "custom" ? { name: "Your picture", src: t.src, anchor: 90, scale: 1 } : TOPPERS[t.graphic] || TOPPERS.santa;
  return { ...t, name: base.name, src: base.src, anchor: clamp(base.anchor + (Number(t.lift) || 0), 0, 130), scale: base.scale * (clamp(t.size || 100, 30, 250) / 100) };
}
// Should toppers show right now?
export function toppersOn(cfg, holidayLive) {
  const t = topperOf(cfg);
  if (!t.src || t.show === "off") return false;
  return t.show === "always" || (t.show === "holiday" && holidayLive);
}
// CSS for the graphic, inside a box that the spot's percentages refer to.
// It's moved up by `anchor` % of its own height, so any picture shape works.
export function topperStyle(spot, t) {
  const w = clamp(spot.w * t.scale, 5, 250);
  return {
    width: `${w}%`, left: `${spot.x - w / 2}%`, top: `${spot.y}%`,
    transformOrigin: `50% ${t.anchor}%`,
    transform: `translate(0, -${t.anchor}%) rotate(${clamp(spot.r || 0, -45, 45)}deg)`,
  };
}
// Older name, still used by the Santa-hat-only code paths: a Santa hat on that spot.
export const hatStyle = (spot) => topperStyle(spot, topperOf({ graphic: "santa" }));

// Where a point of the original image lands in the 3:4 frame (as %), for a photo iw × ih.
export function toFrame(iw, ih) {
  const s = Math.max(FRAME_W / iw, FRAME_H / ih), vw = FRAME_W / s, vh = FRAME_H / s;
  const ox = (iw - vw) / 2, oy = (ih - vh) / 2;
  return { x: (px) => ((px - ox) / vw) * 100, y: (py) => ((py - oy) / vh) * 100, w: (pw) => (pw / vw) * 100 };
}
