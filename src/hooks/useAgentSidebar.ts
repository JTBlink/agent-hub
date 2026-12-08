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
import {
  agentPageRequest,
  type AgentPageContext,
  type AgentSidebarRequest,
} from "../lib/agentSidebarContext";

type ReadContext = () => AgentSidebarRequest | null;
type ContextSource = { route: string; priority: number; read: ReadContext };

interface ContextSourceOptions {
  enabled?: boolean;
  priority?: number;
}

interface AgentSidebarController {
  route: string;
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
  hasContextSource: (route: string) => boolean;
  readContext: (route: string) => AgentSidebarRequest | null;
}

export const AgentSidebarContext = createContext<AgentSidebarController | null>(
  null,
);

export function useAgentSidebarController(): AgentSidebarController {
  const { key: route } = useLocation();
  const panelId = useId();
  const [request, setRequest] = useState<AgentSidebarRequest | null>(null);
  const [revision, setRevision] = useState(0);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const trigger = useRef<HTMLElement>(null);
  const [sources, setSources] = useState<ContextSource[]>([]);
  const registerContext = useCallback((source: ContextSource) => {
    setSources((current) => [...current, source]);
    return () => {
      setSources((current) => current.filter((item) => item !== source));
    };
  }, []);
  return {
    route,
    panelId,
    request,
    revision,
    visible,
    busy,
    setBusy,
    setContext: setRequest,
    registerContext,
    hasContextSource: (route) =>
      sources.some((source) => source.route === route),
    readContext(route) {
      const active = sources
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
export function useAgentContextSource(
  read: ReadContext,
  { enabled = true, priority = 0 }: ContextSourceOptions = {},
) {
  const sidebar = useContext(AgentSidebarContext);
  const register = sidebar?.registerContext;
  const route = sidebar?.route;
  const current = useRef(read);
  useLayoutEffect(() => {
    current.current = read;
  }, [read]);
  useLayoutEffect(
    () =>
      enabled && route !== undefined
        ? register?.({ route, priority, read: () => current.current() })
        : undefined,
    [enabled, register, route, priority],
  );
}

/** Adapt a visible page's own fields to the shared request contract on demand. */
export function useAgentPageContext(
  read: () => AgentPageContext,
  options?: ContextSourceOptions,
) {
  useAgentContextSource(() => agentPageRequest(read()), options);
}
