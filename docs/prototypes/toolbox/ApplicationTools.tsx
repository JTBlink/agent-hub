import { Boxes, HardDrive, Plug } from "lucide-react";
import zh from "../../../src/i18n/zh.json";
import { volumePath } from "../../../src/features/toolbox/routes";
import { modules } from "../../../products/workbench.json";

// Standalone previews use file links instead of the desktop router.
export function ApplicationTools() {
  return (
    <nav
      aria-label={zh.toolbox.tools}
      className="flex shrink-0 flex-col gap-1 border-b border-border-subtle p-2"
    >
      <a
        className="workbench-tool-link"
        href={`../toolbox/index.html#${volumePath}`}
      >
        <HardDrive size={16} />
        {zh.toolbox.volumes}
      </a>
      <a
        className="workbench-tool-link"
        href={`../toolbox/index.html#${modules.ports.path}`}
      >
        <Plug size={16} />
        {zh.ports.title}
      </a>
      <span className="workbench-tool-link" aria-current="page">
        <Boxes size={16} />
        {zh.applications.title}
      </span>
    </nav>
  );
}
