import { useEffect, useState } from "react";
import { toast } from "sonner";
import { getSettings, setSettings } from "../lib/tauri";
import { getErrorMessage } from "../lib/error";
import { githubEnabled } from "@app/platforms";
import { useTranslation } from "react-i18next";
import { GhCredentialSetting } from "@app/github-backup";
import { ToggleSwitch } from "./ToggleSwitch";

interface Props {
  disabled: boolean;
  autoBackupEnabled: boolean;
  autoBackupSaving: boolean;
  onToggleAutoBackup: () => void;
}

export function BackupPreferences({
  disabled,
  autoBackupEnabled,
  autoBackupSaving,
  onToggleAutoBackup,
}: Props) {
  const { t } = useTranslation();
  const [ssh, setSsh] = useState<boolean>();
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    void getSettings("backup_ssh_enabled")
      .then((v) => setSsh(v === "on"))
      .catch(() => toast.error(t("common.error")));
  }, [t]);
  const toggleSsh = async () => {
    setSaving(true);
    try {
      await setSettings("backup_ssh_enabled", ssh ? "off" : "on");
      setSsh(!ssh);
    } catch (e) {
      toast.error(getErrorMessage(e, t("common.error")));
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className="app-panel p-4">
      <h2 className="mb-3 text-base font-semibold text-secondary">
        {t("backup.preferencesTitle")}
      </h2>
      <div className="divide-y divide-border-subtle">
        {githubEnabled && (
          <div className="pb-4">
            <GhCredentialSetting disabled={disabled} />
          </div>
        )}
        <div className="flex items-start justify-between gap-3 py-4">
          <div className="min-w-0">
            <h3 className="text-sm font-medium text-secondary">
              {t("backup.sshTitle")}
            </h3>
            <p className="mt-1 text-xs leading-5 text-muted">
              {t("backup.sshDescription")}
            </p>
          </div>
          <ToggleSwitch
            className="mt-0.5"
            checked={ssh === true}
            loading={saving}
            disabled={disabled || ssh === undefined}
            onChange={toggleSsh}
            title={t("backup.sshTitle")}
          />
        </div>
        <div className="flex items-start justify-between gap-3 pt-4">
          <div className="min-w-0">
            <h3 className="text-sm font-medium text-secondary">
              {t("backup.auto.title")}
            </h3>
            <p className="mt-1 text-xs leading-5 text-muted">
              {t("backup.auto.desc")}
            </p>
          </div>
          <ToggleSwitch
            className="mt-0.5"
            checked={autoBackupEnabled}
            loading={autoBackupSaving}
            onChange={onToggleAutoBackup}
            title={t("backup.auto.title")}
          />
        </div>
      </div>
    </section>
  );
}
