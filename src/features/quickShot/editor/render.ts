import {
  drawShape,
  type MarkupShape,
  type Point,
} from "../../../lib/imageMarkup";
import type { pixelRect } from "./geometry";

export type Rect = ReturnType<typeof pixelRect>;
export type Shape = MarkupShape | { tool: "mosaic"; points: Point[] };
export function frameCanvas(data: ArrayBuffer) {
  const header = new DataView(data);
  const width = header.getUint32(0, true),
    height = header.getUint32(4, true);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas
    .getContext("2d")!
    .putImageData(
      new ImageData(new Uint8ClampedArray(data, 8), width, height),
      0,
      0,
    );
  return canvas;
}
function mosaic(ctx: CanvasRenderingContext2D, points: Point[]) {
  const a = points[0],
    b = points.at(-1)!;
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y);
  const w = Math.abs(a.x - b.x),
    h = Math.abs(a.y - b.y);
  if (!w || !h) return;
  const tile = document.createElement("canvas");
  tile.width = Math.ceil(w / 16);
  tile.height = Math.ceil(h / 16);
  tile
    .getContext("2d")!
    .drawImage(ctx.canvas, x, y, w, h, 0, 0, tile.width, tile.height);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(tile, x, y, w, h);
  ctx.restore();
}
export function renderCrop(
  target: HTMLCanvasElement,
  frame: HTMLCanvasElement,
  r: Rect,
  marks: Shape[],
  radius: number,
) {
  if (!r.width || !r.height) return;
  if (target.width !== r.width) target.width = r.width;
  if (target.height !== r.height) target.height = r.height;
  const ctx = target.getContext("2d")!;
  ctx.clearRect(0, 0, r.width, r.height);
  ctx.drawImage(frame, r.x, r.y, r.width, r.height, 0, 0, r.width, r.height);
  // Marks stay anchored to screen pixels through moves, resizes and undo.
  for (const mark of marks) {
    if (mark.tool === "mosaic")
      mosaic(
        ctx,
        mark.points.map((p) => ({ x: p.x - r.x, y: p.y - r.y })),
      );
    else {
      ctx.save();
      ctx.translate(-r.x, -r.y);
      if (mark.tool === "text" && mark.text) {
        const origin = mark.points[0];
        mark.text.split("\n").forEach((text, i) =>
          drawShape(ctx, {
            ...mark,
            text,
            points: [{ x: origin.x, y: origin.y + i * mark.width * 6.25 }],
          }),
        );
      } else drawShape(ctx, mark);
      ctx.restore();
    }
  }
  if (radius) {
    ctx.save();
    ctx.globalCompositeOperation = "destination-in";
    ctx.beginPath();
    ctx.roundRect(0, 0, r.width, r.height, radius);
    ctx.fill();
    ctx.restore();
  }
}
export async function exportPng(crop: HTMLCanvasElement, shadow: boolean) {
  let output = crop;
  if (shadow) {
    output = document.createElement("canvas");
    output.width = crop.width + 52;
    output.height = crop.height + 52;
    const ctx = output.getContext("2d")!;
    ctx.shadowColor = "#0009";
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 6;
    ctx.drawImage(crop, 26, 26);
  }
  const blob = await new Promise<Blob>((resolve, reject) =>
    output.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("PNG"))),
      "image/png",
    ),
  );
  return blob.arrayBuffer();
}
