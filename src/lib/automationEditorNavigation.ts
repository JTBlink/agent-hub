import type { AutomationDraft, AutomationTask } from "./tauri";
import { createEditorResume } from "./editorResume";

export interface AutomationEditorResume {
  draft: AutomationDraft;
  task?: AutomationTask;
  restoreBackup: boolean;
  inactivePrompt: string;
}

export const {
  remember: rememberAutomationEditor,
  read: automationEditorResume,
  forget: forgetAutomationEditor,
} = createEditorResume<AutomationEditorResume>("automationEditorResume");
