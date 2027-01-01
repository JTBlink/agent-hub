//! Device-local assistant state. Never part of the portable agent launch configuration.
use super::SkillStore;
use crate::core::crypto;
use anyhow::{ensure, Result};
use rusqlite::{params, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};

// This key is stored encrypted by the same mechanism as private settings.
// A single revision covers both a dispatch intent and its corresponding UI history.
const KEY: &str = "agent_team_local_v1";
const LIMIT: usize = 8 * 1024 * 1024;

#[derive(Serialize, Deserialize)]
pub(crate) struct TeamRecord {
    pub revision: u64,
    pub data: serde_json::Value,
}

impl SkillStore {
    #[cfg(feature = "herdr")]
    pub(crate) fn agent_home(&self, member: &str) -> Result<std::path::PathBuf> {
        use anyhow::Context;
        use std::fs;
        ensure!(
            member == "coco"
                || uuid::Uuid::parse_str(member).is_ok_and(|id| id.to_string() == member),
            "Invalid agent identifier"
        );
        let record = self.read_agent_team()?.context("No Agent workspace")?;
        ensure!(
            record.data["people"].as_array().is_some_and(|people| people
                .iter()
                .any(|p| p["id"] == member && p["machine"].is_null())),
            "Local agent no longer available"
        );
        let database = self
            .conn
            .lock()
            .unwrap()
            .path()
            .context("Missing database")?
            .to_owned();
        let mut parent = std::path::Path::new(&database)
            .canonicalize()?
            .parent()
            .context("Missing data directory")?
            .to_owned();
        for part in ["agent-homes", member] {
            let child = parent.join(part);
            if let Err(e) = fs::create_dir(&child) {
                if e.kind() != std::io::ErrorKind::AlreadyExists {
                    return Err(e.into());
                }
            }
            ensure!(
                fs::symlink_metadata(&child)?.is_dir() && child.canonicalize()? == child,
                "Agent home must be a local directory"
            );
            parent = child;
        }
        Ok(parent)
    }

    fn team_record(&self, db: &rusqlite::Connection) -> Result<Option<TeamRecord>> {
        let raw: Option<String> = db
            .query_row("SELECT value FROM settings WHERE key = ?1", [KEY], |row| {
                row.get(0)
            })
            .optional()?;
        raw.map(|ciphertext| {
            let plain = crypto::decrypt(&self.secret_key, &ciphertext)?;
            Ok(serde_json::from_str(&plain)?)
        })
        .transpose()
    }

    pub(crate) fn read_agent_team(&self) -> Result<Option<TeamRecord>> {
        self.team_record(&self.conn.lock().unwrap())
    }

    /// A stale window must not start a job after another window changed the target.
    pub(crate) fn save_agent_team(&self, expected: u64, data: serde_json::Value) -> Result<u64> {
        ensure!(
            data["version"] == 1
                && data["people"].is_array()
                && data["rooms"].is_array()
                && data["runs"].is_array()
                && data["threads"].is_array(),
            "Invalid Agent workspace"
        );
        let revision = expected
            .checked_add(1)
            .ok_or_else(|| anyhow::anyhow!("Invalid revision"))?;
        let raw = serde_json::to_string(&TeamRecord { revision, data })?;
        ensure!(raw.len() <= LIMIT, "Agent workspace exceeds 8 MiB");
        let encrypted = crypto::encrypt(&self.secret_key, &raw)?;
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let current = self.team_record(&tx)?.map_or(0, |s| s.revision);
        ensure!(expected == current, "AGENT_TEAM_CONFLICT");
        tx.execute(
            "INSERT OR REPLACE INTO settings(key, value) VALUES (?1, ?2)",
            params![KEY, encrypted],
        )?;
        tx.commit()?;
        Ok(revision)
    }
}

#[cfg(test)]
mod tests;
