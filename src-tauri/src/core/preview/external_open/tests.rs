use super::*;
use crate::core::preview::{automation, browser, cookies, packets};
use serde_json::json;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

fn preview(root: &std::path::Path) -> Arc<Preview> {
    let browsers = Arc::new(browser::Browsers::new(root.join("browser")));
    Arc::new(Preview {
        external_opens: ExternalOpens::default(),
        documents: browsers.documents.clone(),
        browsers,
        automation: Mutex::new(None),
        packets: packets::Packets::new(root.join("deliveries")),
        cookie_imports: cookies::Imports::shared(),
        assets: Mutex::new(None),
        closed: AtomicBool::new(false),
    })
}

#[test]
fn shortcut_requests_use_the_authenticated_desktop_handler() {
    let root = tempfile::tempdir().unwrap();
    let preview = preview(root.path());
    let calls = Arc::new(AtomicUsize::new(0));
    let called = calls.clone();
    preview.set_shortcut_handler(move |request| {
        assert_eq!(request.reference, "build-check");
        called.fetch_add(1, Ordering::Relaxed);
        Ok(json!({"status": "requested"}))
    });
    let path = root.path().join("control.json");
    let _server = automation::Automation::start_for_preview(&preview, path.clone()).unwrap();
    let mut endpoint: automation::ControlEndpoint =
        serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
    let body = json!({"kind":"run_shortcut", "request": {"reference":"build-check", "current_dir":root.path()}});
    assert_eq!(
        automation::call(&endpoint, body.clone()).unwrap()["status"],
        "requested"
    );
    endpoint.token = "wrong".into();
    assert!(automation::call(&endpoint, body).is_err());
    assert_eq!(calls.load(Ordering::Relaxed), 1);
}

#[test]
fn project_requests_reach_the_desktop_handler_only_for_existing_directories() {
    let root = tempfile::tempdir().unwrap();
    let preview = preview(root.path());
    let control_file = root.path().join("control.json");
    let _server =
        automation::Automation::start_for_preview(&preview, control_file.clone()).unwrap();
    let endpoint: automation::ControlEndpoint =
        serde_json::from_slice(&std::fs::read(control_file).unwrap()).unwrap();
    let body = json!({"kind":"open_project","path":root.path()});
    assert!(automation::call(&endpoint, body.clone()).is_err());
    let calls = Arc::new(AtomicUsize::new(0));
    let called = calls.clone();
    let expected = root.path().to_path_buf();
    preview.set_project_open_handler(move |path| {
        assert_eq!(path, expected);
        called.fetch_add(1, Ordering::Relaxed);
        Ok(json!({"status": "opened"}))
    });
    assert_eq!(
        automation::call(&endpoint, body).unwrap()["status"],
        "opened"
    );
    for path in [root.path().join("missing"), "relative".into()] {
        let body = json!({"kind":"open_project","path":path});
        assert!(automation::call(&endpoint, body).is_err());
    }
    assert_eq!(calls.load(Ordering::Relaxed), 1);
    preview.clear();
}

#[test]
fn authenticated_file_requests_survive_ui_startup_and_coalesce_pending_duplicates() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("a guide.md");
    std::fs::write(&path, "# Guide").unwrap();
    let preview = preview(root.path());
    let control_file = root.path().join("browser/control.json");
    let server = automation::Automation::start_for_preview(&preview, control_file.clone()).unwrap();
    let endpoint: automation::ControlEndpoint =
        serde_json::from_slice(&std::fs::read(control_file).unwrap()).unwrap();
    let body = json!({"kind":"open_file","path":path});
    let wrong = automation::ControlEndpoint {
        url: endpoint.url.clone(),
        token: "incorrect".into(),
    };
    assert!(automation::call(&wrong, body.clone()).is_err());
    assert!(preview.take_external_documents().unwrap().is_empty());
    let first = automation::call(&endpoint, body.clone()).unwrap();
    let second = automation::call(&endpoint, body).unwrap();
    assert_eq!(first["id"], second["id"]);
    assert_eq!(first["status"], "requested");
    assert!(first.get("content").is_none());
    let documents = preview.take_external_documents().unwrap();
    assert_eq!(documents.len(), 1);
    assert_eq!(documents[0].document.content, "# Guide");
    assert!(preview.take_external_documents().unwrap().is_empty());
    preview.documents.close(&documents[0].document.id);
    drop(server);
    preview.clear();
}

