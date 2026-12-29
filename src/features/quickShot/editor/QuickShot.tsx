import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { EditorHost } from "./host";
import { useSelection } from "./useSelection";
import { MarkControls, MarkStyle, TextEntry } from "./MarkControls";
import { Toolbar, type Action } from "./Toolbar";
import { handles, clamp } from "./selection";
import { renderCrop, exportPng, type Rect } from "./render";
import "./quickShot.css";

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
  const [radius, round] = useState(0),
    [shadow, shade] = useState(false);
  const [busy, lock] = useState(false);
  const [notice, say] = useState("");
  const [pinned, pin] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null),
    base = useRef<HTMLDivElement>(null);
  const editor = useSelection(frame, initialSelection, () =>
    say(t("quickShot.limit")),
  );
  const {
    rect,
    setRect,
    tool,
    select,
    color,
    marks,
    moving,
    undo,
    redo,
    selected,
    editing,
  } = editor;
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
      renderCrop(canvas.current, frame, rect, marks, radius);
  }, [frame, rect, marks, radius]);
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
      if (e.isComposing || editing) return;
      if (
        (e.code === "Space" || e.key === " ") &&
        !busy &&
        !pinned &&
        !(e.target instanceof HTMLInputElement)
      ) {
        e.preventDefault();
        editor.hold(true);
        return;
      }
      if (
        !busy &&
        !pinned &&
        !moving &&
        rect &&
        !(e.target instanceof HTMLInputElement)
      ) {
        if (e.key === "Delete" || e.key === "Backspace") {
          e.preventDefault();
          editor.remove();
          return;
        }
        if (e.key.startsWith("Arrow")) {
          const n = e.shiftKey ? 10 : 1;
          editor.nudge(
            e.key === "ArrowLeft" ? -n : e.key === "ArrowRight" ? n : 0,
            e.key === "ArrowUp" ? -n : e.key === "ArrowDown" ? n : 0,
          );
          e.preventDefault();
          return;
        }
      }
      if (e.repeat) return;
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
        if (e.shiftKey) redo?.();
        else undo?.();
      } else if (mod && e.code === "KeyA") {
        setRect({ x: 0, y: 0, width: frame.width, height: frame.height });
      } else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const bottom = top + height;
  const toolsHeight = innerWidth <= 700 ? 60 : 40;
  const barY =
    bottom + toolsHeight + 14 <= innerHeight
      ? bottom + 10
      : top > toolsHeight + 52
        ? top - toolsHeight - 48
        : innerHeight - toolsHeight - 4;
  return (
    <div
      className={"quick-shot" + (pinned ? " pinned" : "")}
      onPointerDownCapture={(e) => {
        if (
          editing &&
          e.target !== document.activeElement &&
          document.activeElement instanceof HTMLTextAreaElement
        )
          document.activeElement.blur();
      }}
    >
      <div
        className="qs-screen"
        data-dragging={moving || undefined}
        style={{ cursor: editor.dragCursor }}
        tabIndex={-1}
        onPointerDown={(e) => {
          if (e.button !== 0 || busy) return;
          if (pinned) {
            void host.drag();
            return;
          }
          say("");
          e.currentTarget.focus();
          editor.down(e);
        }}
        onPointerMove={editor.update}
        onPointerUp={editor.up}
        onPointerCancel={editor.up}
        onDoubleClick={() => {
          if (pinned) close();
          else if (selected?.tool === "text") editor.editSelected();
          else if (!selected && tool === "move") void finish(confirm);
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
              cursor: editor.cursor,
            }}
          >
            <canvas
              ref={canvas}
              onPointerMove={pinned ? undefined : editor.hoverMark}
              style={{ boxShadow: shadow ? "0 6px 16px #0009" : undefined }}
            />
            {!pinned && !moving && !editing && selected && (
              <MarkControls shape={selected} sx={scaleX} sy={scaleY} />
            )}
            {!pinned &&
              ["top", "right", "bottom", "left"].map((side) => (
                <div
                  key={side}
                  className={"qs-drag-edge " + side}
                  data-handle="move"
                />
              ))}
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
      {editing && (
        <TextEntry
          shape={editing}
          sx={scaleX}
          sy={scaleY}
          done={editor.textDone}
        />
      )}
      {rect && !moving && !busy && !pinned && (
        <>
          <div
            className="qs-bar qs-size"
            style={{
              left: clamp(left, innerWidth - 565),
              top: top > 40 ? top - 37 : top + 8,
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
            {(selected || tool !== "move") && (
              <MarkStyle
                width={editor.width}
                change={(value) => editor.style({ width: value })}
                remove={selected ? editor.remove : undefined}
              />
            )}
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
              ink={(color) => editor.style({ color })}
              undo={undo}
              redo={redo}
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
