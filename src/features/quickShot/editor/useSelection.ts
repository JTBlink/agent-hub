import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { MarkupShape, Point } from "../../../lib/imageMarkup";
import {
  clamp,
  hitTest,
  moveRect,
  moveShape,
  resizeRect,
  resizeShape,
} from "./selection";
import type { Shape, Rect } from "./render";
import type { Tool } from "./Toolbar";
import { pixelRect } from "./geometry";

interface Drag {
  start: Point;
  kind: string;
  box?: Rect;
  original?: Shape;
  shape?: Shape;
  index: number;
  edge?: string;
}
interface History {
  past: Shape[][];
  marks: Shape[];
  future: Shape[][];
}
const empty = (): History => ({ past: [], marks: [], future: [] });
const clipped = (p: Point, r: Rect) => ({
  x: r.x + clamp(p.x - r.x, r.width),
  y: r.y + clamp(p.y - r.y, r.height),
});
const replace = (marks: Shape[], index: number, item: Shape) =>
  index < 0 ? [...marks, item] : marks.map((s, k) => (index === k ? item : s));

export function useSelection(
  frame: HTMLCanvasElement,
  initial: Rect | undefined,
  limit: () => void,
) {
  const [rect, setRect] = useState(initial);
  const [tool, setTool] = useState<Tool>("move");
  const [index, pick] = useState(-1);
  const [ink, setInk] = useState("#ff493b");
  const [weight, setWeight] = useState(3);
  const [editing, edit] = useState<MarkupShape>();
  const [history, updateHistory] = useState(empty);
  const { marks, past, future } = history;
  const [draft, preview] = useState<Shape[]>();
  const [dragCursor, setDragCursor] = useState<string>();
  const [overMark, setOverMark] = useState(false);
  const [space, hold] = useState(false);
  const drag = useRef<Drag | null>(null);
  const sx = innerWidth / frame.width,
    sy = innerHeight / frame.height;
  const selected = (draft ?? marks)[index];
  const color = selected && "color" in selected ? selected.color : ink;
  const width =
    selected && "width" in selected ? Math.round(selected.width * sx) : weight;
  function commit(next: Shape[]) {
    updateHistory({
      marks: next,
      past: [...past.slice(-49), marks],
      future: [],
    });
  }
  function select(next: Tool) {
    setOverMark(false);
    setTool(next);
    pick(-1);
  }
  function style(change: { color?: string; width?: number }) {
    if (change.color) setInk(change.color);
    if (change.width) setWeight(change.width);
    if (selected && "width" in selected)
      commit(
        replace(marks, index, {
          ...selected,
          ...change,
          width: change.width ? change.width / sx : selected.width,
        }),
      );
  }
  function remove() {
    if (index < 0) return;
    commit(marks.filter((_, i) => i !== index));
    pick(-1);
  }
  function undo() {
    if (past.length) {
      pick(-1);
      updateHistory({
        marks: past.at(-1)!,
        past: past.slice(0, -1),
        future: [marks, ...future],
      });
    }
  }
  function redo() {
    if (future.length) {
      pick(-1);
      updateHistory({
        marks: future[0],
        past: [...past, marks],
        future: future.slice(1),
      });
    }
  }
  function textDone(text?: string) {
    if (editing && text) {
      const i = marks.findIndex((m) => "id" in m && m.id === editing.id);
      commit(replace(marks, i, { ...editing, text }));
      pick(i < 0 ? marks.length : i);
      setTool("move");
    }
    edit(undefined);
  }
  function point(e: PointerEvent) {
    return {
      x: clamp(Math.round(e.clientX / sx), frame.width),
      y: clamp(Math.round(e.clientY / sy), frame.height),
    };
  }
  function movableMark(p: Point) {
    const hit = hitTest(marks, p, 5 / sx);
    return tool === "move" || marks[hit]?.tool === tool ? hit : -1;
  }
  function down(e: PointerEvent<HTMLDivElement>) {
    if (editing) {
      (document.activeElement as HTMLElement)?.blur();
      return;
    }
    const p = point(e),
      { handle, resize } = (e.target as HTMLElement).dataset;
    const inside =
      rect &&
      p.x >= rect.x &&
      p.x <= rect.x + rect.width &&
      p.y >= rect.y &&
      p.y <= rect.y + rect.height;
    const idx = resize
      ? index
      : inside && !space && !handle
        ? movableMark(p)
        : -1;
    const item = marks[idx];
    const d: Drag = {
      start: p,
      index: idx,
      kind: handle ?? (inside ? (space ? "move" : tool) : "new"),
      box: rect,
    };
    if (item && rect) {
      pick(idx);
      d.original = item;
      d.kind = "adjust";
      d.edge = resize;
    } else if (
      rect &&
      inside &&
      !handle &&
      d.kind !== "move" &&
      tool !== "move"
    ) {
      if (marks.length >= 100) {
        limit();
        return;
      }
      const points = [p];
      pick(-1);
      if (tool === "text") {
        e.preventDefault();
        edit({
          id: crypto.randomUUID(),
          tool,
          points,
          color: ink,
          width: weight / sx,
        });
        return;
      }
      d.shape =
        tool === "mosaic"
          ? { tool, points }
          : {
              id: crypto.randomUUID(),
              tool,
              points,
              color: ink,
              width: weight / sx,
            };
    } else {
      pick(-1);
      if (d.kind === "new") {
        setTool("move");
        setRect(undefined);
        updateHistory(empty());
      }
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = d;
    setDragCursor(
      resize || (handle && handle !== "move")
        ? getComputedStyle(e.target as HTMLElement).cursor
        : item || d.kind === "move"
          ? "grabbing"
          : "crosshair",
    );
  }
  function update(e: PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const p = point(e),
      r = d.box;
    const delta = { x: p.x - d.start.x, y: p.y - d.start.y };
    if (!r || d.kind === "new") {
      setRect(
        pixelRect(
          d.start,
          p,
          frame.width,
          frame.height,
          frame.width,
          frame.height,
        ),
      );
      return;
    }
    if (d.original) {
      d.shape = d.edge
        ? resizeShape(d.original, d.edge, clipped(p, r))
        : moveShape(d.original, delta, r);
    } else if (d.shape) {
      const path = d.shape.points;
      const free = d.kind === "pen" || d.kind === "highlight";
      if (free && path.length >= 4096) return;
      const end = clipped(p, r);
      d.shape = { ...d.shape, points: free ? [...path, end] : [path[0], end] };
    } else {
      setRect(
        d.kind === "move"
          ? moveRect(r, delta, frame)
          : resizeRect(r, d.kind, p),
      );
      return;
    }
    preview(replace(marks, d.index, d.shape));
  }
  function up(e: PointerEvent) {
    const d = drag.current;
    if (!d) return;
    if (e.type === "pointercancel") {
      setRect(d.box);
    } else if (d.shape && (d.original || d.shape.points.length > 1)) {
      commit(replace(marks, d.index, d.shape));
      pick(d.index < 0 ? marks.length : d.index);
    }
    if (rect && (!rect.width || !rect.height)) setRect(undefined);
    drag.current = null;
    preview(undefined);
    setDragCursor(undefined);
    setOverMark(e.type !== "pointercancel" && !!d.original && !d.edge);
  }
  function nudge(x: number, y: number) {
    if (!rect) return;
    if (selected)
      commit(replace(marks, index, moveShape(selected, { x, y }, rect)));
    else setRect(moveRect(rect, { x, y }, frame));
  }
  useEffect(() => {
    const release = () => hold(false);
    const keyup = (e: KeyboardEvent) => {
      if (e.code === "Space" || e.key === " ") release();
    };
    window.addEventListener("blur", release);
    window.addEventListener("keyup", keyup);
    return () => {
      window.removeEventListener("blur", release);
      window.removeEventListener("keyup", keyup);
    };
  }, []);
  return {
    rect,
    setRect,
    tool,
    select,
    color,
    width,
    style,
    marks: draft ?? marks,
    selected,
    editing,
    textDone,
    remove,
    hoverMark(e: PointerEvent) {
      if (!drag.current && marks.length)
        setOverMark(movableMark(point(e)) >= 0);
    },
    cursor:
      space || (overMark && marks.length)
        ? "grab"
        : tool === "move"
          ? "move"
          : "crosshair",
    dragCursor,
    hold,
    moving: !!dragCursor,
    down,
    update,
    up,
    nudge,
    undo: past.length ? undo : undefined,
    redo: future.length ? redo : undefined,
    editSelected: () => {
      if (selected?.tool === "text") edit(selected);
    },
  };
}
