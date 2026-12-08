import { useCallback, useEffect, useSyncExternalStore } from "react";
import { automationOverviewCache as cache } from "../lib/automationOverviewCache";

export function useAutomationOverview(locale: string) {
  const subscribe = useCallback(
    (listener: () => void) => cache.subscribe(locale, listener),
    [locale],
  );
  const getSnapshot = useCallback(() => cache.getSnapshot(locale), [locale]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot);
  useEffect(() => {
    // Show the cached list immediately. Restored or expired snapshots revalidate;
    // a fresh session snapshot avoids another scheduler scan on quick returns.
    void cache.load(locale);
  }, [locale]);
  const refresh = useCallback(() => {
    void cache.load(locale, true, false);
  }, [locale]);
  return { ...snapshot, refresh };
}
