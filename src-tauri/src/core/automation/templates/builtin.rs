//! Template folders and their scripts are embedded into both app and CLI builds.
use super::{localized, AutomationTemplate};
#[cfg(feature = "herdr")]
use crate::core::automation::Schedule;
use crate::core::automation::{AutomationDraft, AutomationScriptFile, Provider};
use serde::Deserialize;

#[cfg(all(test, not(feature = "herdr")))]
#[path = "tests/builtin.rs"]
mod tests;

#[derive(Deserialize)]
struct Text {
    en: String,
    zh: String,
    #[serde(rename = "zh-TW")]
    tw: String,
}
impl Text {
    fn get(&self, locale: &str) -> String {
        localized(locale, &self.en, &self.zh, &self.tw)
    }
}
#[derive(Deserialize)]
struct Manifest {
    id: String,
    title: Text,
    description: Text,
    entrypoint: Option<String>,
    prompt: Option<Text>,
    default_enabled: bool,
    platform: Option<String>,
}

#[derive(Deserialize)]
struct TaskManifest {
    version: String,
    draft: AutomationDraft,
    files: Vec<String>,
    dependencies: Vec<super::super::package::Dependency>,
}
type Bundle = (
    &'static str,
    &'static str,
    &'static [(&'static str, &'static str)],
);

#[cfg(feature = "herdr")]
pub(super) fn agent_starter(shell: &str) -> AutomationDraft {
    let runtime = if shell == "powershell" {
        "python"
    } else {
        "python3"
    };
    let content = if shell == "powershell" {
        format!(
            "if (!$env:AGENT_HUB_PYTHON) {{ $env:AGENT_HUB_PYTHON = '{}' }}; & $env:AGENT_HUB_PYTHON \"$env:AGENT_HUB_SCRIPT_DIR/scripts/agent.py\"",
            runtime
        )
    } else {
        format!(
            "\"${{AGENT_HUB_PYTHON:-{}}}\" \"$AGENT_HUB_SCRIPT_DIR/scripts/agent.py\"",
            runtime
        )
    };
    let mut draft = AutomationDraft {
        execution_device: None,
        sync_scope: None,
        package_options: None,
        name: String::new(),
        description: None,
        provider: Provider::System,
        content,
        workdir: None,
        script_dir: None,
        schedule: Schedule::Daily {
            hour: 9,
            minute: 0,
            weekdays: true,
        },
        enabled: true,
        files: vec![
            AutomationScriptFile {
                path: "scripts/agent.py".into(),
                content: crate::default_content!("automations/_shared/agent-entry.py").into(),
            },
            AutomationScriptFile {
                path: "prompts/prompt.md".into(),
                content: String::new(),
            },
            AutomationScriptFile {
                path: "config/agent.json".into(),
                content: "{\"runner\":{\"kind\":\"default\",\"session\":\"default\",\"title\":\"AgentHub task\"},\"launch\":{\"arguments\":[]},\"execution\":{\"wait_timeout_seconds\":1800}}\n".into(),
            },
        ],
    };
    super::super::native::shell_entry::wrap(&mut draft, shell);
    super::super::package::normalize(&mut draft);
    draft
}

#[cfg(test)]
pub(super) const DISK_CLEANUP_FILES: &[(&str, &str)] = &[
    (
        "scripts/disk-cleanup.py",
        crate::default_content!("automations/system/disk-cleanup/scripts/disk-cleanup.py"),
    ),
    (
        "scripts/cleanup_config.py",
        crate::default_content!("automations/system/disk-cleanup/scripts/cleanup_config.py"),
    ),
    (
        "scripts/cleanup_files.py",
        crate::default_content!("automations/system/disk-cleanup/scripts/cleanup_files.py"),
    ),
    (
        "scripts/cleanup_rules.py",
        crate::default_content!("automations/system/disk-cleanup/scripts/cleanup_rules.py"),
    ),
    (
        "scripts/cleanup_actions.py",
        crate::default_content!("automations/system/disk-cleanup/scripts/cleanup_actions.py"),
    ),
    (
        "scripts/cleanup_report.py",
        crate::default_content!("automations/system/disk-cleanup/scripts/cleanup_report.py"),
    ),
    (
        "config/cleanup-config.json",
        crate::default_content!("automations/system/disk-cleanup/config/cleanup-config.json"),
    ),
    (
        "TASK.md",
        crate::default_content!("automations/system/disk-cleanup/TASK.md"),
    ),
];

