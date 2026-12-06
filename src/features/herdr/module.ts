import { TerminalSquare } from "lucide-react";
import { createElement, lazy, Suspense } from "react";
import type { FeatureModule } from "../../app/features/types";
import { SidebarHerdr } from "./components/LazySidebarHerdr";

const RemoteWorkspace = lazy(async () => ({
  default: (await import("./remote/RemoteWorkspaceRoute")).RemoteWorkspaceRoute,
}));

const Settings = lazy(async () => ({
  default: (await import("./components/HerdrSettingsPanel"))
    .HerdrFeatureSettings,
}));

export const herdrModule: FeatureModule = {
  id: "herdr",
  settings: Settings,
  routes: [
    {
      path: "/herdr/remote/:session/:machineId",
      element: createElement(
        Suspense,
        { fallback: null },
        createElement(RemoteWorkspace),
      ),
    },
  ],
  sidebar: {
    kind: "panel",
    id: "herdr",
    labelKey: "herdr.title",
    icon: TerminalSquare,
    component: SidebarHerdr,
    workspace: true,
  },
};
