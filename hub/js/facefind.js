// Finds the face in a staff photo and works out where a Santa hat goes (see hat.js).
// Runs in the hub only (on the iPad or phone), never on the TVs. The face finder (about 1.5 MB)
// is loaded the first time it's needed.
import { toFrame, clamp } from "./hat.js";

let ready = null;
async function faceapi() {
  ready ||= (async () => {
    const fa = await import("../vendor/face-api/face-api.esm.js");
    await fa.tf.ready?.();
    await Promise.all([fa.nets.tinyFaceDetector.loadFromUri("/vendor/face-api"), fa.nets.faceLandmark68TinyNet.loadFromUri("/vendor/face-api")]);
    return fa;
  })().catch((e) => { ready = null; throw e; });
  return ready;
}
const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => res(i); i.onerror = () => rej(new Error("Couldn't load the photo.")); i.src = src; });

// → { x, y, w, r, auto: true } or null when no face was found.
export async function findHat(src) {
  const [fa, img] = await Promise.all([faceapi(), loadImg(src)]);
  // A few tries at different sizes: small faces show up at the bigger size, close-ups at the smaller.
  let found = [];
  for (const [inputSize, scoreThreshold] of [[416, 0.35], [608, 0.25], [320, 0.25], [224, 0.2]]) {
    found = await fa.detectAllFaces(img, new fa.TinyFaceDetectorOptions({ inputSize, scoreThreshold })).withFaceLandmarks(true);
    if (found.length) break;
  }
  if (!found.length) return null;
  // The biggest face is the person; others are in the background.
  const best = found.sort((a, b) => b.detection.box.area - a.detection.box.area)[0];
  const pts = best.landmarks.positions;
  const avg = (from, to) => { let x = 0, y = 0; for (let i = from; i <= to; i++) { x += pts[i].x; y += pts[i].y; } const n = to - from + 1; return { x: x / n, y: y / n }; };
  const eyeL = avg(36, 41), eyeR = avg(42, 47), brows = avg(17, 26), chin = pts[8];
  const jawW = Math.hypot(pts[16].x - pts[0].x, pts[16].y - pts[0].y);
  const tilt = (Math.atan2(eyeR.y - eyeL.y, eyeR.x - eyeL.x) * 180) / Math.PI;
  // The hat's band sits on the forehead, a bit above the eyebrows (along the head's tilt).
  const faceH = Math.hypot(chin.x - brows.x, chin.y - brows.y);
  const up = (tilt - 90) * (Math.PI / 180);
  const bandX = brows.x + Math.cos(up) * faceH * 0.55, bandY = brows.y + Math.sin(up) * faceH * 0.55;
  const f = toFrame(img.naturalWidth, img.naturalHeight);
  return { x: clamp(f.x(bandX), -20, 120), y: clamp(f.y(bandY), -20, 120), w: clamp(f.w(jawW * 1.45), 15, 140), r: Math.round(clamp(tilt, -40, 40)), auto: true };
}
