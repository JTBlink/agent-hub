import { Menu } from "@tauri-apps/api/menu";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import type { TFunction } from "i18next";
import type { MouseEvent } from "react";
import { toast } from "sonner";
import { getErrorMessage } from "./error";

export async function showProjectPathMenu(
  event: MouseEvent,
  path: string,
  t: TFunction,
) {
  if (!path) return;
  event.preventDefault();
  event.stopPropagation();
  const report = (error: unknown) =>
    toast.error(getErrorMessage(error, t("common.error")));
  try {
    const menu = await Menu.new({
      items: [
        {
          id: "copy-project-path",
          text: t("common.copyPath"),
          action: () => {
            void writeText(path).then(
              () => toast.success(t("common.pathCopied")),
              report,
            );
          },
        },
      ],
    });
    try {
      await menu.popup();
    } finally {
      await menu.close();
    }
  } catch (error) {
    report(error);
  }
}
