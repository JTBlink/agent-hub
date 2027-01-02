import { useEffect, useState } from "react";
import { Folder, GitBranch, Server } from "lucide-react";
import { getHerdrInventory } from "@app/herdr";
import { displayHostname } from "../../lib/machineHostname";
import { useProjectWorktrees } from "../../hooks/useProjectWorktrees";
import {
  generalChat,
  validBinding,
  type Profile,
  type ProjectRef,
} from "./model";
import { useText } from "./text";

export function ChatEnvironment({
  project,
  recipients,
}: {
  project?: ProjectRef;
  recipients?: Profile[];
}) {
  const t = useText();
  const [hostname, setHostname] = useState("");
  const local = !recipients || recipients.some((p) => !p.machine);
  useEffect(() => {
    if (!local || hostname) return;
    let current = true;
    void getHerdrInventory()
      .then((inventory) => {
        if (
          current &&
          "local_hostname" in inventory &&
          typeof inventory.local_hostname === "string"
        )
          setHostname(displayHostname(inventory.local_hostname));
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [local, hostname]);
  const machines = [
    ...new Set(
      recipients
        ? recipients.map((p) => p.machine?.name ?? (hostname || t("local")))
        : [hostname || t("local")],
    ),
  ].join(" · ");
  // Never show the workbench checkout or a local branch for a remote target.
  const checkout =
    project &&
    project.id !== generalChat &&
    local &&
    (!recipients ||
      recipients.every((p) => !p.machine && validBinding(p, project)))
      ? project
      : undefined;
  const { worktrees, error } = useProjectWorktrees(checkout?.id);
  const tree =
    checkout && !error
      ? worktrees.find((w) => w.available && w.path === checkout.path)
      : undefined;
  const branch = tree?.branch ?? tree?.head?.slice(0, 8);
  const paths = !recipients
    ? project?.path
    : project
      ? [
          ...new Set(
            recipients
              .map((p) => validBinding(p, project)?.path)
              .filter(Boolean),
          ),
        ].join("\n")
      : "";
  return (
    <div className="at-environment">
      {machines && (
        <span title={machines}>
          <Server size={12} />
          <span>{machines}</span>
        </span>
      )}
      <span title={paths || project?.name || t("chooseProject")}>
        <Folder size={12} />
        <span>{project?.name ?? t("chooseProject")}</span>
      </span>
      {branch && (
        <span title={branch}>
          <GitBranch size={12} />
          <span>{branch}</span>
        </span>
      )}
    </div>
  );
}
