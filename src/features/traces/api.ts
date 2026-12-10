import { Channel, invoke } from "@tauri-apps/api/core";

export type Agent = "codex" | "claude";

export interface Counts {
  messages: number;
  tools: number;
  errors: number;
  tokens: number;
}

export interface TokenUsage {
  input: number;
  output: number;
  cached_input: number | null;
}

export interface Session {
  id: string;
  agent: Agent;
  title: string | null;
  folder: string | null;
  project_folder?: string | null;
  branch: string | null;
  model: string | null;
  provider?: string | null;
  effort?: string | null;
  token_usage?: TokenUsage | null;
  daily_token_usage?: [day: number, usage: TokenUsage][];
  updated_at: number;
  started_at?: number | null;
  totals?: Counts | null;
  // Local calendar day numbers relative to 1970-01-01.
  activity: [day: number, counts: Counts][];
  // Bit 0 through 23 mark local hours with events on the given calendar day.
  hourly_activity?: [day: number, hours: number][];
}

export interface Overview {
  sessions: Session[];
  skipped: number;
  has_history: boolean;
}

export interface TraceEvent {
  at: number;
  kind: "user" | "assistant" | "reasoning" | "tool" | "result" | "error";
  tool: string | null;
  text: string | null;
  has_image: boolean;
}

export interface Detail {
  events: TraceEvent[];
  omitted: number;
  skipped: number;
}

interface TraceLoad {
  result: Promise<Overview>;
  listeners: Set<(overview: Overview) => void>;
  latest?: Overview;
}

let pending: TraceLoad | undefined;
let cachedOverview: Overview | undefined;

export const getCachedTraces = () => pending?.latest ?? cachedOverview;

export function readTraces(onProgress: (overview: Overview) => void) {
  if (!pending) {
    const listeners = new Set<(overview: Overview) => void>();
    const progress = new Channel<Overview>();
    const load: TraceLoad = {
      listeners,
      result: invoke<Overview>("traces_overview", { progress })
        .then((overview) => {
          cachedOverview = overview;
          return overview;
        })
        .finally(() => {
          pending = undefined;
        }),
    };
    progress.onmessage = (overview) => {
      if (pending !== load || cachedOverview?.sessions.length) return;
      load.latest = overview;
      load.listeners.forEach((listener) => listener(overview));
    };
    pending = load;
  }
  const load = pending;
  load.listeners.add(onProgress);
  if (load.latest) onProgress(load.latest);
  return {
    result: load.result,
    unsubscribe: () => load.listeners.delete(onProgress),
  };
}
export const readTrace = (id: string) =>
  invoke<Detail>("traces_detail", { id });
