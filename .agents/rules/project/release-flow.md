# 版本发布流程

先按 [发布与产物验收通用规则](../release.md)确认范围、候选和证据。
用户要求正式发布时，Agent 连续完成以下六步。仅要求准备、候选构建或文档整理时，做到授权范围为止。命令中的 `<remote>`、`<repo>`、`<version>` 和 `<release-sha>` 使用本次实际值。

## 云端每日检查

`daily-release.yml` 每天北京时间 08:00 从 `main` 检查桌面版，也可在 Actions 的 Daily desktop release 手动运行。仓库须允许 Actions 创建 PR。不要同时开启本机每日发布任务。并行交付见[主线推送检查](git-workflow.md#主线推送检查)。

- 主线与最近正式版相同则跳过。存在新提交时递增补丁版本，把 Unreleased 移入当天的版本章节，留空时采用去重的提交标题。SDK 版本保持不变。
- 云端从固定提交生成版本 PR，在来源分支显式运行 CI，通过后按仓库规则 squash 合入。已合入但未打标签时沿用准备好的版本。主线前进或检查失败时停止，核实原因后重新运行。
- 内置令牌推送标签不会触发后续 push 工作流。云端在合入提交运行候选、核对完整门禁并推送附注标签，然后显式对该标签运行安装包工作流并设置 `publish=true`。下载并验证公开附件和发布正文后触发官网部署。已有标签但缺少正式版时复查原候选，不移动标签。仅官网失败时对原标签单独重跑部署。
- 运行摘要记录相关链接。手工发布仍按下文执行，同一版本已有云端运行时先核对进度，不重复创建。

## 1. 选择版本

确认发布仓库、远端和发布范围。新发布未指定版本时运行：

```bash
node scripts/release/select-release-version.mjs --remote <remote>
```

- 默认升级 patch；VERSION 已高于远端最新稳定版且未被 tag 占用时，沿用 VERSION；没有稳定版 tag 时使用当前稳定版 VERSION。
- 指定版本优先；明确要求 minor / major 时使用 `--bump minor` / `--bump major`。当前 VERSION 为预发布版本时需明确目标版本。
- 继续或修复发布时，沿用 tracker 中的版本。失败 tag 也占用版本；远端查询失败立即停止。

把目标版本、选版依据和发布范围写入对应 GitHub Issue 并关联目标里程碑。后续失败不重新升级版本。

## 2. 准备并提交发布内容

1. 读取远端 main，并从该提交准备发布 PR。仅纳入本次发布范围内的改动，沿用已经通过验证的来源提交。
2. 需要更新版本时执行 `npm run version:set -- <version>`；已一致时执行 `npm run version:check -- v<version>`。根目录 VERSION 是唯一版本来源。
3. 自动核对上一个正式发布 tag 到本次提交的实际 diff、Unreleased 和任务结果，补齐 CHANGELOG 的目标版本章节，合并重复条目并保留 Unreleased。基线 tag 必须已发布且是本次提交的祖先；首次发布按全部发布内容整理。
4. 发布期间纳入的修复更新同一版本章节；未纳入本次源码的变化留在 Unreleased。说明与源码一起提交；任何新增提交都需要重新固定 SHA、验证候选。
5. 检查本次改动与需求是否一致；文档检查结构、引用和隐私，执行 `git diff --check`。workflow 改动运行 `npm test -- scripts/checks/workflow-contract.test.mjs`，发布脚本改动运行对应测试；完整前端 / Rust 检查由第 3 步候选执行。
6. 用中文 Conventional Commits 标题提交，正文写明 Issue 编号或链接、变更与验证结果；不提交个人信息、凭据或本机绝对路径。通过 [PR 自动合入](ci-cd.md#pr-自动合入) 交付，读回 GitHub 的合入结果并将实际合入 SHA 固定为发布 SHA。

发布准备 PR 合入后，按[合入后自动清理](git-workflow.md#合入后自动清理)处理来源分支和临时开发检出。固定发布检出留给候选验证和公开验收。

## 3. 验证同一 SHA 的候选

发布验证 worktree 固定为仓库同级的 `agent-hub-release`，候选验证、tag 操作和附件验收共用这一目录，不再使用随机临时 worktree。路径从仓库根目录解析，不依赖当前 shell 所在目录；在 tracker 中用相对路径记录位置和固定 SHA。

从主仓库解析固定路径：

```bash
release_checkout="$(dirname "$(git rev-parse --show-toplevel)")/agent-hub-release"
```

先检查 `git worktree list --porcelain`、目录归属、工作区状态和进程占用。目录不存在且无遗留注册时创建：

```bash
git worktree add --detach "$release_checkout" <release-sha>
```

已存在时，仅复用属于当前仓库、无未提交或未跟踪内容且无人使用的 detached worktree；SHA 相同则直接使用，SHA 不同则在核实发布范围后执行 `git -C "$release_checkout" checkout --detach <release-sha>`。被忽略的构建产物也需核实，避免污染新 SHA 的验证。目录归属不符、有待保留内容或正在使用时保留现场并说明占用，不覆盖目录、不另建随机 worktree。旧随机目录仍在验收时先完成该任务，再安全清理，后续发布使用固定目录。

在隔离检出中核实所有源码已提交，避免本机未跟踪或被忽略的文件影响验证；从主仓库查询同 SHA 的候选：

```bash
gh run list --repo <repo> --workflow build-installers.yml --event workflow_dispatch --commit <release-sha> --json databaseId,headSha,status,conclusion,url
```

已有成功候选就复用；进行中就跟踪。没有可用候选时，确认远端 main 仍指向发布 SHA，再触发：

```bash
gh workflow run build-installers.yml --repo <repo> --ref main
```

记录 run ID，核对实际构建 SHA，等待质量检查、三平台 core tests、安装启动 smoke 和汇总校验全部成功。在上述干净检出目录执行后续发布验证、tag 操作与附件校验：

```bash
npm --prefix "$release_checkout" run release:ready -- v<version>
```

该命令检查版本、干净检出和同 SHA 的完整候选记录；不检查 tag 冲突、Release 附件或 artifact 保留期。已有候选质量检查可复用，无需另跑重复 CI。候选 artifacts 过期不抹去成功记录，正式 tag 会重新构建安装包。

main 在等待期间前进时，已有候选仍只证明原 SHA。原 SHA 没有可用候选时，先核实新增提交的发布范围，再重新固定并验证新 SHA；不能静默换用最新运行。

### 发布检出清理规则

桌面发布开始时重试延期清理。公开成品验收通过后，发布执行者在报告完成前自动从主仓库运行带验收标签的命令，无需再次确认。运行发布检出内的命令时使用 `git -C`、`npm --prefix` 或子 shell，使命令结束后终端回到主工作区。

```bash
# 发布前重试上次延期的清理
npm run release:cleanup-worktree
# 公开成品验收通过后登记 tag 并清理
npm run release:cleanup-worktree -- --accepted-tag v<version>
```

命令仅处理本仓库固定的桌面发布检出 `../agent-hub-release`。验收回执保存在该 worktree 的 Git 管理目录，并绑定标签及提交。通过 `lsof` 核对当前用户进程的工作目录和打开文件，通过 Git 核对检出的提交、锁和文件状态。正在使用、无法检查或含本地文件时保留，有回执时可在提交后或下次发布前自动重试。锁定等原因导致回执未写入时，解除阻塞并复核原验收记录后，带原 `--accepted-tag` 重试。命令使用常规 `git worktree remove`，回验 Git 登记和磁盘路径。带 `--accepted-tag` 时，退出码 0 表示两处均已移除或原本不存在，2 表示保留检出，其他非零值表示检查或操作失败。未清理时报告「已发布，清理待办」、路径和原因，按[临时 Worktree 清理](git-workflow.md#临时-worktree-清理)跟进。SDK 和项目开发 worktree 由其所属任务管理。

用户明确要求在公开验收前移除发布检出时，先在交付记录中保留候选 SHA 和发布进度，确认该提交已进入远端主线、没有发布步骤依赖该目录，再按[临时 Worktree 清理](git-workflow.md#临时-worktree-清理)核对占用、文件和锁，从主检出执行普通移除并回验。此操作不登记验收回执，不传 `--accepted-tag`。续发时按记录的 SHA 重建固定的 detached 检出，继续未完成的验收。

## 4. 创建并推送 tag

在创建与推送前检查本地 tag、远端 tag 和对应 Release：

- 均不存在：在已验证 SHA 创建 annotated tag。
- 本地 tag 指向发布 SHA、远端不存在：复用并推送。
- 远端 tag 已指向发布 SHA，且本地不存在或 tag 对象一致：直接跟踪对应发布。
- SHA 或 tag 对象冲突、远端查询失败：停止，不覆盖。

本地目标用 `git rev-parse "refs/tags/<tag>^{commit}"` 检查；远端用 `git ls-remote --tags <remote> "refs/tags/<tag>" "refs/tags/<tag>^{}"`，优先采用解引用 SHA。

检查通过后，在干净发布检出中逐条执行；任一步失败即停止，已有正确 tag 跳过创建：

```bash
npm run version:check -- v<version>
npm run release:ready -- v<version>
git tag -a v<version> <release-sha> -m "发布 v<version>"
git push <remote> refs/tags/v<version>:refs/tags/v<version>
```

只推送本次 tag，不使用 `--tags` 或强推，不移动已发布 tag。

## 5. 跟踪正式构建与官网

按 workflow、push 事件和发布 SHA 找到正式运行，记录 run ID 并跟踪到结束：

```bash
gh run list --repo <repo> --workflow build-installers.yml --event push --commit <release-sha> --json databaseId,headSha,status,conclusion,url
gh run list --repo <repo> --workflow deploy-pages.yml --event push --commit <release-sha> --json databaseId,headSha,status,conclusion,url
```

安装包矩阵见 [平台支持](../../../docs/release/platform-support.md)。三平台全部成功后才创建 Release；手动候选不会创建 Release。官网由独立工作流部署，单独核验线上主页、文档与资源。

候选不读取生产签名 Secrets；正式包的签名开关与凭据见 [CI/CD 配置](ci-cd.md#签名配置)。开关关闭时如实报告未签名；开启时必须通过签名与公证检查。

## 6. 下载并验收

下载本次 Release 的全部附件到自己创建的临时目录，在发布 SHA 的隔离检出中校验：

```bash
gh release download v<version> --repo <repo> --dir <temporary-download>
npm run release:verify -- <temporary-download>
```

- 确认四种安装格式、SHA256SUMS、CHANGELOG、PLATFORM_SUPPORT、RELEASE_NOTES 完整；Release 正文与下载的版本说明对应发布源码。
- 在各平台干净用户环境验证首次启动、技能库、工作空间、设置、主题、品牌图标与卸载；确认 CLI 版本和架构、本地数据路径。涉及备份改动且有测试远端时验证备份、恢复与冲突。未完成的原生验收如实列出。
- 回写 tracker：版本、tag、解引用 SHA、候选与正式 run、Release 链接、附件校验、签名及官网结果。
- 验收通过后，删除本次临时下载和解包目录，再按[发布检出清理规则](#发布检出清理规则)移除闲置的发布检出。失败时记录进度，续发按[候选验证步骤](#3-验证同一-sha-的候选)复用或重建固定检出。
- 发布收尾时在主仓库运行 `npm run app:prune -- --latest-release-only`，有独立产品目录时加 `--product <product>`。清理本次发布工作目录内的历史候选包和重复副本。每个产品的本地正式安装包只保留最高的一个版本，该版本的架构、格式及配套签名继续保留。命令自动等待并行编译并补跑。等待超时后待空闲再重试，清理后用相同参数加 `--dry-run` 核对结果。GitHub Release 附件继续保留。保留口径见[构建产物保留规范](development.md#构建产物保留规范)。

正式安装包工作流成功、Release 存在且附件校验通过，才可报告发布完成；只有 tag 或候选 artifacts 不算完成。

## 失败时怎么继续

- 同 SHA 的临时故障：按 [Actions 故障处理](actions-troubleshooting.md) 重跑失败任务；相同原因再次出现就修复，不盲目重试。汇总依赖的 artifacts 过期时重建完整矩阵。
- 修复产生新 SHA：回到第 2 步，更新同一版本说明并验证新候选。已占用的 tag 不自动移动；已发布版本的源码修复使用新版本。
- 用户指定版本与既有 tag 冲突：先完成修复与候选并报告差异。只有用户明确授权，且再次确认无对应 Release、保存旧 tag 对象与 SHA 后，才可重建未发布的失败 tag。不能擅自升级绕过约束。
- Release 已存在：当前 workflow 不覆盖附件，先校验现有产物；缺失或损坏按用户授权范围处理，不删除重建 Release。
