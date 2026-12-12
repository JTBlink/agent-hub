import { ChartNoAxesCombined, FolderGit2, TriangleAlert } from "lucide-react";
import { SingleChoiceGroup } from "../../../src/components/SingleChoiceGroup";

import type { Platform } from "./demo";

export type SidebarView = "overview" | "repositories" | "issues";

export function ContributionSidebar({
  platform,
  view,
  changeView,
  discovered,
}: {
  platform: Platform;
  view: SidebarView;
  changeView: (view: SidebarView) => void;
  discovered?: number;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3">
      <SingleChoiceGroup
        label="代码贡献视图"
        vertical
        value={view}
        onChange={changeView}
        options={[
          {
            value: "overview",
            label: "贡献概览",
            icon: <ChartNoAxesCombined size={16} />,
          },
          {
            value: "repositories",
            label: "仓库清单",
            icon: <FolderGit2 size={16} />,
          },
          {
            value: "issues",
            label: "同步问题",
            icon: <TriangleAlert size={16} />,
          },
        ]}
      />
      <div className="app-sidebar-footer">
        <strong className="block text-xs font-medium text-secondary">
          {platform} 授权远端仓库
        </strong>
        <span>
          {discovered === undefined
            ? "按代码平台账号权限自动发现"
            : `已发现 ${discovered} 个仓库 · 自动更新`}
        </span>
      </div>
    </div>
  );
}
