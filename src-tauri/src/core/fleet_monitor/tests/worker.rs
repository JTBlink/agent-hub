use super::*;

#[test]
#[ignore = "requires an isolated HC state directory and a matching verified CLI bridge"]
fn desktop_clients_share_one_hc_collector() {
    let workspace = PathBuf::from(
        std::env::var_os("AGENT_HUB_FLEET_HC_WORKSPACE").expect("provide an isolated workspace"),
    );
    let root = workspace.parent().unwrap().canonicalize().unwrap();
    let state = PathBuf::from(std::env::var_os("XDG_STATE_HOME").unwrap());
    assert_eq!(workspace.file_name().unwrap(), ".agent-hub");
    assert_eq!(state.canonicalize().unwrap(), root.join("state"));
    assert_eq!(
        cli_bridge::bridge_dir().canonicalize().unwrap(),
        root.join("bridge")
    );

    let core = Core::discover().expect("HC is required");
    let database = workspace.join("agent-hub.db");
    let store = std::sync::Arc::new(
        crate::core::skill_store::SkillStore::new(&database)
            .expect("create the isolated desktop store"),
    );
    assert!(matches!(
        super::super::service::Service::new(store).backend(),
        super::super::service::Backend::Managed(_)
    ));
    let first = Client::at(core.clone(), workspace.clone(), database.clone());
    let second = Client::at(core.clone(), workspace, database);
    let read = |client: &Client| {
        let reply = client
            .request(Request::Snapshot {
                session: None,
                viewer: "fixture".into(),
                foreground: true,
                force: false,
            })
            .unwrap();
        let Reply::Snapshot(snapshot, _) = reply else {
            panic!("Expected a monitoring snapshot")
        };
        snapshot
    };
    // The worker can already be sampling in the background when its endpoint
    // opens. Like the desktop, only retry an explicitly in-progress first read.
    let deadline = Instant::now() + Duration::from_secs(5);
    let mut initial = read(&first);
    while initial.refreshing && initial.machines[0].sample.is_none() && Instant::now() < deadline {
        thread::sleep(Duration::from_millis(100));
        initial = read(&first);
    }
    let at = initial.machines[0].sample.expect("first local sample").at;
    assert_eq!(at, read(&second).machines[0].sample.unwrap().at);
    let rows = core
        .scoped(SESSION)
        .unwrap()
        .call(
            "terminal.list",
            json!({"labels": {"agenthub.service": "fleet-monitor"}}),
        )
        .unwrap();
    let terminals = rows["terminals"].as_array().unwrap();
    assert_eq!(terminals.len(), 1);
    assert_eq!(terminals[0]["name"], TERMINAL);
}

#[test]
#[ignore = "requires an already running collector in the actual HC session"]
fn live_collector_projects_into_the_agent_hub_workspace() {
    assert_eq!(
        std::env::var("AGENT_HUB_FLEET_WORKSPACE_SMOKE").as_deref(),
        Ok("1")
    );
    let core = Core::discover().unwrap().scoped(SESSION).unwrap();
    let terminal = core.live_terminal(TERMINAL).unwrap().unwrap();
    assert_eq!(terminal["labels"]["agenthub.service"], "fleet-monitor");
    assert!(matches!(
        Client::new(core.clone()).request(Request::Unread).unwrap(),
        Reply::Unread(_)
    ));
    let workspace = central_repo::home_base_dir().canonicalize().unwrap();
    let session = core.session_key();
    let controller = crate::core::herdr::control::HerdrControl::for_core(core);
    let snapshot = controller.snapshot(&session).unwrap();
    let workspace = snapshot
        .workspaces
        .iter()
        .find(|item| item.directory.as_deref().map(Path::new) == Some(workspace.as_path()))
        .expect("The collector workspace should be visible in the sidebar");
    assert!(workspace.workspace_id.starts_with("hc:space/"));
    assert!(snapshot
        .tabs
        .iter()
        .any(|tab| { tab.workspace_id == workspace.workspace_id && tab.label == TERMINAL }));
    println!("Verified the HC collector under the AgentHub workspace");
}

#[test]
fn shared_collector_has_a_recognizable_executable_name() {
    let directory = Path::new("fleet-monitor");
    assert_eq!(
        collector_path(directory),
        directory.join(format!(
            "agent-hub-fleet-monitor{}",
            std::env::consts::EXE_SUFFIX
        ))
    );
}

#[test]
fn upgrade_checks_the_executable_used_by_the_shared_terminal() {
    let dir = tempfile::tempdir().unwrap();
    let legacy = dir
        .path()
        .join("collector")
        .with_extension(std::env::consts::EXE_EXTENSION);
    let current = collector_path(dir.path());
    for program in [&legacy, &current] {
        let terminal = json!({"argv": [program, "fleet-monitor-worker"]});
        assert_eq!(running_collector_path(dir.path(), &terminal), *program);
    }
}

