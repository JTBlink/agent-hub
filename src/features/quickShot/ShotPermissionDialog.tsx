import { useTranslation } from "react-i18next";
import { AppDialog } from "../../components/AppDialog";
import { PermissionSettings } from "../../components/settings/PermissionSettings";

export function ShotPermissionDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <AppDialog
      title={t("settings.permissions.title")}
      onClose={onClose}
      keepOpenOnWindowFocus
      className="max-w-3xl"
    >
      <PermissionSettings active screenCaptureOnly />
    </AppDialog>
  );
}