#[test]
fn queue_overflow_does_not_leak_document_grants() {
    let root = tempfile::tempdir().unwrap();
    let preview = preview(root.path());
    for index in 0..13 {
        std::fs::write(root.path().join(format!("{index}.md")), "text").unwrap();
    }
    for index in 0..12 {
        preview
            .queue_external_document(root.path().join(format!("{index}.md")).to_str().unwrap())
            .unwrap();
    }
    for _ in 0..110 {
        let error = preview
            .queue_external_document(root.path().join("12.md").to_str().unwrap())
            .unwrap_err();
        assert!(error.to_string().contains("pending documents"));
    }
    for document in preview.take_external_documents().unwrap() {
        preview.documents.close(&document.document.id);
    }
    assert!(preview
        .queue_external_document(root.path().join("12.md").to_str().unwrap())
        .is_ok());
    preview.clear();
}

#[test]
fn shutdown_revokes_pending_grants_and_releases_the_desktop_signal() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("guide.md");
    std::fs::write(&path, "text").unwrap();
    let preview = preview(root.path());
    let signal = Arc::new(AtomicUsize::new(0));
    let counter = signal.clone();
    preview.set_external_open_signal(move || {
        counter.fetch_add(1, Ordering::Relaxed);
    });
    let receipt = preview
        .queue_external_document(path.to_str().unwrap())
        .unwrap();
    assert_eq!(signal.load(Ordering::Relaxed), 1);
    preview.clear();
    assert!(preview.documents.read(&receipt.id).is_err());
    assert!(preview
        .queue_external_document(path.to_str().unwrap())
        .is_err());
    assert_eq!(Arc::strong_count(&signal), 1);
}

#[test]
fn workflow_canvas_bridge_routes_to_one_trusted_window_and_rejects_replayed_replies() {
    use crate::commands::workflows::{register_canvas, workflow_canvas_reply};
    use tauri::{Listener, Manager, WebviewWindowBuilder};
    let root = tempfile::tempdir().unwrap();
    let preview = preview(root.path());
    let path = root.path().join("control.json");
    let _server = automation::Automation::start_for_preview(&preview, path.clone()).unwrap();
    let endpoint = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
    let app = tauri::test::mock_builder()
        .build(tauri::test::mock_context(tauri::test::noop_assets()))
        .unwrap();
    WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();
    WebviewWindowBuilder::new(&app, "untrusted", Default::default())
        .build()
        .unwrap();
    register_canvas(app.handle(), &preview);
    let calls = Arc::new(AtomicUsize::new(0));
    let called = calls.clone();
    app.get_window("untrusted")
        .unwrap()
        .listen("workflow-canvas", move |_| {
            called.fetch_add(1, Ordering::Relaxed);
        });
    let handle = app.handle().clone();
    app.get_window("main")
        .unwrap()
        .listen("workflow-canvas", move |event| {
            let payload: serde_json::Value = serde_json::from_str(event.payload()).unwrap();
            let id = payload["id"].as_str().unwrap().to_owned();
            let reply = |label: &str| {
                workflow_canvas_reply(
                    handle.get_webview(label).unwrap(),
                    handle.state(),
                    id.clone(),
                    payload["command"].clone(),
                    None,
                )
            };
            assert!(reply("untrusted").is_err());
            reply("main").unwrap();
            assert!(reply("main").is_err());
        });
    let mut request =
        json!({"kind":"workflow_canvas","window":"main","command":{"action":"context"}});
    assert_eq!(
        automation::call(&endpoint, request.clone()).unwrap()["action"],
        "context"
    );
    request["window"] = json!("untrusted");
    assert!(automation::call(&endpoint, request).is_err());
    assert_eq!(calls.load(Ordering::Relaxed), 0);
    preview.clear();
}
