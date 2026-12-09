# Issue 自动化闭环设计 {#issue-loop}

用 Matt 明确需求、原型结论、技术方案和验收条件，再交给 AgentHub 派发。PR 已合并、Issue 已关闭、验证证据可追溯到提交版本时，才记录闭环。

- 复用「Issue 自动处理」和「PR / MR 代码审查」两个模板。[](source:hub)
- 把草稿转就绪和合并后回查接起来，先选一个 Issue 手动试跑。
- 现有模板的执行结果仍须从 GitHub 核实。[](source:records)

@answer scope="首期方案 · 单个 GitHub 仓库 · Matt 与 AgentHub"
@meta locale=zh-CN style=editorial
@source tracker title="AgentHub Issue 管理规范" url=https://github.com/JTBlink/agent-hub/blob/main/.agents/rules/project/issue-tracker.md
@source labels title="AgentHub Issue 分诊标签" url=https://github.com/JTBlink/agent-hub/blob/main/.agents/rules/project/triage-labels.md
@source cli title="AgentHub 自动化 CLI" url=https://github.com/JTBlink/agent-hub/blob/main/docs/help/zh/reference/cli.md
@source hub title="AgentHub 内置自动化架构" url=https://github.com/JTBlink/agent-hub/blob/main/docs/architecture/automation.md
@source records title="本地执行记录与恢复约定" url=https://github.com/JTBlink/agent-hub/blob/main/.agents/rules/project/automation-records.md
@source intake title="Issue 自动处理模板" url=https://github.com/JTBlink/agent-hub-skills/blob/main/automations/engineering/agent-issue-processing/TASK.md
@source reviewlabels title="PR / MR 审查状态与独立重审" url=https://github.com/JTBlink/agent-hub-skills/blob/main/automations/engineering/agent-mr-processing/references/review-labels.md

## 需求阶段要交付什么 {#requirements span=12}

@image path=assets/requirements-flow.webp alt="明确需求后分别验证设计原型和技术方案。验收未确认时回到澄清，确认后定稿和拆分。" caption="需求定稿前核实原型结论、技术方案和验收条件"

先用 `/grill-with-docs` 收敛范围和未决问题。需要实际演示才能定案时，用 `/prototype` 验证。结论收齐后用 `/to-spec` 整理到总览 Issue。跨多次交付时，再用 `/to-tickets` 拆出可独立验收的子 Issue。

| 产物           | Issue 要写清的内容                                                                                                                     |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 需求与范围     | 写明使用者、痛点、首期目标、非目标和目标版本。未决定的事项记录责任人与决定条件。                                                       |
| 设计原型       | 记录可打开的链接、确认版本、演示场景和验证结论。用合成数据演示成功与异常路径，原型按仓库规范放到 `docs/prototypes/issue-automation/`。 |
| 技术方案       | 写明复用的模板、阶段交接、GitHub 与本地状态各保存什么，以及权限、去重和恢复规则。                                                      |
| 验收条件与用例 | 用 `AC-01` 等编号标记可观察结果。每项写明输入、动作、预期结果和取证位置。                                                              |
| 实施计划       | 每个可执行子 Issue 关联总览规格，标出阻塞依赖，并明确交付和验证内容。                                                                  |

原型和技术方案尚待确认时，记录缺项和下一步。给验收明确、依赖已解除的可执行 Issue 加 `ready-for-agent`，供 AgentHub 领取。[](source:tracker)

## 一个 Issue 如何从需求走到完成 {#route}

@workflow id=issue-flow title="从需求定稿到合并回查"
| role backend | Agent 执行 |
| role security | 交付门禁 |
| role database | GitHub 回查 |
| spec | 需求定稿 | security | source:tracker |
| implement | 领取与实现 | backend | source:intake |
| ready | 草稿转就绪 | security |
| review | 独立评审 | backend | source:reviewlabels |
| merge | 按规则合并 | security |
| check | 回查闭环 | database | source:tracker |
| spec > implement | 可领取 |
| implement > ready | 草稿 PR |
| ready > review | |
| review > merge | 审查及 CI 通过 | emphasis |
| merge > check | |

