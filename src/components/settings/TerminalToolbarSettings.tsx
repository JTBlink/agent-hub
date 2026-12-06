import { useTranslation } from "react-i18next";
import { useApp } from "../../context/AppContext";
import { useTerminalToolbarEditor } from "../terminal/useTerminalToolbarEditor";

export function TerminalToolbarSettings() {
  const { t } = useTranslation();
  const { tools } = useApp();
  const { editor, error, open } = useTerminalToolbarEditor(tools);
  return (
    <div className="app-panel space-y-3 p-4">
      <p className="text-sm text-secondary">{t("terminalToolbar.help")}</p>
      <button type="button" className="app-button-secondary" onClick={open}>
        {t("terminalToolbar.customize")}
      </button>
      {error && (
        <p className="text-xs text-danger" role="alert">
          {error}
        </p>
      )}
      {editor}
    </div>
  );
}
