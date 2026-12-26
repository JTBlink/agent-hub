import type { Point } from "../../../lib/imageMarkup";
import type { Shape, Rect } from "./render";

export const handles = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
export const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));
export function bounds(shape: Shape): Rect {
  const { points } = shape;
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  if (shape.tool === "text") {
    const ctx = document.createElement("canvas").getContext("2d")!;
    const font = shape.width * 5;
    ctx.font = font + "px system-ui, sans-serif";
    const lines = (shape.text ?? "").split("\n");
    return {
      x,
      y,
      width: Math.max(
        font,
        ...lines.map((line) => ctx.measureText(line).width),
      ),
      height: font * 1.25 * lines.length,
    };
  }
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}
export function moveRect(
  box: Rect,
  delta: Point,
  screen: { width: number; height: number },
) {
  return {
    ...box,
    x: clamp(box.x + delta.x, screen.width - box.width),
    y: clamp(box.y + delta.y, screen.height - box.height),
  };
}
export function resizeRect(box: Rect, edge: string, p: Point) {
  const l = edge.includes("w") ? p.x : box.x,
    r = edge.includes("e") ? p.x : box.x + box.width;
  const t = edge.includes("n") ? p.y : box.y,
    b = edge.includes("s") ? p.y : box.y + box.height;
  return {
    x: Math.min(l, r),
    y: Math.min(t, b),
    width: Math.abs(l - r),
    height: Math.abs(t - b),
  };
}
export function moveShape(shape: Shape, delta: Point, crop: Rect): Shape {
  const r = bounds(shape);
  const to = moveRect({ ...r, x: r.x - crop.x, y: r.y - crop.y }, delta, crop);
  return {
    ...shape,
    points: shape.points.map((p) => ({
      x: p.x + to.x + crop.x - r.x,
      y: p.y + to.y + crop.y - r.y,
    })),
  };
}
export function resizeShape(shape: Shape, edge: string, end: Point): Shape {
  if (shape.tool === "arrow")
    return {
      ...shape,
      points:
        edge === "start" ? [end, shape.points.at(-1)!] : [shape.points[0], end],
    };
  const { x, y, width, height } = resizeRect(bounds(shape), edge, end);
  return {
    ...shape,
    points: [
      { x, y },
      { x: x + width, y: y + height },
    ],
  };
}
function distance(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const k = clamp(
    ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1),
    1,
  );
  return Math.hypot(p.x - a.x - k * dx, p.y - a.y - k * dy);
}
export function hitTest(marks: Shape[], p: Point, tolerance: number) {
  for (let i = marks.length - 1; i >= 0; i--) {
    const shape = marks[i];
    if (["pen", "highlight", "arrow"].includes(shape.tool)) {
      if (
        shape.points.some(
          (b, j) =>
            j > 0 &&
            distance(p, shape.points[j - 1], b) <=
              tolerance + ("width" in shape ? shape.width : 0),
        )
      )
        return i;
      continue;
    }
    const r = bounds(shape);
    if (
      p.x >= r.x - tolerance &&
      p.x <= r.x + r.width + tolerance &&
      p.y >= r.y - tolerance &&
      p.y <= r.y + r.height + tolerance
    )
      return i;
  }
  return -1;
}
