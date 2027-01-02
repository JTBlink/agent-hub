import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import { getAgentLaunchSettings } from "../lib/tauri";
import { subscribeAgentLaunchUpdates } from "../lib/agentLaunchUpdates";

/** Default selection only; explicit scene/project preferences remain authoritative. */
export function useDefaultAgentKey(visible = true) {
  // Keep initial loading distinct from a resolved preference with no default.
  const [key, setKey] = useState<string>();
  const refreshOnShow = useRef<() => void>(null);
  useEffect(() => {
    let active = true;
    let generation = 0;
    const unsubscribe = subscribeAgentLaunchUpdates((snapshot) => {
      ++generation;
      setKey(snapshot.document.default_agent);
    });
    const refresh = () => {
      const request = ++generation;
      return getAgentLaunchSettings()
        .then((snapshot) => {
          if (active && request === generation)
            setKey(snapshot.document.default_agent);
        })
        .catch(() => {
          if (active && request === generation)
            setKey((current) => current ?? "");
        });
    };
    refreshOnShow.current = () => void refresh();
    const unlisten = listen("app-files-changed", () => void refresh()).catch(
      () => () => {},
    );
    return () => {
      void unlisten.then((dispose) => dispose()).catch(() => {});
      active = false;
      refreshOnShow.current = null;
      unsubscribe();
    };
  }, []);
  useEffect(() => {
    if (visible) refreshOnShow.current?.();
  }, [visible]);
  return key;
}
