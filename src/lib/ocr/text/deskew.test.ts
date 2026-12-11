import { describe, expect, it } from "vitest";
import { estimateTilt, lineToOriginal, straighten } from "./deskew";

/** Ink laid out as text lines, then turned by `deg`. */
function tiltedLines(deg: number) {
  const pts: number[] = [];
  const a = (deg * Math.PI) / 180;
  for (let line = 0; line < 30; line++)
    for (let x = 50; x < 450; x += 1) for (let t = 0; t < 8; t++) {
      if ((Math.floor(x / 6) + line) % 5 === 0) continue; // word gaps
      const y = 60 + line * 25 + t;
      // turn about the page centre (250, 400)
      const [dx, dy] = [x - 250, y - 400];
      pts.push(250 + dx * Math.cos(a) - dy * Math.sin(a), 400 + dx * Math.sin(a) + dy * Math.cos(a));
    }
  return pts;
}

describe("estimateTilt", () => {
  for (const deg of [-3, -1.2, 0, 0.8, 2.5, 4]) {
    it(`finds ${deg}°`, () => {
      const found = (estimateTilt(tiltedLines(deg), 800) * 180) / Math.PI;
      // the text is turned by deg, so the correction that levels it is the same turn
      expect(Math.abs(found - deg)).toBeLessThan(0.3);
    });
  }
  it("gives up on almost-empty pages", () => expect(estimateTilt([1, 2, 3, 4], 100)).toBe(0));
});

describe("straighten", () => {
  it("maps a point there and back", () => {
    const s = straighten(600, 800, 0.05);
    const [m0, m1, m2, m3, m4, m5] = s.matrix;
    const [x, y] = [123, 456];
    const [tx, ty] = [m0 * x + m2 * y + m4, m1 * x + m3 * y + m5];
    const [bx, by] = s.toOriginal(tx, ty);
    expect(bx).toBeCloseTo(x, 6);
    expect(by).toBeCloseTo(y, 6);
  });
  it("carries a line back and keeps its tilt", () => {
    const s = straighten(600, 800, 0.05);
    const line = { words: [{ text: "a", confidence: 90, bbox: { x0: 100, y0: 100, x1: 140, y1: 130 } }], bbox: { x0: 100, y0: 100, x1: 140, y1: 130 }, baseline: { x0: 100, y0: 125, x1: 140, y1: 125 } };
    const back = lineToOriginal(line, s.toOriginal);
    expect(back.baseline.y1 - back.baseline.y0).toBeCloseTo(40 * Math.sin(0.05), 1);
    expect(back.words[0].bbox.x1).toBeGreaterThan(back.words[0].bbox.x0);
  });
});
