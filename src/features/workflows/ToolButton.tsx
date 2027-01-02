import type { ReactNode } from "react";

/** Labelled toolbar button shared by the workbench pages. */
export const toolButton =
  (t: (key: string) => string) =>
  (
    key: string,
    icon: ReactNode,
    fn: () => void,
    disabled = false,
    primary = false,
  ) => (
    <button
      type="button"
      className={primary ? "app-button-primary" : "app-button-secondary"}
      onClick={fn}
      disabled={disabled}
      title={t(key)}
    >
      {icon}
      {t(key)}
    </button>
  );
