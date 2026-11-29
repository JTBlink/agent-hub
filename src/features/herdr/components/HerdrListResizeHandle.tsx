import type { Dispatch, SetStateAction } from "react";
import { useTranslation } from "react-i18next";

const min = 25;
const max = 65;
const limit = (value: number) => Math.max(min, Math.min(max, value));

export function HerdrListResizeHandle({
  value,
  onChange,
}: {
  value: number;
  onChange: Dispatch<SetStateAction<number>>;
}) {
  const { t } = useTranslation();
  return (
    <div
      role="separator"
      aria-label={t("herdr.resizeLists")}
      aria-orientation="horizontal"
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      className="mx-3 h-2 shrink-0 cursor-row-resize touch-none border-t border-border-subtle hover:border-accent focus-visible:border-accent"
      onPointerDown={(event) =>
        event.currentTarget.setPointerCapture(event.pointerId)
      }
      onPointerMove={(event) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const rect = event.currentTarget.parentElement?.getBoundingClientRect();
        if (rect?.height)
          onChange(limit(((event.clientY - rect.top) / rect.height) * 100));
      }}
      onKeyDown={(event) => {
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          const delta = event.key === "ArrowUp" ? -5 : 5;
          onChange((previous) => limit(previous + delta));
        }
      }}
    />
  );
}
