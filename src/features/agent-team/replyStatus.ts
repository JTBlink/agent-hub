import { provider } from "./providers";
import type { Delivery } from "./model";

export interface Reading {
  status: string | null;
  output: string;
  structured?: boolean;
  receivedAt?: number;
  manual?: boolean;
}

// Only verified public replies survive a tab switch, never raw terminal screens.
// Keep a bounded, window-local view cache separate from the journal and prompt.
const recent = new Map<string, Reading>();
const key = (d: Delivery) => JSON.stringify([d.id, d.member, d.turn]);
export function cachedReply(row: Delivery) {
  return row.answer ? undefined : recent.get(key(row));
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
  if (value.status === "error") return;
  if (attention(value.status)) return 4000;
  if (value.status === "working") return attempt < 5 ? 1000 : 2500;
  if (value.structured) return;
  // The terminal can be idle briefly between dispatch and the first agent event.
  if (attempt < 4) return 850;
  if (expectingReply && attempt < 10) return 3000;
}
