import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { followHerdr, type RefreshReason } from "../herdrRefresh";

const events = vi.hoisted(() => ({
  listener: undefined as (() => void) | undefined,
  live: false,
}));
vi.mock("../herdrEvents", () => ({
  herdrEventsLive: () => events.live,
  onHerdrChange: (_session: string, _scope: string, listener: () => void) => {
    events.listener = listener;
    return () => {
      events.listener = undefined;
    };
  },
}));

beforeEach(() => {
  vi.useFakeTimers();
  events.listener = undefined;
});
afterEach(() => vi.useRealTimers());

it("reads once at a time and repeats for changes that arrive during a read", async () => {
  const reasons: RefreshReason[] = [];
  let finish = () => {};
  const follow = followHerdr({
    session: "default",
    scope: "box",
    delay: () => 2000,
    read: (reason) => {
      reasons.push(reason);
      return new Promise<void>((resolve) => (finish = resolve));
    },
  });
  expect(reasons).toEqual(["requested"]);

  // Neither the push nor the timer starts a second read; the stronger one wins.
  events.listener!();
  follow.refresh();
  expect(reasons).toEqual(["requested"]);
  finish();
  await vi.advanceTimersByTimeAsync(0);
  expect(reasons).toEqual(["requested", "pushed"]);

  // With nothing queued the timer lists afresh.
  finish();
  await vi.advanceTimersByTimeAsync(1999);
  expect(reasons).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(reasons).toEqual(["requested", "pushed", "due"]);

  follow.stop();
  expect(events.listener).toBeUndefined();
  finish();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(reasons).toHaveLength(3);
});
