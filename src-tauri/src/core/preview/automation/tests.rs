use super::*;
#[test]
fn authenticates_controller_requests_and_removes_only_its_connection_file() {
    let root = tempfile::tempdir().unwrap();
    let browsers = Arc::new(Browsers::new(root.path().into()));
    let server = Automation::start(browsers.clone()).unwrap();
    let path = root.path().join("control.json");
    let endpoint: ControlEndpoint = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
    let wrong = ControlEndpoint {
        url: endpoint.url.clone(),
        token: "incorrect".into(),
    };
    assert!(call(&wrong, json!({"kind":"list"})).is_err());
    assert_eq!(call(&endpoint, json!({"kind":"list"})).unwrap(), json!([]));
    drop(server);
    assert!(!path.exists());
    browsers.clear();
}
#[test]
#[ignore = "requires installed Chromium; runs against an isolated browser and authenticated CLI transport"]
fn shared_agent_transport_navigates_fills_and_captures_the_same_page() {
    use base64::Engine;
    let root = tempfile::tempdir().unwrap();
    let site = root.path().join("site");
    std::fs::create_dir(&site).unwrap();
    std::fs::write(site.join("index.html"),"<!doctype html><meta name='viewport' content='width=device-width'><title>CLI contract</title><input id='field'><button id='button' onclick='this.textContent=\"Done\"'>Continue</button>").unwrap();
    let documents = Arc::new(crate::core::preview::documents::Documents::default());
    let document = documents.open(&site.join("index.html")).unwrap();
    let assets = crate::core::preview::assets::Assets::start(documents).unwrap();
    let browsers = Arc::new(Browsers::new(root.path().join("runtime")));
    let server = Automation::start(browsers.clone()).unwrap();
    let endpoint: ControlEndpoint =
        serde_json::from_slice(&std::fs::read(root.path().join("runtime/control.json")).unwrap())
            .unwrap();
    let id=call(&endpoint,json!({"kind":"open","profile":"default","url":assets.browser_document_url(&document.id,&document.title)})).unwrap();
    let deadline = std::time::Instant::now() + Duration::from_secs(5);
    let snapshot = loop {
        let value = call(
            &endpoint,
            json!({"kind":"action","id":id,"action":{"kind":"snapshot"}}),
        )
        .unwrap();
        if value["elements"]
            .as_array()
            .is_some_and(|items| items.len() >= 2)
        {
            break value;
        }
        assert!(std::time::Instant::now() < deadline);
        std::thread::sleep(Duration::from_millis(50));
    };
    let elements = snapshot["elements"].as_array().unwrap();
    let input = &elements.iter().find(|item| item["tag"] == "input").unwrap()["ref"];
    call(&endpoint,json!({"kind":"action","id":id,"action":{"kind":"fill_ref","reference":input,"value":"CLI text"}})).unwrap();
    assert_eq!(
        browsers
            .action(
                id.as_str().unwrap(),
                Action::Evaluate {
                    expression: "document.querySelector('input').value".into()
                }
            )
            .unwrap(),
        "CLI text"
    );
    let button = &elements
        .iter()
        .find(|item| item["tag"] == "button")
        .unwrap()["ref"];
    call(
        &endpoint,
        json!({"kind":"action","id":id,"action":{"kind":"click_ref","reference":button}}),
    )
    .unwrap();
    assert_eq!(
        browsers
            .action(
                id.as_str().unwrap(),
                Action::Evaluate {
                    expression: "document.querySelector('button').textContent".into()
                }
            )
            .unwrap(),
        "Done"
    );
    let image = call(
        &endpoint,
        json!({"kind":"action","id":id,"action":{"kind":"screenshot","full":true}}),
    )
    .unwrap();
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(image["data"].as_str().unwrap())
        .unwrap();
    assert!(image::load_from_memory_with_format(&bytes, image::ImageFormat::Png).is_ok());
    let mut snapshots = Vec::new();
    for _ in 0..9 {
        snapshots.push(
            call(
                &endpoint,
                json!({"kind":"action","id":id,"action":{"kind":"snapshot"}}),
            )
            .unwrap(),
        );
    }
    for (index, item) in snapshots.iter().enumerate() {
        let reference = item["elements"]
            .as_array()
            .unwrap()
            .iter()
            .find(|item| item["tag"] == "input")
            .unwrap()["ref"]
            .clone();
        let result = call(
            &endpoint,
            json!({"kind":"action","id":id,"action":{"kind":"fill_ref","reference":reference,"value":"CLI text"}}),
        );
        assert_eq!(
            result.is_ok(),
            index > 0,
            "only oldest of nine snapshots expires"
        );
    }
    let elements = snapshots.last().unwrap()["elements"].as_array().unwrap();
    let input = &elements.iter().find(|item| item["tag"] == "input").unwrap()["ref"];
    let button = &elements
        .iter()
        .find(|item| item["tag"] == "button")
        .unwrap()["ref"];
    // Same-document routes keep the DOM nodes alive but invalidate their meaning.
    let old_revision = snapshot["revision"].as_str().unwrap();
    browsers
        .action(
            id.as_str().unwrap(),
            Action::Evaluate {
                expression: "history.pushState({},'',location.pathname+'#route');true".into(),
            },
        )
        .unwrap();
    let routed = call(
        &endpoint,
        json!({"kind":"action","id":id,"action":{"kind":"snapshot"}}),
    )
    .unwrap();
    assert_ne!(routed["revision"], old_revision);
    assert!(browsers
        .action(
            id.as_str().unwrap(),
            Action::VerifyRevision {
                expected_revision: old_revision.into()
            }
        )
        .is_err());
    assert!(call(&endpoint,json!({"kind":"action","id":id,"action":{"kind":"fill_ref","reference":input,"value":"stale"}})).is_err());
    assert!(call(
        &endpoint,
        json!({"kind":"action","id":id,"action":{"kind":"click_ref","reference":button}})
    )
    .is_err());
    assert!(browsers
        .action(
            id.as_str().unwrap(),
            Action::Screenshot {
                full: false,
                clip: None,
                expected_revision: Some(old_revision.into())
            }
        )
        .is_err());
    let current = routed["elements"]
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["tag"] == "input")
        .unwrap()["ref"]
        .clone();
    call(&endpoint,json!({"kind":"action","id":id,"action":{"kind":"fill_ref","reference":current,"value":"new route"}})).unwrap();
    // Returning to the same URL must not revive an earlier snapshot.
    browsers
        .action(
            id.as_str().unwrap(),
            Action::Evaluate {
                expression: "history.replaceState({},'',location.pathname);true".into(),
            },
        )
        .unwrap();
    assert!(call(&endpoint,json!({"kind":"action","id":id,"action":{"kind":"fill_ref","reference":input,"value":"revived"}})).is_err());
    assert_eq!(
        browsers
            .action(
                id.as_str().unwrap(),
                Action::Evaluate {
                    expression: "document.querySelector('input').value".into()
                }
            )
            .unwrap(),
        "new route"
    );
    let before_roundtrip = call(
        &endpoint,
        json!({"kind":"action","id":id,"action":{"kind":"snapshot"}}),
    )
    .unwrap();
    let reference = before_roundtrip["elements"]
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["tag"] == "input")
        .unwrap()["ref"]
        .clone();
    browsers.action(id.as_str().unwrap(), Action::Evaluate {
        expression: "history.pushState({},'',location.pathname+'#brief');history.replaceState({},'',location.pathname);true".into()
    }).unwrap();
    assert!(call(&endpoint,json!({"kind":"action","id":id,"action":{"kind":"fill_ref","reference":reference,"value":"roundtrip"}})).is_err());
    call(&endpoint, json!({"kind":"close","id":id})).unwrap();
    assert!(call(&endpoint, json!({"kind":"list"}))
        .unwrap()
        .as_array()
        .unwrap()
        .is_empty());
    browsers.clear();
    drop(server);
}

