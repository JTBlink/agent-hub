import type { TFunction } from "i18next";
import type { CardSubmenuAction } from "../../../components/CardActionMenu";

/** Herdr's own space palette, so both apps offer the same choices. */
export const herdrSpacePalette = {
  teal: "#22a99a",
  orange: "#e3814f",
  blue: "#5b8def",
  purple: "#8b7cf6",
  green: "#3fae6a",
  pink: "#d9649a",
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
