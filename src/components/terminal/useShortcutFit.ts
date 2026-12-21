import { useLayoutEffect, useRef, useState } from "react";

/** Measure the real buttons including their spacing. Overflowed items stay measurable but inert. */
export function useShortcutFit(entries: readonly { id: string }[]) {
  const strip = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(Infinity);
  const order = JSON.stringify(entries.map(({ id }) => id));
  useLayoutEffect(() => {
    const row = strip.current;
    const menu = more.current;
    if (!row || !menu || typeof ResizeObserver === "undefined") return;
    const buttons = [...row.children].filter((item) => item !== menu);
    const measure = () => {
      const width = row.getBoundingClientRect().width;
      if (!width) return;
      const available = width - menu.getBoundingClientRect().width;
      let used = 0;
      let fit = 0;
      for (const button of buttons) {
        used += button.getBoundingClientRect().width;
        if (used <= available) fit++;
        if (used > width) break;
      }
      setCount(used <= width ? buttons.length : fit);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    observer.observe(menu);
    buttons.forEach((button) => observer.observe(button));
    return () => observer.disconnect();
  }, [order]);
  return { strip, more, count };
}
