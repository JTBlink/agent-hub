//! Mirror an Agent's global skill deployments into its other configuration
//! homes.
//!
//! An Agent started through an account launcher, or with its own environment
//! override, reads user skills from a different home than the one AgentHub
//! deploys to. The deployment recorded in `skill_targets` stays the single
//! source of truth; every other skills directory of the same Agent gets a link
//! straight to the skill in the library. Mirrors are derived, never recorded,
//! so reconciling is idempotent and any process may run it.
//!
//! Only links that point at a skill AgentHub manages are ever replaced or
//! removed. Real directories, files and links pointing elsewhere belong to the
//! user and are reported as conflicts.
//!
//! Every reconcile holds the library lock. Each process reindexes the database
//! from sync metadata under that lock and parks every skill's `central_path`
//! on a placeholder while doing so; a reconcile reading that state would see
//! no deployed skill and remove every mirror link.

use std::{
    collections::{BTreeMap, HashMap, HashSet},
    ffi::OsStr,
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
    time::{Duration, Instant},
};

use super::{
    agent_homes, central_repo,
    path_guard::is_link_or_reparse_point,
    repo_lock::RepoLock,
    scenario_service::is_skill_path_within_root,
    skill_store::{SkillRecord, SkillStore, SkillTargetRecord},
    sync_engine::{self, ReplacePolicy, ReplaceRefused, SyncMode, TargetState},
    tool_adapters,
};

/// Serializes reconciles within one process. Separate processes converge
/// because every step re-checks what is on disk.
static RECONCILE: Mutex<()> = Mutex::new(());

const LOCK_OPERATION: &str = "mirror skill deployments";

/// How long a one-shot reconcile (after a CLI command) waits for another
/// process to release the library. Whoever holds it reconciles afterwards or,
/// for the desktop app, retries on its next tick.
const COMMAND_LOCK_WAIT: Duration = Duration::from_secs(5);

/// The other skills directories one tool's global deployments are mirrored to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct MirrorPlan {
    tool: String,
    primary: PathBuf,
    dirs: Vec<PathBuf>,
}

#[derive(Debug, Default)]
pub(crate) struct MirrorReport {
    pub linked: usize,
    pub removed: usize,
    pub conflicts: Vec<PathBuf>,
    pub failures: usize,
    /// The library was locked by another operation, so nothing was touched.
    pub busy: bool,
}

/// Bring every mirror in line with the current deployments.
pub(crate) fn reconcile(store: &SkillStore) -> MirrorReport {
    reconcile_plans(store, &plans(store), COMMAND_LOCK_WAIT)
}

/// Mirror directories for every tool that has any. A directory is skipped
/// when its configuration home is missing, when it is itself a link, when it
/// is (or resolves to) a directory any tool deploys to or scans, or when it
/// lies inside the library.
pub(crate) fn plans(store: &SkillStore) -> Vec<MirrorPlan> {
    let adapters = tool_adapters::all_tool_adapters(store);
    let occupied: HashSet<PathBuf> = adapters
        .iter()
        .flat_map(|adapter| adapter.all_scan_dirs())
        .map(|dir| identity(&dir))
        .collect();
    let library = identity(&central_repo::skills_dir());
    adapters
        .iter()
        .filter_map(|adapter| {
            let dirs: Vec<PathBuf> = agent_homes::skill_dirs(&adapter.key)
                .into_iter()
                .filter(|dir| mirrorable(dir, &occupied, &library))
                .collect();
            (!dirs.is_empty()).then(|| MirrorPlan {
                tool: adapter.key.clone(),
                primary: adapter.skills_dir(),
                dirs,
            })
        })
        .collect()
}

fn mirrorable(dir: &Path, occupied: &HashSet<PathBuf>, library: &Path) -> bool {
    if !dir.parent().is_some_and(Path::is_dir) {
        return false;
    }
    // Any reparse point counts: a linked skills directory belongs to whoever
    // set up the link.
    if fs::symlink_metadata(dir).is_ok_and(|metadata| is_link_or_reparse_point(&metadata)) {
        return false;
    }
    let dir = identity(dir);
    !occupied.contains(&dir) && !dir.starts_with(library)
}

/// The real location of `path`, or of its parent when `path` does not exist.
fn identity(path: &Path) -> PathBuf {
    fs::canonicalize(path)
        .ok()
        .or_else(|| {
            let parent = fs::canonicalize(path.parent()?).ok()?;
            Some(parent.join(path.file_name()?))
        })
        .unwrap_or_else(|| path.to_path_buf())
}

