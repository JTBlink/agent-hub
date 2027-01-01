//! Only progress extends a running turn. Approval and cancellation have fixed budgets.
use std::time::Duration;
use tokio::time::Instant;

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Phase {
    Starting,
    Running,
    Approval,
    Stopping,
}

#[derive(Clone, Copy)]
pub(super) struct Deadline {
    phase: Phase,
    pub at: Instant,
}

impl Deadline {
    pub fn new(phase: Phase) -> Self {
        let seconds = match phase {
            Phase::Starting => 90,
            Phase::Running => 3600,
            Phase::Approval => 900,
            Phase::Stopping => 10,
        };
        Self {
            phase,
            at: Instant::now() + Duration::from_secs(seconds),
        }
    }

    pub fn advance(&mut self, phase: Phase) {
        if self.phase != Phase::Stopping && (self.phase != phase || phase == Phase::Running) {
            *self = Self::new(phase);
        }
    }

    pub fn message(self) -> &'static str {
        match self.phase {
            Phase::Starting => "Agent startup or session restore timed out",
            Phase::Running => "No agent progress for 60 minutes",
            Phase::Approval => "Approval expired after 15 minutes without authorization",
            Phase::Stopping => "Agent cancellation not confirmed within 10 seconds",
        }
    }
}

#[cfg(test)]
#[path = "tests/deadline.rs"]
mod tests;
