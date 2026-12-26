import { expect, it } from "vitest";
import {
  bounds,
  moveRect,
  moveShape,
  resizeRect,
  hitTest,
  resizeShape,
} from "../selection";
import type { Shape } from "../render";
const crop = { x: 10, y: 15, width: 220, height: 110 };
const rect: Shape = {
  tool: "rect",
  id: "m",
  width: 3,
  color: "#fff",
  points: [
    { x: 40, y: 30 },
    { x: 120, y: 70 },
  ],
};
it("moves a crop independently and clamps at the display edges", () => {
  expect(
    moveRect(crop, { x: -40, y: 600 }, { width: 300, height: 300 }),
  ).toEqual({ ...crop, x: 0, y: 190 });
  expect(resizeRect(crop, "nw", { x: 3, y: 7 })).toEqual({
    x: 3,
    y: 7,
    width: 227,
    height: 118,
  });
  expect(bounds(rect).x).toBe(40);
});
it("selects, moves and resizes an annotation inside the crop", () => {
  expect(hitTest([rect], { x: 80, y: 50 }, 4)).toBe(0);
  expect(hitTest([rect], { x: 150, y: 85 }, 4)).toBe(-1);
  expect(moveShape(rect, { x: 500, y: -100 }, crop).points).toEqual([
    { x: 150, y: 15 },
    { x: 230, y: 55 },
  ]);
  expect(resizeShape(rect, "se", { x: 128, y: 90 }).points).toEqual([
    { x: 40, y: 30 },
    { x: 128, y: 90 },
  ]);
});
