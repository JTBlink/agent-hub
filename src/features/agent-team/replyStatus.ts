import { provider } from "./providers";
import type { Delivery } from "./model";

export interface Reading {
  status: string | null;
  output: string;
  structured?: boolean;
  receivedAt?: number;
  manual?: boolean;
  closed?: boolean;
  contextUsage?: import("./ContextMeter").Usage;
}

// Only verified public replies survive a tab switch, never raw terminal screens.
// Keep a bounded, window-local view cache separate from the journal and prompt.
const recent = new Map<string, Reading>();
const key = (d: Delivery) => JSON.stringify([d.id, d.member, d.turn]);
export function cachedReply(row: Delivery) {
  return row.answer ? undefined : recent.get(key(row));
}
export function withSavedAnswer(row: Delivery, reading: Reading): Reading {
  const saved = cachedReply(row);
  if (!saved || reading.structured || !reading.closed) return reading;
  return {
    ...saved,
    closed: true,
    status: reading.status,
    contextUsage: reading.contextUsage ?? saved.contextUsage,
  };
}
export function rememberReply(row: Delivery, reading: Reading) {
  if (
    !reading.structured ||
    !expectsReply(row) ||
    !reading.output ||
    row.answer
  )
    return;
  const id = key(row);
  recent.delete(id);
  recent.set(id, reading);
  if (recent.size > 64) recent.delete(recent.keys().next().value!);
}

export function expectsReply(row: Delivery) {
  return !!row.turn || (!!row.machine && provider(row.tool).history);
}
export function attention(status?: string | null) {
  return ["blocked", "question", "permission", "auth", "error"].includes(
    status ?? "",
  );
}
export function nextRead(
  value: Reading,
  attempt: number,
  expectingReply: boolean,
) {
  if (value.closed || value.status === "error") return;
  if (attention(value.status)) return 4000;
  if (value.status === "working") return attempt < 5 ? 1000 : 2500;
  if (value.structured) return;
  // The terminal can be idle briefly between dispatch and the first agent event.
  if (attempt < 4) return 850;
  if (expectingReply && attempt < 10) return 3000;
}