@steps id=issue-steps
| step-spec | 需求定稿 | 总览 Issue 留存确认过的原型版本、技术方案和验收条件。子 Issue 满足领取条件后交给自动化。 | issue-flow | spec |
| step-implement | 领取与实现 | 核对可领取状态及已有 PR。在独立工作树调用 `/implement`，完成验证并创建关联草稿 PR。 | issue-flow | implement |
| step-ready | 草稿转就绪 | 核对 PR 对应的 Issue、当前提交和已回写的验证证据。由维护者或已获授权的流程标为就绪。 | issue-flow | ready |
| step-review | 独立评审 | 用 `/code-review` 分别检查代码规范与验收条件。修复推送后，交给新的执行上下文审查新提交。 | issue-flow | review |
| step-merge | 按规则合并 | 以当前提交的审查结论、必需 CI 和审批为准。沿用目标仓库的合并权限和门禁。 | issue-flow | merge |
| step-check | 回查闭环 | 核对 PR 的合并结果、Issue 的关闭状态和目标版本。记录 PR 链接、提交与验收证据。 | issue-flow | check |

## Issue 状态如何流转 {#status span=12}

Issue 的 `open` 或 `closed` 由 GitHub 管理。分诊标签表示谁接手需求，负责人和依赖决定能否领取。交付进度从关联 PR 和验证证据推导。[](source:labels)

| 当前阶段       | GitHub 识别依据                                                | 推进动作与对应 Skill                                              |
| -------------- | -------------------------------------------------------------- | ----------------------------------------------------------------- |
| 待分诊         | Issue 开放，标签为 `needs-triage`。                            | 用 `$ask-matt` 进入需求澄清。补齐范围、原型结论、技术方案与验收。 |
| 待补充         | Issue 开放，标签为 `needs-info`。                              | 写清缺项及负责人。补齐后回到分诊，重新核对范围。                  |
| 可领取         | Issue 开放，带 `ready-for-agent`，未分配且依赖已解除。         | 核对已有分支和 PR。领取并记录负责人后，用 `/implement` 开始。     |
| 已领取或实现中 | Issue 开放，已分配负责人，并可核对领取或执行记录。             | 用 `/implement` 和 `/tdd` 完成实现与验证。产出关联草稿 PR。       |
| 待评审         | Issue 开放，关联 PR 已就绪。当前 HEAD SHA 等待评审或补齐证据。 | 用 `/code-review` 检查规范与规格。                                |
| 待修复         | 当前 SHA 有明确的必须修复项，PR 标为 `ai-review::rejected`。   | 在原任务分支修复与验证。新 SHA 回到待评审，交给新的执行上下文。   |
| 待合并         | Issue 开放，当前 SHA 已通过评审、必需 CI 与审批。              | 沿用仓库的合并规则。合并后交给只读回查任务。                      |
| 合并待回查     | PR 已合并，关闭状态和证据仍待核验。                            | 运行只读回查。发现 Issue 仍开放则记录原因及处理动作。             |
| 已完成         | PR 已合并，Issue 以 `completed` 关闭，验证证据可追溯。         | 记录合并提交、Issue 关闭理由、证据和版本。                        |

依赖未解除时等待依赖关闭。人工执行的 Issue 用 `ready-for-human` 标记。PR 的 `ai-review::pending`、`rejected`、`passed` 状态只属于 PR。[](source:labels)[](source:reviewlabels)

## 自动化技术方案 {#handoffs}

| 执行器               | 触发条件                                                                                     | 产出或推进条件                                                   |
| -------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 需求整理任务（可选） | 对明确选中的 `needs-triage` Issue 读取目标和讨论。                                           | 生成需求草稿、缺项和验收用例。确认后才进入规格定稿。             |
| 「Issue 自动处理」   | 筛选开放、未分配、依赖已解除且带 `ready-for-agent` 的 Issue。先查已有交付。[](source:intake) | 按已确认的规格验证，回写证据并交付关联草稿 PR。                  |
| 草稿转就绪           | 首期由维护者检查草稿里的 Issue 引用、当前提交和验证证据。                                    | 转为就绪后进入评审。验证稳定后，可将同样的检查交给已授权流程。   |
| 「PR / MR 代码审查」 | PR 已开放且非草稿。评审和 CI 关联当前 HEAD SHA。[](source:hub)                               | Standards 和 Spec 都通过，必需检查与审批满足仓库规则后进入合并。 |
| 合并后回查           | 首期作为普通只读任务。试跑时手动触发，稳定后由 AgentHub 定时查询。                           | 读回合并结果、Issue 关闭状态和验收证据。异常进入待核查记录。     |

