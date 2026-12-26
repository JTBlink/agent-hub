import type { Point } from "../../../lib/imageMarkup";
export function pixelRect(
  a: Point,
  b: Point,
  viewWidth: number,
  viewHeight: number,
  w: number,
  h: number,
) {
  const px = (x: number) =>
    Math.min(w, Math.max(0, Math.round((x * w) / viewWidth)));
  const py = (y: number) =>
    Math.min(h, Math.max(0, Math.round((y * h) / viewHeight)));
  return {
    x: Math.min(px(a.x), px(b.x)),
    y: Math.min(py(a.y), py(b.y)),
    width: Math.abs(px(a.x) - px(b.x)),
    height: Math.abs(py(a.y) - py(b.y)),
  };
}
