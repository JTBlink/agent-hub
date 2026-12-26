import { useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Trash2 } from "lucide-react";
import type { Shape } from "./render";
import { bounds, handles } from "./selection";
import type { MarkupShape } from "../../../lib/imageMarkup";
export function MarkControls({
  shape,
  sx,
  sy,
}: {
  shape: Shape;
  sx: number;
  sy: number;
}) {
  const r = bounds(shape);
  const arrow = shape.tool === "arrow";
  const box =
    shape.tool === "rect" ||
    shape.tool === "ellipse" ||
    shape.tool === "mosaic";
  const controls = arrow ? ["start", "end"] : box ? handles : [];
  return (
    <div
      className="qs-mark"
      style={{
        left: r.x * sx,
        top: r.y * sy,
        width: r.width * sx,
        height: r.height * sy,
        outline: box || arrow ? "none" : undefined,
      }}
    >
      {controls.map((h, k) => {
        const p = shape.points[k ? shape.points.length - 1 : 0];
        return (
          <i
            key={h}
            data-resize={h}
            style={{
              left: arrow
                ? (p.x - r.x) * sx
                : [0, 50, 100, 100, 100, 50, 0, 0][k] + "%",
              top: arrow
                ? (p.y - r.y) * sy
                : [0, 0, 0, 50, 100, 100, 100, 50][k] + "%",
              cursor: arrow ? "move" : h + "-resize",
            }}
          />
        );
      })}
    </div>
  );
}

export function TextEntry({
  shape,
  sx,
  sy,
  done,
}: {
  shape: MarkupShape;
  sx: number;
  sy: number;
  done: (text?: string) => void;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLTextAreaElement>(null),
    finished = useRef(false);
  useLayoutEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  function submit(cancel = false) {
    if (finished.current) return;
    finished.current = true;
    done(cancel ? undefined : ref.current?.value.trim());
  }
  const { x, y } = shape.points[0];
  return (
    <textarea
      ref={ref}
      className="qs-text"
      aria-label={t("preview.markupTool.text")}
      placeholder={t("quickShot.type")}
      maxLength={2048}
      rows={2}
      defaultValue={shape.text}
      style={{
        left: x * sx,
        top: y * sy,
        color: shape.color,
        fontSize: shape.width * 5 * sy,
        maxWidth: Math.max(80, innerWidth - x * sx - 8),
      }}
      onBlur={() => submit()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (e.key === "Escape" || (e.key === "Enter" && !e.shiftKey)) {
          e.preventDefault();
          submit(e.key === "Escape");
        }
      }}
    />
  );
}
export function MarkStyle({
  width,
  change,
  remove,
}: {
  width: number;
  change: (value: number) => void;
  remove?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="qs-style">
      <label>
        {t("quickShot.weight")}
        <input
          type="range"
          min={1}
          max={12}
          value={width}
          onChange={(e) => change(+e.target.value)}
        />
        {width}
      </label>
      {remove && (
        <button
          aria-label={t("quickShot.delete")}
          title={t("quickShot.delete")}
          onClick={remove}
        >
          <Trash2 size={16} />
        </button>
      )}
    </div>
  );
}