#[test]
fn reads_a_delayed_request_body_on_an_accepted_nonblocking_connection() {
    let root = tempfile::tempdir().unwrap();
    let browsers = Arc::new(Browsers::new(root.path().into()));
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let mut client = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
    client
        .set_read_timeout(Some(Duration::from_secs(5)))
        .unwrap();
    let body = br#"{"kind":"list"}"#;
    write!(
        client,
        "POST / HTTP/1.1\r\nAuthorization: Bearer fixture\r\nContent-Length: {}\r\n\r\n",
        body.len()
    )
    .unwrap();
    let (stream, _) = listener.accept().unwrap();
    stream.set_nonblocking(true).unwrap();
    let server = std::thread::spawn(move || serve(stream, "fixture", &browsers, &Weak::new()));
    std::thread::sleep(Duration::from_millis(100));
    let _ = client.write_all(body);
    let mut bytes = Vec::new();
    client.read_to_end(&mut bytes).unwrap();
    let result = server.join().unwrap();
    let response = String::from_utf8(bytes).unwrap();
    assert!(
        response.starts_with("HTTP/1.1 200 OK"),
        "response: {response}"
    );
    let (_, body) = response.split_once("\r\n\r\n").unwrap();
    assert_eq!(
        serde_json::from_str::<Value>(body).unwrap(),
        json!({"ok": true, "value": []})
    );
    result.unwrap();
}

#[cfg(all(feature = "contributions", feature = "gitlab"))]
#[test]
fn contributions_bridge_distinguishes_read_and_sync() {
    let root = tempfile::tempdir().unwrap();
    let preview = Arc::new(crate::core::preview::Preview::default());
    let path = root.path().join("control.json");
    let _server = Automation::start_for_preview(&preview, path.clone()).unwrap();
    let endpoint = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
    preview.set_contribution_handler(Arc::new(|provider, sync| {
        Ok(json!({"provider": provider, "running": sync}))
    }));
    for sync in [false, true] {
        let result = call(
            &endpoint,
            json!({"kind":"contributions","provider":"gitlab","sync":sync}),
        )
        .unwrap();
        assert_eq!(result, json!({"provider":"gitlab","running":sync}));
    }
}