GitHub 保存需求规格、PR 和 Issue 状态。本地任务保存运行 ID、未决写入、尝试次数及证据链接。领取以仓库与 Issue 编号去重，审查以 PR 与 HEAD SHA 绑定。回查同时记录受审查的 HEAD SHA 和合并提交。[](source:records)

## 每个阶段对应哪个 Matt Skill {#matt}

| 阶段           | Skill                            | 当阶段的交付                                           |
| -------------- | -------------------------------- | ------------------------------------------------------ |
| 完善 Issue     | `$ask-matt` → `/grill-with-docs` | 澄清目标、边界和争议点，记录待确认问题。               |
| 验证交互或状态 | `/prototype`                     | 用合成数据验证设计。把原型版本与结论关联到总览 Issue。 |
| 规格定稿       | `/to-spec`                       | 汇总原型结论、技术方案、验收用例和实施范围。           |
| 拆分交付       | `/to-tickets`                    | 按可独立验收的切片拆子 Issue，登记阻塞依赖。           |
| 实现并验证     | `/implement`、`/tdd`             | 在工作树实现并验证，回写用例覆盖与证据，交付关联 PR。  |
| 独立评审       | `/code-review`                   | 针对当前 SHA 分别检查 Standards 和 Spec。              |
| 合并回查       | GitHub 规则、AgentHub 只读任务   | 读回合并提交、Issue 关闭理由及验证证据。               |

```text title="需求完善提示词"
$ask-matt 完善 GitHub Issue #123，先澄清目标、范围和未决问题。
给出原型演示路径、技术方案草稿和可观察的验收用例。
把未确认项列出来并给出决策依据。确认后再整理成实施规格。
```

```text title="Issue 实现提示词"
$ask-matt 按仓库规范处理已领取的 Issue #123。
先读正文、验收条件和相关讨论，检查已有分支与 PR。
用 /implement 在独立工作树实现，逐条验证并回写证据。
创建或接续关联草稿 PR。交付提交正文用 Closes #123。
如受阻，记录阻碍、验证结果和下一步。
```

## 如何配置和试跑自动化 {#setup span=12}

@steps id=automation-setup
| configure | 绑定项目与 Agent | 在 AgentHub 自动化里选择目标仓库和已运行的 Herdr 会话。确认 Agent 可读项目规范和所用 Skill，并验证 `gh` 登录与权限。 |
| refine | 加入 Issue 完善入口 | 首轮先手动用 Matt 完善一条需求。需求量增大时，可建独立的需求整理任务，限定仓库和待分诊范围。草稿交给维护者确认。 |
| templates | 创建两个模板实例 | 从「使用模板」创建「Issue 自动处理」和「PR / MR 代码审查」。试跑时限定一个 Issue 及其 PR。 |
| reconcile | 配置只读回查 | 新建普通命令任务，读取对应 PR 和 Issue。生成回查结果，保留合并提交、链接和异常原因。 |
| pilot-enable | 先手动跑通再启用定时 | 逐段核对草稿、评审、合并和回查结果。验收通过后，再开启定时触发。用运行 ID 查看日志。 |

```sh title="只读回查示例，替换仓库与编号后运行"
repo=OWNER/REPO
issue=123
pr=456

gh pr view "$pr" --repo "$repo" \
  --json url,state,isDraft,headRefOid,mergedAt,mergeCommit,closingIssuesReferences,reviewDecision,statusCheckRollup
gh issue view "$issue" --repo "$repo" \
  --json url,state,stateReason,labels,assignees,milestone
```

脚本以平台读回结果判断闭环。AgentHub 运行记录用于定位异常，使用 `automations runs` 和 `automations logs` 核对同一轮执行。[](source:cli)

## 重跑与异常如何处理 {#recovery}