#[test]
fn live_old_protocol_requires_a_different_bridge_before_restarting() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join(ENDPOINT);
    let staged = collector_path(dir.path());
    let bridge = dir.path().join("bridge");
    let listener = std::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let endpoint = Endpoint {
        port: listener.local_addr().unwrap().port(),
        token: uuid::Uuid::new_v4(),
        protocol: PROTOCOL - 1,
        generation: "previous".into(),
    };
    fs::write(&path, serde_json::to_vec(&endpoint).unwrap()).unwrap();
    fs::write(&staged, b"old").unwrap();
    fs::write(&bridge, b"new").unwrap();
    assert!(open_endpoint(&path, "current").unwrap().is_none());
    assert!(needs_upgrade(&path, "current", &staged, || Ok(bridge.clone())).unwrap());
    fs::write(&bridge, b"old").unwrap();
    assert!(needs_upgrade(&path, "current", &staged, || Ok(bridge.clone())).is_err());
    // A concurrent fork can keep the listener alive until exec. Use an
    // unreachable endpoint instead of relying on immediate port closure.
    let offline = Endpoint {
        port: 0,
        ..endpoint
    };
    fs::write(&path, serde_json::to_vec(&offline).unwrap()).unwrap();
    assert!(!needs_upgrade(&path, "current", &staged, || panic!()).unwrap());
}

#[test]
fn incompatible_collector_in_another_session_blocks_replacement_until_released() {
    let dir = tempfile::tempdir().unwrap();
    let old = claim_collector(dir.path()).unwrap();
    let should_start = || {
        prepare_launch(dir.path(), "current", None, |_| {
            panic!("no terminal to stop")
        })
    };
    assert_eq!(
        should_start().unwrap_err().to_string(),
        "fleet_monitor.collector_busy"
    );
    let endpoint = Endpoint {
        port: 0,
        token: uuid::Uuid::new_v4(),
        protocol: PROTOCOL - 1,
        generation: "previous".into(),
    };
    let path = dir.path().join(ENDPOINT);
    fs::write(&path, serde_json::to_vec(&endpoint).unwrap()).unwrap();
    assert!(open_endpoint(&path, "current").unwrap().is_none());
    assert_eq!(
        should_start().unwrap_err().to_string(),
        "fleet_monitor.collector_busy"
    );
    // A concurrently spawned process can keep the same file description until exec.
    #[cfg(unix)]
    let _inherited = old.0.try_clone().unwrap();
    drop(old);
    assert!(should_start().unwrap());
    assert!(claim_collector(dir.path()).is_ok());
}

#[test]
fn only_replaces_an_outdated_collector_owned_by_this_service() {
    let dir = tempfile::tempdir().unwrap();
    let mut terminal = json!({"address":"t7","labels":{"agenthub.service":"other"}});
    let plan = |row: &serde_json::Value| {
        prepare_launch(dir.path(), "current", Some(row), |_| {
            panic!("unexpected stop")
        })
    };
    assert!(plan(&terminal).is_err());
    terminal["labels"] =
        json!({"agenthub.service":"fleet-monitor","agenthub.generation":"current"});
    assert!(!plan(&terminal).unwrap());
    let mut stopped = None;
    assert!(
        prepare_launch(dir.path(), "new", Some(&terminal), |address| {
            stopped = Some(address.to_owned());
            Ok(())
        })
        .unwrap()
    );
    assert_eq!(stopped.as_deref(), Some("t7"));
}

#[test]
fn a_pre_upgrade_v2_collector_is_not_reused() {
    let database = Path::new("fixture.db");
    let path_hash = hex::encode(Sha256::digest(database.as_os_str().as_encoded_bytes()));
    let old = Endpoint {
        port: 0,
        token: uuid::Uuid::new_v4(),
        protocol: 2,
        generation: format!("{}:2:{path_hash}", crate::product::version()),
    };
    assert!(!old.compatible(&generation(database)));
}

#[test]
fn different_product_versions_share_a_compatible_collector() {
    let dir = tempfile::tempdir().unwrap();
    let current = generation(&dir.path().join("shared.db"));
    let (_, contract) = current.split_once(':').unwrap();
    let other = format!("9.8.7:{contract}");
    let listener = std::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let endpoint = Endpoint {
        port: listener.local_addr().unwrap().port(),
        token: uuid::Uuid::new_v4(),
        protocol: PROTOCOL,
        generation: other.clone(),
    };
    let path = dir.path().join(ENDPOINT);
    fs::write(&path, serde_json::to_vec(&endpoint).unwrap()).unwrap();
    assert!(open_endpoint(&path, &current).unwrap().is_some());
    let terminal = json!({"address":"t7","labels":{
        "agenthub.service": SERVICE_LABEL, "agenthub.generation": other
    }});
    assert!(!prepare_launch(dir.path(), &current, Some(&terminal), |_| {
        panic!("a compatible collector must stay running")
    })
    .unwrap());
    assert!(!endpoint.compatible(&generation(&dir.path().join("other.db"))));
    assert!(!endpoint.compatible(&format!("9.8.6:{contract}0")));
    assert!(!compatible_generation(
        &format!("invalid:{contract}"),
        &current
    ));
}
