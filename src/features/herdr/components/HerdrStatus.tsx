import { CircleHelp, KeyRound, ShieldAlert, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "../../../utils";
import type { agentDisplayState } from "../lib/herdrAgentPresentation";

const attentionIcons = {
  permission: ShieldAlert,
  question: CircleHelp,
  auth: KeyRound,
  error: TriangleAlert,
};

export function HerdrStatus({
  state,
}: {
  state: ReturnType<typeof agentDisplayState>;
}) {
  const { t } = useTranslation();
  const label = t(`herdr.states.${state}`);
  const Icon =
    state === "permission" ||
    state === "question" ||
    state === "auth" ||
    state === "error"
      ? attentionIcons[state]
      : null;
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="inline-flex size-4 shrink-0 items-center justify-center"
    >
      {Icon ? (
        <Icon
          size={15}
          aria-hidden="true"
          className={state === "error" ? "text-danger" : "text-warning"}
        />
      ) : state === "blocked" || state === "attention" ? (
        <span
          aria-hidden="true"
          className="inline-flex size-4 items-center justify-center rounded bg-[color-mix(in_srgb,var(--color-warning)_15%,transparent)] text-xs font-semibold leading-none text-warning"
        >
          !
        </span>
      ) : state === "working" ? (
        <span
          aria-hidden="true"
          className="size-3 rounded-full border-2 border-[color-mix(in_srgb,var(--color-warning)_25%,transparent)] border-t-warning motion-safe:animate-spin motion-safe:[animation-duration:900ms]"
        />
      ) : (
        <span
          aria-hidden="true"
          className={cn(
            "w-2 rounded-full",
            state === "done" && "h-2 bg-accent",
            state === "idle" && "h-2 border border-muted",
            state === "unknown" && "h-px bg-muted",
          )}
        />
      )}
    </span>
  );
}
