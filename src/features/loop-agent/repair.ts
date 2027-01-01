// This recipe knows about issue processing. The editor and runner only know steps.
import { blankStep, type Kind, type Plan } from "../workflows/engine";
import type { Text } from "../workflows/definitions";

export function repairPlan(t: Text): Plan {
  function step(kind: Kind, key: string) {
    return { ...blankStep(kind, t(key)), body: t(key + "Hint") };
  }
  const steps = [
    step("task", "scan"),
    step("condition", "decide"),
    step("agent", "repair"),
    step("task", "build"),
    step("agent", "review"),
    step("approval", "accept"),
    step("output", "archive"),
    step("output", "skip"),
  ];
  steps[1].otherwise = steps[7].id;
  steps[2].placement = "auto";
  steps[3].placement = "upstream";
  return { name: t("name"), machine: "local", steps };
}
