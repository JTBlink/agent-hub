import { listen } from "@tauri-apps/api/event";

/** What the Core's event stream says to read again; `scopes: null` is every machine. */
interface HerdrChange {
  session: string;
  live: boolean;
  scopes: string[] | null;
}

/** The scope of terminals on this computer. */
export const LOCAL_SCOPE = "";

const listeners = new Set<(change: HerdrChange) => void>();
const live = new Set<string>();
let started = false;

function start() {
  if (started) return;
  started = true;
  void listen<HerdrChange>("herdr-changed", ({ payload }) => {
    if (payload.live) live.add(payload.session);
    else live.delete(payload.session);
    listeners.forEach((listener) => listener(payload));
  }).catch(() => {
    // Outside the desktop shell there is no stream: views keep their timers.
    started = false;
  });
}

/** Whether changes of this session are being pushed, so timers can relax. */
export const herdrEventsLive = (session: string) => live.has(session);

/** Calls back when the session's terminals on that machine or its layout changed. */
export function onHerdrChange(
  session: string,
  scope: string,
  listener: () => void,
) {
  start();
  const filtered = (change: HerdrChange) => {
    if (
      change.session === session &&
      (!change.live || !change.scopes || change.scopes.includes(scope))
    )
      listener();
  };
  listeners.add(filtered);
  return () => {
    listeners.delete(filtered);
  };
}
