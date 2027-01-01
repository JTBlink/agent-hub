import standard from "../../../products/standard.json";
import { modules } from "../../../products/workbench.json";
import { canConfigureSidebarEntry } from "../../../src/app/product/sidebarPreferences";
import zh from "../../../src/i18n/zh.json";

export type Overrides = Partial<Record<string, "on" | "off">>;

interface Entry {
  id: string;
  name: string;
  icon: string;
  defaultOn: boolean;
  description: string;
}

const descriptions: Readonly<Record<string, string>> =
  zh.featureSettings.entries;

function moduleLabel(key: string): string {
  const [section, name] = key.split(".");
  if (!name) return key;
  const labels = zh[section as keyof typeof zh] as Record<string, string>;
  return labels[name];
}

function fromModule(id: string): Entry {
  const module = modules[id as keyof typeof modules];
  return {
    id,
    name: "label" in module ? moduleLabel(module.label) : "Herdr",
    icon: "icon" in module ? module.icon : "terminal",
    defaultOn: true,
    description: descriptions[id] ?? "",
  };
}

export const primaryEntries = standard.sidebar.primary.map(fromModule);
export const bottomEntries = standard.sidebar.bottom.map(fromModule);
export const flags = [...primaryEntries, ...bottomEntries].filter((entry) =>
  canConfigureSidebarEntry(entry.id),
);
export type Flag = (typeof flags)[number];

export function isEnabled(entry: Entry, overrides: Overrides) {
  const override = overrides[entry.id];
  return override !== undefined ? override === "on" : entry.defaultOn;
}
