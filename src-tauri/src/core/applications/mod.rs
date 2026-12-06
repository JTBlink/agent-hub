//! Application catalog, target inventory and execution history.
#[cfg(feature = "herdr")]
mod agent;
#[cfg(feature = "herdr")]
pub(crate) mod build_tools;
mod catalog;
mod install;
mod inventory;
#[cfg(feature = "herdr")]
pub(crate) mod permit;
mod target;

use self::{
    catalog::Application,
    target::{Installed, Target},
};
use crate::core::{log_sanitize, skill_store::SkillStore};
use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, sync::Mutex};

const HISTORY_KEY: &str = "applications.history";
static ACTIVE: Mutex<()> = Mutex::new(());
static HISTORY: Mutex<()> = Mutex::new(());

#[derive(Debug)]
struct Unverified(String);

impl std::fmt::Display for Unverified {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(&self.0)
    }
}
impl std::error::Error for Unverified {}

#[derive(Copy, Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Action {
    Install,
    Upgrade,
}

#[derive(Copy, Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Mode {
    Direct,
    Agent,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub(crate) struct Change {
    pub target_id: String,
    pub app_id: String,
    pub action: Action,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub(crate) struct Record {
    pub change: Change,
    pub target_name: String,
    pub app_name: String,
    pub status: String,
    pub details: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub installed: Option<Installed>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub(crate) struct Batch {
    pub id: String,
    pub started_at: i64,
    pub mode: Mode,
    #[serde(default = "default_session")]
    pub session: String,
    pub records: Vec<Record>,
}

#[derive(Serialize)]
pub(crate) struct MachineApplications {
    pub target: Target,
    pub installed: BTreeMap<String, Installed>,
    pub error: Option<String>,
    pub checking_versions: bool,
}

#[derive(Serialize)]
pub(crate) struct Overview {
    pub catalog: Vec<Application>,
    pub machines: Vec<MachineApplications>,
    pub remote_error: Option<String>,
    pub agent: Option<String>,
    pub sessions: Vec<String>,
}

fn default_session() -> String {
    "default".into()
}

fn session_choices() -> Vec<String> {
    #[allow(unused_mut)]
    let mut sessions = vec!["default".into()];
    #[cfg(feature = "herdr")]
    sessions.extend(
        crate::core::herdr::hc::sessions::named()
            .into_iter()
            .map(|name| format!("hc:{name}")),
    );
    sessions
}

#[derive(Serialize)]
#[serde(tag = "stage", rename_all = "snake_case")]
pub(crate) enum InventoryProgress<'a> {
    Catalog { overview: &'a Overview },
    Machine { machine: &'a MachineApplications },
}

pub(crate) fn overview(
    store: &SkillStore,
    session: &str,
    check_updates: bool,
    target_id: Option<&str>,
    mut on_progress: impl FnMut(InventoryProgress<'_>),
) -> Result<Overview> {
    let catalog = catalog::load(store)?;
    ensure!(
        session.len() <= 68
            && (session == "default"
                || session
                    .strip_prefix("hc:")
                    .is_some_and(|name| !name.is_empty()
                        && name.bytes().all(|byte| byte.is_ascii_alphanumeric()
                            || matches!(byte, b'-' | b'_' | b'.')))),
        "Invalid Herdr Core session"
    );
    let mut overview = Overview {
        catalog,
        machines: Vec::new(),
        remote_error: None,
        agent: target::default_agent(),
        sessions: session_choices(),
    };
    if let Some(id) = target_id {
        overview.machines = vec![inventory::scan_target(
            store,
            session,
            &overview.catalog,
            check_updates,
            id,
        )?];
        return Ok(overview);
    }
    on_progress(InventoryProgress::Catalog {
        overview: &overview,
    });
    (overview.machines, overview.remote_error) = inventory::scan(
        store,
        session,
        &overview.catalog,
        check_updates,
        |machine| {
            on_progress(InventoryProgress::Machine { machine });
        },
    )?;
    Ok(overview)
}

pub(crate) fn configure(store: &SkillStore, text: Option<&str>) -> Result<Vec<Application>> {
    match text {
        Some(text) => catalog::save(store, text),
        None => catalog::reset(store),
    }
}

pub(crate) fn history(store: &SkillStore) -> Result<Vec<Batch>> {
    let guard = HISTORY.lock().unwrap_or_else(|error| error.into_inner());
    let mut batches = read_history(store)?;
    if let Ok(_idle) = ACTIVE.try_lock() {
        for item in batches.iter_mut().flat_map(|batch| &mut batch.records) {
            if matches!(item.status.as_str(), "pending" | "running") {
                item.status = "unknown".into();
                item.details =
                    "Execution was interrupted. Check the installed version before retrying."
                        .into();
            }
        }
    }
    drop(guard);
    Ok(batches)
}

fn read_history(store: &SkillStore) -> Result<Vec<Batch>> {
    store
        .get_setting(HISTORY_KEY)?
        .map(|text| serde_json::from_str(&text).context("Invalid application execution history"))
        .unwrap_or_else(|| Ok(Vec::new()))
}

fn publish(store: &SkillStore, batch: &Batch) -> Result<()> {
    let _guard = HISTORY.lock().unwrap_or_else(|error| error.into_inner());
    let mut batches = read_history(store)?;
    batches.retain(|previous| previous.id != batch.id);
    batches.insert(0, batch.clone());
    batches.truncate(35);
    store.set_setting(HISTORY_KEY, &serde_json::to_string(&batches)?)?;
    Ok(())
}

pub(crate) fn execute(
    store: &SkillStore,
    session: &str,
    changes: Vec<Change>,
    mode: Mode,
) -> Result<Batch> {
    if mode == Mode::Agent {
        ensure!(
            cfg!(feature = "herdr"),
            "Agent installation and upgrades require Herdr Core"
        );
    }
    let _active = ACTIVE
        .try_lock()
        .map_err(|_| anyhow::anyhow!("An application batch is already running"))?;
    ensure!(
        !changes.is_empty() && changes.len() <= 128,
        "Expected 1 to 128 application operations"
    );
    let mut seen = std::collections::HashSet::new();
    ensure!(
        changes
            .iter()
            .all(|item| seen.insert((&item.target_id, &item.app_id))),
        "Duplicate application operation"
    );
    let apps = catalog::load(store)?;
    let mut targets = if changes.iter().all(|change| change.target_id == "local") {
        vec![target::local()]
    } else {
        target::list(session).0
    };
    for machine in &mut targets {
        if changes.iter().any(|change| change.target_id == machine.id) {
            let _ = target::platform(machine, session);
        }
    }
    let records = changes
        .into_iter()
        .map(|change| Record {
            target_name: targets
                .iter()
                .find(|item| item.id == change.target_id)
                .map(|item| item.name.clone())
                .unwrap_or_else(|| change.target_id.clone()),
            app_name: apps
                .iter()
                .find(|app| app.id == change.app_id)
                .map(|app| app.name.clone())
                .unwrap_or_else(|| change.app_id.clone()),
            change,
            status: "pending".into(),
            details: String::new(),
            installed: None,
        })
        .collect();
    let mut batch = Batch {
        id: uuid::Uuid::new_v4().simple().to_string(),
        started_at: chrono::Utc::now().timestamp_millis(),
        mode,
        session: session.to_owned(),
        records,
    };
    publish(store, &batch)?;
    #[cfg(feature = "herdr")]
    if mode == Mode::Agent {
        run_agent_batch(store, &targets, &apps, &mut batch)?;
        return Ok(batch);
    }
    for index in 0..batch.records.len() {
        batch.records[index].status = "running".into();
        publish(store, &batch)?;
        let change = &batch.records[index].change;
        let result = run_one(store, session, &targets, &apps, change);
        record_result(&mut batch.records[index], result);
        publish(store, &batch)?;
    }
    Ok(batch)
}

struct OperationOutcome {
    details: String,
    installed: Installed,
}

fn record_result(record: &mut Record, result: Result<OperationOutcome>) {
    let (status, details) = match result {
        Ok(outcome) => {
            let mut installed = outcome.installed;
            installed.available = None;
            installed.upgrade_download_url = None;
            record.installed = Some(installed);
            ("success", outcome.details)
        }
        Err(error) if error.is::<Unverified>() => ("unknown", format!("{error:#}")),
        Err(error) => ("failed", format!("{error:#}")),
    };
    record.status = status.into();
    record.details = log_sanitize::sanitize(&details)
        .chars()
        .take(3000)
        .collect();
}

fn application_target<'a>(
    targets: &'a [Target],
    apps: &'a [Application],
    change: &Change,
) -> Result<(&'a Target, &'a Application)> {
    let target = targets
        .iter()
        .find(|target| target.id == change.target_id)
        .context("The target machine is no longer registered")?;
    ensure!(target.online, "The target machine is offline");
    let app = apps
        .iter()
        .find(|app| app.id == change.app_id)
        .context("The application is no longer in the catalog")?;
    Ok((target, app))
}

#[cfg(feature = "herdr")]
fn run_agent_batch(
    store: &SkillStore,
    targets: &[Target],
    apps: &[Application],
    batch: &mut Batch,
) -> Result<()> {
    let mut prepared = Vec::new();
    for (index, record) in batch.records.iter_mut().enumerate() {
        let prepare = || -> Result<_> {
            let (target, app) = application_target(targets, apps, &record.change)?;
            let installed = target::probe(target, &batch.session, app);
            let (available, source) = match record.change.action {
                Action::Install => {
                    let os = target
                        .os
                        .as_deref()
                        .context("The target operating system is unknown")?;
                    (None, app.recipes.get(os)
                        .context("No installation method is configured for the target operating system")?.source())
                }
                Action::Upgrade => {
                    let installed = installed
                        .as_ref()
                        .context("The application could not be detected on the target")?;
                    let (available, source) = inventory::available_update(
                        store,
                        &batch.session,
                        &target.id,
                        &app.id,
                        installed,
                    )?
                    .context("No verified update is available. Check versions again.")?;
                    (Some(available), source)
                }
            };
            Ok(agent::Operation {
                target,
                app,
                action: record.change.action,
                available,
                source,
                installed,
                job_id: format!("{}-{index}", batch.id),
            })
        };
        match prepare() {
            Ok(mut operation) => {
                if operation.action == Action::Install {
                    if let Some(installed) = operation.installed.take() {
                        record_result(
                            record,
                            Ok(OperationOutcome {
                                details: "Already installed. No installation started.".into(),
                                installed,
                            }),
                        );
                        continue;
                    }
                }
                record.status = "running".into();
                prepared.push((operation, index));
            }
            Err(error) => record_result(record, Err(error)),
        }
    }
    publish(store, batch)?;
    if prepared.is_empty() {
        return Ok(());
    }
    let (operations, pending): (Vec<_>, Vec<_>) = prepared.into_iter().unzip();
    match agent::execute_many(&batch.session, &operations) {
        Ok(results) => {
            for ((operation, index), result) in operations.iter().zip(pending).zip(results) {
                let verified = result.and_then(|output| {
                    let installed = target::probe(operation.target, &batch.session, operation.app)
                        .ok_or_else(|| {
                            Unverified(
                                "The installed application could not be verified after the operation"
                                    .into(),
                            )
                        })?;
                    let version = installed
                        .version
                        .as_deref()
                        .unwrap_or("version unavailable");
                    let details = if let Some(expected) = &operation.available {
                        let before = operation
                            .installed
                            .as_ref()
                            .and_then(|value| value.version.as_deref());
                        verify_upgrade_version(before, expected, version)
                            .map_err(|error| Unverified(format!("{error}\n{output}")))?;
                        format!("Verified upgrade: {version}\n{output}")
                    } else {
                        format!("Verified installation: {version}\n{output}")
                    };
                    Ok(OperationOutcome { details, installed })
                });
                record_result(&mut batch.records[index], verified);
                publish(store, batch)?;
            }
        }
        Err(error) => {
            for index in pending {
                record_result(&mut batch.records[index], Err(anyhow::anyhow!("{error:#}")));
            }
            publish(store, batch)?;
        }
    }
    Ok(())
}

fn verify_upgrade_version(previous: Option<&str>, expected: &str, observed: &str) -> Result<()> {
    fn normalize(value: &str) -> &str {
        value
            .split(',')
            .next()
            .unwrap_or_default()
            .trim()
            .trim_start_matches('v')
    }
    let (expected_version, observed_version) = (normalize(expected), normalize(observed));
    ensure!(
        previous.map(normalize) != Some(observed_version),
        "Installed version unchanged: {observed}"
    );
    let meets_target = match (
        semver::Version::parse(expected_version),
        semver::Version::parse(observed_version),
    ) {
        (Ok(expected), Ok(observed)) => observed >= expected,
        _ => !expected_version.is_empty() && expected_version == observed_version,
    };
    ensure!(
        meets_target,
        "Installed version {observed} did not reach target {expected}"
    );
    Ok(())
}

fn run_one(
    store: &SkillStore,
    session: &str,
    targets: &[Target],
    apps: &[Application],
    change: &Change,
) -> Result<OperationOutcome> {
    let (target, app) = application_target(targets, apps, change)?;
    let before = target::probe(target, session, app);
    if let (Action::Install, Some(installed)) = (change.action, before.as_ref()) {
        return Ok(OperationOutcome {
            details: "Already installed. No installation started.".into(),
            installed: installed.clone(),
        });
    }
    let target_version = if change.action == Action::Upgrade {
        let installed = before
            .as_ref()
            .context("The application could not be detected. Check the target before upgrading.")?;
        let (available, _) = inventory::available_update(
            store, session, &target.id, &app.id, installed,
        )?
        .context("The current installation has no verified update. Check versions again.")?;
        Some(available)
    } else {
        None
    };
    let output = install::apply(store, target, session, app, change.action, before.as_ref())?;
    let after = target::probe(target, session, app).ok_or_else(|| {
        Unverified(
            "The installer returned, but the installed application could not be verified".into(),
        )
    })?;
    let version = after.version.as_deref().unwrap_or("version unavailable");
    let verification = if let Some(expected) = target_version {
        verify_upgrade_version(
            before.as_ref().and_then(|value| value.version.as_deref()),
            &expected,
            version,
        )
        .map_err(|error| Unverified(format!("{error}\n{output}")))?;
        format!("Verified upgrade: {version}")
    } else {
        format!("Verified installation: {version}")
    };
    Ok(OperationOutcome {
        details: format!("{verification}\n{output}"),
        installed: after,
    })
}

#[cfg(test)]
mod verification_tests {
    use super::verify_upgrade_version;

    #[test]
    fn a_changed_version_only_succeeds_when_it_reaches_the_target() {
        assert!(verify_upgrade_version(Some("1.0.0"), "1.2.0", "1.1.0").is_err());
        assert!(verify_upgrade_version(Some("1.0.0"), "1.2.0", "1.2.0").is_ok());
        assert!(verify_upgrade_version(Some("1.0.0"), "1.2.0", "1.3.0").is_ok());
        assert!(verify_upgrade_version(Some("1.0.0"), "1.2.0,123", "1.2.0").is_ok());
    }
}
