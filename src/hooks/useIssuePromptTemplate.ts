import { useState, useSyncExternalStore } from "react";
import type { IssueLaunchMode } from "../lib/taskPrompt";
import {
  readIssuePromptTemplate,
  saveIssuePromptTemplate,
  subscribeIssuePromptTemplates,
} from "../lib/taskStartPreferences";

export function useIssuePromptTemplate(mode: IssueLaunchMode) {
  const savedTemplate = useSyncExternalStore(
    subscribeIssuePromptTemplates,
    () => readIssuePromptTemplate(mode),
  );
  const [unsaved, setUnsaved] = useState<
    Partial<Record<IssueLaunchMode, string | null>>
  >({});
  const draft = unsaved[mode];

  return {
    template: draft === undefined ? savedTemplate : draft,
    saveFailed: draft !== undefined,
    update(template: string | null) {
      const saved = saveIssuePromptTemplate(mode, template);
      setUnsaved((previous) => ({
        ...previous,
        [mode]: saved ? undefined : template,
      }));
    },
  };
}
