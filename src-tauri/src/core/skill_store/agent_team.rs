//! Device-local assistant state. Never part of the portable agent launch configuration.
mod group_tasks;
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
            "Invalid Bot identifier"
        );
        let record = self.read_agent_team()?.context("No Bot workspace")?;
        ensure!(
            record.data["people"].as_array().is_some_and(|people| people
                .iter()
                .any(|p| p["id"] == member && p["machine"].is_null())),
            "Local Bot no longer available"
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
                "Bot home must be a local directory"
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

    #[cfg(all(unix, feature = "companion-cli", feature = "herdr"))]
    pub(crate) fn native_receipt(&self, id: uuid::Uuid) -> Result<Option<serde_json::Value>> {
        let raw: Option<String> = self
            .conn
            .lock()
            .unwrap()
            .query_row(
                "SELECT value FROM settings WHERE key=?1",
                [format!("agent_native_local_{id}")],
                |r| r.get(0),
            )
            .optional()?;
        raw.map(|cipher| {
            Ok(serde_json::from_str(&crypto::decrypt(
                &self.secret_key,
                &cipher,
            )?)?)
        })
        .transpose()
    }
    #[cfg(all(unix, feature = "companion-cli", feature = "herdr"))]
    pub(crate) fn save_native_receipt(
        &self,
        id: uuid::Uuid,
        view: &serde_json::Value,
    ) -> Result<()> {
        let encrypted = crypto::encrypt(&self.secret_key, &serde_json::to_string(view)?)?;
        let db = self.conn.lock().unwrap();
        let external = matches!(view["origin"].as_str(), Some("remote" | "automation"));
        if external
            || self
                .team_record(&db)?
                .is_some_and(|r| native_ids(&r.data).contains(&id.to_string()))
        {
            db.execute(
                "INSERT OR REPLACE INTO settings(key,value) VALUES (?1,?2)",
                params![format!("agent_native_local_{id}"), encrypted],
            )?;
        }
        Ok(())
    }
    /// A stale window must not start a job after another window changed the target.
    pub(crate) fn save_agent_team(&self, expected: u64, data: serde_json::Value) -> Result<u64> {
        ensure!(
            data["version"] == 1
                && data["people"].is_array()
                && data["rooms"].is_array()
                && data["runs"].is_array()
                && data["threads"].is_array(),
            "Invalid Bot workspace"
        );
        let revision = expected
            .checked_add(1)
            .ok_or_else(|| anyhow::anyhow!("Invalid revision"))?;
        let retained = native_ids(&data);
        let record = TeamRecord { revision, data };
        let raw = serde_json::to_string(&record)?;
        ensure!(raw.len() <= LIMIT, "Bot workspace exceeds 8 MiB");
        let encrypted = crypto::encrypt(&self.secret_key, &raw)?;
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let previous = self.team_record(&tx)?;
        let current = previous.as_ref().map_or(0, |r| r.revision);
        ensure!(expected == current, "AGENT_TEAM_CONFLICT");
        group_tasks::validate_new_tasks(previous.as_ref().map(|old| &old.data), &record.data)?;
        if let Some(old) = previous {
            for id in native_ids(&old.data).difference(&retained) {
                tx.execute(
                    "DELETE FROM settings WHERE key=?1",
                    [format!("agent_native_local_{id}")],
                )?;
            }
        }
        tx.execute(
            "INSERT OR REPLACE INTO settings(key, value) VALUES (?1, ?2)",
            params![KEY, encrypted],
        )?;
        tx.commit()?;
        Ok(revision)
    }
}

fn native_ids(data: &serde_json::Value) -> std::collections::HashSet<String> {
    data["threads"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|th| th["messages"].as_array().into_iter().flatten())
        .filter_map(|m| m["deliveries"].as_array())
        .flatten()
        .filter(|row| row["native"] == true)
        .filter_map(|row| row["id"].as_str().map(String::from))
        .collect()
}
#[cfg(test)]
mod tests;
