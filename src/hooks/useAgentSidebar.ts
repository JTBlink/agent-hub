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
import type { AgentSidebarLaunchResult } from "../lib/agentSidebarLaunch";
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

type CaptureRequest = (request: AgentSidebarRequest) => void;

interface AgentSidebarController {
  route: string;
  panelId: string;
  request: AgentSidebarRequest | null;
  conversations: Map<string, AgentSidebarLaunchResult>;
  revision: number;
  visible: boolean;
  busy: boolean;
  taskLaunchAvailable: boolean;
  taskLaunchMounted: boolean;
  taskLaunchSelected: boolean;
  taskLaunchVisible: boolean;
  taskLaunchId: string;
  taskLaunchContainer: HTMLDivElement | null;
  setTaskLaunchContainer: (container: HTMLDivElement | null) => void;
  openTaskLaunch: (trigger: HTMLElement) => void;
  resumeTaskLaunch: () => void;
  registerTaskDetail: (route: string) => () => void;
  setBusy: (busy: boolean) => void;
  setContext: (request: AgentSidebarRequest) => void;
  registerCapture: (capture: CaptureRequest) => () => void;
  openContext: (request: AgentSidebarRequest, trigger: HTMLElement) => void;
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
  const taskLaunchId = `${panelId}-task-launch`;
  const [request, setRequest] = useState<AgentSidebarRequest | null>(null);
  const [conversations] = useState(
    () => new Map<string, AgentSidebarLaunchResult>(),
  );
  const [revision, setRevision] = useState(0);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"composer" | "taskLaunch">("composer");
  const [taskLaunchRoute, setTaskLaunchRoute] = useState<string | null>(null);
  const [taskDetailRoute, setTaskDetailRoute] = useState<string | null>(null);
  const [taskLaunchContainer, setTaskLaunchContainer] =
    useState<HTMLDivElement | null>(null);
  const taskLaunchMounted = taskLaunchRoute === route;
  const taskLaunchAvailable = taskDetailRoute === route || taskLaunchMounted;
  const taskLaunchSelected = taskLaunchMounted && mode === "taskLaunch";
  const taskLaunchVisible = visible && taskLaunchSelected;
  const registerTaskDetail = useCallback((taskRoute: string) => {
    setTaskDetailRoute(taskRoute);
    return () => {
      setTaskDetailRoute((current) => (current === taskRoute ? null : current));
      setTaskLaunchRoute((current) => (current === taskRoute ? null : current));
    };
  }, []);
  if (!taskLaunchMounted && mode === "taskLaunch") {
    setMode("composer");
    setVisible(false);
  }
  if (taskLaunchRoute !== null && !taskLaunchAvailable)
    setTaskLaunchRoute(null);
  const trigger = useRef<HTMLElement>(null);
  const capture = useRef<CaptureRequest | null>(null);
  const registerCapture = useCallback((handler: CaptureRequest) => {
    capture.current = handler;
    return () => {
      if (capture.current === handler) capture.current = null;
    };
  }, []);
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
    conversations,
    revision,
    visible,
    busy,
    taskLaunchAvailable,
    taskLaunchMounted,
    taskLaunchSelected,
    taskLaunchVisible,
    taskLaunchId,
    taskLaunchContainer,
    setTaskLaunchContainer,
    openTaskLaunch(element) {
      if (busy) return;
      trigger.current = element;
      if (taskLaunchVisible)
        document.getElementById(`${taskLaunchId}-title`)?.focus();
      setTaskLaunchRoute(route);
      setMode("taskLaunch");
      setVisible(true);
    },
    resumeTaskLaunch() {
      if (busy || !taskLaunchAvailable) return;
      setTaskLaunchRoute(route);
      setMode("taskLaunch");
      setVisible(true);
    },
    registerTaskDetail,
    setBusy,
    setContext: setRequest,
    registerCapture,
    // Reuse the composer's capture path so an explicit context change keeps drafts.
    openContext(next, element) {
      if (busy) return;
      trigger.current = element;
      if (capture.current) capture.current(next);
      else setRequest(next);
      setMode("composer");
      setVisible(true);
    },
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
      } else if (visible && !taskLaunchSelected)
        document.getElementById(`${panelId}-title`)?.focus();
      setMode("composer");
      setVisible(true);
    },
    show(element) {
      trigger.current = element;
      setVisible(true);
    },
    hide() {
      if (taskLaunchVisible && busy) return;
      setVisible(false);
      trigger.current?.focus();
      trigger.current = null;
    },
  };
}

/** Both page actions and manual capture update the existing composer draft. */
export function useAgentContextCapture(
  capture: (request: AgentSidebarRequest | null) => void,
  selectTab: (tab: "actions") => void,
  locked: boolean,
) {
  const sidebar = useContext(AgentSidebarContext);
  const register = sidebar?.registerCapture;
  const apply = useCallback(
    (next: AgentSidebarRequest | null) => {
      if (locked) return;
      capture(next);
      selectTab("actions");
    },
    [capture, selectTab, locked],
  );
  useLayoutEffect(() => register?.(apply), [register, apply]);
  return !locked && sidebar?.hasContextSource(sidebar.route)
    ? () => apply(sidebar.readContext(sidebar.route))
    : undefined;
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
