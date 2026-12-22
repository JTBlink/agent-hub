import { useState } from "react";
import { Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { deleteHerdrSession, type HerdrSessionInfo } from "../api";
import { getErrorMessage } from "../../../lib/error";
import { ConfirmDialog } from "../../../components/ConfirmDialog";

export function HerdrDeleteSession({
  session,
  disabled,
  onDeleted,
}: {
  session?: HerdrSessionInfo;
  disabled: boolean;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const [target, setTarget] = useState<HerdrSessionInfo | null>(null);
  const [error, setError] = useState("");
  const isCore = target?.backend === "core";
  const protectedSession = session?.default || session?.name === "default";
  return (
    <>
      <button
        className="app-button-ghost shrink-0 rounded p-1 text-danger focus-visible:ring-2 focus-visible:ring-accent"
        aria-label={t("herdr.deleteSession")}
        title={t(
          protectedSession ? "herdr.keepDefault" : "herdr.deleteSession",
        )}
        disabled={disabled || !session || protectedSession}
        onClick={() => {
          setError("");
          if (session) setTarget(session);
        }}
      >
        <Trash2 size={14} />
      </button>
      <ConfirmDialog
        open={target !== null}
        title={t("herdr.deleteSession")}
        message={t(
          isCore ? "herdr.deleteCoreSessionHelp" : "herdr.deleteSessionHelp",
          {
            name: target?.label ?? target?.name,
          },
        )}
        onClose={() => setTarget(null)}
        onConfirm={async () => {
          if (!target) return false;
          setError("");
          try {
            await deleteHerdrSession(target.name);
            onDeleted();
          } catch (error) {
            setError(getErrorMessage(error, t("common.error")));
            return false;
          }
        }}
      >
        {error && (
          <div role="alert" className="text-xs text-danger whitespace-pre-wrap">
            {isCore ? (
              <>
                {t("herdr.deleteCoreSessionFailed")}
                <details>
                  <summary>{t("herdr.remote.errorDetails")}</summary>
                  {error}
                </details>
              </>
            ) : (
              error
            )}
          </div>
        )}
      </ConfirmDialog>
    </>
  );
}