/// Reconcile `plans`, waiting up to `lock_wait` for the library lock.
pub(crate) fn reconcile_plans(
    store: &SkillStore,
    plans: &[MirrorPlan],
    lock_wait: Duration,
) -> MirrorReport {
    let mut report = MirrorReport::default();
    if plans.is_empty() {
        return report;
    }
    let _guard = RECONCILE.lock().unwrap_or_else(|error| error.into_inner());
    let _library = match RepoLock::acquire_blocking(LOCK_OPERATION, lock_wait) {
        Ok(lock) => lock,
        Err(error) => {
            log::debug!("skill mirror: deferred ({error:#})");
            report.busy = true;
            return report;
        }
    };
    let (skills, targets) = match (store.get_all_skills(), store.get_all_targets()) {
        (Ok(skills), Ok(targets)) => (skills, targets),
        (Err(error), _) | (_, Err(error)) => {
            log::warn!("skill mirror: cannot read deployments ({error})");
            report.failures += 1;
            return report;
        }
    };
    let ownership = Ownership::new(&skills);
    let sources: HashMap<&str, &Path> = skills
        .iter()
        .map(|skill| (skill.id.as_str(), Path::new(&skill.central_path)))
        .collect();
    for plan in plans {
        let desired = desired_links(plan, &targets, &sources);
        for dir in &plan.dirs {
            sync_dir(dir, &desired, &ownership, &mut report);
        }
    }
    report.log();
    report
}

/// Relative path under the primary directory → library source, for every
/// global deployment of `plan.tool` that is still in place on disk.
fn desired_links(
    plan: &MirrorPlan,
    targets: &[SkillTargetRecord],
    sources: &HashMap<&str, &Path>,
) -> BTreeMap<PathBuf, PathBuf> {
    targets
        .iter()
        .filter(|target| target.tool == plan.tool)
        .filter_map(|target| {
            let path = Path::new(&target.target_path);
            if !is_skill_path_within_root(path, &plan.primary) {
                return None;
            }
            let source = sources.get(target.skill_id.as_str())?;
            if !source.is_dir()
                || !sync_engine::matches_recorded_deployment(path, &target.mode).unwrap_or(false)
            {
                return None;
            }
            let relative = path.strip_prefix(&plan.primary).ok()?;
            Some((relative.to_path_buf(), source.to_path_buf()))
        })
        .collect()
}

fn sync_dir(
    dir: &Path,
    desired: &BTreeMap<PathBuf, PathBuf>,
    ownership: &Ownership,
    report: &mut MirrorReport,
) {
    if !desired.is_empty() {
        if let Err(error) = fs::create_dir_all(dir) {
            log::warn!("skill mirror: cannot create {} ({error})", dir.display());
            report.failures += 1;
            return;
        }
    }
    for (relative, source) in desired {
        let target = dir.join(relative);
        match link(source, &target, ownership) {
            Ok(Outcome::Current) => {}
            Ok(Outcome::Linked) => report.linked += 1,
            Ok(Outcome::Conflict) => report.conflicts.push(target),
            Err(error) => {
                log::warn!("skill mirror: cannot link {} ({error:#})", target.display());
                report.failures += 1;
            }
        }
    }
    remove_stale(dir, desired, ownership, report);
}

enum Outcome {
    Current,
    Linked,
    Conflict,
}

fn link(source: &Path, target: &Path, ownership: &Ownership) -> anyhow::Result<Outcome> {
    let policy = match sync_engine::classify_target(target, Some(source))? {
        TargetState::LinkToSource => return Ok(Outcome::Current),
        TargetState::Absent => ReplacePolicy::NoClobber,
        TargetState::ForeignLink if ownership.owns_link(target) => ReplacePolicy::Recorded {
            mode: SyncMode::Symlink.as_str(),
        },
        _ => return Ok(Outcome::Conflict),
    };
    match sync_engine::sync_skill(source, target, SyncMode::Symlink, policy) {
        Ok(SyncMode::Symlink) => Ok(Outcome::Linked),
        // A copy could never be told apart from the user's own directory
        // later, so a mirror is a link or nothing.
        Ok(SyncMode::Copy) => {
            sync_engine::remove_classified_target(target, TargetState::RealDir)?;
            anyhow::bail!("links are unavailable here")
        }
        Err(error) if error.downcast_ref::<ReplaceRefused>().is_some() => Ok(Outcome::Conflict),
        Err(error) => Err(error),
    }
}

