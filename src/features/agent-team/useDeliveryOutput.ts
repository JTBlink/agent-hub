import { useEffect, useRef, useState } from "react";
import { getErrorMessage } from "../../lib/error";
import type { Delivery } from "./model";
import { readOutput, remoteReply } from "./runtime";
import {
  cachedReply,
  withSavedAnswer,
  expectsReply,
  rememberReply,
  nextRead,
  type Reading,
} from "./replyStatus";
import { useText } from "./text";

// Historical cards share one queue. Never start a CLI per off-screen message.
let historyQueue = Promise.resolve();

export function useDeliveryOutput(
  row: Delivery,
  latest: boolean,
  chat: boolean,
  sentAt?: number,
  restore = false,
) {
  const t = useText();
  const element = useRef<HTMLDivElement>(null);
  const [result, set] = useState<Reading | undefined>(() =>
    chat ? cachedReply(row) : undefined,
  );
  const [error, report] = useState("");
  const [busy, wait] = useState(false);
  const [watch, setWatch] = useState(true);
  const [paused, pause] = useState(false);
  const token = useRef(0);
  const [live] = useState(
    () => sentAt !== undefined && Date.now() - sentAt < 5000,
  );
  useEffect(() => {
    const card = element.current;
    if (
      !card ||
      !restore ||
      !watch ||
      !row.machine ||
      !row.target ||
      row.state !== "sent" ||
      !expectsReply(row) ||
      row.answer ||
      cachedReply(row)
    )
      return;
    let disposed = false;
    let visible = false;
    let queued = false;
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (!visible || queued || disposed) return;
      queued = true;
      historyQueue = historyQueue.then(async () => {
        if (disposed || !visible || document.hidden) {
          queued = false;
          return;
        }
        observer.disconnect();
        try {
          const reply = await remoteReply(row, t);
          if (disposed || !reply) return;
          rememberReply(row, reply);
          set(reply);
        } catch (e) {
          if (!disposed) report(getErrorMessage(e, t("remoteReplyFailed")));
        }
      });
    });
    observer.observe(card);
    return () => {
      disposed = true;
      observer.disconnect();
    };
  }, [row, restore, watch, t]);
  useEffect(() => {
    if (chat && cachedReply(row)?.closed) return;
    if (!latest || !row.target || !watch || row.answer || row.state !== "sent")
      return;
    const request = ++token.current;
    let disposed = false;
    let timer: number | undefined;
    let attempts = 0;
    let reading = false;
    const started = Date.now();
    const schedule = (delay: number) => {
      if (Date.now() - started >= 10 * 60_000 || document.hidden) {
        if (!document.hidden) pause(true);
        return;
      }
      timer = window.setTimeout(read, delay);
    };
    async function read() {
      if (disposed || token.current !== request || document.hidden || reading)
        return;
      reading = true;
      attempts++;
      try {
        const reading = await readOutput(row, t, !chat);
        const value = chat ? withSavedAnswer(row, reading) : reading;
        if (disposed || token.current !== request) return;
        const next = nextRead(value, attempts, expectsReply(row));
        if (value.structured && next === undefined)
          value.receivedAt =
            cachedReply(row)?.receivedAt ?? (live ? Date.now() : undefined);
        if (chat) rememberReply(row, value);
        set((prev) =>
          prev?.structured && !value.structured
            ? value.closed
              ? { ...prev, closed: true, status: value.status }
              : prev
            : value,
        );
        if (next !== undefined) schedule(next);
        else if (
          !value.closed &&
          !value.structured &&
          expectsReply(row) &&
          !cachedReply(row)
        )
          pause(true);
      } catch (e) {
        if (disposed || token.current !== request) return;
        const message = getErrorMessage(e, t("changed"));
        if (message === t("notReady") && attempts < 6) schedule(2000);
        else report(message);
      } finally {
        reading = false;
      }
    }
    const resume = () => {
      window.clearTimeout(timer);
      if (!document.hidden && !reading && token.current === request)
        schedule(0);
    };
    schedule(350);
    document.addEventListener("visibilitychange", resume);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [row, latest, watch, t, live, chat]);

  async function refresh() {
    token.current++;
    setWatch(false);
    pause(false);
    wait(true);
    report("");
    try {
      const value = {
        ...(await readOutput(row, t)),
        manual: true,
        receivedAt: cachedReply(row)?.receivedAt,
      };
      const next = chat ? withSavedAnswer(row, value) : value;
      if (chat) rememberReply(row, next);
      set(next);
    } catch (e) {
      report(getErrorMessage(e, t("changed")));
    } finally {
      wait(false);
    }
  }
  function collapse() {
    token.current++;
    setWatch(false);
    set(undefined);
  }
  return {
    element,
    result,
    error,
    report,
    busy,
    wait,
    refresh,
    collapse,
    watch,
    paused,
    live,
  };
}
