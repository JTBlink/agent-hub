import type { MarkupShape, Point } from "../../../lib/imageMarkup";
export {
  drawShape,
  type Point,
  type MarkupShape,
  type MarkupTool,
} from "../../../lib/imageMarkup";
export interface MarkupHistory {
  shapes: MarkupShape[];
  past: MarkupShape[][];
  future: MarkupShape[][];
}
export const emptyHistory = (): MarkupHistory => ({
  shapes: [],
  past: [],
  future: [],
});
export function commitShapes(
  history: MarkupHistory,
  shapes: MarkupShape[],
): MarkupHistory {
  return {
    shapes,
    past: [...history.past.slice(-49), history.shapes],
    future: [],
  };
}
export function undo(history: MarkupHistory): MarkupHistory {
  const shapes = history.past.at(-1);
  return shapes
    ? {
        shapes,
        past: history.past.slice(0, -1),
        future: [history.shapes, ...history.future],
      }
    : history;
}
export function redo(history: MarkupHistory): MarkupHistory {
  const shapes = history.future[0];
  return shapes
    ? {
        shapes,
        past: [...history.past, history.shapes],
        future: history.future.slice(1),
      }
    : history;
}
export function imagePoint(
  client: Point,
  bounds: { left: number; top: number; width: number; height: number },
  width: number,
  height: number,
): Point {
  return {
    x: Math.max(
      0,
      Math.min(width, ((client.x - bounds.left) * width) / (bounds.width || 1)),
    ),
    y: Math.max(
      0,
      Math.min(
        height,
        ((client.y - bounds.top) * height) / (bounds.height || 1),
      ),
    ),
  };
}
