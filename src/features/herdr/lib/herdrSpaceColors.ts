import type { TFunction } from "i18next";
import type { CardSubmenuAction } from "../../../components/CardActionMenu";

/** The same six choices as Herdr's own app, in AgentHub's theme colors. */
export const herdrSpacePalette = {
  teal: "rgb(var(--palette-teal))",
  orange: "rgb(var(--palette-orange))",
  blue: "rgb(var(--palette-blue))",
  purple: "rgb(var(--palette-violet))",
  green: "rgb(var(--palette-green))",
  pink: "rgb(var(--palette-pink))",
} as const;

export type HerdrSpaceColor = keyof typeof herdrSpacePalette;

export const isHerdrSpaceColor = (value: unknown): value is HerdrSpaceColor =>
  typeof value === "string" && Object.hasOwn(herdrSpacePalette, value);

const colors = Object.keys(herdrSpacePalette).filter(isHerdrSpaceColor);

export function herdrSpaceColorAction(
  t: TFunction,
  current: HerdrSpaceColor | undefined,
  onSelect: (color?: HerdrSpaceColor) => void,
): Omit<CardSubmenuAction, "icon"> {
  return {
    key: "space_color",
    label: t("herdr.spaceColor"),
    submenu: [
      {
        key: "default",
        label: t("herdr.spaceColors.default"),
        checked: !current,
        onSelect: () => onSelect(undefined),
      },
      ...colors.map((color) => ({
        key: color,
        label: t(`herdr.spaceColors.${color}`),
        swatch: herdrSpacePalette[color],
        checked: current === color,
        onSelect: () => onSelect(color),
      })),
    ],
  };
}
