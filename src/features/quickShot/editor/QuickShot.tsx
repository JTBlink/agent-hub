import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import { useTranslation } from "react-i18next";
import type { EditorHost } from "./host";
import type { Point } from "../../../lib/imageMarkup";
import { Toolbar, type Tool, type Action } from "./Toolbar";
import { pixelRect } from "./geometry";
import { renderCrop, exportPng, type Shape, type Rect } from "./render";
import "./quickShot.css";

const handles = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const clamp = (n: number, max: number) => Math.max(0, Math.min(n, max));

interface Drag {
  start: Point;
  kind: string;
  box?: Rect;
  shape?: Shape;
}

export function QuickShot({
  frame,
  host,
  copy,
  initialSelection,
}: {
  frame: HTMLCanvasElement;
  host: EditorHost;
  copy: boolean;
  initialSelection?: Rect;
}) {
  const { t } = useTranslation();
  const close = () => host.close();
  const [rect, setRect] = useState<Rect | undefined>(initialSelection);
  const [tool, select] = useState<Tool>("move");
  const [color, ink] = useState("#ff493b");
  const [marks, setMarks] = useState<Shape[]>([]);
  const [future, setFuture] = useState<Shape[]>([]);
  const [draft, preview] = useState<Shape>();
  const [radius, round] = useState(0),
    [shadow, shade] = useState(false);
  const [moving, move] = useState(false),
    [busy, lock] = useState(false);
  const [notice, say] = useState("");
  const [pinned, pin] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null),
    base = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const confirm = copy ? "copy" : "save";
  const scaleX = innerWidth / frame.width,
    scaleY = innerHeight / frame.height;
  const left = rect ? rect.x * scaleX : 0,
    top = rect ? rect.y * scaleY : 0;
  const width = rect ? rect.width * scaleX : 0,
    height = rect ? rect.height * scaleY : 0;
  useLayoutEffect(() => {
    base.current?.replaceChildren(frame);
    base.current?.parentElement?.focus();
  }, [frame]);
  useLayoutEffect(() => {
    if (rect && canvas.current)
      renderCrop(
        canvas.current,
        frame,
        rect,
        draft ? [...marks, draft] : marks,
        radius,
      );
  }, [frame, rect, marks, draft, radius]);
  const undo = () => {
    if (marks.length) {
      setFuture([...future, marks.at(-1)!]);
      setMarks(marks.slice(0, -1));
    }
  };
  const redo = () => {
    if (future.length) {
      setMarks([...marks, future.at(-1)!]);
      setFuture(future.slice(0, -1));
    }
  };
  async function finish(action: Action) {
    const target = canvas.current;
    if (!target || busy || moving || !rect?.width || !rect.height) return;
    lock(true);
    try {
      if (action === "pin") {
        await host.pin(Math.round(width), Math.round(height));
        pin(true);
        lock(false);
        return;
      }
      const data = await exportPng(target, shadow);
      if (action === "extension") {
        await host.extension!.run(data);
        close();
        return;
      }
      const path = await host.export(data, action);
      if (action === "save") {
        say(t("quickShot.saved", { path }));
        setTimeout(close, 850);
      } else close();
    } catch (e) {
      say(t("quickShot.failure") + " " + String(e));
      lock(false);
    }
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.isComposing || e.repeat) return;
      if (e.key === "Escape") {
        close();
        return;
      }
      if (busy || moving || pinned) return;
      const mod = (e.metaKey || e.ctrlKey) && !e.altKey;
      if (
        e.key === "Enter" &&
        !(e.target instanceof HTMLElement && e.target.closest("button,input"))
      )
        void finish(confirm);
      else if (mod && e.code === "KeyS" && !e.shiftKey) void finish("save");
      else if (mod && e.code === "KeyC" && !e.shiftKey) void finish("copy");
      else if (mod && e.code === "KeyZ") {
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && e.code === "KeyA") {
        setRect({ x: 0, y: 0, width: frame.width, height: frame.height });
      } else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  function point(e: PointerEvent) {
    return {
      x: clamp(Math.round(e.clientX / scaleX), frame.width),
      y: clamp(Math.round(e.clientY / scaleY), frame.height),
    };
  }
  function clipped(p: Point, r: Rect) {
    return {
      x: r.x + clamp(p.x - r.x, r.width),
      y: r.y + clamp(p.y - r.y, r.height),
    };
  }
  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || busy) return;
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur();
    if (pinned) {
      void host.drag();
      return;
    }
    say("");
    const p = point(e);
    const handle = (e.target as HTMLElement).dataset.handle;
    const inside =
      rect &&
      p.x >= rect.x &&
      p.x <= rect.x + rect.width &&
      p.y >= rect.y &&
      p.y <= rect.y + rect.height;
    const d: Drag = {
      start: p,
      kind: handle ?? (inside ? tool : "new"),
      box: rect,
    };
    if (rect && inside && !handle && tool !== "move") {
      if (marks.length >= 100) {
        say(t("quickShot.limit"));
        return;
      }
      const points = [clipped(p, rect)];
      const text =
        tool === "text"
          ? window.prompt(t("preview.markupTool.text"))?.trim()
          : undefined;
      if (tool === "text" && !text) return;
      const shape: Shape =
        tool === "mosaic"
          ? { tool, points }
          : {
              id: crypto.randomUUID(),
              tool,
              points,
              color,
              width: Math.max(2, Math.round(3 / scaleX)),
              text,
            };
      if (text) {
        setMarks([...marks, shape]);
        setFuture([]);
        return;
      }
      d.shape = shape;
    }
    if (d.kind === "new") {
      select("move");
      setRect(undefined);
      setMarks([]);
      setFuture([]);
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = d;
    move(true);
  }
  function update(e: PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const p = point(e),
      r = d.box;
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
    if (d.shape) {
      const path = d.shape.points;
      const free = d.kind === "pen" || d.kind === "highlight";
      const end = clipped(p, r);
      if (free && path.length >= 4096) return;
      d.shape = { ...d.shape, points: free ? [...path, end] : [path[0], end] };
      preview(d.shape);
      return;
    }
    if (d.kind === "move") {
      setRect({
        ...r,
        x: clamp(r.x + p.x - d.start.x, frame.width - r.width),
        y: clamp(r.y + p.y - d.start.y, frame.height - r.height),
      });
      return;
    }
    const a = {
      x: d.kind.includes("w") ? p.x : r.x,
      y: d.kind.includes("n") ? p.y : r.y,
    };
    const b = {
      x: d.kind.includes("e") ? p.x : r.x + r.width,
      y: d.kind.includes("s") ? p.y : r.y + r.height,
    };
    setRect(
      pixelRect(a, b, frame.width, frame.height, frame.width, frame.height),
    );
  }
  function up() {
    const d = drag.current;
    if (!d) return;
    if (d.shape && d.shape.points.length > 1) {
      setMarks([...marks, d.shape]);
      setFuture([]);
    }
    if (rect && (!rect.width || !rect.height)) setRect(undefined);
    drag.current = null;
    preview(undefined);
    move(false);
  }
  const bottom = top + height;
  const barY =
    bottom + 66 < innerHeight
      ? bottom + 10
      : top > 110
        ? top - 104
        : innerHeight - 64;
  return (
    <div className={"quick-shot" + (pinned ? " pinned" : "")}>
      <div
        className="qs-screen"
        tabIndex={-1}
        onPointerDown={down}
        onPointerMove={update}
        onPointerUp={up}
        onPointerCancel={up}
        onDoubleClick={() => {
          if (pinned) close();
          else if (tool === "move") void finish(confirm);
        }}
      >
        <div ref={base} className="qs-base" />
        {rect && (
          <div
            className="qs-selection"
            style={{
              left,
              top,
              width,
              height,
              cursor: tool === "move" ? "move" : "crosshair",
            }}
          >
            <canvas
              ref={canvas}
              style={{ boxShadow: shadow ? "0 6px 16px #0009" : undefined }}
            />
            {!pinned &&
              handles.map((h, k) => (
                <i
                  key={h}
                  data-handle={h}
                  style={{
                    left: [0, 50, 100, 100, 100, 50, 0, 0][k] + "%",
                    top: [0, 0, 0, 50, 100, 100, 100, 50][k] + "%",
                    cursor: h + "-resize",
                  }}
                />
              ))}
          </div>
        )}
      </div>
      {rect && !moving && !busy && !pinned && (
        <>
          <div
            className="qs-bar qs-size"
            style={{
              left: clamp(left, innerWidth - 370),
              top: top > 46 ? top - 43 : top + 8,
            }}
          >
            {rect.width} × {rect.height}
            <label>
              {t("quickShot.round")}
              <input
                type="range"
                min="0"
                max="64"
                value={radius}
                onChange={(e) => round(+e.target.value)}
              />
              {radius}
            </label>
            <label>
              {t("quickShot.shadow")}
              <input
                type="checkbox"
                checked={shadow}
                onChange={(e) => shade(e.target.checked)}
              />
            </label>
          </div>
          <div
            className="qs-bar qs-tools"
            style={{
              right: clamp(innerWidth - left - width, innerWidth - 690),
              top: barY,
            }}
          >
            <Toolbar
              extension={host.extension}
              tool={tool}
              select={select}
              color={color}
              ink={ink}
              undo={marks.length ? undo : undefined}
              redo={future.length ? redo : undefined}
              confirm={confirm}
              finish={finish}
              close={close}
            />
          </div>
        </>
      )}
      {pinned && (
        <button
          className="qs-close"
          onClick={close}
          aria-label={t("common.close")}
        >
          ×
        </button>
      )}
      {!pinned && (notice || (!moving && !rect)) && (
        <div role="status" className="qs-tip">
          {notice || t("quickShot.hint")}
        </div>
      )}
    </div>
  );
}
