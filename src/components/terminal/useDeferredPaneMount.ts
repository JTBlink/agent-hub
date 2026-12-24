import { useEffect, useState } from "react";

const waiting: Array<() => void> = [];
let timer: ReturnType<typeof setTimeout> | undefined;

function admitNext() {
  timer = undefined;
  waiting.shift()?.();
  if (waiting.length) timer = setTimeout(admitNext, 0);
}

/**
 * Opening a terminal emulator blocks the UI thread, so a checkout with many
 * tabs would hold back the one on screen. An urgent tab mounts at once; the
 * others follow one at a time and stay mounted afterwards.
 */
export function useDeferredPaneMount(urgent: boolean) {
  const [admitted, setAdmitted] = useState(urgent);
  useEffect(() => {
    if (admitted) return;
    const admit = () => setAdmitted(true);
    if (urgent) {
      admit();
      return;
    }
    waiting.push(admit);
    timer ??= setTimeout(admitNext, 0);
    return () => {
      const index = waiting.indexOf(admit);
      if (index >= 0) waiting.splice(index, 1);
    };
  }, [admitted, urgent]);
  return admitted || urgent;
}
