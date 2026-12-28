# 当前 CI/CD 配置

本文记录工作流与环境配置；版本选择、提交、候选、tag 和验收统一见 [版本发布流程](release-flow.md)。GitHub 负责构建与发布，需求、状态与版本归属保存在 Issues 和 Milestones。SDK 的维护流程见 [AgentHub SDK 发布规范](sdk-release.md)。

## 工作流

| Workflow               | 触发方式                                    | 结果                                               |
| ---------------------- | ------------------------------------------- | -------------------------------------------------- |
| `ci.yml`               | 推送到 `main`、面向 `main` 的 PR 或手动调用 | 格式、lint、测试与前端构建，不生成安装包           |
| `sdk-candidate.yml`    | 仅 `workflow_dispatch`                      | 验证并上传带校验文件的 SDK 源码候选包              |
| `sdk-release.yml`      | `sdk-v*` tag push                           | 校验候选并按依赖顺序发布 SDK 到 crates.io          |
| `build-installers.yml` | `workflow_dispatch` 或 `v*` tag push        | 默认构建候选，版本标签推送或显式发布时创建 Release |
| `deploy-pages.yml`     | `workflow_dispatch` 或 `v*` tag push        | 部署主页和文档站                                   |

PR 检查使用 GitHub 生成的合并提交。直接推送检查使用推送的提交。质量检查使用只读令牌。`issue-metadata.yml` 在 Issue、发布事件或手动调用时同步标签和里程碑，只授予 `contents: read` 与 `issues: write`；安装包 package job 发布成功后也直接同步里程碑，额外授予该 job `issues: write`。每日桌面发布由 `daily-release.yml` 升级补丁版本并在三平台验证通过后创建附注标签。

GitHub 不把 `workflow_dispatch` 产生的作业检查计入 PR 必需检查。仅限每日发布分支的手动 CI，独立的 `report-release-ci` 作业通过提交状态报告 `quality` 的实际成功或失败结果，附上运行链接。该作业不检出代码，仅允许写入状态。取消或跳过不会报告成功。主线仍要求检查通过并保持分支最新。

### 日常直接交付

