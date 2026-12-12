# AgentHub 需求到合入的自动化方案

日常开发执行[日常直接交付](../../.agents/rules/project/ci-cd.md#日常直接交付)：本地验证、快进推送 `main`、CI 通过后回写 Issue。本文记录 PR 链路试跑，可用于外部贡献或明确需要 PR 评审的交付。

建议让维护者一次授权明确的需求范围和验收条件。常规任务随后自动领取、实现、创建草稿 PR、独立审查、修复、验证、合入并关闭 Issue。只有规格变更、验收证据不足或规则明确要求人工的任务才回到维护者。GitHub Issue 保存规格和验收凭证，GitHub Actions 执行必过检查，AgentHub 编排现有任务。合入后回读 `main` 和 Issue，确认两者都达到了要求再记为完成。

AgentHub 已有 Issue 自动处理和 PR / MR 代码审查模板。前者交付草稿，后者审查、反馈并最多自动修复三次。PR #335 用来试跑 PR 门禁，覆盖面向 `main` 的只读前端与 Rust 检查、基线更新要求，以及维护者逐 PR 启用的 GitHub 原生 squash auto-merge。需求闭环需要接上草稿转就绪、独立验收、受控合入和合入后回查。[PR #335](https://github.com/JTBlink/agent-hub/pull/335) · [现有 Issue 闭环流程](../../.agents/rules/project/issue-automation/guide.archify.md) · [自动化模板架构](../architecture/automation.md#herdr-agent-模板与提示词编辑)

## 开源项目实际做法

| 项目          | PR 如何进入主线                                                                                                                                                                                                                                                                                                                                                                                                                | AgentHub 可借鉴的做法                                              |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Rust 编译器   | PR 每次更新跑一部分检查。批准后 bors 排队，在与目标分支合并的候选上跑完整 CI。可按需用 rollup 合测多个 PR。仓库的 `rust-bors.toml` 开启了合并队列。[开发指南](https://rustc-dev-guide.rust-lang.org/tests/ci.html) · [生产配置](https://github.com/rust-lang/rust/blob/main/rust-bors.toml)                                                                                                                                    | PR 检查和发布验证分层。合入前验证包含最新主线的候选。              |
| Kubernetes    | `kubernetes/kubernetes` 的 Tide 配置按目标分支和里程碑筛选，要求 `lgtm`、`approved`、CLA 标签并排除 hold 等阻塞。Tide 基于最新目标分支复验，可批量测试和合并。[实际配置](https://github.com/kubernetes/test-infra/blob/master/config/prow/config.yaml) · [Tide 文档](https://docs.prow.k8s.io/docs/components/core/tide/)                                                                                                      | 准入条件和暂停条件用确定性规则表达，高并发时再考虑队列和批量验证。 |
| Homebrew Core | CI 绿色且符合指南的 bottle（预编译包）PR 可由维护者批准触发 BrewTestBot，`automerge-skip` 等例外走单独流程。发布工作流中符合条件的非 bottle 路径调用 `enqueuePullRequest`，携带 `expectedHeadOid`。[维护者指南](https://docs.brew.sh/Homebrew-homebrew-core-Maintainer-Guide#merging-rebasing-cherry-picking) · [发布工作流](https://github.com/Homebrew/homebrew-core/blob/main/.github/workflows/publish-commit-bottles.yml) | 依据任务类型和证据分流。任何自动合入或入队动作都校验已审查的提交。 |

这些实践覆盖从审查通过到合入。AgentHub 的范围还包括需求定稿、实现和合入后验收，可沿用已有 Issue 流程提供这些环节。

## 需求闭环

| 阶段           | 自动化动作和交接凭证                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 定稿与授权     | 沿用 `needs-triage`、`needs-info` 和 `ready-for-agent`。维护者确认目标、明确排除的范围、依赖、逐项验收条件（预期结果和取证方式）、目标版本及自动合入授权。保存获准 Issue 规格的摘要、授权人和策略版本。验收缺项时生成具体澄清问题，规格改动后重新授权。大需求按可独立验收的子 Issue 交付。[现有需求和分诊规则](../../.agents/rules/project/issue-tracker.md)                                                                                                                                                                                    |
| 实现和草稿     | AgentHub 领取开放、依赖已满足的任务。按仓库和 Issue 编号先查已有分支或 PR，再接续已有交付或创建独立工作树。实现 Agent 运行仓库要求的检查，上传对应草稿，逐项记录验收证据。编排器核对 Issue 关联、实际变更和验证结果后自动转就绪。                                                                                                                                                                                                                                                                                                               |
| 独立审查与修复 | 独立执行上下文按 Standards 和 Spec 审查当前 PR HEAD SHA。发现问题后派发修复，推送后按新 SHA 重跑 CI、评审和受影响验收项。审查输出带行号、用例结果及明确结论。评论可通过 GitHub review API 关联 `commit_id`。修复次数沿用每 PR 最多三次，重启或换 SHA 后继续累计。[GitHub Review API](https://docs.github.com/en/rest/pulls/reviews#create-a-review-for-a-pull-request)                                                                                                                                                                          |
| 判定与合入     | 受信任的执行器读取当前授权、任务类型、目标分支、精确 HEAD、独立审查结果及验收凭证。只在变更仍符合授权和路径规则、没有阻塞、必要检查成功且主线基线有效时立即 squash 合入。实现和审查 Agent 提交各自的证据，合入执行器执行规则。                                                                                                                                                                                                                                                                                                                  |
| 回查与收尾     | 重新查询 PR，确认已合入 `main` 并读取实际 squash SHA。将 PR、合入 SHA、与判定匹配的 CI 运行和验收结果回写 Issue，再确认已关闭。需要合入后验收的自动化任务使用 `Refs #编号`，验收通过后显式关闭。若所有验收均在合入前完成并沿用 `Closes #编号`，需回查 GitHub 自动关闭状态和证据。只有已合并且状态清晰的自有分支和干净工作树进入清理。[GitHub 关闭关键字](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue) · [AgentHub Git 工作流](../../.agents/rules/project/git-workflow.md) |

合入与发布使用独立授权。默认将合入的需求交给 `Unreleased` 或现有版本里程碑。需要以发布作为验收时，从实际合入 SHA 构建候选，验证目标平台和产物，并在指定版本可用后回写发布凭证并关闭 Issue。[桌面发布流程](../../.agents/rules/project/release-flow.md) · [SDK 发布流程](../../.agents/rules/project/sdk-release.md)

### 合入授权如何落实

- 保持 PR-only `main`，严格要求 `Frontend` 和 `Rust`，绑定可信检查来源，专门核对针对当前目标分支合成的 CI 候选。主线推进后，受控分支可在无冲突时更新基线并重验。同一仓库和目标分支串行执行自动合入决定。[GitHub 规则集](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets#require-status-checks-to-pass-before-merging)
- 已获准的自动化 PR 在独立评审回执写入后，由同一任务监看必过 CI。成功时重新读取规格、PR、HEAD、base 及 GitHub 规则，使用 `gh pr merge --squash --match-head-commit` 合入。维护者仍能在普通 PR 使用原生 Auto-merge。 [GitHub 原生 auto-merge](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/automatically-merging-a-pull-request) · [GitHub CLI 合入参数](https://cli.github.com/manual/gh_pr_merge)
- 首批只允许 `docs/` 中的 Markdown 文档。小型代码变更通过相应验收用例后再扩充。Fork PR 参加普通只读 `pull_request` CI，由维护者处理信任和合入授权。身份与权限、CI 门禁、签名和发布、数据迁移、无法自动取证的 UI 验收转人工。Agent 只读取 PR 提供的内容作为数据。执行提测代码的 Runner 不加载写权限凭据或发布 Secret，评论与合入使用各自最小权限的身份。带权限的 `pull_request_target` 或 `workflow_run` 只读平台元数据，隔离来自 PR 的代码和产物。[GitHub Actions 安全规范](https://docs.github.com/en/actions/reference/security/secure-use#mitigating-the-risks-of-untrusted-code-checkout)

### 单账号试跑窗口

仓库所有者使用同一账号试跑时，先记录原有主线规则、当前账号和已获准的 Issue 与 PR。待当前候选完成独立评审和必过 CI，由主线交付负责人协调一次合入窗口，临时叠加仅作用于 `main` 的独立规则集。该规则集复用同一 GitHub Actions 必过检查、启用严格基线检查，且无绕过者。原有规则继续生效。[GitHub 规则叠加](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets#about-rule-layering)

启用后从 GitHub 读回生效规则，确认当前账号受其约束，再用项目入口核对已评审的 HEAD、基线和 CI 候选并执行合入。回查实际 squash 提交、文件树、Issue 状态和交付回执后，按规则集 ID 仅移除本次添加的规则，并读回原规则。若门禁拒绝、基线变化或合入结果不明，先查 GitHub 实际状态，再移除本次规则并记录续作入口。后续日常交付沿用原有权限与门禁。

### 重试与停止条件

- GitHub 保存对外事实，AgentHub 运行记录保存阶段回执、关联 PR、修复次数和等待原因。同一需求只允许一个执行器领取。在领取、创建 PR、合入、关闭和清理前回读实际状态。断线或结果不明时先回查，确认写入缺失后才重试。重放事件应复用原 PR 和验收评论。[本地运行记录](../../.agents/rules/project/automation-records.md)
- HEAD、目标或基线变化时，按[交付交接](../../.agents/rules/project/git-workflow.md#并行推进与交接)和[来源版本恢复](../../.agents/rules/project/automation-authoring.md#评审来源版本变更)核对登记状态，沿有效版本重做受影响的验证。可归类的短暂 CI 故障按限定预算重试，稳定复现的失败交给修复。修复额度耗尽、范围越界、验收失败、无法自动解决的冲突、权限不足或连续超时，记录当前 SHA、证据与原因，进入 `ready-for-human` 或保持 Issue 开放等待验收。需求撤回、暂停或重开时回查授权并停止旧执行。

### 已实现的项目入口

`scripts/github/agent-delivery.mjs` 负责核对范围、交接评审、登记自动合入及回写。维护者先运行
`node scripts/github/agent-delivery.mjs --issue <编号>` 读回已确认规格的 SHA-256。
在 PR 评审任务本机状态目录的 `github-delivery.json` 绑定单个 Issue。这个文件随本机运行状态保存。

```json
{
  "repository": "JTBlink/agent-hub",
  "argv": [
    "node",
    "/path/to/trusted/agent-hub/scripts/github/agent-delivery.mjs",
    "--issue",
    "<编号>",
    "--spec-sha",
    "<已核对的规格 SHA-256>"
  ]
}
```

保留实例原有平台配置。脚本从可信主线检出运行。预演确认目标和预计动作后，可向 argv 加入 `--apply`。
使用 `agent-hub-skills` 的 PR 评审任务包 2.7.1 或更新版本，由任务执行器传入本机评审状态文件。项目入口读取同一份双轴评审回执，只推进指定 Issue 唯一关联的同仓 PR。

实施者在草稿正文保留逐项验证说明，并在所有实施验收通过后写入一行机器可读回执。Issue 用 `## 验收`（或 `## Acceptance`）列出验收条件，回执逐条引用该列表的原文并附上真实验证结果和证据。将下例中的摘要替换为当前 Issue 规格和实际 PR 提交。更新草稿 HEAD 或主线基线后重做受影响的验证并更新回执。

```html
<!-- agent-hub-implementation:{"head_sha":"<HEAD>","base_sha":"<base>","spec_sha":"<spec>","checks":[{"criterion":"<验收条件>","result":"passed","evidence":"<验证命令与结果或证据链接>"}]} -->
```

候选 CI 完成后，交付入口核对必过 job、工作流的本次运行和实际测试的合并候选。合入前再读主线，使用 GitHub 对 HEAD 的原子校验。合入身份必须受严格 CI 规则约束。具有绕过权限的身份由维护者手动交付，继续沿用项目关于串行更新 `main` 的约定。

默认使用 `Closes #编号`。需要合入后回查并关闭的 PR，在正文单独一行写 `Refs #编号`，在已获准的本机任务参数中追加 `--pr <PR 编号>`，显式授权这个关联及验收后的关闭。入口核对实际 squash 提交的父节点及文件树，回写独立评审和 CI，再读回关闭状态。合入前的证据保存在本机任务状态目录，关闭重试沿用已有 PR 和回执。需要发布或人工验证的 Issue 继续由各自流程验收。单个 Issue 试跑时只配置一个评审实例。

合入证据是按 Issue、PR、规格及审查版本原子创建的只读快照，供合入异常后的回查使用。它留在本机任务目录，和评审任务持续更新的 `task-state.json` 分开，避免 Node 入口改写评审任务共享状态。旧格式交付回执保留原样，重试时会报告证据差异。

## 上线顺序与验收

业务编排放在现有 AgentHub 任务包，复用 GitHub CLI 与任务状态记录。需补齐的入口是草稿转就绪、受信任的合入判定和合入后回查。当前按一个 AgentHub 执行实例和一个主线交付负责人试点。跨主机执行前，需明确同一仓库的串行合入入口及交接方式。

1. **PR 门禁已验收。** #335 在 CI 运行期间登记原生 auto-merge。必过检查通过后，GitHub squash 合入 `a0f698bb`，已核对远端 `main`。已通过本地测试验证旧 HEAD、旧基线和失败 CI 会阻止项目交付。
2. **跑通单个真实需求。** 复用现有两个自动化模板，加上就绪判定、合入判定和合入后回查。从一个已定稿的低风险 Issue 开始，逐项核对从授权到关闭与清理的凭证。先仅记录拟执行的合入决定，符合预期后对该任务启用写入。
3. **逐步开放常规任务。** 用低风险样本覆盖重新触发、同 SHA 重入、旧 SHA 审查失效、外部 fork、越权路径、失败 CI、三次修复耗尽和合入成功但关闭失败的续作。记录按授权需求统计的全自动闭环率、是否发生重复写入或错误合入、领取到关闭的用时、卡点原因、因基线更新造成的重跑量。
4. **按吞吐量决定是否引入队列。** 当前个人名下的公开仓库使用严格检查和串行合入。出现多维护者持续并发、反复因更新主线而重跑时，再评估组织托管及 GitHub 原生 Merge Queue，让必过检查同时响应 `merge_group`。多仓统一规则或需要自行组合高成本测试时，再评估 Prow 或 bors 一类自建系统。[GitHub Merge Queue 的适用范围与 CI 配置](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue)
