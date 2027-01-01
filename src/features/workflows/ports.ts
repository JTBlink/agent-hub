import type { Book, Inventory, Run, Snapshot } from "./engine";

export interface WorkflowPort {
  demo?: boolean;
  load: () => Promise<Snapshot>;
  save: (revision: number, data: Book) => Promise<number>;
  inventory: (
    remote?: string[],
  ) => Promise<Inventory & { warnings?: string[] }>;
  prepare: (
    run: Run,
    handoff?: string,
  ) => Promise<{ prompt?: string; send: (revision: number) => Promise<void> }>;
  evidence: (run: Run) => Promise<string>;
}
