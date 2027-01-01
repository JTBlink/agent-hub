use super::*;

#[test]
fn long_turn_renews_on_progress_but_approval_and_stop_cannot_be_extended() {
    let mut timer = Deadline::new(Phase::Running);
    timer.at -= Duration::from_secs(3599);
    let previous = timer.at;
    timer.advance(Phase::Running);
    assert!(timer.at >= previous + Duration::from_secs(3599));

    timer.advance(Phase::Approval);
    let approval = timer.at;
    assert!(approval <= Instant::now() + Duration::from_secs(900));
    timer.advance(Phase::Approval);
    assert_eq!(timer.at, approval);
    timer.advance(Phase::Running);
    assert!(timer.at > approval);
    timer.advance(Phase::Stopping);
    let stop = timer.at;
    assert!(stop <= Instant::now() + Duration::from_secs(10));
    timer.advance(Phase::Running);
    assert_eq!(timer.at, stop);
}
