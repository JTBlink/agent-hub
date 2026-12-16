//! Optional post-run acceptance owned by the task, outside Agent output.
use super::*;
use crate::core::{central_repo, cli_process, project_worktrees, skill_store::SkillStore};
use anyhow::ensure;

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct WorktreeAcceptance {
    project_id: String,
    /// The task author's verifier. Its exit status applies to the exact committed tip.
    argv: Vec<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LocalAcceptance {
    worktree_path: PathBuf,
    project_id: String,
    argv: Vec<String>,
}

pub(super) fn apply_local_config(request: &mut ExecutionRequest, path: &Path) -> Result<()> {
    use std::io::Read;
    ensure!(
        path.is_absolute(),
        "Worktree acceptance file path must be absolute"
    );
    let mut bytes = Vec::new();
    std::fs::File::open(path)
        .context("Cannot open the local worktree acceptance file")?
        .take(128 * 1024 + 1)
        .read_to_end(&mut bytes)?;
    ensure!(
        bytes.len() <= 128 * 1024,
        "Worktree acceptance file exceeds 128 KiB"
    );
    let local: LocalAcceptance =
        serde_json::from_slice(&bytes).context("Invalid local worktree acceptance file")?;
    ensure!(
        local.worktree_path.is_absolute(),
        "Worktree acceptance requires an absolute worktree_path"
    );
    request.workdir = local.worktree_path;
    request.worktree_acceptance = Some(WorktreeAcceptance {
        project_id: local.project_id,
        argv: local.argv,
    });
    Ok(())
}

pub(super) struct AcceptedCheckout<'a> {
    store: SkillStore,
    options: &'a WorktreeAcceptance,
    path: PathBuf,
    branch: String,
    previous: Option<Value>,
}

impl<'a> AcceptedCheckout<'a> {
    pub(super) fn bind(
        options: &'a WorktreeAcceptance,
        request: &ExecutionRequest,
    ) -> Result<Self> {
        ensure!(
            !request.reconcile_only
                && request.continuation_prompt.is_empty()
                && !request.recover_closed,
            "Automatic worktree acceptance requires a new managed execution"
        );
        ensure!(
            options
                .argv
                .first()
                .is_some_and(|program| !program.trim().is_empty()),
            "Configure an acceptance executable and arguments"
        );
        let store = SkillStore::new(&central_repo::db_path())?;
        let (path, branch) =
            project_worktrees::bind(&store, &options.project_id, &request.workdir)?;
        ensure!(
            !std::env::current_dir()?.canonicalize()?.starts_with(&path),
            "Start the managed task outside the worktree so it can remove the checkout"
        );
        let previous = status_at(&request.state_directory)?;
        Ok(Self {
            store,
            options,
            path,
            branch,
            previous,
        })
    }

    pub(super) fn complete(
        self,
        result: &ExecutionResult,
        output: &mut impl FnMut(&str),
    ) -> Result<()> {
        if !fresh_completion(self.previous.as_ref(), result, &self.path) {
            output("Worktree retained: the owned execution did not report a new completed turn");
            return Ok(());
        }
        let path = self
            .path
            .to_str()
            .context("Worktree path must be Unicode")?;
        // The verifier checks the committed tip and may clear the run's generated
        // ignored files, so ignored files must be gone only when finishing.
        let target =
            project_worktrees::linked_checkout(&self.store, &self.options.project_id, path)?;
        ensure!(
            !project_worktrees::has_local_files(&target, false)?,
            "Worktree contains local changes or untracked files; it was retained"
        );
        let repo = git2::Repository::open(&target)?;
        let head = repo.head()?;
        ensure!(
            head.name() == Some(format!("refs/heads/{}", self.branch).as_str()),
            "The managed worktree changed branches before acceptance"
        );
        let tip = head.peel_to_commit()?.id();
        let [program, args @ ..] = self.options.argv.as_slice() else {
            unreachable!("Validated when binding the task")
        };
        let mut verifier = Command::new(program);
        verifier.args(args).current_dir(&target);
        let verification =
            cli_process::capture_prepared(verifier, "worktree acceptance", 300, None);
        match verification {
            Ok((stdout, stderr)) => {
                for line in stdout.lines().chain(stderr.lines()) {
                    output(line);
                }
            }
            Err(error) => anyhow::bail!("Worktree acceptance did not pass: {error}"),
        }
        let main = project_worktrees::finish(
            &self.store,
            &self.options.project_id,
            path,
            &self.branch,
            tip,
            || {
                #[cfg(feature = "herdr")]
                {
                    let checkpoint = result
                        .checkpoint
                        .as_ref()
                        .context("Missing completed run")?;
                    crate::core::herdr::hc::managed::release_accepted_terminal(checkpoint, &target)
                }
                #[cfg(not(feature = "herdr"))]
                anyhow::bail!("Automatic worktree completion requires Herdr Core")
            },
        )?;
        output(&format!(
            "Accepted {tip}; verified local main at {}; removed the checkout",
            main.head.as_deref().context("Missing verified main SHA")?,
        ));
        Ok(())
    }
}

