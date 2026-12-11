// Straightening a tilted scan before it is read. Tesseract reads straight text well and tilted text badly, so the page is
// turned until its lines run level, read, and the words are carried back to where they sit on the original page.
import type { Line } from "./words";

/** Furthest tilt looked for, in degrees. Scans that need more are usually turned on purpose, not just crooked. */
export const MAX_TILT = 6;
/** Tilts smaller than this aren't worth a re-render. */
export const MIN_TILT = 0.15;

/**
 * How far the page's text lines are tilted, in radians (positive = turned clockwise on screen), found by testing which
 * turn makes the dark pixels pile up into the sharpest rows. `dark` holds the pixel positions (x, y pairs) of ink.
 */
export function estimateTilt(dark: ArrayLike<number>, height: number): number {
  const count = Math.floor(dark.length / 2);
  if (count < 50) return 0;
  const rows = new Float64Array(Math.ceil(height * 1.5) + 8);
  const score = (angle: number) => {
    const cos = Math.cos(angle), sin = Math.sin(angle);
    rows.fill(0);
    const offset = Math.ceil(height * 0.25) + 4;
    for (let i = 0; i < count; i++) {
      const row = Math.round(dark[2 * i + 1] * cos - dark[2 * i] * sin) + offset;
      if (row >= 0 && row < rows.length) rows[row]++;
    }
    let sum = 0;
    for (let r = 1; r < rows.length; r++) sum += (rows[r] - rows[r - 1]) ** 2;
    return sum;
  };
  const best = (from: number, to: number, step: number) => {
    let bestAngle = 0, bestScore = -1;
    for (let a = from; a <= to + 1e-9; a += step) {
      const s = score(a);
      if (s > bestScore) { bestScore = s; bestAngle = a; }
    }
    return bestAngle;
  };
  const limit = (MAX_TILT * Math.PI) / 180;
  const coarse = best(-limit, limit, (0.25 * Math.PI) / 180);
  return best(coarse - (0.25 * Math.PI) / 180, coarse + (0.25 * Math.PI) / 180, (0.05 * Math.PI) / 180);
}

/** The corner-to-corner maths of turning an image of `width` x `height` by `tilt`, and of undoing it for the words read. */
export function straighten(width: number, height: number, tilt: number) {
  const cos = Math.cos(tilt), sin = Math.sin(tilt);
  const outWidth = Math.ceil(width * Math.abs(cos) + height * Math.abs(sin));
  const outHeight = Math.ceil(width * Math.abs(sin) + height * Math.abs(cos));
  const [cx, cy, ox, oy] = [width / 2, height / 2, outWidth / 2, outHeight / 2];
  return {
    outWidth,
    outHeight,
    /** For canvas setTransform: sends each original pixel to its place on the straightened page. */
    matrix: [cos, -sin, sin, cos, ox - (cos * cx + sin * cy), oy - (-sin * cx + cos * cy)] as const,
    /** A point on the straightened page, back to the original. */
    toOriginal(x: number, y: number): [number, number] {
      const [dx, dy] = [x - ox, y - oy];
      return [cos * dx - sin * dy + cx, sin * dx + cos * dy + cy];
    },
  };
}

type Box = Line["bbox"];

/** Carry what was read on the straightened page back onto the original: boxes become the box around their tilted corners, and baselines keep their tilt. */
export function lineToOriginal(line: Line, toOriginal: (x: number, y: number) => [number, number]): Line {
  const box = (b: Box): Box => {
    const pts = [toOriginal(b.x0, b.y0), toOriginal(b.x1, b.y0), toOriginal(b.x0, b.y1), toOriginal(b.x1, b.y1)];
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  };
  const [bx0, by0] = toOriginal(line.baseline.x0, line.baseline.y0);
  const [bx1, by1] = toOriginal(line.baseline.x1, line.baseline.y1);
  return {
    ...line,
    bbox: box(line.bbox),
    baseline: { x0: bx0, y0: by0, x1: bx1, y1: by1 },
    words: line.words.map(w => ({ ...w, bbox: box(w.bbox) })),
  };
}
