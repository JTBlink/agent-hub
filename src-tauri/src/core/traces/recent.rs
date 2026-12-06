use std::collections::VecDeque;

use serde::{Deserialize, Serialize};

pub(super) const DETAIL_EVENTS: usize = 200;

/// The records that produced the latest visible events. Only byte positions
/// and counts are stored in the summary cache.
#[derive(Default, Deserialize, Serialize)]
pub(super) struct RecentEvents {
    pub(super) records: VecDeque<(u64, usize)>,
    pub(super) total: usize,
}

#[derive(Default)]
pub(super) struct RecentBuilder {
    records: VecDeque<(u64, usize, usize)>,
    total: usize,
    retained: usize,
}

impl RecentBuilder {
    pub(super) fn add(&mut self, offset: u64, bytes: usize, count: usize) {
        if count == 0 {
            return;
        }
        self.total += count;
        self.retained += count;
        self.records.push_back((offset, bytes, count));
        while let Some(&(_, _, first_count)) = self.records.front() {
            if self.retained - first_count < DETAIL_EVENTS {
                break;
            }
            self.records.pop_front();
            self.retained -= first_count;
        }
    }

    pub(super) fn finish(self) -> RecentEvents {
        RecentEvents {
            records: self
                .records
                .into_iter()
                .map(|(offset, bytes, _)| (offset, bytes))
                .collect(),
            total: self.total,
        }
    }
}
