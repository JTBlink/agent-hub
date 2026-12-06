//! Account for native Codex requests. Cumulative counters can diverge across
//! rate limits, retries and compaction, so prefer the individual request.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::Value;

use super::{TokenUsage, DAY_MS};

#[derive(Clone, Copy, Default, PartialEq, Eq)]
struct Counters {
    input: Option<u64>,
    output: Option<u64>,
    cached: Option<u64>,
    reasoning: Option<u64>,
    reported_total: Option<u64>,
}

impl Counters {
    fn read(value: &Value) -> Option<Self> {
        let counters = Self {
            input: value["input_tokens"].as_u64(),
            output: value["output_tokens"].as_u64(),
            cached: value["cached_input_tokens"]
                .as_u64()
                .or_else(|| value["cache_read_input_tokens"].as_u64()),
            reasoning: value["reasoning_output_tokens"].as_u64(),
            reported_total: value["total_tokens"].as_u64(),
        };
        (counters != Self::default()).then_some(counters)
    }

    fn split(self) -> Option<TokenUsage> {
        let input = self.input?;
        Some(TokenUsage {
            input,
            output: self.output?,
            cached_input: self.cached.map(|cached| cached.min(input)),
        })
    }

    fn total(self) -> u64 {
        self.split()
            .map(TokenUsage::total)
            .or(self.reported_total)
            .unwrap_or_else(|| {
                self.input
                    .unwrap_or_default()
                    .saturating_add(self.output.unwrap_or_default())
            })
    }

    fn since(self, baseline: Self) -> Self {
        let prior = baseline.high_water_total();
        let has_split_baseline = baseline.split().is_some() && baseline.total() == prior;
        if self.split().is_some() && (has_split_baseline || prior == 0) {
            return Self {
                input: self
                    .input
                    .map(|value| value.saturating_sub(baseline.input.unwrap_or(0))),
                output: self
                    .output
                    .map(|value| value.saturating_sub(baseline.output.unwrap_or(0))),
                cached: self
                    .cached
                    .map(|value| value.saturating_sub(baseline.cached.unwrap_or(0))),
                ..Self::default()
            };
        }
        Self {
            reported_total: Some(self.total().saturating_sub(prior)),
            ..Self::default()
        }
    }

    fn high_water_total(self) -> u64 {
        self.total().max(self.reported_total.unwrap_or_default())
    }

    fn advance_high_water(&mut self, snapshot: Self) {
        self.reported_total = Some(self.high_water_total().max(snapshot.total()));
        self.input = self.input.max(snapshot.input);
        self.output = self.output.max(snapshot.output);
        self.cached = self.cached.max(snapshot.cached);
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
struct Snapshot {
    total: Option<Counters>,
    last: Option<Counters>,
}

struct PendingUsage {
    counters: Counters,
    response: Option<String>,
    at: i64,
}

#[derive(Default)]
pub(super) struct CodexUsage {
    high_water: Counters,
    previous: Option<Snapshot>,
    by_source: BTreeMap<String, Snapshot>,
    pending: Option<PendingUsage>,
    supplemented: BTreeSet<String>,
    split_incomplete: bool,
    pub(super) breakdown: Option<TokenUsage>,
    pub(super) daily_breakdown: BTreeMap<i64, TokenUsage>,
}

impl CodexUsage {
    pub(super) fn record_response(&mut self, payload: &Value, at: i64) {
        self.pending = Counters::read(&payload["usage"]).map(|counters| PendingUsage {
            counters,
            response: payload["response_id"]
                .as_str()
                .filter(|id| !id.is_empty())
                .map(str::to_owned),
            at,
        });
    }

    pub(super) fn record_snapshot(&mut self, payload: &Value, at: i64) -> (i64, u64) {
        let info = &payload["info"];
        let snapshot = Snapshot {
            total: Counters::read(&info["total_token_usage"]),
            last: Counters::read(&info["last_token_usage"]),
        };
        if snapshot.total.is_none() && snapshot.last.is_none() {
            return (at, 0);
        }

        // Rate-limit refreshes can replay the same snapshot under a different
        // bucket. Compare with the previous event and the last in this bucket.
        let source = payload["rate_limits"]["limit_id"]
            .as_str()
            .unwrap_or_default();
        let repeated = snapshot.total.is_some()
            && (self.previous == Some(snapshot) || self.by_source.get(source) == Some(&snapshot));
        self.previous = Some(snapshot);
        let baseline = self.high_water;
        if let Some(total) = snapshot.total {
            self.by_source.insert(source.to_owned(), snapshot);
            self.high_water.advance_high_water(total);
        }

        // Compaction can record a response separately and leave a zero delta
        // in the next snapshot. A nonzero request delta already covers it.
        let empty_request = snapshot.last.is_some_and(|last| last.total() == 0);
        if repeated && !empty_request {
            return (at, 0);
        }
        if let Some(pending) = self.pending.take() {
            if empty_request
                && pending.counters.total() > 0
                && pending
                    .response
                    .map_or(true, |id| self.supplemented.insert(id))
            {
                return (pending.at, self.count(pending.counters, pending.at));
            }
        }
        if repeated {
            return (at, 0);
        }
        let usage = snapshot
            .last
            .or_else(|| snapshot.total.map(|total| total.since(baseline)));
        (at, usage.map_or(0, |usage| self.count(usage, at)))
    }

    fn count(&mut self, counters: Counters, at: i64) -> u64 {
        let total = counters.total();
        if total > 0 {
            if let Some(split) = counters.split() {
                self.daily_breakdown
                    .entry(at.div_euclid(DAY_MS))
                    .or_default()
                    .add(split);
                if !self.split_incomplete {
                    self.breakdown
                        .get_or_insert_with(TokenUsage::default)
                        .add(split);
                }
            } else {
                self.split_incomplete = true;
                self.breakdown = None;
            }
        }
        total
    }
}
