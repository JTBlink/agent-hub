import type { ReactNode } from "react";
import { cn } from "../utils";

/** Single-choice filters with roving keyboard focus. */
export function SingleChoiceGroup<T extends string>({
  label,
  value,
  options,
  onChange,
  compact = false,
  vertical = false,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; icon?: ReactNode; disabled?: boolean }[];
  onChange: (value: T) => void;
  compact?: boolean;
  vertical?: boolean;
}) {
  const enabled = options.filter((option) => !option.disabled);
  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-orientation={vertical ? "vertical" : undefined}
      className={cn(
        "gap-1",
        vertical ? "flex flex-col" : "inline-flex shrink-0 items-center",
      )}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-label={option.label}
          aria-checked={value === option.value}
          disabled={option.disabled}
          tabIndex={value === option.value ? 0 : -1}
          title={compact || vertical ? option.label : undefined}
          onClick={() => onChange(option.value)}
          onKeyDown={(event) => {
            const index = enabled.indexOf(option);
            if (index < 0) return;
            const next =
              event.key === "ArrowRight" || event.key === "ArrowDown"
                ? (index + 1) % enabled.length
                : event.key === "ArrowLeft" || event.key === "ArrowUp"
                  ? (index + enabled.length - 1) % enabled.length
                  : event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? enabled.length - 1
                      : null;
            if (next === null) return;
            event.preventDefault();
            onChange(enabled[next].value);
            const buttons =
              event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
                "button:not(:disabled)",
              );
            buttons?.[next]?.focus();
          }}
          className={cn(
            "inline-flex h-7 items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-40",
            compact ? "w-7" : "px-2",
            vertical && "w-full justify-start gap-2",
            value === option.value
              ? "bg-surface-active text-primary"
              : "text-muted hover:bg-surface-hover hover:text-primary",
          )}
        >
          {option.icon}
          {!compact && option.label}
        </button>
      ))}
    </div>
  );
}
