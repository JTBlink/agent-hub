import { finished, type Book, type Run } from "./engine";

const bytes = (data: unknown) =>
  new TextEncoder().encode(JSON.stringify(data)).length;

// Keep space for evidence and the next claim even when a large draft is saved.
// Evict only completed history and rehearsals, never pending claims or approval
// checkpoints of real runs.
export function fitBook(data: Book, limit = 8 * 1024 * 1024): Book {
  const runs = [...data.runs];
  let size = bytes(data) + 4096;
  for (const r of runs) {
    if (finished(r) || !r.live) continue;
    const index = r.plan.steps.findIndex((s) => s.id === r.node);
    for (const s of r.plan.steps.slice(Math.max(0, index))) {
      size +=
        12 * 1024 +
        Math.max(0, ...s.targets.map(bytes)) +
        (s.kind === "output" ? bytes(s.body) : 0);
    }
    size += 16 * 1024;
  }
  // Oldest first, and rehearsals before the receipts of real runs.
  for (const disposable of [(r: Run) => !r.live, finished]) {
    for (let i = runs.length - 1; i > 0 && size > limit; i--) {
      if (!disposable(runs[i])) continue;
      size -= bytes(runs[i]) + 1;
      runs.splice(i, 1);
    }
  }
  if (size > limit) throw Error("WORKFLOW_LIMIT");
  return { ...data, runs };
}
