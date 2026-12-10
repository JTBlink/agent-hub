import { useState } from "react";
import { Pin, PinOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { getErrorMessage } from "../../../lib/error";
import { cn } from "../../../utils";

export function HerdrAgentPinButton({
  label,
  pinned,
  disabled,
  doubleStatus,
  onChange,
}: {
  label: string;
  pinned: boolean;
  disabled: boolean;
  doubleStatus: boolean;
  onChange: (pinned: boolean) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const unavailable = disabled || saving;
  const title = t(pinned ? "herdr.unpinAgent" : "herdr.pinAgent");
  const Icon = pinned ? PinOff : Pin;
  return (
    <button
      type="button"
      className={cn(
        "app-button-ghost pointer-events-none absolute top-1/2 size-5 -translate-y-1/2 rounded p-0 opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 aria-disabled:cursor-not-allowed aria-disabled:text-muted/60 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100",
        doubleStatus ? "right-14" : "right-8",
      )}
      aria-label={`${title} ${label}`}
      title={title}
      aria-disabled={unavailable}
      onClick={async () => {
        if (unavailable) return;
        setSaving(true);
        try {
          await onChange(!pinned);
        } catch (error) {
          toast.error(getErrorMessage(error, t("common.error")));
        } finally {
          setSaving(false);
        }
      }}
    >
      <Icon size={13} aria-hidden="true" />
    </button>
  );
}
