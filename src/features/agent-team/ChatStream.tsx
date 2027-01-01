import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown } from "lucide-react";
import { useText } from "./text";

export function ChatStream({
  children,
  active,
  thread,
  count,
}: {
  children: ReactNode;
  active: boolean;
  thread: string;
  count: number;
}) {
  const t = useText();
  const stream = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const current = useRef(thread);
  const [away, setAway] = useState(false);
  function jump() {
    const el = stream.current;
    if (el) el.scrollTop = el.scrollHeight;
    following.current = true;
    setAway(false);
  }
  useLayoutEffect(() => {
    if (!active) return;
    const el = stream.current!;
    const watcher = new ResizeObserver(() => {
      if (following.current || el.scrollHeight <= el.clientHeight) jump();
    });
    watcher.observe(el);
    watcher.observe(content.current!);
    return () => watcher.disconnect();
  }, [active]);
  useLayoutEffect(() => {
    if (!active) return;
    if (current.current === thread && !following.current) return;
    current.current = thread;
    const frame = requestAnimationFrame(jump);
    return () => cancelAnimationFrame(frame);
  }, [active, thread, count]);
  return (
    <div className="at-stream">
      <div
        ref={stream}
        className="at-scroll"
        onScroll={(e) => {
          if (!active) return;
          const el = e.currentTarget;
          following.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 40;
          setAway(!following.current);
        }}
      >
        <div className="at-body" ref={content}>
          {children}
        </div>
      </div>
      {away && (
        <button className="at-jump" title={t("jumpLatest")} onClick={jump}>
          <ArrowDown size={17} />
        </button>
      )}
    </div>
  );
}