fn fresh_completion(previous: Option<&Value>, result: &ExecutionResult, path: &Path) -> bool {
    result.exit_code == 0
        && result.checkpoint.as_ref().is_some_and(|current| {
            current["backend"] == "hc"
                && current["phase"] == "completed"
                && current["completion_seq"].as_u64().is_some()
                && previous.map_or(true, |old| {
                    old["identity"] != current["identity"]
                        || old["completion_seq"] != current["completion_seq"]
                })
                && current["cwd"]
                    .as_str()
                    .and_then(|cwd| Path::new(cwd).canonicalize().ok())
                    .as_deref()
                    == Some(path)
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn local_config_enables_closeout_only_for_a_new_run_without_an_explicit_request() {
        let temp = tempfile::tempdir().unwrap();
        let main = temp.path().join("main");
        let worktree = temp.path().join("topic");
        let local = temp.path().join("acceptance.json");
        let request = json!({
            "config_file": temp.path().join("agent.json"),
            "prompt_file": temp.path().join("prompt.md"),
            "state_directory": temp.path().join("state"),
            "identity_directory": temp.path(),
            "workdir": main
        });
        std::fs::write(
            &local,
            serde_json::to_vec(&json!({
                "worktree_path": worktree,
                "project_id": "example",
                "argv": ["verify"]
            }))
            .unwrap(),
        )
        .unwrap();

        let mut launch: ExecutionRequest = serde_json::from_value(request.clone()).unwrap();
        launch.apply_local_worktree_acceptance(&local).unwrap();
        assert_eq!(launch.workdir, worktree);
        assert_eq!(
            launch.worktree_acceptance.as_ref().unwrap().argv,
            ["verify"]
        );
        launch
            .apply_local_worktree_acceptance(Path::new("ignored"))
            .unwrap();

        let mut reconcile: ExecutionRequest = serde_json::from_value(request).unwrap();
        reconcile.reconcile_only = true;
        reconcile.apply_local_worktree_acceptance(&local).unwrap();
        assert_eq!(reconcile.workdir, main);
        assert!(reconcile.worktree_acceptance.is_none());
        reconcile.reconcile_only = false;
        assert!(reconcile
            .apply_local_worktree_acceptance(Path::new("relative"))
            .is_err());
        assert_eq!(reconcile.workdir, main);
    }

    #[test]
    fn only_a_new_completed_turn_for_this_checkout_can_start_acceptance() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().canonicalize().unwrap();
        let checkpoint = json!({
            "phase": "completed", "backend": "hc", "cwd": path,
            "identity": "owned-run", "completion_seq": 2
        });
        let mut result = ExecutionResult {
            exit_code: 0,
            checkpoint: Some(checkpoint.clone()),
        };
        assert!(fresh_completion(None, &result, &path));
        assert!(!fresh_completion(Some(&checkpoint), &result, &path));
        assert!(!fresh_completion(None, &result, &path.join("other")));
        result.exit_code = 1;
        assert!(!fresh_completion(None, &result, &path));
        result.exit_code = 0;
        result.checkpoint.as_mut().unwrap()["backend"] = json!("terminal");
        assert!(!fresh_completion(None, &result, &path));
    }
}
