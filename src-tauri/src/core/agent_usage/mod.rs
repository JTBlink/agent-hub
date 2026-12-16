//! Subscription quota queries, independent of projects, terminals and Skill storage.
//! Secrets stay in provider adapters; only quota snapshots cross the IPC boundary.
mod claude;
mod codex;
mod credentials;
mod reclaude;
mod reset;
mod subscription;
pub use reset::{ResetOutcome, ResetResult};

use serde::Serialize;
use std::{
    future::Future,
    time::{Duration, Instant},
};
use tokio::sync::Mutex;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum UsageProvider {
    Claude,
    Codex,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum UsageStatus {
    Ready,
    NotInstalled,
    SignedOut,
    Unsupported,
    CredentialsUnavailable,
    AuthExpired,
    PermissionDenied,
    RateLimited,
    NetworkError,
    InvalidResponse,
    NoData,
    QueryFailed,
}

#[derive(Clone, Debug, Serialize)]
pub struct UsageWindow {
    pub key: String,
    pub used_percent: f64,
    /// Unix seconds, matching provider reset timestamps.
    pub resets_at: Option<i64>,
    pub window_minutes: Option<u64>,
}

#[derive(Clone, Debug, Serialize)]
pub struct ResetCredit {
    pub id: Option<String>,
    pub reset_type: String,
    pub title: Option<String>,
    pub expires_at: Option<i64>,
}

#[derive(Clone, Debug, Serialize)]
pub struct ResetCredits {
    pub available_count: u64,
    /// None means the service returned only the count; rows may be capped.
    pub credits: Option<Vec<ResetCredit>>,
}

#[derive(Clone, Debug, Serialize)]
pub struct SubscriptionPeriod {
    pub active_until: i64,
    pub last_checked_at: Option<i64>,
}

#[derive(Clone, Debug, Serialize)]
pub struct ProviderUsage {
    pub provider: UsageProvider,
    pub status: UsageStatus,
    pub windows: Vec<UsageWindow>,
    pub reset_credits: Option<ResetCredits>,
    pub subscription: Option<SubscriptionPeriod>,
    pub updated_at: i64,
    pub retry_after_seconds: Option<u64>,
}

impl ProviderUsage {
    fn empty(provider: UsageProvider, status: UsageStatus) -> Self {
        Self {
            provider,
            status,
            windows: Vec::new(),
            reset_credits: None,
            subscription: None,
            updated_at: chrono::Utc::now().timestamp(),
            retry_after_seconds: None,
        }
    }

    fn ready(provider: UsageProvider, windows: Vec<UsageWindow>) -> Self {
        let status = if windows.is_empty() {
            UsageStatus::NoData
        } else {
            UsageStatus::Ready
        };
        Self {
            windows,
            ..Self::empty(provider, status)
        }
    }
}

struct CachedUsage {
    snapshot: ProviderUsage,
    checked_at: Instant,
    proxy: Option<String>,
}

/// One cache/lock per provider merges concurrent windows and manual refreshes.
/// Nothing is persisted or placed in the portable backup.
#[derive(Default)]
pub struct AgentUsage {
    claude: Mutex<Option<CachedUsage>>,
    codex: Mutex<Option<CachedUsage>>,
}

impl AgentUsage {
    /// Serialize redemption with Codex queries and replace the cached quota immediately.
    pub async fn consume_reset(
        &self,
        idempotency_key: String,
        credit_id: Option<String>,
        proxy: Option<String>,
    ) -> Result<ResetResult, UsageStatus> {
        let mut cache = self.codex.lock().await;
        let result = reset::consume(idempotency_key, credit_id, proxy.as_deref()).await;
        // Even an interrupted response may have consumed a credit. Do not serve stale data.
        *cache = result
            .as_ref()
            .ok()
            .and_then(|result| result.snapshot.clone())
            .map(|snapshot| CachedUsage {
                snapshot,
                checked_at: Instant::now(),
                proxy,
            });
        result
    }

    pub async fn query(&self, refresh: bool, proxy: Option<String>) -> Vec<ProviderUsage> {
        let proxy = proxy.as_deref();
        let (claude, codex) = tokio::join!(
            cached_query(&self.claude, refresh, proxy, || claude::query(proxy)),
            cached_query(&self.codex, refresh, proxy, || codex::query(proxy)),
        );
        vec![claude, codex]
    }
}

async fn cached_query<F, Fut>(
    cache: &Mutex<Option<CachedUsage>>,
    refresh: bool,
    proxy: Option<&str>,
    fetch: F,
) -> ProviderUsage
where
    F: FnOnce() -> Fut,
    Fut: Future<Output = ProviderUsage>,
{
    let mut cached = cache.lock().await;
    if let Some(entry) = cached.as_ref() {
        let transient = matches!(
            entry.snapshot.status,
            UsageStatus::NetworkError | UsageStatus::QueryFailed | UsageStatus::InvalidResponse
        );
        let minimum = if refresh || transient { 15 } else { 120 };
        let rate_limited = entry.snapshot.status == UsageStatus::RateLimited;
        let cooldown = if rate_limited { 300 } else { 0 };
        let ttl = minimum.max(entry.snapshot.retry_after_seconds.unwrap_or(cooldown));
        if (entry.proxy.as_deref() == proxy || rate_limited)
            && entry.checked_at.elapsed() < Duration::from_secs(ttl)
        {
            return entry.snapshot.clone();
        }
    }
    let snapshot = fetch().await;
    *cached = Some(CachedUsage {
        snapshot: snapshot.clone(),
        checked_at: Instant::now(),
        proxy: proxy.map(str::to_owned),
    });
    snapshot
}

fn valid_percent(value: &serde_json::Value) -> Option<f64> {
    value
        .as_f64()
        .filter(|n| n.is_finite() && *n >= 0.0 && *n <= 100.0)
}

#[cfg(test)]
mod tests;
