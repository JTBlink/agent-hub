---
name: agent-hub-release
description: 发布 AgentHub 桌面安装包、crates.io SDK，或同时发布两者。用于准备版本、验证候选、正式发布和续发失败版本。普通功能提交和独立 CI 排障使用各自的仓库流程。
license: MIT
metadata:
  version: "1.2.0"
---

# 发布 AgentHub

以当前仓库的发布文档为准，从待发布版本跟进到公开成品回验。用 `git remote -v` 和 `gh repo view --json nameWithOwner` 核对仓库。检查 `main`、暂存区、工作区、已有 tag 和运行记录，保护其他任务的改动。

## 选择发布范围

| 用户意图               | 版本与标签                                          | 读取资料                                                                                                                |
| ---------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| 发布、发版、发布桌面版 | 根目录 `VERSION`，`v<version>`                      | [桌面发布流程](../../../.agents/rules/project/release-flow.md)、[CI/CD 与签名](../../../.agents/rules/project/ci-cd.md) |
| 发布 SDK               | `packages/agent-hub-core/VERSION`，`sdk-v<version>` | [SDK 发布流程](../../../.agents/rules/project/sdk-release.md)                                                           |
| 桌面版和 SDK 一起发布  | 分别选版并记录各自的 SHA、候选和正式运行            | 上述两套流程                                                                                                            |

沿用会话中已确认的发布范围，未指定时默认桌面版。仅查询进度时读取已有记录。仅准备版本或跑候选时做到对应步骤。获得正式发布授权后，继续跟进远端构建和验收。续发优先复用已有版本和已确认的 SHA。

## 准备并固定候选

- 桌面发布开始在主仓库运行 `npm run release:cleanup-worktree`，重试清理已验收的发布检出。失败续发优先复用原检出。按[发布检出清理规则](../../../.agents/rules/project/release-flow.md#发布检出清理规则)处理保留项。
- 新桌面版用 `node scripts/release/select-release-version.mjs --remote origin` 选版，`npm run version:set -- <version>` 同步版本。新 SDK 用 `node packages/agent-hub-core/bump-version.mjs` 预览选版，按 SDK 文档同步 Cargo 清单和锁文件。分别按实际提交范围整理对应的 `CHANGELOG.md`。
- 提交发布准备内容，经 [PR 自动合入](../../../.agents/rules/project/ci-cd.md#pr-自动合入) 交付到 `main`，记录实际合入 SHA。从同一 SHA 查找成功或进行中的候选。需要新候选时，在远端 `main` 仍指向目标 SHA 时触发，并按实际 run 的 `headSha` 回验后再推进另一条发布线。
- 桌面候选是 `build-installers.yml` 的手动运行。在规范指定的同级 `agent-hub-release` 干净检出中运行 `npm run release:ready -- v<version>`。SDK 候选是 `sdk-candidate.yml` 的手动运行，需要核验打包、原生下游测试及候选归档仍可下载。
- 打 tag 前核对本地、远端 tag 及已有发布状态。缺少 tag 时按文档在通过候选的 SHA 创建 annotated tag，仅推送本次 tag。已有同 SHA tag 时跟进对应运行。遇到 tag 指向不一致或远端状态无法确认时停在核验阶段。

## 跟进正式发布

- 桌面版按 tag 的推送事件及固定 SHA 跟进 `build-installers.yml` 和 `deploy-pages.yml`。安装包流程成功后，从公开 Release 下载全部附件并运行 `npm run release:verify`，核对发行正文与说明文件，同时回验官网与文档。按正式 CI 证据记录签名、公证和安装启动验收。
- SDK 按 `sdk-v<version>` 和固定 SHA 跟进 `sdk-release.yml`。核实五个 crate 的目标版本均可从 crates.io 获取，以及 CI 中禁用 Git 的安装检查成功。有本机定制产品配置时，按 SDK 文档同步其依赖及锁文件并验证。定制产品仓库的提交与推送遵循该项目的授权。
- 分别更新对应 GitHub Issue 和里程碑。记录版本、标签解引用 SHA、候选和正式 run、下载入口及实际验证。验收通过后进入[自动清理](#自动清理本地产物)，回验清理结果后再报告。

## 自动清理本地产物

- 桌面版清理本次下载和解包目录，按[发布检出清理规则](../../../.agents/rules/project/release-flow.md#发布检出清理规则)自动登记验收并移除固定检出。SDK 清理该次发布的临时归档及其已确认闲置的临时检出，保留 Cargo 的共享依赖缓存。记录清理结果及仍占用的目录。
- 桌面发布在主仓库运行 `npm run app:prune -- --latest-release-only`，指定了独立产品时加 `--product <product>`。每个产品的本地正式安装包只保留最高的一个版本，保留该版本的多个架构和格式，淘汰旧版安装包及其签名。
- 若清理因编译活动延后，等待空闲后补跑。用相同参数加 `--dry-run` 核对清理结果。清理范围限本地产物，GitHub Releases、Git 标签和 crates.io 版本保留。

## 续发与恢复

按 [Actions 故障处理](../../../.agents/rules/project/actions-troubleshooting.md) 读取失败步骤和首条实质错误。临时故障只重跑对应 SHA 的失败任务。需要修复源码时重新锁定提交并跑候选。发布一半时优先回验公开成品与当前运行，沿原 tag 继续。

- **桌面 Release API 权限错误**：仅在正式三平台构建和汇总校验均成功，创建 Release 单独因集成令牌权限失败，且正式 artifacts 仍可下载时，可用有权限的 `gh` 续发。先核对原 tag 和已有 Release，再下载该正式 run 的产物，用 `release:assemble`、`release:verify` 重建并校验。对尚无 Release 的 tag 可用 `gh release create --verify-tag --draft` 上传并核对完整附件，再公开草稿。公开后重跑失败汇总任务并重新下载验收；已有公开 Release 时先核验已发布附件。
- **SDK 部分发布**：以 crates.io 当前存在的版本和发布脚本的内容核对为准。在同 tag 下续发，沿用已验证候选或按文档在原 SHA 重新生成候选。缺少新包或更新包权限时，核对 `sdk-release` 环境中 `CARGO_REGISTRY_TOKEN` 的更新时间及发布错误。凭据设置按 [SDK 发布流程](../../../.agents/rules/project/sdk-release.md#配置-cratesio-发布令牌) 办理，检查和汇报仅使用状态及元数据。
