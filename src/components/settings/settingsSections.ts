const tabs = [
  "agents",
  "skills",
  "appearance",
  "backup",
  "network",
  "hosts",
  "permissions",
  "about",
  "logs",
] as const;

const featurePanels = {
  "terminal-toolbar": "terminalToolbar.title",
  herdr: "herdr.settings",
  preview: "preview.settings",
} as const;

type FeaturePanel = keyof typeof featurePanels;
export type SettingsTab = (typeof tabs)[number];
export type SettingsPanel = SettingsTab | FeaturePanel;
export type ConfigurableSettingsSection = Exclude<SettingsPanel, "logs">;

const extraPanels = Object.keys(featurePanels) as FeaturePanel[];
const allPanels = [...tabs, ...extraPanels];
type PanelAvailability = Partial<Record<SettingsPanel, unknown>>;

export function visibleSettingsTabs(panels: PanelAvailability) {
  return tabs.filter((tab) => panels[tab] !== undefined);
}

function isConfigurableSection(
  panel: SettingsPanel,
): panel is ConfigurableSettingsSection {
  return panel !== "logs";
}

const configurablePanels = allPanels.filter(isConfigurableSection);
export function configurableSettingsSections(panels: PanelAvailability) {
  return configurablePanels.filter((panel) => panels[panel] !== undefined);
}

export function settingsSectionLabel(section: ConfigurableSettingsSection) {
  return Object.hasOwn(featurePanels, section)
    ? featurePanels[section as FeaturePanel]
    : `settings.tabs.${section}`;
}

export function resolveSettingsTab(hash: string) {
  return tabs.find((tab) => hash === `#${tab}`) ?? "agents";
}

export function resolveConfigurableSettingsSection(hash: string) {
  return configurablePanels.find((panel) => hash === `#${panel}`);
}
