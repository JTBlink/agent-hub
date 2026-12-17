use super::vendor::{VendorRules, DEFAULT_DIRECTORIES};
use crate::core::{
    skill_store::SkillStore,
    task_browser::{Provider, TaskFailure},
};
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};

// Each request runs a platform CLI process, so scans are latency-bound rather than CPU-bound.
const DEFAULT_CONCURRENCY: usize = 4;
const MAX_CONCURRENCY: usize = 8;
const MAX_DIRECTORIES: usize = 64;
const MAX_DIRECTORY_LENGTH: usize = 100;

#[derive(Clone, Copy, Default, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
enum Schedule {
    SixHours,
    #[default]
    Daily,
    Paused,
}

/// Per-platform refresh interval, maximum number of simultaneous requests, and the directory
/// names whose changes count as third-party code.
#[derive(Clone, Deserialize, Serialize)]
pub struct SyncSettings {
    schedule: Schedule,
    pub(super) concurrency: usize,
    #[serde(default = "default_directories")]
    pub(super) vendor_directories: Vec<String>,
}

fn default_directories() -> Vec<String> {
    DEFAULT_DIRECTORIES
        .iter()
        .map(|name| (*name).to_owned())
        .collect()
}

impl Default for SyncSettings {
    fn default() -> Self {
        Self {
            schedule: Schedule::default(),
            concurrency: DEFAULT_CONCURRENCY,
            vendor_directories: default_directories(),
        }
    }
}

impl SyncSettings {
    pub(super) fn vendor_rules(&self) -> VendorRules {
        VendorRules::new(&self.vendor_directories)
    }
}

#[derive(Deserialize)]
#[serde(untagged)]
enum StoredSettings {
    Current(SyncSettings),
    Legacy(Schedule),
}

fn settings_key(provider: Provider) -> &'static str {
    match provider {
        Provider::Github => "contributions_github",
        Provider::Gitlab => "contributions_gitlab",
    }
}

fn read(store: &SkillStore, provider: Provider) -> anyhow::Result<Option<SyncSettings>> {
    let Some(value) = store.get_setting(settings_key(provider))? else {
        return Ok(None);
    };
    let settings = match serde_json::from_str(&value)? {
        // Stored values may predate the current range, so keep them within it.
        StoredSettings::Current(settings) => SyncSettings {
            concurrency: settings.concurrency.clamp(1, MAX_CONCURRENCY),
            ..settings
        },
        StoredSettings::Legacy(schedule) => SyncSettings {
            schedule,
            ..SyncSettings::default()
        },
    };
    Ok(Some(settings))
}

/// Read local sync settings without starting a contribution scan.
pub fn load(store: &SkillStore, provider: Provider) -> Result<SyncSettings, TaskFailure> {
    provider.require()?;
    Ok(read(store, provider)?.unwrap_or_default())
}

/// Save settings for the next scan in a single local write.
pub fn save(
    store: &SkillStore,
    provider: Provider,
    settings: SyncSettings,
) -> Result<(), TaskFailure> {
    provider.require()?;
    if !(1..=MAX_CONCURRENCY).contains(&settings.concurrency) {
        return Err(TaskFailure::new(
            "invalid_input",
            format!("Contribution sync concurrency must be between 1 and {MAX_CONCURRENCY}"),
        ));
    }
    let names = &settings.vendor_directories;
    if names.len() > MAX_DIRECTORIES
        || names.iter().any(|name| {
            let name = name.trim();
            name.is_empty()
                || name.len() > MAX_DIRECTORY_LENGTH
                || name.contains(['/', '\\'])
                || name.chars().any(char::is_control)
        })
    {
        return Err(TaskFailure::new(
            "invalid_input",
            format!(
                "Third-party directories must be up to {MAX_DIRECTORIES} plain directory names"
            ),
        ));
    }
    store.set_setting(
        settings_key(provider),
        &serde_json::to_string(&settings).map_err(anyhow::Error::from)?,
    )?;
    Ok(())
}

fn last_attempt_key(provider: Provider) -> String {
    format!("{}_last_attempt", settings_key(provider))
}

pub(super) fn mark_attempt(
    store: &SkillStore,
    provider: Provider,
    now: DateTime<Utc>,
) -> anyhow::Result<()> {
    store.set_setting(&last_attempt_key(provider), &now.to_rfc3339())
}

/// Whether the scheduled sync should run now.
pub(super) fn due(store: &SkillStore, provider: Provider) -> bool {
    let Ok(configured) = read(store, provider) else {
        return false;
    };
    let last = store
        .get_setting(&last_attempt_key(provider))
        .ok()
        .flatten()
        .and_then(|value| DateTime::parse_from_rfc3339(&value).ok());
    if configured.is_none() && last.is_none() {
        return false;
    }
    let delay = match configured.unwrap_or_default().schedule {
        Schedule::SixHours => Duration::hours(6),
        Schedule::Daily => Duration::days(1),
        Schedule::Paused => return false,
    };
    last.map_or(true, |last| Utc::now().signed_duration_since(last) >= delay)
}

#[cfg(all(test, feature = "github", feature = "gitlab"))]
#[path = "tests/settings.rs"]
mod tests;