1. 按[先合入本地再推送](git-workflow.md#先合入本地再推送)验证并快进合入本地 `main`。核对授权范围后，从本地 `main` 快进推送同一个 SHA，GitHub Actions 检查该 SHA。
2. 普通提交照常触发检查。交付获准 Issue 时，从 `node scripts/github/agent-delivery.mjs --issue <编号>` 读取已核对的规格摘要，在提交正文末尾写入 `AgentHub-Complete: #<编号> <specSha>`。交付脚本只读取正文最后一段，trailer 须与 `Co-Authored-By` 等其他 trailer 放在同一段，中间不留空行，否则 CI 通过后 Issue 不会关闭。关联而未交付的工作使用 `Refs #<编号>`。
3. 质量检查成功后，`Record direct delivery` 从同一推送核对明确标记、Issue 规格、`ready-for-agent` 和主线提交。成功时写回提交与 CI 链接，再关闭 Issue。CI 失败时 Issue 保持开放。直接交付用上述 trailer，避免 `Closes #<编号>` 在推送时提前关闭 Issue。

日常实施任务沿用本节，完成本地验证后直接交付。GitHub 规则仅为仓库所有者放行直接推送，主线完整性规则继续要求线性历史并禁止删除和强推。远端 CI 在推送后运行。

### PR 自动合入

- 外部贡献和需要讨论的改动可以走 PR。保留 PR CI，维护者评审并核对当前 PR 头和 GitHub Actions 结果。受保护的 PR 路径可继续启用 squash auto-merge。
- [主线 CI](../../../.github/workflows/ci.yml) 监听 PR 的 `edited` 事件。即使头 SHA 不变，编辑标题或正文也会重新触发检查，并取消同一 PR 正在运行的旧检查。尽量一次写齐验收记录。编辑后用 `gh pr checks <编号> --required` 重新定位当前检查，核对运行链接、来源头和结果。旧运行显示取消时，先确认是否已有接替运行，避免重复重跑。
- 运行 `gh pr merge <编号> --auto --squash --match-head-commit <已核对的PR头SHA>`。通过门禁后由 GitHub 合入。准备推送修复时，先关闭该 PR 的 auto-merge，再在评审核对新提交后重新启用。外部贡献者推送修复后，维护者复审并重新启用。若 `main` 前进而 GitHub 要求更新，常规 PR 使用 Update branch 并等待重新验证，自动化登记的 PR 按[并行推进与交接](git-workflow.md#并行推进与交接)更新。
- 用 `gh pr checks <编号> --required` 查看必过检查，用 `gh pr view <编号> --json state,mergeCommit,autoMergeRequest` 回验实际合入。发布与签名继续走独立的版本 tag 工作流。

[AgentHub PR 交付入口](../../../docs/plans/github-pr-automation.md#已实现的项目入口) 适用于启用了严格 PR 门禁的试跑流程。

交付回验后的工作树和分支处理见[合入后自动清理](git-workflow.md#合入后自动清理)。

### 安装包构建

- preflight 固定事件的 `github.sha`；质量检查、平台矩阵和汇总检出同一 SHA。tag preflight 检查该 SHA 的成功手动候选。
- concurrency 按事件和 SHA 隔离，`cancel-in-progress: false`；不同 SHA 可独立验证。
- Node.js 22、`npm ci`、Rust stable；各平台 core tests 在安装包编译前执行。Runner、架构与安装格式见 [平台支持](../../../docs/release/platform-support.md)。
- 构建统一经过 `scripts/app/build.mjs`：CI 用 `npm run app:build -- <Tauri 参数>`，本地用 `./agent-hub.sh build` 或 `agent-hub.bat build`，均在对应原生平台运行并准备 CLI sidecar。
- 平台 artifacts 保留 1 天。汇总执行 `release:assemble` / `release:verify`，生成扁平安装包、SHA256SUMS 和说明文件；当前不上传汇总 artifact。
- tag 运行在全部平台成功后发布附件；已有 Release 跳过发布，不覆盖附件。手动运行只提供平台 artifacts，不读取生产签名 Secrets。

### 主页与文档站

产物为 `_site/`，公开文档位于 `/agent-hub/docs/`。普通主页或文档变更不自动部署，可从 main 手动运行 `deploy-pages.yml`。

仓库 Settings → Pages → Build and deployment → Source 必须选择 **GitHub Actions**（`build_type: workflow`）。根 `index.html` 是桌面开发入口，不能从 main 根目录直接发布。`scripts/website/check-pages-config.mjs` 在部署前核对发布源，API 失败或 legacy 模式会阻止部署。

更新依赖锁文件后，使用 CI 对应的 npm 10 执行干净 `npm ci`。VitePress 的 DocSearch 可能需要独立的 React 18 peer 依赖，不用 `--legacy-peer-deps` 绕过一致性检查。

## 签名配置

默认生成未签名包。需要签名时设置仓库 Variable，并完整配置对应 Secrets：

| 平台    | Variable                      | 必需 Secrets                                                                                                               |
| ------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| macOS   | `ENABLE_APPLE_SIGNING=true`   | `APPLE_CERTIFICATE`、`APPLE_CERTIFICATE_PASSWORD`、`APPLE_SIGNING_IDENTITY`、`APPLE_ID`、`APPLE_PASSWORD`、`APPLE_TEAM_ID` |
| Windows | `ENABLE_WINDOWS_SIGNING=true` | `WINDOWS_CERTIFICATE`（Base64 PFX）、`WINDOWS_CERTIFICATE_PASSWORD`、`WINDOWS_SIGNING_TIMESTAMP_URL`                       |

只有版本标签推送或对版本标签显式指定 `publish=true` 时读取生产凭据；手动候选不读取。开关开启但凭据缺失时 preflight 失败。macOS 由 Tauri 公证并检查 stapler / spctl；Windows 使用 `signtool.exe` 签署 `.exe`。证书和密码只存入 Secrets，发布使用最小权限的 GITHUB_TOKEN。

工作流权限、缓存与资源维护规则见 [Actions 规范](actions.md)，运行失败的诊断见 [故障处理](actions-troubleshooting.md)。
