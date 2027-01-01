//! A completed delivery offers its still-open SDK input stream to exactly one
//! verified successor. A closed offer never consumed a prompt, so resume is safe.
use super::{HashMap, Mutex, OnceLock, PathBuf, Run, Uuid};
use tokio::sync::oneshot;

struct Offer {
    program: PathBuf,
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
    let session = run.protocol.session.clone()?;
    let mut idle = offers().lock().unwrap_or_else(|e| e.into_inner());
    if idle.len() >= 4 {
        return None;
    }
    let (sender, receiver) = oneshot::channel();
    idle.insert(
        run.id,
        Offer {
            args: run.args.clone(),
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
                && Some(&offer.session) == run.protocol.session.as_ref() =>
        {
            offer.sender.send(run).err()
        }
        _ => Some(run),
    }
}