fn remove_stale(
    dir: &Path,
    desired: &BTreeMap<PathBuf, PathBuf>,
    ownership: &Ownership,
    report: &mut MirrorReport,
) {
    let wanted: HashSet<&OsStr> = desired
        .keys()
        .filter_map(|relative| relative.components().next())
        .map(|component| component.as_os_str())
        .collect();
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.filter_map(Result::ok) {
        let path = entry.path();
        if wanted.contains(entry.file_name().as_os_str()) || !ownership.owns_link(&path) {
            continue;
        }
        match sync_engine::remove_classified_target(&path, TargetState::ForeignLink) {
            Ok(()) => report.removed += 1,
            Err(error) => {
                log::warn!("skill mirror: cannot remove {} ({error:#})", path.display());
                report.failures += 1;
            }
        }
    }
}

/// Which link destinations are skills AgentHub manages: anything inside the
/// library, or the recorded source of any skill.
struct Ownership {
    libraries: Vec<PathBuf>,
    sources: HashSet<PathBuf>,
}

impl Ownership {
    fn new(skills: &[SkillRecord]) -> Self {
        let library = central_repo::skills_dir();
        let libraries = with_real_path(library);
        let sources = skills
            .iter()
            .flat_map(|skill| with_real_path(PathBuf::from(&skill.central_path)))
            .collect();
        Self { libraries, sources }
    }

    fn owns_link(&self, path: &Path) -> bool {
        if !fs::symlink_metadata(path).is_ok_and(|metadata| metadata.file_type().is_symlink()) {
            return false;
        }
        let Ok(destination) = fs::read_link(path) else {
            return false;
        };
        let destination = match path.parent() {
            Some(parent) if destination.is_relative() => parent.join(destination),
            _ => destination,
        };
        with_real_path(destination).iter().any(|candidate| {
            self.sources.contains(candidate)
                || self
                    .libraries
                    .iter()
                    .any(|library| candidate != library && candidate.starts_with(library))
        })
    }
}

/// `path` as given, plus its resolved form when that differs.
fn with_real_path(path: PathBuf) -> Vec<PathBuf> {
    match fs::canonicalize(&path) {
        Ok(real) if real != path => vec![path, real],
        _ => vec![path],
    }
}

impl MirrorReport {
    fn log(&self) {
        if self.linked > 0 || self.removed > 0 {
            log::info!(
                "skill mirror: linked {}, removed {}",
                self.linked,
                self.removed
            );
        }
        for conflict in &self.conflicts {
            log::warn!(
                "skill mirror: kept {}: not a link AgentHub manages",
                conflict.display()
            );
        }
    }
}

/// How often the watcher looks for new or removed mirror directories while
/// nothing else changed. Planning reads settings and lists launcher accounts,
/// so it does not run on every watcher tick.
const PLAN_REFRESH: Duration = Duration::from_secs(30);

/// When the desktop file watcher should reconcile: once at start, whenever a
/// mirrored tool's deployment directory changes or another process writes
/// the database, and whenever the set of mirror directories changes (for
/// example after logging in to a new launcher account).
pub(crate) struct MirrorWatch {
    dirty: bool,
    plans: Vec<MirrorPlan>,
    planned_at: Option<Instant>,
}

impl MirrorWatch {
    pub(crate) fn new() -> Self {
        Self {
            dirty: true,
            plans: Vec::new(),
            planned_at: None,
        }
    }

    pub(crate) fn observe(&mut self, paths: &[PathBuf]) {
        if paths.iter().any(|path| {
            self.plans
                .iter()
                .any(|plan| path.starts_with(&plan.primary))
        }) {
            self.dirty = true;
        }
    }

    pub(crate) fn mark_dirty(&mut self) {
        self.dirty = true;
    }

    pub(crate) fn tick(&mut self, store: &SkillStore) {
        let now = Instant::now();
        if self.plan_due(now) {
            self.replan(plans(store), now);
        }
        if std::mem::take(&mut self.dirty) {
            // Never wait here: the watcher loop serves the whole app. A busy
            // library is retried on the next tick.
            self.dirty = reconcile_plans(store, &self.plans, Duration::ZERO).busy;
        }
    }

    fn plan_due(&self, now: Instant) -> bool {
        self.dirty
            || self
                .planned_at
                .map_or(true, |at| now.duration_since(at) >= PLAN_REFRESH)
    }

    fn replan(&mut self, plans: Vec<MirrorPlan>, now: Instant) {
        if plans != self.plans {
            self.plans = plans;
            self.dirty = true;
        }
        self.planned_at = Some(now);
    }
}

#[cfg(test)]
#[path = "tests/skill_mirror.rs"]
mod tests;
