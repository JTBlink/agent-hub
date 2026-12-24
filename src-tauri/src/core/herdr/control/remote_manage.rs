//! Changes to what a machine already runs: labels, tab order and spaces.
use super::*;

/// A terminal's verified row and full address, once its machine's route is confirmed unchanged.
fn routed_pane(
    client: &mut RemoteClient<'_>,
    target: &MachineRef,
    terminal: &str,
    identity: &str,
) -> Result<(Value, String)> {
    let machine = client.connected(target)?;
    let row = verified_pane(client, &machine, terminal, identity)?;
    let current = client.connected(target)?;
    ensure!(
        current.name == machine.name,
        "Machine connection changed; refresh the workspace"
    );
    Ok((row, format!("{}/{terminal}", current.name)))
}

pub(crate) fn set_pinned(
    core: &Core,
    target: &MachineRef,
    terminal: &str,
    identity: &str,
    pinned: bool,
) -> Result<()> {
    let mut client = core.remote_client()?;
    let (_, address) = routed_pane(&mut client, target, terminal, identity)?;
    client.call("terminal.label", pin_labels(&address, pinned))?;
    Ok(())
}

/// Records that the person looked at a finished turn, for every client.
pub(crate) fn mark_seen(
    core: &Core,
    target: &MachineRef,
    terminal: &str,
    identity: &str,
    turn: u64,
) -> Result<()> {
    let mut client = core.remote_client()?;
    let (row, address) = routed_pane(&mut client, target, terminal, identity)?;
    // A newer turn finished unseen, or another client already recorded this one.
    let state = agent_state(&row);
    if state.turn != turn || !state.unseen() {
        return Ok(());
    }
    client.call("terminal.label", seen_labels(&address, turn))?;
    Ok(())
}

/// What a remote send carries, which decides the terminal it may enter.
#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum SendKind {
    /// A task for the Agent running in the terminal.
    Prompt(String),
    /// A command line for a terminal no Agent runs in.
    Command,
}

/// The `terminal.send` request for a verified terminal, or why it cannot take the text.
pub(super) fn send_request(
    address: &str,
    row: &Value,
    kind: SendKind,
    text: &str,
) -> Result<Value> {
    ensure!(
        !text.trim().is_empty() && text.len() <= TEXT_LIMIT,
        "Enter text of up to 32 KiB"
    );
    let agent = row["status"]["app"]
        .as_str()
        .is_some_and(|app| !app.is_empty());
    match kind {
        SendKind::Prompt(expected) => ensure!(
            agent
                && row["status"]["app"].as_str() == Some(expected.as_str())
                && matches!(agent_state(row).status, "idle" | "done" | "working"),
            "Agent is not ready; inspect the terminal before sending"
        ),
        SendKind::Command => ensure!(
            !agent,
            "An Agent runs in this terminal; choose a shell terminal for the command"
        ),
    }
    Ok(json!({"terminal": address, "text": text, "wait": false}))
}

/// Submits text to a terminal on the machine through its Core, without a viewer.
pub(crate) fn send(
    core: &Core,
    target: &MachineRef,
    terminal: &str,
    identity: &str,
    kind: SendKind,
    text: &str,
) -> Result<()> {
    let mut client = core.remote_client()?;
    let (row, address) = routed_pane(&mut client, target, terminal, identity)?;
    client.call("terminal.send", send_request(&address, &row, kind, text)?)?;
    Ok(())
}

#[derive(Deserialize)]
pub(crate) struct TabMove {
    space: String,
    tab: String,
    anchor: String,
    before: bool,
}

pub(crate) fn move_tab(core: &Core, target: &MachineRef, action: TabMove) -> Result<()> {
    ensure!(
        action.space != STANDALONE && valid_id(&action.tab) && valid_id(&action.anchor),
        "Invalid remote tab target"
    );
    let mut client = core.remote_client()?;
    update_layout(&mut client, target, |document| {
        let index = document.index(&format!("{SPACE_PREFIX}{}", action.space))?;
        move_tab_in_space(
            &mut document.spaces_mut()?[index],
            &action.tab,
            &action.anchor,
            action.before,
        )
    })
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub(crate) enum RemoteSpaceAction {
    Rename { space: String, name: String },
    Close { space: String, confirmed: bool },
}

/// Returns the terminals a completed close could not stop. The space is already
/// gone then, so the caller must not treat it as a failure to retry.
pub(crate) fn manage_space(
    core: &Core,
    target: &MachineRef,
    action: RemoteSpaceAction,
) -> Result<Vec<String>> {
    let mut client = core.remote_client()?;
    match action {
        RemoteSpaceAction::Rename { space, name } => {
            update_layout(&mut client, target, |document| {
                document.rename(&format!("{SPACE_PREFIX}{space}"), &name)?;
                Ok((Vec::new(), true))
            })
        }
        RemoteSpaceAction::Close { space, confirmed } => {
            ensure!(confirmed, "Closing a Herdr workspace requires confirmation");
            close_space(&mut client, target, &space)
        }
    }
}

fn close_space(
    client: &mut RemoteClient<'_>,
    target: &MachineRef,
    space: &str,
) -> Result<Vec<String>> {
    // Capture identities before the edit so a reused address is never stopped.
    let machine = client.connected(target)?;
    let identities = live_identities(&rows(client, json!({}))?, &machine);
    // A failed layout edit leaves every program running.
    let closing = update_layout(client, target, |document| {
        Ok((
            remove_space(document, &format!("{SPACE_PREFIX}{space}"))?,
            true,
        ))
    })?;
    let mut remaining = Vec::new();
    for address in closing {
        let Some(identity) = identities.get(&address) else {
            continue;
        };
        if stop_verified(client, target, &address, identity).is_err() {
            remaining.push(address);
        }
    }
    if remaining.is_empty() {
        return Ok(remaining);
    }
    // A terminal can finish on its own between the check and the request.
    if let Ok(current) = client
        .connected(target)
        .and_then(|machine| Ok(live_identities(&rows(client, json!({}))?, &machine)))
    {
        remaining.retain(|address| current.get(address) == identities.get(address));
    }
    remaining.sort_unstable();
    Ok(remaining)
}

fn live_identities(rows: &[Value], machine: &Machine) -> HashMap<String, String> {
    rows.iter()
        .filter(|row| row["state"] == "live")
        .filter_map(|row| {
            let identity = row["identity"].as_str().filter(|id| !id.is_empty())?;
            Some((address(row, machine)?.to_owned(), identity.to_owned()))
        })
        .collect()
}

fn stop_verified(
    client: &mut RemoteClient<'_>,
    target: &MachineRef,
    terminal: &str,
    identity: &str,
) -> Result<()> {
    let machine = client.connected(target)?;
    verified_pane(client, &machine, terminal, identity)?;
    client.call(
        "terminal.kill",
        json!({"terminal": format!("{}/{terminal}", machine.name)}),
    )?;
    Ok(())
}
