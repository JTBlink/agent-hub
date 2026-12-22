use super::SkillStore;
use crate::core::crypto;
use anyhow::Result;
use rusqlite::{params, OptionalExtension};

const PROXY_URL: &str = "proxy_url";
pub(crate) const PROXY_ENABLED_SETTING: &str = "proxy_enabled";
const SENSITIVE_KEYS: &[&str] = &[PROXY_URL, "git_backup_remote_url"];

impl SkillStore {
    /// Return the effective app proxy. Older settings enable any saved address.
    pub fn proxy_url(&self) -> Option<String> {
        let raw: String = self
            .conn
            .lock()
            .unwrap()
            .query_row(
                "SELECT value FROM settings WHERE key = ?1 AND NOT EXISTS
                     (SELECT 1 FROM settings WHERE key = ?2 AND value = 'false')",
                params![PROXY_URL, PROXY_ENABLED_SETTING],
                |row| row.get(0),
            )
            .ok()?;
        self.decode_setting(PROXY_URL, raw)
            .ok()
            .filter(|value| !value.is_empty())
    }

    /// Query a non-secret setting without initializing or migrating the skill library.
    #[cfg(all(
        feature = "herdr",
        feature = "companion-cli",
        feature = "fleet-monitor"
    ))]
    pub(crate) fn read_public_setting(path: &std::path::Path, key: &str) -> Result<Option<String>> {
        anyhow::ensure!(!SENSITIVE_KEYS.contains(&key), "Expected a public setting");
        if !path.try_exists()? {
            return Ok(None);
        }
        let conn = rusqlite::Connection::open_with_flags(
            path,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
        )?;
        Self::raw_setting(&conn, key)
    }

    fn raw_setting(conn: &rusqlite::Connection, key: &str) -> Result<Option<String>> {
        Ok(conn
            .query_row("SELECT value FROM settings WHERE key = ?1", [key], |row| {
                row.get(0)
            })
            .optional()?)
    }

    /// A Core registration can be removed without ever opening the desktop store.
    #[cfg(feature = "herdr")]
    pub(crate) fn remove_machine_pin(
        path: &std::path::Path,
        source: &str,
        id: &str,
        session: Option<&str>,
    ) -> Result<()> {
        if !path.try_exists()? {
            return Ok(());
        }
        let mut conn = rusqlite::Connection::open_with_flags(
            path,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE,
        )?;
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let key = format!("herdr_machine_pins:{source}");
        if let Some(value) = Self::raw_setting(&tx, &key)? {
            // Same identity as useMachinePins. Keep [] to prevent legacy re-import.
            let identity = serde_json::to_string(&(id, session))?;
            let mut pins: Vec<String> = serde_json::from_str(&value)?;
            let previous = pins.len();
            pins.retain(|pin| pin != &identity);
            if previous != pins.len() {
                tx.execute(
                    "UPDATE settings SET value = ?2 WHERE key = ?1",
                    params![key, serde_json::to_string(&pins)?],
                )?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn get_setting(&self, key: &str) -> Result<Option<String>> {
        let raw = Self::raw_setting(&self.conn.lock().unwrap(), key)?;
        raw.map(|value| self.decode_setting(key, value)).transpose()
    }

    fn decode_setting(&self, key: &str, value: String) -> Result<String> {
        if !SENSITIVE_KEYS.contains(&key) {
            return Ok(value);
        }
        if crypto::is_encrypted(&value) {
            return crypto::decrypt(&self.secret_key, &value);
        }
        // Upgrade plaintext settings without overwriting a concurrent save.
        let encrypted = crypto::encrypt(&self.secret_key, &value)?;
        self.conn.lock().unwrap().execute(
            "UPDATE settings SET value = ?2 WHERE key = ?1 AND value = ?3",
            params![key, encrypted, value],
        )?;
        Ok(value)
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<()> {
        let stored = if SENSITIVE_KEYS.contains(&key) {
            crypto::encrypt(&self.secret_key, value)?
        } else {
            value.to_string()
        };
        self.conn.lock().unwrap().execute(
            "INSERT OR REPLACE INTO settings (key, value) VALUES (?1, ?2)",
            params![key, stored],
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests;
