import { useState } from "react";
import { LoaderCircle, Share2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { previewError } from "../preview/shared/previewError";
import {
  copyUsagePage,
  type snapshotUsagePage,
  usageShareDays,
} from "./usageShareCapture";

export function UsageShareButton({
  disabled,
  getSnapshot,
}: {
  disabled: boolean;
  getSnapshot: (page: HTMLElement) => ReturnType<typeof snapshotUsagePage>;
}) {
  const { t } = useTranslation();
  const [copying, setCopying] = useState(false);
  const Icon = copying ? LoaderCircle : Share2;

  async function share(button: HTMLButtonElement) {
    const page = button.closest("main");
    if (!page) return;
    try {
      const snapshot = getSnapshot(page);
      setCopying(true);
      await copyUsagePage(snapshot);
      toast.success(t("traces.share.copied"));
    } catch (error) {
      toast.error(t("traces.share.failed"), {
        description: previewError(error, t),
      });
    } finally {
      setCopying(false);
    }
  }

  return (
    <button
      type="button"
      disabled={disabled || copying}
      aria-busy={copying}
      title={t("traces.share.hint", { count: usageShareDays })}
      onClick={(event) => void share(event.currentTarget)}
      className="app-button-secondary inline-flex min-h-8 items-center gap-2 px-2.5 py-1.5 text-sm"
    >
      <Icon
        aria-hidden="true"
        className={copying ? "h-4 w-4 motion-safe:animate-spin" : "h-4 w-4"}
      />
      {t(copying ? "traces.share.copying" : "traces.share.action")}
    </button>
  );
}
