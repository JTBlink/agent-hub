import { TerminalSquare } from "lucide-react";
import type { FeatureModule } from "../../app/features/types";
import { SidebarHerdr } from "./components/LazySidebarHerdr";

export const herdrModule: FeatureModule = {
  id: "herdr",
  sidebar: {
    kind: "panel",
    id: "herdr",
    labelKey: "herdr.title",
    icon: TerminalSquare,
    component: SidebarHerdr,
    workspace: true,
  },
};
