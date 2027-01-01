import { useCallback } from "react";
import { useTranslation } from "react-i18next";
export type Text = (key: string) => string;
export function useText(): Text {
  const { t } = useTranslation();
  return useCallback((key: string) => t("agentTeam." + key), [t]);
}
