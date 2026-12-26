const tabs = [
  "agents",
  "skills",
  "appearance",
  "shortcuts",
  "backup",
  "network",
  "hosts",
  "permissions",
  "about",
  "logs",
] as const;

export type SettingsTab = (typeof tabs)[number];

export function visibleSettingsTabs(
  panels: Partial<Record<SettingsTab, unknown>>,
) {
  return tabs.filter((tab) => panels[tab] !== undefined);
}

export function resolveSettingsTab(hash: string) {
  return tabs.find((tab) => hash === `#${tab}`) ?? "agents";
}
