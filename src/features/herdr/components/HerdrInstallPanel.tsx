import { openUrl } from "@tauri-apps/plugin-opener";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getErrorMessage } from "../../../lib/error";
import { installHerdr } from "../api";

const CORE_INSTALL_GUIDE = "https://github.com/herdrdev/herdr-core#install";

export function HerdrInstallPanel({
  core,
  disabled,
  transact,
}: {
  core?: boolean;
  disabled: boolean;
  transact: (
    job: () => Promise<void>,
    onError: (error: unknown) => void,
  ) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [installing, setInstalling] = useState(false);
  const [error, setError] = useState("");
  const install = async () => {
    setError("");
    setInstalling(true);
    try {
      await transact(
        async () => {
          await installHerdr();
        },
        (cause) => setError(getErrorMessage(cause, t("common.error"))),
      );
    } finally {
      setInstalling(false);
    }
  };

  return (
    <div className="p-3 text-xs text-muted">
      <p>{t(core ? "herdr.coreMissing" : "herdr.missing")}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          className="app-button-secondary"
          disabled={disabled || installing}
          aria-busy={installing}
          onClick={() => void install()}
        >
          {t(
            installing
              ? core
                ? "herdr.coreInstalling"
                : "terminal.herdrInstalling"
              : core
                ? "herdr.coreInstall"
                : "herdr.install",
          )}
        </button>
        {core && (
          <button
            type="button"
            className="app-button-ghost"
            onClick={() =>
              void openUrl(CORE_INSTALL_GUIDE).catch((cause) =>
                setError(getErrorMessage(cause, t("common.error"))),
              )
            }
          >
            {t("herdr.coreManualInstall")}
          </button>
        )}
      </div>
      {error && (
        <p className="mt-2 text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
