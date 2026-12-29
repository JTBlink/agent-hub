import { createContext, useState } from "react";
import { useTranslation } from "react-i18next";
import { useRemoteMachinePins } from "@app/herdr";
import { getErrorMessage } from "../../lib/error";

export function useFleetPins(source: string) {
  const { t } = useTranslation();
  const { ids, toggle, error, loading } = useRemoteMachinePins(source);
  const [action, setAction] = useState<{
    source: string;
    pending?: string;
    error?: string;
  }>();
  const current = action?.source === source ? action : undefined;
  return {
    ids,
    loading,
    pending: current?.pending,
    error: current?.error ?? error,
    toggle:
      toggle &&
      (async (id: string) => {
        if (loading || current?.pending) return;
        setAction({ source, pending: id });
        try {
          await toggle(id);
          setAction((state) => (state?.source === source ? undefined : state));
        } catch (cause) {
          const message = getErrorMessage(cause, t("common.error"));
          setAction((state) =>
            state?.source === source ? { source, error: message } : state,
          );
        }
      }),
  };
}

export const FleetPins = createContext<ReturnType<typeof useFleetPins> | null>(
  null,
);
