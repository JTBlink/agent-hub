//! A completed delivery offers its still-open Claude or ACP connection to one
//! verified successor. A closed offer never consumed a prompt, so resume is safe.
use super::{HashMap, Mutex, OnceLock, PathBuf, Run, Uuid};
use tokio::sync::oneshot;

struct Offer {
    program: PathBuf,
    choice: Option<super::catalog::Choice>,
    cwd: PathBuf,
    session: String,
    args: Vec<String>,
    sender: oneshot::Sender<Run>,
}

fn offers() -> &'static Mutex<HashMap<Uuid, Offer>> {
    static OFFERS: OnceLock<Mutex<HashMap<Uuid, Offer>>> = OnceLock::new();
    OFFERS.get_or_init(Default::default)
}

pub(super) fn offer(run: &Run) -> Option<oneshot::Receiver<Run>> {
    let session = run.session.clone()?;
    let mut idle = offers().lock().unwrap_or_else(|e| e.into_inner());
    if idle.len() >= 4 {
        return None;
    }
    let (sender, receiver) = oneshot::channel();
    idle.insert(
        run.id,
        Offer {
            args: run.args.clone(),
            choice: run.choice.clone(),
            program: run.program.clone(),
            cwd: run.cwd.clone(),
            session,
            sender,
        },
    );
    Some(receiver)
}

pub(super) fn close(id: Uuid) {
    offers()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&id);
}

pub(super) fn reuse(previous: Uuid, run: Run) -> Option<Run> {
    let offer = offers()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&previous);
    match offer {
        Some(offer)
            if offer.program == run.program
                && offer.cwd == run.cwd
                && offer.args == run.args
                && offer.choice == run.choice
                && Some(&offer.session) == run.session.as_ref() =>
        {
            offer.sender.send(run).err()
        }
        _ => Some(run),
    }
}

pub(super) async fn wait_next(
    run: &mut Run,
    child: &mut tokio::process::Child,
    disconnected: impl std::future::Future<Output = ()>,
) -> bool {
    let Some(mut next) = offer(run) else {
        return false;
    };
    owners()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(run.id);
    run.settle(Ok(()));
    run.prompt = String::new();
    let ready = tokio::select! {
        result=&mut next=>result.ok(),
        _=tokio::time::sleep(std::time::Duration::from_secs(60))=>None,
        _=child.wait()=>None,
        _=disconnected=>None,
    };
    close(run.id);
    next.close();
    let Some(successor) = ready.or_else(|| next.try_recv().ok()) else {
        return false;
    };
    released(run.id);
    *run = successor;
    true
}

fn owners() -> &'static Mutex<std::collections::HashSet<Uuid>> {
    static OWNERS: OnceLock<Mutex<std::collections::HashSet<Uuid>>> = OnceLock::new();
    OWNERS.get_or_init(Default::default)
}
pub(super) fn released(id: Uuid) {
    owners()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&id);
}
pub(super) fn retire(id: Uuid) -> anyhow::Result<()> {
    close(id);
    let until = std::time::Instant::now() + std::time::Duration::from_secs(5);
    while owners()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .contains(&id)
    {
        anyhow::ensure!(
            std::time::Instant::now() < until,
            "Agent has not released its session"
        );
        std::thread::sleep(std::time::Duration::from_millis(25));
    }
    Ok(())
}
