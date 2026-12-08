import {
  createContext,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useLocation } from "react-router-dom";
import type { AgentSidebarRequest } from "../lib/agentSidebarContext";

type ReadContext = () => AgentSidebarRequest | null;
type ContextSource = { route: string; priority: number; read: ReadContext };

interface AgentSidebarController {
  panelId: string;
  request: AgentSidebarRequest | null;
  revision: number;
  visible: boolean;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  setContext: (request: AgentSidebarRequest) => void;
  open: (
    request: AgentSidebarRequest,
    trigger?: HTMLElement,
    replace?: boolean,
  ) => void;
  show: (trigger: HTMLElement) => void;
  hide: () => void;
  registerContext: (source: ContextSource) => () => void;
  readContext: (route: string) => AgentSidebarRequest | null;
}

export const AgentSidebarContext = createContext<AgentSidebarController | null>(
  null,
);

export function useAgentSidebarController(): AgentSidebarController {
  const panelId = useId();
  const [request, setRequest] = useState<AgentSidebarRequest | null>(null);
  const [revision, setRevision] = useState(0);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const trigger = useRef<HTMLElement>(null);
  const sources = useRef(new Set<ContextSource>());
  const registerContext = useCallback((source: ContextSource) => {
    sources.current.add(source);
    return () => {
      sources.current.delete(source);
    };
  }, []);
  return {
    panelId,
    request,
    revision,
    visible,
    busy,
    setBusy,
    setContext: setRequest,
    registerContext,
    readContext(route) {
      const active = [...sources.current]
        .filter((source) => source.route === route)
        .reverse()
        .sort((left, right) => right.priority - left.priority);
      for (const source of active) {
        const value = source.read();
        if (value) return value;
      }
      return null;
    },
    open(next, element, replace = false) {
      if (busy) return;
      if (element) trigger.current = element;
      if (replace || request?.id !== next.id) {
        setRequest(next);
        setRevision((value) => value + 1);
      } else if (visible) document.getElementById(`${panelId}-title`)?.focus();
      setVisible(true);
    },
    show(element) {
      trigger.current = element;
      setVisible(true);
    },
    hide() {
      setVisible(false);
      trigger.current?.focus();
      trigger.current = null;
    },
  };
}

/** Register the active panel's selection for on-demand reading. */
export function useAgentContextSource(read: ReadContext, priority = 0) {
  const register = useContext(AgentSidebarContext)?.registerContext;
  const route = useLocation().key;
  const current = useRef(read);
  useLayoutEffect(() => {
    current.current = read;
  }, [read]);
  useLayoutEffect(
    () => register?.({ route, priority, read: () => current.current() }),
    [register, route, priority],
  );
}
