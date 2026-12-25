import { openUrl } from "@tauri-apps/plugin-opener";
import { useTranslation } from "react-i18next";
import { getErrorMessage } from "../lib/error";

const CORE_INSTALL_GUIDE = "https://github.com/herdrdev/herdr-core#install";

export function CoreInstallGuide({
  label,
  onError,
}: {
  label: string;
  onError: (message: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className="app-button-ghost"
      title={t("herdr.coreManualInstall")}
      onClick={() =>
        void openUrl(CORE_INSTALL_GUIDE).catch((cause) =>
          onError(getErrorMessage(cause, t("common.error"))),
        )
      }
    >
      {label}
    </button>
  );
}
