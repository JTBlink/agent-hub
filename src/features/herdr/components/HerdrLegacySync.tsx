import { Import } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getErrorMessage } from "../../../lib/error";
import { syncLegacyHerdrWorkspaces } from "../api";

export function HerdrLegacySync({
  disabled,
  transact,
}: {
  disabled: boolean;
  transact: (
    job: () => Promise<void>,
    onError: (error: unknown) => void,
  ) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [notice, setNotice] = useState<{
    message: string;
    error: boolean;
  } | null>(null);
  const sync = () =>
    void transact(
      async () => {
        setNotice(null);
        const report = await syncLegacyHerdrWorkspaces();
        setNotice({
          message: t("herdr.syncLegacySummary", report),
          error: false,
        });
      },
      (cause) =>
        setNotice({
          message: getErrorMessage(cause, t("herdr.syncLegacyFailed")),
          error: true,
        }),
    );

  return (
    <div className="shrink-0 px-3 pb-2">
      <button
        type="button"
        className="app-button-secondary flex w-full items-center justify-center gap-1.5 px-2 py-1 text-xs"
        title={t("herdr.syncLegacyHelp")}
        disabled={disabled}
        onClick={sync}
      >
        <Import size={13} />
        {t("herdr.syncLegacyLayout")}
      </button>
      {notice && (
        <p
          role={notice.error ? "alert" : "status"}
          className={
            notice.error
              ? "mt-1 text-xs text-danger"
              : "mt-1 text-xs text-muted"
          }
        >
          {notice.message}
        </p>
      )}
    </div>
  );
}