const BUNDLES: &[Bundle] = &[
    #[cfg(feature = "herdr")]
    (
        crate::default_content!("automations/engineering/agent-code-review/config/catalog.json"),
        crate::default_content!("automations/engineering/agent-code-review/config/task.json"),
        &[
            (
                "scripts/agent-code-review.py",
                crate::default_content!(
                    "automations/engineering/agent-code-review/scripts/agent-code-review.py"
                ),
            ),
            (
                "prompts/prompt.md",
                crate::default_content!(
                    "automations/engineering/agent-code-review/prompts/prompt.md"
                ),
            ),
            (
                "config/agent.json",
                crate::default_content!(
                    "automations/engineering/agent-code-review/config/agent.json"
                ),
            ),
            (
                "TASK.md",
                crate::default_content!("automations/engineering/agent-code-review/TASK.md"),
            ),
            (
                "scripts/run.sh",
                crate::default_content!("automations/engineering/agent-code-review/scripts/run.sh"),
            ),
        ],
    ),
    #[cfg(feature = "herdr")]
    (
        crate::default_content!(
            "automations/engineering/agent-issue-processing/config/catalog.json"
        ),
        crate::default_content!("automations/engineering/agent-issue-processing/config/task.json"),
        &[
            (
                "scripts/agent.py",
                crate::default_content!(
                    "automations/engineering/agent-issue-processing/scripts/agent.py"
                ),
            ),
            (
                "scripts/dispatch.py",
                crate::default_content!(
                    "automations/engineering/agent-issue-processing/scripts/dispatch.py"
                ),
            ),
            (
                "scripts/github_issues.py",
                crate::default_content!(
                    "automations/engineering/agent-issue-processing/scripts/github_issues.py"
                ),
            ),
            (
                "prompts/prompt.md",
                crate::default_content!(
                    "automations/engineering/agent-issue-processing/prompts/prompt.md"
                ),
            ),
            (
                "config/agent.json",
                crate::default_content!(
                    "automations/engineering/agent-issue-processing/config/agent.json"
                ),
            ),
            (
                "TASK.md",
                crate::default_content!("automations/engineering/agent-issue-processing/TASK.md"),
            ),
            (
                "scripts/run.sh",
                crate::default_content!(
                    "automations/engineering/agent-issue-processing/scripts/run.sh"
                ),
            ),
        ],
    ),
    #[cfg(feature = "herdr")]
    (
        crate::default_content!("automations/engineering/agent-maintenance/config/catalog.json"),
        crate::default_content!("automations/engineering/agent-maintenance/config/task.json"),
        &[
            (
                "scripts/agent.py",
                crate::default_content!(
                    "automations/engineering/agent-maintenance/scripts/agent.py"
                ),
            ),
            (
                "prompts/prompt.md",
                crate::default_content!(
                    "automations/engineering/agent-maintenance/prompts/prompt.md"
                ),
            ),
            (
                "config/agent.json",
                crate::default_content!(
                    "automations/engineering/agent-maintenance/config/agent.json"
                ),
            ),
            (
                "TASK.md",
                crate::default_content!("automations/engineering/agent-maintenance/TASK.md"),
            ),
            (
                "scripts/run.sh",
                crate::default_content!("automations/engineering/agent-maintenance/scripts/run.sh"),
            ),
        ],
    ),
    #[cfg(feature = "herdr")]
    (
        crate::default_content!("automations/engineering/agent-mr-processing/config/catalog.json"),
        crate::default_content!("automations/engineering/agent-mr-processing/config/task.json"),
        &[
            (
                "scripts/agent.py",
                crate::default_content!(
                    "automations/engineering/agent-mr-processing/scripts/agent.py"
                ),
            ),
            (
                "scripts/review.py",
                crate::default_content!(
                    "automations/engineering/agent-mr-processing/scripts/review.py"
                ),
            ),
            (
                "scripts/review_host.py",
                crate::default_content!(
                    "automations/engineering/agent-mr-processing/scripts/review_host.py"
                ),
            ),
            (
                "scripts/repair_state.py",
                crate::default_content!(
                    "automations/engineering/agent-mr-processing/scripts/repair_state.py"
                ),
            ),
            (
                "scripts/review_labels.py",
                crate::default_content!(
                    "automations/engineering/agent-mr-processing/scripts/review_labels.py"
                ),
            ),
            (
                "references/review-labels.md",
                crate::default_content!(
                    "automations/engineering/agent-mr-processing/references/review-labels.md"
                ),
            ),
            (
                "scripts/task_state.py",
                crate::default_content!("automations/_shared/task-state.py"),
            ),
            (
                "config/review-config.json",
                crate::default_content!(
                    "automations/engineering/agent-mr-processing/config/review-config.json"
                ),
            ),
            (
                "prompts/prompt.md",
                crate::default_content!(
                    "automations/engineering/agent-mr-processing/prompts/prompt.md"
                ),
            ),
            (
                "config/agent.json",
                crate::default_content!(
                    "automations/engineering/agent-mr-processing/config/agent.json"
                ),
            ),
            (
                "TASK.md",
                crate::default_content!("automations/engineering/agent-mr-processing/TASK.md"),
            ),
            (
                "references/platforms.md",
                crate::default_content!(
                    "automations/engineering/agent-mr-processing/references/platforms.md"
                ),
            ),
            (
                "references/runtime.md",
                crate::default_content!(
                    "automations/engineering/agent-mr-processing/references/runtime.md"
                ),
            ),
            (
                "scripts/run.sh",
                crate::default_content!(
                    "automations/engineering/agent-mr-processing/scripts/run.sh"
                ),
            ),
        ],
    ),
    #[cfg(feature = "herdr")]
    (
        crate::default_content!("automations/engineering/daily-summary/config/catalog.json"),
        crate::default_content!("automations/engineering/daily-summary/config/task.json"),
        &[
            (
                "scripts/agent.py",
                crate::default_content!("automations/engineering/daily-summary/scripts/agent.py"),
            ),
            (
                "scripts/run.sh",
                crate::default_content!("automations/engineering/daily-summary/scripts/run.sh"),
            ),
            (
                "config/agent.json",
                crate::default_content!("automations/engineering/daily-summary/config/agent.json"),
            ),
            (
                "prompts/prompt.md",
                crate::default_content!("automations/engineering/daily-summary/prompts/prompt.md"),
            ),
            (
                "TASK.md",
                crate::default_content!("automations/engineering/daily-summary/TASK.md"),
            ),
        ],
    ),
    (
        crate::default_content!("automations/system/disk-cleanup/config/catalog.json"),
        crate::default_content!("automations/system/disk-cleanup/config/task.json"),
        &[
            (
                "scripts/disk-cleanup.py",
                crate::default_content!("automations/system/disk-cleanup/scripts/disk-cleanup.py"),
            ),
            (
                "scripts/cleanup_config.py",
                crate::default_content!(
                    "automations/system/disk-cleanup/scripts/cleanup_config.py"
                ),
            ),
            (
                "scripts/cleanup_files.py",
                crate::default_content!("automations/system/disk-cleanup/scripts/cleanup_files.py"),
            ),
            (
                "scripts/cleanup_rules.py",
                crate::default_content!("automations/system/disk-cleanup/scripts/cleanup_rules.py"),
            ),
            (
                "scripts/cleanup_actions.py",
                crate::default_content!(
                    "automations/system/disk-cleanup/scripts/cleanup_actions.py"
                ),
            ),
            (
                "scripts/cleanup_report.py",
                crate::default_content!(
                    "automations/system/disk-cleanup/scripts/cleanup_report.py"
                ),
            ),
            (
                "config/cleanup-config.json",
                crate::default_content!(
                    "automations/system/disk-cleanup/config/cleanup-config.json"
                ),
            ),
            (
                "TASK.md",
                crate::default_content!("automations/system/disk-cleanup/TASK.md"),
            ),
            (
                "scripts/run.sh",
                crate::default_content!("automations/system/disk-cleanup/scripts/run.sh"),
            ),
        ],
    ),
    (
        crate::default_content!("automations/system/git-status/config/catalog.json"),
        crate::default_content!("automations/system/git-status/config/task.json"),
        &[
            (
                "scripts/git-status.py",
                crate::default_content!("automations/system/git-status/scripts/git-status.py"),
            ),
            (
                "scripts/run.sh",
                crate::default_content!("automations/system/git-status/scripts/run.sh"),
            ),
            (
                "TASK.md",
                crate::default_content!("automations/system/git-status/TASK.md"),
            ),
        ],
    ),
    (
        crate::default_content!("automations/system/network-reset/config/catalog.json"),
        crate::default_content!("automations/system/network-reset/config/task.json"),
        &[
            (
                "scripts/network-reset.py",
                crate::default_content!(
                    "automations/system/network-reset/scripts/network-reset.py"
                ),
            ),
            (
                "scripts/setup.sh",
                crate::default_content!("automations/system/network-reset/scripts/setup.sh"),
            ),
            (
                "scripts/reset.sh",
                crate::default_content!("automations/system/network-reset/scripts/reset.sh"),
            ),
            (
                "TASK.md",
                crate::default_content!("automations/system/network-reset/TASK.md"),
            ),
            (
                "scripts/run.sh",
                crate::default_content!("automations/system/network-reset/scripts/run.sh"),
            ),
        ],
    ),
    #[cfg(feature = "herdr")]
    (
        crate::default_content!("automations/engineering/repository-audit/config/catalog.json"),
        crate::default_content!("automations/engineering/repository-audit/config/task.json"),
        &[
            (
                "scripts/audit.py",
                crate::default_content!(
                    "automations/engineering/repository-audit/scripts/audit.py"
                ),
            ),
            (
                "scripts/agent.py",
                crate::default_content!(
                    "automations/engineering/repository-audit/scripts/agent.py"
                ),
            ),
            (
                "scripts/run.sh",
                crate::default_content!("automations/engineering/repository-audit/scripts/run.sh"),
            ),
            (
                "config/agent.json",
                crate::default_content!(
                    "automations/engineering/repository-audit/config/agent.json"
                ),
            ),
            (
                "prompts/prompt.md",
                crate::default_content!(
                    "automations/engineering/repository-audit/prompts/prompt.md"
                ),
            ),
            (
                "TASK.md",
                crate::default_content!("automations/engineering/repository-audit/TASK.md"),
            ),
        ],
    ),
    (
        crate::default_content!("automations/system/workspace-check/config/catalog.json"),
        crate::default_content!("automations/system/workspace-check/config/task.json"),
        &[
            (
                "scripts/workspace-check.py",
                crate::default_content!(
                    "automations/system/workspace-check/scripts/workspace-check.py"
                ),
            ),
            (
                "scripts/run.sh",
                crate::default_content!("automations/system/workspace-check/scripts/run.sh"),
            ),
            (
                "TASK.md",
                crate::default_content!("automations/system/workspace-check/TASK.md"),
            ),
        ],
    ),
];

