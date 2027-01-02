import { useId, useState } from "react";
import { useText } from "./text";
import "./contextMeter.css";

export interface Usage {
  used: number;
  limit: number;
}
export interface UsageReport {
  id: string;
  value?: Usage;
}

function tokens(n: number) {
  return n < 1000 ? String(n) : Math.round(n / 100) / 10 + "k";
}

export function ContextMeter({ usage }: { usage?: Usage }) {
  const t = useText();
  const tip = useId();
  const [open, show] = useState(false);
  const valid =
    usage &&
    Number.isSafeInteger(usage.used) &&
    usage.used > 0 &&
    Number.isSafeInteger(usage.limit) &&
    usage.limit > 0;
  const percent = valid
    ? Math.round((usage.used / usage.limit) * 100)
    : undefined;
  const width = Math.min(100, percent ?? 0);
  const amount = valid
    ? tokens(usage.used) + "/" + tokens(usage.limit) + " (" + percent + "%)"
    : t("usageUnknown");
  return (
    <div
      className="at-meter"
      onMouseEnter={() => show(true)}
      onMouseLeave={() => show(false)}
      style={{
        color:
          width >= 90
            ? "var(--color-danger)"
            : width >= 75
              ? "var(--color-warning)"
              : "var(--color-success)",
      }}
    >
      <button
        type="button"
        className="at-link"
        aria-label={t("usageTitle")}
        aria-describedby={open ? tip : undefined}
        onFocus={() => show(true)}
        onClick={() => show(true)}
        onBlur={() => show(false)}
        onKeyDown={(event) => {
          if (event.key === "Escape") show(false);
        }}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 20 20"
          fill="none"
          strokeWidth="2"
          aria-hidden="true"
        >
          <circle
            cx="10"
            cy="10"
            r="8"
            stroke="currentColor"
            opacity=".38"
            strokeDasharray={valid ? undefined : "3 2"}
          />
          <circle
            cx="10"
            cy="10"
            r="8"
            stroke="currentColor"
            transform="rotate(-90 10 10)"
            pathLength="100"
            strokeDasharray={width + " 100"}
          />
        </svg>
      </button>
      {open && (
        <div role="tooltip" className="at-meter-tip" id={tip}>
          <div>
            <strong>{t("usageTitle")}</strong>
            <span>{amount}</span>
          </div>
          {valid && (
            <div className="at-meter-track">
              <i style={{ width: width + "%" }} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
