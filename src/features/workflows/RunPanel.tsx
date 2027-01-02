import {
  advance,
  hasPendingRun,
  record,
  retryFailed,
  type Book,
  type Inventory,
  type Run,
  type Snapshot,
} from "./engine";
import type { WorkflowPort } from "./ports";
import { RunView } from "./RunView";

interface Props {
  run: Run;
  snapshot: Snapshot;
  inventory: Inventory;
  port: WorkflowPort;
  busy: boolean;
  message: string;
  visit?: (path: string) => void;
  back: () => void;
  open: (run: Run) => Promise<void>;
  save: (book: Book) => Promise<void>;
  perform: (task: () => Promise<void>) => Promise<void>;
  refresh: (machines: string[]) => Promise<Inventory>;
  reload: (snapshot: Snapshot) => void;
}

export function RunPanel({
  run,
  snapshot,
  inventory,
  port,
  busy,
  message,
  visit,
  back,
  open,
  save,
  perform,
  refresh,
  reload,
}: Props) {
  const { data, revision } = snapshot;
  const runs = data.runs;
  const previousAttempt = runs.some((r) => r.recovery?.source === run.id);
  const machines =
    run.plan.steps
      .find((s) => s.id === run.node)
      ?.targets.filter((b) => "task" in b)
      .map((b) => b.machine) ?? [];
  return (
    <RunView
      key={run.id + run.request + run.status + run.events.length}
      run={run}
      port={port}
      busy={busy}
      message={message}
      visit={visit}
      back={back}
      retry={
        run.live && run.status === "failed" && !previousAttempt
          ? () =>
              void perform(async () => {
                const updated = await refresh(machines);
                await open(retryFailed(run, updated, runs));
              })
          : undefined
      }
      retryBlocked={hasPendingRun(runs, run.flowId)}
      commit={(choice, note) =>
        void perform(async () => {
          const targets =
            choice === "refresh" ? await refresh(machines) : inventory;
          await save(record(data, advance(run, choice, note, targets, runs)));
        })
      }
      send={(prepared) =>
        void perform(async () => {
          try {
            await prepared.send(revision);
          } finally {
            reload(await port.load());
          }
        })
      }
    />
  );
}