/// Resolve localized built-in display names to their stable English catalog ID.
pub(in crate::core::automation) fn directory_slug(name: &str) -> Option<String> {
    use std::{collections::BTreeMap, sync::OnceLock};
    static SLUGS: OnceLock<BTreeMap<String, String>> = OnceLock::new();
    SLUGS
        .get_or_init(|| {
            serde_json::from_str(crate::default_content!("automation-slugs.json"))
                .expect("generated task directory names")
        })
        .get(name.trim())
        .cloned()
}

pub(super) fn templates(locale: &str, hermes: bool, shell: &str) -> Vec<AutomationTemplate> {
    let mut all = all_templates(locale, hermes, shell);
    [
        "agent-maintenance",
        "agent-mr-processing",
        "agent-issue-processing",
        "disk-cleanup",
        "network-reset",
    ]
    .iter()
    .filter_map(|id| {
        all.iter()
            .position(|template| template.id == *id)
            .map(|index| all.remove(index))
    })
    .collect()
}

pub(super) fn all_templates(locale: &str, hermes: bool, shell: &str) -> Vec<AutomationTemplate> {
    let runtime = if shell == "powershell" {
        "python"
    } else {
        "python3"
    };
    BUNDLES
        .iter()
        .filter_map(|(manifest, package, scripts)| {
            let manifest: Manifest =
                serde_json::from_str(manifest).expect("bundled automation manifest is valid");
            let package: TaskManifest = serde_json::from_str(package).expect("bundled task package is valid");
            if manifest.platform.as_deref() == Some("macos")
                && (!cfg!(target_os = "macos") || shell != "sh")
            {
                return None;
            }
            if package.draft.provider == Provider::Hermes && !hermes {
                return None;
            }
            let title = manifest.title.get(locale);
            let path = manifest.entrypoint.as_deref().unwrap_or_default();
            let command = if shell == "powershell" {
                format!(
                    "if (!$env:AGENT_HUB_PYTHON) {{ $env:AGENT_HUB_PYTHON = '{}' }}; & $env:AGENT_HUB_PYTHON \"$env:AGENT_HUB_SCRIPT_DIR/{}\"",
                    runtime,
                    path
                )
            } else {
                format!(
                    "\"${{AGENT_HUB_PYTHON:-{}}}\" \"$AGENT_HUB_SCRIPT_DIR/{}\"",
                    runtime,
                    path
                )
            };
            let mut files: Vec<AutomationScriptFile> = package
                .files
                .into_iter()
                .filter(|name| package.draft.provider != Provider::System || name != "scripts/run.sh")
                .map(|name| {
                    let content = scripts
                        .iter()
                        .find(|(path, _)| *path == name)
                        .expect("every template script is embedded")
                        .1;
                    AutomationScriptFile {
                        path: name,
                        content: content.into(),
                    }
                })
                .collect();
            if package.draft.provider == Provider::System {
                if let Some(prompt) = &manifest.prompt {
                    if let Some(file) = files.iter_mut().find(|f| f.path == "prompts/prompt.md") {
                        // A catalog summary must never replace a longer execution contract.
                        if file.content.trim() == prompt.en.trim() {
                            file.content = prompt.get(locale);
                        }
                    }
                }
            }
            let command = if package.draft.provider == Provider::Hermes {
                manifest
                    .prompt
                    .expect("Hermes templates require a prompt")
                    .get(locale)
            } else {
                command
            };
            let mut draft = AutomationDraft {
                execution_device: None,
                sync_scope: None,
                package_options: Some(super::super::package::PackageOptions { version: Some(package.version), dependencies: package.dependencies, hermes: None }),
                name: title.clone(),
                description: Some(manifest.description.get(locale)),
                provider: package.draft.provider,
                content: command,
                files,
                script_dir: None,
                workdir: None,
                schedule: package.draft.schedule,
                enabled: manifest.default_enabled,
            };
            if draft.provider == Provider::System {
                super::super::native::shell_entry::wrap(&mut draft, shell);
            }
            if draft.provider == Provider::System { super::super::package::normalize(&mut draft); }
            Some(AutomationTemplate {
                id: manifest.id,
                title: title.clone(),
                description: manifest.description.get(locale),
                draft,
            })
        })
        .collect()
}
