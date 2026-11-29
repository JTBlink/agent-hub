import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { getErrorMessage } from "../../../lib/error";
import { renameHerdrSession, type HerdrSessionInfo } from "../api";

export function HerdrRenameSession({
  session,
  onClose,
  onSaved,
}: {
  session: HerdrSessionInfo;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const identifier = session.name.replace(/^hc:/, "");
  const [name, setName] = useState(session.label ?? identifier);
  const [error, setError] = useState("");
  return (
    <ConfirmDialog
      open
      title={t("herdr.renameSession")}
      message={t("herdr.renameSessionHelp", { id: identifier })}
      confirmLabel={t("common.save")}
      initialFocusRef={input}
      submitOnEnter
      onClose={onClose}
      onConfirm={async () => {
        setError("");
        try {
          await renameHerdrSession(session.name, name.trim());
          onSaved();
        } catch (cause) {
          setError(getErrorMessage(cause, t("common.error")));
          return false;
        }
      }}
    >
      <label className="flex flex-col gap-1 text-xs text-muted">
        {t("herdr.sessionDisplayName")}
        <input
          ref={input}
          className="app-input w-full"
          value={name}
          maxLength={80}
          placeholder={identifier}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      {error && (
        <p role="alert" className="mt-2 text-xs text-danger">
          {error}
        </p>
      )}
    </ConfirmDialog>
  );
}
