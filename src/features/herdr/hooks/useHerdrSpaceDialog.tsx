import { useState, type ComponentProps } from "react";
import {
  HerdrSpaceDialog,
  type HerdrSpaceDialogRequest,
} from "../components/HerdrSpaceDialog";
import type { HerdrWorkspace } from "../lib/herdrControlApi";

/** One dialog for creating, renaming and closing local spaces. */
export function useHerdrSpaceDialog(
  options: Pick<ComponentProps<typeof HerdrSpaceDialog>, "disabled" | "submit">,
) {
  const [request, open] = useState<HerdrSpaceDialogRequest | null>(null);
  return {
    open,
    manage: (action: "rename" | "close", space: HerdrWorkspace) =>
      open({ action, workspaceId: space.workspace_id, label: space.label }),
    view: request && (
      <HerdrSpaceDialog
        request={request}
        onClose={() => open(null)}
        {...options}
      />
    ),
  };
}
