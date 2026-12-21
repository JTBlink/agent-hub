import { useTranslation } from "react-i18next";
import { createPortal } from "react-dom";
import { ConfirmDialog } from "../ConfirmDialog";

export function GitDiscardDialog({
  paths,
  error,
  onClose,
  onConfirm,
}: {
  paths?: string[];
  error?: string;
  onClose: () => void;
  onConfirm: () => Promise<void | false>;
}) {
  const { t } = useTranslation();
  // The Git editor stays mounted but hidden while a terminal tab is active.
  // Its sidebar is portaled separately, so its dialogs must escape that host too.
  return createPortal(
    <ConfirmDialog
      open={!!paths}
      title={t("git.discardChanges")}
      message={t("git.discardConfirm")}
      details={paths}
      confirmLabel={t("git.discardChanges")}
      onClose={onClose}
      onConfirm={onConfirm}
    >
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </ConfirmDialog>,
    document.body,
  );
}
