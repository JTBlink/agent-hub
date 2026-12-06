const tabs = [
  "agents",
  "skills",
  "appearance",
  "features",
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
export type ConfigurableSettingsSection = Exclude<
  SettingsPanel,
  "features" | "logs"
>;

const extraPanels = Object.keys(featurePanels) as FeaturePanel[];
const allPanels = [...tabs, ...extraPanels];
type PanelAvailability = Partial<Record<SettingsPanel, unknown>>;

export function visibleSettingsTabs(panels: PanelAvailability) {
  return tabs.filter((tab) => panels[tab] !== undefined);
}

export function visibleSettingsPanels(panels: PanelAvailability) {
  return allPanels.filter((panel) => panels[panel] !== undefined);
}

function isConfigurableSection(
  panel: SettingsPanel,
): panel is ConfigurableSettingsSection {
  return panel !== "features" && panel !== "logs";
}

export function configurableSettingsSections(panels: PanelAvailability) {
  return visibleSettingsPanels(panels).filter(isConfigurableSection);
}

export function settingsSectionLabel(section: ConfigurableSettingsSection) {
  return Object.hasOwn(featurePanels, section)
    ? featurePanels[section as FeaturePanel]
    : `settings.tabs.${section}`;
}

export function resolveSettingsSection(hash: string) {
  const detail = allPanels
    .filter(isConfigurableSection)
    .find((panel) => hash === `#features/${panel}`);
  const tab = detail
    ? "features"
    : (tabs.find((item) => hash === `#${item}`) ?? "agents");
  return { tab, detail };
}
