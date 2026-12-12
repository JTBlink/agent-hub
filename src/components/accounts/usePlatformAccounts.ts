import { createContext, useContext } from "react";
import type { TaskProvider } from "../../lib/taskBrowserApi";
import { usePlatformAccountSummary } from "./usePlatformAccountSummary";
export const PlatformAccountsContext = createContext<ReturnType<
  typeof usePlatformAccountSummary
> | null>(null);
export function usePlatformAccounts(refreshKey = 0, provider?: TaskProvider) {
  const shared = useContext(PlatformAccountsContext);
  const local = usePlatformAccountSummary(
    refreshKey,
    !shared || !!provider,
    provider,
  );
  return provider ? local : (shared ?? local);
}
