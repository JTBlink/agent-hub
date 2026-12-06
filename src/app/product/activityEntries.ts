import { featureModules } from "@app/features";
import { workbenchModules } from "./workbench";

export function activityEntry(id: string) {
  const feature = featureModules.find((module) => module.id === id);
  if (feature) {
    return {
      id,
      label: feature.sidebar.labelKey,
      icon: feature.sidebar.icon,
      panel: feature.sidebar.id,
    };
  }
  if (!Object.hasOwn(workbenchModules, id)) return;
  const module = workbenchModules[id as keyof typeof workbenchModules];
  if (!("label" in module)) return;
  return {
    id,
    label: module.label,
    icon: module.icon,
    path: "path" in module ? module.path : undefined,
    panel: id,
  };
}