| 情况                     | 处理动作                                                                                  |
| ------------------------ | ----------------------------------------------------------------------------------------- |
| 再次收到同一个 Issue     | 按仓库和编号核对领取记录与已有关联 PR，接续当前阶段。                                     |
| 评审后出现新提交         | 以新 HEAD SHA 重新核对 CI 和独立评审。修复者交出新版本和证据。[](source:reviewlabels)     |
| 上一轮超时或写入结果不明 | 先读本地回执和 GitHub 实际状态。核实后再决定续作，保留历史和累计次数。[](source:records)  |
| PR 已合并，Issue 仍开放  | 检查关闭引用、目标分支与实际权限，留下受阻原因和 PR 链接。                                |
| PR 关闭但未合并          | 保持 Issue 开放。核对关闭原因和现有成果，再决定重做或继续分诊。                           |
| Issue 重开               | 工作流在缺少分诊标签时补 `needs-triage`。先查重开原因和旧证据，再分诊。[](source:tracker) |
| 明确不实施               | 用 GitHub 的 `not_planned` 理由关闭。工作流写入 `wontfix`。[](source:tracker)             |
| 修复额度用完             | 回写当前 SHA、验证结果、未完成项和下一步，交给维护者。[](source:reviewlabels)             |

## 总览 Issue 草稿 {#issue-draft span=12}

**建议标题：用 Matt 跑通 GitHub Issue 自动化闭环。** 草稿列出的原型与方案为待确认项。

```text title="可复制的 GitHub Issue 正文"
## 背景与目标
现有模板能创建草稿 PR，也能评审已就绪的 PR。
首期用一个 GitHub 仓库、一个试跑 Issue，验证两段之间的交接和合并后的回查。
Target version: Unreleased

## 设计原型（待验证）
原型位置：docs/prototypes/issue-automation/
用合成 Issue 和 PR 演示三条路径：
1. 草稿 PR 转就绪，独立评审后合并，回查 Issue 是否关闭。
2. 修复推送新 SHA，回到待独立评审，旧结论不能推进合并。
3. PR 已合并但 Issue 仍开放，显示回查异常和下一步。
Issue 回填原型链接、确认版本和演示结论。

## 技术方案（待确认）
- 需求未定时生成草稿和缺项清单。原型、方案及验收确认后，才开放自动领取。
- 复用「Issue 自动处理」和「PR / MR 代码审查」模板。
- 首期由维护者把草稿转就绪。合并沿用仓库现有规则。
- 合并后运行只读回查，核对 PR、关联 Issue、里程碑和验证证据。
- 用仓库与 Issue 编号去重领取，用 PR 与 HEAD SHA 绑定审查。
- GitHub 保存 Issue 和 PR 的真实状态。本地保留执行回执、未决操作及重试次数。
- 超时先只读核对原执行和 GitHub 状态，再决定是否续作。

## 验收条件
- AC-01：同一 Issue 连续触发两次，只有一份有效领取和一个关联草稿 PR。
- AC-02：草稿不进入评审；转为就绪后，当前 SHA 得到独立审查结论。
- AC-03：修复推送后，旧 SHA 的通过结论不满足新 SHA 的合并门禁。
- AC-04：回查读到 PR 已合并、Issue 已关闭和可追溯证据，才记录闭环。
- AC-05：PR 已合并但 Issue 仍开放时，记录异常、PR 链接和人工处理动作。

## 实施计划与非目标
确认原型与技术方案后，再拆首次试跑、送审交接、合并回查。
首期范围限单仓库试跑。自动合并、自动发布和跨仓库调度留待后续评估。
```

## 单 Issue 试跑验收 {#pilot}

- [ ] 确认原型版本、技术方案和验收条件，并回填到总览 Issue。
- [ ] 未确认的需求仍待分诊或待补充，自动领取跳过。
- [ ] 确认目标仓库、当前登录身份和任务权限。
- [ ] 同一 Issue 触发两次，只有一份有效领取和一个交付 PR。
- [ ] 草稿阶段有实现和测试证据，转为就绪后进入独立评审。
- [ ] 推送修复后，新 SHA 有对应 CI 结果和复审结论。
- [ ] 合并后在 GitHub 读回 PR、Issue 与里程碑，证据能定位到交付版本。

试跑时先只读检查候选和权限，再执行一个已授权的 Issue。用实际状态验证交接后，开启定时触发。
