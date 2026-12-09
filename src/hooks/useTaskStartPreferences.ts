import { useState } from "react";
import {
  readTaskStartPreferences,
  saveTaskStartPreferences,
  defaultTaskStartPreferences,
  type TaskStartPreferences,
} from "../lib/taskStartPreferences";

/** Save launch options before the user can switch to another task in this project. */
export function useTaskStartPreferences(projectId: string) {
  const [preferences, setPreferences] = useState(() =>
    readTaskStartPreferences(projectId),
  );
  const [saveFailed, setSaveFailed] = useState(false);
  const save = (next: TaskStartPreferences) => {
    const saved = saveTaskStartPreferences(projectId, next);
    setSaveFailed(!saved);
    return saved;
  };
  const update = (next: TaskStartPreferences) => {
    setPreferences(next);
    save(next);
  };
  return {
    preferences,
    saveFailed,
    update: (patch: Partial<TaskStartPreferences>) =>
      update({ ...preferences, ...patch }),
    reset: (preserveTemplates: boolean) =>
      update(
        preserveTemplates
          ? {
              ...defaultTaskStartPreferences,
              promptTemplate: preferences.promptTemplate,
              refinementPromptTemplate: preferences.refinementPromptTemplate,
            }
          : { ...defaultTaskStartPreferences },
      ),
    flush: () => save(preferences),
  };
}
