import { useCallback, useEffect, useSyncExternalStore } from "react";
import { automationOverviewCache as cache } from "../lib/automationOverviewCache";

const inactive = {
  data: null,
  loading: false,
  error: null,
  generation: 0,
  restored: false,
};

export function useAutomationOverview(locale: string, active = true) {
  const subscribe = useCallback(
    (listener: () => void) =>
      active ? cache.subscribe(locale, listener) : () => {},
    [locale, active],
  );
  const getSnapshot = useCallback(
    () => (active ? cache.getSnapshot(locale) : inactive),
    [locale, active],
  );
  const snapshot = useSyncExternalStore(subscribe, getSnapshot);
  useEffect(() => {
    // Show the cached list immediately. Restored or expired snapshots revalidate;
    // a fresh session snapshot avoids another scheduler scan on quick returns.
    if (active) void cache.load(locale);
  }, [locale, active]);
  const refresh = useCallback(() => {
    void cache.load(locale, true, false);
  }, [locale]);
  return { ...snapshot, refresh };
}
