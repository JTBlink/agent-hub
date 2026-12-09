import type { RepositoryTask } from "./taskBrowserApi";

export type ReviewAction = "review" | "repair" | "ci" | "merge";

export function reviewActions(task: RepositoryTask): ReviewAction[] {
  if (task.kind !== "review") return [];
  return task.state === "open" || task.state === "opened"
    ? ["review", "repair", "ci", "merge"]
    : ["review", "ci"];
}

/** The row's explicit CI action has its own launch mode for open reviews. */
export function reviewLaunchSelection(
  task: RepositoryTask,
  initial: ReviewAction | undefined,
  selected: ReviewAction | undefined,
) {
  const actions = reviewActions(task);
  const canAutomate = actions.includes("merge");
  const standaloneCi = canAutomate && initial === "ci";
  const options: ReviewAction[] = standaloneCi
    ? ["ci"]
    : canAutomate
      ? actions.filter((action) => action !== "ci")
      : actions;
  const requested = selected ?? initial;
  const defaultAction = canAutomate && !standaloneCi ? "merge" : options[0];
  const action =
    requested && options.includes(requested) ? requested : defaultAction;
  return { action, options, standaloneCi };
}
