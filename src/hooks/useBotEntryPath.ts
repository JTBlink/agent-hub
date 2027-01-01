import { useEffect, useState } from "react";
import { productConfig } from "@app/product";
import { workbenchModules } from "../app/product/workbench";

const chat = workbenchModules.messages.path;
const team = workbenchModules["agent-team"].path;
const key = `agent-hub:${productConfig.id}:bot-tab`;

// Remember the directory only. Member, room and thread links stay in the URL.
export function useBotEntryPath(pathname: string) {
  const [last, setLast] = useState(() => {
    try {
      return localStorage.getItem(key) === team ? team : chat;
    } catch {
      return chat;
    }
  });
  const current = pathname === chat || pathname === team ? pathname : null;
  if (current && current !== last) setLast(current);
  useEffect(() => {
    if (!current) return;
    try {
      localStorage.setItem(key, current);
    } catch {
      // The active window can still remember the tab without storage.
    }
  }, [current]);
  return current ?? last;
}
