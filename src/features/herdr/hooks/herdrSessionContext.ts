import { createContext, useContext, useEffect } from "react";
import { useLocation } from "react-router-dom";
import { herdrDirectoryKey } from "../../../integrations/herdr/contracts";
import { remoteLocation } from "../remote/navigation";
import { useHerdrSnapshot } from "./useHerdrSnapshot";

export const HerdrSessionContext = createContext<{
  source: ReturnType<typeof useHerdrSnapshot>;
  observe: () => () => void;
} | null>(null);

function useObservedSession(active: boolean) {
  const context = useContext(HerdrSessionContext);
  const observe = context?.observe;
  useEffect(() => {
    if (active) return observe?.();
  }, [active, observe]);
  return context?.source;
}

export function useHerdrSidebarSnapshot(active: boolean) {
  const source = useObservedSession(active);
  const standalone = useHerdrSnapshot(active && !source);
  return source ?? standalone;
}

export function useHerdrProjectDirectories(
  active: boolean,
): ReadonlySet<string> | undefined {
  const { pathname, search } = useLocation();
  const localMenu = active && !remoteLocation(pathname, search);
  const source = useObservedSession(localMenu);
  if (!localMenu || !source?.coreSession || !source.snapshot || source.error)
    return;

  const { workspaces, panes } = source.snapshot;
  const directories = new Set<string>();
  for (const path of [
    ...workspaces.flatMap((space) => [
      space.directory,
      space.worktree?.checkout_path,
    ]),
    ...panes.map((pane) => pane.cwd),
  ]) {
    const key = herdrDirectoryKey(path);
    if (key !== undefined) directories.add(key);
  }
  return directories;
}
